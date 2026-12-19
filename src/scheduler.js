// Feature 39: resource-aware inference scheduling.
// Allocates a bounded turn work budget among retrieval, exploration,
// refinement and consolidation from the active device budget and measured
// recent utility (real correction/confirmation outcomes per stage). The
// plan only limits inference work; it never deletes stored knowledge. A
// cancelled turn returns before any learning or dialogue state changes.
// Default budget is generous, which preserves all existing stages.

export const SCHEDULER_BOUNDS = Object.freeze({
  maxEvents: 24,
  prior: 0.5,
  alpha: 2,
  stages: Object.freeze(['retrieval', 'exploration', 'refinement', 'consolidation']),
  levels: Object.freeze({
    constrained: Object.freeze({ workUnits: 4, baseDocsPerUnit: 4, basePool: 2, baseRefinementOffset: 1 }),
    balanced: Object.freeze({ workUnits: 8, baseDocsPerUnit: 4, basePool: 2, baseRefinementOffset: 1 }),
    generous: Object.freeze({ workUnits: 12, baseDocsPerUnit: null, basePool: null, baseRefinementOffset: 0 })
  }),
  minPool: 3, maxPool: 8, maxRefinementRounds: 3,
  minWorkUnits: 4, maxWorkUnits: 24, maxDocsPerTurn: 64
});

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round4 = v => +(Math.round((Number(v) || 0) * 10000) / 10000).toFixed(4);
const int = v => Number.isInteger(v) && v >= 0 ? v : 0;
export const SCHEDULER_STAGES = SCHEDULER_BOUNDS.stages;

export function emptySchedulerState() {
  const stages = {};
  for (const s of SCHEDULER_STAGES) stages[s] = { runs: 0, skipped: 0, successes: 0, failures: 0, totalMs: 0, totalWorkUnits: 0 };
  return {
    budgetLevel: 'generous', maxWorkUnits: null,
    stages, events: [], totals: { turns: 0, cancelled: 0, skippedStages: 0, noReliable: 0 },
    lastPlan: null, lastEvent: null, bounds: { ...SCHEDULER_BOUNDS }
  };
}

function cloneState(state) {
  const base = state && typeof state === 'object' ? state : emptySchedulerState();
  const clean = emptySchedulerState();
  clean.budgetLevel = ['constrained', 'balanced', 'generous'].includes(base.budgetLevel) ? base.budgetLevel : 'generous';
  clean.maxWorkUnits = Number.isFinite(base.maxWorkUnits) && base.maxWorkUnits > 0 ? Math.round(base.maxWorkUnits) : null;
  for (const s of SCHEDULER_STAGES) {
    const r = base.stages?.[s] || {};
    clean.stages[s] = {
      runs: int(r.runs), skipped: int(r.skipped), successes: int(r.successes), failures: int(r.failures),
      totalMs: Math.max(0, Number(r.totalMs) || 0), totalWorkUnits: int(r.totalWorkUnits)
    };
  }
  clean.events = (base.events || []).map(e => JSON.parse(JSON.stringify(e)));
  clean.totals = { ...clean.totals, ...(base.totals || {}) };
  clean.lastPlan = base.lastPlan ? JSON.parse(JSON.stringify(base.lastPlan)) : null;
  clean.lastEvent = base.lastEvent ? JSON.parse(JSON.stringify(base.lastEvent)) : null;
  clean.bounds = { ...SCHEDULER_BOUNDS, ...(base.bounds || {}) };
  return clean;
}

export function schedulerStageUtility(state, { stage = 'retrieval', bounds = SCHEDULER_BOUNDS } = {}) {
  const b = { ...SCHEDULER_BOUNDS, ...bounds };
  const r = state?.stages?.[stage] || { runs: 0, successes: 0, failures: 0, totalMs: 0, totalWorkUnits: 0 };
  const n = int(r.successes) + int(r.failures);
  const prior = clamp(Number(b.prior) || 0.5, 0, 1), alpha = Math.max(0.1, Number(b.alpha) || 2);
  const reliability = (int(r.successes) + prior * alpha) / (n + alpha);
  const meanMs = int(r.runs) ? (Number(r.totalMs) || 0) / int(r.runs) : 0;
  // Prior keeps all stages equally useful until real outcomes arrive. Cost
  // is bounded so a slow stage is discounted but never starved completely.
  const cost = 1 + Math.min(1, meanMs / 25);
  const utility = round4(clamp(reliability / cost, 0.05, 1));
  return {
    stage, utility, reliability: round4(reliability), evidence: n,
    successes: int(r.successes), failures: int(r.failures), runs: int(r.runs),
    meanMs: +meanMs.toFixed(3), source: n ? 'measured-outcomes' : 'prior'
  };
}

// Allocate work units across the four stages. Each stage gets one guaranteed
// unit when the budget allows; remaining units go to stages with higher
// measured utility. Caps below are pure functions of allocated units, so
// observed outcomes can change the real inference budget on later turns.
export function planInference({
  featureOn = true, level = 'generous', maxWorkUnits = null, state = null,
  cancel = false, bounds = SCHEDULER_BOUNDS
} = {}) {
  const b = { ...SCHEDULER_BOUNDS, ...bounds };
  const lvl = ['constrained', 'balanced', 'generous'].includes(level) ? level : 'balanced';
  const cfg = b.levels[lvl];
  const base = {
    mode: featureOn ? 'scheduled' : 'off', active: !!featureOn, level: lvl,
    cancelled: !!cancel, workUnits: cfg.workUnits, budget: cfg.workUnits, maxWorkUnits: cfg.workUnits || null,
    allocations: { retrieval: 0, exploration: 0, refinement: 0, consolidation: 0 },
    caps: { maxDocs: null, poolCap: null, refinementMaxRounds: 0, consolidation: true },
    executed: [], skipped: [], utility: {}, knowledgeRetained: true, bounds: b,
    reason: featureOn ? 'scheduled-by-budget' : 'feature-off'
  };
  if (cancel) return { ...base, reason: 'cancelled-before-inference', cancelled: true };
  if (!featureOn) {
    return { ...base, allocations: { retrieval: 3, exploration: 3, refinement: 3, consolidation: 3 }, executed: SCHEDULER_STAGES.slice(), caps: { maxDocs: null, poolCap: null, refinementMaxRounds: b.maxRefinementRounds, consolidation: true } };
  }
  const minUnits = Math.max(1, Math.min(SCHEDULER_STAGES.length, Math.round(Number(b.minWorkUnits) || SCHEDULER_STAGES.length)));
  const maxUnits = Math.max(minUnits, Math.round(Number(b.maxWorkUnits) || 24));
  const requestedUnits = Number.isFinite(maxWorkUnits) && maxWorkUnits > 0 ? Math.round(maxWorkUnits) : cfg.workUnits;
  const totalUnits = clamp(requestedUnits, minUnits, maxUnits);
  const utility = {};
  for (const stage of SCHEDULER_STAGES) utility[stage] = schedulerStageUtility(state, { stage, bounds: b });
  const alloc = { retrieval: 0, exploration: 0, refinement: 0, consolidation: 0 };
  const order = SCHEDULER_STAGES.slice();
  let remaining = Math.max(0, totalUnits);
  if (remaining >= SCHEDULER_STAGES.length) {
    for (const s of SCHEDULER_STAGES) { alloc[s] = 1; remaining--; }
  } else {
    for (let i = 0; i < remaining; i++) alloc[order[i]] = 1;
    remaining = 0;
  }
  const utilityWeight = s => 0.35 + utility[s].utility;
  if (remaining > 0) {
    // Proportional allocation of the remaining units by measured utility,
    // with largest-remainder rounding so no single stage takes every unit.
    const weights = order.map(s => utilityWeight(s));
    const totalWeight = weights.reduce((n, w) => n + w, 0) || 1;
    const raw = weights.map(w => (remaining * w) / totalWeight);
    const floors = raw.map(Math.floor);
    let left = remaining - floors.reduce((n, v) => n + v, 0);
    const remainders = raw.map((v, i) => ({ i, frac: v - Math.floor(v) }))
      .sort((a, c) => c.frac - a.frac || a.i - c.i);
    for (let i = 0; i < floors.length; i++) alloc[order[i]] += floors[i];
    for (let i = 0; i < remainders.length && left > 0; i++, left--) alloc[order[remainders[i].i]]++;
  }
  const caps = {
    maxDocs: cfg.baseDocsPerUnit ? clamp(alloc.retrieval * cfg.baseDocsPerUnit, 1, b.maxDocsPerTurn) : null,
    poolCap: cfg.basePool ? clamp(cfg.basePool + alloc.exploration, b.minPool, b.maxPool) : b.maxPool,
    refinementMaxRounds: clamp(Math.max(0, alloc.refinement - cfg.baseRefinementOffset), 0, b.maxRefinementRounds),
    consolidation: lvl === 'generous' ? true : (lvl === 'balanced' ? alloc.consolidation >= 1 : alloc.consolidation >= 2)
  };
  const executed = SCHEDULER_STAGES.filter(s =>
    s === 'retrieval' ? caps.maxDocs === null || caps.maxDocs > 0 :
    s === 'exploration' ? caps.poolCap > 0 :
    s === 'refinement' ? caps.refinementMaxRounds > 0 : caps.consolidation);
  const skipped = SCHEDULER_STAGES.filter(s => !executed.includes(s));
  return {
    ...base, workUnits: totalUnits, budget: totalUnits, maxWorkUnits: maxUnits, allocations: alloc, caps,
    executed, skipped, utility,
    reason: utilityArePrior(utility) ? 'scheduled-even-allocation' : 'scheduled-measured-utility'
  };
}

function utilityArePrior(utility) {
  return SCHEDULER_STAGES.every(s => utility[s].evidence === 0);
}

// Record actual stage work for one turn (no text). Outcomes from real
// corrections/confirmations update successes/failures on executed stages.
export function recordSchedulerTurn(state, {
  plan = null, observed = null, turn = null, at = '', messageId = null,
  outcome = 'observed', source = 'turn', bounds = SCHEDULER_BOUNDS
} = {}) {
  const next = cloneState(state);
  next.bounds = { ...SCHEDULER_BOUNDS, ...next.bounds, ...bounds };
  const p = plan && typeof plan === 'object' ? plan : null;
  const obs = observed && typeof observed === 'object' ? observed : {};
  const event = {
    mode: p?.mode === 'off' ? 'off' : 'scheduled', active: p?.active !== false,
    applied: !!(p && p.active && (p.level !== 'generous' || p.caps?.maxDocs !== null || p.caps?.refinementMaxRounds !== SCHEDULER_BOUNDS.maxRefinementRounds)),
    reason: p?.reason || 'no-plan',
    eventId: 'sc_' + (next.totals.turns + next.totals.cancelled + next.totals.noReliable + 1),
    turn: Number.isFinite(turn) ? turn : null, at: typeof at === 'string' ? at : '',
    messageId: typeof messageId === 'string' ? messageId : null,
    level: p?.level || 'generous', workUnits: int(p?.workUnits),
    allocations: p?.allocations ? { ...p.allocations } : {},
    caps: p?.caps ? { ...p.caps } : {},
    executed: Array.isArray(p?.executed) ? p.executed.slice() : [],
    skipped: Array.isArray(p?.skipped) ? p.skipped.slice() : [],
    observed: {
      retrievalDocs: int(obs.retrievalDocs), candidates: int(obs.candidates),
      poolSize: int(obs.poolSize), refinementRounds: int(obs.refinementRounds),
      consolidation: !!obs.consolidation, ms: Math.max(0, Number(obs.ms) || 0)
    },
    outcome: outcome === 'success' || outcome === 'failure' ? outcome : 'observed',
    source: typeof source === 'string' ? source.slice(0, 32) : 'turn',
    bounds: { ...next.bounds }
  };
  if (!p || !p.active) {
    next.lastPlan = p ? JSON.parse(JSON.stringify(p)) : null;
    next.lastEvent = JSON.parse(JSON.stringify(event));
    if (!p) next.totals.noReliable++;
    return next;
  }
  if (p.cancelled) {
    next.totals.cancelled++;
    next.events.push(JSON.parse(JSON.stringify(event)));
    while (next.events.length > next.bounds.maxEvents) next.events.shift();
    next.lastPlan = JSON.parse(JSON.stringify(p));
    next.lastEvent = JSON.parse(JSON.stringify(event));
    return next;
  }
  next.totals.turns++;
  next.totals.skippedStages += (p.skipped || []).length;
  for (const stage of SCHEDULER_STAGES) {
    const rec = next.stages[stage];
    if (!rec) continue;
    if ((p.skipped || []).includes(stage)) { rec.skipped++; continue; }
    rec.runs++;
    rec.totalWorkUnits += int(p.allocations?.[stage]);
    if (stage === 'retrieval') rec.totalMs += Math.max(0, Number(obs.ms) || 0);
    if (event.outcome === 'success') rec.successes++;
    else if (event.outcome === 'failure') rec.failures++;
  }
  next.events.push(JSON.parse(JSON.stringify(event)));
  while (next.events.length > next.bounds.maxEvents) next.events.shift();
  next.lastPlan = JSON.parse(JSON.stringify(p));
  next.lastEvent = JSON.parse(JSON.stringify(event));
  return next;
}

// Attach a later real correction/confirmation outcome to the turn's event
// and its executed stages. This updates measured utility without adding a new
// turn or work units. No event text is stored.
export function schedulerOutcomeUpdate(state, {
  messageId = null, outcome = 'observed', source = 'correction', turn = null, at = ''
} = {}) {
  const next = cloneState(state);
  if (outcome !== 'success' && outcome !== 'failure') return { state: next, applied: false, event: null };
  let idx = -1;
  for (let i = next.events.length - 1; i >= 0; i--) {
    const e = next.events[i];
    if (!e || e.mode === 'off' || !e.active || e.cancelled) continue;
    if (messageId ? e.messageId !== messageId : false) continue;
    if (e.outcome === 'observed' || e.outcome === null || e.outcome === undefined) { idx = i; break; }
  }
  if (idx < 0) return { state: next, applied: false, event: null };
  const ev = next.events[idx];
  ev.outcome = outcome;
  ev.source = typeof source === 'string' ? source.slice(0, 32) : 'correction';
  ev.outcomeTurn = Number.isFinite(turn) ? turn : null;
  ev.outcomeAt = typeof at === 'string' ? at : '';
  for (const stage of ev.executed || []) {
    const rec = next.stages?.[stage];
    if (!rec) continue;
    if (outcome === 'success') rec.successes++;
    else rec.failures++;
  }
  next.lastEvent = JSON.parse(JSON.stringify(ev));
  return { state: next, applied: true, event: JSON.parse(JSON.stringify(ev)) };
}

export function schedulerSummary(state, { mode = 'scheduled', active = true, budgetLevel = null, maxWorkUnits = null } = {}) {
  const s = state && typeof state === 'object' ? state : emptySchedulerState();
  const bounds = { ...SCHEDULER_BOUNDS, ...(s.bounds || {}) };
  const levels = {};
  for (const [name, cfg] of Object.entries(bounds.levels)) {
    levels[name] = { workUnits: cfg.workUnits, docsPerUnit: cfg.baseDocsPerUnit };
  }
  const stages = {};
  for (const stage of SCHEDULER_STAGES) {
    const u = schedulerStageUtility(s, { stage, bounds });
    stages[stage] = { ...s.stages?.[stage], utility: u.utility, source: u.source, reliability: u.reliability, meanMs: u.meanMs };
  }
  const lastPlan = s.lastPlan ? {
    mode: s.lastPlan.mode, active: !!s.lastPlan.active, level: s.lastPlan.level, workUnits: s.lastPlan.workUnits,
    allocations: { ...(s.lastPlan.allocations || {}) }, caps: { ...(s.lastPlan.caps || {}) },
    executed: (s.lastPlan.executed || []).slice(), skipped: (s.lastPlan.skipped || []).slice(),
    knowledgeRetained: s.lastPlan.knowledgeRetained !== false, cancelled: !!s.lastPlan.cancelled,
    reason: s.lastPlan.reason
  } : null;
  const lastEvent = s.lastEvent ? {
    applied: !!s.lastEvent.applied, reason: s.lastEvent.reason, eventId: s.lastEvent.eventId,
    turn: s.lastEvent.turn, at: s.lastEvent.at, messageId: s.lastEvent.messageId,
    level: s.lastEvent.level, workUnits: s.lastEvent.workUnits, outcome: s.lastEvent.outcome,
    source: s.lastEvent.source, skipped: (s.lastEvent.skipped || []).slice(),
    observed: { ...(s.lastEvent.observed || {}) }
  } : null;
  if (!active) {
    return {
      mode: 'off', active: false, eventCount: (s.events || []).length,
      totals: { ...emptySchedulerState().totals, ...(s.totals || {}) }, bounds, levels,
      stages, lastPlan, lastEvent
    };
  }
  return {
    mode, active: true, budgetLevel: budgetLevel || s.budgetLevel || 'generous',
    maxWorkUnits: maxWorkUnits ?? s.maxWorkUnits ?? null, eventCount: (s.events || []).length,
    totals: { ...emptySchedulerState().totals, ...(s.totals || {}) }, bounds, levels,
    stages, lastPlan, lastEvent, knowledgeRetained: true
  };
}
