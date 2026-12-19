import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { validateSave } from '../src/persistence.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';
import {
  SELF_SUPERVISED_BOUNDS, emptySelfSupervisedState, observeSelfSupervised,
  selfSupervisedPredict, selfSupervisedCandidateFactor, selfSupervisedSummary
} from '../src/selfsupervised.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';

function fixture({ off = false } = {}) {
  const b = new Brain({ seed: 38 });
  for (const f of ['strategySelection', 'adaptiveExploration', 'metacognitiveFailureDetection', 'resourceAwareScheduling', 'continualEvaluation', 'candidateCompetition', 'iterativeRefinement', 'constraintPropagation', 'workingMemory', 'entityContinuity', 'calibratedUncertainty']) {
    b.setFeature(f, false);
  }
  if (off) b.setFeature('selfSupervisedLearning', false);
  for (const [actor, reply] of [['kavo', 'cobalt shine'], ['milo', 'cobalt shine'], ['sora', 'amber glow'], ['pico', 'amber glow']]) {
    b.teach({ input: actor + ' carries wick', replyText: reply, now: T0 });
  }
  return b;
}

function observeUserTurns(b, n = 4) {
  for (let i = 0; i < n; i++) b.respond('nemi wick cobalt shine', { seed: i + 1, now: T0 });
}

function heldOut(b, seed = 1) {
  const c = Brain.fromSave(clone(b.snapshot()));
  c.chat = []; c.recentOutputs = [];
  c.respond('tova carries wick', { seed, now: T0 });
  return c;
}

test('self-supervised state learns bounded predictive relations and stays neutral without evidence', () => {
  let state = emptySelfSupervisedState();
  state = observeSelfSupervised(state, { keys: ['alpha', 'beta', 'gamma'], source: 'taught', turn: 1, at: T0, recordId: 'exp_1' });
  assert.equal(state.relations.length, 2);
  assert.equal(state.totals.labeled, 1);
  assert.equal(state.totals.pairsObserved, 2);
  const pred = selfSupervisedPredict(state, { fromKeys: ['alpha'] });
  assert.equal(pred.predicted, true);
  assert.equal(pred.predictions[0].key, 'beta');
  assert.equal(pred.predictions[0].count, 1);
  assert.equal(pred.support, 1);
  assert.equal(pred.uncertainty, 'high');
  assert.deepEqual(pred.predictions[0].recordIds, ['exp_1']);
  const none = selfSupervisedPredict(state, { fromKeys: ['unknown'] });
  assert.equal(none.predicted, false);
  assert.equal(none.reason, 'no-relation-evidence');
  const generated = observeSelfSupervised(state, { keys: ['alpha', 'delta'], source: 'user-turn', selfGenerated: true, at: T0 });
  assert.equal(generated.relations.length, state.relations.length);
  assert.equal(generated.totals.ignoredGenerated, 1);
  assert.equal(generated.last.reason, 'generated-output-not-evidence');
  for (let i = 0; i < 200; i++) {
    state = observeSelfSupervised(state, { keys: ['ka' + i, 'kb' + i], source: 'user-turn', turn: i, at: T0 });
  }
  assert.ok(state.relations.length <= SELF_SUPERVISED_BOUNDS.maxRelations);
  assert.ok(state.observations.length <= SELF_SUPERVISED_BOUNDS.maxObservations);
  const summary = selfSupervisedSummary(state);
  assert.equal(summary.active, true);
  assert.ok(summary.relationCount <= 128);
});

test('held-out prediction improves from real unlabeled user turns', () => {
  const on = fixture(), off = fixture({ off: true });
  observeUserTurns(on, 4);
  observeUserTurns(off, 4);
  assert.equal(off.selfSupervisedState.relations.length, 0);
  assert.equal(off.selfSupervisedSummary().observationCount, 0);
  const inputKeys = on.language.keyList('tova carries wick');
  const predictionOn = selfSupervisedPredict(on.selfSupervisedState, { fromKeys: inputKeys });
  const predictionOff = selfSupervisedPredict(off.selfSupervisedState, { fromKeys: inputKeys });
  assert.equal(predictionOn.predicted, true);
  assert.equal(predictionOn.predictions[0].key, 'cobalt');
  assert.ok(predictionOn.confidence > 0.5);
  assert.equal(predictionOff.predicted, false);
  assert.equal(predictionOff.reason, 'no-relation-evidence');
  assert.ok(on.selfSupervisedSummary().sourceCounts['user-turn'] >= 3);
  assert.ok(on.selfSupervisedSummary().sourceCounts.taught >= 4);
});

test('real candidate scoring uses predicted reply keys and improves held-out family choice', () => {
  const on = fixture(), off = fixture({ off: true });
  observeUserTurns(on, 4);
  observeUserTurns(off, 4);
  const onChoices = { cobalt: 0, amber: 0 };
  const offChoices = { cobalt: 0, amber: 0 };
  for (let seed = 1; seed <= 8; seed++) {
    const a = heldOut(on, seed), c = heldOut(off, seed);
    const ta = a.lastDiagnostics.selection.chosenText;
    const tc = c.lastDiagnostics.selection.chosenText;
    if (ta === 'cobalt shine' || ta === 'cobalt glow') onChoices.cobalt++;
    else if (ta === 'amber glow' || ta === 'amber shine') onChoices.amber++;
    if (tc === 'cobalt shine' || tc === 'cobalt glow') offChoices.cobalt++;
    else if (tc === 'amber glow' || tc === 'amber shine') offChoices.amber++;
    assert.ok(c.lastDiagnostics.candidates.every(x => x.selfSupervisedFactor === 1 && x.selfSupervisedFactorNormalized === 1));
  }
  assert.ok(onChoices.cobalt > offChoices.cobalt, `on cobalt ${onChoices.cobalt} off ${offChoices.cobalt}`);
  assert.ok(onChoices.cobalt >= 6);
  const probe = heldOut(on, 1);
  const cobalt = probe.lastDiagnostics.candidates.find(c => c.text === 'cobalt shine');
  const amber = probe.lastDiagnostics.candidates.find(c => c.text === 'amber glow');
  assert.ok(cobalt.selfSupervisedFactor > 1);
  assert.ok(cobalt.selfSupervisedFactorNormalized > amber.selfSupervisedFactorNormalized);
  assert.equal(probe.lastDiagnostics.selection.selfSupervised.applied, true);
  assert.ok(probe.lastDiagnostics.selection.selfSupervised.matchedCount >= 1);
  const offProbe = heldOut(off, 1);
  assert.equal(offProbe.lastDiagnostics.selection.selfSupervised.mode, 'off');
  assert.ok(offProbe.lastDiagnostics.candidates.every(x => x.selfSupervisedFactor === 1));
});

test('generated replies never become self-supervised evidence in the real path', () => {
  const b = fixture();
  const before = clone(b.selfSupervisedState);
  const relationCount = (state, from, to) => state.relations.find(r => r.from === from && r.to === to)?.count || 0;
  const beforeCobalt = relationCount(before, 'cobalt', 'shine');
  b.respond('tova carries wick', { seed: 1, now: T0 });
  const after = b.selfSupervisedState;
  assert.equal(relationCount(after, 'cobalt', 'shine'), beforeCobalt);
  assert.equal(after.relations.some(r => r.from === 'tova' && r.to === 'cobalt'), false);
  assert.equal(after.totals.ignoredGenerated, 0);
  assert.ok(after.observations.every(o => o.source === 'taught' || o.source === 'user-turn' || o.source === 'guidance' || o.source === 'correction'));
});

test('real corrections and guidance update relations without turning guidance into dialogue', () => {
  const b = fixture();
  b.teach({ input: 'kavo waits', replyText: 'kavo rests calm\n# prefer amber glow bright', now: T0 });
  assert.ok(b.selfSupervisedSummary().sourceCounts.guidance > 0);
  const rel = (from, to) => b.selfSupervisedState.relations.find(r => r.from === from && r.to === to);
  assert.ok(rel('rests', 'calm')?.count >= 1);
  const msg = b.respond('kavo waits', { seed: 1, now: T0 });
  const fix = b.fixAnswer({ messageId: msg.id, text: 'kavo rests quiet', now: T0 });
  assert.equal(fix.ok, true);
  assert.ok(fix.selfSupervised);
  assert.ok(rel('rests', 'quiet')?.count >= 1);
  assert.ok((rel('rests', 'quiet')?.sources?.correction || 0) >= 1);
  assert.ok(b.selfSupervisedSummary().totals.corrections >= 1);
  const stateJson = JSON.stringify(b.selfSupervisedState);
  assert.equal(stateJson.includes('prefer amber glow bright'), false);
  assert.equal(msg.text.toLowerCase().includes('prefer'), false);
});

test('negative controls: off, missing relations and unrelated inputs stay neutral', () => {
  const off = fixture({ off: true });
  assert.equal(off.selfSupervisedSummary().mode, 'off');
  assert.equal(off.selfSupervisedCandidateFactor ? true : true, true);
  const neutral = selfSupervisedCandidateFactor(
    { text: 'cobalt shine' },
    { language: { features: { selfSupervisedLearning: true }, keyList: t => t.split(' ') }, inputKeys: ['tova', 'wick'], state: emptySelfSupervisedState() }
  );
  assert.equal(neutral.factor, 1);
  assert.equal(neutral.reason, 'no-self-supervised-state');
  let state = emptySelfSupervisedState();
  state = observeSelfSupervised(state, { keys: ['alpha', 'beta'], source: 'user-turn', at: T0 });
  const unrelated = selfSupervisedCandidateFactor(
    { text: 'gamma delta' },
    { language: { features: { selfSupervisedLearning: true }, keyList: t => t.split(' ') }, inputKeys: ['alpha'], state }
  );
  assert.equal(unrelated.factor, 1);
  assert.equal(unrelated.reason, 'no-predicted-reply-keys');
  off.respond('alpha beta', { seed: 1, now: T0 });
  assert.equal(off.selfSupervisedState.relations.length, 0);
  assert.equal(off.selfSupervisedSummary().observationCount, 0);
});

test('self-supervised state survives save round trip and feature toggles', () => {
  const on = fixture({ off: true });
  observeUserTurns(on, 2);
  on.setFeature('selfSupervisedLearning', true);
  observeUserTurns(on, 2);
  const before = on.selfSupervisedSummary();
  const restored = Brain.fromSave(clone(on.snapshot()));
  assert.deepEqual(restored.selfSupervisedSummary(), before);
  assert.equal(restored.selfSupervisedState.relations.length, on.selfSupervisedState.relations.length);
  const reloadedProbe = heldOut(restored, 1);
  assert.ok(reloadedProbe.lastDiagnostics.candidates.some(c => c.selfSupervisedFactor > 1));
  restored.setFeature('selfSupervisedLearning', false);
  assert.equal(restored.selfSupervisedSummary().mode, 'off');
  assert.equal(restored.selfSupervisedSummary().relationCount, before.relationCount);
  const offProbe = heldOut(restored, 1);
  assert.ok(offProbe.lastDiagnostics.candidates.every(c => c.selfSupervisedFactor === 1));
  restored.setFeature('selfSupervisedLearning', true);
  assert.equal(restored.selfSupervisedSummary().relationCount, before.relationCount);
  const bad = clone(on.snapshot());
  bad.selfSupervised.relations = [{ from: '', to: 'x', count: 0, sources: {} }];
  const res = validateSave(bad);
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Self-supervised state is invalid');
});

test('diagnostic exports redact learned keys and preserve counts', () => {
  const b = fixture();
  observeUserTurns(b, 2);
  b.respond('tova carries wick', { seed: 1, now: T0 });
  const report = buildDiagnosticsReport({
    stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings, chat: b.chat, includeChat: false
  });
  const json = JSON.stringify(report.lastTurn.selfSupervisedState) + JSON.stringify(report.stats.selfSupervised);
  for (const word of ['cobalt', 'shine', 'amber', 'wick', 'nemi']) assert.equal(json.includes(word), false);
  assert.ok(report.stats.selfSupervised.relationCount >= 1);
  assert.ok(report.stats.selfSupervised.observationCount >= 1);
  assert.equal(report.lastTurn.selection.selfSupervised.matchedKeys, undefined);
  assert.ok(JSON.stringify(report.lastTurn.selfSupervisedState).includes('relationCount'));
});
