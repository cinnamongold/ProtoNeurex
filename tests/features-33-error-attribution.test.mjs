import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { attributionFactorFor } from '../src/generator.js';
import { analyzeCorrection } from '../src/differential.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';

// Invented symbols. One multi-component reply has its middle component
// corrected (`high` -> `low`) while the other components stay unchanged.
// A separate held-out input has two competing replies: one reuses the
// corrected-away key in a different context, one uses an unrelated key.
function baseBrain() {
  const b = new Brain({ seed: 33 });
  b.teach({ input: 'mira watches', replyText: 'kora rings high at pale dawn', now: T0 });
  for (let i = 0; i < 3; i++) b.teach({ input: 'zumi calls', replyText: 'piko high noon', now: T0 });
  for (let i = 0; i < 3; i++) b.teach({ input: 'zumi calls', replyText: 'piko bright noon', now: T0 });
  return b;
}

function correctedBrain() {
  const b = baseBrain();
  const msg = b.respond('mira watches', { seed: 1, now: T0 });
  assert.equal(msg.text, 'kora rings high at pale dawn');
  const fix = b.fixAnswer({ messageId: msg.id, text: 'kora rings low at pale dawn', now: T0 });
  assert.equal(fix.ok, true);
  assert.equal(fix.changed, true);
  return { b, msg, fix };
}

test('real correction attributes wrong component keys through the decision trace', () => {
  const b = baseBrain();
  const msg = b.respond('mira watches', { seed: 1, now: T0 });
  const trace = msg.decisionTrace;
  assert.ok(trace);
  assert.equal(trace.origin, 'reuse');
  assert.equal(trace.strategy, 'reuse');
  assert.deepEqual(trace.origins, ['reuse']);
  assert.ok(trace.docIds.includes('exp_1'));
  assert.equal(typeof trace.turn, 'number');
  assert.equal(trace.seed, 1);
  assert.ok(Array.isArray(trace.constraintRuleIds));
  assert.ok(Array.isArray(trace.subgoalIds));
  const fix = b.fixAnswer({ messageId: msg.id, text: 'kora rings low at pale dawn', now: T0 });
  assert.equal(fix.ok, true);
  assert.equal(fix.changed, true);
  const a = fix.attribution;
  assert.equal(a.mode, 'learned');
  assert.equal(a.active, true);
  assert.equal(a.applied, true);
  assert.equal(a.target, 'keys');
  assert.equal(a.reason, 'key-localized-attribution');
  assert.deepEqual(a.wrongKeys, ['high']);
  assert.deepEqual(a.rightKeys, ['low']);
  assert.deepEqual(a.spanTypes, ['substitute']);
  assert.equal(a.origin, trace.origin);
  assert.equal(a.strategy, trace.strategy);
  assert.deepEqual(a.docIds, trace.docIds);
  assert.deepEqual(a.constraintIds, trace.constraintRuleIds);
  assert.deepEqual(a.subgoalIds, trace.subgoalIds);
  assert.equal(a.causalId, trace.causalId);
  assert.equal(a.confidence, 0.82);
  assert.equal(a.uncertainty, 'low');
  assert.equal(a.provenance.source, 'real-correction');
  assert.equal(a.provenance.messageId, msg.id);
  assert.equal(a.provenance.recordId, 'exp_1');
  assert.equal(a.provenance.traceTurn, trace.turn);
  assert.equal(a.provenance.magnitude, 'minor');
  assert.equal(a.provenance.spanCount, 1);
  assert.equal(a.provenance.hedged, false);
  assert.equal(a.provenance.tracePresent, true);
  assert.match(a.provenance.eventId, /^at_/);
  assert.deepEqual(a.bounds, { maxEvents: 24, maxKeys: 64, maxOrigins: 16, penaltyPerKey: 0.18, originPenalty: 0.1, minFactor: 0.55 });
  // Only the changed component key is stored; unchanged components stay clean.
  assert.deepEqual(Object.keys(b.attributionState.keys), ['high']);
  assert.equal(b.attributionState.keys.high.wrong, 1);
  assert.deepEqual(b.attributionState.origins, {});
  const summary = b.stats().attribution;
  assert.equal(summary.mode, 'learned');
  assert.equal(summary.active, true);
  assert.equal(summary.eventCount, 1);
  assert.equal(summary.keyCount, 1);
  assert.equal(summary.originCount, 0);
  assert.deepEqual(summary.totals, { corrections: 1, attributed: 1, keyAttributions: 1, originAttributions: 0, noReliable: 0 });
  assert.equal(summary.keys[0].wrongKeyLength, 4);
  assert.equal(summary.keys[0].wrong, 1);
  assert.equal(summary.last.target, 'keys');
  assert.equal(summary.last.wrongKeyCount, 1);
  assert.equal(summary.last.rightKeyCount, 1);
  assert.equal(summary.last.docIdCount, 1);
  assert.equal(summary.last.causalId, trace.causalId);
  assert.equal(b.lastDiagnostics.attribution.last.target, 'keys');
  assert.equal(JSON.stringify(b.attributionState).includes('pale dawn'), false, 'no correction dialogue is stored as learned state');
});

test('held-out real replies prefer the clean component candidate only with attribution on', () => {
  const { b } = correctedBrain();
  let onBright = 0, offHigh = 0, offBright = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const on = Brain.fromSave(clone(b.snapshot()));
    on.respond('zumi calls', { seed, now: T0 });
    if (on.lastDiagnostics.selection.chosenText === 'piko bright noon') onBright++;
    assert.equal(on.lastDiagnostics.selection.attribution.mode, 'learned');
    assert.ok(on.lastDiagnostics.selection.attribution.penalizedCandidates >= 1);
    assert.equal(on.lastDiagnostics.selection.attribution.minFactor, 0.82);
    const high = on.lastDiagnostics.candidates.find(c => c.text === 'piko high noon');
    const bright = on.lastDiagnostics.candidates.find(c => c.text === 'piko bright noon');
    const unrelated = on.lastDiagnostics.candidates.find(c => c.text === 'noon');
    assert.ok(high && bright && unrelated);
    assert.equal(high.attributionFactor, 0.82);
    assert.equal(high.attributionFactorNormalized, 0.82);
    assert.deepEqual(high.attributionWrongKeys, ['high']);
    assert.equal(high.attributionReason, 'wrong-key-attribution');
    assert.equal(bright.attributionFactor, 1);
    assert.equal(bright.attributionFactorNormalized, 1);
    assert.deepEqual(bright.attributionWrongKeys, []);
    assert.equal(unrelated.attributionFactor, 1, 'unrelated component is not penalized');
    assert.equal(unrelated.attributionFactorNormalized, 1);
    assert.ok(bright.final > high.final);

    const off = Brain.fromSave(clone(b.snapshot()));
    off.setFeature('errorAttribution', false);
    off.setFeature('crossTurnCredit', false);
    off.respond('zumi calls', { seed, now: T0 });
    if (off.lastDiagnostics.selection.chosenText === 'piko high noon') offHigh++;
    if (off.lastDiagnostics.selection.chosenText === 'piko bright noon') offBright++;
    const offHighCand = off.lastDiagnostics.candidates.find(c => c.text === 'piko high noon');
    const offBrightCand = off.lastDiagnostics.candidates.find(c => c.text === 'piko bright noon');
    assert.equal(offHighCand.attributionFactor, 1);
    assert.equal(offHighCand.attributionReason, 'feature-off');
    assert.equal(offBrightCand.final, bright.final, 'off baseline leaves the clean candidate score unchanged');
    assert.ok(offHighCand.final > offBrightCand.final, 'off baseline keeps the wrong-key candidate on top');
    assert.equal(off.lastDiagnostics.selection.attribution.mode, 'off');
    assert.equal(off.lastDiagnostics.selection.attribution.penalizedCandidates, 0);
    assert.equal(off.lastDiagnostics.selection.attribution.minFactor, 1);
  }
  assert.ok(onBright >= 7, `attribution should pick the clean candidate on most seeds, got ${onBright}/8`);
  assert.ok(offHigh >= 3, `off baseline should still pick the wrong-key top on some seeds, got ${offHigh}`);
  assert.ok(offBright >= 1 && onBright > offBright, 'attribution improves clean candidate selection');
});

test('origin fallback handles corrections without a removable key and penalizes only that traced origin', () => {
  const b = new Brain({ seed: 33 });
  b.teach({ input: 'zumi waits', replyText: 'zumi waits calm', now: T0 });
  b.teach({ input: 'tova rests', replyText: 'tova rests warm', now: T0 });
  b.teach({ input: 'piko runs', replyText: 'piko runs fast', now: T0 });
  const msg = b.respond('zumi waits', { seed: 1, now: T0 });
  assert.equal(msg.text, 'zumi waits calm');
  const fix = b.fixAnswer({ messageId: msg.id, text: 'zumi waits calm soft', now: T0 });
  const a = fix.attribution;
  assert.equal(a.target, 'origin');
  assert.equal(a.reason, 'origin-fallback-attribution');
  assert.deepEqual(a.wrongKeys, []);
  assert.deepEqual(a.rightKeys, ['soft']);
  assert.deepEqual(a.spanTypes, ['insert']);
  assert.equal(a.origin, 'reuse');
  assert.equal(a.confidence, 0.45);
  assert.equal(a.uncertainty, 'moderate');
  assert.deepEqual(Object.keys(b.attributionState.keys), []);
  assert.equal(b.attributionState.origins.reuse.wrong, 1);
  assert.equal(b.stats().attribution.totals.originAttributions, 1);
  assert.equal(b.stats().attribution.keyCount, 0);
  const r = b.respond('zumi waits', { seed: 1, now: T0 });
  assert.ok(r);
  const reuseCand = b.lastDiagnostics.candidates.find(c => (c.origins || [])[0] === 'reuse');
  const transCand = b.lastDiagnostics.candidates.find(c => (c.origins || [])[0] === 'transitions');
  assert.ok(reuseCand && transCand);
  assert.equal(reuseCand.attributionFactor, 0.9);
  assert.equal(reuseCand.attributionFactorNormalized, 0.9);
  assert.equal(reuseCand.attributionReason, 'origin-attribution');
  assert.equal(transCand.attributionFactor, 1, 'other generation origins stay neutral');
  assert.equal(transCand.attributionFactorNormalized, 1);
  // Isolation: turn the feature off before the correction instead.
  const off = new Brain({ seed: 33 });
  off.teach({ input: 'zumi waits', replyText: 'zumi waits calm', now: T0 });
  off.teach({ input: 'tova rests', replyText: 'tova rests warm', now: T0 });
  off.setFeature('errorAttribution', false);
  const om = off.respond('zumi waits', { seed: 1, now: T0 });
  const ofix = off.fixAnswer({ messageId: om.id, text: 'zumi waits calm soft', now: T0 });
  assert.equal(ofix.attribution.mode, 'off');
  assert.equal(ofix.attribution.reason, 'feature-off');
  assert.equal(ofix.attribution.target, null);
  assert.deepEqual(off.attributionState.origins, {});
  assert.deepEqual(off.attributionState.keys, {});
  assert.equal(off.attributionState.totals.corrections, 0);
});

test('targeted factor penalizes matched wrong keys and fallback origins but not unrelated components', () => {
  const b = baseBrain();
  b.language.features.errorAttribution = true;
  const state = { keys: { high: { wrong: 1 }, noon: { wrong: 2 } }, origins: { reuse: { wrong: 2 } } };
  const opts = { language: b.language, attributionState: state, options: { attributionPenalty: 0.18, attributionOriginPenalty: 0.10, attributionMinFactor: 0.55 } };
  const wrong = attributionFactorFor({ text: 'kora rings high at pale dawn', origins: ['reuse'] }, opts);
  assert.equal(wrong.factor, 0.82);
  assert.deepEqual(wrong.matchedKeys, ['high']);
  assert.equal(wrong.reason, 'wrong-key-attribution');
  const clean = attributionFactorFor({ text: 'kora rings low at pale dawn', origins: ['reuse'] }, opts);
  assert.equal(clean.factor, 0.8, 'no wrong key but traced origin has fallback negative attribution');
  assert.equal(clean.reason, 'origin-attribution');
  const unrelatedOrigin = attributionFactorFor({ text: 'piko bright noon', origins: ['transitions'] }, { ...opts, attributionState: { keys: {}, origins: { reuse: { wrong: 2 } } } });
  assert.equal(unrelatedOrigin.factor, 1);
  assert.equal(unrelatedOrigin.reason, 'no-matching-attribution');
  const cleanUnrelated = attributionFactorFor({ text: 'piko bright glow', origins: ['reuse'] }, { ...opts, attributionState: { keys: { high: { wrong: 1 } }, origins: {} } });
  assert.equal(cleanUnrelated.factor, 1);
  assert.equal(cleanUnrelated.matchedKeyCount, 0);
  const twoKeys = attributionFactorFor({ text: 'piko high noon', origins: ['reuse'] }, opts);
  assert.equal(twoKeys.factor, 0.55, 'bounded floor when multiple wrong keys match');
  assert.equal(twoKeys.matchedKeyCount, 2);
  assert.equal(twoKeys.minFactor, 0.55);
  const off = attributionFactorFor({ text: 'piko high noon', origins: ['reuse'] }, { ...opts, language: { ...b.language, features: { ...b.language.features, errorAttribution: false } } });
  assert.equal(off.factor, 1);
  assert.equal(off.reason, 'feature-off');
  assert.equal(off.active, false);
  const noState = attributionFactorFor({ text: 'piko high noon', origins: ['reuse'] }, { language: b.language, attributionState: null });
  assert.equal(noState.factor, 1);
  assert.equal(noState.reason, 'no-attribution-state');
});

test('negative controls: no-change, no-analysis and no-trace paths produce no reliable attribution', () => {
  const { b } = correctedBrain();
  const before = clone(b._attributionSnapshot());
  const msg2 = b.respond('mira watches', { seed: 2, now: T0 });
  const noChange = b.fixAnswer({ messageId: msg2.id, text: msg2.text, now: T0 });
  assert.equal(noChange.ok, true);
  assert.equal(noChange.changed, false);
  assert.equal(noChange.attribution, undefined);
  assert.deepEqual(b._attributionSnapshot(), before, 'unchanged correction does not mutate attribution');
  const noAnalysis = b._recordErrorAttribution({
    msg: { id: 'm_test', text: 'alpha beta', decisionTrace: { origin: 'reuse', turn: 1 } },
    input: 'alpha', originalText: 'alpha beta', correctedText: 'alpha gamma', analysis: null, now: T0
  });
  assert.equal(noAnalysis.mode, 'learned');
  assert.equal(noAnalysis.applied, false);
  assert.equal(noAnalysis.target, null);
  assert.equal(noAnalysis.reason, 'no-reply-analysis');
  assert.equal(b.attributionState.totals.noReliable, 1);
  const analysisInsert = analyzeCorrection('zumi waits', 'zumi waits calm', { tokenize: t => b.language.tokensWithOffsets(t) });
  const noTraceNoKey = b._recordErrorAttribution({
    msg: { id: 'm_untraced', text: 'zumi waits', replyKind: '' },
    input: 'zumi waits', originalText: 'zumi waits', correctedText: 'zumi waits calm', analysis: analysisInsert, now: T0
  });
  assert.equal(noTraceNoKey.applied, false);
  assert.equal(noTraceNoKey.target, null);
  assert.equal(noTraceNoKey.reason, 'no-wrong-key-or-origin');
  assert.equal(b.attributionState.totals.keyAttributions, 1, 'only the earlier real key attribution remains');
  assert.equal(b.attributionState.totals.originAttributions, 0);
  assert.equal(b.attributionState.totals.noReliable, 2);
  assert.equal(Object.keys(b.attributionState.origins).length, 0);
  const emptySpan = b._recordErrorAttribution({
    msg: { id: 'm_empty', text: 'alpha', decisionTrace: { origin: 'reuse' } },
    input: 'alpha', originalText: 'alpha', correctedText: 'alpha', analysis: { changed: true, spans: [], magnitude: 'minor' }, now: T0
  });
  assert.equal(emptySpan.reason, 'no-changed-span');
  assert.equal(b.attributionState.totals.noReliable, 3);
  assert.equal(b.attributionState.events.length, 1, 'unreliable corrections do not create learned events');
  // Feature-off correction does not mutate attribution state.
  const off = correctedBrain().b;
  const snapBefore = clone(off._attributionSnapshot());
  off.setFeature('errorAttribution', false);
  off.setFeature('crossTurnCredit', false);
  const m3 = off.respond('mira watches', { seed: 3, now: T0 });
  const fix3 = off.fixAnswer({ messageId: m3.id, text: m3.text + ' extra', now: T0 });
  assert.equal(fix3.changed, true);
  assert.equal(fix3.attribution.mode, 'off');
  assert.equal(fix3.attribution.applied, false);
  assert.equal(fix3.attribution.reason, 'feature-off');
  assert.deepEqual(off._attributionSnapshot(), snapBefore);
  assert.equal(off.stats().attribution.mode, 'off');
});

test('attribution state is bounded in events, wrong keys and traced origins', () => {
  const b = new Brain({ seed: 33 });
  // Synthetic real-shaped corrections drive the bounded store directly.
  for (let i = 0; i < 10; i++) {
    const keys = Array.from({ length: 8 }, (_, j) => 'wk' + i + 'x' + j);
    b._recordErrorAttribution({
      msg: { id: 'm_k' + i, text: keys.join(' '), decisionTrace: { origin: 'reuse', strategy: 'reuse', turn: i } },
      input: 'prompt' + i, originalText: keys.join(' '), correctedText: 'clean', now: T0,
      analysis: { changed: true, magnitude: 'minor', spans: [{ type: 'delete', oldKeys: keys, newKeys: [] }] }
    });
  }
  assert.ok(Object.keys(b.attributionState.keys).length <= 64);
  for (let i = 0; i < 20; i++) {
    b._recordErrorAttribution({
      msg: { id: 'm_o' + i, text: 'reply' + i, decisionTrace: { origin: 'origin_' + i, strategy: 'origin_' + i, turn: i } },
      input: 'prompt' + i, originalText: 'reply' + i, correctedText: 'reply' + i + ' plus', now: T0,
      analysis: { changed: true, magnitude: 'minor', spans: [{ type: 'insert', oldKeys: [], newKeys: ['plus'] }] }
    });
  }
  assert.equal(Object.keys(b.attributionState.origins).length, 16);
  assert.equal(b.attributionState.events.length, 24);
  const summary = b.attributionSummary();
  assert.equal(summary.keyCount, 64);
  assert.equal(summary.originCount, 16);
  assert.equal(summary.eventCount, 24);
  assert.deepEqual(summary.bounds, { maxEvents: 24, maxKeys: 64, maxOrigins: 16, penaltyPerKey: 0.18, originPenalty: 0.1, minFactor: 0.55 });
  assert.ok(summary.totals.corrections === 30);
  assert.ok(summary.totals.keyAttributions === 10);
  assert.ok(summary.totals.originAttributions === 20);
  // Recent wrong keys and origins survive pruning at the documented bounds.
  assert.equal(b.attributionState.keys['wk0x0'], undefined);
  assert.ok(b.attributionState.keys['wk9x7']);
  assert.ok(b.attributionState.origins['origin_19']);
  assert.equal(b.attributionState.origins['origin_0'], undefined);
  assert.ok(Object.keys(b.attributionState.origins).length <= 16);
});

test('attribution state round-trips through snapshots, validates, and keeps backward compatibility', () => {
  const { b } = correctedBrain();
  const snap = clone(b.snapshot());
  const restored = Brain.fromSave(clone(snap));
  assert.equal(JSON.stringify(restored._attributionSnapshot()), JSON.stringify(b._attributionSnapshot()));
  assert.deepEqual(restored.attributionSummary(), b.attributionSummary());
  const q1 = Brain.fromSave(clone(snap)); q1.respond('zumi calls', { seed: 3, now: T0 });
  const q2 = Brain.fromSave(clone(snap)); q2.respond('zumi calls', { seed: 3, now: T0 });
  assert.equal(q1.lastDiagnostics.selection.chosenText, q2.lastDiagnostics.selection.chosenText);
  const h1 = q1.lastDiagnostics.candidates.find(c => c.text === 'piko high noon');
  const h2 = q2.lastDiagnostics.candidates.find(c => c.text === 'piko high noon');
  assert.equal(h1.attributionFactor, 0.82);
  assert.equal(h2.attributionFactor, 0.82);
  // Corrupt bounded-state shapes are rejected by save validation.
  const badKeys = clone(snap); badKeys.attribution.keys = ['high'];
  assert.throws(() => Brain.fromSave(badKeys), /Attribution state is invalid/);
  const tooManyEvents = clone(snap);
  tooManyEvents.attribution.events = Array.from({ length: 25 }, (_, i) => clone(snap.attribution.events[0]));
  assert.throws(() => Brain.fromSave(tooManyEvents), /Attribution state is invalid/);
  const badWrong = clone(snap); badWrong.attribution.keys.high.wrong = 0;
  assert.throws(() => Brain.fromSave(badWrong), /Attribution state is invalid/);
  const tooManyOrigins = clone(snap);
  tooManyOrigins.attribution.origins = Object.fromEntries(Array.from({ length: 17 }, (_, i) => ['o' + i, { wrong: 1, lastTurn: 1, lastAt: T0 }]));
  assert.throws(() => Brain.fromSave(tooManyOrigins), /Attribution state is invalid/);
  // Saves from before this feature (no attribution field) still restore cleanly.
  const legacy = clone(snap); delete legacy.attribution;
  const old = Brain.fromSave(legacy);
  assert.equal(old.attributionSummary().eventCount, 0);
  assert.deepEqual(old.attributionState.keys, {});
  old.respond('zumi calls', { seed: 3, now: T0 });
  assert.equal(old.lastDiagnostics.selection.attribution.minFactor, 1);
  // Feature flag off survives a snapshot round trip.
  const off = Brain.fromSave(clone(snap)); off.setFeature('errorAttribution', false);
  const offRestored = Brain.fromSave(clone(off.snapshot()));
  assert.equal(offRestored.stats().features.errorAttribution, false);
  assert.equal(offRestored.attributionSummary().mode, 'off');
});

test('diagnostic exports redact wrong-key strings and keep attribution counts and provenance', () => {
  const { b } = correctedBrain();
  b.respond('zumi calls', { seed: 1, now: T0 });
  const report = buildDiagnosticsReport({
    stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings, chat: b.chat, includeChat: false
  });
  const section = JSON.stringify({
    candidates: report.lastTurn.candidates, turnAttr: report.lastTurn.attribution, statsAttr: report.stats.attribution
  });
  for (const word of ['high', 'kora', 'rings', 'pale', 'dawn', 'piko', 'bright', 'noon', 'mira', 'zumi']) {
    assert.equal(section.includes(word), false, 'diagnostic redaction must not include ' + word);
  }
  const high = report.lastTurn.candidates.find(c => c.attributionWrongKeyCount === 1);
  assert.ok(high, 'candidate reports wrong-key count instead of raw keys');
  assert.equal(Object.prototype.hasOwnProperty.call(high, 'attributionWrongKeys'), false);
  assert.equal(high.attributionFactor, 0.82);
  assert.equal(report.lastTurn.attribution.mode, 'learned');
  assert.equal(report.lastTurn.attribution.keyCount, 1);
  assert.equal(report.lastTurn.attribution.keys[0].wrongKeyLength, 4);
  assert.equal(report.lastTurn.attribution.totals.keyAttributions, 1);
  assert.equal(report.lastTurn.attribution.last.target, 'keys');
  assert.equal(report.lastTurn.attribution.last.wrongKeyCount, 1);
  assert.equal(report.stats.attribution.mode, 'learned');
  assert.equal(report.stats.attribution.eventCount, 1);
  assert.equal(report.stats.attribution.last.docIdCount, 1);
});
