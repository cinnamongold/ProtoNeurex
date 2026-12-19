import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { creditFactorFor } from '../src/generator.js';
import {
  CREDIT_BOUNDS, emptyCreditState, selectiveCreditAssignments, applyCreditAssignments
} from '../src/credit.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-02T00:00:00.000Z';

// Invented symbols. Real chat decisions: D0 (related earlier decision), D1
// (delayed correction target), then two unrelated distractor turns. The target
// reply is corrected one component (`high` -> `low`) after the distractors.
function teachBase(b) {
  for (let i = 0; i < 5; i++) b.teach({ input: 'mira watches', replyText: 'kora tends tavi at noon', now: T0 });
  for (let i = 0; i < 5; i++) b.teach({ input: 'veko tends tavi', replyText: 'tavi wakes high at noon', now: T0 });
  for (let i = 0; i < 5; i++) b.teach({ input: 'zumi counts stones', replyText: 'piko stacks pebbles', now: T0 });
  for (let i = 0; i < 5; i++) b.teach({ input: 'tova paints walls', replyText: 'vemi colors doors', now: T0 });
}

function chatFixture({ creditOn = true } = {}) {
  const b = new Brain({ seed: 34 });
  if (!creditOn) b.setFeature('crossTurnCredit', false);
  teachBase(b);
  const d0 = b.respond('mira watches', { seed: 1, now: T0 });
  const target = b.respond('veko tends tavi', { seed: 1, now: T0 });
  const targetText = target.text;
  const distractor1 = b.respond('zumi counts stones', { seed: 1, now: T0 });
  const distractor2 = b.respond('tova paints walls', { seed: 1, now: T0 });
  assert.equal(d0.text, 'kora tends tavi at noon');
  assert.equal(targetText, 'tavi wakes high at noon');
  assert.equal(distractor1.text, 'piko stacks pebbles');
  assert.equal(distractor2.text, 'vemi colors doors');
  const fix = b.fixAnswer({ messageId: target.id, text: 'tavi wakes low at noon', now: T1 });
  assert.equal(fix.ok, true);
  assert.equal(fix.changed, true);
  return { b, d0, target, targetText, distractor1, distractor2, fix };
}

test('delayed correction assigns selective credit with weights, uncertainty and provenance', () => {
  const { b, d0, target, distractor1, distractor2, fix } = chatFixture();
  // Feature 33 localizes the direct wrong component key.
  assert.deepEqual(fix.attribution.wrongKeys, ['high']);
  const cr = fix.credit;
  assert.equal(cr.mode, 'learned');
  assert.equal(cr.active, true);
  assert.equal(cr.applied, true);
  assert.equal(cr.reason, 'selective-credit-applied');
  assert.match(cr.eventId, /^cr_/);
  assert.equal(cr.at, T1);
  assert.equal(cr.targetTurn, target.decisionTrace.turn);
  assert.equal(cr.assignmentCount, 4);
  assert.equal(cr.creditedCount, 2);
  assert.equal(cr.uncreditedCount, 2);
  assert.equal(cr.keysAppliedCount, 6);
  assert.deepEqual(cr.keysApplied, ['kora', 'tends', 'tavi', 'at', 'noon', 'high']);
  assert.deepEqual(cr.bounds, CREDIT_BOUNDS);
  assert.equal(cr.assignments.length, 4);
  const a0 = cr.assignments[0];
  assert.equal(a0.decisionTurn, d0.decisionTrace.turn);
  assert.equal(a0.decisionMessageId, d0.id);
  assert.equal(a0.status, 'associated');
  assert.equal(a0.credited, true);
  assert.equal(a0.weight, 0.7053);
  assert.equal(a0.confidence, 0.7053);
  assert.equal(a0.uncertainty, 'low');
  assert.deepEqual(a0.components, { overlap: 0.5714, continuity: 1, recency: 0.6065, sharedKeyCount: 4, sharedDocCount: 2 });
  assert.equal(a0.appliedKeyCount, 5);
  assert.equal(a0.appliedAmount, 0.4974);
  assert.equal(a0.reason, 'overlap-continuity-recency-support');
  const a1 = cr.assignments[1];
  assert.equal(a1.decisionTurn, target.decisionTrace.turn);
  assert.equal(a1.decisionMessageId, target.id);
  assert.equal(a1.status, 'direct');
  assert.equal(a1.credited, true);
  assert.equal(a1.weight, 1);
  assert.equal(a1.confidence, 1);
  assert.equal(a1.uncertainty, 'low');
  assert.deepEqual(a1.components, { overlap: 1, continuity: 1, recency: 1, sharedKeyCount: 0, sharedDocCount: 0 });
  assert.equal(a1.appliedKeyCount, 1);
  assert.equal(a1.appliedAmount, 1);
  const a2 = cr.assignments[2];
  assert.equal(a2.decisionTurn, distractor1.decisionTrace.turn);
  assert.equal(a2.status, 'uncredited');
  assert.equal(a2.credited, false);
  assert.equal(a2.weight, 0.091);
  assert.equal(a2.confidence, 0.091);
  assert.equal(a2.uncertainty, 'high');
  assert.equal(a2.components.overlap, 0);
  assert.equal(a2.components.continuity, 0);
  assert.equal(a2.appliedKeyCount, 0);
  assert.equal(a2.appliedAmount, 0);
  assert.equal(a2.reason, 'below-attribution-threshold');
  const a3 = cr.assignments[3];
  assert.equal(a3.decisionTurn, distractor2.decisionTrace.turn);
  assert.equal(a3.status, 'uncredited');
  assert.equal(a3.weight, 0.0552);
  assert.equal(a3.uncertainty, 'high');
  assert.equal(a3.appliedKeyCount, 0);
  assert.equal(b.creditState.keys.high.negative, 1);
  for (const k of ['kora', 'tends', 'tavi', 'at', 'noon']) assert.equal(b.creditState.keys[k].negative, 0.4974);
  for (const k of ['piko', 'stacks', 'pebbles', 'vemi', 'colors', 'doors']) assert.equal(b.creditState.keys[k], undefined, 'distractor reply keys receive no credit');
  assert.deepEqual(b.creditState.totals, { corrections: 1, assignments: 4, credited: 2, uncredited: 2, keysApplied: 6, noReliable: 0 });
  assert.equal(b.creditState.events.length, 1);
  const summary = b.stats().creditAssignment;
  assert.equal(summary.mode, 'learned');
  assert.equal(summary.eventCount, 1);
  assert.equal(summary.keyCount, 6);
  assert.equal(summary.keys[0].negative, 1);
  assert.equal(summary.keys[0].wrongKeyLength, 4);
  assert.equal(summary.last.targetTurn, target.decisionTrace.turn);
  assert.equal(summary.last.keysAppliedCount, 6);
  assert.equal(summary.last.assignments.length, 4);
  assert.equal(summary.last.assignments[0].status, 'associated');
  assert.equal(summary.last.assignments[0].weight, 0.7053);
  assert.equal(b.lastDiagnostics.creditAssignment.last.keysAppliedCount, 6);
  assert.equal(JSON.stringify(b.creditState.events[0].keysApplied).includes('tavi wakes low'), false);
});

test('future replies discount credited keys only, and feature-off ablation stays neutral', () => {
  const { b } = chatFixture();
  b.respond('mira watches', { seed: 1, now: T0 });
  const d0Cand = b.lastDiagnostics.candidates.find(c => c.text === 'kora tends tavi at noon');
  assert.ok(d0Cand);
  assert.equal(d0Cand.attributionFactor, 1, 'related earlier-key discount comes from cross-turn credit, not direct attribution');
  assert.equal(d0Cand.creditFactor, 0.627);
  assert.equal(d0Cand.creditFactorNormalized, 0.737);
  assert.equal(d0Cand.creditReason, 'cross-turn-credit');
  assert.deepEqual(d0Cand.creditWrongKeys, ['kora', 'tends', 'tavi', 'at', 'noon']);
  assert.ok(d0Cand.creditTotalNegative > 2.4);
  assert.equal(b.lastDiagnostics.selection.credit.mode, 'learned');
  assert.equal(b.lastDiagnostics.selection.credit.active, true);
  assert.ok(b.lastDiagnostics.selection.credit.penalizedCandidates >= 1);
  assert.ok(b.lastDiagnostics.selection.credit.minFactor < 1);
  // Distractor turns were uncredited, so their replies stay unpenalized.
  b.respond('zumi counts stones', { seed: 1, now: T0 });
  const d1Cand = b.lastDiagnostics.candidates.find(c => c.text === 'piko stacks pebbles');
  assert.ok(d1Cand);
  assert.equal(d1Cand.creditFactor, 1);
  assert.equal(d1Cand.creditFactorNormalized, 1);
  assert.equal(d1Cand.creditReason, 'no-matching-credit');
  assert.deepEqual(d1Cand.creditWrongKeys, []);
  b.respond('tova paints walls', { seed: 1, now: T0 });
  const d2Cand = b.lastDiagnostics.candidates.find(c => c.text === 'vemi colors doors');
  assert.equal(d2Cand.creditFactor, 1);
  assert.equal(d2Cand.creditReason, 'no-matching-credit');
  // Direct target wrong key factor and historical exemption in the same model.
  const highFactor = creditFactorFor({ text: 'piko high zorp' }, { language: b.language, creditState: b.creditState, options: { creditPenalty: 0.15, creditMinFactor: 0.55 } });
  assert.equal(highFactor.factor, 0.85);
  assert.deepEqual(highFactor.matchedKeys, ['high']);
  assert.equal(highFactor.reason, 'cross-turn-credit');
  const unrelatedFactor = creditFactorFor({ text: 'vemi colors doors' }, { language: b.language, creditState: b.creditState, options: { creditPenalty: 0.15, creditMinFactor: 0.55 } });
  assert.equal(unrelatedFactor.factor, 1);
  assert.equal(unrelatedFactor.reason, 'no-matching-credit');
  const historicalFactor = creditFactorFor({ text: 'kora tends tavi at noon', temporalFactor: 1.5 }, { language: b.language, creditState: b.creditState, options: { creditPenalty: 0.15, creditMinFactor: 0.55 } });
  assert.equal(historicalFactor.factor, 1);
  assert.equal(historicalFactor.reason, 'temporally-valid-claim');

  // Feature-off ablation: no credit state, no state mutation, neutral factors.
  const { b: off, fix: offFix } = chatFixture({ creditOn: false });
  assert.equal(offFix.credit.mode, 'off');
  assert.equal(offFix.credit.active, false);
  assert.equal(offFix.credit.applied, false);
  assert.equal(offFix.credit.reason, 'feature-off');
  assert.deepEqual(offFix.credit.keysApplied, []);
  assert.deepEqual(offFix.credit.assignments, []);
  assert.deepEqual(off.creditState.keys, {});
  assert.equal(off.creditState.totals.corrections, 0);
  assert.equal(off.creditState.events.length, 0);
  off.respond('mira watches', { seed: 1, now: T0 });
  const offCand = off.lastDiagnostics.candidates.find(c => c.text === 'kora tends tavi at noon');
  assert.equal(offCand.creditFactor, 1);
  assert.equal(offCand.creditFactorNormalized, 1);
  assert.equal(offCand.creditReason, 'feature-off');
  assert.deepEqual(offCand.creditWrongKeys, []);
  assert.equal(off.lastDiagnostics.selection.credit.mode, 'off');
  assert.equal(off.lastDiagnostics.selection.credit.active, false);
  assert.equal(off.lastDiagnostics.selection.credit.penalizedCandidates, 0);
  assert.equal(off.lastDiagnostics.selection.credit.minFactor, 1);
  assert.equal(off.stats().creditAssignment.mode, 'off');
  assert.equal(off.stats().features.crossTurnCredit, false);
});

test('selective credit avoids the distractor penalties of an indiscriminate baseline', () => {
  const { b, target, targetText, fix } = chatFixture();
  // Reconstruct the real chat decisions exactly as the Brain recorded them.
  const prepared = b._creditDecisions({ targetMsg: { id: target.id, text: targetText }, originalText: targetText });
  assert.equal(prepared.decisions.length, 4);
  assert.equal(prepared.targetIndex, 1);
  const selective = selectiveCreditAssignments({ decisions: prepared.decisions, targetIndex: prepared.targetIndex, bounds: CREDIT_BOUNDS });
  // Indiscriminate baseline: every decision in the conversation gets weight 1
  // and confidence 1, including the unrelated distractors.
  const baselineAssignments = prepared.decisions.map((d, i) => ({
    decisionIndex: i, decisionMessageId: d.messageId, turn: d.turn, targetTurn: prepared.decisions[prepared.targetIndex].turn,
    status: 'indiscriminate', credited: true, weight: 1, confidence: 1, uncertainty: 'low',
    components: { overlap: 1, continuity: 1, recency: 1, sharedKeyCount: 0, sharedDocCount: 0 }, reason: 'indiscriminate-baseline'
  }));
  const baselineState = applyCreditAssignments(emptyCreditState(), baselineAssignments, {
    wrongKeysByIndex: { [prepared.targetIndex]: fix.attribution.wrongKeys }, bounds: CREDIT_BOUNDS,
    now: T1, turn: fix.credit.turn, eventId: 'baseline', decisions: prepared.decisions
  });
  for (const k of ['piko', 'stacks', 'pebbles', 'vemi', 'colors', 'doors']) {
    assert.equal(b.creditState.keys[k], undefined, 'selective credit leaves distractor key ' + k + ' untouched');
    assert.equal(baselineState.keys[k].negative, 1, 'indiscriminate baseline penalizes distractor key ' + k);
  }
  assert.equal(b.creditState.keys.high.negative, 1);
  assert.equal(baselineState.keys.high.negative, 1);
  assert.equal(b.creditState.totals.credited, 2);
  assert.equal(b.creditState.totals.uncredited, 2);
  assert.equal(baselineState.totals.credited, 4);
  assert.equal(baselineState.totals.uncredited, 0);
  assert.equal(selective.filter(a => a.credited).length, 2);
  const selectiveDistractor = creditFactorFor({ text: 'piko stacks pebbles' }, { language: b.language, creditState: b.creditState, options: { creditPenalty: 0.15, creditMinFactor: 0.55 } });
  const baselineDistractor = creditFactorFor({ text: 'piko stacks pebbles' }, { language: b.language, creditState: baselineState, options: { creditPenalty: 0.15, creditMinFactor: 0.55 } });
  assert.equal(selectiveDistractor.factor, 1);
  assert.equal(selectiveDistractor.matchedKeyCount, 0);
  assert.equal(baselineDistractor.factor, 0.55);
  assert.equal(baselineDistractor.matchedKeyCount, 3);
  assert.equal(baselineDistractor.reason, 'cross-turn-credit');
  const selectiveRelated = creditFactorFor({ text: 'kora tends tavi at noon' }, { language: b.language, creditState: b.creditState, options: { creditPenalty: 0.15, creditMinFactor: 0.55 } });
  const baselineRelated = creditFactorFor({ text: 'kora tends tavi at noon' }, { language: b.language, creditState: baselineState, options: { creditPenalty: 0.15, creditMinFactor: 0.55 } });
  assert.ok(selectiveRelated.factor < 1 && baselineRelated.factor < 1);
  assert.ok(selectiveRelated.factor > baselineRelated.factor, 'selective credit keeps graded weight instead of equal-weight baseline penalties');
  const weak = selective.find(a => a.decisionIndex === 0);
  assert.ok(weak.weight > 0 && weak.weight < 1 && weak.uncertainty);
  assert.equal(selective.find(a => a.decisionIndex === 2).credited, false);
  assert.equal(selective.find(a => a.decisionIndex === 3).credited, false);
});

test('weights preserve overlap, continuity, recency and uncertainty around the threshold', () => {
  const decisions = [
    { messageId: 'rel', turn: 8, keys: ['aa', 'bb', 'xx'], replyKeys: ['aa', 'bb', 'xx'], docIds: ['docB'] },
    { messageId: 'target', turn: 10, keys: ['aa', 'bb', 'cc', 'dd'], replyKeys: ['dd'], docIds: ['docA'] },
    { messageId: 'weak', turn: 12, keys: ['aa', 'yy', 'zz'], replyKeys: ['yy', 'zz'], docIds: ['docC'] },
    { messageId: 'continuity', turn: 14, keys: ['mm', 'nn'], replyKeys: ['mm'], docIds: ['docA'] },
    { messageId: 'distant', turn: 30, keys: ['aa', 'bb', 'cc'], replyKeys: ['aa'], docIds: [] },
    { messageId: 'empty', turn: 10, keys: [], replyKeys: [], docIds: [] }
  ];
  const a = selectiveCreditAssignments({ decisions, targetIndex: 1, bounds: CREDIT_BOUNDS });
  assert.equal(a.length, 6);
  const by = Object.fromEntries(a.map(x => [decisions[x.decisionIndex].messageId, x]));
  assert.equal(by.target.status, 'direct');
  assert.equal(by.target.weight, 1);
  assert.equal(by.target.confidence, 1);
  assert.equal(by.target.uncertainty, 'low');
  assert.equal(by.rel.status, 'associated');
  assert.equal(by.rel.credited, true);
  assert.equal(by.rel.weight, 0.4576);
  assert.equal(by.rel.confidence, 0.4576);
  assert.equal(by.rel.uncertainty, 'moderate');
  assert.deepEqual(by.rel.components, { overlap: 0.6667, continuity: 0, recency: 0.6065, sharedKeyCount: 2, sharedDocCount: 0 });
  assert.equal(by.rel.reason, 'overlap-continuity-recency-support');
  assert.equal(by.weak.status, 'uncredited');
  assert.equal(by.weak.credited, false);
  assert.equal(by.weak.weight, 0.2743);
  assert.equal(by.weak.uncertainty, 'high');
  assert.equal(by.weak.reason, 'below-attribution-threshold');
  assert.equal(by.continuity.status, 'associated');
  assert.equal(by.continuity.weight, 0.3552);
  assert.equal(by.continuity.uncertainty, 'high');
  assert.equal(by.continuity.components.overlap, 0);
  assert.equal(by.continuity.components.continuity, 1);
  assert.equal(by.distant.status, 'associated');
  assert.equal(by.distant.weight, 0.551);
  assert.equal(by.distant.uncertainty, 'moderate');
  assert.equal(by.distant.components.recency, 0.0067);
  assert.equal(by.empty.status, 'uncredited');
  assert.equal(by.empty.weight, 0.15);
  for (const x of a) {
    assert.ok(x.weight >= 0 && x.weight <= 1);
    assert.ok(x.confidence >= 0 && x.confidence <= 1);
    assert.ok(['low', 'moderate', 'high'].includes(x.uncertainty));
  }
  // Applying assignments writes keys only for credited decisions.
  const state = applyCreditAssignments(emptyCreditState(), a, {
    wrongKeysByIndex: { 1: ['ww'] }, bounds: CREDIT_BOUNDS, now: T1, turn: 20, eventId: 'evt', decisions
  });
  assert.equal(state.keys.ww.negative, 1);
  assert.equal(state.keys.aa.negative, 0.513, 'aa accumulates weight*confidence amounts from the associated and distant credited decisions');
  assert.ok(state.keys.yy === undefined, 'uncredited weak decision keys are not written');
  assert.ok(state.keys.zz === undefined);
  assert.ok(state.keys.mm.negative > 0);
  assert.deepEqual(state.totals, { corrections: 1, assignments: 6, credited: 4, uncredited: 2, keysApplied: 6, noReliable: 0 });
  assert.equal(state.last.assignmentCount, 6);
  assert.equal(state.last.creditedCount, 4);
  assert.equal(state.last.uncreditedCount, 2);
  assert.equal(state.events.length, 1);
});

test('negative controls: off, unchanged, missing analysis, missing keys and historical claims stay safe', () => {
  const { b, target, targetText } = chatFixture();
  const before = clone(b._creditSnapshot());
  // Unchanged fix does not record credit.
  const latest = b.respond('mira watches', { seed: 2, now: T0 });
  const beforeNoChange = clone(b._creditSnapshot());
  const noChange = b.fixAnswer({ messageId: latest.id, text: latest.text, now: T1 });
  assert.equal(noChange.ok, true);
  assert.equal(noChange.changed, false);
  assert.equal(noChange.credit, undefined);
  assert.deepEqual(b._creditSnapshot(), beforeNoChange, 'unchanged correction does not mutate credit state');
  // Missing analysis / spans / target produce no reliable credit and no key changes.
  const keysBefore = clone(b.creditState.keys);
  const eventsBefore = b.creditState.events.length;
  const noAnalysis = b._recordCrossTurnCredit({ msg: { id: target.id }, analysis: null, originalText: targetText, correctedText: 'x', now: T1 });
  assert.equal(noAnalysis.mode, 'learned');
  assert.equal(noAnalysis.applied, false);
  assert.equal(noAnalysis.reason, 'no-reply-analysis');
  assert.deepEqual(noAnalysis.keysApplied, []);
  const noSpan = b._recordCrossTurnCredit({ msg: { id: target.id }, analysis: { changed: true, spans: [], magnitude: 'minor' }, originalText: targetText, correctedText: 'x', now: T1 });
  assert.equal(noSpan.reason, 'no-changed-span');
  const noTarget = b._recordCrossTurnCredit({ msg: { id: 'not-in-chat' }, analysis: { changed: true, spans: [{ type: 'substitute', oldKeys: ['high'], newKeys: ['low'] }], magnitude: 'minor' }, originalText: targetText, correctedText: 'x', now: T1 });
  assert.equal(noTarget.reason, 'no-target-decision');
  assert.deepEqual(b.creditState.keys, keysBefore);
  assert.equal(b.creditState.events.length, eventsBefore);
  assert.equal(b.creditState.totals.noReliable, 3);
  assert.deepEqual(b._creditSnapshot().keys, before.keys);
  // A delayed insertion correction with no earlier related decision has no localized wrong key.
  const ins = new Brain({ seed: 34 });
  for (let i = 0; i < 4; i++) ins.teach({ input: 'zumi waits', replyText: 'zumi waits calm', now: T0 });
  const im = ins.respond('zumi waits', { seed: 1, now: T0 });
  assert.equal(im.text, 'zumi waits calm');
  const ifix = ins.fixAnswer({ messageId: im.id, text: 'zumi waits calm soft', now: T1 });
  assert.equal(ifix.changed, true);
  assert.equal(ifix.attribution.target, 'origin');
  assert.equal(ifix.credit.applied, false);
  assert.equal(ifix.credit.reason, 'no-wrong-key-credit');
  assert.equal(ifix.credit.targetTurn, im.decisionTrace.turn);
  assert.equal(ifix.credit.assignmentCount, 1);
  assert.equal(ifix.credit.creditedCount, 1);
  assert.equal(ifix.credit.keysAppliedCount, 0);
  assert.deepEqual(ifix.credit.keysApplied, []);
  assert.deepEqual(ins.creditState.keys, {});
  assert.equal(ins.creditState.events.length, 1, 'decision evidence is still recorded for audit');
  assert.equal(ins.creditState.totals.keysApplied, 0);
  // Feature off before the correction leaves state untouched.
  const off = new Brain({ seed: 34 });
  off.setFeature('crossTurnCredit', false);
  teachBase(off);
  off.respond('mira watches', { seed: 1, now: T0 });
  const ot = off.respond('veko tends tavi', { seed: 1, now: T0 });
  off.respond('zumi counts stones', { seed: 1, now: T0 });
  const snapOff = clone(off._creditSnapshot());
  const offFix = off.fixAnswer({ messageId: ot.id, text: 'tavi wakes low at noon', now: T1 });
  assert.equal(offFix.credit.mode, 'off');
  assert.equal(offFix.credit.reason, 'feature-off');
  assert.equal(offFix.credit.applied, false);
  assert.deepEqual(off._creditSnapshot(), snapOff);
});

test('credit state is bounded and round-trips through snapshots with validation and backward compatibility', () => {
  const { b, target, targetText, fix } = chatFixture();
  const snap = clone(b.snapshot());
  const restored = Brain.fromSave(clone(snap));
  assert.equal(JSON.stringify(restored._creditSnapshot()), JSON.stringify(b._creditSnapshot()));
  assert.deepEqual(restored.creditAssignmentSummary(), b.creditAssignmentSummary());
  const q1 = Brain.fromSave(clone(snap)); q1.respond('mira watches', { seed: 3, now: T0 });
  const q2 = Brain.fromSave(clone(snap)); q2.respond('mira watches', { seed: 3, now: T0 });
  assert.equal(q1.lastDiagnostics.selection.chosenText, q2.lastDiagnostics.selection.chosenText);
  const c1 = q1.lastDiagnostics.candidates.find(c => c.text === 'kora tends tavi at noon');
  const c2 = q2.lastDiagnostics.candidates.find(c => c.text === 'kora tends tavi at noon');
  assert.equal(c1.creditFactor, 0.627);
  assert.equal(c2.creditFactor, 0.627);
  // Validation rejects malformed bounded state shapes.
  const badKeys = clone(snap); badKeys.creditAssignment.keys = ['high'];
  assert.throws(() => Brain.fromSave(badKeys), /Credit assignment state is invalid/);
  const tooManyKeys = clone(snap);
  tooManyKeys.creditAssignment.keys = Object.fromEntries(Array.from({ length: 65 }, (_, i) => ['k' + i, { negative: 0.5, count: 1, lastTurn: 1, lastEvent: 1 }]));
  assert.throws(() => Brain.fromSave(tooManyKeys), /Credit assignment state is invalid/);
  const tooManyEvents = clone(snap);
  tooManyEvents.creditAssignment.events = Array.from({ length: 17 }, (_, i) => clone(snap.creditAssignment.events[0]));
  assert.throws(() => Brain.fromSave(tooManyEvents), /Credit assignment state is invalid/);
  const badNegative = clone(snap); badNegative.creditAssignment.keys.high.negative = 0;
  assert.throws(() => Brain.fromSave(badNegative), /Credit assignment state is invalid/);
  const badTotals = clone(snap); badTotals.creditAssignment.totals.keysApplied = -1;
  assert.throws(() => Brain.fromSave(badTotals), /Credit assignment state is invalid/);
  // Backward compatibility: a save without the field restores clean state.
  const legacy = clone(snap); delete legacy.creditAssignment;
  const old = Brain.fromSave(legacy);
  assert.deepEqual(old.creditState.keys, {});
  assert.equal(old.creditAssignmentSummary().eventCount, 0);
  old.respond('mira watches', { seed: 3, now: T0 });
  assert.equal(old.lastDiagnostics.candidates[0].creditFactor, 1);
  assert.equal(old.lastDiagnostics.candidates[0].creditReason, 'no-matching-credit');
  // Feature flag off survives a snapshot round trip.
  const off = Brain.fromSave(clone(snap)); off.setFeature('crossTurnCredit', false);
  const offRestored = Brain.fromSave(clone(off.snapshot()));
  assert.equal(offRestored.stats().features.crossTurnCredit, false);
  assert.equal(offRestored.creditAssignmentSummary().mode, 'off');
  // Bounds under many delayed corrections: events, keys and negative caps.
  let state = emptyCreditState();
  for (let i = 0; i < 40; i++) {
    const decisions = [{ messageId: 'm' + i, turn: 1, keys: ['t'], replyKeys: ['k' + i + 'a', 'k' + i + 'b', 'k' + i + 'c'], docIds: [] }];
    state = applyCreditAssignments(state, [{
      decisionIndex: 0, decisionMessageId: 'm' + i, turn: 1, targetTurn: 1, status: 'associated', credited: true,
      weight: 1, confidence: 1, uncertainty: 'low', components: { overlap: 1, continuity: 0, recency: 1, sharedKeyCount: 1, sharedDocCount: 0 }, reason: 'test-bound'
    }], { decisions, bounds: CREDIT_BOUNDS, now: T1, turn: i + 1, eventId: 'e' + i });
  }
  assert.equal(Object.keys(state.keys).length, 64);
  assert.equal(state.events.length, 16);
  assert.equal(state.events[0].eventId, 'e24');
  assert.equal(state.events.at(-1).eventId, 'e39');
  assert.ok(state.keys['k39a']);
  assert.equal(state.keys['k0a'], undefined);
  assert.equal(state.last.eventId, 'e39');
  assert.equal(state.totals.corrections, 40);
  // Repeated credit on one key is capped at 4 units.
  let capped = emptyCreditState();
  for (let i = 0; i < 8; i++) {
    capped = applyCreditAssignments(capped, [{
      decisionIndex: 0, decisionMessageId: 't', turn: 1, targetTurn: 1, status: 'direct', credited: true,
      weight: 1, confidence: 1, uncertainty: 'low', components: { overlap: 1, continuity: 1, recency: 1, sharedKeyCount: 0, sharedDocCount: 0 }, reason: 'target'
    }], { decisions: [{ replyKeys: [] }], wrongKeysByIndex: { 0: ['high'] }, bounds: CREDIT_BOUNDS, now: T1, turn: 1, eventId: 'c' + i });
  }
  assert.equal(capped.keys.high.negative, 4);
  assert.equal(capped.keys.high.count, 8);
});

test('diagnostic exports redact credited key strings and keep selective weight evidence', () => {
  const { b } = chatFixture();
  b.respond('mira watches', { seed: 1, now: T0 });
  const report = buildDiagnosticsReport({
    stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings, chat: b.chat, includeChat: false
  });
  const section = JSON.stringify({
    candidates: report.lastTurn.candidates, turnCredit: report.lastTurn.creditAssignment, statsCredit: report.stats.creditAssignment
  });
  for (const word of ['kora', 'tends', 'tavi', 'noon', 'piko', 'stacks', 'pebbles', 'vemi', 'colors', 'doors']) {
    assert.equal(section.includes(word), false, 'credit diagnostics must not include ' + word);
  }
  const penalized = report.lastTurn.candidates.find(c => c.creditWrongKeyCount === 5);
  assert.ok(penalized, 'candidate reports credited wrong-key count instead of raw keys');
  assert.equal(Object.prototype.hasOwnProperty.call(penalized, 'creditWrongKeys'), false);
  assert.equal(penalized.creditFactor, 0.627);
  assert.equal(penalized.creditFactorNormalized, 0.737);
  const tc = report.lastTurn.creditAssignment;
  assert.equal(tc.mode, 'learned');
  assert.equal(tc.eventCount, 1);
  assert.equal(tc.keyCount, 6);
  assert.equal(tc.totals.keysApplied, 6);
  assert.equal(tc.keys[0].wrongKeyLength, 4);
  assert.equal(tc.keys[0].negative, 1);
  assert.equal(tc.last.applied, true);
  assert.equal(tc.last.reason, 'selective-credit-applied');
  assert.equal(tc.last.keysAppliedCount, 6);
  assert.equal(Object.prototype.hasOwnProperty.call(tc.last, 'keysApplied'), false);
  assert.equal(tc.last.assignments.length, 4);
  assert.equal(tc.last.assignments[0].status, 'associated');
  assert.equal(tc.last.assignments[0].weight, 0.7053);
  assert.equal(tc.last.assignments[0].confidence, 0.7053);
  assert.equal(tc.last.assignments[0].uncertainty, 'low');
  assert.deepEqual(tc.last.assignments[0].components, { overlap: 0.5714, continuity: 1, recency: 0.6065 });
  assert.equal(tc.last.assignments[1].status, 'direct');
  assert.equal(tc.last.assignments[2].status, 'uncredited');
  assert.equal(tc.last.assignments[2].appliedKeyCount, 0);
  assert.equal(report.stats.creditAssignment.mode, 'learned');
  assert.equal(report.stats.creditAssignment.totals.uncredited, 2);
  assert.equal(report.stats.creditAssignment.last.targetTurn, b.chat.find(m => m.id && m.role === 'brain' && m.text === 'tavi wakes low at noon')?.decisionTrace?.turn ?? tc.last.targetTurn);
});

test('delayed target outside the latest window stays included while old distractors drop out', () => {
  const b = new Brain({ seed: 34 });
  const pair = (i) => ['q' + i + 'a q' + i + 'b', 'r' + i + 'x r' + i + 'y'];
  for (let i = 0; i < 5; i++) {
    const [inp, rep] = pair('target');
    b.teach({ input: inp, replyText: 'targo ' + rep + ' high', now: T0 });
  }
  for (let i = 1; i <= 9; i++) {
    const [inp, rep] = pair(i);
    for (let k = 0; k < 5; k++) b.teach({ input: inp, replyText: rep, now: T0 });
  }
  const target = b.respond('qtargeta qtargetb', { seed: 1, now: T0 });
  assert.equal(target.text, 'targo rtargetx rtargety high');
  const distractors = [];
  for (let i = 1; i <= 9; i++) {
    const m = b.respond('q' + i + 'a q' + i + 'b', { seed: 1, now: T0 });
    assert.equal(m.text, 'r' + i + 'x r' + i + 'y');
    distractors.push(m);
  }
  const before = b._creditDecisions({ targetMsg: { id: target.id, text: target.text }, originalText: target.text });
  assert.equal(before.decisions.length, 8, 'bounded window contains target plus seven recent decisions');
  assert.equal(before.targetIndex, 0, 'delayed target remains first in the bounded window');
  assert.equal(before.decisions[0].messageId, target.id);
  assert.equal(before.decisions.at(-1).messageId, distractors[8].id);
  assert.equal(before.decisions.some(d => d.messageId === distractors[0].id), false, 'oldest distractor drops out of the bounded window');
  const fix = b.fixAnswer({ messageId: target.id, text: 'targo rtargetx rtargety low', now: T1 });
  assert.equal(fix.changed, true);
  assert.deepEqual(fix.attribution.wrongKeys, ['high']);
  assert.equal(fix.credit.assignmentCount, 8);
  assert.equal(fix.credit.targetTurn, target.decisionTrace.turn);
  assert.equal(fix.credit.assignments[0].status, 'direct');
  assert.equal(fix.credit.assignments[0].decisionTurn, target.decisionTrace.turn);
  assert.equal(fix.credit.assignments.slice(1).every(a => a.status === 'uncredited'), true, 'delayed unrelated distractors are uncredited');
  assert.deepEqual(fix.credit.keysApplied, ['high']);
  assert.deepEqual(Object.keys(b.creditState.keys), ['high']);
  assert.equal(b.creditState.keys.high.negative, 1);
  assert.equal(fix.credit.creditedCount, 1);
  assert.equal(fix.credit.uncreditedCount, 7);
});
