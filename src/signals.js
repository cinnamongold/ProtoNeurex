// Learned dialogue-context, polarity and tense signals.
// Feature definitions live here; weight values are produced by
// scripts/calibrate-signals.mjs using only the training split and synthetic
// non-evaluation layer examples. No evaluation question or answer is stored.

export const SIGNAL_MODELS = {
  trainedOn: 'fact train split (seed 0, testFraction 0.3) + synthetic non-eval layer examples',
  dialogueFact: {
    weights: [-1.7733, 0.2194, 0.2773, 2.4777, 0.7103, 3.6428, 0.8465, 0.9347],
    bias: -2.2037,
    threshold: 0.65,
    margin: 0.12
  },
  dialogueLayer: {
    weights: [0, -0.5084, 2.596, 1.612, 0.7627, 1.4687, -0.6194, 0, -0.25, -1.7687, 0.7323, 0.3256, 0.7522],
    bias: 0,
    threshold: 0.5,
    margin: 0.0005
  },
  polarity: {
    weights: [-3.3375, 4.1435, 0.403, 0.403, 2.1677, -0.0485, 2.6148, -0.0556],
    bias: -4.0428,
    threshold: 0.65
  },
  polarityMarkers: { not: 2.8351, never: 2.8351, "isn't": 2.8351, "aren't": 2.8351, "doesn't": 2.8351, "don't": 2.8351 },
  polarityMarkerThreshold: 0.5,
  tenseMarkers: {
    was: { past: 2.858, future: 0 },
    were: { past: 0, future: 0 },
    did: { past: 1.2686, future: 0 },
    used: { past: 0, future: 0 },
    will: { past: 0, future: 2.9094 }
  },
  tenseThreshold: 0.5
};

const WORD_RE = /[\p{L}\p{N}']+/gu;

export function words(text) {
  return (String(text ?? '').toLowerCase().match(WORD_RE) || []);
}

const GLUE = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am',
  'do', 'does', 'did', 'has', 'have', 'had', 'can', 'could', 'would', 'should',
  'will', 'shall', 'may', 'might', 'must', 'to', 'of', 'in', 'on', 'at', 'by',
  'for', 'with', 'from', 'and', 'or', 'but', 'not', 'no', 'yes', 'if', 'then',
  'this', 'that', 'these', 'those', 'it', 'its', 'what', 'which', 'who', 'whom',
  'whose', 'where', 'when', 'why', 'how', 'me', 'my', 'you', 'your', 'we', 'our'
]);

export function contentWords(text) {
  return words(text).filter(w => w.length > 1 && !GLUE.has(w));
}

function sigmoid(x) {
  if (x >= 0) { const z = Math.exp(-x); return 1 / (1 + z); }
  const z = Math.exp(x);
  return z / (1 + z);
}

export function dotScore(weights, bias, features) {
  let sum = bias || 0;
  for (let i = 0; i < weights.length; i++) sum += (weights[i] || 0) * (features[i] || 0);
  return sum;
}

export function scoreOf(model, features) {
  return sigmoid(dotScore(model.weights, model.bias, features));
}

export function recentUserTexts(chat, limit = 6) {
  const out = [];
  for (let i = chat.length - 1; i >= 0 && out.length < limit; i--) {
    const m = chat[i];
    if (!m) continue;
    out.push({ role: m.role, text: String(m.text || ''), replyKind: String(m.replyKind || m.kind || ''), at: m.at || '', index: i });
  }
  return out.reverse();
}

export function dialogueFactFeatures({ query, fact, recentText, lastFactId, age = 0 }) {
  const q = new Set(contentWords(query));
  const subj = contentWords(fact?.subject || '');
  const obj = contentWords(fact?.object || '');
  const wording = contentWords(fact?.wording || '');
  const recent = new Set(contentWords(recentText || ''));
  const subjectInQuery = subj.length > 0 && subj.every(w => q.has(w)) ? 1 : 0;
  const subjectInRecent = subj.length > 0 && subj.every(w => recent.has(w)) ? 1 : 0;
  const objectInRecent = obj.length > 0 && obj.every(w => recent.has(w)) ? 1 : 0;
  const overlap = wording.length ? wording.filter(w => recent.has(w)).length / wording.length : 0;
  const lastFactMatch = lastFactId && fact?.recordId === lastFactId ? 1 : 0;
  const queryCoverage = wording.length ? wording.filter(w => q.has(w)).length / wording.length : 0;
  const ageDecay = 1 / (1 + Math.max(0, age));
  return [
    1, subjectInQuery, subjectInRecent, objectInRecent,
    +overlap.toFixed(4), lastFactMatch, +queryCoverage.toFixed(4), +ageDecay.toFixed(4)
  ];
}

// Layer candidate features use only the circumstance keys stored with the
// layer, the fixed message match, and recent-turn context.
export function layerCandidateFeatures(layer, { input, prevText = '', timeOfDay = '', userTurns = 0, order = 0, newestOrder = 0 } = {}) {
  const c = layer?.circumstance || {};
  const context = new Set([...words(input), ...words(prevText)]);
  const contextPhrase = `${input || ''} ${prevText || ''}`.toLowerCase();
  const topicWords = words(c.topic || '').filter(w => w.length > 1 && !GLUE.has(w));
  const topicMatch = !c.topic ? 0 : (topicWords.length > 0 && topicWords.every(w => context.has(w) || contextPhrase.includes(w)) ? 1 : 0);
  const timeMatch = c.timeOfDay ? (c.timeOfDay === timeOfDay ? 1 : 0) : 0;
  const stage = userTurns > 0 ? 'later' : 'first';
  const stageMatch = c.stage ? (c.stage === stage ? 1 : 0) : 0;
  const rawWhenTokens = words(layer?.when || '').filter(w => w.length > 1 && !GLUE.has(w));
  const namedOnly = !!layer?.stated && !c.timeOfDay && !c.topic && !c.stage;
  const namedMatch = namedOnly && rawWhenTokens.some(w => context.has(w)) ? 1 : 0;
  const hasTime = c.timeOfDay ? 1 : 0;
  const hasTopic = c.topic ? 1 : 0;
  const hasStage = c.stage ? 1 : 0;
  const timeConflict = hasTime && !timeMatch ? 1 : 0;
  const topicConflict = hasTopic && !topicMatch ? 1 : 0;
  const stageConflict = hasStage && !stageMatch ? 1 : 0;
  const strictValid = layer?.stated
    ? (timeConflict || topicConflict || stageConflict ? 0 : (namedOnly ? namedMatch : 1))
    : (timeConflict || topicConflict || stageConflict ? 0 : 1);
  const matchedKeys = hasTime * timeMatch + hasTopic * topicMatch + hasStage * stageMatch + namedMatch;
  const newest = newestOrder && order >= newestOrder ? 1 : 0;
  return [
    1, layer?.stated ? 1 : 0, strictValid, matchedKeys,
    timeMatch, topicMatch, stageMatch, namedMatch,
    timeConflict, topicConflict, stageConflict,
    hasTime + hasTopic + hasStage, newest
  ];
}

export function dialogueLayerScore(features, model = SIGNAL_MODELS.dialogueLayer) {
  return scoreOf(model, features);
}

export function polarityFeatures({ query, fact, queryNegated = false, matchCount = 1, factCount = 1 }) {
  const q = new Set(contentWords(query));
  const obj = contentWords(fact?.object || '');
  const subj = contentWords(fact?.subject || '');
  const objectInQuery = obj.length > 0 && obj.every(w => q.has(w)) ? 1 : 0;
  const subjectInQuery = subj.length > 0 && subj.every(w => q.has(w)) ? 1 : 0;
  const factNegative = fact?.polarity === 'negative' ? 1 : 0;
  const polarityMatch = (!!queryNegated) === (!!factNegative) ? 1 : 0;
  return [
    1, queryNegated ? 1 : 0, factNegative, polarityMatch,
    objectInQuery, subjectInQuery, matchCount === 1 ? 1 : 0, 1 / Math.max(1, factCount)
  ];
}

export function learnedMarkerScore(text, markers) {
  let sum = 0;
  for (const w of words(text)) {
    const value = markers && Object.prototype.hasOwnProperty.call(markers, w) ? markers[w] : 0;
    sum += Number(value) || 0;
  }
  return sum;
}

export function learnedQueryNegation(text, model = SIGNAL_MODELS) {
  let score = 0;
  for (const w of words(text)) {
    const v = model.polarityMarkers?.[w];
    if (typeof v === 'number') score += v;
  }
  return { score, negated: score >= model.polarityMarkerThreshold };
}

export function learnedTense(text, model = SIGNAL_MODELS) {
  let past = 0, future = 0;
  for (const w of words(text)) {
    const row = model.tenseMarkers?.[w];
    if (!row) continue;
    past += Number(row.past) || 0;
    future += Number(row.future) || 0;
  }
  if (Math.max(past, future) < model.tenseThreshold) return { kind: null, score: 0 };
  return future > past ? { kind: 'future', score: future } : { kind: 'past', score: past };
}

// Antonym pair statements are learned only from taught wording, for example
// "smaller is the opposite of bigger". Nothing is stored in this module.
export function learnAntonymPairs(texts = []) {
  const pairs = new Map();
  for (const raw of texts) {
    const t = String(raw || '').toLowerCase().replace(/[^a-z\s'-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) continue;
    const patterns = [
      /^(\S+)\s+is\s+(?:the\s+)?opposite\s+of\s+(\S+)$/,
      /^(\S+)\s+and\s+(\S+)\s+are\s+opposites?$/,
      /^(\S+)\s+means\s+(?:the\s+)?opposite\s+of\s+(\S+)$/
    ];
    for (const re of patterns) {
      const m = re.exec(t);
      if (!m || !m[1] || !m[2] || m[1] === m[2]) continue;
      pairs.set(m[1], m[2]);
      pairs.set(m[2], m[1]);
    }
  }
  return pairs;
}
