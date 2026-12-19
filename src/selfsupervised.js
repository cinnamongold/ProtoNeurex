// Feature 38: incremental self-supervised learning.
// Learns bounded predictive key relationships from user-provided texts
// (taught/corrected examples, guidance keys and real user turns) without
// requiring every observation to carry a reply label. Generated output is
// never an evidence source. The state stores only learned keys, counts,
// source tags and ids, never dialogue text. Predictions feed candidate
// scoring as a normalized bounded factor; missing evidence stays neutral.

export const SELF_SUPERVISED_BOUNDS = Object.freeze({
  maxRelations: 128,
  maxObservations: 32,
  maxRecordIdsPerRelation: 4,
  maxPredictionKeys: 6,
  maxKeysPerObservation: 48,
  maxKeyLength: 40,
  minSupport: 1,
  gain: 0.25,
  minFactor: 0.85,
  maxFactor: 1.25,
  sourceWeights: Object.freeze({ taught: 1, correction: 1.2, 'user-turn': 0.8, guidance: 0.7 }),
  prior: 0.5,
  alpha: 2
});

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round4 = v => +(Math.round((Number(v) || 0) * 10000) / 10000).toFixed(4);
const int = v => Number.isInteger(v) && v >= 0 ? v : 0;
const SOURCES = ['taught', 'correction', 'user-turn', 'guidance'];

export function emptySelfSupervisedState() {
  return {
    relations: [],
    observations: [],
    totals: { observations: 0, labeled: 0, unlabeled: 0, pairsObserved: 0, guidance: 0, corrections: 0, ignoredGenerated: 0, noReliable: 0 },
    last: null,
    bounds: { ...SELF_SUPERVISED_BOUNDS }
  };
}

function cloneState(state) {
  const base = state && typeof state === 'object' ? state : emptySelfSupervisedState();
  return {
    relations: (base.relations || []).map(r => JSON.parse(JSON.stringify(r))),
    observations: (base.observations || []).map(o => JSON.parse(JSON.stringify(o))),
    totals: { ...emptySelfSupervisedState().totals, ...(base.totals || {}) },
    last: base.last ? JSON.parse(JSON.stringify(base.last)) : null,
    bounds: { ...SELF_SUPERVISED_BOUNDS, ...(base.bounds || {}) }
  };
}

function cleanKeys(keys, bounds) {
  const out = [];
  for (const raw of Array.isArray(keys) ? keys : []) {
    if (typeof raw !== 'string') continue;
    const k = raw.trim().toLowerCase();
    if (!k || k.length > bounds.maxKeyLength || k.startsWith('<')) continue;
    out.push(k);
    if (out.length >= bounds.maxKeysPerObservation) break;
  }
  return out;
}

const relationId = (from, to) => from + '>' + to;
const pairCount = r => int(r?.count);

function trimRelations(map, max) {
  return Object.fromEntries(Object.entries(map)
    .sort((a, b) => pairCount(b[1]) - pairCount(a[1]) || String(b[1].lastTurn ?? -1).localeCompare(String(a[1].lastTurn ?? -1)) || a[0].localeCompare(b[0]))
    .slice(0, max));
}

// Incrementally observe a user-provided key sequence. Adjacent content keys
// form directed predictive relations. Generated output is refused and only
// counted as ignored, so it can never become verified evidence.
export function observeSelfSupervised(state, {
  keys = [], source = 'user-turn', turn = null, at = '', recordId = null, messageId = null,
  bounds = SELF_SUPERVISED_BOUNDS, selfGenerated = false
} = {}) {
  const next = cloneState(state);
  next.bounds = { ...SELF_SUPERVISED_BOUNDS, ...next.bounds, ...bounds };
  const b = next.bounds;
  const src = SOURCES.includes(source) ? source : 'user-turn';
  const eventBase = {
    mode: 'self-supervised', active: true, applied: false,
    observationId: 'ss_' + (next.totals.observations + next.totals.noReliable + 1),
    at: typeof at === 'string' ? at : '', turn: Number.isFinite(turn) ? turn : null,
    source: src, recordId: typeof recordId === 'string' ? recordId.slice(0, 80) : null,
    messageId: typeof messageId === 'string' ? messageId.slice(0, 80) : null,
    labeled: src === 'taught' || src === 'correction',
    keyCount: 0, pairCount: 0, relationCount: 0, bounds: { ...b }
  };
  if (selfGenerated || src === 'generated') {
    next.totals.ignoredGenerated++;
    const event = { ...eventBase, reason: 'generated-output-not-evidence' };
    next.last = JSON.parse(JSON.stringify(event));
    return next;
  }
  const clean = cleanKeys(keys, b);
  const pairs = [];
  for (let i = 0; i + 1 < clean.length; i++) {
    const from = clean[i], to = clean[i + 1];
    if (from !== to) pairs.push([from, to]);
  }
  // Convert array relations to a temporary map for bounded updates.
  const map = {};
  for (const r of next.relations) map[r.id] = r;
  const weight = b.sourceWeights?.[src] ?? 1;
  for (const [from, to] of pairs) {
    const id = relationId(from, to);
    const rel = map[id] || {
      id, from, to, count: 0,
      sources: { taught: 0, correction: 0, 'user-turn': 0, guidance: 0 },
      recordIds: [], lastTurn: null, lastAt: null
    };
    rel.count = int(rel.count) + 1;
    rel.sources = { taught: 0, correction: 0, 'user-turn': 0, guidance: 0, ...(rel.sources || {}) };
    rel.sources[src] = int(rel.sources[src]) + 1;
    rel.weighted = round4((Number(rel.weighted) || 0) + weight);
    if (recordId && typeof recordId === 'string' && !rel.recordIds.includes(recordId)) {
      rel.recordIds.push(recordId);
      if (rel.recordIds.length > b.maxRecordIdsPerRelation) rel.recordIds = rel.recordIds.slice(-b.maxRecordIdsPerRelation);
    }
    rel.lastTurn = Number.isFinite(turn) ? turn : rel.lastTurn ?? null;
    rel.lastAt = typeof at === 'string' && at ? at : rel.lastAt ?? null;
    map[id] = rel;
  }
  next.relations = Object.values(trimRelations(map, b.maxRelations));
  const event = {
    ...eventBase, applied: pairs.length > 0, reason: pairs.length ? 'predictive-relations-observed' : 'no-predictive-pairs',
    keyCount: clean.length, pairCount: pairs.length, relationCount: next.relations.length
  };
  next.observations.push(JSON.parse(JSON.stringify(event)));
  while (next.observations.length > b.maxObservations) next.observations.shift();
  next.totals.observations++;
  if (event.labeled) next.totals.labeled++; else next.totals.unlabeled++;
  if (src === 'guidance') next.totals.guidance++;
  if (src === 'correction') next.totals.corrections++;
  next.totals.pairsObserved += pairs.length;
  if (!pairs.length && clean.length < 2) next.totals.noReliable++;
  next.last = JSON.parse(JSON.stringify(event));
  return next;
}

// Predict next keys from observed relations. Returns an empty, neutral
// prediction when there is no supporting relation or below minSupport.
export function selfSupervisedPredict(state, {
  fromKeys = [], limit = 5, bounds = SELF_SUPERVISED_BOUNDS
} = {}) {
  const b = { ...SELF_SUPERVISED_BOUNDS, ...bounds };
  const input = [...new Set(cleanKeys(fromKeys, b))];
  const base = {
    mode: 'self-supervised', active: true, predicted: false, predictions: [],
    support: 0, confidence: 0, uncertainty: 'none', reason: 'no-relation-evidence', bounds: b
  };
  if (!state || !input.length) return base;
  const inputSet = new Set(input);
  const successors = new Map();
  for (const rel of state.relations || []) {
    if (!rel || !inputSet.has(rel.from) || !rel.to) continue;
    const prev = successors.get(rel.to) || { key: rel.to, score: 0, weighted: 0, count: 0, sources: { taught: 0, correction: 0, 'user-turn': 0, guidance: 0 }, recordIds: [] };
    prev.count += int(rel.count);
    prev.weighted += Number(rel.weighted) >= 0 ? Number(rel.weighted) : int(rel.count);
    prev.score += Number(rel.weighted) >= 0 ? Number(rel.weighted) : int(rel.count);
    for (const src of SOURCES) prev.sources[src] += int(rel.sources?.[src]);
    for (const id of rel.recordIds || []) if (!prev.recordIds.includes(id)) prev.recordIds.push(id);
    successors.set(rel.to, prev);
  }
  const total = [...successors.values()].reduce((n, r) => n + r.score, 0);
  const support = [...successors.values()].reduce((n, r) => n + r.count, 0);
  if (!successors.size || support < Math.max(1, int(b.minSupport)) || total <= 0) return { ...base, support };
  const prior = clamp(Number(b.prior) || 0.5, 0, 1), alpha = Math.max(0.1, Number(b.alpha) || 2);
  const confidence = round4(support / (support + alpha));
  const predictions = [...successors.values()]
    .map(r => ({
      key: r.key, score: round4(r.score), probability: round4(r.score / total),
      count: r.count, confidence, sources: { ...r.sources },
      recordIds: (r.recordIds || []).slice(0, b.maxRecordIdsPerRelation)
    }))
    .sort((a, b2) => b2.score - a.score || a.key.localeCompare(b2.key))
    .slice(0, Math.max(1, Math.min(12, Math.round(limit))));
  const uncertainty = support >= 4 ? 'low' : (support >= 2 ? 'moderate' : 'high');
  return {
    ...base, predicted: true, predictions, support, confidence, uncertainty,
    prior, reason: 'learned-predictive-relations'
  };
}

// Candidate factor for the real reply path. Input keys predict reply keys;
// only predicted keys matched by the candidate contribute. A candidate with
// no predicted key stays neutral. Missing relations leave factor 1.
export function selfSupervisedCandidateFactor(c, {
  language, inputKeys = [], state = null, options = {}, bounds = SELF_SUPERVISED_BOUNDS
} = {}) {
  const b = {
    ...SELF_SUPERVISED_BOUNDS, gain: options.selfSupervisedGain ?? 0.25,
    minFactor: options.selfSupervisedMinFactor ?? 0.85, maxFactor: options.selfSupervisedMaxFactor ?? 1.25,
    ...bounds
  };
  const off = {
    mode: language?.features?.selfSupervisedLearning ? 'self-supervised' : 'off',
    active: !!language?.features?.selfSupervisedLearning, applied: false, factor: 1,
    matchedKeys: [], matchedCount: 0, evidence: 0, confidence: 0,
    prediction: null, reason: 'feature-off', bounds: b
  };
  if (!language?.features?.selfSupervisedLearning) return off;
  if (!state || !Array.isArray(state.relations) || !state.relations.length) {
    return { ...off, mode: 'self-supervised', active: true, reason: 'no-self-supervised-state' };
  }
  const prediction = selfSupervisedPredict(state, { fromKeys: inputKeys, bounds: b });
  const text = c?.text ?? c?.replyText ?? '';
  const replyKeys = typeof language.keyList === 'function'
    ? [...new Set(language.keyList(text).filter(k => typeof language._isLexicalKey !== 'function' || language._isLexicalKey(k)))]
    : [...new Set(String(text).toLowerCase().split(/\s+/).filter(Boolean))];
  if (!prediction.predicted) {
    return { ...off, mode: 'self-supervised', active: true, prediction, reason: 'no-relation-evidence' };
  }
  const byKey = new Map(prediction.predictions.map(p => [p.key, p]));
  const matched = replyKeys.filter(k => byKey.has(k));
  if (!matched.length) {
    return { ...off, mode: 'self-supervised', active: true, prediction, reason: 'no-predicted-reply-keys' };
  }
  // Weighted match: matched probability mass times prediction confidence.
  const probability = matched.reduce((n, k) => n + (byKey.get(k)?.probability || 0), 0);
  const evidence = clamp(probability * prediction.confidence, 0, 1);
  const raw = 1 + b.gain * evidence * 2;
  const factor = round4(clamp(raw, b.minFactor, b.maxFactor));
  return {
    mode: 'self-supervised', active: true, applied: factor !== 1, factor,
    matchedKeys: matched.slice(0, 8), matchedCount: matched.length,
    evidence: round4(evidence), confidence: prediction.confidence,
    prediction: {
      predicted: true, support: prediction.support, confidence: prediction.confidence,
      uncertainty: prediction.uncertainty, top: prediction.predictions.slice(0, 3).map(p => ({ key: p.key, probability: p.probability, count: p.count }))
    },
    reason: factor > 1 ? 'predicted-reply-keys' : 'neutral-prediction', bounds: b
  };
}

export function selfSupervisedSummary(state, { mode = 'self-supervised', active = true } = {}) {
  const s = state && typeof state === 'object' ? state : emptySelfSupervisedState();
  const bounds = { ...SELF_SUPERVISED_BOUNDS, ...(s.bounds || {}) };
  const last = s.last ? {
    applied: !!s.last.applied, reason: s.last.reason, observationId: s.last.observationId,
    at: s.last.at, turn: s.last.turn, source: s.last.source, recordId: s.last.recordId,
    messageId: s.last.messageId, labeled: !!s.last.labeled, keyCount: int(s.last.keyCount),
    pairCount: int(s.last.pairCount), relationCount: int(s.last.relationCount)
  } : null;
  const totals = { ...emptySelfSupervisedState().totals, ...(s.totals || {}) };
  if (!active) {
    return { mode: 'off', active: false, relationCount: (s.relations || []).length, observationCount: (s.observations || []).length, totals, bounds, last };
  }
  const sourceCounts = {};
  for (const r of s.relations || []) for (const src of SOURCES) sourceCounts[src] = (sourceCounts[src] || 0) + int(r.sources?.[src]);
  const top = (s.relations || []).slice().sort((a, b2) => pairCount(b2) - pairCount(a) || a.id.localeCompare(b2.id)).slice(0, 5)
    .map(r => ({ from: r.from, to: r.to, count: int(r.count), sources: { ...(r.sources || {}) } }));
  return {
    mode, active: true, relationCount: (s.relations || []).length,
    observationCount: (s.observations || []).length, totals, sourceCounts,
    topRelations: top, bounds, last
  };
}
