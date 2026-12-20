import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';

function strongBrain() {
  const b = new Brain({ seed: 11 });
  for (let i = 0; i < 4; i++) b.teach({ input: 'kavo signal', replyText: 'amber light', now: T0 });
  b.teach({ input: 'kavo path', replyText: 'silver chime', now: T0 });
  b.teach({ input: 'milo signal', replyText: 'cobalt bell', now: T0 });
  return b;
}

function oneRowBrain() {
  const b = new Brain({ seed: 12 });
  b.teach({ input: 'zumi waits', replyText: 'zumi glows warm', now: T0 });
  return b;
}

function converse(brain, turns, seed = 1) {
  const x = Brain.fromSave(clone(brain.snapshot()));
  if (!turns.length) { x.chat = []; x.recentOutputs = []; }
  let message = null;
  for (const prompt of turns) message = x.respond(prompt, { seed, now: T0 });
  return { message, cands: x.lastDiagnostics.candidates, diag: x.lastDiagnostics, brain: x };
}

test('calibrated uncertainty data contract combines evidence, consistency and outcomes', () => {
  const b = strongBrain();
  assert.equal(b.language.noveltyProfile('kavo signal').status, 'known');
  const r = converse(b, ['kavo signal'], 1);
  const cal = r.diag.calibration;
  assert.equal(cal.mode, 'calibrated');
  assert.equal(cal.active, true);
  assert.equal(cal.confidence, 0.8158);
  assert.equal(cal.uncertaintyLevel, 'low');
  assert.equal(cal.unsure, false);
  assert.equal(cal.hedged, false);
  assert.equal(cal.threshold, 0.35);
  assert.equal(cal.reason, 'confidence-above-threshold');
  assert.equal(cal.components.evidenceStrength, 0.6667);
  assert.equal(cal.components.consistency, 1);
  assert.ok(cal.components.outcome > 0.6 && cal.components.outcome <= 1);
  assert.equal(cal.components.noveltyPenalty, 0);
  assert.equal(cal.components.conflictPenalty, 0);
  assert.equal(cal.components.outcomeBias, 0);
  assert.deepEqual(cal.evidenceIds, ['exp_1']);
  assert.equal(cal.supportSum, 4);
  assert.equal(cal.revisedDocs, 0);
  assert.equal(cal.alternatives[0], 'amber light');
  assert.equal(r.diag.selection.calibratedConfidence, 0.8158);
  assert.equal(r.diag.selection.uncertaintyLevel, 'low');
  assert.equal(r.message.confidence, 0.8158);
  assert.equal(r.message.hedged, false);
  assert.deepEqual(r.message.uncertainty, { level: 'low', confidence: 0.8158, unsure: false, hedged: false, hedgeSuppressed: null });
  assert.equal(r.diag.calibrationState.predictions, 1);
  assert.equal(r.diag.calibrationState.openPredictions, 1);
  assert.equal(r.diag.calibrationState.lastConfidence, 0.8158);
  assert.equal(r.diag.calibrationState.lastUncertaintyLevel, 'low');
  assert.ok(cal.confidence <= 0.95, 'calibrated confidence never claims certainty');
});

test('held-out weak and novel inputs rank lower and keep alternatives only in details', () => {
  const strong = converse(strongBrain(), ['kavo signal'], 1);
  const one = oneRowBrain();
  const known = converse(one, ['zumi waits'], 1);
  const novel = converse(one, ['zumi glorp'], 1);
  assert.ok(strong.diag.calibration.confidence > known.diag.calibration.confidence);
  assert.ok(known.diag.calibration.confidence > novel.diag.calibration.confidence, 'novel input is less confident than seen input');
  assert.equal(known.diag.calibration.uncertaintyLevel, 'moderate');
  assert.equal(known.message.hedged, false);
  assert.equal(novel.diag.calibration.uncertaintyLevel, 'high');
  assert.equal(novel.diag.calibration.unsure, true);
  assert.equal(novel.diag.calibration.hedged, true);
  assert.equal(novel.message.hedged, true);
  assert.equal(novel.message.kind, 'generated', 'learned wording hedge is not a dead-end status');
  assert.equal(novel.message.subtype, 'hedged');
  assert.equal(novel.message.replyKind, 'hedged');
  assert.equal(novel.diag.calibration.reason, 'low-confidence-learned-alternatives');
  assert.equal(novel.diag.calibration.alternatives.length, 2);
  assert.ok(novel.diag.calibration.alternatives.includes(novel.message.text), 'exactly one learned candidate is shown normally');
  assert.equal(novel.diag.calibration.alternatives.filter(t => t.toLowerCase() === novel.message.text.toLowerCase()).length, 1);
  assert.equal(novel.message.text.includes(' / '), false, 'two answers are never joined in one reply');
  const candTexts = new Set(novel.cands.map(c => c.text));
  for (const alt of novel.diag.calibration.alternatives) assert.ok(candTexts.has(alt));
  // Wording carries no canned disclaimer words: every word comes from a learned candidate reply.
  const learnedWords = new Set(novel.diag.calibration.alternatives.flatMap(t => t.toLowerCase().split(/\s+/)));
  for (const w of novel.message.text.toLowerCase().split(/\s+/)) {
    assert.ok(learnedWords.has(w), 'hedge word is learned: ' + w);
  }
  assert.deepEqual(novel.message.alternatives, novel.diag.calibration.alternatives);
  assert.equal(novel.diag.calibration.components.noveltyPenalty, 0.28);
  assert.ok(novel.diag.calibration.confidence < novel.diag.calibration.threshold);
});

test('low-confidence prompt with two distinct candidates returns exactly one answer and never a slash join', () => {
  const b = new Brain({ seed: 71 });
  b.teach({ input: 'are you good', replyText: 'actually did', now: T0 });
  b.teach({ input: 'you are good', replyText: 'good', now: T0 });
  const r = converse(b, ['yes you actually did good'], 1);
  assert.equal(r.diag.calibration.hedged, true);
  const alts = r.diag.calibration.alternatives;
  assert.ok(new Set(alts.map(t => t.toLowerCase())).size >= 2, 'two distinct candidates exist');
  assert.ok(alts.includes(r.message.text), 'reply is exactly one learned candidate');
  assert.equal(r.message.text.includes(' / '), false, 'no slash join between candidate answers');
  assert.equal(r.message.text.includes('/'), false, 'reply contains no slash separator');
  assert.equal(alts.filter(t => t.toLowerCase() === r.message.text.toLowerCase()).length, 1, 'only one candidate is the reply');
  assert.deepEqual(r.message.alternatives, alts, 'alternatives remain visible in details');
  // The older answer stays available as an alternative detail, not in the bubble.
  assert.ok(alts.length >= 2);
});

test('ablation: disabling calibrated uncertainty returns the raw candidate without hedging', () => {
  const on = oneRowBrain();
  const off = Brain.fromSave(clone(on.snapshot()));
  off.setFeature('calibratedUncertainty', false);
  const onRun = converse(on, ['zumi glorp'], 1);
  const offRun = converse(off, ['zumi glorp'], 1);
  assert.equal(onRun.message.hedged, true);
  assert.equal(offRun.message.hedged, false);
  assert.ok(onRun.message.alternatives.includes(onRun.message.text), 'calibrated reply shows one learned candidate');
  assert.equal(offRun.message.alternatives, undefined);
  assert.equal(offRun.message.confidence, null);
  assert.equal(offRun.message.uncertainty, null);
  assert.equal(offRun.diag.calibration.mode, 'off');
  assert.equal(offRun.diag.calibration.active, false);
  assert.equal(offRun.diag.calibration.hedged, false);
  assert.equal(offRun.diag.calibration.reason, 'feature-off');
  assert.equal(offRun.diag.selection.uncertaintyLevel, 'off');
  assert.equal(offRun.diag.selection.calibratedConfidence, 0);
  assert.ok(offRun.cands.some(c => c.text === offRun.message.text), 'baseline asserts one raw candidate');
  assert.ok(!offRun.message.text.includes('/'));
  assert.ok(!onRun.message.text.includes(' / '), 'calibrated reply also shows one answer');
  assert.ok(offRun.cands.some(c => c.text === offRun.message.text), 'raw baseline still shows its chosen candidate');
  // Candidate generation itself is unchanged by the calibration toggle.
  assert.deepEqual(onRun.cands.map(c => c.text), offRun.cands.map(c => c.text));
  const offSnap = Brain.fromSave(clone(off.snapshot()));
  assert.equal(offSnap.settings.features.calibratedUncertainty, false);
  assert.equal(offSnap.calibrationSummary().mode, 'off');
  const after = converse(offSnap, ['zumi glorp'], 1);
  assert.equal(after.brain.calibrationSummary().predictions, 0, 'disabled feature records no predictions');
});

test('uncertainty increases when evidence is removed and provenance reflects the change', () => {
  const b = strongBrain();
  const before = converse(b, ['kavo signal'], 1);
  const w = Brain.fromSave(clone(b.snapshot()));
  const main = w.store.snapshot().records.find(r => r.input === 'kavo signal');
  const wd = w.withdrawExperience(main.id, { reason: 'evidence-removed', now: T0 });
  assert.equal(wd.ok, true);
  const after = converse(w, ['kavo signal'], 1);
  assert.ok(after.diag.calibration.confidence < before.diag.calibration.confidence, 'confidence falls after withdrawal');
  assert.ok(after.diag.calibration.uncertaintyLevel === 'high');
  assert.equal(before.diag.calibration.uncertaintyLevel, 'low');
  assert.equal(before.message.hedged, false);
  assert.equal(after.message.hedged, true, 'remaining ambiguity is surfaced in learned wording');
  assert.equal(after.diag.calibration.evidenceIds.includes(main.id), false);
  assert.ok(after.diag.calibration.supportSum < before.diag.calibration.supportSum);
  assert.equal(after.diag.calibration.components.evidenceStrength, 0.3333);
  assert.ok(after.diag.calibration.components.noveltyPenalty > 0);
  assert.equal(after.diag.calibration.components.outcomeBias, 0);
  const bad = w.withdrawExperience('exp_missing');
  assert.equal(bad.ok, false);
  const afterBad = converse(w, ['kavo signal'], 1);
  assert.equal(afterBad.diag.calibration.confidence, after.diag.calibration.confidence);
});

test('observed corrections and confirmations update calibration outcomes and bias confidence', () => {
  const b = oneRowBrain();
  const first = b.respond('zumi waits', { seed: 1, now: T0 });
  assert.equal(b.calibrationSummary().predictions, 1);
  assert.equal(b.calibrationSummary().openPredictions, 1);
  const fix = b.fixAnswer({ messageId: first.id, text: 'zumi glows softly', now: T0 });
  assert.equal(fix.ok && fix.changed, true);
  let s = b.calibrationSummary();
  assert.equal(s.openPredictions, 0);
  assert.equal(s.correct, 0);
  assert.equal(s.errors, 1);
  assert.ok(Math.abs(s.brierSum - first.confidence ** 2) < 1e-3, 'Brier contribution equals squared confidence on a miss');
  assert.equal(s.brierScore, s.brierSum);
  assert.equal(s.outcomeBias, -0.0375);
  const errRun = converse(b, ['zumi waits'], 2);
  assert.equal(errRun.diag.calibration.components.outcomeBias, -0.0375);
  // Identical store with only the learned outcome state cleared isolates its effect.
  const clean = Brain.fromSave(clone(b.snapshot()));
  clean.calibrationState = clean._emptyCalibrationState();
  const cleanRun = converse(clean, ['zumi waits'], 2);
  assert.ok(errRun.diag.calibration.confidence < cleanRun.diag.calibration.confidence, 'negative outcome lowers calibrated confidence');
  // Confirmation by teaching the same reply counts as a positive observed outcome.
  const c = oneRowBrain();
  const made = c.respond('zumi waits', { seed: 1, now: T0 });
  assert.ok(made.text.length > 0);
  c.teach({ input: 'zumi waits', replyText: 'zumi glows warm', now: T0 });
  s = c.calibrationSummary();
  assert.equal(s.correct, 1);
  assert.equal(s.errors, 0);
  assert.equal(s.outcomeBias, 0.0375);
  assert.ok(s.brierScore > 0 && s.brierScore < 1);
  // Bounded prediction window and invalid correction do not alter outcomes.
  for (let i = 0; i < 30; i++) c.respond('zumi waits', { seed: i + 1, now: T0 });
  assert.ok(c.calibrationSummary().predictions <= 24);
  const errBefore = c.calibrationSummary().errors;
  assert.equal(c.fixAnswer({ messageId: 'missing', text: 'x' }).ok, false);
  assert.equal(c.calibrationSummary().errors, errBefore);
});

test('adversarial and conflicting evidence never produces overconfidence', () => {
  const strong = converse(strongBrain(), ['kavo signal'], 1);
  const conflict = new Brain({ seed: 12 });
  conflict.teach({ input: 'kavo signal', replyText: 'amber light', now: T0 });
  conflict.teach({ input: 'kavo signal', replyText: 'amber light', now: T0 });
  conflict.teach({ input: 'kavo signal', replyText: 'cobalt bell', now: T0 });
  const rc = converse(conflict, ['kavo signal'], 2);
  assert.ok(rc.diag.calibration.confidence < strong.diag.calibration.confidence, 'equal-ish conflict is less confident than repeated unanimous evidence');
  assert.ok(rc.diag.calibration.components.conflictPenalty > 0);
  assert.notEqual(rc.diag.calibration.uncertaintyLevel, 'low');
  assert.equal(rc.diag.calibration.conflictBypass, true, 'unresolved conflict uses the existing balanced conflict path');
  assert.equal(rc.message.hedged, false, 'no double transformation on the unresolved conflict path');
  assert.equal(rc.message.text, 'cobalt bell');
  // Novel adversarial token is hedged and stays far from certainty.
  const novel = converse(oneRowBrain(), ['zumi adversarialqx'], 1);
  assert.equal(novel.message.hedged, true);
  assert.ok(novel.diag.calibration.confidence < novel.diag.calibration.threshold);
  assert.ok(novel.diag.calibration.confidence >= 0 && novel.diag.calibration.confidence <= 0.95);
  for (const comp of Object.values(novel.diag.calibration.components)) assert.ok(Number.isFinite(comp));
  const bounded = novel.diag.calibration.components.outcomeBias;
  assert.ok(bounded >= -0.15 && bounded <= 0.15);
});

test('calibration state survives persistence round trips, toggles and validation', () => {
  const b = oneRowBrain();
  const msg = b.respond('zumi waits', { seed: 1, now: T0 });
  b.fixAnswer({ messageId: msg.id, text: 'zumi glows softly', now: T0 });
  b.respond('zumi waits', { seed: 2, now: T0 });
  const before = b.calibrationSummary();
  const snap = clone(b.snapshot());
  const restored = Brain.fromSave(clone(snap));
  assert.deepEqual(restored.calibrationSummary(), before);
  assert.equal(restored.calibrationState.predictions.length, before.predictions);
  assert.equal(restored.calibrationState.errors, 1);
  assert.equal(restored.calibrationState.lastConfidence, before.lastConfidence);
  const r1 = converse(b, ['zumi waits'], 3);
  const r2 = converse(restored, ['zumi waits'], 3);
  assert.equal(r1.message.text, r2.message.text);
  assert.equal(r2.diag.calibration.confidence, r1.diag.calibration.confidence);
  assert.equal(r2.diag.calibration.components.outcomeBias, r1.diag.calibration.components.outcomeBias);
  const off = Brain.fromSave(clone(snap));
  off.setFeature('calibratedUncertainty', false);
  const savedOff = Brain.fromSave(clone(off.snapshot()));
  assert.equal(savedOff.settings.features.calibratedUncertainty, false);
  assert.equal(savedOff.calibrationSummary().mode, 'off');
  const offRun = converse(savedOff, ['zumi waits'], 3);
  assert.equal(offRun.message.confidence, null);
  assert.equal(offRun.brain.calibrationSummary().predictions, before.predictions, 'no predictions recorded while off');
  const bad = clone(snap);
  bad.calibration.predictions[0].confidence = 3;
  assert.throws(() => Brain.fromSave(bad), /Calibration state is invalid/);
  const bad2 = clone(snap);
  bad2.calibration.errors = -1;
  assert.throws(() => Brain.fromSave(bad2), /Calibration state is invalid/);
});

test('guidance stays out of hedges, no reliable output stays status, and responses do not mutate evidence', () => {
  const b = new Brain({ seed: 21 });
  b.teach({ input: 'toro signal', replyText: 'toro glows warm\n# secret hedge marker', now: T0 });
  const storeBefore = JSON.stringify(b.store.snapshot());
  const r = converse(b, ['toro glorp'], 1);
  assert.equal(r.message.hedged, true);
  assert.equal(r.message.text.includes('#'), false);
  assert.equal(r.message.text.toLowerCase().includes('secret'), false);
  assert.equal(r.message.text.toLowerCase().includes('hedge'), false);
  for (const alt of r.message.alternatives) {
    assert.equal(alt.includes('#'), false);
    assert.equal(alt.toLowerCase().includes('secret'), false);
  }
  assert.equal(JSON.stringify(b.store.snapshot()), storeBefore, 'uncertainty calculation does not edit learned evidence');
  // Empty brain cannot produce a reliable output and stays honest with status.
  const empty = new Brain({ seed: 23 });
  const status = empty.respond('anything at all', { seed: 1, now: T0 });
  assert.equal(status.kind, 'status');
  assert.equal(empty.lastDiagnostics.calibration, null);
  assert.equal(empty.calibrationSummary().predictions, 0);
  assert.equal(empty.calibrationSummary().lastConfidence, null);
  const emptyRun = empty.respond('anything at all', { seed: 2, now: T0 });
  assert.equal(emptyRun.kind, 'status');
  // Every hedge alternative remains a real learned candidate; no new content is invented.
  const one = oneRowBrain();
  const novel = converse(one, ['zumi glorp'], 1);
  for (const alt of novel.message.alternatives) {
    assert.ok(novel.cands.some(c => c.text === alt), 'hedge alternative is constructible learned material');
  }
  assert.ok(novel.diag.calibration.confidence >= 0 && novel.diag.calibration.confidence <= 1);
});

test('direct taught answers stay unhedged while genuinely low-confidence novel input still hedges', () => {
  const direct = new Brain({ seed: 24 });
  direct.teach({ input: 'tiko carries lamp', replyText: 'the lamp glows warm', now: T0 });
  const exact = converse(direct, ['tiko carries lamp'], 1);
  assert.equal(exact.message.text, 'the lamp glows warm');
  assert.equal(exact.message.hedged, false);
  assert.equal(exact.diag.selection.directMatch.tier, 'exact');
  assert.equal(exact.diag.selection.hedged, false);
  const near = converse(direct, ['tiko carris lamp'], 1);
  assert.equal(near.message.text, 'the lamp glows warm', 'near-exact direct taught answer is returned directly');
  assert.equal(near.message.hedged, false);
  assert.equal(near.diag.selection.directMatch.tier, 'near');
  assert.equal(near.diag.selection.hedged, false);
  // Genuinely low-confidence novel input still uses learned uncertainty wording.
  const weakNovel = converse(oneRowBrain(), ['zumi glorp'], 1);
  assert.equal(weakNovel.diag.calibration.unsure, true);
  assert.equal(weakNovel.diag.calibration.hedged, true);
  assert.equal(weakNovel.message.hedged, true);
  const weakAlts = weakNovel.diag.calibration.alternatives;
  assert.ok(weakAlts.includes(weakNovel.message.text), 'low-confidence novel input shows one learned candidate');
  assert.equal(weakNovel.message.text.includes(' / '), false, 'low-confidence reply never joins two answers');
  assert.equal(weakAlts.filter(t => t.toLowerCase() === weakNovel.message.text.toLowerCase()).length, 1);
});

test('regression: structural construction evidence is recorded and raises confidence honestly', () => {
  // Same fixture as the stress harness: a typo-tolerant learned template covers
  // the input entity. The candidate is still novel, so novelty penalty stays,
  // but grounded construction evidence is recorded and keeps the reply direct.
  const b = new Brain({ seed: 2025 });
  // Isolate calibrated confidence from adaptive exploration's budget.
  b.setFeature('adaptiveExploration', false);
  for (const [input, replyText] of [
    ['welcome ivy', 'glad to see ivy!'], ['welcome zora', 'glad to see zora!'],
    ['fen qal', 'the fen holds qal'], ['fen mor', 'the fen holds mor'],
    ['dax sees luma', 'luma greets dax warmly'], ['dax sees brik', 'brik greets dax warmly'],
    ['tova brings kip', 'kip arrives with tova'], ['tova brings nesh', 'nesh arrives with tova'],
    ['lori at dusk', 'lori rests at dusk.'], ['lori at dawn', 'lori rests at dawn.']
  ]) b.teach({ input, replyText });
  let hits = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const r = converse(b, ['wlecome ivy'], seed);
    const cal = r.diag.calibration;
    assert.equal(cal.components.constructionBonus, 0.06);
    assert.equal(cal.components.noveltyPenalty, 0.28);
    assert.ok(cal.confidence >= cal.threshold, 'grounded construction clears the confidence threshold');
    assert.equal(cal.hedged, false);
    assert.equal(r.message.hedged, false);
    if (r.message.text === 'glad to see ivy!') hits++;
  }
  assert.ok(hits >= 4, 'grounded typo correction keeps the learned wording: ' + hits + '/6');
  // Weak one-row novel case has no structural construction bonus and stays hedged.
  const weak = converse(oneRowBrain(), ['zumi glorp'], 1);
  assert.equal(weak.diag.calibration.components.constructionBonus, 0);
  assert.equal(weak.message.hedged, true);
});
