import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { validateSave } from '../src/persistence.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';
import {
  SCHEDULER_BOUNDS, emptySchedulerState, planInference, recordSchedulerTurn,
  schedulerOutcomeUpdate, schedulerSummary
} from '../src/scheduler.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';

function fixture({ off = false } = {}) {
  const b = new Brain({ seed: 39 });
  b.setFeature('resourceAwareScheduling', !off);
  for (const f of ['selfSupervisedLearning', 'metacognitiveFailureDetection', 'continualEvaluation', 'strategySelection', 'adaptiveExploration', 'candidateCompetition', 'iterativeRefinement']) {
    b.setFeature(f, false);
  }
  for (const a of ['kavo', 'milo', 'sora', 'pico', 'tavi', 'nemi', 'rila', 'bree', 'dara', 'lumi']) {
    b.teach({ input: a + ' carries wick', replyText: 'cobalt shine', now: T0 });
  }
  return b;
}

test('scheduler plans bounded work allocations and caps for constrained, balanced and generous budgets', () => {
  const base = planInference({ featureOn: true, level: 'constrained', state: emptySchedulerState() });
  assert.equal(base.mode, 'scheduled');
  assert.equal(base.level, 'constrained');
  assert.equal(base.workUnits, 4);
  assert.deepEqual(base.allocations, { retrieval: 1, exploration: 1, refinement: 1, consolidation: 1 });
  assert.equal(base.caps.maxDocs, 4);
  assert.equal(base.caps.poolCap, 3);
  assert.equal(base.caps.refinementMaxRounds, 0);
  assert.equal(base.caps.consolidation, false);
  assert.deepEqual(base.skipped, ['refinement', 'consolidation']);
  assert.equal(base.knowledgeRetained, true);
  const balanced = planInference({ featureOn: true, level: 'balanced', state: emptySchedulerState() });
  assert.equal(balanced.workUnits, 8);
  assert.deepEqual(balanced.allocations, { retrieval: 2, exploration: 2, refinement: 2, consolidation: 2 });
  assert.equal(balanced.caps.maxDocs, 8);
  assert.equal(balanced.caps.poolCap, 4);
  assert.equal(balanced.caps.refinementMaxRounds, 1);
  assert.equal(balanced.caps.consolidation, true);
  const generous = planInference({ featureOn: true, level: 'generous', state: emptySchedulerState() });
  assert.equal(generous.workUnits, 12);
  assert.deepEqual(generous.allocations, { retrieval: 3, exploration: 3, refinement: 3, consolidation: 3 });
  assert.equal(generous.caps.maxDocs, null);
  assert.equal(generous.caps.poolCap, 8);
  assert.equal(generous.caps.refinementMaxRounds, 3);
  const custom = planInference({ featureOn: true, level: 'balanced', maxWorkUnits: 6, state: emptySchedulerState() });
  assert.equal(Object.values(custom.allocations).reduce((n, v) => n + v, 0), 6);
  const off = planInference({ featureOn: false, level: 'constrained', state: emptySchedulerState() });
  assert.equal(off.mode, 'off');
  assert.equal(off.active, false);
  assert.equal(off.caps.maxDocs, null);
  assert.equal(off.caps.refinementMaxRounds, SCHEDULER_BOUNDS.maxRefinementRounds);
  const cancel = planInference({ featureOn: true, level: 'constrained', cancel: true, state: emptySchedulerState() });
  assert.equal(cancel.cancelled, true);
  assert.equal(cancel.reason, 'cancelled-before-inference');
});

test('constrained budget reduces real retrieval and skipped work without deleting knowledge', () => {
  const b = fixture();
  const before = clone(b.store.snapshot());
  const vocabBefore = b.stats().vocabulary;
  b.setInferenceBudget({ level: 'constrained' });
  const a = b.respond('tova carries wick', { seed: 1, now: T0 });
  assert.equal(a.scheduler.level, 'constrained');
  assert.equal(a.scheduler.caps.maxDocs, 4);
  assert.equal(a.scheduler.caps.poolCap, 3);
  assert.equal(a.scheduler.caps.refinementMaxRounds, 0);
  assert.equal(a.scheduler.caps.consolidation, false);
  assert.deepEqual(a.scheduler.skipped, ['refinement', 'consolidation']);
  assert.equal(a.scheduler.knowledgeRetained, true);
  assert.ok(b.lastDiagnostics.scheduler.observed.retrievalDocs <= 4);
  assert.equal(b.lastDiagnostics.scheduler.observed.consolidation, false);
  assert.equal(b.lastDiagnostics.scheduler.observed.refinementRounds, 0);
  assert.equal(a.kind, 'generated');
  assert.ok(a.text.length > 0);
  assert.deepEqual(b.store.snapshot(), before);
  assert.equal(b.stats().vocabulary, vocabBefore);
  const g = fixture();
  g.setInferenceBudget({ level: 'generous' });
  const m = g.respond('tova carries wick', { seed: 1, now: T0 });
  assert.equal(m.scheduler.level, 'generous');
  assert.equal(m.scheduler.caps.consolidation, true);
  assert.equal(g.lastDiagnostics.scheduler.observed.consolidation, true);
  assert.ok(g.lastDiagnostics.scheduler.observed.retrievalDocs > b.lastDiagnostics.scheduler.observed.retrievalDocs);
  assert.equal(g.stats().experiences, b.stats().experiences);
});

test('constrained budget caps refinement rounds while generous budget keeps quality path', () => {
  const build = () => {
    const b = new Brain({ seed: 39 });
    for (const f of ['selfSupervisedLearning', 'metacognitiveFailureDetection', 'continualEvaluation', 'strategySelection', 'adaptiveExploration', 'candidateCompetition', 'calibratedUncertainty']) b.setFeature(f, false);
    for (const a of ['kavo', 'milo', 'sora', 'pico']) b.teach({ input: a + ' carries wick', replyText: 'cobalt shine', now: T0 });
    b.teach({ input: 'tova carries wick', replyText: 'amber glow bright\n# prefer amber glow bright', now: T0 });
    return b;
  };
  const constrained = build(); constrained.setInferenceBudget({ level: 'constrained' });
  const generous = build(); generous.setInferenceBudget({ level: 'generous' });
  constrained.respond('tova carries wick', { seed: 1, now: T0 });
  generous.respond('tova carries wick', { seed: 1, now: T0 });
  assert.equal(constrained.lastDiagnostics.selection.refinement.maxRounds, 0);
  assert.equal(constrained.lastDiagnostics.selection.refinement.rounds, 0);
  assert.equal(constrained.lastDiagnostics.schedulerTurn.observed.refinementRounds, 0);
  assert.ok(constrained.lastDiagnostics.schedulerTurn.skipped.includes('refinement'));
  assert.equal(generous.lastDiagnostics.selection.refinement.rounds, 2);
  assert.equal(generous.lastDiagnostics.selection.refinement.changed, true);
  assert.equal(generous.lastDiagnostics.selection.refinement.penalizedCount, 1);
  assert.ok(generous.lastDiagnostics.schedulerTurn.observed.refinementRounds >= 1);
  assert.ok(generous.lastDiagnostics.selection.refinement.stopReason === 'refined-output-consistent');
  assert.equal(generous.lastDiagnostics.schedulerTurn.allocations.refinement, 3);
});

test('cancelled inference changes no learned, tokenizer, neural, chat or scheduler state', () => {
  const b = fixture();
  b.respond('tova carries wick', { seed: 1, now: T0 });
  b.setInferenceBudget({ level: 'constrained' });
  const before = clone(b.snapshot());
  const seqBefore = b.seq;
  const chatLen = b.chat.length;
  const msg = b.respond('milo carries wick', { seed: 2, now: T0, cancelInference: true });
  assert.equal(msg.kind, 'status');
  assert.equal(msg.cancelled, true);
  assert.equal(msg.replyKind, 'inference-cancelled');
  assert.equal(msg.scheduler.cancelled, true);
  assert.equal(msg.scheduler.reason, 'cancelled-before-inference');
  assert.equal(msg.scheduler.knowledgeRetained, true);
  assert.equal(b.lastDiagnostics.status, 'cancelled');
  assert.equal(b.lastDiagnostics.cancellation, true);
  assert.equal(b.lastDiagnostics.knowledgeRetained, true);
  assert.equal(b.seq, seqBefore);
  assert.equal(b.chat.length, chatLen);
  assert.deepEqual(b.snapshot(), before);
  const normal = b.respond('milo carries wick', { seed: 2, now: T0 });
  assert.equal(normal.kind, 'generated');
  assert.ok(normal.text.length > 0);
});

test('real correction and confirmation outcomes update measured stage utility and allocation', () => {
  const b = fixture();
  for (const f of ['iterativeRefinement', 'constraintPropagation', 'workingMemory', 'entityContinuity', 'calibratedUncertainty']) b.setFeature(f, false);
  b.setInferenceBudget({ level: 'constrained' });
  const msg = b.respond('tova carries wick', { seed: 1, now: T0 });
  assert.equal(b.schedulerState.stages.retrieval.failures, 0);
  const fix = b.fixAnswer({ messageId: msg.id, text: 'kora rests quiet', now: T0 });
  assert.equal(fix.ok, true);
  assert.equal(fix.schedulerOutcome.Outcome, undefined);
  assert.equal(fix.schedulerOutcome.outcome, 'failure');
  assert.equal(fix.schedulerOutcome.source, 'correction');
  assert.ok(b.schedulerState.stages.retrieval.failures >= 1);
  assert.ok(b.schedulerState.stages.exploration.failures >= 1);
  assert.equal(b.schedulerState.stages.refinement.runs, 0);
  assert.ok(b.schedulerState.stages.refinement.skipped >= 1);
  const after = b.respond('tova carries wick', { seed: 2, now: T0 });
  assert.equal(after.kind, 'generated');
  const teach = b.teach({ input: 'tova carries wick', replyText: after.text, now: T0 });
  assert.equal(teach.ok, true);
  assert.ok(teach.schedulerOutcome);
  assert.equal(teach.schedulerOutcome.outcome, 'success');
  assert.ok(b.schedulerState.stages.retrieval.successes >= 1);
  const summary = b.schedulerSummary();
  assert.equal(summary.stages.retrieval.source, 'measured-outcomes');
  assert.ok(summary.stages.retrieval.runs >= 2);
  const custom = planInference({ featureOn: true, level: 'balanced', maxWorkUnits: 6, state: b.schedulerState });
  assert.equal(Object.values(custom.allocations).reduce((n, v) => n + v, 0), 6);
  assert.ok(custom.utility.retrieval.utility <= custom.utility.exploration.utility);
  assert.equal(custom.reason, 'scheduled-measured-utility');
});

test('scheduler state survives persistence round trip and feature toggle', () => {
  const b = fixture();
  b.setInferenceBudget({ level: 'balanced', maxWorkUnits: 7 });
  b.respond('tova carries wick', { seed: 1, now: T0 });
  const summary = b.schedulerSummary();
  assert.equal(summary.budgetLevel, 'balanced');
  assert.equal(summary.maxWorkUnits, 7);
  const restored = Brain.fromSave(clone(b.snapshot()));
  assert.deepEqual(restored.schedulerSummary(), summary);
  assert.equal(restored.schedulerState.budgetLevel, 'balanced');
  assert.equal(restored.schedulerState.maxWorkUnits, 7);
  restored.setFeature('resourceAwareScheduling', false);
  assert.equal(restored.schedulerSummary().mode, 'off');
  const off = restored.respond('tova carries wick', { seed: 1, now: T0 });
  assert.equal(off.scheduler.mode, 'off');
  assert.equal(restored.schedulerState.totals.turns, b.schedulerState.totals.turns);
  const offCancel = restored.respond('tova carries wick', { seed: 1, now: T0, cancelInference: true });
  assert.equal(offCancel.cancelled, undefined);
  const bad = clone(b.snapshot());
  bad.resourceScheduler.stages.retrieval.runs = -1;
  const res = validateSave(bad);
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Resource scheduler state is invalid');
});

test('negative controls: neutral plans, bounded events and redacted diagnostics', () => {
  let state = emptySchedulerState();
  for (let i = 0; i < 30; i++) {
    const plan = planInference({ featureOn: true, level: 'constrained', state });
    state = recordSchedulerTurn(state, { plan, observed: { retrievalDocs: 2, candidates: 2, poolSize: 2, refinementRounds: 0, consolidation: false, ms: 4 }, turn: i, at: T0, messageId: 'm' + i });
  }
  assert.ok(state.events.length <= SCHEDULER_BOUNDS.maxEvents);
  assert.equal(state.events.length, 24);
  assert.equal(state.totals.turns, 30);
  const applied = schedulerOutcomeUpdate(state, { messageId: 'm29', outcome: 'success', source: 'confirmation', turn: 30, at: T0 });
  assert.equal(applied.applied, true);
  assert.equal(applied.event.outcome, 'success');
  const missing = schedulerOutcomeUpdate(state, { messageId: 'absent', outcome: 'failure' });
  assert.equal(missing.applied, false);
  const off = schedulerSummary(emptySchedulerState(), { mode: 'off', active: false });
  assert.equal(off.mode, 'off');
  assert.equal(off.knowledgeRetained, undefined);
  const b = fixture();
  b.setInferenceBudget({ level: 'constrained' });
  b.respond('tova carries wick', { seed: 1, now: T0 });
  const report = buildDiagnosticsReport({
    stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings, chat: b.chat, includeChat: false
  });
  const json = JSON.stringify(report.lastTurn.scheduler) + JSON.stringify(report.lastTurn.schedulerState) + JSON.stringify(report.stats.resourceScheduler);
  for (const word of ['tova', 'carries', 'wick', 'cobalt', 'shine']) assert.equal(json.includes(word), false);
  assert.equal(report.stats.resourceScheduler.budgetLevel, 'constrained');
  assert.equal(report.stats.resourceScheduler.knowledgeRetained, true);
  assert.equal(report.lastTurn.scheduler.knowledgeRetained, true);
});

test('out-of-range budgets and unknown levels clamp to bounded plans', () => {
  const tiny = planInference({ featureOn: true, level: 'balanced', maxWorkUnits: 1, state: emptySchedulerState() });
  assert.equal(tiny.workUnits, 4);
  assert.equal(Object.values(tiny.allocations).every(v => v >= 1), true);
  assert.equal(Object.values(tiny.allocations).reduce((n, v) => n + v, 0), 4);
  const huge = planInference({ featureOn: true, level: 'generous', maxWorkUnits: 9999, state: emptySchedulerState() });
  assert.equal(huge.maxWorkUnits, SCHEDULER_BOUNDS.maxWorkUnits);
  assert.equal(huge.workUnits, SCHEDULER_BOUNDS.maxWorkUnits);
  assert.ok(huge.caps.poolCap <= SCHEDULER_BOUNDS.maxPool && huge.caps.poolCap >= SCHEDULER_BOUNDS.minPool);
  assert.ok(huge.caps.refinementMaxRounds <= SCHEDULER_BOUNDS.maxRefinementRounds);
  const unknown = planInference({ featureOn: true, level: 'unlimited', state: emptySchedulerState() });
  assert.equal(unknown.level, 'balanced');
  assert.equal(unknown.reason, 'scheduled-even-allocation');
  const noState = planInference({ featureOn: true, level: 'constrained', state: null });
  assert.equal(noState.workUnits, 4);
  assert.equal(noState.caps.maxDocs, 4);
  const summary = schedulerSummary(emptySchedulerState());
  assert.equal(summary.mode, 'scheduled');
  assert.ok(summary.stages.retrieval.utility > 0);
  assert.equal(Object.keys(summary.stages).length, 4);
});
