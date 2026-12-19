// Feature 34: credit assignment across turns.
// Pure bounded helpers used by Brain. Delayed corrections are associated with
// earlier real decisions using explicit evidence from the chat trace: lexical
// overlap, provenance continuity (shared cited documents) and turn recency.
// Weights and uncertainty are preserved per decision; only decisions above the
// documented threshold receive credit. The same application function can be
// driven with an indiscriminate baseline (every decision weight 1) for honest
// comparison in tests. No word lists or task-specific rules live here.

export const CREDIT_BOUNDS = Object.freeze({
  maxDecisions: 8,
  maxKeys: 64,
  maxEvents: 16,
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
export function applyCreditAssignments(state, assignments = [], { wrongKeysByIndex = {}, bounds = CREDIT_BOUNDS, now = null, turn = null, eventId = null, decisions = [] } = {}) {
  const base = state && typeof state === 'object' ? state : emptyCreditState();
  const next = {
    keys: Object.fromEntries(Object.entries(base.keys || {}).map(([k, v]) => [k, { ...v }])),
    events: (base.events || []).map(e => JSON.parse(JSON.stringify(e))),
    totals: { ...emptyCreditState().totals, ...(base.totals || {}) },
    last: base.last ? JSON.parse(JSON.stringify(base.last)) : null,
    bounds: { ...CREDIT_BOUNDS, ...(base.bounds || {}), ...bounds }
  };
  next.totals.corrections++;
  const list = Array.isArray(assignments) ? assignments : [];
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
    const amount = round4(clamp01(a.weight) * clamp01(a.confidence) * (bounds.creditScale ?? 1));
    const keys = [...new Set(rawKeys.filter(k => typeof k === 'string' && k))].slice(0, 8);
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
  next.keys = Object.fromEntries(sortedKeys.slice(0, next.bounds.maxKeys));
  next.totals.assignments += list.length;
  next.totals.credited += creditedCount;
  next.totals.uncredited += uncreditedCount;
  next.totals.keysApplied += keysApplied;
  const uniqueApplied = [...new Set(allAppliedKeys)];
  const event = {
    mode: 'learned', active: true, applied: uniqueApplied.length > 0,
    reason: uniqueApplied.length ? 'selective-credit-applied' : 'no-wrong-key-credit',
    eventId: eventId || ('cr_' + next.totals.corrections), at: now || '', turn: turn ?? null,
    targetTurn: list.find(a => a.status === 'direct')?.turn ?? null,
    assignmentCount: list.length, creditedCount, uncreditedCount,
    keysAppliedCount: keysApplied, keysApplied: uniqueApplied,
    assignments: appliedAssignments, bounds: { ...next.bounds }
  };
  next.events.push(JSON.parse(JSON.stringify(event)));
  while (next.events.length > next.bounds.maxEvents) next.events.shift();
  next.last = event;
  return next;
}

// Summary for diagnostics/stats: counts and lengths only, no raw key text.
export function creditAssignmentSummary(state, { mode = 'learned', active = true } = {}) {
  const s = state && typeof state === 'object' ? state : emptyCreditState();
  const bounds = { ...CREDIT_BOUNDS, ...(s.bounds || {}) };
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
