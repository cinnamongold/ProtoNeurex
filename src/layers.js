// Layered replies: one message can have several learned replies, selected by
// the circumstances of the moment (previous topic, time of day, conversation
// stage) or by a context the owner states in words. Layers change wording and
// reply choice only; they never store or change facts.

export const LAYER_BOUNDS = Object.freeze({
  maxMessages: 512,
  maxLayers: 1024,
  maxText: 600,
  maxWhen: 200
});

const LIFE_WORDS = new Set([
  'a', 'an', 'the', 'this', 'that', 'these', 'those', 'is', 'are', 'was', 'were', 'be', 'been',
  'being', 'am', 'do', 'does', 'did', 'has', 'have', 'had', 'can', 'could', 'would', 'should',
  'will', 'shall', 'may', 'might', 'must', 'what', 'which', 'who', 'whom', 'whose', 'where',
  'when', 'why', 'how', 'i', 'you', 'he', 'she', 'it', 'we', 'they', 'me', 'him', 'her', 'us',
  'them', 'my', 'your', 'his', 'its', 'our', 'their', 'to', 'of', 'in', 'on', 'at', 'by', 'for',
  'with', 'from', 'and', 'or', 'but', 'not', 'no', 'yes', 'if', 'then', 'so', 'as', 'about',
  'into', 'over', 'under', 'near', 'beside', 'inside', 'outside', 'there', 'here', 'very',
  'really', 'just', 'too', 'also', 'please', 'tell', 'me', 'know', 'let', 'say', 'said', 'ask',
  'asked', 'talk', 'talking', 'speak', 'speaking', 'chat', 'chatting', 'topic', 'question'
]);

function isObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function cleanText(v, max = LAYER_BOUNDS.maxText) {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}
function words(text) {
  return String(text ?? '').toLowerCase().match(/[\p{L}][\p{L}'-]*/gu) || [];
}

export function normalizeLayerInput(text) {
  return cleanText(text, 600).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function topicTokens(text) {
  const out = [];
  const seen = new Set();
  for (const w of words(text)) {
    if (w.length < 3 || LIFE_WORDS.has(w) || seen.has(w)) continue;
    seen.add(w);
    out.push(w);
    if (out.length >= 10) break;
  }
  return out;
}

export function topicKey(text) {
  return topicTokens(text).join(' ');
}

export function timeOfDay(now = new Date().toISOString()) {
  const d = new Date(now);
  const h = Number.isNaN(d.getTime()) ? 12 : d.getUTCHours();
  if (h < 5) return 'night';
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  if (h < 21) return 'evening';
  return 'night';
}

export function emptyLayerState() {
  return { version: 1, nextId: 1, nextOrder: 1, messages: {} };
}

function normalizeStoredCircumstance(raw) {
  if (!isObject(raw)) return { fixedText: '', timeOfDay: null, topic: null, stage: null };
  const stage = raw.stage === 'first' || raw.stage === 'later' ? raw.stage : null;
  const time = ['morning', 'afternoon', 'evening', 'night'].includes(raw.timeOfDay) ? raw.timeOfDay : null;
  const topic = raw.topic ? cleanText(raw.topic, 120).toLowerCase() : null;
  return { fixedText: normalizeLayerInput(raw.fixedText), timeOfDay: time, topic, stage };
}

export function restoreLayerState(raw) {
  const next = emptyLayerState();
  if (!isObject(raw) || !isObject(raw.messages)) return next;
  next.nextId = Number.isInteger(raw.nextId) && raw.nextId > 1 ? raw.nextId : 1;
  next.nextOrder = Number.isInteger(raw.nextOrder) && raw.nextOrder > 1 ? raw.nextOrder : 1;
  let total = 0;
  for (const [key, entry] of Object.entries(raw.messages)) {
    if (!isObject(entry) || !Array.isArray(entry.layers)) continue;
    if (total >= LAYER_BOUNDS.maxLayers) break;
    const input = cleanText(entry.input, 600);
    const nkey = normalizeLayerInput(input || key);
    if (!nkey) continue;
    const layers = [];
    for (const l of entry.layers) {
      if (!isObject(l) || typeof l.text !== 'string' || !l.text.trim()) continue;
      if (total >= LAYER_BOUNDS.maxLayers) break;
      const id = typeof l.id === 'string' && l.id ? l.id : 'layer_' + (next.nextId++);
      const num = Number.parseInt(id.replace(/^layer_/, ''), 10);
      if (Number.isFinite(num) && num >= next.nextId) next.nextId = num + 1;
      const order = Number.isInteger(l.order) && l.order > 0 ? l.order : next.nextOrder++;
      if (order >= next.nextOrder) next.nextOrder = order + 1;
      const when = cleanText(l.when, LAYER_BOUNDS.maxWhen);
      const parsed = when ? parseWhen(when) : null;
      layers.push({
        id,
        input,
        inputKey: nkey,
        text: cleanText(l.text, LAYER_BOUNDS.maxText),
        when,
        stated: !!parsed && (!!l.stated || !!l.when),
        circumstance: normalizeStoredCircumstance(l.circumstance),
        source: typeof l.source === 'string' ? cleanText(l.source, 40) : 'teach',
        createdAt: typeof l.createdAt === 'string' ? l.createdAt : '',
        order,
        support: Number.isFinite(l.support) ? Math.max(1, Math.trunc(l.support)) : 1
      });
      total += 1;
    }
    if (layers.length) {
      layers.sort((a, b) => a.order - b.order);
      next.messages[nkey] = { input, layers };
    }
  }
  return next;
}

export function countLayers(state) {
  if (!isObject(state) || !isObject(state.messages)) return 0;
  let n = 0;
  for (const entry of Object.values(state.messages)) n += Array.isArray(entry?.layers) ? entry.layers.length : 0;
  return n;
}

export function allLayers(state) {
  const out = [];
  if (!isObject(state) || !isObject(state.messages)) return out;
  for (const entry of Object.values(state.messages)) {
    if (Array.isArray(entry?.layers)) out.push(...entry.layers);
  }
  return out.sort((a, b) => a.order - b.order);
}

export function findLayer(state, layerId) {
  return allLayers(state).find(l => l.id === layerId) || null;
}

export function layersForInput(state, input) {
  const key = normalizeLayerInput(input);
  const entry = isObject(state?.messages) ? state.messages[key] : null;
  return entry && Array.isArray(entry.layers) ? entry.layers.slice().sort((a, b) => b.order - a.order) : [];
}

// Parse an owner-stated context such as "when I ask at night" or
// "when we talk about the box". Only recognized fields constrain matching.
export function parseWhen(when) {
  const cleaned = cleanText(when, LAYER_BOUNDS.maxWhen);
  if (!cleaned) return null;
  const raw = /^when\b/i.test(cleaned) ? cleaned.replace(/^when[:\s]+/i, 'when ') : ('when ' + cleaned);
  let time = null;
  const timeMatch = raw.match(/\b(morning|afternoon|evening|night)\b/i);
  if (timeMatch) time = timeMatch[1].toLowerCase();
  let stage = null;
  if (/\b(first exchange|first time|first message|first turn|start of (?:the )?conversation|beginning of (?:the )?conversation)\b/i.test(raw)) stage = 'first';
  else if (/\b(later|later on|after that|follow[- ]?up|second time|next time|again)\b/i.test(raw)) stage = 'later';
  let topic = null;
  const patterns = [
    /(?:talk|talking|speak|speaking|chat|chatting|ask|asking|asked|question|questions)\s+about\s+((?:the|a|an)\s+)?([^,.;?!]+)/i,
    /\babout\s+((?:the|a|an)\s+)?([^,.;?!]+)/i,
    /\b(?:topic|subject)\s+is\s+((?:the|a|an)\s+)?([^,.;?!]+)/i,
    /\bdiscuss(?:ing)?\s+((?:the|a|an)\s+)?([^,.;?!]+)/i,
    /\bmention(?:ing)?\s+((?:the|a|an)\s+)?([^,.;?!]+)/i
  ];
  for (const re of patterns) {
    const m = raw.match(re);
    if (!m) continue;
    const phrase = String(m[2] || '').replace(/\b(?:at|in|during)\s+(?:the\s+)?(?:morning|afternoon|evening|night)\b.*$/i, '');
    const keys = topicTokens(phrase);
    if (keys.length) { topic = keys.join(' '); break; }
  }
  if (!time && !stage && !topic) return null;
  return { raw, timeOfDay: time, topic, stage };
}

// Split "when I ask at night, <message>" or "<message> (when I ask at night)".
// Only strips a prefix when the words name a recognized context.
export function splitWhenFromText(text) {
  const raw = cleanText(text, 900);
  if (!raw) return { text: '', when: '' };
  const prefix = raw.match(/^(when\b[^,:;]+?)\s*[,:]\s*(.+)$/i);
  if (prefix) {
    const parsed = parseWhen(prefix[1]);
    if (parsed && (parsed.timeOfDay || parsed.stage || parsed.topic)) return { text: prefix[2].trim(), when: parsed.raw };
  }
  const suffix = raw.match(/^(.+?)\s*[\[(](when\b[^\])]+)[\])]\s*$/i);
  if (suffix) {
    const parsed = parseWhen(suffix[1]);
    if (parsed && (parsed.timeOfDay || parsed.stage || parsed.topic)) return { text: suffix[1].trim(), when: parsed.raw };
  }
  return { text: raw, when: '' };
}

export function momentFrom({ now = new Date().toISOString(), prevText = '', userTurns = 0 } = {}) {
  return {
    timeOfDay: timeOfDay(now),
    topic: topicKey(prevText) || null,
    stage: userTurns > 0 ? 'later' : 'first'
  };
}

export function makeLayer({ input, text, when = '', moment, now = new Date().toISOString(), source = 'teach', createdAt = '', order = 0 } = {}) {
  const cleanInput = cleanText(input, 600);
  const inputKey = normalizeLayerInput(cleanInput);
  const cleanReply = cleanText(text, LAYER_BOUNDS.maxText);
  const parsed = parseWhen(when);
  const baseMoment = moment || { timeOfDay: timeOfDay(now), topic: null, stage: 'first' };
  let circumstance;
  if (parsed) {
    circumstance = {
      fixedText: inputKey,
      timeOfDay: parsed.timeOfDay,
      topic: parsed.topic,
      stage: parsed.stage
    };
  } else {
    circumstance = {
      fixedText: inputKey,
      timeOfDay: baseMoment.timeOfDay || null,
      topic: baseMoment.topic || null,
      stage: baseMoment.stage || null
    };
  }
  return {
    id: '', input: cleanInput, inputKey, text: cleanReply,
    when: parsed ? parsed.raw : '', stated: !!parsed,
    circumstance,
    source: cleanText(source, 40),
    createdAt: createdAt || now,
    order,
    support: 1
  };
}

function circumstanceSignature(layer) {
  const c = layer.circumstance || {};
  return JSON.stringify([layer.stated ? 1 : 0, c.fixedText || '', c.timeOfDay || '', c.topic || '', c.stage || '', layer.when || '']);
}

export function addLayer(state, fields) {
  const next = state || emptyLayerState();
  if (!isObject(next.messages)) next.messages = {};
  if (!Number.isInteger(next.nextId) || next.nextId < 1) next.nextId = 1;
  if (!Number.isInteger(next.nextOrder) || next.nextOrder < 1) next.nextOrder = 1;
  const draft = makeLayer(fields);
  if (!draft.inputKey || !draft.text) return { state: next, layer: null, added: false, reason: 'empty-layer' };
  const entry = next.messages[draft.inputKey] || { input: draft.input, layers: [] };
  if (!Array.isArray(entry.layers)) entry.layers = [];
  const sig = circumstanceSignature(draft);
  const existing = entry.layers.find(l => normalizeLayerInput(l.text) === normalizeLayerInput(draft.text) && circumstanceSignature(l) === sig);
  if (existing) {
    existing.support = Math.min(10000, (existing.support || 1) + 1);
    existing.createdAt = draft.createdAt;
    existing.order = next.nextOrder++;
    return { state: next, layer: existing, added: false, deduped: true };
  }
  const layer = { ...draft, id: 'layer_' + (next.nextId++), order: next.nextOrder++ };
  entry.layers.push(layer);
  next.messages[draft.inputKey] = entry;
  // Bounded eviction: oldest layer by order is removed first.
  let total = countLayers(next);
  while (total > LAYER_BOUNDS.maxLayers) {
    let victim = null, victimKey = null;
    for (const [key, e] of Object.entries(next.messages)) {
      for (const l of e.layers || []) {
        if (!victim || l.order < victim.order) { victim = l; victimKey = key; }
      }
    }
    if (!victim) break;
    next.messages[victimKey].layers = next.messages[victimKey].layers.filter(l => l.id !== victim.id);
    if (!next.messages[victimKey].layers.length) delete next.messages[victimKey];
    total -= 1;
  }
  const keys = Object.keys(next.messages);
  while (keys.length > LAYER_BOUNDS.maxMessages) {
    const first = keys.shift();
    delete next.messages[first];
  }
  return { state: next, layer, added: true, deduped: false };
}

export function publicLayer(layer) {
  return {
    id: layer.id, input: layer.input, text: layer.text, when: layer.when,
    stated: !!layer.stated, circumstance: { ...layer.circumstance },
    label: layerLabel(layer), source: layer.source, createdAt: layer.createdAt, order: layer.order,
    support: layer.support || 1
  };
}

export function layerLabel(layer) {
  if (!layer) return '';
  const c = layer.circumstance || {};
  if (layer.stated && layer.when) return cleanText(layer.when, LAYER_BOUNDS.maxWhen);
  const parts = [];
  if (c.timeOfDay) parts.push(c.timeOfDay);
  if (c.topic) parts.push('topic ' + c.topic);
  if (c.stage) parts.push(c.stage === 'first' ? 'first exchange' : 'later');
  return parts.join(' · ') || 'default';
}

function textTokens(text) {
  return new Set([...words(text), ...topicTokens(text)]);
}

function topicMatches(topicKeyStr, moment, inputText) {
  const topicWords = topicTokens(topicKeyStr);
  if (!topicWords.length) return true;
  const combined = textTokens(`${inputText || ''} ${moment?.prevText || ''}`);
  const phrase = normalizeLayerInput(`${inputText || ''} ${moment?.prevText || ''}`);
  return topicWords.every(w => combined.has(w) || phrase.includes(w));
}

function matchStrict(layer, moment, inputText) {
  if (!layer || !layer.circumstance) return false;
  const c = layer.circumstance;
  if (layer.stated) {
    if (c.timeOfDay && c.timeOfDay !== moment.timeOfDay) return false;
    if (c.stage && c.stage !== moment.stage) return false;
    if (c.topic && !topicMatches(c.topic, moment, inputText)) return false;
    if (!c.timeOfDay && !c.stage && !c.topic) {
      const rawTokens = topicTokens(layer.when);
      if (rawTokens.length) return rawTokens.some(w => textTokens(`${inputText || ''} ${moment?.prevText || ''}`).has(w));
    }
    return true;
  }
  if (c.timeOfDay && c.timeOfDay !== moment.timeOfDay) return false;
  if (c.stage && c.stage !== moment.stage) return false;
  if (c.topic && !topicMatches(c.topic, moment, inputText)) return false;
  return true;
}

function specificity(layer) {
  const c = layer.circumstance || {};
  let score = 1; // the fixed message text
  if (layer.stated) score += 4;
  if (c.timeOfDay) score += 2;
  if (c.topic) score += 2;
  if (c.stage) score += 1;
  return score;
}

function fallbackScore(layer, moment, inputText) {
  const c = layer.circumstance || {};
  let score = 1;
  if (c.timeOfDay && c.timeOfDay === moment.timeOfDay) score += 2;
  if (c.topic && topicMatches(c.topic, moment, inputText)) score += 2;
  if (c.stage && c.stage === moment.stage) score += 1;
  return score;
}

// Resolve the best layer for this message and moment. Returns status none,
// win or tie. A tie means top-scoring matching layers disagree in wording.
export function resolveLayers(state, input, { now = new Date().toISOString(), prevText = '', userTurns = 0 } = {}) {
  const key = normalizeLayerInput(input);
  const entry = isObject(state?.messages) ? state.messages[key] : null;
  const layers = entry && Array.isArray(entry.layers) ? entry.layers : [];
  if (!layers.length) return { status: 'none', layer: null, options: [], matchedCount: 0, score: 0 };
  const moment = { timeOfDay: timeOfDay(now), stage: userTurns > 0 ? 'later' : 'first', prevText: prevText || '' };
  const byRecent = (a, b) => (b.order || 0) - (a.order || 0);
  let matched = layers.filter(l => matchStrict(l, moment, input)).map(l => ({ layer: l, score: specificity(l) }));
  if (!matched.length) {
    // No strict match: an unstated layer from the moment it was made stays
    // usable as a fallback when a named context does not apply.
    matched = layers.filter(l => !l.stated).map(l => ({ layer: l, score: fallbackScore(l, moment, input) }));
  }
  if (!matched.length) return { status: 'none', layer: null, options: [], matchedCount: 0, score: 0 };
  matched.sort((a, b) => b.score - a.score || byRecent(a.layer, b.layer));
  const topScore = matched[0].score;
  const top = matched.filter(m => m.score === topScore).map(m => m.layer).sort(byRecent);
  const distinctTexts = new Set(top.map(l => normalizeLayerInput(l.text)));
  // Layers with the same exact circumstance key supersede older wording:
  // a fix or correction wins there, while the older layer stays stored.
  const distinctKeys = new Set(top.map(l => circumstanceSignature(l)));
  if (top.length > 1 && distinctTexts.size > 1 && distinctKeys.size > 1) {
    return {
      status: 'tie', layer: null, score: topScore, matchedCount: matched.length,
      options: top.map(publicLayer)
    };
  }
  return {
    status: 'win', layer: top[0], score: topScore, matchedCount: matched.length,
    options: top.map(publicLayer)
  };
}

export function summarizeLayers(state, { active = true, lastUsed = null } = {}) {
  const layers = allLayers(state);
  return {
    mode: active ? 'layered' : 'replace',
    active: !!active,
    messages: isObject(state?.messages) ? Object.keys(state.messages).length : 0,
    totalLayers: layers.length,
    layers: layers.slice(-12).map(publicLayer),
    lastUsed: lastUsed ? publicLayer(lastUsed) : null,
    bounds: { ...LAYER_BOUNDS },
    rule: 'most specific matching circumstance key wins, then the most recent matching layer; equal disagreeing layers ask once'
  };
}
