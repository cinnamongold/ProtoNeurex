// Feature 36: adaptive exploration.
// Adjusts the bounded candidate pool size and the selection temperature
// multiplier from generic turn signals: novelty score, evidence confidence
// (uncertainty), and observed real outcomes (corrections and confirmations).
// Outcomes are recorded only from the real learn/correction path, bounded to
// recent events, and never store dialogue text. No learned evidence means a
// neutral profile: base pool and multiplier 1. Fixed seeds stay deterministic
// because adaptation only changes inputs to the existing seeded selection.

export const EXPLORATION_BOUNDS = Object.freeze({
  maxEvents: 24,
  window: 12,
  minPool: 3,
  basePool: 6,
  maxPool: 8,
  minTempMultiplier: 0.55,
  maxTempMultiplier: 1.75,
  prior: 0.5,
  alpha: 2,
  noveltyWeight: 0.55,
  uncertaintyWeight: 0.25,
  outcomeWeight: 0.7,
  confidenceWeight: 0.35,
  successWeight: 0.7,
  poolSpan: 3,
  tempSpan: 0.6
});

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clamp01 = v => clamp(Number(v) || 0, 0, 1);
const round4 = v => +(Math.round((Number(v) || 0) * 10000) / 10000).toFixed(4);
const int = v => Number.isInteger(v) && v >= 0 ? v : 0;

export function emptyExplorationState() {
  return {
    events: [],
    totals: { successes: 0, failures: 0, corrections: 0, confirmations: 0, noReliable: 0 },
    last: null,
    bounds: { ...EXPLORATION_BOUNDS }
  };
}

function cloneState(state) {
  const base = state && typeof state === 'object' ? state : emptyExplorationState();
  return {
    events: (base.events || []).map(e => JSON.parse(JSON.stringify(e))),
    totals: { ...emptyExplorationState().totals, ...(base.totals || {}) },
    last: base.last ? JSON.parse(JSON.stringify(base.last)) : null,
    bounds: { ...EXPLORATION_BOUNDS, ...(base.bounds || {}) }
  };
}

function eventFor(state, fields, bounds) {
  return {
    mode: fields.mode === 'off' ? 'off' : 'adaptive', active: !!fields.active, applied: !!fields.applied,
    reason: fields.reason || 'invalid-exploration-outcome',
    eventId: fields.eventId || ('ex_' + (state.totals.corrections + state.totals.confirmations + state.totals.noReliable + 1)),
    at: typeof fields.at === 'string' ? fields.at : '',
    turn: Number.isFinite(fields.turn) ? fields.turn : null,
    source: typeof fields.source === 'string' ? fields.source : 'correction',
    messageId: typeof fields.messageId === 'string' ? fields.messageId : null,
    outcome: fields.outcome === 'success' || fields.outcome === 'failure' ? fields.outcome : null,
    confidence: round4(clamp01(fields.confidence ?? 1)),
    previousSuccess: int(fields.previousSuccess), previousFailure: int(fields.previousFailure),
    totalSuccess: int(fields.totalSuccess), totalFailure: int(fields.totalFailure),
    bounds: { ...bounds }
  };
}

export function recordExplorationOutcome(state, {
  outcome = null, source = 'correction', turn = null, at = '', messageId = null,
  confidence = 1, eventId = null, bounds = EXPLORATION_BOUNDS
} = {}) {
  const next = cloneState(state);
  next.bounds = { ...EXPLORATION_BOUNDS, ...next.bounds, ...bounds };
  const b = next.bounds;
  const okOutcome = outcome === 'success' || outcome === 'failure';
  const previousSuccess = int(next.totals.successes), previousFailure = int(next.totals.failures);
  if (!okOutcome) {
    next.totals.noReliable++;
    next.last = eventFor(next, { mode: 'adaptive', active: true, applied: false, reason: 'invalid-outcome', eventId, at, turn, source, messageId, confidence }, b);
    return next;
  }
  if (source === 'correction') next.totals.corrections++;
  else if (source === 'confirmation') next.totals.confirmations++;
  if (outcome === 'success') next.totals.successes++;
  else next.totals.failures++;
  const event = eventFor(next, {
    mode: 'adaptive', active: true, applied: true,
    reason: outcome === 'failure' ? 'failure-recorded' : 'success-recorded',
    eventId, at, turn, source, messageId, confidence, outcome,
    previousSuccess, previousFailure,
    totalSuccess: next.totals.successes, totalFailure: next.totals.failures
  }, b);
  next.events.push(JSON.parse(JSON.stringify(event)));
  while (next.events.length > b.maxEvents) next.events.shift();
  next.last = JSON.parse(JSON.stringify(event));
  return next;
}

// Recent-outcome estimate with a neutral Beta prior. A state with no events
// has observedSuccess 0.5 and zero confidence, so it adds no adaptive push.
export function explorationOutcomeStats(state, bounds = EXPLORATION_BOUNDS) {
  const b = { ...EXPLORATION_BOUNDS, ...bounds };
  const events = Array.isArray(state?.events) ? state.events.slice(-b.window) : [];
  let successes = 0, failures = 0;
  for (const e of events) {
    if (e?.outcome === 'success') successes++;
    else if (e?.outcome === 'failure') failures++;
  }
  const n = successes + failures;
  const prior = clamp01(b.prior), alpha = Math.max(0.1, Number(b.alpha) || 2);
  const observedSuccess = n ? (successes + prior * alpha) / (n + alpha) : prior;
  const observedConfidence = n ? n / (n + alpha) : 0;
  const uncertainty = n >= 4 ? 'low' : (n >= 2 ? 'moderate' : (n >= 1 ? 'high' : 'none'));
  return {
    success: successes, failure: failures, evidence: n,
    observedSuccess: round4(observedSuccess), observedConfidence: round4(observedConfidence),
    uncertainty, source: n ? 'recent-outcomes' : 'prior',
    totalsSuccess: int(state?.totals?.successes), totalsFailure: int(state?.totals?.failures)
  };
}

export function adaptiveExploration({
  featureOn = true, noveltyScore = 0, noveltyStatus = 'off', confidence = 0,
  state = null, bounds = EXPLORATION_BOUNDS
} = {}) {
  const b = { ...EXPLORATION_BOUNDS, ...bounds };
  const minPool = Math.max(1, Math.round(b.minPool)), maxPool = Math.max(minPool, Math.round(b.maxPool));
  const basePool = clamp(Math.round(b.basePool), minPool, maxPool);
  const base = {
    mode: featureOn ? 'adaptive' : 'off', active: !!featureOn,
    basePool, minPool, maxPool,
    minTempMultiplier: b.minTempMultiplier, maxTempMultiplier: b.maxTempMultiplier,
    noveltyStatus: typeof noveltyStatus === 'string' ? noveltyStatus : 'off',
    noveltyScore: round4(clamp01(noveltyScore)), confidence: round4(clamp01(confidence)),
    bounds: b
  };
  const outcomeStats = explorationOutcomeStats(state, b);
  if (!featureOn) {
    return {
      ...base, applied: false, reason: 'feature-off',
      poolSize: basePool, temperatureMultiplier: 1,
      observedSuccess: round4(outcomeStats.observedSuccess), observedConfidence: 0,
      outcomeSource: 'off', outcomeEvidence: 0,
      noveltyPressure: 0, uncertaintyPressure: 0, outcomePressure: 0, composite: 0
    };
  }
  const conf = clamp01(confidence);
  const noveltyPressure = clamp01(noveltyScore);
  const uncertaintyPressure = clamp01((0.35 - conf) / 0.35);
  const confidencePressure = clamp01((conf - 0.55) / 0.45);
  const failurePressure = clamp01((0.5 - outcomeStats.observedSuccess) * 2 * outcomeStats.observedConfidence);
  const successPressure = clamp01((outcomeStats.observedSuccess - 0.5) * 2 * outcomeStats.observedConfidence);
  const expand = b.noveltyWeight * noveltyPressure + b.uncertaintyWeight * uncertaintyPressure + b.outcomeWeight * failurePressure;
  const exploit = b.confidenceWeight * confidencePressure + b.successWeight * successPressure;
  const composite = clamp(expand - exploit, -1, 1);
  const poolSize = clamp(Math.round(basePool + composite * b.poolSpan), minPool, maxPool);
  const temperatureMultiplier = clamp(1 + composite * b.tempSpan, Math.min(1, b.minTempMultiplier), Math.max(1, b.maxTempMultiplier));
  const outcomePressure = round4(failurePressure - successPressure);
  let reason = 'neutral-exploration';
  if (composite > 0.05) reason = 'explore-novelty-uncertainty-outcomes';
  else if (composite < -0.05) reason = 'exploit-confidence-success';
  else if (noveltyPressure > 0 || uncertaintyPressure > 0 || failurePressure > 0 || successPressure > 0) reason = 'balanced-exploration';
  const applied = poolSize !== basePool || temperatureMultiplier !== 1;
  return {
    ...base, applied, reason,
    poolSize, temperatureMultiplier: round4(temperatureMultiplier),
    observedSuccess: outcomeStats.observedSuccess, observedConfidence: outcomeStats.observedConfidence,
    outcomeSource: outcomeStats.source, outcomeEvidence: outcomeStats.evidence,
    observedOutcomeUncertainty: outcomeStats.uncertainty,
    noveltyPressure: round4(noveltyPressure), uncertaintyPressure: round4(uncertaintyPressure),
    confidencePressure: round4(confidencePressure), outcomePressure,
    failurePressure: round4(failurePressure), successPressure: round4(successPressure),
    expand: round4(expand), exploit: round4(exploit), composite: round4(composite)
  };
}

export function explorationSummary(state, { mode = 'adaptive', active = true } = {}) {
  const s = state && typeof state === 'object' ? state : emptyExplorationState();
  const bounds = { ...EXPLORATION_BOUNDS, ...(s.bounds || {}) };
  const last = s.last ? {
    applied: !!s.last.applied, reason: s.last.reason, eventId: s.last.eventId, at: s.last.at,
    turn: s.last.turn, source: s.last.source, messageId: s.last.messageId, outcome: s.last.outcome,
    confidence: s.last.confidence, previousSuccess: s.last.previousSuccess, previousFailure: s.last.previousFailure,
    totalSuccess: s.last.totalSuccess, totalFailure: s.last.totalFailure
  } : null;
  const stats = explorationOutcomeStats(s, bounds);
  return {
    mode: active ? mode : 'off', active: !!active,
    eventCount: (s.events || []).length,
    totals: { ...emptyExplorationState().totals, ...(s.totals || {}) },
    observedSuccess: stats.observedSuccess, observedConfidence: stats.observedConfidence,
    outcomeSource: active ? stats.source : 'off', outcomeEvidence: active ? stats.evidence : 0,
    outcomeUncertainty: stats.uncertainty,
    bounds, last
  };
}
