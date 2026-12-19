import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { validateSave } from '../src/persistence.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';
import {
  METACOGNITION_BOUNDS, emptyMetacognitionState, metacognitiveFailureProfile,
  recordMetacognitionTurn, metacognitionSummary
} from '../src/metacognition.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';

function fixture({ off = false } = {}) {
  const b = new Brain({ seed: 37 });
  for (const f of ['selfSupervisedLearning', 'resourceAwareScheduling', 'continualEvaluation', 'strategySelection', 'adaptiveExploration', 'candidateCompetition', 'iterativeRefinement', 'constraintPropagation']) {
    b.setFeature(f, false);
  }
  if (off) b.setFeature('metacognitiveFailureDetection', false);
  for (const a of ['kavo', 'milo', 'sora', 'pico']) b.teach({ input: a + ' carries wick', replyText: 'cobalt shine', now: T0 });
  return b;
}

function run(brain, prompt, seed = 1) {
  const b = Brain.fromSave(clone(brain.snapshot()));
  b.chat = []; b.recentOutputs = [];
  const msg = b.respond(prompt, { seed, now: T0 });
  return { msg, brain: b };
}

test('metacognitive profile detects all four failure signals with bounded penalty and neutral controls', () => {
  const profile = metacognitiveFailureProfile({
    featureOn: true,
    candidate: { text: 'novel guess', origins: ['generated'], experienceIds: [], verbatim: false },
    candidates: [{ text: 'novel guess' }], pool: [{ text: 'novel guess' }],
    contradictionProfile: { active: true, unresolved: true, uncertainty: 0.8, groupId: 'ctr_1' },
    conflicted: true, unfamiliar: [{ key: 'zenn' }, { key: 'vark' }, { key: 'quor' }],
    inputKeys: ['zenn', 'vark', 'quor'], duplicateRoutes: 2, recentRepeated: 2
  });
  assert.equal(profile.mode, 'metacognitive');
  assert.equal(profile.active, true);
  assert.equal(profile.detected, true);
  assert.deepEqual(profile.flagCodes.slice().sort(), [
    'inadequate-learned-vocabulary', 'repeated-search-states', 'unresolved-contradiction', 'unsupported-inference'
  ]);
  assert.equal(profile.flags.length, 4);
  assert.ok(profile.penalty > 0 && profile.penalty <= METACOGNITION_BOUNDS.maxPenalty);
  assert.ok(profile.severity > 0 && profile.severity <= 1);
  assert.equal(profile.uncertainty, 'high');
  const off = metacognitiveFailureProfile({ featureOn: false, candidate: { text: 'x', experienceIds: ['e1'] } });
  assert.equal(off.mode, 'off');
  assert.equal(off.active, false);
  assert.equal(off.flags.length, 0);
  assert.equal(off.penalty, 0);
  const neutral = metacognitiveFailureProfile({ featureOn: true, candidate: { text: 'known', experienceIds: ['e1'], verbatim: true }, inputKeys: ['kavo', 'wick'], unfamiliar: [] });
  assert.equal(neutral.detected, false);
  assert.equal(neutral.reason, 'no-failure-signal');
  assert.equal(neutral.penalty, 0);
});

test('real path flags inadequate vocabulary on unknown input and lowers confidence only when on', () => {
  const on = fixture(); const off = fixture({ off: true });
  const knownOn = run(on, 'tova carries wick');
  assert.equal(knownOn.brain.lastDiagnostics.metacognition.detected, false);
  assert.equal(knownOn.brain.lastDiagnostics.metacognition.flagCodes.length, 0);
  const unknownOn = run(on, 'zenn vark quor');
  const unknownOff = run(off, 'zenn vark quor');
  assert.equal(unknownOn.brain.lastDiagnostics.metacognition.detected, true);
  assert.ok(unknownOn.brain.lastDiagnostics.metacognition.flagCodes.includes('inadequate-learned-vocabulary'));
  assert.equal(unknownOn.msg.metacognition.flagged, undefined);
  assert.deepEqual(unknownOn.msg.metacognition.flags, ['inadequate-learned-vocabulary']);
  assert.ok(unknownOn.msg.metacognition.penalty > 0);
  assert.equal(unknownOn.brain.lastDiagnostics.selection.metacognition.detected, true);
  assert.equal(unknownOff.brain.lastDiagnostics.metacognition.mode, 'off');
  assert.equal(unknownOff.msg.metacognition.mode, 'off');
  assert.equal(unknownOff.msg.metacognition.penalty, 0);
  assert.ok(unknownOn.brain.lastDiagnostics.selection.confidence < unknownOff.brain.lastDiagnostics.selection.confidence);
  // A lower evidence confidence raises the sampling temperature slightly.
  assert.ok(unknownOn.brain.lastDiagnostics.selection.temperature >= unknownOff.brain.lastDiagnostics.selection.temperature);
});

test('unresolved contradiction is reported separately from absence of evidence without canned explanation', () => {
  const b = fixture();
  b.teach({ input: 'kora hums', replyText: 'kora glows pale', now: T0 });
  b.teach({ input: 'kora hums', replyText: 'kora dims deep', now: T0 });
  const { msg, brain } = run(b, 'kora hums');
  assert.equal(brain.lastDiagnostics.metacognition.detected, true);
  assert.ok(brain.lastDiagnostics.metacognition.flagCodes.includes('unresolved-contradiction'));
  assert.equal(brain.lastDiagnostics.selection.contradiction.unresolved, true);
  assert.ok(['kora glows pale', 'kora dims deep', 'kora glows pale / kora dims deep'].includes(msg.text));
  for (const banned of ['contradiction', 'unresolved', 'failure detected']) assert.equal(msg.text.toLowerCase().includes(banned), false);
  const falseConflict = metacognitiveFailureProfile({
    featureOn: true, candidate: { text: 'kora glows pale', experienceIds: ['e1'], verbatim: true },
    contradictionProfile: { active: true, unresolved: false }, inputKeys: ['kora', 'hums'], unfamiliar: []
  });
  assert.equal(falseConflict.detected, false);
  assert.equal(falseConflict.flagCodes?.length || 0, 0);
});

test('repeated search states are detected from real repeated emitted states', () => {
  const b = fixture();
  b.teach({ input: 'kavo waits', replyText: 'kavo rests calm', now: T0 });
  let first, third;
  for (let i = 1; i <= 3; i++) {
    const m = b.respond('kavo waits', { seed: 1, now: T0 });
    if (i === 1) first = m;
    if (i === 3) third = m;
  }
  assert.equal(first.metacognition.flags.includes('repeated-search-states'), false);
  assert.ok(third.metacognition.flags.includes('repeated-search-states'));
  assert.ok(b.lastDiagnostics.metacognition.evidence.recentRepeated >= 2);
});

test('unsupported inference and no-reliable-candidate paths are explicit and neutral when evidence exists', () => {
  const noCandidate = metacognitiveFailureProfile({ featureOn: true, candidate: null });
  assert.equal(noCandidate.detected, true);
  assert.equal(noCandidate.reason, 'no-reliable-candidate');
  assert.equal(noCandidate.flags[0].code, 'unsupported-inference');
  const unsupported = metacognitiveFailureProfile({
    featureOn: true, candidate: { text: 'invented', origins: ['generated'], experienceIds: [], verbatim: false },
    inputKeys: ['kavo', 'wick'], unfamiliar: []
  });
  assert.equal(unsupported.detected, true);
  assert.deepEqual(unsupported.flagCodes, ['unsupported-inference']);
  assert.equal(unsupported.flags[0].evidence.supportDocs, 0);
  const empty = recordMetacognitionTurn(emptyMetacognitionState(), { profile: null, turn: 1, at: T0 });
  assert.equal(empty.totals.noReliable, 1);
  assert.equal(empty.events[0].reason, 'no-profile');
});

test('state history is bounded, contains no dialogue text and round-trips through snapshots', () => {
  const b = fixture();
  for (let i = 0; i < 28; i++) b.respond('zenn vark quor', { seed: (i % 3) + 1, now: T0 });
  const st = b.metacognitionState;
  assert.ok(st.events.length <= METACOGNITION_BOUNDS.maxEvents);
  assert.equal(st.events.length, 24);
  assert.ok(st.totals.turns >= 28);
  const stateJson = JSON.stringify(st);
  for (const word of ['zenn', 'vark', 'quor']) assert.equal(stateJson.includes(word), false);
  const summary = b.metacognitionSummary();
  const restored = Brain.fromSave(clone(b.snapshot()));
  assert.deepEqual(restored.metacognitionSummary(), summary);
  assert.equal(restored.metacognitionSummary().detectionRate, summary.detectionRate);
  restored.setFeature('metacognitiveFailureDetection', false);
  const off = restored.metacognitionSummary();
  assert.equal(off.mode, 'off');
  assert.equal(off.active, false);
  assert.equal(off.eventCount, 24);
  const before = restored.metacognitionState.events.length;
  restored.respond('zenn vark quor', { seed: 1, now: T0 });
  assert.equal(restored.metacognitionState.events.length, before);
});

test('diagnostic export redacts prompt text and preserves flag evidence counts', () => {
  const b = fixture();
  b.respond('zenn vark quor', { seed: 1, now: T0 });
  const report = buildDiagnosticsReport({
    stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings, chat: b.chat, includeChat: false
  });
  const turnMc = report.lastTurn.metacognition;
  assert.equal(turnMc.detected, true);
  assert.ok(turnMc.flagCodes.includes('inadequate-learned-vocabulary'));
  const json = JSON.stringify(report.lastTurn.metacognition) + JSON.stringify(report.lastTurn.metacognitionState);
  for (const word of ['zenn', 'vark', 'quor', 'cobalt', 'shine']) assert.equal(json.includes(word), false);
  assert.ok(report.stats.metacognition.flagCounts['inadequate-learned-vocabulary'] >= 1);
  assert.equal(JSON.stringify(report.stats.metacognition).includes('zenn'), false);
});

test('malformed metacognition persistence is rejected while feature flags stay compatible', () => {
  const b = fixture();
  b.respond('zenn vark quor', { seed: 1, now: T0 });
  const save = clone(b.snapshot());
  assert.equal(validateSave(save).ok, true);
  const bad = clone(save);
  bad.metacognition.events[0] = { reason: 'x', flags: 'bad' };
  const res = validateSave(bad);
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Metacognition state is invalid');
  const summary = metacognitionSummary(b.metacognitionState);
  assert.equal(summary.mode, 'metacognitive');
  assert.equal(summary.signals.length, 4);
  assert.ok(summary.bounds.maxEvents === 24);
});
