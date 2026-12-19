import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { validateSave } from '../src/persistence.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';
import {
  EXPLORATION_BOUNDS, emptyExplorationState, adaptiveExploration, explorationOutcomeStats,
  recordExplorationOutcome, explorationSummary
} from '../src/exploration.js';

const T0 = '2026-01-01T00:00:00.000Z';

function fixture({ off = false } = {}) {
  const b = new Brain({ seed: 36 });
  b.setFeature('adaptiveExploration', !off);
  b.setFeature('constraintPropagation', false);
  for (const a of ['kavo', 'milo', 'sora', 'pico']) b.teach({ input: a + ' carries wick', replyText: 'cobalt shine', now: T0 });
  b.teach({ input: 'tova carries wick', replyText: 'amber glow bright\n# prefer amber glow bright', now: T0 });
  return b;
}

// Non-exact reordered query isolates exploration from exact-taught priority.
const familiarPrompt = 'tova wick carries';
const unfamiliarPrompt = 'zenn vark quor';

test('adaptive exploration data contract, neutral prior, bounds and clamping', () => {
  const neutral = adaptiveExploration({ featureOn: true, noveltyScore: 0, confidence: 0, state: emptyExplorationState() });
  assert.equal(neutral.mode, 'adaptive');
  assert.equal(neutral.active, true);
  assert.equal(neutral.basePool, 6);
  assert.equal(neutral.minPool, 3);
  assert.equal(neutral.maxPool, 8);
  assert.equal(neutral.poolSize, 7);
  assert.equal(neutral.temperatureMultiplier, 1.15);
  assert.equal(neutral.observedSuccess, 0.5);
  assert.equal(neutral.observedConfidence, 0);
  assert.equal(neutral.outcomeSource, 'prior');
  assert.equal(neutral.outcomeEvidence, 0);
  assert.equal(neutral.observedOutcomeUncertainty, 'none');
  assert.equal(neutral.noveltyPressure, 0);
  assert.equal(neutral.uncertaintyPressure, 1);
  assert.equal(neutral.failurePressure, 0);
  assert.equal(neutral.successPressure, 0);
  assert.equal(neutral.bounds.maxEvents, 24);
  const prior = adaptiveExploration({ featureOn: false, noveltyScore: 1, confidence: 0, state: emptyExplorationState() });
  assert.equal(prior.mode, 'off');
  assert.equal(prior.active, false);
  assert.equal(prior.applied, false);
  assert.equal(prior.reason, 'feature-off');
  assert.equal(prior.poolSize, 6);
  assert.equal(prior.temperatureMultiplier, 1);
  const familiar = adaptiveExploration({ featureOn: true, noveltyScore: 0, confidence: 0.95, state: emptyExplorationState() });
  const unfamiliar = adaptiveExploration({ featureOn: true, noveltyScore: 1, noveltyStatus: 'novel', confidence: 0, state: emptyExplorationState() });
  assert.ok(unfamiliar.poolSize > familiar.poolSize, 'unfamiliar input gets a larger pool than confident familiar input');
  assert.ok(unfamiliar.temperatureMultiplier > familiar.temperatureMultiplier, 'unfamiliar input gets a higher temperature multiplier');
  assert.equal(neutral.bounds.poolSpan, 3);
  assert.equal(neutral.bounds.tempSpan, 0.6);
  assert.ok(unfamiliar.poolSize >= EXPLORATION_BOUNDS.minPool && unfamiliar.poolSize <= EXPLORATION_BOUNDS.maxPool);
  assert.ok(unfamiliar.temperatureMultiplier >= EXPLORATION_BOUNDS.minTempMultiplier && unfamiliar.temperatureMultiplier <= EXPLORATION_BOUNDS.maxTempMultiplier);

  // Extreme outcomes clamp to configured bounds and stay within 3..8 and 0.55..1.75.
  let failState = emptyExplorationState();
  for (let i = 0; i < 30; i++) failState = recordExplorationOutcome(failState, { outcome: 'failure', source: 'correction', turn: i, at: T0, messageId: 'm' + i });
  assert.ok(failState.events.length <= EXPLORATION_BOUNDS.maxEvents);
  assert.equal(failState.events.length, 24);
  assert.equal(failState.totals.failures, 30);
  assert.equal(failState.totals.corrections, 30);
  const failProfile = adaptiveExploration({ featureOn: true, noveltyScore: 1, confidence: 0, state: failState });
  assert.equal(failProfile.poolSize, 8);
  assert.ok(failProfile.temperatureMultiplier <= 1.75 && failProfile.temperatureMultiplier > 1);
  assert.ok(failProfile.failurePressure > 0 && failProfile.failurePressure <= 1);
  assert.equal(failProfile.observedOutcomeUncertainty, 'low');
  assert.equal(failProfile.outcomeSource, 'recent-outcomes');
  let successState = emptyExplorationState();
  for (let i = 0; i < 30; i++) successState = recordExplorationOutcome(successState, { outcome: 'success', source: 'confirmation', turn: i, at: T0, messageId: 'c' + i });
  const successProfile = adaptiveExploration({ featureOn: true, noveltyScore: 0, confidence: 1, state: successState });
  assert.equal(successProfile.poolSize, 3);
  assert.equal(successProfile.temperatureMultiplier, 0.55);
  assert.ok(successProfile.successPressure > 0);
  assert.ok(successProfile.composite < 0);
  const invalid = recordExplorationOutcome(emptyExplorationState(), { outcome: 'bogus', source: 'correction', at: T0 });
  assert.equal(invalid.totals.noReliable, 1);
  assert.equal(invalid.events.length, 0);
  assert.equal(invalid.last.applied, false);
  assert.equal(invalid.last.reason, 'invalid-outcome');
  const summary = explorationSummary(successState, { mode: 'adaptive', active: true });
  assert.equal(summary.totals.successes, 30);
  assert.equal(summary.outcomeEvidence, 12, 'recent window caps adaptive evidence at 12 outcomes');
  assert.equal(summary.eventCount, 24);
});

test('real familiar and novel turns adapt pool size and temperature under fixed seeds, and ablation stays fixed', () => {
  const on = fixture();
  const familiar = on.respond(familiarPrompt, { seed: 1, now: T0 });
  assert.equal(familiar.text, 'amber glow bright');
  const famDiag = on.lastDiagnostics;
  assert.equal(famDiag.selection.poolSize, famDiag.exploration.availableCandidates < 6 ? famDiag.exploration.availableCandidates : 6);
  assert.equal(famDiag.exploration.mode, 'adaptive');
  assert.equal(famDiag.exploration.active, true);
  assert.equal(famDiag.exploration.poolSize, 6);
  assert.equal(famDiag.exploration.effectivePoolSize, famDiag.selection.poolSize);
  assert.equal(famDiag.exploration.stopReason, undefined);
  assert.equal(famDiag.selection.temperatureMultiplier, famDiag.exploration.temperatureMultiplier);
  assert.ok(famDiag.exploration.temperatureMultiplier < 1, 'confident familiar top candidate lowers the temperature multiplier');
  assert.equal(famDiag.exploration.applied, true);
  assert.equal(famDiag.exploration.reason, 'exploit-confidence-success');
  assert.ok(famDiag.exploration.confidence > famDiag.exploration.uncertaintyPressure);
  assert.equal(famDiag.adaptiveExploration.eventCount, 0);
  assert.equal(on.explorationState.events.length, 0);
  const trav = familiar.decisionTrace.exploration;
  assert.equal(trav.mode, 'adaptive');
  assert.equal(trav.poolSize, 6);
  assert.equal(trav.temperatureMultiplier, famDiag.exploration.temperatureMultiplier);
  assert.equal(trav.outcomeSource, 'prior');

  const novel = on.respond(unfamiliarPrompt, { seed: 1, now: T0 });
  assert.ok(novel.text.length > 0);
  const novDiag = on.lastDiagnostics;
  assert.equal(novDiag.novelty.status, 'novel');
  assert.equal(novDiag.exploration.noveltyStatus, 'novel');
  assert.ok(novDiag.exploration.noveltyPressure > 0);
  assert.ok(novDiag.exploration.uncertaintyPressure > 0);
  assert.equal(novDiag.exploration.poolSize, 8);
  assert.ok(novDiag.exploration.temperatureMultiplier > famDiag.exploration.temperatureMultiplier);
  assert.ok(novDiag.selection.temperature > famDiag.selection.temperature);
  assert.equal(novDiag.selection.poolSize, Math.min(8, novDiag.exploration.availableCandidates));
  assert.equal(novDiag.exploration.effectivePoolSize, novDiag.selection.poolSize);
  assert.equal(novDiag.exploration.reason, 'explore-novelty-uncertainty-outcomes');
  assert.ok(novDiag.exploration.poolSize >= EXPLORATION_BOUNDS.minPool && novDiag.exploration.poolSize <= EXPLORATION_BOUNDS.maxPool);
  assert.ok(novDiag.exploration.temperatureMultiplier >= EXPLORATION_BOUNDS.minTempMultiplier && novDiag.exploration.temperatureMultiplier <= EXPLORATION_BOUNDS.maxTempMultiplier);

  const off = fixture({ off: true });
  const offFamiliar = off.respond(familiarPrompt, { seed: 1, now: T0 });
  const offFamDiag = off.lastDiagnostics;
  const offNovel = off.respond(unfamiliarPrompt, { seed: 1, now: T0 });
  const offNovDiag = off.lastDiagnostics;
  assert.equal(offFamDiag.novelty.status, 'rare-known');
  assert.equal(offNovDiag.novelty.status, 'novel');
  assert.equal(offFamDiag.exploration.mode, 'off');
  assert.equal(offFamDiag.exploration.active, false);
  assert.equal(offFamDiag.exploration.reason, 'feature-off');
  assert.equal(offFamDiag.exploration.poolSize, 6);
  assert.equal(offFamDiag.exploration.temperatureMultiplier, 1);
  assert.equal(offFamDiag.selection.temperatureMultiplier, 1);
  assert.equal(offNovDiag.exploration.poolSize, 6);
  assert.equal(offNovDiag.exploration.temperatureMultiplier, 1);
  assert.equal(offNovDiag.selection.temperatureMultiplier, 1);
  assert.equal(off.explorationState.events.length, 0);
  assert.equal(off.explorationSummary().mode, 'off');
  // Under equal seeds the adaptive policy uses a larger configured pool and
  // hotter effective temperature on the unfamiliar turn than the fixed baseline.
  assert.ok(novDiag.exploration.poolSize > offNovDiag.exploration.poolSize);
  assert.ok(novDiag.selection.temperature > offNovDiag.selection.temperature);
  assert.ok(offFamiliar.text.length > 0 && offNovel.text.length > 0);
});

test('real corrections and confirmations update observed success and steer later exploration', () => {
  const corrected = fixture();
  const before = corrected.respond(unfamiliarPrompt, { seed: 1, now: T0 });
  const beforeProfile = corrected.lastDiagnostics.exploration;
  const fix = corrected.fixAnswer({ messageId: before.id, text: 'cobalt glow', now: T0 });
  assert.equal(fix.ok, true);
  assert.equal(fix.changed, true);
  assert.equal(fix.exploration.mode, 'adaptive');
  assert.equal(fix.exploration.applied, true);
  assert.equal(fix.exploration.reason, 'failure-recorded');
  assert.equal(fix.exploration.source, 'correction');
  assert.equal(fix.exploration.outcome, 'failure');
  assert.equal(fix.exploration.messageId, before.id);
  assert.equal(fix.exploration.totalFailure, 1);
  assert.deepEqual(corrected.explorationState.totals, { successes: 0, failures: 1, corrections: 1, confirmations: 0, noReliable: 0 });
  assert.equal(corrected.lastDiagnostics.adaptiveExploration.totals.failures, 1);
  const afterFailure = corrected.respond(unfamiliarPrompt, { seed: 1, now: T0 });
  assert.ok(afterFailure.text.length > 0);
  const failProfile = corrected.lastDiagnostics.exploration;
  assert.equal(failProfile.observedSuccess, 0.3333);
  assert.equal(failProfile.observedConfidence, 0.3333);
  assert.equal(failProfile.outcomeSource, 'recent-outcomes');
  assert.equal(failProfile.outcomeEvidence, 1);
  assert.equal(failProfile.outcomePressure, 0.1111);
  assert.equal(failProfile.failurePressure, 0.1111);
  assert.equal(failProfile.observedOutcomeUncertainty, 'high');
  assert.ok(failProfile.failurePressure > 0);
  assert.ok(failProfile.outcomePressure > 0);

  const confirmed = fixture();
  const generated = confirmed.respond(unfamiliarPrompt, { seed: 1, now: T0 });
  const confirmBefore = confirmed.lastDiagnostics.exploration;
  const taught = confirmed.teach({ input: unfamiliarPrompt, replyText: generated.text, now: T0 });
  assert.equal(taught.ok, true);
  assert.equal(taught.exploration.mode, 'adaptive');
  assert.equal(taught.exploration.applied, true);
  assert.equal(taught.exploration.reason, 'success-recorded');
  assert.equal(taught.exploration.source, 'confirmation');
  assert.equal(taught.exploration.outcome, 'success');
  assert.equal(taught.exploration.messageId, generated.id);
  assert.equal(taught.exploration.totalSuccess, 1);
  assert.deepEqual(confirmed.explorationState.totals, { successes: 1, failures: 0, corrections: 0, confirmations: 1, noReliable: 0 });
  assert.equal(confirmed.lastDiagnostics.adaptiveExploration.totals.confirmations, 1);
  const next = confirmed.respond(unfamiliarPrompt, { seed: 1, now: T0 });
  assert.ok(next.text.length > 0);
  const successProfile = confirmed.lastDiagnostics.exploration;
  assert.equal(successProfile.observedSuccess, 0.6667);
  assert.equal(successProfile.observedConfidence, 0.3333);
  assert.equal(successProfile.outcomeSource, 'recent-outcomes');
  assert.equal(successProfile.successPressure, 0.1111);
  assert.equal(successProfile.outcomePressure, -0.1111);
  assert.ok(successProfile.successPressure > 0);
  assert.ok(successProfile.outcomePressure < 0);
  assert.ok(failProfile.outcomePressure > successProfile.outcomePressure);
  // Hold novelty and confidence fixed to compare the two observed-outcome states directly.
  const sameConfFail = adaptiveExploration({ featureOn: true, noveltyScore: 0.5, confidence: 0.2, state: corrected.explorationState });
  const sameConfSuccess = adaptiveExploration({ featureOn: true, noveltyScore: 0.5, confidence: 0.2, state: confirmed.explorationState });
  assert.ok(sameConfFail.poolSize >= sameConfSuccess.poolSize);
  assert.ok(sameConfFail.temperatureMultiplier > sameConfSuccess.temperatureMultiplier);
  assert.ok(sameConfFail.composite > sameConfSuccess.composite);
  assert.ok(beforeProfile.mode === 'adaptive' && confirmBefore.mode === 'adaptive');
  // Both real paths preserve exact provenance and never store turn text.
  for (const [state, word] of [[corrected.explorationState, 'quor'], [confirmed.explorationState, 'zenn'], [corrected.explorationState, 'kora'], [confirmed.explorationState, 'cobalt']]) {
    assert.equal(JSON.stringify(state).includes(word), false, 'exploration state must not store raw word ' + word);
  }
});

test('negative controls: off mode, mismatched confirmations, invalid outcomes and neutral failures', () => {
  const off = fixture({ off: true });
  const m = off.respond(unfamiliarPrompt, { seed: 1, now: T0 });
  const fix = off.fixAnswer({ messageId: m.id, text: 'cobalt glow', now: T0 });
  assert.equal(fix.ok, true);
  assert.equal(fix.exploration.mode, 'off');
  assert.equal(fix.exploration.active, false);
  assert.equal(fix.exploration.applied, false);
  assert.equal(fix.exploration.reason, 'feature-off');
  assert.equal(off.explorationState.events.length, 0);
  assert.equal(off.explorationSummary().eventCount, 0);
  const offBefore = JSON.stringify(off.explorationState);
  const offTeach = off.teach({ input: unfamiliarPrompt, replyText: m.text, now: T0 });
  assert.equal(offTeach.exploration.mode, 'off');
  assert.equal(offTeach.exploration.reason, 'feature-off');
  assert.equal(JSON.stringify(off.explorationState), offBefore);

  const b = fixture();
  const g = b.respond(familiarPrompt, { seed: 1, now: T0 });
  assert.equal(g.text, 'amber glow bright');
  const untouched = JSON.stringify(b.explorationState);
  const mismatchInput = b.teach({ input: 'unrelated prompt', replyText: g.text, now: T0 });
  assert.equal(mismatchInput.exploration.mode, 'adaptive');
  assert.equal(mismatchInput.exploration.active, true);
  assert.equal(mismatchInput.exploration.applied, false);
  assert.equal(mismatchInput.exploration.reason, 'no-matching-generated-decision');
  assert.equal(JSON.stringify(b.explorationState), untouched);
  const mismatchReply = b.teach({ input: familiarPrompt, replyText: 'other reply', now: T0 });
  assert.equal(mismatchReply.exploration.applied, false);
  assert.equal(mismatchReply.exploration.reason, 'no-matching-generated-decision');
  assert.equal(JSON.stringify(b.explorationState), untouched);
  const b2 = fixture();
  const g2 = b2.respond(familiarPrompt, { seed: 1, now: T0 });
  const firstFix = b2.fixAnswer({ messageId: g2.id, text: 'cobalt glow', now: T0 });
  assert.equal(firstFix.ok, true);
  assert.equal(firstFix.changed, true);
  const afterFirst = JSON.stringify(b2.explorationState);
  const noChange = b2.fixAnswer({ messageId: g2.id, text: 'cobalt glow', now: T0 });
  assert.equal(noChange.changed, false);
  assert.equal(noChange.exploration, undefined);
  assert.equal(JSON.stringify(b2.explorationState), afterFirst);

  let state = emptyExplorationState();
  state = recordExplorationOutcome(state, { outcome: 'nonsense', source: 'correction', at: T0 });
  assert.equal(state.totals.noReliable, 1);
  assert.equal(state.totals.failures, 0);
  assert.equal(state.totals.successes, 0);
  assert.equal(explorationOutcomeStats(state).evidence, 0);
  assert.equal(explorationOutcomeStats(state).observedSuccess, 0.5);
  assert.equal(adaptiveExploration({ featureOn: true, noveltyScore: 0, confidence: 0.9, state }).factor, undefined);
  assert.equal(adaptiveExploration({ featureOn: true, noveltyScore: 0, confidence: 0.9, state }).poolSize, 5);
});

test('adaptive exploration state round-trips through snapshots, validates corrupt saves and migrates missing fields', () => {
  const b = fixture();
  const m = b.respond(familiarPrompt, { seed: 1, now: T0 });
  b.fixAnswer({ messageId: m.id, text: 'cobalt shine', now: T0 });
  const second = b.respond(unfamiliarPrompt, { seed: 1, now: T0 });
  const confirmed = b.teach({ input: unfamiliarPrompt, replyText: second.text, now: T0 });
  assert.equal(confirmed.exploration.applied, true);
  assert.equal(confirmed.exploration.outcome, 'success');
  const snap = b.snapshot();
  const restored = Brain.fromSave(JSON.parse(JSON.stringify(snap)));
  assert.deepEqual(restored.snapshot().adaptiveExploration, snap.adaptiveExploration);
  assert.deepEqual(restored.explorationSummary(), b.explorationSummary());
  assert.equal(restored.explorationSummary().eventCount, 2);
  assert.equal(restored.explorationState.totals.failures, 1);
  assert.equal(restored.explorationState.totals.successes, 1);
  restored.chat = [];
  restored.recentOutputs = [];
  restored.seq = 1;
  const replay = restored.respond(unfamiliarPrompt, { seed: 1, now: T0 });
  assert.ok(replay.text.length > 0);
  assert.equal(restored.lastDiagnostics.exploration.outcomeSource, 'recent-outcomes');
  assert.equal(restored.lastDiagnostics.exploration.outcomeEvidence, 2);
  assert.ok(restored.lastDiagnostics.exploration.observedSuccess === 0.5);
  assert.equal(restored.lastDiagnostics.exploration.mode, 'adaptive');
  assert.equal(JSON.stringify(restored.explorationState), JSON.stringify(b.explorationState));

  const saved = JSON.parse(JSON.stringify(snap));
  const clean = JSON.parse(JSON.stringify(saved));
  delete clean.adaptiveExploration;
  assert.equal(validateSave(clean).ok, true);
  const old = Brain.fromSave(clean);
  assert.equal(old.explorationSummary().eventCount, 0);
  assert.equal(old.explorationSummary().outcomeEvidence, 0);
  const bad = [
    s => { s.adaptiveExploration.events = new Array(25).fill({ mode: 'adaptive', reason: 'x', confidence: 1, outcome: 'failure' }); },
    s => { s.adaptiveExploration.events = 'bad'; },
    s => { s.adaptiveExploration.totals.failures = -1; },
    s => { s.adaptiveExploration.totals.successes = 1.5; },
    s => { s.adaptiveExploration.last = { mode: 'adaptive', reason: 'x', confidence: 'bad' }; },
    s => { s.adaptiveExploration.last = { mode: 'adaptive', reason: 'x', outcome: 'maybe', confidence: 1 }; },
    s => { s.adaptiveExploration.totals = null; }
  ];
  for (const corrupt of bad) {
    const s = JSON.parse(JSON.stringify(saved));
    corrupt(s);
    const check = validateSave(s);
    assert.equal(check.ok, false);
    assert.equal(/Adaptive exploration/.test(check.error), true, check.error);
  }
});

test('diagnostic exports redact raw text and keep exploration numeric evidence', () => {
  const b = fixture();
  const m = b.respond(familiarPrompt, { seed: 1, now: T0 });
  b.fixAnswer({ messageId: m.id, text: 'cobalt shine', now: T0 });
  b.respond(unfamiliarPrompt, { seed: 1, now: T0 });
  const report = buildDiagnosticsReport({
    stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings, chat: b.chat, includeChat: false
  });
  const section = JSON.stringify({
    candidates: report.lastTurn.candidates, turnExploration: report.lastTurn.exploration,
    turnState: report.lastTurn.adaptiveExploration, statsExploration: report.stats.adaptiveExploration,
    selection: report.lastTurn.selection
  });
  for (const word of ['kavo', 'tova', 'amber', 'cobalt', 'glow', 'shine', 'wick', 'zenn', 'vark', 'quor']) {
    assert.equal(section.includes(word), false, 'exploration diagnostics must not include raw word ' + word);
  }
  const se = report.lastTurn.selection.exploration;
  assert.equal(se.mode, 'adaptive');
  assert.equal(se.poolSize, 8);
  assert.equal(se.effectivePoolSize, report.lastTurn.selection.poolSize);
  assert.equal(se.temperatureMultiplier, report.lastTurn.selection.temperatureMultiplier);
  assert.ok(se.composite > 0);
  assert.equal(se.observedSuccess, 0.3333);
  assert.equal(se.outcomeSource, 'recent-outcomes');
  assert.equal(se.outcomeEvidence, 1);
  assert.equal(report.lastTurn.exploration.mode, 'adaptive');
  assert.equal(report.lastTurn.exploration.observedSuccess, 0.3333);
  assert.equal(report.lastTurn.adaptiveExploration.eventCount, 1);
  assert.equal(report.lastTurn.adaptiveExploration.totals.failures, 1);
  assert.equal(report.lastTurn.adaptiveExploration.last.outcome, 'failure');
  assert.equal(report.lastTurn.adaptiveExploration.last.source, 'correction');
  assert.equal(report.lastTurn.adaptiveExploration.last.applied, true);
  assert.equal(report.stats.adaptiveExploration.eventCount, 1);
  assert.equal(report.stats.adaptiveExploration.totals.failures, 1);
  assert.equal(report.lastTurn.selection.chosenText.redacted, true);
});

test('fixed seeds are deterministic and exploration does not mutate observed-outcome state', () => {
  const base = fixture();
  const first = Brain.fromSave(base.snapshot());
  const second = Brain.fromSave(base.snapshot());
  first.chat = []; second.chat = [];
  first.recentOutputs = []; second.recentOutputs = [];
  first.seq = 1; second.seq = 1;
  for (const seed of [1, 2, 3, 4, 5]) {
    const a = first.respond(unfamiliarPrompt, { seed, now: T0 });
    const aState = JSON.stringify(first.lastDiagnostics.exploration);
    const b = second.respond(unfamiliarPrompt, { seed, now: T0 });
    const bState = JSON.stringify(second.lastDiagnostics.exploration);
    assert.equal(a.text, b.text, 'same seed and state choose the same reply');
    assert.equal(first.lastDiagnostics.selection.poolSize, second.lastDiagnostics.selection.poolSize);
    assert.equal(first.lastDiagnostics.selection.temperature, second.lastDiagnostics.selection.temperature);
    assert.equal(first.lastDiagnostics.selection.chosenProbability, second.lastDiagnostics.selection.chosenProbability);
    assert.equal(a.decisionTrace.exploration.temperatureMultiplier, b.decisionTrace.exploration.temperatureMultiplier);
    assert.equal(aState, bState, 'same seed and state yield identical exploration diagnostics');
  }
  assert.equal(first.explorationState.events.length, 0, 'generation alone never records an outcome');
  assert.equal(second.explorationState.events.length, 0);
  assert.equal(first.explorationState.totals.corrections, 0);
  // A warm start after real feedback stays deterministic too.
  const firstMsg = first.respond(familiarPrompt, { seed: 1, now: T0 });
  first.fixAnswer({ messageId: firstMsg.id, text: 'cobalt shine', now: T0 });
  const restored = Brain.fromSave(first.snapshot());
  restored.chat = []; restored.recentOutputs = []; restored.seq = 1;
  const snapshotState = JSON.stringify(restored.explorationState);
  const r1 = restored.respond(unfamiliarPrompt, { seed: 9, now: T0 });
  const p1 = JSON.stringify(restored.lastDiagnostics.exploration);
  const copy = Brain.fromSave(first.snapshot());
  copy.chat = []; copy.recentOutputs = []; copy.seq = 1;
  assert.equal(JSON.stringify(copy.explorationState), snapshotState);
  const r2 = copy.respond(unfamiliarPrompt, { seed: 9, now: T0 });
  assert.equal(r1.text, r2.text);
  assert.equal(p1, JSON.stringify(copy.lastDiagnostics.exploration));
  assert.ok(restored.lastDiagnostics.exploration.poolSize >= EXPLORATION_BOUNDS.minPool);
  assert.ok(restored.lastDiagnostics.exploration.poolSize <= EXPLORATION_BOUNDS.maxPool);
});

test('recent outcome window bounds adaptive evidence while cumulative totals and provenance remain honest', () => {
  let state = emptyExplorationState();
  for (let i = 0; i < 12; i++) state = recordExplorationOutcome(state, { outcome: 'success', source: 'confirmation', turn: i, at: T0, messageId: 'c' + i, confidence: 1 });
  let profile = adaptiveExploration({ featureOn: true, noveltyScore: 0, confidence: 0.1, state });
  assert.equal(profile.observedSuccess, 0.9286);
  assert.equal(profile.observedConfidence, 0.8571);
  assert.ok(profile.composite < 0.25);
  assert.ok(profile.successPressure > 0);
  for (let i = 0; i < 12; i++) state = recordExplorationOutcome(state, { outcome: 'failure', source: 'correction', turn: 12 + i, at: T0, messageId: 'f' + i, confidence: 1 });
  const stats = explorationOutcomeStats(state);
  assert.equal(state.events.length, 24);
  assert.equal(stats.evidence, 12, 'only the most recent 12 outcomes drive adaptation');
  assert.equal(stats.success, 0);
  assert.equal(stats.failure, 12);
  assert.equal(stats.observedSuccess, 0.0714);
  assert.equal(state.totals.successes, 12);
  assert.equal(state.totals.failures, 12);
  assert.equal(state.totals.confirmations, 12);
  assert.equal(state.totals.corrections, 12);
  profile = adaptiveExploration({ featureOn: true, noveltyScore: 0, confidence: 0.1, state });
  assert.ok(profile.failurePressure > 0);
  assert.equal(profile.successPressure, 0);
  assert.ok(profile.outcomePressure > 0);
  assert.equal(profile.outcomeSource, 'recent-outcomes');
  assert.equal(profile.outcomeEvidence, 12);
  const summary = explorationSummary(state, { mode: 'adaptive', active: true });
  assert.equal(summary.eventCount, 24);
  assert.equal(summary.totals.successes, 12);
  assert.equal(summary.totals.failures, 12);
  assert.equal(summary.observedSuccess, 0.0714);
  assert.equal(summary.last.outcome, 'failure');
  assert.equal(summary.last.source, 'correction');
  assert.equal(summary.last.totalFailure, 12);
  assert.equal(summary.last.totalSuccess, 12);
  assert.equal(summary.outcomeUncertainty, 'low');
  assert.equal(summary.last.messageId, 'f11');
  assert.equal(summary.bounds.maxEvents, 24);
});
