// Feature 40: continual evaluation and rollback.
// Maintains bounded versioned checkpoints of the learning state and evaluates
// representative held-out probes (explicit caller tasks or fixed-seed stored
// probes chosen deterministically when a checkpoint is made). Comparing the
// current brain with the checkpoint on the same probes detects regressions.
// Rollback restores the checkpoint's complete learning state, including
// unrelated committed experiences present at that checkpoint, and records
// the rollback in the continued evaluation history. No fixture text lives
// here; tasks and answers come only from the caller or the experience store.

export const CONTINUAL_BOUNDS = Object.freeze({
  maxCheckpoints: 3,
  maxEvaluations: 16,
  maxTasks: 6,
  maxTaskTextLength: 200,
  maxLabelLength: 80,
  autoInterval: 16,
  tolerance: 0.15,
  seeds: Object.freeze([1])
});

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round4 = v => +(Math.round((Number(v) || 0) * 10000) / 10000).toFixed(4);
const int = v => Number.isInteger(v) && v >= 0 ? v : 0;

export function normalizeEvaluationText(text) {
  return String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();
}

// Stable 32-bit FNV-1a hash, used for deterministic probe selection and
// checkpoint fingerprints. No cryptographic claim is made.
export function stableHash(value) {
  const str = typeof value === 'string' ? value : JSON.stringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function emptyContinualState() {
  return {
    checkpoints: [], evaluations: [], updates: 0,
    totals: { checkpoints: 0, evaluations: 0, regressions: 0, rollbacks: 0, autoCheckpoints: 0, autoEvaluations: 0, noReliable: 0 },
    lastEvaluation: null, lastRollback: null, lastCheckpoint: null,
    bounds: { ...CONTINUAL_BOUNDS }
  };
}

function cloneState(state) {
  const base = state && typeof state === 'object' ? state : emptyContinualState();
  return {
    checkpoints: (base.checkpoints || []).map(c => JSON.parse(JSON.stringify(c))),
    evaluations: (base.evaluations || []).map(e => JSON.parse(JSON.stringify(e))),
    updates: int(base.updates),
    totals: { ...emptyContinualState().totals, ...(base.totals || {}) },
    lastEvaluation: base.lastEvaluation ? JSON.parse(JSON.stringify(base.lastEvaluation)) : null,
    lastRollback: base.lastRollback ? JSON.parse(JSON.stringify(base.lastRollback)) : null,
    lastCheckpoint: base.lastCheckpoint ? JSON.parse(JSON.stringify(base.lastCheckpoint)) : null,
    bounds: { ...CONTINUAL_BOUNDS, ...(base.bounds || {}) }
  };
}

// Validate and normalize explicit probe tasks. A task needs an input and an
// expected reply; optional id/label/docId are retained as provenance.
export function cleanEvaluationTasks(tasks, bounds = CONTINUAL_BOUNDS) {
  const b = { ...CONTINUAL_BOUNDS, ...bounds };
  const out = [];
  if (!Array.isArray(tasks)) return out;
  for (const raw of tasks) {
    if (!raw || typeof raw !== 'object') continue;
    const input = String(raw.input ?? '').trim().slice(0, b.maxTaskTextLength);
    const expectedReply = String(raw.expectedReply ?? raw.expected ?? '').trim().slice(0, b.maxTaskTextLength);
    if (!input || !expectedReply) continue;
    const expectedSignature = normalizeEvaluationText(expectedReply);
    if (!expectedSignature) continue;
    if (out.some(t => normalizeEvaluationText(t.input) === normalizeEvaluationText(input) && t.expectedSignature === expectedSignature)) continue;
    out.push({
      taskId: String(raw.taskId || raw.id || ('probe_' + stableHash(input + '\u0000' + expectedReply))).slice(0, 80),
      docId: raw.docId && typeof raw.docId === 'string' ? raw.docId.slice(0, 80) : null,
      input, expectedReply, expectedSignature,
      expectedKeyCount: Array.isArray(raw.expectedKeys) ? raw.expectedKeys.length : (Number.isFinite(raw.expectedKeyCount) ? raw.expectedKeyCount : 0)
    });
    if (out.length >= b.maxTasks) break;
  }
  return out;
}

// Choose a deterministic, bounded set of stored experiences as evaluation
// probes when the caller does not supply held-out tasks. Records are sorted
// by a stable hash, not by file or insertion order, and each expected reply
// is the record's learned reply at checkpoint time.
export function selectEvaluationTasks(records, bounds = CONTINUAL_BOUNDS) {
  const b = { ...CONTINUAL_BOUNDS, ...bounds };
  const eligible = (Array.isArray(records) ? records : [])
    .filter(r => r && r.kind !== 'equivalence' && !r.withdrawn && typeof r.input === 'string' && typeof r.reply === 'string' &&
      r.input.trim() && r.reply.trim())
    .map(r => ({
      taskId: 'probe_' + stableHash(String(r.id || '') + '\u0000' + r.input + '\u0000' + r.reply),
      docId: typeof r.id === 'string' ? r.id : null,
      input: r.input.trim().slice(0, b.maxTaskTextLength),
      expectedReply: r.reply.trim().slice(0, b.maxTaskTextLength),
      expectedSignature: normalizeEvaluationText(r.reply),
      expectedKeyCount: 0,
      _ord: stableHash(String(r.id || '') + '\u0000' + r.input + '\u0000' + r.reply)
    }))
    .filter(t => t.expectedSignature)
    .sort((a, c) => a._ord.localeCompare(c._ord) || a.taskId.localeCompare(c.taskId));
  const seen = new Set();
  const out = [];
  for (const t of eligible) {
    const key = normalizeEvaluationText(t.input) + '\u0000' + t.expectedSignature;
    if (seen.has(key)) continue;
    seen.add(key);
    const { _ord, ...task } = t;
    out.push(task);
    if (out.length >= b.maxTasks) break;
  }
  return out;
}

export function scoreContinualTask(task, replyText) {
  const got = normalizeEvaluationText(replyText);
  const expected = task?.expectedSignature || normalizeEvaluationText(task?.expectedReply);
  const passed = !!got && !!expected && got === expected;
  return { taskId: task?.taskId || null, docId: task?.docId || null, passed, expectedLength: expected.length, gotLength: got.length };
}

export function continualCheckpointSummary(cp, { includeTasks = false } = {}) {
  if (!cp || typeof cp !== 'object') return null;
  const out = {
    checkpointId: cp.checkpointId, label: cp.label || '', auto: !!cp.auto,
    createdAt: cp.createdAt || '', taskCount: (cp.tasks || []).length,
    experienceCount: int(cp.summary?.experienceCount), correctionCount: int(cp.summary?.correctionCount),
    updateCount: int(cp.summary?.updateCount), fingerprint: cp.summary?.fingerprint || null,
    payloadBytes: Number(cp.summary?.payloadBytes) || 0
  };
  if (includeTasks) out.tasks = (cp.tasks || []).map(t => ({ ...t }));
  return out;
}

export function continualEvaluationRecord(cp, {
  evaluations = [], rollbacks = [], state = null, mode = 'continual', active = true
} = {}) {
  const s = state && typeof state === 'object' ? state : emptyContinualState();
  const bounds = { ...CONTINUAL_BOUNDS, ...(s.bounds || {}) };
  return { cp, evaluations, rollbacks, bounds, mode, active };
}
