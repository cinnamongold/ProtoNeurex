// Feature 34: credit assignment across turns.
// Pure bounded helpers used by Brain. Delayed corrections are associated with
// earlier real decisions using explicit evidence from the chat trace: lexical
// overlap, provenance continuity (shared cited documents) and turn recency.
// Weights and uncertainty are preserved per decision; only decisions above the
// documented threshold receive credit. The same application function can be
// driven with an indiscriminate baseline (every decision weight 1) for honest
// comparison in tests. No word lists or task-specific rules live here.

export const CREDIT_BOUNDS = Object.freeze({
  maxDecisions: 8,          // decision window and max assignments recorded per event
  maxKeysPerAssignment: 8,  // max keys applied from one credited decision
  maxKeysPerEvent: 16,      // max distinct keys listed on an event's keysApplied/last
  maxKeys: 64,              // max distinct keys in the credit key map
  maxEvents: 16,            // max credit events kept
  minWeight: 0.35,
  overlapWeight: 0.55,
  continuityWeight: 0.30,
  recencyWeight: 0.15,
  recencyDecay: 4,
  creditScale: 1,
  penaltyPerUnit: 0.15,
  minFactor: 0.55
});

const round4 = v => +(Math.round((Number(v) || 0) * 10000) / 10000).toFixed(4);
const clamp01 = v => Math.max(0, Math.min(1, Number(v) || 0));

export function emptyCreditState() {
  return {
    keys: {},
    events: [],
    totals: { corrections: 0, assignments: 0, credited: 0, uncredited: 0, keysApplied: 0, noReliable: 0 },
    last: null,
    bounds: { ...CREDIT_BOUNDS }
  };
}

// Normalize credit state to the documented bounds. Snapshot, restore and
// validation share these limits, so an in-memory state whose older event
// keysApplied grew past maxKeysPerEvent still saves without losing valid keys,
// events or totals. Key order is deterministic and totals stay non-negative.
export function sanitizeCreditState(raw) {
  const base = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const str = (v, max = 80) => typeof v === 'string' ? v.slice(0, max) : null;
  const num = v => Number.isFinite(v) ? v : null;
  const nonNeg = v => Number.isInteger(v) && v >= 0 ? v : 0;
  const keys = {};
  if (base.keys && typeof base.keys === 'object' && !Array.isArray(base.keys)) {
    for (const [k, v] of Object.entries(base.keys)) {
      if (typeof k !== 'string' || !k || k.length > 80 || !v || typeof v !== 'object' || Array.isArray(v)) continue;
      if (!Number.isFinite(v.negative) || v.negative <= 0) continue;
      keys[k] = {
        negative: +Math.min(4, v.negative).toFixed(4),
        count: Number.isInteger(v.count) && v.count > 0 ? v.count : 1,
        lastTurn: num(v.lastTurn), lastEvent: num(v.lastEvent)
      };
    }
  }
  const sortedKeys = Object.fromEntries(Object.entries(keys).sort((a, b) =>
    b[1].negative - a[1].negative || (b[1].lastEvent ?? -1) - (a[1].lastEvent ?? -1) ||
    (b[1].lastTurn ?? -1) - (a[1].lastTurn ?? -1) || a[0].localeCompare(b[0])).slice(0, CREDIT_BOUNDS.maxKeys));
  const cleanEvent = a => {
    const e = a && typeof a === 'object' && !Array.isArray(a) ? a : {};
    const assignments = Array.isArray(e.assignments) ? e.assignments
      .filter(x => x && typeof x === 'object' && !Array.isArray(x))
      .slice(0, CREDIT_BOUNDS.maxDecisions).map(x => ({
        decisionIndex: Number.isInteger(x.decisionIndex) ? x.decisionIndex : null,
        decisionMessageId: str(x.decisionMessageId, 60), decisionTurn: num(x.decisionTurn),
        status: str(x.status, 30), credited: !!x.credited,
        weight: Number.isFinite(x.weight) ? +Math.max(0, Math.min(1, x.weight)).toFixed(4) : 0,
        confidence: Number.isFinite(x.confidence) ? +Math.max(0, Math.min(1, x.confidence)).toFixed(4) : 0,
        uncertainty: ['low', 'moderate', 'high'].includes(x.uncertainty) ? x.uncertainty : 'high',
        components: {
          overlap: Number.isFinite(x.components?.overlap) ? x.components.overlap : 0,
          continuity: Number.isFinite(x.components?.continuity) ? x.components.continuity : 0,
          recency: Number.isFinite(x.components?.recency) ? x.components.recency : 0,
          sharedKeyCount: Number.isInteger(x.components?.sharedKeyCount) ? x.components.sharedKeyCount : 0,
          sharedDocCount: Number.isInteger(x.components?.sharedDocCount) ? x.components.sharedDocCount : 0
        },
        reason: str(x.reason, 80), appliedKeyCount: nonNeg(x.appliedKeyCount),
        appliedAmount: Number.isFinite(x.appliedAmount) ? x.appliedAmount : 0
      })) : [];
    const keysApplied = [];
    const seen = new Set();
    let listedCount = 0;
    if (Array.isArray(e.keysApplied)) {
      for (const x of e.keysApplied) {
        if (typeof x !== 'string' || !x) continue;
        const k = x.slice(0, 80);
        if (seen.has(k)) continue;
        seen.add(k);
        listedCount++;
        if (keysApplied.length < CREDIT_BOUNDS.maxKeysPerEvent) keysApplied.push(k);
      }
    }
    return {
      mode: e.mode === 'off' ? 'off' : 'learned', active: !!e.active, applied: !!e.applied,
      reason: str(e.reason, 80) || 'unknown-credit-event', eventId: str(e.eventId, 60), at: str(e.at, 40),
      turn: num(e.turn), targetTurn: num(e.targetTurn),
      assignmentCount: nonNeg(e.assignmentCount), creditedCount: nonNeg(e.creditedCount),
      uncreditedCount: nonNeg(e.uncreditedCount), keysAppliedCount: Math.max(nonNeg(e.keysAppliedCount), listedCount),
      keysApplied, assignments, bounds: { ...CREDIT_BOUNDS }
    };
  };
  const totals = {
    corrections: nonNeg(base.totals?.corrections), assignments: nonNeg(base.totals?.assignments),
    credited: nonNeg(base.totals?.credited), uncredited: nonNeg(base.totals?.uncredited),
    keysApplied: nonNeg(base.totals?.keysApplied), noReliable: nonNeg(base.totals?.noReliable)
  };
  const events = Array.isArray(base.events)
    ? base.events.filter(e => e && typeof e === 'object' && !Array.isArray(e)).slice(-CREDIT_BOUNDS.maxEvents).map(cleanEvent)
    : [];
  const last = base.last && typeof base.last === 'object' && !Array.isArray(base.last) ? cleanEvent(base.last) : null;
  return { keys: sortedKeys, events, totals, last, bounds: { ...CREDIT_BOUNDS } };
}

// Evidence weights for every decision in the bounded turn window. The
// corrected decision is direct credit (weight 1, confidence 1). Every other
// decision combines overlap of content keys with the target decision,
// shared provenance documents, and exponential recency decay. Decisions below
// minWeight are reported with high uncertainty and receive no credit.
export function selectiveCreditAssignments({ decisions = [], targetIndex = -1, bounds = CREDIT_BOUNDS } = {}) {
  if (!Array.isArray(decisions) || !decisions.length || targetIndex < 0 || targetIndex >= decisions.length) return [];
  const target = decisions[targetIndex];
  const targetKeys = new Set((target.keys || []).filter(k => typeof k === 'string' && k));
  const targetDocs = new Set((target.docIds || []).filter(x => typeof x === 'string' && x));
  return decisions.map((d, index) => {
    const turn = Number.isFinite(d?.turn) ? d.turn : index;
    if (index === targetIndex) {
      return {
        decisionIndex: index, decisionMessageId: d.messageId || null, turn, targetTurn: turn,
        status: 'direct', credited: true, weight: 1, confidence: 1, uncertainty: 'low',
        components: { overlap: 1, continuity: 1, recency: 1, sharedKeyCount: 0, sharedDocCount: 0 }, reason: 'direct-target-decision'
      };
    }
    const dKeys = Array.isArray(d?.keys) ? d.keys.filter(k => typeof k === 'string' && k) : [];
    const sharedKeys = [...new Set(dKeys.filter(k => targetKeys.has(k)))];
    const overlap = targetKeys.size && dKeys.length ? sharedKeys.length / Math.max(1, Math.min(dKeys.length, targetKeys.size)) : 0;
    const dDocs = Array.isArray(d?.docIds) ? d.docIds.filter(x => typeof x === 'string' && x) : [];
    const sharedDocs = [...new Set(dDocs.filter(x => targetDocs.has(x)))];
    const continuity = sharedDocs.length ? 1 : 0;
    const distance = Math.abs(turn - (Number.isFinite(target.turn) ? target.turn : targetIndex));
    const recency = Math.exp(-Math.max(0, distance) / bounds.recencyDecay);
    const rawWeight = bounds.overlapWeight * overlap + bounds.continuityWeight * continuity + bounds.recencyWeight * recency;
    const weight = round4(clamp01(rawWeight));
    const credited = weight >= bounds.minWeight;
    const confidence = round4(weight);
    const uncertainty = weight >= 0.65 ? 'low' : (weight >= 0.40 ? 'moderate' : 'high');
    return {
      decisionIndex: index, decisionMessageId: d.messageId || null, turn, targetTurn: Number.isFinite(target.turn) ? target.turn : targetIndex,
      status: credited ? 'associated' : 'uncredited', credited, weight, confidence, uncertainty,
      components: { overlap: round4(overlap), continuity, recency: round4(recency), sharedKeyCount: sharedKeys.length, sharedDocCount: sharedDocs.length },
      reason: credited ? 'overlap-continuity-recency-support' : 'below-attribution-threshold'
    };
  });
}

// Apply assignments to a bounded credit state. Direct target credit applies
// the correction's localized wrong keys; associated decisions apply their
// reply keys with weight * confidence * creditScale. Uncredited decisions
// never write keys. Input state is not mutated.
export function applyCreditAssignments(state, assignments = [], { wrongKeysByIndex = {}, now = null, turn = null, eventId = null, decisions = [] } = {}) {
  const limits = CREDIT_BOUNDS;
  const cleaned = sanitizeCreditState(state);
  const next = {
    keys: cleaned.keys, events: cleaned.events, totals: cleaned.totals, last: cleaned.last,
    bounds: { ...CREDIT_BOUNDS }
  };
  next.totals.corrections++;
  const list = Array.isArray(assignments) ? assignments.slice(0, limits.maxDecisions) : [];
  const appliedAssignments = [];
  const allAppliedKeys = [];
  let creditedCount = 0, uncreditedCount = 0, keysApplied = 0;
  for (const a of list) {
    const decision = decisions[a.decisionIndex] || {};
    if (!a.credited) {
      uncreditedCount++;
      appliedAssignments.push({
        decisionIndex: a.decisionIndex, decisionMessageId: a.decisionMessageId || decision.messageId || null,
        decisionTurn: a.turn ?? null, status: a.status || 'uncredited', credited: false,
        weight: round4(a.weight), confidence: round4(a.confidence), uncertainty: a.uncertainty || 'high',
        components: {
          overlap: a.components?.overlap ?? 0, continuity: a.components?.continuity ?? 0, recency: a.components?.recency ?? 0,
          sharedKeyCount: a.components?.sharedKeyCount ?? 0, sharedDocCount: a.components?.sharedDocCount ?? 0
        },
        reason: a.reason || 'below-attribution-threshold',
        appliedKeyCount: 0, appliedAmount: 0
      });
      continue;
    }
    creditedCount++;
    const rawKeys = a.status === 'direct'
      ? (Array.isArray(wrongKeysByIndex[a.decisionIndex]) ? wrongKeysByIndex[a.decisionIndex] : [])
      : (Array.isArray(decision.replyKeys) ? decision.replyKeys : []);
    const amount = round4(clamp01(a.weight) * clamp01(a.confidence) * (limits.creditScale ?? 1));
    const keys = [...new Set(rawKeys.filter(k => typeof k === 'string' && k))].slice(0, limits.maxKeysPerAssignment);
    const appliedKeys = [];
    for (const key of keys) {
      if (amount <= 0) break;
      const prev = next.keys[key];
      next.keys[key] = {
        negative: round4(Math.min(4, (prev?.negative || 0) + amount)),
        count: (prev?.count || 0) + 1,
        lastTurn: turn ?? null,
        lastEvent: next.totals.corrections
      };
      appliedKeys.push(key);
      allAppliedKeys.push(key);
      keysApplied++;
    }
    appliedAssignments.push({
      decisionIndex: a.decisionIndex, decisionMessageId: a.decisionMessageId || decision.messageId || null,
      decisionTurn: a.turn ?? null, status: a.status || 'associated', credited: true,
      weight: round4(a.weight), confidence: round4(a.confidence), uncertainty: a.uncertainty || 'moderate',
      components: {
        overlap: a.components?.overlap ?? 0, continuity: a.components?.continuity ?? 0, recency: a.components?.recency ?? 0,
        sharedKeyCount: a.components?.sharedKeyCount ?? 0, sharedDocCount: a.components?.sharedDocCount ?? 0
      },
      reason: a.reason || 'credited',
      appliedKeyCount: appliedKeys.length, appliedAmount: amount
    });
  }
  const sortedKeys = Object.entries(next.keys).sort((a, b) =>
    b[1].negative - a[1].negative || (b[1].lastEvent ?? -1) - (a[1].lastEvent ?? -1) ||
    (b[1].lastTurn ?? -1) - (a[1].lastTurn ?? -1) || a[0].localeCompare(b[0]));
  next.keys = Object.fromEntries(sortedKeys.slice(0, limits.maxKeys));
  next.totals.assignments += list.length;
  next.totals.credited += creditedCount;
  next.totals.uncredited += uncreditedCount;
  next.totals.keysApplied += keysApplied;
  // Listed keys are capped for storage; keysAppliedCount and totals keep the
  // honest count of every key actually applied across all credited decisions.
  const uniqueApplied = [...new Set(allAppliedKeys)].slice(0, limits.maxKeysPerEvent);
  const event = {
    mode: 'learned', active: true, applied: keysApplied > 0,
    reason: uniqueApplied.length ? 'selective-credit-applied' : 'no-wrong-key-credit',
    eventId: eventId || ('cr_' + next.totals.corrections), at: now || '', turn: turn ?? null,
    targetTurn: list.find(a => a.status === 'direct')?.turn ?? null,
    assignmentCount: appliedAssignments.length, creditedCount, uncreditedCount,
    keysAppliedCount: keysApplied, keysApplied: uniqueApplied,
    assignments: appliedAssignments, bounds: { ...CREDIT_BOUNDS }
  };
  next.events.push(JSON.parse(JSON.stringify(event)));
  while (next.events.length > limits.maxEvents) next.events.shift();
  next.last = event;
  return next;
}

// Summary for diagnostics/stats: counts and lengths only, no raw key text.
export function creditAssignmentSummary(state, { mode = 'learned', active = true } = {}) {
  const s = state && typeof state === 'object' ? state : emptyCreditState();
  const bounds = { ...CREDIT_BOUNDS };
  const last = s.last ? {
    applied: !!s.last.applied, reason: s.last.reason, eventId: s.last.eventId, at: s.last.at,
    turn: s.last.turn, targetTurn: s.last.targetTurn,
    assignmentCount: s.last.assignmentCount || 0, creditedCount: s.last.creditedCount || 0,
    uncreditedCount: s.last.uncreditedCount || 0, keysAppliedCount: s.last.keysAppliedCount || 0,
    keyCount: (s.last.keysApplied || []).length,
    assignments: (s.last.assignments || []).map(a => ({
      decisionTurn: a.decisionTurn, status: a.status, credited: !!a.credited,
      weight: a.weight, confidence: a.confidence, uncertainty: a.uncertainty,
      components: { overlap: a.components?.overlap ?? 0, continuity: a.components?.continuity ?? 0, recency: a.components?.recency ?? 0 },
      appliedKeyCount: a.appliedKeyCount || 0, appliedAmount: a.appliedAmount || 0, reason: a.reason
    }))
  } : null;
  return {
    mode: active ? mode : 'off', active: !!active,
    eventCount: (s.events || []).length, keyCount: Object.keys(s.keys || {}).length,
    totals: { ...emptyCreditState().totals, ...(s.totals || {}) }, bounds,
    keys: active ? Object.entries(s.keys || {}).sort((a, b) => b[1].negative - a[1].negative || a[0].localeCompare(b[0])).slice(0, 8)
      .map(([key, v]) => ({ wrongKeyLength: key.length, negative: v.negative, count: v.count, lastTurn: v.lastTurn ?? null })) : [],
    last
  };
}
