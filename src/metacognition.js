// Feature 37: metacognitive failure detection.
// Detects four honest failure signals from the real candidate/search evidence:
// unsupported inference (no stored source), unresolved contradiction,
// repeated search states (duplicate candidate routes or repeated recent
// output), and inadequate learned vocabulary (unknown input keys). The
// output is a diagnostic profile with a bounded confidence penalty; it never
// authors dialogue or invents an explanation. History is bounded and stores
// only codes, counts and ids, never reply text.

export const METACOGNITION_BOUNDS = Object.freeze({
  maxEvents: 24,
  duplicateRouteThreshold: 4,
  vocabUnknownRatio: 0.5,
  minUnknownKeys: 1,
  penaltyPerFlag: 0.06,
  maxPenalty: 0.24,
  prior: 0.5,
  alpha: 2
});

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round4 = v => +(Math.round((Number(v) || 0) * 10000) / 10000).toFixed(4);
const int = v => Number.isInteger(v) && v >= 0 ? v : 0;

export function emptyMetacognitionState() {
  return {
    events: [],
    totals: { turns: 0, detected: 0, clean: 0, flags: 0, noReliable: 0 },
    last: null,
    bounds: { ...METACOGNITION_BOUNDS }
  };
}

function cloneState(state) {
  const base = state && typeof state === 'object' ? state : emptyMetacognitionState();
  return {
    events: (base.events || []).map(e => JSON.parse(JSON.stringify(e))),
    totals: { ...emptyMetacognitionState().totals, ...(base.totals || {}) },
    last: base.last ? JSON.parse(JSON.stringify(base.last)) : null,
    bounds: { ...METACOGNITION_BOUNDS, ...(base.bounds || {}) }
  };
}

const SIGNALS = Object.freeze([
  'unsupported-inference', 'unresolved-contradiction', 'repeated-search-states', 'inadequate-learned-vocabulary'
]);

// Build the detection profile from one real generation result. Missing
// evidence stays neutral; conflicting evidence is reported separately.
export function metacognitiveFailureProfile({
  featureOn = true, candidate = null, candidates = [], pool = [],
  noveltyProfile = null, contradictionProfile = null, conflicted = false,
  unfamiliar = [], inputKeys = [], duplicateRoutes = 0, recentRepeated = 0,
  bounds = METACOGNITION_BOUNDS
} = {}) {
  const b = { ...METACOGNITION_BOUNDS, ...bounds };
  const base = {
    mode: featureOn ? 'metacognitive' : 'off', active: !!featureOn,
    detected: false, flags: [], severity: 0, penalty: 0,
    confidence: 0, uncertainty: 'none', source: 'turn-evidence',
    evidence: { supportDocs: 0, unknownKeys: 0, inputKeyCount: 0, unknownRatio: 0, duplicateRoutes: 0, recentRepeated: 0 },
    bounds: b, reason: featureOn ? 'no-failure-signal' : 'feature-off'
  };
  if (!featureOn) return base;
  if (!candidate) {
    return {
      ...base, detected: true, reason: 'no-reliable-candidate',
      flags: [{ code: 'unsupported-inference', severity: 1, evidence: { supportDocs: 0, reason: 'no-candidate' } }],
      severity: 1, confidence: 1, uncertainty: 'high', penalty: 0
    };
  }
  const flags = [];
  const supportDocs = Array.isArray(candidate.experienceIds) ? candidate.experienceIds.length : 0;
  const inputList = Array.isArray(inputKeys) ? inputKeys.filter(k => typeof k === 'string' && k && !k.startsWith('<')) : [];
  const unknownKeys = Array.isArray(unfamiliar) ? unfamiliar.length : 0;
  const inputKeyCount = Math.max(1, inputList.length);
  const unknownRatio = round4(clamp(unknownKeys / inputKeyCount, 0, 1));
  const dup = int(duplicateRoutes) + int(recentRepeated);
  // Unsupported: no stored experience supports the selected reply, or a
  // novel generated candidate has neither provenance nor verbatim support.
  const hasSupport = supportDocs > 0 || !!candidate.verbatim;
  if (!hasSupport) {
    flags.push({
      code: 'unsupported-inference', severity: 0.65,
      evidence: { supportDocs, verbatim: !!candidate.verbatim, origins: (candidate.origins || []).slice(0, 4) }
    });
  }
  const unresolved = !!(contradictionProfile && contradictionProfile.active && contradictionProfile.unresolved) || !!conflicted;
  if (unresolved) {
    flags.push({
      code: 'unresolved-contradiction', severity: 0.7,
      evidence: {
        groupId: contradictionProfile?.groupId || null, uncertainty: round4(contradictionProfile?.uncertainty ?? 0.5),
        conflicted: !!conflicted, competingReplies: Math.max(1, (contradictionProfile?.variants || []).length || (pool || []).length)
      }
    });
  }
  const dupThreshold = Math.max(1, Math.round(b.duplicateRouteThreshold));
  // Repeated search state: the same emitted state recurred at least twice in
  // the recent window. Duplicate construction routes are recorded as context
  // but are not a failure by themselves (merged candidates are normal).
  if (int(recentRepeated) >= 2) {
    flags.push({
      code: 'repeated-search-states', severity: clamp(0.25 + 0.15 * Math.max(0, int(recentRepeated) - 1), 0.25, 0.75),
      evidence: { duplicateRoutes: int(duplicateRoutes), recentRepeated: int(recentRepeated), threshold: dupThreshold }
    });
  }
  const unknownThreshold = clamp(Number(b.vocabUnknownRatio) || 0.5, 0, 1);
  if (unknownKeys >= Math.max(1, int(b.minUnknownKeys)) && unknownRatio >= unknownThreshold) {
    flags.push({
      code: 'inadequate-learned-vocabulary', severity: clamp(0.45 + 0.35 * unknownRatio, 0.45, 0.9),
      evidence: {
        unknownKeys, inputKeyCount: inputList.length, unknownRatio,
        noveltyStatus: noveltyProfile?.status || 'off',
        vocabularyKeys: Array.isArray(candidate.origins) ? candidate.origins.length : 0
      }
    });
  }
  const codes = flags.map(f => f.code).filter(c => SIGNALS.includes(c));
  const severity = round4(Math.min(1, flags.reduce((n, f) => n + f.severity, 0)));
  const penalty = round4(Math.min(b.maxPenalty, flags.length * b.penaltyPerFlag));
  const evidenceCount = flags.length;
  const confidence = round4(evidenceCount ? severity : 0);
  const uncertainty = evidenceCount >= 2 ? 'high' : (evidenceCount === 1 ? 'moderate' : 'none');
  const reason = flags.length ? 'failure-signals-detected' : 'no-failure-signal';
  return {
    ...base, detected: flags.length > 0, flags, flagCodes: codes,
    severity: flags.length ? severity : 0, penalty: flags.length ? penalty : 0,
    confidence, uncertainty, reason,
    evidence: {
      supportDocs, unknownKeys, inputKeyCount: inputList.length, unknownRatio,
      duplicateRoutes: int(duplicateRoutes), recentRepeated: int(recentRepeated),
      inputKeyCountRecorded: inputKeyCount
    }
  };
}

export function recordMetacognitionTurn(state, {
  profile = null, turn = null, at = '', messageId = null, bounds = METACOGNITION_BOUNDS
} = {}) {
  const next = cloneState(state);
  next.bounds = { ...METACOGNITION_BOUNDS, ...next.bounds, ...bounds };
  const p = profile && typeof profile === 'object' ? profile : null;
  const flags = p && Array.isArray(p.flags) ? p.flags.slice(0, 8).map(f => ({
    code: typeof f.code === 'string' ? f.code.slice(0, 48) : 'unknown-signal',
    severity: round4(clamp(f.severity, 0, 1)),
    evidence: f.evidence && typeof f.evidence === 'object' ? JSON.parse(JSON.stringify(f.evidence)) : {}
  })) : [];
  const event = {
    mode: p?.mode === 'off' ? 'off' : 'metacognitive', active: p?.mode !== 'off',
    applied: flags.length > 0,
    reason: typeof p?.reason === 'string' ? p.reason.slice(0, 80) : 'no-profile',
    eventId: 'mc_' + (next.totals.turns + next.totals.noReliable + 1),
    turn: Number.isFinite(turn) ? turn : null, at: typeof at === 'string' ? at : '',
    messageId: typeof messageId === 'string' ? messageId : null,
    detected: flags.length > 0, flagCount: flags.length, flags,
    severity: round4(p?.severity ?? 0), penalty: round4(p?.penalty ?? 0),
    confidence: round4(p?.confidence ?? 0), uncertainty: p?.uncertainty || 'none',
    bounds: { ...next.bounds }
  };
  next.events.push(JSON.parse(JSON.stringify(event)));
  while (next.events.length > next.bounds.maxEvents) next.events.shift();
  next.totals.turns++;
  if (!p) next.totals.noReliable++;
  else if (flags.length) { next.totals.detected++; next.totals.flags += flags.length; }
  else next.totals.clean++;
  next.last = JSON.parse(JSON.stringify(event));
  return next;
}

export function metacognitionSummary(state, { mode = 'metacognitive', active = true } = {}) {
  const s = state && typeof state === 'object' ? state : emptyMetacognitionState();
  const bounds = { ...METACOGNITION_BOUNDS, ...(s.bounds || {}) };
  const cleanLast = e => {
    if (!e || typeof e !== 'object') return null;
    return {
      applied: !!e.applied, reason: e.reason, eventId: e.eventId, turn: e.turn, at: e.at,
      messageId: e.messageId, detected: !!e.detected, flagCount: int(e.flagCount),
      flags: (e.flags || []).map(f => ({ code: f.code, severity: f.severity, evidence: { ...(f.evidence || {}) } })),
      severity: round4(e.severity ?? 0), penalty: round4(e.penalty ?? 0),
      confidence: round4(e.confidence ?? 0), uncertainty: e.uncertainty || 'none'
    };
  };
  const last = cleanLast(s.last);
  if (!active) {
    return {
      mode: 'off', active: false, eventCount: (s.events || []).length,
      totals: { ...emptyMetacognitionState().totals, ...(s.totals || {}) },
      bounds, signals: SIGNALS.slice(), last
    };
  }
  // Count detected flags by code without keeping dialogue.
  const counts = {};
  for (const e of s.events || []) for (const f of e.flags || []) counts[f.code] = (counts[f.code] || 0) + 1;
  return {
    mode, active: true, eventCount: (s.events || []).length,
    totals: { ...emptyMetacognitionState().totals, ...(s.totals || {}) },
    bounds, signals: SIGNALS.slice(), flagCounts: counts,
    detectionRate: s.totals?.turns ? round4((s.totals.detected || 0) / s.totals.turns) : 0,
    last
  };
}

export { SIGNALS as METACOGNITION_SIGNALS };
