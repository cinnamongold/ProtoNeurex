import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';

// Invented symbols. Three actors follow a learned state cycle:
// amber -> silver -> cobalt -> amber. State signatures are reply delta keys
// (reply keys not echoed from the input).
function fixture() {
  const b = new Brain({ seed: 30 });
  const rows = [];
  for (const actor of ['kavo', 'milo', 'tavi']) {
    rows.push([actor + ' begins', actor + ' amber']);
    rows.push([actor + ' pauses', actor + ' silver']);
    rows.push([actor + ' resumes', actor + ' cobalt']);
  }
  rows.forEach(([input, replyText]) => b.teach({ input, replyText, now: T0 }));
  return b;
}

test('outcome model records learned states, transitions, shared next-turn keys and provenance', () => {
  const b = fixture();
  const s = b.language.outcomeSummary();
  assert.equal(s.mode, 'outcomes');
  assert.equal(s.active, true);
  assert.deepEqual(s.bounds, { maxDocs: 128, maxStates: 64, maxTransitions: 128, minConfidence: 0.45 });
  assert.equal(s.docCount, 9);
  assert.equal(s.stateCount, 3);
  assert.equal(s.transitionCount, 3);
  assert.equal(s.totalTransitions, 8);
  assert.match(s.note, /not claims about real-world outcomes/);
  const amber = s.states.find(st => st.stateKey === 'amber');
  const silver = s.states.find(st => st.stateKey === 'silver');
  const cobalt = s.states.find(st => st.stateKey === 'cobalt');
  assert.equal(amber.count, 3);
  assert.equal(silver.count, 3);
  assert.equal(cobalt.count, 3);
  assert.deepEqual(amber.stateKeys, ['amber']);
  const a2s = s.transitions.find(t => t.from === 'amber' && t.to === 'silver');
  assert.ok(a2s);
  assert.equal(a2s.count, 3);
  assert.deepEqual(a2s.sharedNextTurnKeys, ['pauses']);
  assert.deepEqual(a2s.docIds, ['exp_1>exp_2', 'exp_4>exp_5', 'exp_7>exp_8']);
  assert.match(a2s.id, /^outcome_\d+$/);
  const s2c = s.transitions.find(t => t.from === 'silver' && t.to === 'cobalt');
  assert.equal(s2c.count, 3);
  assert.deepEqual(s2c.sharedNextTurnKeys, ['resumes']);
  const c2a = s.transitions.find(t => t.from === 'cobalt' && t.to === 'amber');
  assert.equal(c2a.count, 2);
  assert.deepEqual(c2a.sharedNextTurnKeys, ['begins']);
  assert.equal(s.baseline.frequencyStateKey, 'cobalt');
  assert.equal(s.baseline.frequencyCount, 3);
  assert.equal(s.baseline.totalTransitions, 8);
  assert.equal(s.baseline.recencyStrategy, 'previous-state');
  assert.equal(b.stats().outcome.transitionCount, 3);
  assert.equal(b.stats().outcome.note, s.note);
});

test('held-out actor and held-out prompt predict next state and next-turn cue keys with uncertainty', () => {
  const b = fixture();
  // The actor sora never appeared in training; only the reply delta state is used.
  const p = b.language.outcomeProfile('sora begins', 'sora amber');
  assert.equal(p.mode, 'outcomes');
  assert.equal(p.active, true);
  assert.equal(p.predicted, true);
  assert.equal(p.abstain, false);
  assert.equal(p.source, 'reply');
  assert.equal(p.stateKey, 'amber');
  assert.deepEqual(p.stateKeys, ['amber']);
  assert.equal(p.nextStateKey, 'silver');
  assert.deepEqual(p.nextStateKeys, ['silver']);
  assert.equal(p.nextStateText, 'silver');
  assert.deepEqual(p.nextTurnKeys, ['pauses']);
  assert.equal(p.nextTurnHint, 'pauses');
  assert.equal(p.probability, 1);
  assert.equal(p.confidence, 0.64);
  assert.ok(p.confidence < 0.8, 'prediction confidence is never certain');
  assert.equal(p.support, 3);
  assert.equal(p.total, 3);
  assert.equal(p.status, 'learned-transition');
  assert.equal(p.reason, 'learned-transition-pattern');
  assert.equal(p.uncertainty, 'moderate');
  assert.equal(p.entropy, 0);
  assert.equal(p.evidenceBased, true);
  assert.equal(p.realWorldClaim, false);
  assert.match(p.note, /not a claim about real-world outcomes/);
  assert.deepEqual(p.docIds, ['exp_1>exp_2', 'exp_4>exp_5', 'exp_7>exp_8']);
  assert.equal(p.alternatives.length, 1);
  assert.equal(p.alternatives[0].stateKey, 'silver');
  assert.equal(p.alternatives[0].probability, 1);
  // Input-only prediction resolves the latest learned reply state for that input.
  const byInput = b.language.outcomeProfile('kavo pauses');
  assert.equal(byInput.source, 'learned-input');
  assert.equal(byInput.stateKey, 'silver');
  assert.equal(byInput.nextStateKey, 'cobalt');
  assert.deepEqual(byInput.nextTurnKeys, ['resumes']);
  assert.equal(byInput.source === 'learned-input' && byInput.evidenceBased, true);
  // Direct state lookup gives the same transition.
  const byKey = b.language.outcomeProfileForKey('amber');
  assert.equal(byKey.nextStateKey, 'silver');
  assert.equal(byKey.nextTurnHint, 'pauses');
});

test('held-out sequence evaluation reports model accuracy and errors against frequency and recency baselines', () => {
  const b = fixture();
  const ev = b.language.outcomeEvaluate([['amber', 'silver', 'cobalt', 'amber'], ['cobalt', 'amber', 'silver']]);
  assert.equal(ev.mode, 'outcomes');
  assert.equal(ev.active, true);
  assert.equal(ev.reason, 'held-out-transition-evaluation');
  assert.equal(ev.totalPairs, 5);
  assert.equal(ev.model.correct, 5);
  assert.equal(ev.model.errors, 0);
  assert.equal(ev.model.accuracy, 1);
  assert.equal(ev.model.errorRate, 0);
  assert.equal(ev.frequency.predictedStateKey, undefined);
  assert.equal(ev.frequency.correct, 1);
  assert.equal(ev.frequency.errors, 4);
  assert.equal(ev.frequency.accuracy, 0.2);
  assert.equal(ev.recency.correct, 0);
  assert.equal(ev.recency.errors, 5);
  assert.equal(ev.recency.accuracy, 0);
  assert.equal(ev.baselineFrequencyStateKey, 'cobalt');
  assert.equal(ev.errorCount, 0);
  assert.deepEqual(ev.errors, []);
  assert.equal(ev.items.length, 5);
  assert.equal(ev.items[0].fromStateKey, 'amber');
  assert.equal(ev.items[0].truthStateKey, 'silver');
  assert.equal(ev.items[0].model.predictedStateKey, 'silver');
  assert.equal(ev.items[0].frequency.predictedStateKey, 'cobalt');
  assert.equal(ev.items[0].recency.predictedStateKey, 'amber');
  assert.match(ev.note, /no real-world outcome is claimed/);

  // A held-out sequence that breaks the learned cycle reports a concrete error.
  const broken = b.language.outcomeEvaluate([['silver', 'amber']]);
  assert.equal(broken.totalPairs, 1);
  assert.equal(broken.model.correct, 0);
  assert.equal(broken.model.errors, 1);
  assert.equal(broken.model.errorRate, 1);
  assert.equal(broken.errorCount, 1);
  assert.deepEqual(broken.errors[0], {
    index: 0, fromStateKey: 'silver', truthStateKey: 'amber', predictedStateKey: 'cobalt', abstained: false
  });
  // Unseen state evidence abstains instead of guessing.
  const unknown = b.language.outcomeEvaluate([['violet', 'amber']]);
  assert.equal(unknown.model.abstentions, 1);
  assert.equal(unknown.items[0].model.abstained, true);
  assert.equal(unknown.items[0].model.predictedStateKey, null);
  assert.equal(unknown.model.correct, 0);
  assert.equal(unknown.errors[0].abstained, true);
});

test('weak and absent evidence: single transitions are high-uncertainty and unknown states abstain', () => {
  const weak = new Brain({ seed: 34 });
  weak.teach({ input: 'noro begins', replyText: 'noro amber', now: T0 });
  weak.teach({ input: 'noro pauses', replyText: 'noro silver', now: T0 });
  const p = weak.language.outcomeProfile('noro begins', 'noro amber');
  assert.equal(p.predicted, true);
  assert.equal(p.status, 'weak-transition');
  assert.equal(p.reason, 'single-observed-transition');
  assert.equal(p.support, 1);
  assert.equal(p.total, 1);
  assert.ok(p.confidence <= 0.45 && p.confidence < 0.5, 'one observation stays weak');
  assert.equal(p.uncertainty, 'high');
  assert.equal(p.uncertain, true);
  assert.equal(p.evidenceBased, true);
  assert.equal(p.realWorldClaim, false);

  const b = fixture();
  const none = b.language.outcomeProfile('zebo glows', 'zebo violet');
  assert.equal(none.mode, 'outcomes');
  assert.equal(none.active, true);
  assert.equal(none.predicted, false);
  assert.equal(none.abstain, true);
  assert.equal(none.status, 'no-evidence');
  assert.equal(none.reason, 'no-learned-transition');
  assert.equal(none.nextStateKey, null);
  assert.deepEqual(none.nextStateKeys, []);
  assert.equal(none.nextStateText, null);
  assert.deepEqual(none.nextTurnKeys, []);
  assert.equal(none.nextTurnHint, null);
  assert.equal(none.confidence, 0);
  assert.equal(none.probability, 0);
  assert.equal(none.uncertainty, 'unknown');
  assert.equal(none.evidenceBased, false);
  assert.equal(none.realWorldClaim, false);
  assert.match(none.note, /abstaining/);
  const noInputState = b.language.outcomeProfile('unknown input words');
  assert.equal(noInputState.predicted, false);
  assert.equal(noInputState.reason, 'no-learned-state-for-input');
  assert.equal(b.language.outcomeProfile('zebo glows').reason, 'no-learned-state-for-input');
  assert.equal(noInputState.nextStateKey, null);
  assert.equal(b.language.outcomeProfile('', '').reason, 'no-state-keys');

  // Message on a real turn with no learned transition still abstains honestly.
  const quiet = new Brain({ seed: 30 });
  quiet.teach({ input: 'zebo glows', replyText: 'zebo violet', now: T0 });
  const r = quiet.respond('zebo glows', { seed: 1, now: T0 });
  assert.equal(r.outcomePrediction.predicted, false);
  assert.equal(r.outcomePrediction.abstain, true);
  assert.equal(r.outcomePrediction.status, 'no-evidence');
  assert.equal(r.outcomePrediction.realWorldClaim, false);
  assert.equal(r.outcomePrediction.nextStateKey, null);
});

test('real reply path attaches learned outcome predictions and feature-off ablation removes them', () => {
  const on = fixture();
  const rOn = on.respond('milo pauses', { seed: 1, now: T0 });
  assert.ok(rOn.outcomePrediction);
  assert.equal(rOn.outcomePrediction.mode, 'outcomes');
  assert.equal(rOn.outcomePrediction.predicted, true);
  assert.equal(rOn.outcomePrediction.stateKey, 'silver');
  assert.equal(rOn.outcomePrediction.nextStateKey, 'cobalt');
  assert.deepEqual(rOn.outcomePrediction.nextTurnKeys, ['resumes']);
  assert.equal(rOn.outcomePrediction.evidenceBased, true);
  assert.equal(rOn.outcomePrediction.realWorldClaim, false);
  const diag = on.lastDiagnostics;
  assert.equal(diag.outcome.mode, 'outcomes');
  assert.equal(diag.outcome.predicted, true);
  assert.equal(diag.outcome.nextStateKey, 'cobalt');
  assert.equal(diag.outcomeState.mode, 'outcomes');
  assert.equal(diag.outcomeState.transitionCount, 3);
  assert.equal(on.stats().outcome.mode, 'outcomes');

  const off = fixture();
  off.setFeature('outcomePrediction', false);
  const rOff = off.respond('milo pauses', { seed: 1, now: T0 });
  assert.equal(rOff.text, rOn.text, 'outcome prediction does not distort reply selection');
  assert.equal(rOff.outcomePrediction.mode, 'off');
  assert.equal(rOff.outcomePrediction.predicted, false);
  assert.equal(rOff.outcomePrediction.abstain, true);
  assert.equal(rOff.outcomePrediction.reason, 'feature-off');
  assert.equal(rOff.outcomePrediction.nextStateKey, null);
  assert.equal(off.lastDiagnostics.outcome.mode, 'off');
  assert.equal(off.lastDiagnostics.outcomeState.mode, 'off');
  assert.equal(off.language.outcomeSummary().mode, 'off');
  assert.equal(off.language.outcomeEvaluate([['amber', 'silver']]).mode, 'off');
  assert.equal(off.language.outcomeEvaluate([['amber', 'silver']]).model.accuracy, 0);
  assert.equal(off.stats().outcome.mode, 'off');
  assert.equal(off.language.outcomeProfile('milo pauses').predicted, false);

  // Ablation comparison: model accuracy versus frequency and recency baselines.
  const ev = on.language.outcomeEvaluate([['amber', 'silver', 'cobalt', 'amber'], ['cobalt', 'amber', 'silver']]);
  const evOff = off.language.outcomeEvaluate([['amber', 'silver', 'cobalt', 'amber'], ['cobalt', 'amber', 'silver']]);
  assert.ok(ev.model.accuracy > ev.frequency.accuracy && ev.model.accuracy > ev.recency.accuracy);
  assert.equal(evOff.totalPairs, 0);
  assert.equal(evOff.model.accuracy, 0);
});

test('outcome state survives snapshot round trip and respects feature flags', () => {
  const b = fixture();
  b.respond('milo pauses', { seed: 2, now: T0 });
  const beforeSummary = clone(b.language.outcomeSummary());
  const beforeProfile = clone(b.language.outcomeProfile('sora begins', 'sora amber'));
  const restored = Brain.fromSave(clone(b.snapshot()));
  assert.deepEqual(restored.language.outcomeSummary(), beforeSummary);
  assert.deepEqual(restored.language.outcomeProfile('sora begins', 'sora amber'), beforeProfile);
  const r = restored.respond('milo pauses', { seed: 2, now: T0 });
  assert.equal(r.outcomePrediction.nextStateKey, 'cobalt');
  assert.equal(r.outcomePrediction.predicted, true);
  b.setFeature('outcomePrediction', false);
  const off = Brain.fromSave(clone(b.snapshot()));
  assert.equal(off.stats().features.outcomePrediction, false);
  assert.equal(off.language.outcomeSummary().mode, 'off');
  assert.equal(off.language.outcomeProfile('sora begins', 'sora amber').mode, 'off');
});

test('diagnostic exports redact state and turn text while keeping numeric transition evidence', () => {
  const b = fixture();
  const r = b.respond('milo pauses', { seed: 1, now: T0 });
  const s = b.language.outcomeSummary();
  const report = buildDiagnosticsReport({ stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings, chat: b.chat, includeChat: false });
  const sections = JSON.stringify({ outcome: report.lastTurn.outcome, outcomeState: report.lastTurn.outcomeState, stats: report.stats.outcome });
  for (const word of ['amber', 'silver', 'cobalt', 'pauses', 'resumes', 'begins']) {
    assert.equal(sections.includes(word), false, 'redacted outcome output must not include ' + word);
  }
  assert.equal(report.lastTurn.outcome.mode, 'outcomes');
  assert.equal(report.lastTurn.outcome.predicted, true);
  assert.equal(report.lastTurn.outcome.status, 'learned-transition');
  assert.equal(report.lastTurn.outcome.nextStateKeyCount, 1);
  assert.equal(report.lastTurn.outcome.nextTurnKeyCount, 1);
  assert.equal(report.lastTurn.outcome.probability, 1);
  assert.equal(report.lastTurn.outcome.support, 3);
  assert.equal(report.lastTurn.outcome.evidenceBased, true);
  assert.equal(report.lastTurn.outcome.realWorldClaim, false);
  assert.equal(report.lastTurn.outcome.alternatives.length, 1);
  assert.equal(report.lastTurn.outcomeState.transitionCount, 3);
  assert.equal(report.lastTurn.outcomeState.states.length, 3);
  assert.equal(report.lastTurn.outcomeState.transitions[0].sharedNextTurnKeyCount, 1);
  assert.equal(report.stats.outcome.transitionCount, s.transitionCount);
  assert.equal(report.stats.outcome.baseline.frequencyCount, 3);
  assert.equal(report.stats.outcome.note, s.note);
});

test('outcome predictions stay bounded and make no real-world claim without evidence', () => {
  const b = new Brain({ seed: 35 });
  // 70 distinct reply states in order exercise the state/transition bounds.
  for (let i = 0; i < 70; i++) {
    b.teach({ input: 'actor stage' + i, replyText: 'actor value' + i, now: T0 });
  }
  const s = b.language.outcomeSummary();
  assert.ok(s.stateCount <= 64);
  assert.ok(s.transitionCount <= 128);
  assert.ok(s.docCount <= 128);
  assert.deepEqual(s.bounds, { maxDocs: 128, maxStates: 64, maxTransitions: 128, minConfidence: 45 / 100 });
  assert.match(s.note, /not claims about real-world outcomes/);
  const p = b.language.outcomeProfileForKey('value0');
  assert.ok(p.alternatives.length <= 3);
  assert.equal(p.realWorldClaim, false);
  assert.equal(p.evidenceBased, true);
  assert.ok(p.confidence <= 0.9);
  assert.match(p.note, /not a claim about real-world outcomes/);
  const none = b.language.outcomeProfileForKey('never-observed-state');
  assert.equal(none.predicted, false);
  assert.equal(none.abstain, true);
  assert.equal(none.nextStateKey, null);
  assert.equal(none.nextTurnHint, null);
  assert.equal(none.evidenceBased, false);
  assert.equal(none.realWorldClaim, false);
  assert.equal(none.confidence, 0);
  const ev = b.language.outcomeEvaluate([['never-observed-state', 'value0']]);
  assert.equal(ev.model.abstentions, 1);
  assert.equal(ev.items[0].model.predictedStateKey, null);
  assert.match(ev.note, /no real-world outcome is claimed/);
});
