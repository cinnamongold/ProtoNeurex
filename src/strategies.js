// Feature 35: learned strategy selection.
// Strategies are the generic generation routes already present in candidate
// origins (reuse, composition, structural analogy, generative chain,
// correction edit, temporal recall, other). Circumstances are generic buckets
// built from computation-trace properties (novelty status, verbatim coverage,
// guidance strength, context presence, plan/constraint activity, historical
// query, resolved entity). No task words or answer tables live here.
// Real corrections record failures and real confirmations record successes.
// Performance uses a Beta prior with hierarchical smoothing from bucket to
// global evidence and a bounded multiplier, so missing evidence stays neutral.

export const STRATEGY_BOUNDS = Object.freeze({
  maxContexts: 32,
  maxFamilies: 12,
  maxEvents: 24,
  prior: 0.5,
  alpha: 2,
  gain: 0.5,
  minFactor: 0.70,
  maxFactor: 1.30
});

export const STRATEGY_FAMILY_MAP = Object.freeze({
  reuse: 'reuse',
  temporal: 'temporal-recall',
  splice: 'composition',
  clauses: 'composition',
  'phrase-frame': 'composition',
  composed: 'composition',
  template: 'structural-analogy',
  'fuzzy-template': 'structural-analogy',
  frame: 'structural-analogy',
  'fuzzy-frame': 'structural-analogy',
  relation: 'structural-analogy',
  'latent-role': 'structural-analogy',
  'agreement-frame': 'structural-analogy',
  'analogical-map': 'structural-analogy',
  analogy: 'structural-analogy',
  transitions: 'generative-chain',
  generated: 'generative-chain',
  'correction-rule': 'correction-edit',
  edited: 'correction-edit'
});

const round4 = v => +(Math.round((Number(v) || 0) * 10000) / 10000).toFixed(4);
const clamp01 = v => Math.max(0, Math.min(1, Number(v) || 0));
const int = v => Number.isInteger(v) && v >= 0 ? v : 0;

export function strategyFamilyOf(item) {
  const origins = Array.isArray(item?.origins) ? item.origins : [];
  for (const o of origins) if (typeof o === 'string' && STRATEGY_FAMILY_MAP[o]) return STRATEGY_FAMILY_MAP[o];
  if (typeof item?.kind === 'string' && STRATEGY_FAMILY_MAP[item.kind]) return STRATEGY_FAMILY_MAP[item.kind];
  return 'other';
}

export function strategyFamiliesOf(item) {
  const out = [];
  const add = v => {
    const fam = typeof v === 'string' ? STRATEGY_FAMILY_MAP[v] : null;
    if (fam && !out.includes(fam)) out.push(fam);
  };
  if (Array.isArray(item?.origins)) for (const o of item.origins) add(o);
  add(item?.kind);
  if (!out.length) out.push('other');
  return out.slice(0, 5);
}

export function strategyBucketFor({ novelty = 'off', coverage = 'unknown', guidance = 'none', context = false, plan = false, constraint = 'none', temporal = 'current', entity = false } = {}) {
  const pick = (v, allowed, fallback) => allowed.includes(v) ? v : fallback;
  return [
    'nov=' + pick(novelty, ['off', 'known', 'rare-known', 'paraphrase', 'novel'], 'off'),
    'cov=' + pick(coverage, ['empty', 'unknown', 'none', 'partial', 'full'], 'unknown'),
    'guide=' + pick(guidance, ['none', 'weak', 'strong'], 'none'),
    'ctx=' + (context ? 'yes' : 'no'),
    'plan=' + (plan ? 'yes' : 'no'),
    'cns=' + pick(constraint, ['none', 'matched', 'decisive'], 'none'),
    'tmp=' + pick(temporal, ['current', 'historical'], 'current'),
    'ent=' + (entity ? 'yes' : 'no')
  ].join('|');
}

export function emptyStrategyState() {
  return {
    global: {},
    contexts: {},
    events: [],
    totals: { corrections: 0, confirmations: 0, successes: 0, failures: 0, noReliable: 0 },
    last: null,
    bounds: { ...STRATEGY_BOUNDS }
  };
}

function cloneState(state) {
  const base = state && typeof state === 'object' ? state : emptyStrategyState();
  return {
    global: Object.fromEntries(Object.entries(base.global || {}).map(([k, v]) => [k, { ...v }])),
    contexts: Object.fromEntries(Object.entries(base.contexts || {}).map(([k, v]) => [k, {
      strategies: Object.fromEntries(Object.entries(v?.strategies || {}).map(([f, s]) => [f, { ...s }])),
      lastTurn: v?.lastTurn ?? null, lastAt: v?.lastAt ?? null, lastEvent: v?.lastEvent ?? null
    }])),
    events: (base.events || []).map(e => JSON.parse(JSON.stringify(e))),
    totals: { ...emptyStrategyState().totals, ...(base.totals || {}) },
    last: base.last ? JSON.parse(JSON.stringify(base.last)) : null,
    bounds: { ...STRATEGY_BOUNDS, ...(base.bounds || {}) }
  };
}

// Read learned performance for one strategy family in one circumstance bucket.
// Global and bucket statistics are smoothed with the neutral prior; a bucket
// with no direct evidence falls back to the global family record, and a family
// with no record stays neutral (factor 1, prior source).
export function strategyPerformance(state, { family = 'other', bucket = 'unknown', bounds = STRATEGY_BOUNDS } = {}) {
  const b = { ...STRATEGY_BOUNDS, ...bounds };
  const fam = String(family || 'other').slice(0, 40);
  const buck = String(bucket || 'unknown').slice(0, 240);
  const g = state?.global?.[fam] || { success: 0, failure: 0 };
  const c = state?.contexts?.[buck]?.strategies?.[fam] || { success: 0, failure: 0 };
  const gSuccess = int(g.success), gFailure = int(g.failure);
  const cSuccess = int(c.success), cFailure = int(c.failure);
  const prior = clamp01(b.prior);
  const alpha = Math.max(0.1, Number(b.alpha) || 2);
  const gN = gSuccess + gFailure;
  const cN = cSuccess + cFailure;
  const globalRel = (gSuccess + prior * alpha) / (gN + alpha);
  const bucketRel = cN ? (cSuccess + alpha * globalRel) / (cN + alpha) : globalRel;
  const factor = Math.max(b.minFactor, Math.min(b.maxFactor, 1 + (Number(b.gain) || 0.5) * 2 * (bucketRel - prior)));
  const evidenceCount = cN || gN;
  const confidence = round4(evidenceCount / (evidenceCount + alpha));
  const uncertainty = evidenceCount >= 4 ? 'low' : (evidenceCount >= 2 ? 'moderate' : (evidenceCount >= 1 ? 'high' : 'none'));
  const source = cN ? 'bucket+global' : (gN ? 'global' : 'prior');
  return {
    mode: 'learned', active: true, family: fam, bucket: buck,
    factor: round4(factor), reliability: round4(bucketRel), globalReliability: round4(globalRel),
    confidence, uncertainty, source, evidenceCount,
    bucketSuccess: cSuccess, bucketFailure: cFailure, globalSuccess: gSuccess, globalFailure: gFailure,
    delta: round4(factor - 1),
    reason: source === 'prior' ? 'no-strategy-evidence' : 'learned-strategy-evidence',
    bounds: b
  };
}

// Candidate-level factor: all families supported by a merged candidate are
// evaluated and the most favorable supported family is used, so a candidate
// with an alternate clean route is not penalized for one failed route.
export function strategyCandidateFactor(item, { state = null, bucket = 'unknown', bounds = STRATEGY_BOUNDS } = {}) {
  const families = strategyFamiliesOf(item);
  const primary = strategyFamilyOf(item);
  if (!state || typeof state !== 'object') {
    return {
      mode: 'learned', active: true, applied: false, factor: 1, family: primary, selectedFamily: primary,
      families, reliability: 0.5, globalReliability: 0.5, confidence: 0, uncertainty: 'none', source: 'prior',
      evidenceCount: 0, delta: 0, reason: 'no-strategy-state', bucket, bounds: { ...STRATEGY_BOUNDS, ...bounds }
    };
  }
  const performances = families.map(family => strategyPerformance(state, { family, bucket, bounds }));
  const best = performances.slice().sort((a, b) => b.factor - a.factor || a.family.localeCompare(b.family))[0];
  return {
    ...best, mode: 'learned', active: true, applied: best.factor !== 1,
    family: primary, selectedFamily: best.family, families,
    reason: best.factor < 1 ? 'learned-strategy-discount' : (best.factor > 1 ? 'learned-strategy-boost' : 'no-strategy-evidence')
  };
}

export function recordStrategyOutcome(state, {
  family = null, bucket = null, outcome = null, source = 'correction', turn = null,
  at = '', messageId = null, confidence = 1, eventId = null, bounds = STRATEGY_BOUNDS
} = {}) {
  const next = cloneState(state);
  next.bounds = { ...STRATEGY_BOUNDS, ...next.bounds, ...bounds };
  const fam = typeof family === 'string' && family ? family.slice(0, 40) : null;
  const buck = typeof bucket === 'string' && bucket ? bucket.slice(0, 240) : null;
  const okOutcome = outcome === 'success' || outcome === 'failure';
  const makeEvent = fields => {
    const ev = {
      mode: 'learned', active: true, applied: false, reason: fields.reason || 'invalid-strategy-outcome',
      eventId: eventId || ('sr_' + (next.totals.corrections + next.totals.confirmations + next.totals.noReliable + 1)),
      at: at || '', turn: Number.isFinite(turn) ? turn : null,
      source: typeof source === 'string' ? source : 'correction', messageId: typeof messageId === 'string' ? messageId : null,
      family: fam, bucket: buck, outcome: okOutcome ? outcome : null,
      confidence: round4(clamp01(confidence)), previousSuccess: 0, previousFailure: 0,
      previousBucketSuccess: 0, previousBucketFailure: 0, totalSuccess: 0, totalFailure: 0,
      bounds: { ...next.bounds }
    };
    return Object.assign(ev, fields);
  };
  if (!fam || !buck || !okOutcome) {
    next.totals.noReliable++;
    next.last = makeEvent({ reason: 'invalid-strategy-outcome' });
    return next;
  }
  const gPrev = next.global[fam] || { success: 0, failure: 0 };
  const prevGlobal = { success: int(gPrev.success), failure: int(gPrev.failure) };
  if (!next.contexts[buck]) next.contexts[buck] = { strategies: {}, lastTurn: null, lastAt: null, lastEvent: null };
  const ctx = next.contexts[buck];
  if (!ctx.strategies[fam]) ctx.strategies[fam] = { success: 0, failure: 0, lastTurn: null, lastAt: null, lastEvent: null };
  const prevBucket = { success: int(ctx.strategies[fam].success), failure: int(ctx.strategies[fam].failure) };
  const eventCount = next.events.length + 1;
  const update = rec => {
    if (outcome === 'success') rec.success = int(rec.success) + 1;
    else rec.failure = int(rec.failure) + 1;
    rec.lastTurn = Number.isFinite(turn) ? turn : rec.lastTurn ?? null;
    rec.lastAt = at || rec.lastAt || null;
    rec.lastEvent = eventCount;
  };
  next.global[fam] = { ...gPrev };
  update(next.global[fam]);
  update(ctx.strategies[fam]);
  ctx.lastTurn = Number.isFinite(turn) ? turn : ctx.lastTurn ?? null;
  ctx.lastAt = at || ctx.lastAt || null;
  ctx.lastEvent = eventCount;
  if (source === 'correction') next.totals.corrections++;
  else if (source === 'confirmation') next.totals.confirmations++;
  if (outcome === 'success') next.totals.successes++; else next.totals.failures++;
  const event = makeEvent({
    applied: true, reason: outcome === 'failure' ? 'failure-recorded' : 'success-recorded',
    previousSuccess: prevGlobal.success, previousFailure: prevGlobal.failure,
    previousBucketSuccess: prevBucket.success, previousBucketFailure: prevBucket.failure,
    totalSuccess: next.global[fam].success, totalFailure: next.global[fam].failure
  });
  next.events.push(JSON.parse(JSON.stringify(event)));
  while (next.events.length > next.bounds.maxEvents) next.events.shift();
  // Bound global families and per-bucket strategies, keeping the most
  // evidenced and most recent records.
  const attemptCount = rec => (int(rec.success) + int(rec.failure));
  const trimMap = (map, max) => Object.fromEntries(Object.entries(map)
    .sort((a, b) => attemptCount(b[1]) - attemptCount(a[1]) || (b[1].lastEvent ?? -1) - (a[1].lastEvent ?? -1) || a[0].localeCompare(b[0]))
    .slice(0, max));
  next.global = trimMap(next.global, next.bounds.maxFamilies);
  for (const [key, value] of Object.entries(next.contexts)) {
    value.strategies = trimMap(value.strategies, next.bounds.maxFamilies);
  }
  if (Object.keys(next.contexts).length > next.bounds.maxContexts) {
    const trimmed = Object.fromEntries(Object.entries(next.contexts)
      .sort((a, b) => {
        const ea = Object.values(a[1].strategies).reduce((n, s) => n + attemptCount(s), 0);
        const eb = Object.values(b[1].strategies).reduce((n, s) => n + attemptCount(s), 0);
        return eb - ea || (b[1].lastEvent ?? -1) - (a[1].lastEvent ?? -1) || a[0].localeCompare(b[0]);
      }).slice(0, next.bounds.maxContexts));
    next.contexts = trimmed;
  }
  next.last = JSON.parse(JSON.stringify(event));
  return next;
}

export function strategySummary(state, { mode = 'learned', active = true } = {}) {
  const s = state && typeof state === 'object' ? state : emptyStrategyState();
  const bounds = { ...STRATEGY_BOUNDS, ...(s.bounds || {}) };
  const count = rec => int(rec?.success) + int(rec?.failure);
  const last = s.last ? {
    applied: !!s.last.applied, reason: s.last.reason, eventId: s.last.eventId, at: s.last.at,
    turn: s.last.turn, source: s.last.source, messageId: s.last.messageId,
    family: s.last.family, bucket: s.last.bucket, outcome: s.last.outcome, confidence: s.last.confidence,
    previousSuccess: s.last.previousSuccess, previousFailure: s.last.previousFailure,
    totalSuccess: s.last.totalSuccess, totalFailure: s.last.totalFailure
  } : null;
  if (!active) return { mode: 'off', active: false, eventCount: (s.events || []).length, contextCount: 0, familyCount: 0, totals: { ...emptyStrategyState().totals, ...(s.totals || {}) }, bounds, families: [], contexts: [], last };
  return {
    mode, active: true,
    eventCount: (s.events || []).length,
    contextCount: Object.keys(s.contexts || {}).length,
    familyCount: Object.keys(s.global || {}).length,
    totals: { ...emptyStrategyState().totals, ...(s.totals || {}) },
    bounds,
    families: Object.entries(s.global || {}).sort((a, b) => count(b[1]) - count(a[1]) || a[0].localeCompare(b[0])).slice(0, 12)
      .map(([family, rec]) => ({ family, success: int(rec.success), failure: int(rec.failure), lastTurn: rec.lastTurn ?? null })),
    contexts: Object.entries(s.contexts || {}).sort((a, b) => {
      const ea = Object.values(a[1].strategies || {}).reduce((n, r) => n + count(r), 0);
      const eb = Object.values(b[1].strategies || {}).reduce((n, r) => n + count(r), 0);
      return eb - ea || a[0].localeCompare(b[0]);
    }).slice(0, 8).map(([bucket, rec]) => ({
      bucket,
      strategies: Object.entries(rec.strategies || {}).map(([family, r]) => ({ family, success: int(r.success), failure: int(r.failure), lastTurn: r.lastTurn ?? null }))
    })),
    last
  };
}
