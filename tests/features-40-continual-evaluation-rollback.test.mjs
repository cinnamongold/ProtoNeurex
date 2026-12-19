import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { validateSave } from '../src/persistence.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';
import {
  CONTINUAL_BOUNDS, emptyContinualState, cleanEvaluationTasks, selectEvaluationTasks,
  scoreContinualTask, stableHash
} from '../src/continual.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';

function fixture({ off = false } = {}) {
  const b = new Brain({ seed: 40 });
  b.setFeature('continualEvaluation', !off);
  for (const f of ['strategySelection', 'adaptiveExploration', 'selfSupervisedLearning', 'metacognitiveFailureDetection', 'resourceAwareScheduling', 'candidateCompetition', 'iterativeRefinement']) {
    b.setFeature(f, false);
  }
  b.teach({ input: 'zumi counts stones', replyText: 'piko stacks pebbles', now: T0 });
  b.teach({ input: 'tova paints walls', replyText: 'vemi colors doors', now: T0 });
  return b;
}

test('checkpoint and held-out evaluation expose provenance, baseline and no-regression control', () => {
  const b = fixture();
  const cp = b.createCheckpoint({
    label: 'base', tasks: [
      { input: 'zumi counts stones', expectedReply: 'piko stacks pebbles' },
      { input: 'tova paints walls', expectedReply: 'vemi colors doors' }
    ], now: T0
  });
  assert.equal(cp.ok, true);
  assert.equal(cp.taskCount, 2);
  assert.equal(cp.heldOut, true);
  assert.match(cp.checkpoint.checkpointId, /^ck_/);
  assert.equal(cp.checkpoint.fingerprint.length, 8);
  assert.equal(cp.checkpoint.payloadBytes > 0, true);
  assert.equal(b.listCheckpoints().length, 1);
  assert.equal(b.continualState.checkpoints[0].payload.continualEvaluation, undefined);
  const ev = b.evaluateLearning({ checkpointId: cp.checkpoint.checkpointId, now: T0 });
  assert.equal(ev.ok, true);
  assert.equal(ev.mode, 'continual');
  assert.equal(ev.heldOut, true);
  assert.equal(ev.source, 'checkpoint-tasks');
  assert.equal(ev.current.accuracy, 1);
  assert.equal(ev.baseline.accuracy, 1);
  assert.equal(ev.delta, 0);
  assert.equal(ev.regression, false);
  assert.equal(ev.reason, 'no-regression');
  assert.equal(ev.taskCount, 2);
  assert.equal(ev.taskResults.every(r => r.passed), true);
  assert.equal(JSON.stringify(ev).includes('piko stacks pebbles'), false);
  const summary = b.continualEvaluationSummary();
  assert.equal(summary.checkpointCount, 1);
  assert.equal(summary.evaluationCount, 1);
  assert.equal(summary.totals.evaluations, 1);
  assert.equal(summary.lastEvaluation.regression, false);
});

test('harmful update is detected as a regression and rollback restores exact checkpoint state including unrelated experiences', () => {
  const b = fixture();
  const beforeSnapshot = clone(b.snapshot());
  const cp = b.createCheckpoint({
    label: 'base', tasks: [
      { input: 'zumi counts stones', expectedReply: 'piko stacks pebbles' },
      { input: 'tova paints walls', expectedReply: 'vemi colors doors' }
    ], now: T0
  });
  for (let i = 0; i < 6; i++) b.teach({ input: 'zumi counts stones', replyText: 'piko stacks stones', now: T0 });
  const bad = b.evaluateLearning({ checkpointId: cp.checkpoint.checkpointId, now: T0 });
  assert.equal(bad.ok, true);
  assert.ok(bad.current.accuracy < bad.baseline.accuracy);
  assert.ok(bad.delta <= -0.15);
  assert.equal(bad.regression, true);
  assert.equal(bad.reason, 'regression-detected');
  assert.equal(bad.baselineReliable, true);
  assert.equal(b.continualState.totals.regressions, 1);
  const rollback = b.rollbackToCheckpoint(cp.checkpoint.checkpointId, { now: T0 });
  assert.equal(rollback.ok, true);
  assert.equal(rollback.restored, true);
  assert.equal(rollback.exactRecovery, true);
  assert.equal(rollback.unrelatedPreserved, true);
  assert.equal(rollback.fingerprintAfter, cp.checkpoint.fingerprint);
  assert.equal(rollback.checkpointFingerprint, cp.checkpoint.fingerprint);
  assert.equal(rollback.restoredExperienceCount, 2);
  assert.equal(b.continualState.totals.rollbacks, 1);
  assert.equal(b.continualState.lastRollback.exactRecovery, true);
  assert.equal(b.stats().experiences, 2);
  const savedBefore = beforeSnapshot.experiences.records.map(r => [r.id, r.reply]);
  const savedAfter = b.snapshot().experiences.records.map(r => [r.id, r.reply]);
  assert.deepEqual(savedAfter, savedBefore);
  const m1 = b.respond('zumi counts stones', { seed: 1, now: T0 });
  const m2 = b.respond('tova paints walls', { seed: 1, now: T0 });
  assert.equal(m1.text, 'piko stacks pebbles');
  assert.equal(m2.text, 'vemi colors doors');
});

test('substantial updates create an automatic checkpoint and later automatic evaluation detects a regression', () => {
  const b = fixture();
  const words = ['aal', 'bem', 'cim', 'dov', 'eku', 'fim', 'gol', 'hup', 'irn', 'jot', 'kuz', 'lom', 'mip', 'nud', 'oir', 'pax'];
  for (let i = 0; i < CONTINUAL_BOUNDS.autoInterval; i++) {
    b.teach({ input: 'zumi sees ' + words[i], replyText: 'piko names ' + words[i], now: T0 });
  }
  let summary = b.continualEvaluationSummary();
  assert.equal(summary.checkpointCount, 1);
  assert.equal(summary.lastCheckpoint.auto, true);
  assert.equal(summary.updateCount, 2);
  assert.equal(summary.totals.autoCheckpoints, 1);
  const first = b.continualState.checkpoints[0];
  assert.ok(first.tasks.length >= 1);
  const poison = first.tasks[0].input;
  for (let i = 0; i < Math.floor(CONTINUAL_BOUNDS.autoInterval / 2); i++) {
    b.teach({ input: poison, replyText: 'wrong answer entirely', now: T0 });
  }
  let n = 0;
  for (let i = 0; i < CONTINUAL_BOUNDS.autoInterval && b.continualEvaluationSummary().updateCount < CONTINUAL_BOUNDS.autoInterval; i++) {
    b.teach({ input: 'piko sees ' + words[(i + 3) % words.length] + ' ' + words[i % words.length], replyText: 'vemi names ' + words[(i + 1) % words.length], now: T0 });
  }
  summary = b.continualEvaluationSummary();
  assert.ok(summary.checkpointCount >= 1);
  assert.ok(summary.evaluationCount >= 1);
  assert.ok(summary.totals.autoEvaluations >= 1);
  assert.equal(summary.lastEvaluation.auto, true);
  assert.equal(summary.lastEvaluation.regression, true);
  assert.equal(summary.lastEvaluation.reason, 'regression-detected');
  assert.equal(summary.totals.autoCheckpoints >= 2, true);
  void n;
});

test('feature off and missing/empty checkpoint paths abstain without mutation', () => {
  const off = fixture({ off: true });
  const before = clone(off.snapshot());
  for (let i = 0; i < 16; i++) off.teach({ input: 'kavo waits ' + 'w' + i, replyText: 'kavo rests calm', now: T0 });
  assert.equal(off.continualEvaluationSummary().mode, 'off');
  assert.equal(off.continualEvaluationSummary().checkpointCount, 0);
  assert.equal(off.createCheckpoint({ label: 'x', now: T0 }).reason, 'feature-off');
  assert.equal(off.evaluateLearning({ now: T0 }).reason, 'feature-off');
  assert.equal(off.rollbackToCheckpoint('ck_none', { now: T0 }).reason, 'feature-off');
  assert.equal(off.continualState.checkpoints.length, 0);
  const b = fixture();
  const noCp = b.evaluateLearning({ now: T0 });
  assert.equal(noCp.ok, false);
  assert.equal(noCp.reason, 'no-checkpoint');
  const missing = b.rollbackToCheckpoint('ck_missing', { now: T0 });
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, 'checkpoint-not-found');
  const empty = new Brain({ seed: 41 });
  const cp = empty.createCheckpoint({ label: 'empty', now: T0 });
  assert.equal(cp.ok, true);
  assert.equal(cp.taskCount, 0);
  const ev = empty.evaluateLearning({ checkpointId: cp.checkpoint.checkpointId, now: T0 });
  assert.equal(ev.ok, false);
  assert.equal(ev.reason, 'no-held-out-tasks');
  assert.equal(empty.stats().experiences, 0);
});

test('negative controls: unreliable baseline does not claim regression and explicit held-out tasks are used', () => {
  const b = fixture();
  const cp = b.createCheckpoint({
    label: 'bad-baseline', tasks: [{ input: 'zumi counts stones', expectedReply: 'never taught reply' }], now: T0
  });
  const ev = b.evaluateLearning({ checkpointId: cp.checkpoint.checkpointId, now: T0 });
  assert.equal(ev.baseline.accuracy, 0);
  assert.equal(ev.baselineReliable, false);
  assert.equal(ev.regression, false);
  assert.equal(ev.reason, 'insufficient-baseline');
  const explicit = b.evaluateLearning({
    checkpointId: cp.checkpoint.checkpointId, now: T0,
    tasks: [{ input: 'zumi counts stones', expectedReply: 'piko stacks pebbles' }]
  });
  assert.equal(explicit.source, 'explicit-tasks');
  assert.equal(explicit.taskCount, 1);
  assert.equal(explicit.current.accuracy, 1);
  assert.equal(explicit.baseline.accuracy, 1);
  assert.equal(explicit.regression, false);
  const invalidTasks = cleanEvaluationTasks([{ input: '', expectedReply: 'x' }, { input: 'x', expectedReply: '' }, null]);
  assert.equal(invalidTasks.length, 0);
  const auto = selectEvaluationTasks(b.store.all(), { maxTasks: 1 });
  assert.equal(auto.length, 1);
  assert.equal(scoreContinualTask({ expectedSignature: 'piko stacks pebbles' }, 'piko stacks pebbles').passed, true);
  assert.equal(scoreContinualTask({ expectedSignature: 'piko stacks pebbles' }, 'wrong').passed, false);
  assert.equal(stableHash('abc'), stableHash('abc'));
});

test('checkpoint and evaluation state survive snapshot round trip and bounds trimming', () => {
  const b = fixture();
  const ids = [];
  for (let i = 0; i < 5; i++) {
    const cp = b.createCheckpoint({ label: 'cp' + i, tasks: [{ input: 'zumi counts stones', expectedReply: 'piko stacks pebbles' }], now: T0 });
    ids.push(cp.checkpoint.checkpointId);
  }
  assert.equal(b.listCheckpoints().length, CONTINUAL_BOUNDS.maxCheckpoints);
  assert.equal(b.listCheckpoints().some(c => c.checkpointId === ids[0]), false);
  for (let i = 0; i < 20; i++) b.evaluateLearning({ checkpointId: ids[4], now: T0 });
  assert.ok(b.continualState.evaluations.length <= CONTINUAL_BOUNDS.maxEvaluations);
  assert.equal(b.continualState.evaluations.length, 16);
  const summary = b.continualEvaluationSummary();
  const restored = Brain.fromSave(clone(b.snapshot()));
  assert.deepEqual(restored.continualEvaluationSummary(), summary);
  assert.equal(restored.continualState.checkpoints.length, 3);
  const ev = restored.evaluateLearning({ checkpointId: ids[4], now: T0 });
  assert.equal(ev.ok, true);
  assert.equal(ev.regression, false);
  const rollback = restored.rollbackToCheckpoint(ids[4], { now: T0 });
  assert.equal(rollback.ok, true);
  assert.equal(rollback.exactRecovery, true);
  assert.equal(restored.rollbackToCheckpoint(ids[0], { now: T0 }).ok, false);
  const bad = clone(b.snapshot());
  bad.continualEvaluation.checkpoints[0].payload = null;
  const res = validateSave(bad);
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Continual evaluation state is invalid');
});

test('diagnostic exports redact probe text and checkpoint labels while keeping evaluation metrics', () => {
  const b = fixture();
  const cp = b.createCheckpoint({
    label: 'secret-label', tasks: [{ input: 'zumi counts stones', expectedReply: 'piko stacks pebbles' }], now: T0
  });
  b.evaluateLearning({ checkpointId: cp.checkpoint.checkpointId, now: T0 });
  b.rollbackToCheckpoint(cp.checkpoint.checkpointId, { now: T0 });
  b.respond('zumi counts stones', { seed: 1, now: T0 });
  const report = buildDiagnosticsReport({
    stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings, chat: b.chat, includeChat: false
  });
  const json = JSON.stringify(report.stats.continualEvaluation) + JSON.stringify(report.lastTurn.continualEvaluation);
  for (const word of ['secret-label', 'secret', 'zumi', 'counts', 'stones', 'piko', 'pebbles', 'tova', 'paints']) {
    assert.equal(json.includes(word), false, 'continual diagnostic redaction must not include ' + word);
  }
  assert.equal(report.stats.continualEvaluation.checkpoints.length >= 1, true);
  assert.equal(report.stats.continualEvaluation.checkpoints[0].label.redacted, true);
  assert.equal(report.stats.continualEvaluation.checkpoints[0].payload, undefined);
  assert.equal(report.stats.continualEvaluation.checkpoints[0].tasks, undefined);
  assert.ok(report.stats.continualEvaluation.lastEvaluation);
  assert.equal(report.stats.continualEvaluation.totals.rollbacks, 1);
  const summary = emptyContinualState();
  assert.equal(summary.checkpoints.length, 0);
  assert.equal(summary.bounds.maxCheckpoints, 3);
});

test('stacked rollbacks restore each checkpoint state and keep continual history intact', () => {
  const b = fixture();
  const cp1 = b.createCheckpoint({ label: 'first', tasks: [{ input: 'zumi counts stones', expectedReply: 'piko stacks pebbles' }], now: T0 });
  b.teach({ input: 'zumi counts stones', replyText: 'piko stacks stones', now: T0 });
  const cp2 = b.createCheckpoint({ label: 'second', tasks: [{ input: 'zumi counts stones', expectedReply: 'piko stacks pebbles' }], now: T0 });
  b.teach({ input: 'zumi counts stones', replyText: 'piko stacks cubes', now: T0 });
  const r2 = b.rollbackToCheckpoint(cp2.checkpoint.checkpointId, { now: T0 });
  assert.equal(r2.ok, true);
  assert.equal(r2.exactRecovery, true);
  assert.equal(b.continualState.lastRollback.checkpointId, cp2.checkpoint.checkpointId);
  assert.equal(b.continualState.totals.rollbacks, 1);
  const afterSecond = b.continualState.totals.rollbacks;
  const r1 = b.rollbackToCheckpoint(cp1.checkpoint.checkpointId, { now: T0 });
  assert.equal(r1.ok, true);
  assert.equal(r1.exactRecovery, true);
  assert.equal(b.continualState.totals.rollbacks, afterSecond + 1);
  assert.equal(b.continualState.lastRollback.checkpointId, cp1.checkpoint.checkpointId);
  assert.equal(b.respond('zumi counts stones', { seed: 1, now: T0 }).text, 'piko stacks pebbles');
  const checkpointFingerprint = b.continualState.checkpoints[0].summary.fingerprint;
  assert.equal(r1.fingerprintAfter, checkpointFingerprint);
  assert.equal(b.snapshot().experiences.records.length, 2);
  assert.ok(b.continualState.checkpoints[0].payload.continualEvaluation === undefined);
});
