import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';

// Invented symbols. Four observed actors reliably pair "takes red path" with
// "red light shines warm"; a confirmed but conflicting example exists for one
// actor. The learned pair constraint requires shines/warm.
function fixture() {
  const b = new Brain({ seed: 27 });
  const base = [
    ['kavo takes red path', 'red light shines warm'],
    ['milo takes red path', 'red light shines warm'],
    ['sora takes red path', 'red light shines warm'],
    ['tavi takes red path', 'red light shines warm']
  ];
  for (const [input, replyText] of base) b.teach({ input, replyText, now: T0 });
  for (let i = 0; i < 4; i++) b.teach({ input: 'tova takes red path', replyText: 'red light dims cold', now: T0 });
  return b;
}

// A synthetic two-step constraint chain: alpha+beta requires q; q+gamma
// requires z. A held-out prompt has alpha, beta and gamma but not q.
function chainFixture() {
  const b = new Brain({ seed: 29 });
  const rows = [
    ['kavo alpha beta', 'q'],
    ['milo alpha beta', 'q'],
    ['milo q gamma', 'z'],
    ['sora q gamma', 'z']
  ];
  rows.forEach(([input, replyText]) => b.teach({ input, replyText, now: T0 }));
  return b;
}

test('constraints are mined from repeated input pairs and reply implications with provenance', () => {
  const b = fixture();
  const s = b.language.constraintSummary();
  assert.equal(s.mode, 'constraints');
  assert.equal(s.active, true);
  assert.deepEqual(s.bounds, { maxRules: 512, maxImplications: 512, maxDepth: 4, maxRequired: 12, constraintGain: 0.6 });
  assert.ok(s.ruleCount <= 512);
  assert.ok(s.implicationCount <= 512);
  const rule = s.rules.find(r => r.consequent === 'shines' && r.antecedent.join(' ') === 'path red');
  assert.ok(rule);
  assert.equal(rule.support, 4);
  assert.equal(rule.total, 5);
  assert.equal(rule.confidence, 0.8);
  assert.equal(rule.docIds.length, 4);
  assert.ok(rule.docIds.every(id => /^exp_/.test(id)));
  assert.equal(rule.id, 'cr_' + s.rules.indexOf(rule));
  const imp = s.implications.find(i => i.from === 'shines' && i.to === 'warm');
  assert.ok(imp);
  assert.equal(imp.support, 4);
  assert.equal(imp.total, 4);
  assert.equal(imp.confidence, 1);
  assert.equal(b.stats().constraints.ruleCount, s.ruleCount);
});

test('held-out prompt propagates required keys and marks compatible versus incompatible candidates', () => {
  const b = fixture();
  const input = b.language.keyList('tova takes red path');
  const p = b.language.constraintProfile(input);
  assert.equal(p.mode, 'constraints');
  assert.equal(p.active, true);
  assert.equal(p.reason, 'learned-constraints-propagated');
  assert.equal(p.conflict, false);
  assert.equal(p.decisive, true);
  assert.equal(p.applied, true);
  assert.ok(p.requiredKeys.includes('shines'));
  assert.ok(p.requiredKeys.includes('warm'));
  assert.ok(p.requiredKeys.includes('light'));
  assert.ok(p.matchedRules.some(r => r.antecedent.join(' ') === 'path red' && r.consequent === 'shines' && r.docIds.length === 4));
  const good = b.language.constraintCandidate(input, 'red light shines warm', p);
  assert.equal(good.compatible, true);
  assert.equal(good.reason, 'satisfies-propagated-constraints');
  assert.equal(good.satisfiedCount, good.requiredCount);
  assert.ok(good.factor > 1);
  const bad = b.language.constraintCandidate(input, 'red light dims cold', p);
  assert.equal(bad.compatible, false);
  assert.equal(bad.reason, 'violates-propagated-constraints');
  assert.ok(bad.missingKeys.includes('shines'));
  assert.ok(bad.missingKeys.includes('warm'));
  assert.ok(bad.factor < 1 && bad.factor >= 0.5, 'penalty is bounded and never bans a candidate');
  const partial = b.language.constraintCandidate(input, 'red light shines', p);
  assert.equal(partial.compatible, false);
  assert.ok(partial.missingKeys.includes('warm'));
  assert.ok(partial.factor > bad.factor && partial.factor < 1);
});

test('constraints forward-chain across learned rules on synthetic held-out inputs', () => {
  const b = chainFixture();
  const input = b.language.keyList('tova alpha beta gamma');
  const p = b.language.constraintProfile(input);
  assert.equal(p.active, true);
  assert.equal(p.reason, 'learned-constraints-propagated');
  assert.equal(p.conflict, false);
  assert.deepEqual(p.requiredKeys.sort(), ['q', 'z']);
  const step = p.propagated.find(x => x.to === 'z');
  assert.ok(step);
  assert.equal(step.kind, 'rule');
  assert.deepEqual(step.antecedent.slice().sort(), ['gamma', 'q']);
  assert.deepEqual(step.via, ['q']);
  assert.equal(step.depth, 1);
  assert.equal(step.confidence, 1);
  assert.ok(step.ruleId.startsWith('cr_'));
  const full = b.language.constraintCandidate(input, 'q z', p);
  assert.equal(full.compatible, true);
  assert.ok(full.factor > 1);
  const firstOnly = b.language.constraintCandidate(input, 'q', p);
  assert.equal(firstOnly.compatible, false);
  assert.deepEqual(firstOnly.missingKeys, ['z']);
  assert.ok(firstOnly.factor < 1);
});

test('real reply path uses propagated constraints and ablation changes selection', async () => {
  const onCounts = {};
  const offCounts = {};
  // Non-exact reordered query isolates constraints from exact-taught priority.
  const probe = 'takes red path tova';
  for (let seed = 1; seed <= 20; seed++) {
    const on = fixture();
    const rOn = on.respond(probe, { seed, now: T0 });
    onCounts[rOn.text] = (onCounts[rOn.text] || 0) + 1;
    if (seed === 1) {
      assert.equal(on.lastDiagnostics.constraints.reason, 'learned-constraints-propagated');
      assert.ok(on.lastDiagnostics.constraints.requiredKeys.includes('warm'));
      assert.ok(rOn.constraints);
      assert.deepEqual(rOn.constraints.requiredKeys.slice().sort(), on.lastDiagnostics.constraints.requiredKeys.slice().sort());
      assert.equal(rOn.constraints.conflict, false);
      assert.equal(rOn.constraints.decisive, true);
      const good = on.lastDiagnostics.candidates.find(c => c.text === 'red light shines warm');
      const bad = on.lastDiagnostics.candidates.find(c => c.text === 'red light dims cold');
      assert.ok(good.constraintFactor > 1);
      assert.ok(bad.constraintFactor < 1);
      assert.equal(good.constraints.compatible, true);
      assert.equal(bad.constraints.compatible, false);
    }
    const off = fixture();
    off.setFeature('constraintPropagation', false);
    const rOff = off.respond(probe, { seed, now: T0 });
    offCounts[rOff.text] = (offCounts[rOff.text] || 0) + 1;
    if (seed === 1) {
      assert.equal(rOff.constraints, null);
      assert.equal(off.lastDiagnostics.constraints.mode, 'off');
      assert.ok(off.lastDiagnostics.candidates.every(c => c.constraintFactor === 1 && c.constraints.mode === 'off'));
    }
  }
  assert.ok((onCounts['red light shines warm'] || 0) >= 19, 'constraint-on picks the learned consequence');
  assert.ok((offCounts['red light dims cold'] || 0) >= 1, 'feature-off has no constraint correction on the close tie');
  assert.ok((onCounts['red light shines warm'] || 0) > (offCounts['red light shines warm'] || 0));
});

test('negative controls: weak support, split evidence and unrelated prompts invent no constraints', () => {
  // One example cannot support a constraint.
  const single = new Brain({ seed: 30 });
  single.teach({ input: 'kavo alpha beta', replyText: 'q', now: T0 });
  assert.equal(single.language.constraintSummary().ruleCount, 0);
  const pSingle = single.language.constraintProfile(single.language.keyList('tova alpha beta'));
  assert.equal(pSingle.active, false);
  assert.equal(pSingle.reason, 'no-learned-constraints');
  assert.deepEqual(pSingle.requiredKeys, []);
  assert.equal(pSingle.confidence, 0);
  assert.equal(single.language.constraintCandidate(single.language.keyList('tova alpha beta'), 'q', pSingle).factor, 1);

  // Split outcomes (50/50) stay below the confidence floor and are not rules.
  const split = new Brain({ seed: 31 });
  split.teach({ input: 'kavo alpha beta', replyText: 'q', now: T0 });
  split.teach({ input: 'milo alpha beta', replyText: 'q', now: T0 });
  split.teach({ input: 'sora alpha beta', replyText: 'r', now: T0 });
  split.teach({ input: 'tavi alpha beta', replyText: 'r', now: T0 });
  const splitRules = split.language.constraintSummary().rules.filter(r => r.antecedent.join(' ') === 'alpha beta');
  assert.deepEqual(splitRules, []);
  const pSplit = split.language.constraintProfile(split.language.keyList('tova alpha beta'));
  assert.equal(pSplit.active, false);
  assert.equal(pSplit.reason, 'no-learned-constraints');
  assert.deepEqual(pSplit.requiredKeys, []);

  // Existing learned rules do not apply to a prompt without their antecedent.
  const b = fixture();
  const pUnrelated = b.language.constraintProfile(b.language.keyList('noro hums quiet'));
  assert.equal(pUnrelated.active, false);
  assert.equal(pUnrelated.reason, 'no-matching-constraints');
  assert.equal(b.language.constraintCandidate(b.language.keyList('noro hums quiet'), 'red light shines warm', pUnrelated).factor, 1);
  const r = b.respond('noro hums quiet', { seed: 2, now: T0 });
  assert.equal(r.constraints, null);
});

test('conflicting learned requirements are reported, not enforced', () => {
  const b = new Brain({ seed: 32 });
  // alpha+beta reliably requires warm; alpha+gamma reliably requires cold;
  // warm and cold never co-occur in any learned reply.
  b.teach({ input: 'kavo alpha beta', replyText: 'warm', now: T0 });
  b.teach({ input: 'milo alpha beta', replyText: 'warm', now: T0 });
  b.teach({ input: 'sora alpha gamma', replyText: 'cold', now: T0 });
  b.teach({ input: 'tavi alpha gamma', replyText: 'cold', now: T0 });
  const input = b.language.keyList('tova alpha beta gamma');
  const p = b.language.constraintProfile(input);
  assert.equal(p.active, true);
  assert.equal(p.conflict, true);
  assert.equal(p.decisive, false);
  assert.equal(p.applied, false);
  assert.equal(p.reason, 'conflicting-learned-constraints');
  assert.ok(p.requiredKeys.includes('warm') && p.requiredKeys.includes('cold'));
  assert.equal(p.conflicts.length, 1);
  assert.deepEqual(p.conflicts[0].ruleIds.slice().sort(), ['cr_0', 'cr_1']);
  const c = b.language.constraintCandidate(input, 'warm', p);
  assert.equal(c.factor, 1);
  assert.equal(c.compatible, null);
  assert.equal(c.reason, 'conflicting-learned-constraints');
  // Split evidence alone never produces a rule or a conflict.
  const split = new Brain({ seed: 33 });
  split.teach({ input: 'kavo alpha beta', replyText: 'warm', now: T0 });
  split.teach({ input: 'milo alpha beta', replyText: 'warm', now: T0 });
  split.teach({ input: 'sora alpha beta', replyText: 'cold', now: T0 });
  split.teach({ input: 'tavi alpha beta', replyText: 'cold', now: T0 });
  const ps = split.language.constraintProfile(split.language.keyList('tova alpha beta'));
  assert.equal(ps.active, false);
  assert.equal(ps.conflict, false);
});

test('constraint state persists across snapshot round trip and respects feature flags', () => {
  const b = fixture();
  b.respond('tova takes red path', { seed: 1, now: T0 });
  const beforeSummary = clone(b.language.constraintSummary());
  const beforeProfile = clone(b.language.constraintProfile(b.language.keyList('tova takes red path')));
  const restored = Brain.fromSave(clone(b.snapshot()));
  assert.deepEqual(restored.language.constraintSummary(), beforeSummary);
  assert.deepEqual(restored.language.constraintProfile(restored.language.keyList('tova takes red path')), beforeProfile);
  const r = restored.respond('tova takes red path', { seed: 1, now: T0 });
  assert.ok(r.constraints.requiredKeys.includes('warm'));
  b.setFeature('constraintPropagation', false);
  const off = Brain.fromSave(clone(b.snapshot()));
  assert.equal(off.stats().features.constraintPropagation, false);
  assert.equal(off.language.constraintSummary().mode, 'off');
  assert.equal(off.language.constraintProfile(off.language.keyList('tova takes red path')).mode, 'off');
});

test('constraint profiles are bounded, redacted for export, and preserve numeric evidence only', () => {
  const b = fixture();
  b.respond('tova takes red path', { seed: 1, now: T0 });
  const p = b.language.constraintProfile(b.language.keyList('tova takes red path'));
  assert.ok(p.requiredKeys.length <= 12);
  assert.ok(p.propagated.every(x => x.depth >= 1 && x.depth <= 4));
  assert.ok(p.matchedRules.length <= 12);
  assert.ok(b.language.constraintSummary().ruleCount <= 512);
  assert.ok(b.language.constraintSummary().implicationCount <= 512);
  const report = buildDiagnosticsReport({ stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings, chat: b.chat, includeChat: false });
  const sections = JSON.stringify({ constraints: report.lastTurn.constraints, constraintState: report.lastTurn.constraintState, stats: report.stats.constraints });
  assert.equal(sections.includes('shines'), false);
  assert.equal(sections.includes('dims'), false);
  assert.equal(sections.includes('path'), false);
  assert.equal(sections.includes('shines warm'), false);
  assert.equal(report.lastTurn.constraints.requiredKeyCount, p.requiredKeys.length);
  assert.equal(report.lastTurn.constraints.matchedRuleCount, p.matchedRules.length);
  assert.equal(report.stats.constraints.ruleCount, b.language.constraintSummary().ruleCount);
  assert.ok(report.lastTurn.candidates.some(c => c.constraints && c.constraints.compatible === false));
});

test('regression: incidental pairs in long sentences and phrase compositions are not spurious constraints', () => {
  const b = new Brain({ seed: 17 });
  const rows = [
    ['kavo hears the red gate and the blue bell', 'the red gate creaks and the blue bell rings'],
    ['milo hears the red gate and the blue bell', 'the red gate creaks and the blue bell rings'],
    ['sora hears the blue bell beside the red gate', 'the blue bell rings beside the red gate creaks'],
    ['tavi hears the blue bell beside the red gate', 'the blue bell rings beside the red gate creaks'],
    ['pico carries the gold key', 'the gold key glints'],
    ['nora carries the gold key', 'the gold key glints'],
    ['vemi polishes the gold key', 'the gold key glints'],
    ['zuki polishes the gold key', 'the gold key glints']
  ];
  rows.forEach(([input, replyText]) => b.teach({ input, replyText, now: T0 }));
  const input = b.language.keyList('sora hears the blue bell and the gold key');
  const p = b.language.constraintProfile(input);
  assert.equal(p.active, false);
  assert.equal(p.reason, 'no-matching-constraints');
  assert.deepEqual(p.requiredKeys, []);
  const r = b.respond('sora hears the blue bell and the gold key', { seed: 2, now: T0 });
  assert.equal(r.text, 'the blue bell rings and the gold key glints');
  assert.ok(b.lastDiagnostics.candidates.every(c => c.constraintFactor === 1 || c.constraintFactorNormalized === 1));
});

test('regression: conflicting cue rules cancel instead of hedging an agreement answer', () => {
  const b = new Brain({ seed: 29 });
  const rows = [
    ['kavo brings ren with the old lantern borta', 'ren shines warm'],
    ['milo brings tavi with the old lantern zel', 'tavi shines cool'],
    ['kavo brings luma with the tall lantern zel', 'luma shines cool'],
    ['milo brings tavi with the tall lantern borta', 'tavi shines warm']
  ];
  rows.forEach(([input, replyText]) => b.teach({ input, replyText, now: T0 }));
  const input = b.language.keyList('sora brings luma with the borta lantern zel');
  const p = b.language.constraintProfile(input);
  assert.equal(p.active, false, 'incidental cue pairs in long sentences are not constraints');
  assert.equal(p.decisive, false);
  const r = b.respond('sora brings luma with the borta lantern zel', { seed: 4, now: T0 });
  assert.equal(r.text, 'luma shines cool');
  assert.equal(r.hedged, false);
  assert.equal(r.constraints, null);
  assert.ok(b.lastDiagnostics.candidates.every(c => c.constraintFactor === 1));
});

test('regression: a constraint factor shared by every candidate does not change seeded selection', () => {
  const rows = [
    ['kavo alpha beta', 'q warm'],
    ['milo alpha beta', 'q cool'],
    ['kavo alpha beta', 'q warm'],
    ['milo alpha beta', 'q cool']
  ];
  for (let seed = 1; seed <= 10; seed++) {
    const on = new Brain({ seed: 34 });
    const off = new Brain({ seed: 34 });
    rows.forEach(([input, replyText]) => { on.teach({ input, replyText, now: T0 }); off.teach({ input, replyText, now: T0 }); });
    off.setFeature('constraintPropagation', false);
    const rOn = on.respond('tova alpha beta', { seed, now: T0 });
    const rOff = off.respond('tova alpha beta', { seed, now: T0 });
    assert.equal(rOn.constraints.decisive, true);
    assert.ok(on.lastDiagnostics.candidates.some(c => c.constraintFactor > 1));
    const shared = on.lastDiagnostics.candidates.filter(c => c.constraints && c.constraints.compatible === true);
    assert.ok(shared.length >= 2);
    assert.ok(shared.every(c => c.constraintFactorNormalized === 1), 'shared boost is normalized away');
    assert.equal(rOn.text, rOff.text, 'shared constraint factor must not change seeded choice at seed ' + seed);
  }
});
