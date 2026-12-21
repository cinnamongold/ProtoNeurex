// Feature 56: search learned knowledge and bounded pins.
// Searching builds the item list only when it is called. Nothing runs at load
// or during a normal reply. Pins store only stable item ids. Producer,
// validator and restorer share KNOWLEDGE_BOUNDS.

export const KNOWLEDGE_BOUNDS = Object.freeze({
  maxPins: 8,
  maxPinIdLength: 120,
  maxQueryLength: 80,
  maxResults: 40,
  maxPreviewLength: 120,
  maxTextLength: 2000,
  maxBuiltFrom: 12,
  maxItems: 2000,
  maxWordItems: 600,
  debounceMs: 140
});

export const KNOWLEDGE_KINDS = Object.freeze(['taught', 'fixed', 'fact', 'chain', 'conversation', 'word', 'dream']);

export const KNOWLEDGE_KIND_LABELS = Object.freeze({
  taught: 'Taught',
  fixed: 'Fixed',
  fact: 'Fact',
  chain: 'Chain',
  conversation: 'Conversation',
  word: 'Word',
  dream: 'Dream'
});

const PIN_ID_RE = /^[A-Za-z0-9_.:~%-]+$/;
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
const cap = (value, max) => String(value ?? '').slice(0, max);
const norm = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const lower = value => norm(value).toLowerCase();
const escapeRe = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordRe = value => new RegExp('(^|[^a-z0-9])' + escapeRe(String(value).toLowerCase()) + '($|[^a-z0-9])', 'i');

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'to', 'of', 'in', 'on', 'at',
  'for', 'with', 'by', 'from', 'and', 'or', 'it', 'this', 'that', 'these', 'those', 'i', 'you', 'we',
  'they', 'he', 'she', 'his', 'her', 'its', 'their', 'my', 'your', 'our', 'do', 'does', 'did', 'have',
  'has', 'had', 'as', 'if', 'so', 'than', 'then', 'there', 'here', 'not', 'no', 'yes'
]);

export function emptyKnowledgeState() {
  return { pins: [] };
}

export function isKnowledgePinId(value, bounds = KNOWLEDGE_BOUNDS) {
  return typeof value === 'string' && value.length > 0 && value.length <= bounds.maxPinIdLength && PIN_ID_RE.test(value);
}

export function sanitizeKnowledgeState(raw, bounds = KNOWLEDGE_BOUNDS) {
  const out = emptyKnowledgeState();
  if (!plain(raw) || !Array.isArray(raw.pins)) return out;
  const seen = new Set();
  for (const value of raw.pins) {
    if (out.pins.length >= bounds.maxPins) break;
    if (!isKnowledgePinId(value, bounds) || seen.has(value)) continue;
    seen.add(value);
    out.pins.push(value);
  }
  return out;
}

export function validateKnowledgeState(raw, bounds = KNOWLEDGE_BOUNDS) {
  if (!plain(raw) || Object.keys(raw).some(key => key !== 'pins')) return 'Knowledge pin state is invalid';
  if (!Array.isArray(raw.pins) || raw.pins.length > bounds.maxPins) return 'Knowledge pin state is invalid';
  const seen = new Set();
  for (const value of raw.pins) {
    if (!isKnowledgePinId(value, bounds) || seen.has(value)) return 'Knowledge pin state is invalid';
    seen.add(value);
  }
  return null;
}

export function normalizeKnowledgeQuery(raw, bounds = KNOWLEDGE_BOUNDS) {
  const clipped = String(raw ?? '').slice(0, bounds.maxQueryLength);
  return clipped.replace(/\s+/g, ' ').trim();
}

export function knowledgePinnedIds(brain) {
  if (!brain) return [];
  return sanitizeKnowledgeState(brain.knowledgeState).pins.slice();
}

function encodePart(value) {
  return encodeURIComponent(String(value ?? '')).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function hash8(text) {
  let h = 0x811c9dc5;
  const str = String(text ?? '');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function uniqueStrings(values) {
  const seen = new Set();
  const out = [];
  for (const value of values) {
    const v = norm(value);
    if (!v) continue;
    const key = v.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}

function originPlain(rec) {
  if (!rec) return 'learned';
  if (rec.originalReply && rec.originalReply !== rec.reply) return 'corrected';
  const origin = rec.provenance?.origin || 'teach';
  if (origin === 'fixAnswer' || origin === 'chat-fix') return 'fixed in chat';
  if (origin === 'conversation-passive') return 'learned from chat';
  if (origin === 'conversation-correction') return 'corrected from chat';
  if (origin === 'seed') return 'taught from seeds';
  if (origin === 'migrated-v1' || origin === 'migrated') return 'migrated';
  return 'taught';
}

function factWording(fact) {
  if (!fact) return '';
  const explicit = norm(fact.wording);
  if (explicit) return explicit;
  const bits = [fact.subject, fact.property, fact.object, fact.value].map(norm).filter(Boolean);
  if (bits.length) return uniqueStrings(bits).join(' ');
  return 'Learned fact';
}

function factTypeLabel(fact) {
  const relation = String(fact?.relation || '');
  if (relation === 'comparison') return 'Comparison fact';
  if (relation === 'category') return 'Category fact';
  if (relation === 'category-property') return 'Category property fact';
  if (relation === 'quantity') return 'Quantity fact';
  if (relation.startsWith('percent-')) return 'Percent fact';
  if (/time/.test(relation)) return 'Time fact';
  if (/quantifier|rule/.test(relation)) return 'Rule fact';
  if (/estimate|bound/.test(relation)) return 'Estimate fact';
  return 'Fact';
}

function recordIsFixed(rec) {
  return rec?.kind === 'corrected' ||
    (rec?.revisions?.length || 0) > 1 ||
    (rec?.corrections?.length || 0) > 0 ||
    (typeof rec?.originalReply === 'string' && rec.originalReply !== '' && rec.originalReply !== rec.reply);
}

function cleanHistoryList(brain) {
  const list = typeof brain?.historyList === 'function' ? brain.historyList() : [];
  return list.map(entry => ({
    id: entry.id, turn: entry.turn, at: entry.at, kind: entry.kind,
    input: entry.input, reply: entry.reply, detail: entry.detail, status: entry.status
  }));
}

function historyExact(history, terms) {
  const wanted = new Set(terms.map(lower).filter(t => t.length >= 2));
  if (!wanted.size) return [];
  const out = [];
  for (const entry of history) {
    const input = lower(entry.input);
    const reply = lower(entry.reply);
    if (wanted.has(input) || wanted.has(reply)) out.push(entry);
    if (out.length >= 10) break;
  }
  return out;
}

function historyByWord(history, word) {
  const w = lower(word);
  if (w.length < 2) return [];
  const re = wordRe(w);
  const out = [];
  for (const entry of history) {
    if (re.test(entry.input) || re.test(entry.reply)) out.push(entry);
    if (out.length >= 10) break;
  }
  return out;
}

function mergeHistory(...lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    for (const entry of list || []) {
      if (!entry || seen.has(entry.id)) continue;
      seen.add(entry.id);
      out.push(entry);
      if (out.length >= 10) return out;
    }
  }
  return out;
}

function layerSourcePlain(source) {
  if (source === 'fixAnswer') return 'fixed';
  if (source === 'teach') return 'taught';
  if (source === 'seed') return 'taught from seeds';
  if (source === 'conversation-passive') return 'learned from chat';
  return 'learned';
}

function makeItem(fields, bounds) {
  const builtFrom = uniqueStrings((fields.builtFrom || []).map(line => cap(line, 240))).slice(0, bounds.maxBuiltFrom);
  const warningReasons = uniqueStrings(fields.warningReasons || []);
  const fullText = cap(String(fields.fullText ?? '').split(/\r?\n/).map(line => norm(line)).filter(Boolean).join('\n'), bounds.maxTextLength);
  const title = cap(norm(fields.title), bounds.maxTextLength);
  const preview = cap(norm(fields.preview), bounds.maxPreviewLength);
  const input = cap(norm(fields.input), bounds.maxTextLength);
  const reply = cap(norm(fields.reply), bounds.maxTextLength);
  const why = cap(norm(fields.why), bounds.maxTextLength);
  const searchParts = (fields.searchParts || [title, preview, fullText, input, reply]).filter(Boolean);
  return {
    id: fields.id,
    kind: fields.kind,
    typeLabel: fields.typeLabel,
    title,
    preview,
    input,
    reply,
    fullText,
    at: typeof fields.at === 'string' ? cap(fields.at, 40) : '',
    turn: Number.isInteger(fields.turn) && fields.turn >= 0 ? fields.turn : null,
    warning: warningReasons.length > 0,
    warningReasons,
    builtFrom,
    why,
    layers: Array.isArray(fields.layers) ? fields.layers.slice(0, 8) : [],
    history: Array.isArray(fields.history) ? fields.history.slice(0, 10) : [],
    role: fields.role || null,
    dreamId: typeof fields.dreamId === 'string' ? fields.dreamId : null,
    searchText: cap(searchParts.join(' ').toLowerCase(), bounds.maxTextLength * 2)
  };
}

function buildItems(brain, bounds) {
  if (!brain || typeof brain !== 'object') return [];
  const items = [];
  const records = typeof brain.store?.all === 'function' ? brain.store.all().filter(r => r && r.kind !== 'equivalence') : [];
  const recById = new Map(records.map(rec => [rec.id, rec]));
  const facts = Array.isArray(brain.factEntries) ? brain.factEntries : [];
  const history = cleanHistoryList(brain);
  const chat = Array.isArray(brain.chat) ? brain.chat : [];
  const layersByInput = new Map();
  const rawMessages = brain.layerState?.messages;
  if (rawMessages && typeof rawMessages === 'object') {
    for (const entry of Object.values(rawMessages)) {
      if (!entry || !Array.isArray(entry.layers)) continue;
      const key = lower(entry.input || entry.layers[0]?.input || '');
      if (!key) continue;
      if (!layersByInput.has(key)) layersByInput.set(key, []);
      for (const layer of entry.layers) if (layer && typeof layer.text === 'string') layersByInput.get(key).push(layer);
    }
  }

  // Conflicts on the same taught input are visible in the item warning.
  const repliesByInput = new Map();
  for (const rec of records) {
    const key = lower(rec.input);
    if (!key) continue;
    if (!repliesByInput.has(key)) repliesByInput.set(key, new Set());
    repliesByInput.get(key).add(lower(rec.reply));
  }
  const hasConflict = rec => {
    const set = repliesByInput.get(lower(rec?.input));
    return !!(set && set.size > 1);
  };
  const recWarnings = rec => {
    const reasons = [];
    if (!rec) return reasons;
    if (rec.withdrawn) reasons.push('withdrawn from answers');
    if (hasConflict(rec)) reasons.push('conflicting replies');
    if (recordIsFixed(rec)) reasons.push('has a correction');
    return reasons;
  };
  const recHistory = new Map();
  const historyForRec = rec => {
    if (!rec) return [];
    if (!recHistory.has(rec.id)) recHistory.set(rec.id, historyExact(history, [rec.input, rec.reply]));
    return recHistory.get(rec.id);
  };

  // Facts can also conflict with another fact for the same subject and relation.
  const factGroups = new Map();
  for (const fact of facts) {
    const key = lower(fact?.subjectKey || fact?.subject) + '|' + String(fact?.relation || '') + '|' + (fact?.time?.key || '');
    if (!key || key === '|') continue;
    if (!factGroups.has(key)) factGroups.set(key, new Set());
    factGroups.get(key).add(lower(factWording(fact)));
  }
  const factWarnings = fact => {
    const reasons = [];
    if (!fact) return reasons;
    const rec = fact.recordId ? recById.get(fact.recordId) : null;
    for (const reason of recWarnings(rec)) reasons.push(reason);
    if (fact.polarity === 'negative' || fact.negative === true) reasons.push('negative fact');
    const key = lower(fact.subjectKey || fact.subject) + '|' + String(fact.relation || '') + '|' + (fact.time?.key || '');
    if (factGroups.get(key)?.size > 1) reasons.push('conflicting facts');
    return reasons;
  };

  // 1. Taught pairs and fixed replies, including their layers and corrections.
  for (const rec of records) {
    const fixed = recordIsFixed(rec);
    const input = norm(rec.input);
    const reply = norm(rec.reply);
    const layers = (layersByInput.get(lower(input)) || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    const guidance = (rec.guidance || []).map(g => norm(g.text)).filter(Boolean);
    const revisions = Array.isArray(rec.revisions) ? rec.revisions : [];
    const oldReplies = uniqueStrings(revisions.slice(0, -1).map(r => r?.reply)).filter(r => lower(r) !== lower(reply));
    const historyEntries = historyForRec(rec);
    const at = norm(rec.provenance?.updatedAt || rec.provenance?.createdAt ||
      revisions[revisions.length - 1]?.at || revisions[0]?.at || historyEntries[0]?.at || '');
    const turn = Number.isInteger(historyEntries[0]?.turn) ? historyEntries[0].turn : null;
    const warningReasons = recWarnings(rec);
    const builtFrom = [];
    if (fixed) builtFrom.push('You fixed the reply to "' + input + '".');
    else builtFrom.push('You taught "' + input + '" with the reply "' + reply + '".');
    if (oldReplies.length) builtFrom.push('Earlier reply: "' + oldReplies.join('", "') + '".');
    for (const g of guidance) builtFrom.push('Guidance: "' + g + '".');
    for (const layer of layers) {
      builtFrom.push('Layer: "' + norm(layer.text) + '"' +
        (layer.when ? ' when ' + norm(layer.when) : '') + ' (' + layerSourcePlain(layer.source) + ').');
    }
    if (rec.context?.after) builtFrom.push('Used only after: "' + norm(rec.context.after) + '".');
    if (rec.fact) builtFrom.push('Fact: "' + factWording(rec.fact) + '".');
    builtFrom.push('Source: ' + originPlain(rec) + '.' + (rec.support > 1 ? ' Confirmed ' + rec.support + ' times.' : ''));
    const layerText = layers.map(l => norm(l.text) + (l.when ? ' ' + norm(l.when) : '')).join(' ');
    const correctionText = (rec.corrections || []).flatMap(c => (c?.analysis?.spans || []).flatMap(span => [span.oldText, span.newText])).filter(Boolean).join(' ');
    const why = fixed
      ? 'The brain answers "' + input + '" with the corrected reply "' + reply + '" because you fixed it.' +
        (layers.length > 1 ? ' It keeps ' + layers.length + ' replies as layers and picks one that fits the question.' : '') +
        (warningReasons.includes('conflicting replies') ? ' Another taught reply exists for this same input, so this item carries a conflict warning.' : '')
      : 'The brain answers "' + input + '" with "' + reply + '" because you taught this pair.' +
        (warningReasons.includes('conflicting replies') ? ' Another taught reply exists for this same input, so this item carries a conflict warning.' : '');
    items.push(makeItem({
      id: 'exp:' + rec.id,
      kind: fixed ? 'fixed' : 'taught',
      typeLabel: fixed ? 'Fixed reply' : 'Taught pair',
      title: input || reply,
      preview: reply || input,
      input, reply,
      fullText: 'You typed: ' + input + '\nThe brain replies: ' + reply,
      at, turn, warningReasons, builtFrom, why,
      layers: layers.map(l => ({ id: l.id || '', text: norm(l.text), when: norm(l.when), source: layerSourcePlain(l.source), createdAt: l.createdAt || '' })),
      history: historyEntries,
      searchParts: [input, reply, rec.originalReply, ...oldReplies, ...guidance, layerText, correctionText, rec.fact ? factWording(rec.fact) : '', rec.context?.after || '']
    }, bounds));
  }

  // 2. Facts and their lineage.
  facts.forEach((fact, index) => {
    if (!fact) return;
    const rec = fact.recordId ? recById.get(fact.recordId) : null;
    const wording = factWording(fact);
    const typeLabel = factTypeLabel(fact);
    const warningReasons = factWarnings(fact);
    const historyEntries = rec ? historyForRec(rec) : historyExact(history, [wording]);
    const at = norm(rec?.provenance?.updatedAt || rec?.provenance?.createdAt || historyEntries[0]?.at || '');
    const turn = Number.isInteger(historyEntries[0]?.turn) ? historyEntries[0].turn : null;
    const builtFrom = ['Fact wording: "' + wording + '".'];
    if (rec) builtFrom.push('From your example: "' + norm(rec.input) + '" -> "' + norm(rec.reply) + '".');
    const subject = norm(fact.subject);
    const object = norm(fact.object);
    const property = norm(fact.property);
    if (subject) builtFrom.push('Subject: "' + subject + '".' + (object ? ' Object: "' + object + '".' : '') + (property ? ' Property: "' + property + '".' : ''));
    if (fact.comparative || fact.scale) builtFrom.push('Relation: ' + [norm(fact.comparative), fact.scale ? 'on ' + norm(fact.scale) : ''].filter(Boolean).join(' ') + '.');
    if (fact.quantityValue !== undefined || fact.quantityUnit) {
      builtFrom.push('Quantity: ' + [fact.quantityValue, fact.quantityUnit].filter(v => v !== undefined && v !== null && v !== '').map(norm).filter(Boolean).join(' ') + '.');
    }
    if (fact.time && typeof fact.time === 'object' && (fact.time.label || fact.time.at)) builtFrom.push('Time: ' + norm(fact.time.label || fact.time.at) + '.');
    if (rec?.guidance?.length) builtFrom.push('Guidance: "' + rec.guidance.map(g => norm(g.text)).filter(Boolean).join('; ') + '".');
    if (rec) builtFrom.push('Source: ' + originPlain(rec) + '. Support: ' + (fact.support || rec.support || 1) + '.');
    let why = 'This fact answers questions about "' + (subject || wording) + '" because you taught "' + wording + '".';
    const relation = String(fact.relation || '');
    if (relation === 'comparison') why += ' It compares "' + subject + '" with "' + object + '", so comparison questions can use it.';
    else if (relation === 'category') why += ' It places "' + subject + '" in "' + object + '", so category questions can use it.';
    else if (relation === 'category-property') why += ' It links a property to a category, so category questions can use it.';
    else if (relation === 'quantity') why += ' It records an amount, so quantity questions can use it when the units match.';
    else if (relation.startsWith('percent-')) why += ' It records a percent relation, so percent questions can use it when the base matches.';
    else if (warningReasons.includes('negative fact')) why += ' It is stored as a negative fact, so it answers negative questions only.';
    else why += ' It is used as a taught fact when a question matches its wording.';
    if (warningReasons.includes('conflicting facts')) why += ' Another fact gives a different value for the same subject and relation, so this item carries a conflict warning.';
    const factId = 'fact:' + (rec ? rec.id : 'learned') + ':' + index;
    items.push(makeItem({
      id: factId,
      kind: 'fact',
      typeLabel,
      title: wording,
      preview: rec ? 'From: ' + norm(rec.input) : typeLabel,
      input: rec ? norm(rec.input) : '',
      reply: rec ? norm(rec.reply) : '',
      fullText: wording,
      at, turn, warningReasons, builtFrom, why,
      history: historyEntries,
      searchParts: [wording, typeLabel, subject, object, property, rec?.input || '', rec?.reply || '']
    }, bounds));
  });

  // 3. Chains derived from taught comparison and category facts.
  const makeChain = (id, typeLabel, chainFacts) => {
    const uniqueFacts = [];
    const seenFact = new Set();
    for (const fact of chainFacts) {
      if (!fact || seenFact.has(fact)) continue;
      seenFact.add(fact);
      uniqueFacts.push(fact);
    }
    if (uniqueFacts.length < 2) return;
    const wordings = uniqueFacts.map(factWording);
    const sources = uniqueFacts.map(f => (f.recordId ? recById.get(f.recordId) : null)).filter(Boolean);
    const warningReasons = uniqueFacts.flatMap(factWarnings);
    const builtFrom = [];
    for (const fact of uniqueFacts) builtFrom.push('Fact: "' + factWording(fact) + '".');
    for (const rec of sources) builtFrom.push('From your example: "' + norm(rec.input) + '" -> "' + norm(rec.reply) + '".');
    const historyEntries = mergeHistory(...sources.map(historyForRec), historyExact(history, wordings));
    const at = norm(sources[0]?.provenance?.updatedAt || sources[0]?.provenance?.createdAt || historyEntries[0]?.at || '');
    const turn = Number.isInteger(historyEntries[0]?.turn) ? historyEntries[0].turn : null;
    const fullText = wordings.map((w, i) => (i === 0 ? '' : 'Then: ') + w).join('\n');
    const kindWord = typeLabel.toLowerCase();
    const why = 'This chain joins ' + uniqueFacts.length + ' facts you taught: ' +
      wordings.map(w => '"' + w + '"').join(' then ') +
      '. Each step comes from a taught fact, so the chain answers only when every step is present.';
    items.push(makeItem({
      id: 'chain:' + encodePart(typeLabel) + ':' + hash8(uniqueFacts.map(f => factWording(f)).join('|')),
      kind: 'chain',
      typeLabel,
      title: wordings.join(' then '),
      preview: 'Chain of ' + uniqueFacts.length + ' facts',
      input: norm(uniqueFacts[0].subject),
      reply: norm(uniqueFacts[uniqueFacts.length - 1].object),
      fullText,
      at, turn, warningReasons, builtFrom, why,
      history: historyEntries,
      searchParts: [typeLabel, kindWord, ...wordings, ...sources.flatMap(r => [r.input, r.reply])]
    }, bounds));
  };

  const comparisonByScale = new Map();
  const categoryLinks = [];
  for (const fact of facts) {
    if (!fact) continue;
    if (fact.relation === 'comparison') {
      const scale = norm(fact.scale || fact.comparative || 'comparison').toLowerCase() || 'comparison';
      if (!comparisonByScale.has(scale)) comparisonByScale.set(scale, []);
      comparisonByScale.get(scale).push(fact);
    } else if (fact.relation === 'category') {
      categoryLinks.push(fact);
    }
  }
  const entityKey = value => lower(value).replace(/^(the|a|an)\s+/, '');
  let chainCount = 0;
  for (const group of comparisonByScale.values()) {
    if (chainCount >= 32) break;
    const adj = new Map();
    for (const fact of group) {
      const fromKey = entityKey(fact.subjectKey || fact.subject);
      const toKey = entityKey(fact.objectKey || fact.object);
      if (!fromKey || !toKey) continue;
      if (!adj.has(fromKey)) adj.set(fromKey, []);
      adj.get(fromKey).push({ toKey, fact });
    }
    const seenPaths = new Set();
    const walk = (startKey, factsPath, keys) => {
      if (chainCount >= 32) return;
      if (factsPath.length >= 2 && factsPath.length <= 4) {
        const pathKey = factsPath.map(f => factWording(f)).join('|');
        if (!seenPaths.has(pathKey)) {
          seenPaths.add(pathKey);
          makeChain('chain', 'Comparison chain', factsPath);
          chainCount++;
        }
      }
      if (factsPath.length >= 4) return;
      const edges = adj.get(keys[keys.length - 1]) || [];
      for (const edge of edges) {
        if (keys.includes(edge.toKey)) continue;
        if (factsPath.includes(edge.fact)) continue;
        walk(startKey, [...factsPath, edge.fact], [...keys, edge.toKey]);
      }
    };
    for (const startKey of adj.keys()) walk(startKey, [], [startKey]);
  }
  if (categoryLinks.length) {
    const adj = new Map();
    for (const fact of categoryLinks) {
      const fromKey = entityKey(fact.subjectKey || fact.subject);
      const toKey = entityKey(fact.objectKey || fact.object);
      if (!fromKey || !toKey) continue;
      if (!adj.has(fromKey)) adj.set(fromKey, []);
      adj.get(fromKey).push({ toKey, fact });
    }
    const seenPaths = new Set();
    const walkCat = (factsPath, keys) => {
      if (chainCount >= 48) return;
      if (factsPath.length >= 2 && factsPath.length <= 4) {
        const pathKey = factsPath.map(f => factWording(f)).join('|');
        if (!seenPaths.has(pathKey)) {
          seenPaths.add(pathKey);
          makeChain('chain', 'Category chain', factsPath);
          chainCount++;
        }
      }
      if (factsPath.length >= 4) return;
      const edges = adj.get(keys[keys.length - 1]) || [];
      for (const edge of edges) {
        if (keys.includes(edge.toKey) || factsPath.includes(edge.fact)) continue;
        walkCat([...factsPath, edge.fact], [...keys, edge.toKey]);
      }
    };
    for (const startKey of adj.keys()) walkCat([], [startKey]);
    // Member -> category -> category property chains.
    for (const prop of facts.filter(f => f && f.relation === 'category-property')) {
      const propKey = entityKey(prop.subjectKey || prop.subject);
      for (const link of categoryLinks) {
        if (chainCount >= 48) break;
        const catKey = entityKey(link.objectKey || link.object);
        if (propKey && catKey && propKey === catKey) {
          makeChain('chain', 'Category property chain', [link, prop]);
          chainCount++;
        }
      }
    }
  }

  // 4. Conversation turns.
  chat.forEach((msg, index) => {
    if (!msg || typeof msg.text !== 'string') return;
    const text = norm(msg.text);
    if (!text) return;
    const linked = msg.experienceId ? recById.get(msg.experienceId) : null;
    const isUser = msg.role === 'user';
    const historyEntries = mergeHistory(
      historyExact(history, isUser ? [text] : [text, linked?.input, linked?.reply]),
      []
    );
    const turn = Number.isInteger(msg.turn) ? msg.turn : (Number.isInteger(historyEntries[0]?.turn) ? historyEntries[0].turn : null);
    const at = norm(msg.at || historyEntries[0]?.at || '');
    const warningReasons = [];
    const builtFrom = [];
    let typeLabel;
    let why;
    if (isUser) {
      typeLabel = 'Your message';
      why = 'This is what you typed in chat' + (turn != null ? ' on turn ' + turn : '') + '. It is your own wording, not an answer.';
      builtFrom.push('You typed this message in chat' + (at ? ' at ' + at : '') + '.');
    } else {
      const corrected = msg.kind === 'corrected' || msg.replyKind === 'corrected';
      const unsure = !!(msg.abstained || msg.systemNotice || msg.kind === 'status');
      typeLabel = corrected ? 'Corrected reply' : unsure ? 'Unsure reply' : 'Brain reply';
      if (corrected) warningReasons.push('reply was corrected');
      if (unsure) warningReasons.push('no learned answer');
      if (corrected) why = 'You corrected this reply, so the brain shows the corrected wording.';
      else if (unsure) why = 'The brain did not have a learned answer that matched this turn, so it stayed honest and showed a notice.';
      else if (linked) why = 'The brain gave this reply from your taught example "' + norm(linked.input) + '" -> "' + norm(linked.reply) + '".';
      else why = 'The brain gave this reply from its learned language for this turn.';
      builtFrom.push('The brain replied in chat' + (at ? ' at ' + at : '') + '.');
      if (linked) builtFrom.push('Linked example: "' + norm(linked.input) + '" -> "' + norm(linked.reply) + '".');
      if (msg.layerUsed?.text) builtFrom.push('Layer used: "' + norm(msg.layerUsed.text) + '".');
      if (msg.correctedFrom || msg.originalText) builtFrom.push('Earlier reply: "' + norm(msg.correctedFrom || msg.originalText) + '".');
      if (msg.whyAnswer?.explanation) builtFrom.push('Explanation shown: "' + norm(msg.whyAnswer.explanation) + '".');
      if (msg.systemNotice?.text) builtFrom.push('Notice shown: "' + norm(msg.systemNotice.text) + '".');
    }
    items.push(makeItem({
      id: 'turn:' + encodePart(msg.id || String(index + 1)),
      kind: 'conversation',
      typeLabel,
      title: text,
      preview: isUser ? 'You in chat' : (linked ? 'From: ' + norm(linked.input) : 'Brain in chat'),
      input: isUser ? text : (linked ? norm(linked.input) : ''),
      reply: isUser ? '' : text,
      fullText: (isUser ? 'You: ' : 'Brain: ') + text,
      at, turn, warningReasons, builtFrom, why, role: isUser ? 'user' : 'brain',
      history: historyEntries,
      searchParts: [text, typeLabel, linked?.input || '', linked?.reply || '', msg.layerUsed?.text || '', msg.systemNotice?.text || '', msg.whyAnswer?.explanation || '']
    }, bounds));
  });

  // 5. Learned words and category terms.
  const wordDisplay = new Map();
  const addWord = raw => {
    const display = norm(raw);
    const key = lower(display);
    if (!key || STOP_WORDS.has(key) || key.length > 80) return;
    if (!wordDisplay.has(key)) wordDisplay.set(key, display);
  };
  for (const token of brain.tokenizer?.tokens || []) {
    if (token && token.kind === 'word' && typeof token.text === 'string') addWord(token.text);
  }
  if (brain.conversationState?.words && typeof brain.conversationState.words === 'object') {
    for (const key of Object.keys(brain.conversationState.words)) addWord(key);
  }
  const unfamiliarWords = new Map();
  if (brain.unfamiliar && typeof brain.unfamiliar.values === 'function') {
    for (const entry of brain.unfamiliar.values()) {
      const display = norm(entry?.surface || entry?.key || '');
      if (!display) continue;
      addWord(display);
      unfamiliarWords.set(lower(display), display);
      if (entry?.key) unfamiliarWords.set(lower(entry.key), display);
    }
  }
  const categoryFacts = facts.filter(f => f && (f.relation === 'category' || f.relation === 'category-property'));
  const categoryByWord = new Map();
  for (const fact of categoryFacts) {
    const wording = factWording(fact);
    const terms = [fact.subject, fact.object, fact.property].filter(Boolean).flatMap(value => String(value).toLowerCase().split(/[^a-z0-9']+/)).filter(Boolean);
    for (const term of terms) {
      addWord(term);
      if (!categoryByWord.has(term)) categoryByWord.set(term, []);
      if (!categoryByWord.get(term).includes(wording)) categoryByWord.get(term).push(wording);
    }
  }
  const words = [...wordDisplay.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(0, bounds.maxWordItems);
  for (const [key, display] of words) {
    const re = wordRe(key);
    const examples = [];
    let exampleAt = '';
    let exampleTurn = null;
    for (const rec of records) {
      if (!re.test(rec.input) && !re.test(rec.reply)) continue;
      examples.push({ kind: 'taught', text: norm(rec.input) + ' -> ' + norm(rec.reply) });
      if (!exampleAt) exampleAt = norm(rec.provenance?.updatedAt || rec.provenance?.createdAt || '');
      if (examples.length >= 3) break;
    }
    if (examples.length < 3) {
      for (const msg of chat) {
        if (!re.test(msg.text)) continue;
        const turn = Number.isInteger(msg.turn) ? msg.turn : null;
        examples.push({ kind: 'chat', text: (msg.role === 'user' ? 'You: ' : 'Brain: ') + norm(msg.text) });
        if (!exampleAt) exampleAt = norm(msg.at || '');
        if (exampleTurn == null && turn != null) exampleTurn = turn;
        if (examples.length >= 3) break;
      }
    }
    const cats = categoryByWord.get(key) || [];
    const historyEntries = historyByWord(history, key);
    if (!exampleAt) exampleAt = norm(historyEntries[0]?.at || '');
    if (exampleTurn == null && Number.isInteger(historyEntries[0]?.turn)) exampleTurn = historyEntries[0].turn;
    const warningReasons = [];
    if (unfamiliarWords.has(key)) warningReasons.push('seen but not yet learned');
    if (historyEntries[0]?.status === 'undone') warningReasons.push('related action was undone');
    const builtFrom = [];
    for (const wording of cats) builtFrom.push('Category fact: "' + wording + '".');
    for (const ex of examples) builtFrom.push((ex.kind === 'taught' ? 'Seen in taught example: "' : 'Seen in chat: "') + ex.text + '".');
    if (!examples.length && !cats.length) builtFrom.push('This word is in the brain\'s learned vocabulary.');
    const why = cats.length
      ? 'This word is a category term because you taught "' + cats[0] + '". It helps category questions and word matching.'
      : 'This word is in the learned vocabulary because it appeared in your taught examples or chat. It is used as language evidence, not as a lookup key.';
    items.push(makeItem({
      id: 'word:' + encodePart(key),
      kind: 'word',
      typeLabel: cats.length ? 'Category word' : 'Learned word',
      title: display,
      preview: cats.length ? 'Category item: ' + cats[0] : (examples[0]?.text || 'Learned word'),
      input: display,
      reply: examples[0]?.text || '',
      fullText: display + (cats.length ? '\nCategory item: ' + cats.join('; ') : '') + (examples.length ? '\nExamples: ' + examples.map(e => e.text).join('; ') : ''),
      at: exampleAt, turn: exampleTurn,
      warningReasons, builtFrom, why,
      history: historyEntries,
      searchParts: [display]
    }, bounds));
  }

  // 6. Dream threads from the dream topic feature.
  const dreams = Array.isArray(brain.dreamState?.dreams) ? brain.dreamState.dreams : [];
  for (const dream of dreams) {
    if (!dream || typeof dream !== 'object' || typeof dream.id !== 'string') continue;
    const messages = Array.isArray(dream.messages) ? dream.messages : [];
    const title = norm(dream.title) || 'Dream';
    const firstText = norm(messages[0]?.systemNotice?.text || messages[0]?.text || '');
    const topicText = norm(dream.topic) || firstText || 'A dream is waiting for words.';
    const sourceLines = (Array.isArray(dream.sources) ? dream.sources : [])
      .map(source => (String(source?.kind || '') + ': ' + String(source?.label || '')).trim())
      .filter(Boolean);
    const builtFrom = sourceLines.map(line => 'Mixed from learned piece: "' + line + '".');
    const transcript = messages.map(message =>
      (message?.role === 'user' ? 'You: ' : 'Brain: ') + norm(message?.text)
    ).filter(Boolean);
    const fullText = [topicText, ...transcript, ...sourceLines.map(line => 'Source: ' + line)].join('\n');
    items.push(makeItem({
      id: 'dream:' + dream.id,
      kind: 'dream',
      typeLabel: 'Dream',
      dreamId: dream.id,
      title: dream.title ? title : 'Dream',
      preview: topicText,
      input: topicText,
      reply: messages.filter(m => m?.role === 'brain').map(m => norm(m.text)).join(' '),
      fullText,
      at: norm(dream.createdAt),
      turn: null,
      warningReasons: [],
      builtFrom: builtFrom.length ? builtFrom : ['This dream has no learned pieces yet.'],
      why: builtFrom.length
        ? 'This dream topic was mixed from ' + sourceLines.length + ' learned ' + (sourceLines.length === 1 ? 'piece' : 'pieces') + '. Your replies stay in its own thread and use the normal rules.'
        : 'This dream was opened because no learned wording was ready yet. Teach a sentence shape to give it words.',
      history: [],
      searchParts: [title, topicText, ...sourceLines, ...messages.map(m => norm(m?.text)), norm(messages[0]?.systemNotice?.text || '')]
    }, bounds));
  }

  return items.slice(0, bounds.maxItems);
}

export function buildKnowledgeItems(brain, bounds = KNOWLEDGE_BOUNDS) {
  return buildItems(brain, bounds);
}

export function knowledgeItem(brain, id, bounds = KNOWLEDGE_BOUNDS) {
  if (!brain || typeof id !== 'string' || !isKnowledgePinId(id, bounds)) return null;
  const found = buildItems(brain, bounds).find(item => item.id === id);
  return found || null;
}

export function searchKnowledge(brain, { query = '', kind = 'all', warningOnly = false, limit = KNOWLEDGE_BOUNDS.maxResults } = {}, bounds = KNOWLEDGE_BOUNDS) {
  const started = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
  const clean = normalizeKnowledgeQuery(query, bounds);
  const kindFilter = KNOWLEDGE_KINDS.includes(kind) ? kind : 'all';
  const pins = knowledgePinnedIds(brain);
  const active = brain?.settings?.features?.knowledgeSearch !== false;
  const elapsed = () => {
    const now = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    return +(now - started).toFixed(2);
  };
  if (!active) {
    return {
      ok: false, reason: 'feature-off', message: 'Knowledge search is off.', query: clean, kind: kindFilter,
      warningOnly: !!warningOnly, total: 0, items: [], pinnedCount: pins.length, bounds: { ...bounds }, tookMs: elapsed()
    };
  }
  if (!clean) {
    if (kindFilter === 'dream') {
      const dreamItems = buildItems(brain, bounds).filter(item => item.kind === 'dream' && (!warningOnly || item.warning));
      const max = Number.isInteger(limit) && limit > 0 ? Math.min(limit, bounds.maxResults) : bounds.maxResults;
      const shown = dreamItems.slice(0, max);
      return {
        ok: true, query: '', kind: kindFilter, warningOnly: !!warningOnly, total: dreamItems.length,
        shown: shown.length, items: shown, pinnedCount: pins.length, bounds: { ...bounds }, tookMs: elapsed()
      };
    }
    return {
      ok: true, query: '', kind: kindFilter, warningOnly: !!warningOnly, total: 0, items: [],
      pinnedCount: pins.length, bounds: { ...bounds }, tookMs: elapsed(), note: 'Type at least one word to search.'
    };
  }
  const tokens = clean.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 16);
  const allItems = buildItems(brain, bounds);
  const pinnedSet = new Set(pins);
  const kindOrder = { taught: 0, fixed: 1, fact: 2, chain: 3, conversation: 4, word: 5, dream: 6 };
  const phrase = clean.toLowerCase();
  const hits = [];
  for (const item of allItems) {
    if (kindFilter !== 'all' && item.kind !== kindFilter) continue;
    if (warningOnly && !item.warning) continue;
    let matches = true;
    for (const token of tokens) {
      if (!item.searchText.includes(token)) { matches = false; break; }
    }
    if (!matches) continue;
    const title = item.title.toLowerCase();
    const search = item.searchText;
    let score = 0;
    if (pinnedSet.has(item.id)) score += 1000000;
    if (title === phrase) score += 5000;
    else if (title.startsWith(phrase)) score += 2000;
    else if (title.includes(phrase)) score += 1000;
    if (search.includes(phrase)) score += 200;
    hits.push({ item, score });
  }
  hits.sort((a, b) =>
    b.score - a.score ||
    kindOrder[a.item.kind] - kindOrder[b.item.kind] ||
    a.item.title.localeCompare(b.item.title) ||
    a.item.id.localeCompare(b.item.id));
  const max = Number.isInteger(limit) && limit > 0 ? Math.min(limit, bounds.maxResults) : bounds.maxResults;
  const shown = hits.slice(0, max).map(hit => hit.item);
  return {
    ok: true, query: clean, kind: kindFilter, warningOnly: !!warningOnly,
    total: hits.length, shown: shown.length, items: shown,
    pinnedCount: pins.length, bounds: { ...bounds }, tookMs: elapsed()
  };
}
