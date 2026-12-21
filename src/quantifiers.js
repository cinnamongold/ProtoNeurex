// Safe rules with "all", "most", "some", "no" and "not all".
// Every rule is stored with the owner's strength word. Only "all" and "no"
// decide a plain yes/no question; weak strengths stay undecided. Only "all"
// links chain for certain answers. Cycles and contradictory rules refuse.

const QUANT_RE = /^(all|most|some|no)\s+(.+)$/i;
const NOT_ALL_RE = /^not\s+all\s+(.+)$/i;
const ARTICLE_RE = /^(?:a|an|the)\s+/i;

const IRREGULAR = {
  fish: 'fish', sheep: 'sheep', deer: 'deer', mice: 'mouse', geese: 'goose',
  men: 'man', women: 'woman', children: 'child', people: 'person',
  teeth: 'tooth', feet: 'foot', oxen: 'ox'
};

const VERB_BASE = {
  like: 'like', likes: 'like', love: 'love', loves: 'love',
  eat: 'eat', eats: 'eat', need: 'need', needs: 'need',
  want: 'want', wants: 'want', play: 'play', plays: 'play',
  read: 'read', reads: 'read', write: 'write', writes: 'write',
  make: 'make', makes: 'make', build: 'build', builds: 'build',
  see: 'see', sees: 'see', know: 'know', knows: 'know',
  use: 'use', uses: 'use', drink: 'drink', drinks: 'drink',
  drive: 'drive', drives: 'drive', ride: 'ride', rides: 'ride',
  wear: 'wear', wears: 'wear', carry: 'carry', carries: 'carry',
  bring: 'bring', brings: 'bring', fear: 'fear', fears: 'fear',
  hate: 'hate', hates: 'hate', fly: 'fly', flies: 'fly',
  swim: 'swim', swims: 'swim', run: 'run', runs: 'run',
  sing: 'sing', sings: 'sing', bark: 'bark', barks: 'bark',
  breathe: 'breathe', breathes: 'breathe', grow: 'grow', grows: 'grow',
  sleep: 'sleep', sleeps: 'sleep', jump: 'jump', jumps: 'jump',
  climb: 'climb', climbs: 'climb', hunt: 'hunt', hunts: 'hunt'
};
const VERB_FORMS = Object.keys(VERB_BASE).sort((a, b) => b.length - a.length).join('|');

function surface(text) {
  return String(text ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s"'`]+|[\s"'`?.!,;:]+$/g, '')
    .trim();
}

function lower(text) { return surface(text).toLowerCase(); }
function lowerFirst(text) { const s = surface(text); return s ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
function upperFirst(text) { const s = surface(text); return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

function singularizeWord(word) {
  const w = String(word || '').toLowerCase();
  if (!w) return '';
  if (IRREGULAR[w]) return IRREGULAR[w];
  if (w.endsWith('ies') && w.length > 3) return w.slice(0, -3) + 'y';
  if (/(?:ses|xes|zes|ches|shes)$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !/(?:ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

function quantKey(label) {
  const raw = lower(label).replace(ARTICLE_RE, '').trim();
  if (!raw) return '';
  const words = raw.split(/\s+/);
  if (words.length === 1) return singularizeWord(words[0]);
  return words.map((word, i) => i === words.length - 1 ? singularizeWord(word) : word).join(' ');
}

function cleanSubject(label) {
  return lower(label).replace(/^this\s+/, '').trim();
}

function quantifierFacts(facts) {
  return (facts || []).filter(f => f && f.relation === 'quantifier' && f.quantifier && f.subjectKey && f.quantifierPredicateKey);
}

function verbBase(word) {
  const w = lower(word);
  return VERB_BASE[w] || null;
}

function makeQuantifierFact(strength, word, subjectRaw, rest, wording) {
  let m, form, predicateRaw, verb = null, objectKey = '';
  if ((m = /^(.+?)\s+(?:are|is)\s+(.+)$/i.exec(rest))) {
    subjectRaw = m[1];
    predicateRaw = lower(m[2]);
    form = 'are';
    objectKey = quantKey(predicateRaw);
  } else if ((m = /^(.+?)\s+can\s+([a-z][a-z-]*)$/i.exec(rest))) {
    subjectRaw = m[1];
    predicateRaw = lower(m[2]);
    form = 'can';
    objectKey = verbBase(predicateRaw) || singularizeWord(predicateRaw);
  } else if ((m = /^(.+?)\s+(?:have|has)\s+(.+)$/i.exec(rest))) {
    subjectRaw = m[1];
    predicateRaw = lower(m[2]);
    form = 'have';
    objectKey = quantKey(predicateRaw);
  } else if ((m = new RegExp('^(.+?)\\s+(' + VERB_FORMS + ')\\s+(.+)$', 'i').exec(rest)) && verbBase(m[2])) {
    subjectRaw = m[1];
    verb = verbBase(m[2]);
    predicateRaw = lower(m[3]);
    form = 'verb';
    objectKey = verb + ' ' + quantKey(predicateRaw);
  } else if ((m = new RegExp('^(.+?)\\s+(' + VERB_FORMS + ')$', 'i').exec(rest)) && verbBase(m[2])) {
    subjectRaw = m[1];
    verb = verbBase(m[2]);
    predicateRaw = verb;
    form = 'can';
    objectKey = verb;
  } else {
    return null;
  }
  const subjectText = cleanSubject(subjectRaw);
  const subjectKey = quantKey(subjectText);
  if (!subjectText || !subjectKey || !objectKey) return null;
  const predicateKey = form === 'verb' ? objectKey : objectKey;
  const object = form === 'are' ? predicateRaw
    : form === 'can' ? predicateRaw
    : form === 'have' ? predicateRaw
    : verb + ' ' + predicateRaw;
  return {
    subject: subjectText,
    relation: 'quantifier',
    object,
    wording: lowerFirst(wording),
    kind: 'statement',
    subjectKey,
    quantifier: strength,
    quantifierWord: word,
    quantifierForm: form,
    quantifierVerb: verb,
    quantifierObjectKey: form === 'are' ? objectKey : '',
    quantifierPredicateKey: predicateKey,
    quantifierObject: predicateRaw
  };
}

export function parseQuantifierStatement(text) {
  const raw = String(text ?? '').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
  const wording = surface(raw);
  if (!wording || /\?\s*$/.test(raw)) return null;
  if (/^(?:what|which|where|when|who|whom|whose|why|how|is|are|was|were|do|does|did|could|would|should|will|can|has|have)\b/i.test(wording)) return null;
  let m, strength, word, rest;
  if ((m = NOT_ALL_RE.exec(wording))) {
    strength = 'not-all'; word = 'not all'; rest = m[1];
  } else if ((m = QUANT_RE.exec(wording))) {
    strength = m[1].toLowerCase();
    word = strength;
    rest = m[2];
  } else {
    return null;
  }
  if (/\b(?:never|cannot|can't|don't|doesn't|isn't|aren't)\b/i.test(rest)) return null;
  return makeQuantifierFact(strength, word, '', rest, wording);
}

// --- graph helpers ---------------------------------------------------------

function predicateKeyFor(fact) {
  if (fact.quantifierForm === 'verb') return String(fact.quantifierVerb || '') + ' ' + quantKey(fact.quantifierObject || fact.object);
  if (fact.quantifierForm === 'can') return verbBase(fact.quantifierObject || fact.object) || quantKey(fact.quantifierObject || fact.object);
  return quantKey(fact.quantifierObject || fact.object);
}

function normalizeFact(fact) {
  return {
    ...fact,
    subjectKey: fact.subjectKey || quantKey(fact.subject),
    quantifierPredicateKey: fact.quantifierPredicateKey || predicateKeyFor(fact),
    quantifierObjectKey: fact.quantifierObjectKey || (fact.quantifierForm === 'are' ? quantKey(fact.quantifierObject || fact.object) : '')
  };
}

function allIsAEdges(facts) {
  const edges = [];
  for (const raw of quantifierFacts(facts)) {
    const f = normalizeFact(raw);
    if (f.quantifierForm !== 'are' || f.quantifier !== 'all') continue;
    const toKey = f.quantifierObjectKey || quantKey(f.object);
    if (!toKey) continue;
    edges.push({
      fromKey: f.subjectKey, toKey,
      fromLabel: f.subject, toLabel: f.object,
      fact: f, kind: 'quantifier',
      text: lowerFirst(f.wording || (f.subject + ' are ' + f.object))
    });
  }
  return edges;
}

function categoryIsAEdges(facts) {
  const edges = [];
  for (const f of (facts || [])) {
    if (!f || f.relation !== 'category') continue;
    const fromKey = f.subjectKey || quantKey(f.subject);
    const toKey = f.objectKey || quantKey(f.object);
    if (!fromKey || !toKey) continue;
    edges.push({
      fromKey, toKey,
      fromLabel: f.subject, toLabel: f.object,
      fact: f, kind: 'category',
      text: lowerFirst(f.wording || (f.subject + ' is ' + f.object))
    });
  }
  return edges;
}

function pathInGraph(edges, fromKey, toKey, { maxEdges = 12 } = {}) {
  if (fromKey === toKey) return { edges: [] };
  const adj = new Map();
  for (const e of edges) {
    if (!adj.has(e.fromKey)) adj.set(e.fromKey, []);
    adj.get(e.fromKey).push(e);
  }
  const queue = [{ key: fromKey, edges: [] }];
  const seen = new Set([fromKey]);
  while (queue.length) {
    const cur = queue.shift();
    if (cur.edges.length >= maxEdges) continue;
    for (const edge of adj.get(cur.key) || []) {
      if (seen.has(edge.toKey)) continue;
      const edgesPath = cur.edges.concat(edge);
      if (edge.toKey === toKey) return { edges: edgesPath };
      seen.add(edge.toKey);
      queue.push({ key: edge.toKey, edges: edgesPath });
    }
  }
  return null;
}

function isaPath(facts, fromKey, toKey) {
  return pathInGraph(allIsAEdges(facts), fromKey, toKey);
}

function allReach(facts, fromKey, toKey) {
  if (fromKey === toKey) return true;
  return !!isaPath(facts, fromKey, toKey);
}

// --- plain category properties joined with rules ---------------------------
// A plain class property is the same kind of universal statement as an
// explicit all rule for a subclass. Some and most rules never become all;
// a negative class property never becomes a positive rule.

function plainPropertyFacts(facts) {
  return (facts || []).filter(f => f && f.relation === 'category-property' && (f.property || f.object));
}

function plainPropertyKey(fact) {
  const prop = lower(fact.property || fact.object);
  const form = fact.form || 'can';
  if (form === 'can') return verbBase(prop) || singularizeWord(prop);
  return quantKey(prop);
}

function plainPropertySubjectKey(fact) {
  return fact.subjectKey || quantKey(fact.subject);
}

function plainPropertyPolarity(fact) {
  return fact.polarity === 'negative' ? 'negative' : 'positive';
}

function plainRuleFact(fact, question) {
  const object = fact.property || fact.object;
  let wording = fact.wording;
  if (!wording) {
    const verbText = question.form === 'have' ? ' have ' : question.form === 'verb' ? ' ' + (question.verb || '') + ' ' : ' can ';
    wording = fact.subject + verbText + object;
  }
  return {
    ...fact,
    quantifier: 'all', quantifierWord: 'all',
    quantifierForm: question.form,
    quantifierVerb: question.form === 'verb' ? (question.verb || null) : null,
    quantifierPredicateKey: question.predicateKey,
    quantifierObject: object,
    wording: lowerFirst(wording)
  };
}

function plainMatchesQuestion(fact, question) {
  const form = fact.form || 'can';
  if (form !== question.form) return false;
  if (form === 'can' || form === 'have') return plainPropertyKey(fact) === question.predicateKey;
  return false;
}

function propertyRuleShape(fact) {
  if (!fact) return null;
  if (fact.relation === 'quantifier') {
    if (!['can', 'have', 'verb'].includes(fact.quantifierForm)) return null;
    if (fact.quantifier === 'not-all') return null;
    const verb = fact.quantifierForm === 'verb' ? (fact.quantifierVerb || '') : '';
    return {
      subjectKey: fact.subjectKey || quantKey(fact.subject),
      form: fact.quantifierForm, verb,
      predicateKey: fact.quantifierPredicateKey || predicateKeyFor(fact),
      polarity: fact.quantifier === 'no' ? 'negative' : 'positive'
    };
  }
  if (fact.relation === 'category-property') {
    const form = fact.form || 'can';
    return {
      subjectKey: plainPropertySubjectKey(fact),
      form, verb: '',
      predicateKey: plainPropertyKey(fact),
      polarity: plainPropertyPolarity(fact)
    };
  }
  return null;
}

export function propertyRuleConflict(facts, candidate) {
  const candShape = propertyRuleShape(candidate);
  if (!candShape || !candShape.subjectKey || !candShape.predicateKey) return null;
  for (const raw of (facts || [])) {
    if (!raw || raw.recordId === candidate.recordId) continue;
    if (raw.relation === candidate.relation) continue;
    const other = propertyRuleShape(raw);
    if (!other || other.subjectKey !== candShape.subjectKey) continue;
    if (other.form !== candShape.form || other.verb !== candShape.verb || other.predicateKey !== candShape.predicateKey) continue;
    if (other.polarity !== candShape.polarity) return { existing: raw };
  }
  return null;
}

// --- conflicts and cycles --------------------------------------------------

function predicateCompatible(a, b) {
  if (a.quantifierForm !== b.quantifierForm) return false;
  const aVerb = a.quantifierVerb || '';
  const bVerb = b.quantifierVerb || '';
  if (aVerb !== bVerb) return false;
  return a.quantifierPredicateKey === b.quantifierPredicateKey;
}

function sameRule(a, b) {
  return a.subjectKey === b.subjectKey && predicateCompatible(a, b);
}

function directContradiction(a, b) {
  if (!sameRule(a, b)) return false;
  const qa = a.quantifier, qb = b.quantifier;
  const pair = [qa, qb];
  if (pair.includes('all') && pair.includes('no')) return true;
  if (pair.includes('all') && pair.includes('not-all')) return true;
  if (pair.includes('no') && pair.includes('some')) return true;
  if (pair.includes('no') && pair.includes('most')) return true;
  return false;
}

export function quantifierConflict(facts, candidate) {
  if (!candidate || candidate.relation !== 'quantifier') return null;
  const cand = normalizeFact(candidate);
  const existing = quantifierFacts(facts).map(normalizeFact).filter(f => f.recordId !== cand.recordId);
  for (const f of existing) {
    if (directContradiction(f, cand)) return { existing: f };
  }
  if (cand.quantifierForm === 'are') {
    const candTo = cand.quantifierObjectKey || quantKey(cand.object);
    if (!candTo) return null;
    if (cand.quantifier === 'all') {
      const combined = allIsAEdges(facts).concat([{
        fromKey: cand.subjectKey, toKey: candTo,
        fromLabel: cand.subject, toLabel: cand.object, fact: cand, kind: 'quantifier', text: cand.wording
      }]);
      for (const f of existing) {
        if (f.quantifierForm !== 'are' || f.quantifier !== 'no') continue;
        const to = f.quantifierObjectKey || quantKey(f.object);
        if (pathInGraph(combined, f.subjectKey, to)) return { existing: f };
      }
    }
    if (cand.quantifier === 'no') {
      if (allReach(facts, cand.subjectKey, candTo)) {
        const path = isaPath(facts, cand.subjectKey, candTo);
        const last = path && path.edges.length ? path.edges[path.edges.length - 1].fact : null;
        return { existing: last || existing[0] };
      }
    }
  }
  if (cand.quantifierForm === 'verb' || cand.quantifierForm === 'can' || cand.quantifierForm === 'have') {
    // A no rule on a predicate contradicts any weakened positive rule directly;
    // all/no rules on a superclass only propagate through all is-a edges.
    if (cand.quantifier === 'no' || cand.quantifier === 'all') {
      const candObj = cand.quantifierPredicateKey;
      for (const f of existing) {
        if (f.quantifierForm !== cand.quantifierForm) continue;
        if ((f.quantifierVerb || '') !== (cand.quantifierVerb || '')) continue;
        if (f.quantifierPredicateKey !== candObj) continue;
        if (cand.quantifier === 'no' && (f.quantifier === 'all' || f.quantifier === 'most' || f.quantifier === 'some')) return { existing: f };
        if (cand.quantifier === 'all' && (f.quantifier === 'no' || f.quantifier === 'not-all')) return { existing: f };
      }
    }
  }
  return null;
}

export function quantifierLoop(facts, candidate) {
  if (!candidate || candidate.relation !== 'quantifier') return null;
  const cand = normalizeFact(candidate);
  if (cand.quantifierForm !== 'are' || cand.quantifier !== 'all') return null;
  const toKey = cand.quantifierObjectKey || quantKey(cand.object);
  if (!cand.subjectKey || !toKey) return null;
  if (cand.subjectKey === toKey) return { self: true, path: [] };
  const path = isaPath(facts, toKey, cand.subjectKey);
  if (path && path.edges.length) return { self: false, path: path.edges };
  return null;
}

export function quantifierLoopMessage(candidate, loop) {
  const statement = candidate.wording || (candidate.subject + ' ' + candidate.quantifierWord + ' ' + candidate.object);
  if (loop.self) return upperFirst(statement) + '.';
  const chain = loop.path.map(edge => edge.text).join('\n');
  return chain + '\n' + upperFirst(statement) + '.';
}

export function quantifierConflictMessage(candidate, conflict) {
  const existing = conflict.existing.fact?.wording || conflict.existing.wording || conflict.existing.text || '';
  const incoming = candidate.wording || '';
  if (existing && incoming) return upperFirst(existing) + '\n' + upperFirst(incoming);
  return upperFirst(incoming) + '.';
}

// --- questions -------------------------------------------------------------

export function parseQuantifierQuestion(text) {
  const wording = surface(text);
  if (!wording) return null;
  let m;
  if ((m = /^is\s+(?:this\s+)?(.+?)\s+probably\s+able\s+to\s+([a-z][a-z-]*)$/i.exec(wording))) {
    return propertyQuestion(m[1], 'can', m[2], null, true, wording);
  }
  if ((m = /^is\s+(?:this\s+)?(.+?)\s+probably\s+(?:(?:a|an)\s+)?(.+)$/i.exec(wording))) {
    return isAQuestion(m[1], m[2], true, wording);
  }
  if ((m = /^is\s+(?:this\s+)?(.+?)\s+(?:a|an)\s+(.+)$/i.exec(wording))) {
    if (/\b(?:kind|type|sort)\s+of\b/i.test(m[2])) return null;
    return isAQuestion(m[1], m[2], false, wording);
  }
  if ((m = /^are\s+(?:this\s+)?(.+?)\s+(?:a|an)\s+(.+)$/i.exec(wording))) {
    return isAQuestion(m[1], m[2], false, wording);
  }
  if ((m = /^are\s+(?:this\s+)?(.+?)\s+probably\s+(.+)$/i.exec(wording))) {
    return isAQuestion(m[1], m[2].replace(/^(?:a|an)\s+/i, ''), true, wording);
  }
  if ((m = /^are\s+(?:these\s+|this\s+)?(.+?)\s+(.+)$/i.exec(wording))) {
    return isAQuestion(m[1], m[2], false, wording);
  }
  if ((m = /^can\s+(?:this\s+)?(.+?)\s+probably\s+([a-z][a-z-]*)$/i.exec(wording))) {
    return propertyQuestion(m[1], 'can', m[2], null, true, wording);
  }
  if ((m = /^can\s+(?:this\s+)?(.+?)\s+([a-z][a-z-]*)$/i.exec(wording))) {
    return propertyQuestion(m[1], 'can', m[2], null, false, wording);
  }
  if ((m = /^is\s+(?:this\s+)?(.+?)\s+able\s+to\s+([a-z][a-z-]*)$/i.exec(wording))) {
    return propertyQuestion(m[1], 'can', m[2], null, false, wording);
  }
  if ((m = /^(?:does|do)\s+(?:this\s+)?(.+?)\s+probably\s+have\s+(.+)$/i.exec(wording))) {
    return propertyQuestion(m[1], 'have', m[2], null, true, wording);
  }
  if ((m = /^(?:does|do)\s+(?:this\s+)?(.+?)\s+have\s+(.+)$/i.exec(wording))) {
    return propertyQuestion(m[1], 'have', m[2], null, false, wording);
  }
  if ((m = new RegExp('^(?:does|do)\\s+(?:this\\s+)?(.+?)\\s+probably\\s+(' + VERB_FORMS + ')\\s+(.+)$', 'i').exec(wording)) && verbBase(m[2])) {
    return propertyQuestion(m[1], 'verb', m[3], verbBase(m[2]), true, wording);
  }
  if ((m = new RegExp('^(?:does|do)\\s+(?:this\\s+)?(.+?)\\s+(' + VERB_FORMS + ')\\s+(.+)$', 'i').exec(wording)) && verbBase(m[2])) {
    return propertyQuestion(m[1], 'verb', m[3], verbBase(m[2]), false, wording);
  }
  // Plain adjective questions without an article use the final word as the predicate.
  // The subject is greedy and the predicate is the final word.
  if (/\b(?:kind|type|sort|part|member)\s+of\b/i.test(wording)) return null;
  if ((m = /^is\s+(?:this\s+)?(.+)\s+([a-z][a-z-]*)$/i.exec(wording))) {
    return isAQuestion(m[1], m[2], false, wording);
  }
  return null;
}

function isAQuestion(subjectRaw, objectRaw, probably, wording) {
  const subject = cleanSubject(subjectRaw);
  const object = lower(objectRaw);
  const subjectKey = quantKey(subject);
  const objectKey = quantKey(object);
  if (!subject || !object || !subjectKey || !objectKey) return null;
  return {
    type: 'is-a', subject, subjectKey, object, objectKey,
    form: 'are', predicateKey: objectKey, predicateRaw: object,
    probably: !!probably, wording
  };
}

function propertyQuestion(subjectRaw, form, predicateRaw, verb, probably, wording) {
  let subject = cleanSubject(subjectRaw).replace(/^(?:some|most|all)\s+/i, '').trim();
  const predicate = lower(predicateRaw);
  const subjectKey = quantKey(subject);
  if (!subject || !subjectKey || !predicate) return null;
  let predicateKey, predicateText;
  if (form === 'verb') {
    const base = verbBase(verb) || lower(verb);
    predicateKey = base + ' ' + quantKey(predicate);
    predicateText = base + ' ' + predicate;
  } else if (form === 'can') {
    predicateKey = verbBase(predicate) || singularizeWord(predicate);
    predicateText = predicate;
  } else {
    predicateKey = quantKey(predicate);
    predicateText = predicate;
  }
  return {
    type: form === 'are' ? 'is-a' : 'property', subject, subjectKey,
    object: predicate, form, predicateRaw: predicateText, predicateKey,
    verb: form === 'verb' ? (verbBase(verb) || lower(verb)) : null,
    probably: !!probably, wording
  };
}

// --- answers ---------------------------------------------------------------

const STRENGTH_RANK = { 'all': 5, 'no': 5, 'most': 4, 'some': 3, 'not-all': 2 };

function bestFact(matches) {
  if (!matches.length) return null;
  return matches.slice().sort((a, b) => (STRENGTH_RANK[b.quantifier] || 0) - (STRENGTH_RANK[a.quantifier] || 0))[0];
}

function directMatches(facts, subjectKey, form, predicateKey, verb = null) {
  return quantifierFacts(facts).map(normalizeFact).filter(f =>
    f.subjectKey === subjectKey && f.quantifierForm === form &&
    f.quantifierPredicateKey === predicateKey &&
    (form !== 'verb' || (f.quantifierVerb || '') === (verb || ''))
  );
}

function answerFromRule(fact, { probability = false, chain = [], conclusion = '' } = {}) {
  const q = fact.quantifier;
  if (probability && q !== 'all' && q !== 'no') {
    if (q === 'most' || q === 'some') {
      return {
        status: 'answer', type: 'quantifier-probable', text: fact.wording,
        answer: fact.wording, certainty: false, strength: q,
        probable: true, chain: [fact.wording], recordIds: [fact.recordId].filter(Boolean)
      };
    }
    return {
      status: 'abstain', reason: 'weak-quantifier', strength: q,
      chain: [fact.wording], recordIds: [fact.recordId].filter(Boolean)
    };
  }
  if (q === 'all' || q === 'no') {
    const lines = chain.length ? chain : [fact.wording];
    const text = lines.concat(conclusion ? [conclusion] : []).join('\n');
    return {
      status: 'answer', type: 'quantifier-rule', text, answer: text,
      certainty: true, strength: q, answerValue: q === 'all' ? 'yes' : 'no',
      chain: lines, ...(conclusion ? { conclusion } : {}),
      recordIds: chainRecordIds(fact, lines)
    };
  }
  return {
    status: 'abstain', reason: 'weak-quantifier', strength: q,
    chain: [fact.wording], recordIds: [fact.recordId].filter(Boolean)
  };
}

function chainRecordIds(fact, lines) {
  const ids = [fact.recordId].filter(Boolean);
  // Record ids are attached by the caller for chains; direct rules need one.
  return ids;
}

function pathChain(path, finalFact) {
  const lines = path.edges.map(e => e.text);
  if (finalFact) lines.push(finalFact.wording);
  return lines;
}

function pathRecordIds(path, finalFact) {
  const ids = path.edges.map(e => e.fact.recordId);
  if (finalFact) ids.push(finalFact.recordId);
  return [...new Set(ids.filter(Boolean))];
}

function conclusionFor(question, strengthWord, path, finalFact) {
  if (!path || !path.edges.length || path.edges.some(e => e.kind !== 'quantifier')) return '';
  const first = path.edges[0].fact;
  const subjectLabel = first.subject || path.edges[0].fromLabel;
  const form = finalFact ? finalFact.quantifierForm : 'are';
  if (form === 'are') {
    const last = path.edges[path.edges.length - 1];
    const targetLabel = last.fact.object || last.toLabel;
    return strengthWord + ' ' + subjectLabel + ' are ' + targetLabel;
  }
  const obj = finalFact ? (finalFact.quantifierObject || finalFact.object) : '';
  if (form === 'can') return strengthWord + ' ' + subjectLabel + ' can ' + obj;
  if (form === 'have') return strengthWord + ' ' + subjectLabel + ' have ' + obj;
  if (form === 'verb') return strengthWord + ' ' + subjectLabel + ' ' + (finalFact.quantifierVerb || '') + ' ' + obj;
  return '';
}

function propertyInherited(facts, question) {
  // Chain through both all class links and plain member/category links.
  const edges = allIsAEdges(facts).concat(categoryIsAEdges(facts));
  if (!edges.length) return null;
  const plainProps = plainPropertyFacts(facts);
  const ownPlain = plainProps.filter(f =>
    plainPropertySubjectKey(f) === question.subjectKey && plainMatchesQuestion(f, question));
  // A property taught directly on the question subject stays with the category
  // path, which already handles member overrides and polarity.
  if (ownPlain.length) return null;
  const adj = new Map();
  for (const e of edges) {
    if (!adj.has(e.fromKey)) adj.set(e.fromKey, []);
    adj.get(e.fromKey).push(e);
  }
  const queue = [{ key: question.subjectKey, path: [] }];
  const seen = new Set([question.subjectKey]);
  while (queue.length) {
    const cur = queue.shift();
    if (cur.path.length > 0 && cur.path.some(e => e.kind === 'quantifier')) {
      const matches = directMatches(facts, cur.key, question.form, question.predicateKey, question.verb);
      const onClass = plainProps.filter(f => plainPropertySubjectKey(f) === cur.key && plainMatchesQuestion(f, question));
      const posPlain = onClass.filter(f => plainPropertyPolarity(f) === 'positive');
      const negPlain = onClass.filter(f => plainPropertyPolarity(f) === 'negative');
      if (matches.length) {
        const f = bestFact(matches);
        if (f.quantifier === 'all' || f.quantifier === 'no') {
          const opposingPlain = f.quantifier === 'no' ? posPlain : negPlain;
          const conflictingRules = matches.some(m => (m.quantifier === 'all' || m.quantifier === 'no') && m.quantifier !== f.quantifier);
          if (opposingPlain.length || conflictingRules) return { conflict: true, path: { edges: cur.path } };
          return { fact: f, path: { edges: cur.path } };
        }
        // Weak rules on a superclass do not cover a subclass.
        return { weakAncestor: f, path: { edges: cur.path } };
      }
      if (posPlain.length && negPlain.length) return { conflict: true, path: { edges: cur.path } };
      if (posPlain.length) {
        // Generic class properties (plural or article class) carry to members;
        // a definite singular property stays with the category member path.
        const rules = posPlain.filter(f => (f.subjectStyle || '') !== 'definite');
        if (rules.length) {
          const plain = rules[rules.length - 1];
          return { fact: plainRuleFact(plain, question), path: { edges: cur.path }, plain: true };
        }
        return { weakAncestor: posPlain[posPlain.length - 1], path: { edges: cur.path } };
      }
      if (negPlain.length) {
        // A negative class property blocks inheritance of a positive property
        // above it; it is never turned into a positive answer.
        return { weakAncestor: negPlain[negPlain.length - 1], path: { edges: cur.path } };
      }
    }
    if (cur.path.length >= 12) continue;
    for (const e of adj.get(cur.key) || []) {
      if (seen.has(e.toKey)) continue;
      seen.add(e.toKey);
      queue.push({ key: e.toKey, path: cur.path.concat(e) });
    }
  }
  return null;
}

export function answerQuantifierQuestion(facts, question) {
  if (!question) return { status: 'no-quantifier' };
  const allFacts = facts || [];
  if (!quantifierFacts(allFacts).length) return { status: 'no-quantifier' };
  const q = question;

  if (q.type === 'is-a') {
    const direct = directMatches(allFacts, q.subjectKey, 'are', q.predicateKey);
    if (direct.length) {
      const fact = bestFact(direct);
      const out = answerFromRule(fact, { probability: q.probably });
      if (out.status === 'answer' || out.status === 'abstain') {
        out.recordIds = [...new Set([fact.recordId, ...(out.recordIds || [])].filter(Boolean))];
      }
      return out;
    }
    // Chain using all quantifier links plus category links, but only answer
    // when at least one quantifier link is part of the path. Otherwise the
    // category path keeps its normal reply.
    const edges = allIsAEdges(allFacts).concat(categoryIsAEdges(allFacts));
    const path = pathInGraph(edges, q.subjectKey, q.predicateKey);
    if (!path || !path.edges.length) return { status: 'no-quantifier' };
    if (!path.edges.some(e => e.kind === 'quantifier')) return { status: 'no-quantifier' };
    const last = path.edges[path.edges.length - 1];
    const conclusion = conclusionFor(q, 'all', path, null);
    const lines = path.edges.map(e => e.text);
    const text = lines.concat(conclusion ? [conclusion] : []).join('\n');
    return {
      status: 'answer', type: 'quantifier-chain', text, answer: text,
      certainty: true, strength: 'all', answerValue: 'yes',
      chain: lines, ...(conclusion ? { conclusion } : {}),
      recordIds: pathRecordIds(path, null), pathKeys: path.edges.map(e => e.toKey)
    };
  }

  if (q.type === 'property') {
    const direct = directMatches(allFacts, q.subjectKey, q.form, q.predicateKey, q.verb);
    if (direct.length) {
      const fact = bestFact(direct);
      const conflicting = direct.some(m => (m.quantifier === 'all' || m.quantifier === 'no') && m.quantifier !== fact.quantifier);
      if (conflicting && (fact.quantifier === 'all' || fact.quantifier === 'no')) {
        return { status: 'abstain', reason: 'property-conflict', chain: direct.map(f => f.wording) };
      }
      const out = answerFromRule(fact, { probability: q.probably });
      if (out.status === 'answer' || out.status === 'abstain') {
        out.recordIds = [...new Set([fact.recordId, ...(out.recordIds || [])].filter(Boolean))];
      }
      return out;
    }
    const inherited = propertyInherited(allFacts, q);
    if (inherited && inherited.conflict) {
      return { status: 'abstain', reason: 'property-conflict', chain: (inherited.path?.edges || []).map(e => e.text) };
    }
    if (!inherited || inherited.weakAncestor) return { status: 'no-quantifier' };
    const { fact, path } = inherited;
    if (q.probably && (fact.quantifier === 'most' || fact.quantifier === 'some')) {
      // A weakened rule on a superclass does not guarantee probability for a subclass.
      return { status: 'no-quantifier' };
    }
    const lines = pathChain(path, fact);
    const conclusion = conclusionFor(q, fact.quantifierWord || fact.quantifier, path, fact);
    const out = answerFromRule(fact, { probability: q.probably, chain: lines, conclusion });
    if (out.status === 'answer') {
      out.recordIds = pathRecordIds(path, fact);
      out.type = 'quantifier-property-chain';
    }
    return out;
  }
  return { status: 'no-quantifier' };
}

export function quantifierRuleCount(facts) {
  return quantifierFacts(facts).length;
}
