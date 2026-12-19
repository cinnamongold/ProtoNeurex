import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { validateSave } from '../src/persistence.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';
import {
  STRATEGY_BOUNDS, emptyStrategyState, recordStrategyOutcome, strategyPerformance,
  strategyCandidateFactor, strategyFamilyOf, strategyFamiliesOf, strategyBucketFor, strategySummary
} from '../src/strategies.js';

const T0 = '2026-01-01T00:00:00.000Z';
// Same content words in a non-exact order: exact/near-exact taught inputs now
// take priority over the learned majority alternative, so reordering isolates
// the strategy-selection policy on the same learned evidence.
const nonExact = prompt => {
  const words = String(prompt).trim().split(/\s+/);
  return words.length > 1 ? [...words.slice(1), words[0]].join(' ') : prompt;
};

function simpleBrain({ off = false } = {}) {
  const b = new Brain({ seed: 35 });
  b.setFeature('strategySelection', !off);
  b.setFeature('constraintPropagation', false);
  b.setFeature('errorAttribution', false);
  b.setFeature('crossTurnCredit', false);
  b.teach({ input: 'mira waits', replyText: 'kora glows', now: T0 });
  return b;
}

function cleanFeatures(b, off = false) {
  b.setFeature('strategySelection', !off);
  b.setFeature('constraintPropagation', false);
  b.setFeature('errorAttribution', false);
  b.setFeature('crossTurnCredit', false);
  return b;
}

const trainFamilies = [
  { actors: ['kavo', 'milo', 'sora', 'pico'], pattern: 'carries wick', alt: 'cobalt shine', prompt: 'tova carries wick', guided: 'amber glow bright', comment: '# prefer amber' },
  { actors: ['dara', 'lumi', 'taro', 'vika'], pattern: 'pels zorp', alt: 'onyx plume', prompt: 'sena pels zorp', guided: 'topaz veil shimmer', comment: '# prefer topaz' },
  { actors: ['bali', 'faro', 'gilo', 'nemi'], pattern: 'lans brik', alt: 'moss silk', prompt: 'rila lans brik', guided: 'cedar warm blush', comment: '# prefer cedar' }
];

const heldFamily = {
  actors: ['fenn', 'lark', 'bree', 'dune'], pattern: 'quil vorn', alt: 'zinc flare',
  prompt: 'juno quil vorn', guided: 'quartz hum calm', comment: '# prefer quartz'
};

function trainWithRealCorrections(off = false) {
  const b = cleanFeatures(new Brain({ seed: 35 }), off);
  for (const f of trainFamilies) {
    for (const a of f.actors) b.teach({ input: a + ' ' + f.pattern, replyText: f.alt, now: T0 });
    b.teach({ input: f.prompt, replyText: f.guided + '\n' + f.comment, now: T0 });
    const m = b.respond(nonExact(f.prompt), { seed: 1, now: T0 });
    assert.ok(m.text === f.guided || m.text === f.alt, 'training reply should be one of the two learned replies');
    assert.equal(m.decisionTrace.strategyFamily, off ? 'other' : 'reuse');
    const corrected = m.text === f.guided ? f.alt : f.guided;
    const fix = b.fixAnswer({ messageId: m.id, text: corrected, now: T0 });
    assert.equal(fix.ok, true);
    assert.equal(fix.changed, true);
  }
  return b;
}

function heldoutClone(base) {
  const h = Brain.fromSave(base.snapshot());
  h.chat = [];
  h.recentOutputs = [];
  h.seq = 1;
  for (const a of heldFamily.actors) h.teach({ input: a + ' ' + heldFamily.pattern, replyText: heldFamily.alt, now: T0 });
  h.teach({ input: heldFamily.prompt, replyText: heldFamily.guided + '\n' + heldFamily.comment, now: T0 });
  return h;
}

test('real corrections record bounded strategy failures with trace family, bucket and performance', () => {
  const b = simpleBrain();
  const m = b.respond('mira waits', { seed: 1, now: T0 });
  assert.equal(m.text, 'kora glows');
  assert.equal(m.decisionTrace.strategyFamily, 'reuse');
  assert.match(m.decisionTrace.strategyBucket, /^nov=.*\|cov=.*\|guide=.*\|ctx=no\|plan=no\|cns=none\|tmp=current\|ent=no$/);
  assert.equal(m.decisionTrace.strategyFactor, 1);
  assert.equal(b.strategyState.events.length, 0);
  const fix = b.fixAnswer({ messageId: m.id, text: 'kora falls', now: T0 });
  assert.equal(fix.ok, true);
  assert.equal(fix.changed, true);
  const s = fix.strategy;
  assert.equal(s.mode, 'learned');
  assert.equal(s.applied, true);
  assert.equal(s.reason, 'failure-recorded');
  assert.equal(s.source, 'correction');
  assert.equal(s.family, 'reuse');
  assert.equal(s.bucket, m.decisionTrace.strategyBucket);
  assert.equal(s.outcome, 'failure');
  assert.equal(s.messageId, m.id);
  assert.equal(s.previousFailure, 0);
  assert.equal(s.totalFailure, 1);
  assert.equal(s.bounds.minFactor, STRATEGY_BOUNDS.minFactor);
  const bucket = b.strategyState.contexts[s.bucket];
  assert.equal(bucket.strategies.reuse.failure, 1);
  assert.equal(bucket.strategies.reuse.success, 0);
  assert.equal(b.strategyState.global.reuse.failure, 1);
  assert.deepEqual(b.strategyState.totals, { corrections: 1, confirmations: 0, successes: 0, failures: 1, noReliable: 0 });
  const perf = strategyPerformance(b.strategyState, { family: 'reuse', bucket: s.bucket });
  assert.equal(perf.factor, 0.7222);
  assert.equal(perf.reliability, 0.2222);
  assert.equal(perf.confidence, 0.3333);
  assert.equal(perf.uncertainty, 'high');
  assert.equal(perf.source, 'bucket+global');
  assert.equal(perf.evidenceCount, 1);
  const summary = b.strategySelectionSummary();
  assert.equal(summary.eventCount, 1);
  assert.equal(summary.contextCount, 1);
  assert.equal(summary.familyCount, 1);
  assert.equal(summary.last.outcome, 'failure');
  assert.equal(b.lastDiagnostics.strategySelection.totals.failures, 1);
});

test('held-out task families improve under the learned policy versus the fixed feature-off policy', () => {
  const offBase = trainWithRealCorrections(true);
  assert.equal(offBase.strategyState.events.length, 0);
  const off = heldoutClone(offBase);
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const offCounts = { target: 0, guided: 0, other: 0 };
  for (const seed of seeds) {
    const m = off.respond(nonExact(heldFamily.prompt), { seed, now: T0 });
    if (m.text === heldFamily.alt) offCounts.target++;
    else if (m.text === heldFamily.guided) offCounts.guided++;
    else offCounts.other++;
  }
  const onBase = trainWithRealCorrections(false);
  assert.equal(onBase.strategyState.global.reuse.failure, 3);
  assert.equal(onBase.strategyState.global.reuse.success, 0);
  const on = heldoutClone(onBase);
  const onCounts = { target: 0, guided: 0, other: 0 };
  let firstCandidates = null;
  for (const seed of seeds) {
    const m = on.respond(nonExact(heldFamily.prompt), { seed, now: T0 });
    if (m.text === heldFamily.alt) onCounts.target++;
    else if (m.text === heldFamily.guided) onCounts.guided++;
    else onCounts.other++;
    if (seed === 1) firstCandidates = on.lastDiagnostics.candidates.slice();
  }
  assert.ok(onCounts.target > offCounts.target, `learned policy should choose the safer alternative more often: on=${JSON.stringify(onCounts)} off=${JSON.stringify(offCounts)}`);
  assert.ok(onCounts.target >= 10, 'learned policy should select the alternative on most fixed seeds');
  const guidedOn = firstCandidates.find(c => c.text === heldFamily.guided);
  assert.equal(guidedOn.strategyFamily, 'reuse');
  assert.equal(guidedOn.strategyFactor, 0.7);
  assert.equal(guidedOn.strategySource, 'bucket+global');
  assert.equal(guidedOn.strategyUncertainty, 'high');
  const alternativeOn = firstCandidates.find(c => c.text === heldFamily.alt);
  assert.equal(alternativeOn.strategySelectedFamily, 'composition');
  assert.equal(alternativeOn.strategyFactor, 1);
  assert.ok(alternativeOn.final > guidedOn.final, 'penalized reuse candidate should drop below the composition alternative');
  const offClone = heldoutClone(offBase);
  offClone.respond(nonExact(heldFamily.prompt), { seed: 1, now: T0 });
  const guidedOff = offClone.lastDiagnostics.candidates.find(c => c.text === heldFamily.guided);
  assert.equal(guidedOff.strategyFactor, 1);
  assert.equal(guidedOff.strategySelectedFamily, 'other');
  assert.equal(offClone.strategyState.events.length, 0);
});

test('bucket-to-global smoothing, neutral fallback, bounds and clamping stay well-defined', () => {
  const bucketA = strategyBucketFor({ novelty: 'novel', coverage: 'partial', guidance: 'weak', context: false, plan: false, constraint: 'none', temporal: 'current', entity: false });
  const bucketB = strategyBucketFor({ novelty: 'known', coverage: 'full', guidance: 'none', context: true, plan: true, constraint: 'matched', temporal: 'historical', entity: true });
  assert.match(bucketA, /nov=novel\|cov=partial\|guide=weak\|ctx=no\|plan=no\|cns=none\|tmp=current\|ent=no/);
  assert.match(bucketB, /nov=known\|cov=full\|guide=none\|ctx=yes\|plan=yes\|cns=matched\|tmp=historical\|ent=yes/);
  let state = emptyStrategyState();
  assert.equal(strategyPerformance(state, { family: 'reuse', bucket: bucketA }).factor, 1);
  assert.equal(strategyPerformance(state, { family: 'reuse', bucket: bucketA }).source, 'prior');
  state = recordStrategyOutcome(state, { family: 'reuse', bucket: bucketA, outcome: 'failure', source: 'correction', turn: 2, at: T0 });
  const inBucket = strategyPerformance(state, { family: 'reuse', bucket: bucketA });
  assert.equal(inBucket.factor, 0.7222);
  assert.equal(inBucket.source, 'bucket+global');
  const novelBucket = strategyPerformance(state, { family: 'reuse', bucket: bucketB });
  assert.equal(novelBucket.factor, 0.8333);
  assert.equal(novelBucket.source, 'global');
  assert.equal(novelBucket.bucketSuccess, 0);
  assert.equal(novelBucket.bucketFailure, 0);
  assert.equal(novelBucket.globalFailure, 1);
  state = recordStrategyOutcome(state, { family: 'reuse', bucket: bucketB, outcome: 'success', source: 'confirmation', turn: 3, at: T0 });
  const afterPositive = strategyPerformance(state, { family: 'reuse', bucket: bucketB });
  assert.equal(afterPositive.factor, 1.1667);
  assert.equal(afterPositive.source, 'bucket+global');
  assert.equal(strategyPerformance(state, { family: 'reuse', bucket: strategyBucketFor({}) }).factor, 1);
  assert.equal(strategyPerformance(state, { family: 'composition', bucket: bucketA }).factor, 1);
  const pure = strategyCandidateFactor({ kind: 'reuse', origins: ['reuse'] }, { state, bucket: bucketA });
  assert.equal(pure.factor, 0.8333);
  const merged = strategyCandidateFactor({ kind: 'reuse', origins: ['reuse', 'splice'] }, { state, bucket: bucketA });
  assert.equal(merged.factor, 1);
  assert.equal(merged.selectedFamily, 'composition');
  assert.deepEqual(strategyFamiliesOf({ origins: ['template', 'transitions'] }), ['structural-analogy', 'generative-chain']);
  assert.equal(strategyFamilyOf({ kind: 'correction-rule' }), 'correction-edit');
  assert.equal(strategyFamilyOf({ kind: 'temporal' }), 'temporal-recall');
  assert.equal(strategyFamilyOf({ kind: 'unknown-route' }), 'other');
  // Bounds: many failures clamp to the floor, many successes clamp to the ceiling.
  let low = emptyStrategyState();
  for (let i = 0; i < 30; i++) low = recordStrategyOutcome(low, { family: 'reuse', bucket: 'b' + i, outcome: 'failure', source: 'correction', turn: i });
  assert.ok(Object.keys(low.contexts).length <= STRATEGY_BOUNDS.maxContexts);
  assert.ok(low.events.length <= STRATEGY_BOUNDS.maxEvents);
  assert.equal(strategyPerformance(low, { family: 'reuse', bucket: 'b0' }).factor, 0.7);
  let high = emptyStrategyState();
  for (let i = 0; i < 20; i++) high = recordStrategyOutcome(high, { family: 'composition', bucket: bucketA, outcome: 'success', source: 'confirmation', turn: i });
  assert.equal(strategyPerformance(high, { family: 'composition', bucket: bucketA }).factor, 1.3);
  let many = emptyStrategyState();
  for (let i = 0; i < 20; i++) many = recordStrategyOutcome(many, { family: 'fam' + i, bucket: bucketA, outcome: 'failure', source: 'correction', turn: i });
  assert.ok(Object.keys(many.global).length <= STRATEGY_BOUNDS.maxFamilies);
  assert.ok(Object.keys(many.contexts[bucketA].strategies).length <= STRATEGY_BOUNDS.maxFamilies);
  const invalid = recordStrategyOutcome(emptyStrategyState(), { family: null, bucket: null, outcome: 'bogus' });
  assert.equal(invalid.totals.noReliable, 1);
  assert.equal(invalid.last.applied, false);
  assert.equal(invalid.last.reason, 'invalid-strategy-outcome');
  const summary = strategySummary(many);
  assert.equal(summary.familyCount, STRATEGY_BOUNDS.maxFamilies);
  assert.ok(summary.families.length <= 12);
});

test('negative controls: off mode, missing trace, mismatched confirmation and unrelated families stay neutral', () => {
  const off = simpleBrain({ off: true });
  const m = off.respond('mira waits', { seed: 1, now: T0 });
  assert.equal(m.text, 'kora glows');
  const fix = off.fixAnswer({ messageId: m.id, text: 'kora falls', now: T0 });
  assert.equal(fix.ok, true);
  assert.equal(fix.strategy.mode, 'off');
  assert.equal(fix.strategy.active, false);
  assert.equal(fix.strategy.applied, false);
  assert.equal(fix.strategy.reason, 'feature-off');
  assert.equal(off.strategyState.events.length, 0);
  assert.equal(off.strategySelectionSummary().mode, 'off');
  assert.equal(off.strategySelectionSummary().active, false);
  const beforeSnapshot = JSON.stringify(off.strategyState);
  const taughtOff = off.teach({ input: 'ziro waits', replyText: 'kora falls', now: T0 });
  assert.equal(taughtOff.strategy.mode, 'off');
  assert.equal(taughtOff.strategy.reason, 'feature-off');
  assert.equal(JSON.stringify(off.strategyState), beforeSnapshot);

  const b = simpleBrain();
  const before = JSON.stringify(b.strategyState);
  const noTrace = b._recordStrategyOutcome({ msg: { id: 'missing_trace' }, outcome: 'failure', source: 'correction', now: T0 });
  assert.equal(noTrace.mode, 'learned');
  assert.equal(noTrace.applied, false);
  assert.equal(noTrace.reason, 'no-decision-strategy-trace');
  assert.equal(b.strategyState.totals.noReliable, 1);
  assert.equal(Object.keys(b.strategyState.global).length, 0);
  assert.equal(Object.keys(b.strategyState.contexts).length, 0);
  assert.notEqual(JSON.stringify(b.strategyState), before);

  const b2 = simpleBrain();
  const gen = b2.respond('mira waits', { seed: 1, now: T0 });
  assert.ok(gen.decisionTrace.strategyFamily);
  const untouched = JSON.stringify(b2.strategyState);
  const mismatched = b2.teach({ input: 'different prompt', replyText: 'different reply', now: T0 });
  assert.equal(mismatched.strategy.mode, 'learned');
  assert.equal(mismatched.strategy.active, true);
  assert.equal(mismatched.strategy.applied, false);
  assert.equal(mismatched.strategy.reason, 'no-matching-generated-decision');
  assert.equal(JSON.stringify(b2.strategyState), untouched);
  const wrongReply = b2.teach({ input: 'mira waits', replyText: 'other reply', now: T0 });
  assert.equal(wrongReply.strategy.applied, false);
  assert.equal(wrongReply.strategy.reason, 'no-matching-generated-decision');
  assert.equal(JSON.stringify(b2.strategyState), untouched);
  // A failure in one bucket/family does not change another bucket/family factor.
  const neutral = strategyPerformance(emptyStrategyState(), { family: 'reuse', bucket: 'nov=known|cov=full' });
  assert.equal(neutral.factor, 1);
  assert.equal(neutral.uncertainty, 'none');
  assert.equal(neutral.confidence, 0);
});

test('real confirmations record strategy successes and boost the same strategy family on later turns', () => {
  const b = simpleBrain();
  const m = b.respond('mira waits', { seed: 1, now: T0 });
  assert.equal(m.text, 'kora glows');
  assert.equal(m.decisionTrace.strategyFamily, 'reuse');
  assert.equal(b.strategyState.events.length, 0);
  const taught = b.teach({ input: 'mira waits', replyText: 'kora glows', now: T0 });
  assert.equal(taught.ok, true);
  assert.equal(taught.strategy.mode, 'learned');
  assert.equal(taught.strategy.applied, true);
  assert.equal(taught.strategy.reason, 'success-recorded');
  assert.equal(taught.strategy.source, 'confirmation');
  assert.equal(taught.strategy.family, 'reuse');
  assert.equal(taught.strategy.outcome, 'success');
  assert.equal(taught.strategy.messageId, m.id);
  assert.equal(taught.strategy.bucket, m.decisionTrace.strategyBucket);
  assert.equal(taught.strategy.totalSuccess, 1);
  assert.equal(b.strategyState.global.reuse.success, 1);
  assert.equal(b.strategyState.global.reuse.failure, 0);
  assert.equal(b.strategyState.contexts[taught.strategy.bucket].strategies.reuse.success, 1);
  assert.deepEqual(b.strategyState.totals, { corrections: 0, confirmations: 1, successes: 1, failures: 0, noReliable: 0 });
  assert.equal(b.lastDiagnostics.strategySelection.totals.confirmations, 1);
  const perf = strategyPerformance(b.strategyState, { family: 'reuse', bucket: 'some-other-bucket' });
  assert.equal(perf.factor, 1.1667);
  assert.equal(perf.source, 'global');
  const next = b.respond('mira waits', { seed: 1, now: T0 });
  assert.equal(next.decisionTrace.strategyFamily, 'reuse');
  assert.equal(next.decisionTrace.strategyFactor, 1.1667);
  const cand = b.lastDiagnostics.candidates.find(c => c.text.includes('kora'));
  assert.equal(cand.strategyFactor, 1.1667);
  assert.equal(cand.strategyReason, 'learned-strategy-boost');
  assert.equal(cand.strategySource, 'global');
  assert.equal(cand.strategyUncertainty, 'high');
});

test('strategy state round-trips through snapshots, validates corrupt saves and migrates missing fields', () => {
  const base = trainWithRealCorrections(false);
  const h = heldoutClone(base);
  const m = h.respond(heldFamily.prompt, { seed: 1, now: T0 });
  assert.ok(m.text === heldFamily.alt || m.text === heldFamily.guided);
  const confirmed = h.teach({ input: heldFamily.prompt, replyText: m.text, now: T0 });
  assert.equal(confirmed.strategy.applied, true);
  assert.equal(confirmed.strategy.outcome, 'success');
  const snap = h.snapshot();
  const restored = Brain.fromSave(JSON.parse(JSON.stringify(snap)));
  assert.deepEqual(restored.snapshot().strategySelection, snap.strategySelection);
  assert.deepEqual(restored.strategySelectionSummary(), h.strategySelectionSummary());
  assert.equal(restored.strategySelectionSummary().eventCount, 4);
  assert.equal(restored.strategyState.global.reuse.failure, 3);
  assert.equal(restored.strategyState.global.reuse.success, 1);
  const future = restored.respond(heldFamily.prompt, { seed: 1, now: T0 });
  assert.equal(future.decisionTrace.strategyFamily, 'reuse');
  assert.ok(future.decisionTrace.strategyFactor >= STRATEGY_BOUNDS.minFactor && future.decisionTrace.strategyFactor <= STRATEGY_BOUNDS.maxFactor);
  restored.chat = [];
  restored.recentOutputs = [];
  restored.seq = 1;
  const replay = restored.respond(heldFamily.prompt, { seed: 1, now: T0 });
  assert.equal(replay.decisionTrace.strategyFamily, 'reuse');
  assert.ok(replay.decisionTrace.strategyFactor >= STRATEGY_BOUNDS.minFactor && replay.decisionTrace.strategyFactor <= STRATEGY_BOUNDS.maxFactor);
  const perf = strategyPerformance(restored.strategyState, { family: 'reuse', bucket: restored.strategyState.events[0].bucket });
  assert.ok(perf.factor < 1, 'restored learned state still discounts the corrected reuse family');
  const saved = JSON.parse(JSON.stringify(snap));
  const clean = JSON.parse(JSON.stringify(saved));
  delete clean.strategySelection;
  assert.equal(validateSave(clean).ok, true);
  const old = Brain.fromSave(clean);
  assert.equal(old.strategySelectionSummary().eventCount, 0);
  assert.equal(old.strategyState.global.reuse, undefined);
  const bad = [
    s => { s.strategySelection.contexts = []; },
    s => { s.strategySelection.events = new Array(25).fill({ mode: 'learned', reason: 'x', confidence: 1 }); },
    s => { s.strategySelection.totals.failures = -1; },
    s => { s.strategySelection.global.reuse.failure = -1; },
    s => { s.strategySelection.global['x'.repeat(50)] = { success: 0, failure: 1 }; },
    s => { s.strategySelection.contexts = Object.fromEntries(Array.from({ length: 33 }, (_, i) => ['bucket' + i, { strategies: { reuse: { success: 0, failure: 1 } } }])); },
    s => { s.strategySelection.last = { mode: 'learned', reason: 'x', confidence: 'bad' }; },
    s => { s.strategySelection.last = { mode: 'learned', reason: 'x', outcome: 'maybe', confidence: 1 }; }
  ];
  for (const corrupt of bad) {
    const s = JSON.parse(JSON.stringify(saved));
    corrupt(s);
    const check = validateSave(s);
    assert.equal(check.ok, false);
    assert.match(check.error, /Strategy selection/);
  }
});

test('diagnostic exports redact raw text and keep strategy factors, outcomes and counts', () => {
  const base = trainWithRealCorrections(false);
  const h = heldoutClone(base);
  h.respond(heldFamily.prompt, { seed: 1, now: T0 });
  const report = buildDiagnosticsReport({
    stats: h.stats(), lastDiagnostics: h.lastDiagnostics, settings: h.settings, chat: h.chat, includeChat: false
  });
  const section = JSON.stringify({
    candidates: report.lastTurn.candidates, turnStrategy: report.lastTurn.strategySelection,
    statsStrategy: report.stats.strategySelection, selection: report.lastTurn.selection
  });
  for (const word of ['kavo', 'tova', 'amber', 'cobalt', 'quartz', 'zinc', 'fenn', 'juno', 'quil', 'vorn']) {
    assert.equal(section.includes(word), false, 'strategy diagnostics must not include raw word ' + word);
  }
  const penalized = report.lastTurn.candidates.find(c => c.strategyFactor < 1);
  assert.ok(penalized, 'candidate reports the discounted learned strategy');
  assert.equal(penalized.strategyFactor, 0.7);
  assert.equal(penalized.strategyReason, 'learned-strategy-discount');
  assert.equal(penalized.strategySource, 'bucket+global');
  assert.equal(penalized.strategySelectedFamily, 'reuse');
  assert.equal(typeof penalized.strategyBucket, 'string');
  assert.equal(typeof penalized.strategyReliability, 'number');
  assert.equal(typeof penalized.strategyConfidence, 'number');
  assert.equal(report.lastTurn.selection.chosenText.redacted, true);
  const ts = report.lastTurn.strategySelection;
  assert.equal(ts.mode, 'learned');
  assert.equal(ts.eventCount, 3);
  assert.equal(ts.totals.failures, 3);
  assert.equal(ts.totals.corrections, 3);
  assert.equal(ts.families[0].family, 'reuse');
  assert.equal(ts.families[0].failure, 3);
  assert.equal(ts.last.outcome, 'failure');
  assert.equal(ts.last.source, 'correction');
  assert.equal(ts.last.applied, true);
  assert.equal(typeof report.lastTurn.selection.strategy.bucket, 'string');
  const ss = report.stats.strategySelection;
  assert.equal(ss.families[0].failure, 3);
  assert.equal(ss.contexts.length >= 1, true);
});

test('strategy state stores provenance and generic labels only, never raw dialogue text', () => {
  const b = trainWithRealCorrections(false);
  const serialized = JSON.stringify(b.strategyState);
  for (const word of ['kavo', 'milo', 'tova', 'amber', 'cobalt', 'glow', 'shine', 'wick', 'pels', 'zorp', 'lans', 'brik', 'quartz', 'zinc']) {
    assert.equal(serialized.includes(word), false, 'strategy state must not store raw word ' + word);
  }
  assert.ok(serialized.includes('"family":"reuse"'));
  assert.ok(serialized.includes('"source":"correction"'));
  assert.ok(serialized.includes('"messageId"'));
  assert.ok(serialized.includes('"outcome":"failure"'));
  assert.ok(serialized.includes('"bucket":"nov='));
  const summary = b.strategySelectionSummary();
  assert.equal(summary.last.previousFailure, 2);
  assert.equal(summary.last.totalFailure, 3);
  assert.equal(summary.contexts.length >= 1, true);
  assert.equal(summary.contexts.every(c => c.strategies.every(s => typeof s.family === 'string')), true);
  assert.equal(b.strategyState.events.every(e => e.source === 'correction' && e.outcome === 'failure' && e.confidence === 1), true);
  // Generic route mapping covers every generation family without task words.
  assert.equal(strategyFamilyOf({ origins: ['reuse'] }), 'reuse');
  assert.equal(strategyFamilyOf({ origins: ['splice'] }), 'composition');
  assert.equal(strategyFamilyOf({ origins: ['phrase-frame'] }), 'composition');
  assert.equal(strategyFamilyOf({ origins: ['template'] }), 'structural-analogy');
  assert.equal(strategyFamilyOf({ origins: ['analogical-map'] }), 'structural-analogy');
  assert.equal(strategyFamilyOf({ origins: ['transitions'] }), 'generative-chain');
  assert.equal(strategyFamilyOf({ origins: ['edited'] }), 'correction-edit');
  assert.equal(strategyFamilyOf({ origins: ['temporal'] }), 'temporal-recall');
  assert.deepEqual(strategyFamiliesOf({ kind: 'reuse', origins: ['reuse', 'splice', 'transitions'] }), ['reuse', 'composition', 'generative-chain']);
});
