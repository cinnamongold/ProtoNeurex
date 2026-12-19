import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';

// Invented symbols. Confounded observations: kavo, wick and glow co-occur in
// two examples, but minimal pairs change wick->stone (glow->dims) while kavo
// stays fixed, and change kavo->milo with glow unchanged.
function fixture() {
  const b = new Brain({ seed: 29 });
  const rows = [
    ['kavo warms luma with wick at dawn', 'luma glows'],
    ['kavo warms luma with wick at dusk', 'luma glows'],
    ['kavo warms luma with stone at dawn', 'luma dims'],
    ['milo warms luma with wick at dawn', 'luma glows'],
    ['tova warms luma with stone at dusk', 'luma dims'],
    ['tova warms luma with stone at dawn', 'luma dims']
  ];
  rows.forEach(([input, replyText]) => b.teach({ input, replyText, now: T0 }));
  return b;
}

function correlationOnlyFixture() {
  const b = new Brain({ seed: 30 });
  // Inputs differ at two positions, so no minimal contrast pair exists.
  b.teach({ input: 'kavo alpha one', replyText: 'luma glows', now: T0 });
  b.teach({ input: 'kavo beta two', replyText: 'luma glows', now: T0 });
  return b;
}

function sequenceFixture() {
  const b = new Brain({ seed: 31 });
  // kavo appears in earlier inputs; glows appears in later replies; they never
  // occur in the same experience, so only ordered sequence evidence exists.
  b.teach({ input: 'kavo arrives', replyText: 'milo hums', now: T0 });
  b.teach({ input: 'sora waits', replyText: 'milo glows', now: T0 });
  b.teach({ input: 'tavi rests', replyText: 'milo glows', now: T0 });
  return b;
}

test('causal hypotheses separate correlation, sequence and contrast evidence with provenance', () => {
  const b = fixture();
  const s = b.language.causalSummary();
  assert.equal(s.mode, 'causal');
  assert.equal(s.active, true);
  assert.deepEqual(s.bounds, { maxHypotheses: 128, maxDocs: 512, sequenceWindow: 32, causalGain: 0.35 });
  assert.ok(s.hypothesisCount > 0 && s.hypothesisCount <= 128);
  const wick = s.hypotheses.find(h => h.cause === 'wick' && h.effect === 'glows');
  assert.ok(wick);
  assert.equal(wick.status, 'possible-cause');
  assert.equal(wick.evidenceLevel, 'contrast-supported');
  assert.ok(wick.confidence > 0.5 && wick.confidence <= 0.9);
  assert.equal(wick.contrastSupport, 1);
  assert.equal(wick.contrastAgainst, 0);
  assert.equal(wick.correlationSupport, 3);
  assert.ok(wick.sequenceCount >= 2);
  assert.ok(wick.evidence.includes('correlation') && wick.evidence.includes('contrast') && wick.evidence.includes('sequence'));
  assert.ok(wick.docIds.length >= 2 && wick.docIds.every(id => /^exp_/.test(id)));
  assert.ok(wick.contrastPairIdsSupport.length === 1);
  assert.match(wick.id, /^causal_\d+$/);
  const kavo = s.hypotheses.find(h => h.cause === 'kavo' && h.effect === 'glows');
  assert.ok(kavo);
  assert.equal(kavo.status, 'weakened-correlation');
  assert.equal(kavo.evidenceLevel, 'correlational');
  assert.ok(kavo.confidence <= 0.35);
  assert.equal(kavo.contrastSupport, 0);
  assert.ok(kavo.contrastAgainst >= 1);
  assert.ok(kavo.contrastPairIdsAgainst.length >= 1);
  const stone = s.hypotheses.find(h => h.cause === 'stone' && h.effect === 'dims');
  assert.ok(stone);
  assert.equal(stone.status, 'possible-cause');
  assert.ok(stone.confidence <= 0.9);
  assert.equal(b.stats().causal.hypothesisCount, s.hypothesisCount);
});

test('held-out prompt uses contrast-supported effect while correlation-only stays unasserted', () => {
  const b = fixture();
  const input = b.language.keyList('tova warms luma with wick at dusk');
  const p = b.language.causalProfile(input);
  assert.equal(p.mode, 'causal');
  assert.equal(p.active, true);
  assert.equal(p.reason, 'contrast-supported-causal-hypothesis');
  assert.equal(p.causeKey, 'wick');
  assert.equal(p.effectKey, 'glows');
  assert.equal(p.status, 'possible-cause');
  assert.equal(p.evidenceLevel, 'contrast-supported');
  assert.equal(p.applied, true);
  assert.equal(p.correlationOnly, false);
  assert.equal(p.uncertainty, 'moderate');
  assert.ok(p.confidence > 0.5 && p.confidence <= 0.9);
  assert.ok(p.hypotheses.length <= 5);
  const good = b.language.causalCandidate(input, 'luma glows', p);
  assert.equal(good.matched, true);
  assert.equal(good.reason, 'matches-contrast-supported-effect');
  assert.ok(good.factor > 1);
  const bad = b.language.causalCandidate(input, 'luma dims', p);
  assert.equal(bad.matched, false);
  assert.equal(bad.reason, 'lacks-contrast-supported-effect');
  assert.ok(bad.factor < 1 && bad.factor >= 0.7);
  const other = b.language.causalCandidate(input, 'luma sparkles', p);
  assert.equal(other.matched, false);
  assert.ok(other.factor < 1 && other.factor >= 0.7);

  const c = correlationOnlyFixture();
  const cs = c.language.causalSummary();
  const hyp = cs.hypotheses.find(h => h.cause === 'kavo' && h.effect === 'glows');
  assert.ok(hyp);
  assert.equal(hyp.status, 'correlation');
  assert.equal(hyp.evidenceLevel, 'correlational');
  assert.ok(hyp.confidence <= 0.35);
  assert.equal(hyp.contrastSupport, 0);
  assert.equal(hyp.contrastAgainst, 0);
  const cp = c.language.causalProfile(c.language.keyList('kavo alpha one'));
  assert.equal(cp.active, true);
  assert.equal(cp.reason, 'correlation-only-not-asserted');
  assert.equal(cp.status, 'correlation');
  assert.equal(cp.applied, false);
  assert.equal(cp.correlationOnly, true);
  assert.equal(cp.uncertainty, 'high');
  assert.ok(cp.confidence <= 0.35);
  const neutral = c.language.causalCandidate(c.language.keyList('kavo alpha one'), 'luma glows', cp);
  assert.equal(neutral.applied, false);
  assert.equal(neutral.factor, 1);
  assert.equal(neutral.reason, 'correlation-only-not-asserted');
  const r = c.respond('kavo alpha one', { seed: 1, now: T0 });
  assert.equal(r.causal.status, 'correlation');
  assert.equal(r.causal.applied, false);
  assert.ok(r.causal.confidence <= 0.35, 'correlation never raises causal certainty');
});

test('new contrast evidence updates hypotheses from correlation to possible cause', () => {
  const b = new Brain({ seed: 32 });
  b.teach({ input: 'kavo warms luma with wick at dawn', replyText: 'luma glows', now: T0 });
  b.teach({ input: 'kavo warms luma with wick at dusk', replyText: 'luma glows', now: T0 });
  b.teach({ input: 'kavo warms luma with wick at noon', replyText: 'luma glows', now: T0 });
  const input = b.language.keyList('kavo warms luma with wick at dusk');
  let p = b.language.causalProfile(input);
  assert.equal(p.applied, false);
  assert.equal(p.status, 'correlation');
  assert.equal(p.reason, 'correlation-only-not-asserted');
  let wick = b.language.causalSummary().hypotheses.find(h => h.cause === 'wick' && h.effect === 'glows');
  assert.ok(wick);
  assert.equal(wick.status, 'correlation');
  assert.ok(wick.confidence <= 0.35);
  // One controlled contrast changes the material only; the reply changes.
  b.teach({ input: 'kavo warms luma with stone at dawn', replyText: 'luma dims', now: T0 });
  p = b.language.causalProfile(input);
  assert.equal(p.applied, true);
  assert.equal(p.status, 'possible-cause');
  assert.equal(p.effectKey, 'glows');
  assert.equal(p.reason, 'contrast-supported-causal-hypothesis');
  wick = b.language.causalSummary().hypotheses.find(h => h.cause === 'wick' && h.effect === 'glows');
  assert.equal(wick.status, 'possible-cause');
  assert.ok(wick.confidence > 0.5);
  // Actor contrast that leaves the effect unchanged weakens the actor hypothesis.
  b.teach({ input: 'milo warms luma with wick at dawn', replyText: 'luma glows', now: T0 });
  const kavo = b.language.causalSummary().hypotheses.find(h => h.cause === 'kavo' && h.effect === 'glows');
  assert.ok(kavo);
  assert.equal(kavo.status, 'weakened-correlation');
  assert.ok(kavo.contrastAgainst >= 1);
  assert.ok(kavo.confidence <= 0.35);
});

test('sequence-only evidence stays separate from correlation and contrast', () => {
  const b = sequenceFixture();
  const s = b.language.causalSummary();
  assert.ok(s.hypothesisCount > 0);
  const seqHyp = s.hypotheses.find(h => h.cause === 'kavo' && h.effect === 'glows');
  assert.ok(seqHyp);
  assert.equal(seqHyp.status, 'observed-sequence');
  assert.equal(seqHyp.evidenceLevel, 'sequence-only');
  assert.ok(seqHyp.sequenceCount >= 2);
  assert.equal(seqHyp.correlationSupport, 0);
  assert.equal(seqHyp.contrastSupport, 0);
  assert.ok(seqHyp.confidence <= 0.4);
  assert.ok(seqHyp.evidence.includes('sequence'));
  assert.equal(s.hypotheses.some(h => h.status === 'possible-cause'), false);
  for (const h of s.hypotheses) {
    if (h.status === 'correlation' || h.status === 'weakened-correlation') assert.ok(h.confidence <= 0.35);
    if (h.status === 'observed-sequence') assert.ok(h.confidence <= 0.4);
  }
  const p = b.language.causalProfile(b.language.keyList('kavo arrives'));
  assert.equal(p.active, true);
  assert.equal(p.applied, false);
  assert.equal(p.reason, 'sequence-only-not-causal');
  assert.equal(p.status, 'observed-sequence');
  assert.ok(['glows', 'milo'].includes(p.effectKey));
  assert.equal(p.correlationOnly, true);
  const cand = b.language.causalCandidate(b.language.keyList('kavo arrives'), 'milo ' + p.effectKey, p);
  assert.equal(cand.factor, 1);
});

test('real reply path uses contrast-supported effects and ablation changes selection', () => {
  const onCounts = {};
  const offCounts = {};
  for (let seed = 1; seed <= 20; seed++) {
    const on = fixture();
    const rOn = on.respond('tova warms luma with wick at dusk', { seed, now: T0 });
    onCounts[rOn.text] = (onCounts[rOn.text] || 0) + 1;
    if (seed === 1) {
      assert.ok(rOn.causal);
      assert.equal(rOn.causal.causeKey, 'wick');
      assert.equal(rOn.causal.effectKey, 'glows');
      assert.equal(rOn.causal.status, 'possible-cause');
      assert.equal(rOn.causal.applied, true);
      assert.equal(rOn.causal.reason, 'contrast-supported-causal-hypothesis');
      assert.equal(on.lastDiagnostics.causal.applied, true);
      assert.equal(on.lastDiagnostics.causalState.mode, 'causal');
      const good = on.lastDiagnostics.candidates.find(c => c.text === 'luma glows');
      const bad = on.lastDiagnostics.candidates.find(c => c.text === 'luma dims');
      assert.ok(good.causalFactor > 1);
      assert.ok(bad.causalFactor < 1);
      assert.equal(good.causal.reason, 'matches-contrast-supported-effect');
      assert.equal(bad.causal.reason, 'lacks-contrast-supported-effect');
    }
    const off = fixture();
    off.setFeature('causalHypothesisLearning', false);
    const rOff = off.respond('tova warms luma with wick at dusk', { seed, now: T0 });
    offCounts[rOff.text] = (offCounts[rOff.text] || 0) + 1;
    if (seed === 1) {
      assert.equal(rOff.causal, null);
      assert.equal(off.lastDiagnostics.causal.mode, 'off');
      assert.ok(off.lastDiagnostics.candidates.every(c => c.causalFactor === 1 && c.causal.mode === 'off'));
    }
  }
  assert.ok((onCounts['luma glows'] || 0) >= 19, 'causal-on picks the contrast-supported effect');
  assert.ok((offCounts['luma dims'] || 0) >= 1, 'feature-off has no causal correction on the close tie');
  assert.ok((onCounts['luma glows'] || 0) > (offCounts['luma glows'] || 0));
});

test('negative controls: unsupported pairs and unrelated prompts invent no causal hypotheses', () => {
  const single = new Brain({ seed: 33 });
  single.teach({ input: 'kavo alpha beta', replyText: 'luma glows', now: T0 });
  assert.equal(single.language.causalSummary().hypothesisCount, 0);
  const sp = single.language.causalProfile(single.language.keyList('kavo alpha beta'));
  assert.equal(sp.active, false);
  assert.equal(sp.reason, 'no-learned-causal-hypotheses');
  assert.equal(sp.applied, false);
  assert.equal(sp.confidence, 0);
  assert.equal(single.language.causalCandidate(single.language.keyList('kavo alpha beta'), 'luma glows', sp).factor, 1);

  const b = fixture();
  const unrelated = b.language.causalProfile(b.language.keyList('noro sleeps quiet'));
  assert.equal(unrelated.active, false);
  assert.equal(unrelated.reason, 'no-matching-causal-hypotheses');
  assert.equal(b.language.causalCandidate(b.language.keyList('noro sleeps quiet'), 'luma glows', unrelated).factor, 1);
  const r = b.respond('noro sleeps quiet', { seed: 1, now: T0 });
  assert.equal(r.causal, null);

  // Feature off disables summary, profile, candidate factor and message output.
  const off = fixture();
  off.setFeature('causalHypothesisLearning', false);
  assert.equal(off.language.causalSummary().mode, 'off');
  assert.equal(off.language.causalSummary().hypothesisCount, 0);
  const op = off.language.causalProfile(off.language.keyList('tova warms luma with wick at dusk'));
  assert.equal(op.mode, 'off');
  assert.equal(op.active, false);
  assert.equal(op.applied, false);
  assert.equal(op.hypotheses.length, 0);
  assert.equal(off.language.causalCandidate(off.language.keyList('tova warms luma with wick at dusk'), 'luma glows', op).factor, 1);
  const offMsg = off.respond('tova warms luma with wick at dusk', { seed: 1, now: T0 });
  assert.equal(offMsg.causal, null);
  assert.equal(off.stats().causal.mode, 'off');
});

test('causal hypotheses persist across snapshot round trip and keep feature flags', () => {
  const b = fixture();
  b.respond('tova warms luma with wick at dusk', { seed: 2, now: T0 });
  const beforeSummary = clone(b.language.causalSummary());
  const beforeProfile = clone(b.language.causalProfile(b.language.keyList('tova warms luma with wick at dusk')));
  const restored = Brain.fromSave(clone(b.snapshot()));
  assert.deepEqual(restored.language.causalSummary(), beforeSummary);
  assert.deepEqual(restored.language.causalProfile(restored.language.keyList('tova warms luma with wick at dusk')), beforeProfile);
  const r = restored.respond('tova warms luma with wick at dusk', { seed: 2, now: T0 });
  assert.equal(r.causal.causeKey, 'wick');
  assert.equal(r.causal.applied, true);
  b.setFeature('causalHypothesisLearning', false);
  const off = Brain.fromSave(clone(b.snapshot()));
  assert.equal(off.stats().features.causalHypothesisLearning, false);
  assert.equal(off.language.causalSummary().mode, 'off');
  assert.equal(off.language.causalProfile(off.language.keyList('tova warms luma with wick at dusk')).mode, 'off');
});

test('diagnostic exports redact causal text and keep bounded numeric evidence', () => {
  const b = fixture();
  b.respond('tova warms luma with wick at dusk', { seed: 1, now: T0 });
  const s = b.language.causalSummary();
  for (const h of s.hypotheses) {
    if (h.status === 'possible-cause') assert.ok(h.confidence <= 0.9);
    if (h.status === 'correlation' || h.status === 'weakened-correlation') assert.ok(h.confidence <= 0.35);
    if (h.status === 'observed-sequence') assert.ok(h.confidence <= 0.4);
  }
  assert.ok(s.hypotheses.length <= 32);
  const p = b.language.causalProfile(b.language.keyList('tova warms luma with wick at dusk'));
  assert.ok(p.hypotheses.length <= 5);
  const report = buildDiagnosticsReport({ stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings, chat: b.chat, includeChat: false });
  const sections = JSON.stringify({
    causal: report.lastTurn.causal, causalState: report.lastTurn.causalState,
    stats: report.stats.causal, candidates: report.lastTurn.candidates.map(c => c.causal)
  });
  assert.equal(sections.includes('wick'), false);
  assert.equal(sections.includes('glows'), false);
  assert.equal(sections.includes('stone'), false);
  assert.equal(sections.includes('dims'), false);
  assert.equal(sections.includes('luma'), false);
  assert.equal(report.lastTurn.causal.status, 'possible-cause');
  assert.equal(report.lastTurn.causal.applied, true);
  assert.equal(report.lastTurn.causal.top.contrastSupport, 1);
  assert.equal(report.lastTurn.causalState.hypothesisCount, s.hypothesisCount);
  assert.equal(report.stats.causal.hypothesisCount, s.hypothesisCount);
  assert.ok(report.lastTurn.candidates.some(c => c.causal && c.causal.matched === true));
});

test('regression: thin contrast support stays reported but does not reweight candidates or erase guidance', () => {
  const build = withGuidance => {
    const b = new Brain({ seed: 303 });
    const rows = [
      ['lantern north', 'the lantern is bright', '# prefer the word bright'],
      ['lantern south', 'the lantern is dim', ''],
      ['candle north', 'the candle is bright', '# prefer the word bright'],
      ['candle south', 'the candle is dim', '']
    ];
    for (const [input, reply, guide] of rows) b.teach({ input, replyText: withGuidance && guide ? reply + '\n' + guide : reply, now: T0 });
    return b;
  };
  const plain = build(false), guided = build(true);
  const input = plain.language.keyList('torch north');
  const p = plain.language.causalProfile(input);
  assert.equal(p.status, 'possible-cause');
  assert.equal(p.causalSupport, undefined);
  assert.equal(p.correlationSupport, 2);
  assert.equal(p.applied, false);
  assert.equal(p.reason, 'contrast-supported-below-selection-support');
  const cand = plain.language.causalCandidate(input, 'the torch is bright', p);
  assert.equal(cand.factor, 1);
  let changed = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const a = Brain.fromSave(clone(plain.snapshot())); a.chat = []; a.recentOutputs = []; a.setNeuralMode('off');
    const b = Brain.fromSave(clone(guided.snapshot())); b.chat = []; b.recentOutputs = []; b.setNeuralMode('off');
    const ra = a.respond('torch north', { seed, now: T0 });
    const rb = b.respond('torch north', { seed, now: T0 });
    if (ra.text !== rb.text) changed++;
    assert.ok(a.lastDiagnostics.candidates.every(c => c.causalFactor === 1 || c.causalFactorNormalized === 1));
  }
  assert.ok(changed > 0, 'guidance still changes selected replies on some seeds');
});
