import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';

// Invented symbols. Baseline knowledge maps two states to learned replies.
function fixture() {
  const b = new Brain({ seed: 28 });
  const rows = [
    ['tavi moves north', 'tavi strides north'],
    ['tavi moves south', 'tavi strides south'],
    ['tavi waits', 'tavi rests quiet'],
    ['milo moves north', 'milo strides north'],
    ['milo moves south', 'milo strides south']
  ];
  rows.forEach(([input, replyText]) => b.teach({ input, replyText, now: T0 }));
  return b;
}

function persistentFingerprint(b) {
  return clone({
    experiences: b.store.snapshot(), tokenizer: b.tokenizer.serialize(), neural: b.neural.snapshot(),
    settings: b.settings, recentOutputs: b.recentOutputs,
    goals: b.language.goalSummary(), subgoals: b.language.subgoalSummary(),
    constraints: b.language.constraintSummary(), beliefs: b.language.beliefSummary ? b.language.beliefSummary() : null
  });
}

test('counterfactual evaluates a temporary replacement in an isolated clone with provenance', () => {
  const b = fixture();
  const before = persistentFingerprint(b);
  const cf = b.counterfactual({
    assumptions: [{ input: 'tavi moves north', replyText: 'tavi leaps north' }],
    prompt: 'tavi moves north', seed: 1, now: T0
  });
  assert.equal(cf.mode, 'counterfactual');
  assert.equal(cf.active, true);
  assert.equal(cf.ok, true);
  assert.equal(cf.reason, 'isolated-assumption-evaluated');
  assert.equal(cf.changed, true);
  assert.equal(cf.persistentUnchanged, true);
  assert.equal(cf.answer.kind, 'generated');
  assert.equal(cf.answer.text, 'tavi leaps north');
  assert.equal(cf.baseline.text, 'tavi strides north');
  assert.equal(cf.assumptionCount, 1);
  assert.equal(cf.assumptions.length, 1);
  assert.equal(cf.assumptions[0].input, 'tavi moves north');
  assert.equal(cf.assumptions[0].replyText, 'tavi leaps north');
  assert.deepEqual(cf.assumptions[0].replacedDocIds, ['exp_1']);
  assert.match(cf.assumptions[0].temporaryDocId, /^exp_/);
  assert.deepEqual(cf.provenance.replacedDocIds, ['exp_1']);
  assert.ok(cf.provenance.temporaryDocIds.includes(cf.assumptions[0].temporaryDocId));
  assert.ok(cf.provenance.counterfactualDocIds.includes(cf.assumptions[0].temporaryDocId));
  assert.ok(cf.provenance.baselineDocIds.includes('exp_1'));
  assert.ok(cf.provenance.counterfactualDocIds.every(id => /^exp_/.test(id)));
  assert.equal(cf.isolation.strategy, 'snapshot-clone');
  assert.equal(cf.isolation.originalStateUntouched, true);
  assert.equal(cf.isolation.replacedCount, 1);
  assert.equal(cf.isolation.temporaryCount, 1);
  assert.equal(cf.isolation.tempStoreRecordCount, b.store.all().length + 1);
  assert.deepEqual(cf.bounds, { maxAssumptions: 4, maxTextLength: 200 });
  assert.match(cf.caveat, /Hypothetical evaluation only/);
  // Original knowledge is identical after evaluation.
  assert.deepEqual(persistentFingerprint(b), before);
  assert.equal(b.store.all().length, 5);
  assert.equal(b.counterfactualSummary().persisted, false);
  assert.deepEqual(b.stats().counterfactual, b.counterfactualSummary());
});

test('explicit cf command answers through the real reply path and never changes established replies', () => {
  const b = fixture();
  const before = persistentFingerprint(b);
  const msg = b.respond('cf: tavi moves south => tavi glides south ; tavi moves south', { seed: 2, now: T0 });
  assert.equal(msg.kind, 'generated');
  assert.equal(msg.subtype, 'counterfactual');
  assert.equal(msg.replyKind, 'counterfactual');
  assert.equal(msg.text, 'tavi glides south');
  assert.equal(msg.seed, 2);
  assert.ok(msg.counterfactual);
  assert.equal(msg.counterfactual.ok, true);
  assert.equal(msg.counterfactual.answer.text, 'tavi glides south');
  assert.equal(msg.counterfactual.baseline.text, 'tavi strides south');
  assert.equal(msg.counterfactual.changed, true);
  assert.equal(msg.counterfactual.persistentUnchanged, true);
  assert.deepEqual(msg.provenance.slice().sort(), msg.counterfactual.provenance.counterfactualDocIds.slice().sort());
  const diag = b.lastDiagnostics;
  assert.equal(diag.status, 'ok');
  assert.equal(diag.counterfactual.ok, true);
  assert.equal(diag.counterfactual.persistentUnchanged, true);
  assert.equal(diag.counterfactualSummary.mode, 'counterfactual');
  // Original replies still come from original knowledge.
  assert.deepEqual(persistentFingerprint(b), before);
  const original = b.respond('tavi moves south', { seed: 2, now: T0 });
  assert.equal(original.kind, 'generated');
  assert.notEqual(original.subtype, 'counterfactual');
  assert.equal(original.text, 'tavi strides south');
  assert.equal(original.counterfactual, undefined);
});

test('temporary assumption does not leak to other inputs and handles multiple assumptions', () => {
  const b = fixture();
  const before = persistentFingerprint(b);
  const cf = b.counterfactual({
    assumptions: [
      { input: 'tavi moves north', replyText: 'tavi leaps north' },
      { input: 'milo waits', replyText: 'milo hums low' }
    ],
    prompt: 'tavi moves north', seed: 3, now: T0
  });
  assert.equal(cf.ok, true);
  assert.equal(cf.assumptionCount, 2);
  assert.equal(cf.assumptions.length, 2);
  assert.deepEqual(cf.assumptions[0].replacedDocIds, ['exp_1']);
  assert.deepEqual(cf.assumptions[1].replacedDocIds, [], 'new temporary assumption is added only in the clone');
  assert.equal(cf.provenance.replacedDocIds.length, 1);
  assert.equal(cf.provenance.temporaryDocIds.length, 2);
  assert.equal(cf.isolation.tempStoreRecordCount, 5 + 1 + 1);
  assert.equal(cf.answer.text, 'tavi leaps north');
  assert.deepEqual(persistentFingerprint(b), before);
  // Held-out sibling input keeps its original learned reply inside the same clone.
  const sibling = b.counterfactual({
    assumptions: [{ input: 'tavi moves north', replyText: 'tavi leaps north' }],
    prompt: 'tavi waits', seed: 1, now: T0
  });
  assert.equal(sibling.baseline.text, 'tavi rests quiet');
  assert.equal(sibling.answer.text, 'tavi rests quiet');
  assert.equal(sibling.changed, false);
  // A new temporary assumption can answer an otherwise unlearned prompt in isolation only.
  const fresh = b.counterfactual({
    assumptions: [{ input: 'zebo warms', replyText: 'zebo glows soft' }],
    prompt: 'zebo warms', seed: 1, now: T0
  });
  assert.equal(fresh.ok, true);
  assert.equal(fresh.answer.text, 'zebo glows soft');
  assert.notEqual(fresh.answer.text, fresh.baseline.text);
  assert.equal(fresh.changed, true);
  assert.deepEqual(persistentFingerprint(b), before);
  assert.equal(b.respond('zebo warms', { seed: 1, now: T0 }).text.includes('zebo glows soft'), false);
});

test('negative controls: bad requests and feature-off do not evaluate or alter state', () => {
  const b = fixture();
  const before = persistentFingerprint(b);
  const offEmpty = new Brain({ seed: 28 });
  const cases = [
    [offEmpty.counterfactual({ assumptions: [{ input: 'a b', replyText: 'c d' }], prompt: '', seed: 1, now: T0 }), 'missing-prompt'],
    [b.counterfactual({ assumptions: [], prompt: 'tavi moves north', seed: 1, now: T0 }), 'no-assumptions'],
    [b.counterfactual({ assumptions: Array.from({ length: 5 }, (_, i) => ({ input: 'x' + i, replyText: 'y' + i })), prompt: 'x0', seed: 1, now: T0 }), 'too-many-assumptions'],
    [b.counterfactual({ assumptions: [{ input: '   ', replyText: 'y' }], prompt: 'tavi moves north', seed: 1, now: T0 }), 'invalid-assumption'],
    [b.counterfactual({ assumptions: [{ input: 'zebo warms', replyText: 'zebo glows' }], prompt: 'x'.repeat(201), seed: 1, now: T0 }), 'prompt-too-long']
  ];
  for (const [res, reason] of cases) {
    assert.equal(res.ok, false);
    assert.equal(res.reason, reason);
    assert.equal(res.persistentUnchanged, true);
    assert.equal(res.changed, false);
  }
  assert.equal(cases[4][0].answer, null);
  assert.equal(cases[4][0].baseline, null);
  assert.equal(cases[4][0].reason, 'prompt-too-long');
  // Feature off: API refuses and the chat command is not treated as a counterfactual.
  const off = fixture();
  const offBefore = persistentFingerprint(off);
  off.setFeature('counterfactualReasoning', false);
  assert.equal(off.counterfactualSummary().mode, 'off');
  assert.equal(off.counterfactualSummary().active, false);
  const no = off.counterfactual({ assumptions: [{ input: 'tavi moves north', replyText: 'tavi leaps north' }], prompt: 'tavi moves north', seed: 1, now: T0 });
  assert.equal(no.mode, 'off');
  assert.equal(no.active, false);
  assert.equal(no.ok, false);
  assert.equal(no.reason, 'feature-off');
  assert.equal(no.answer, null);
  assert.equal(no.baseline, null);
  const cmd = off.respond('cf: tavi moves north => tavi leaps north ; tavi moves north', { seed: 1, now: T0 });
  assert.notEqual(cmd.subtype, 'counterfactual');
  assert.equal(cmd.counterfactual, undefined);
  assert.equal(cmd.text.includes('tavi leaps north'), false);
  assert.equal(JSON.stringify(persistentFingerprint(off).experiences), JSON.stringify(offBefore.experiences));
  assert.equal(JSON.stringify(persistentFingerprint(b)), JSON.stringify(before));
});

test('counterfactual queries persist across snapshot round trip and keep feature flags', () => {
  const b = fixture();
  const snap = clone(b.snapshot());
  const restored = Brain.fromSave(snap);
  const cf = restored.counterfactual({
    assumptions: [{ input: 'tavi moves north', replyText: 'tavi leaps north' }],
    prompt: 'tavi moves north', seed: 1, now: T0
  });
  assert.equal(cf.ok, true);
  assert.equal(cf.answer.text, 'tavi leaps north');
  assert.equal(cf.baseline.text, 'tavi strides north');
  assert.equal(cf.persistentUnchanged, true);
  b.setFeature('counterfactualReasoning', false);
  const off = Brain.fromSave(clone(b.snapshot()));
  assert.equal(off.stats().features.counterfactualReasoning, false);
  assert.equal(off.counterfactual({ assumptions: [{ input: 'tavi moves north', replyText: 'tavi leaps north' }], prompt: 'tavi moves north', seed: 1, now: T0 }).reason, 'feature-off');
  const on = Brain.fromSave(clone(snap));
  assert.equal(on.stats().features.counterfactualReasoning, true);
  assert.equal(on.counterfactualSummary().mode, 'counterfactual');
});

test('diagnostic exports redact hypothetical text while keeping isolation and count evidence', () => {
  const b = fixture();
  b.respond('cf: tavi moves north => tavi leaps north ; tavi moves north', { seed: 1, now: T0 });
  const report = buildDiagnosticsReport({ stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings, chat: b.chat, includeChat: false });
  const cfSection = JSON.stringify({ cf: report.lastTurn.counterfactual, summary: report.lastTurn.counterfactualSummary, stats: report.stats.counterfactual });
  assert.equal(cfSection.includes('tavi'), false);
  assert.equal(cfSection.includes('leaps'), false);
  assert.equal(cfSection.includes('strides'), false);
  assert.equal(cfSection.includes('moves'), false);
  assert.equal(report.lastTurn.counterfactual.ok, true);
  assert.equal(report.lastTurn.counterfactual.changed, true);
  assert.equal(report.lastTurn.counterfactual.persistentUnchanged, true);
  assert.equal(report.lastTurn.counterfactual.answer.textLength, 'tavi leaps north'.length);
  assert.equal(report.lastTurn.counterfactual.baseline.textLength, 'tavi strides north'.length);
  assert.equal(report.lastTurn.counterfactual.provenance.replacedCount, 1);
  assert.equal(report.lastTurn.counterfactual.provenance.temporaryCount, 1);
  assert.equal(report.lastTurn.counterfactual.assumptionCount, 1);
  assert.equal(report.stats.counterfactual.mode, 'counterfactual');
  assert.equal(report.stats.counterfactual.persisted, false);
});

test('honest limits: evaluation is explicit, syntax-bound, bounded and never learns the assumption', () => {
  const b = fixture();
  const before = persistentFingerprint(b);
  const s = b.counterfactualSummary();
  assert.equal(s.invocation, 'explicit-api-or-cf-command');
  assert.equal(s.isolation, 'snapshot-clone');
  assert.equal(s.persisted, false);
  assert.deepEqual(s.bounds, { maxAssumptions: 4, maxTextLength: 200 });
  // Natural wording alone is not detected as a counterfactual request.
  const natural = b.respond('tavi moves north if the sky were green', { seed: 4, now: T0 });
  assert.notEqual(natural.subtype, 'counterfactual');
  assert.equal(natural.counterfactual, undefined);
  // Malformed cf syntax falls back to normal generation, not a partial evaluation.
  const malformed = b.respond('cf: tavi moves north => tavi leaps north', { seed: 4, now: T0 });
  assert.notEqual(malformed.subtype, 'counterfactual');
  assert.equal(malformed.counterfactual, undefined);
  // Evaluation carries learned-answer uncertainty through; no real-world claim is added.
  const afterNormal = persistentFingerprint(b);
  const cf = b.counterfactual({ assumptions: [{ input: 'tavi moves north', replyText: 'tavi leaps north' }], prompt: 'tavi moves north', seed: 1, now: T0 });
  assert.ok(cf.answer.uncertainty && typeof cf.answer.uncertainty.confidence === 'number');
  assert.equal(cf.answer.uncertainty.level === 'low' || cf.answer.uncertainty.level === 'moderate' || cf.answer.uncertainty.level === 'high', true);
  assert.deepEqual(persistentFingerprint(b), afterNormal);
  assert.equal(before.experiences.records.length, afterNormal.experiences.records.length);
  assert.equal(b.chat.some(m => m.role === 'brain' && m.subtype === 'counterfactual' && m.text === 'tavi leaps north'), false);
});

test('feature-off ablation removes counterfactual evaluation while baseline replies stay unchanged', () => {
  const on = fixture();
  const off = fixture();
  off.setFeature('counterfactualReasoning', false);
  const prompt = 'cf: milo moves south => milo drifts south ; milo moves south';
  const rOn = on.respond(prompt, { seed: 5, now: T0 });
  const rOff = off.respond(prompt, { seed: 5, now: T0 });
  assert.equal(rOn.subtype, 'counterfactual');
  assert.equal(rOn.text, 'milo drifts south');
  assert.equal(rOn.counterfactual.changed, true);
  assert.equal(rOn.counterfactual.persistentUnchanged, true);
  assert.notEqual(rOff.subtype, 'counterfactual');
  assert.equal(rOff.counterfactual, undefined);
  assert.equal(rOff.text.includes('milo drifts south'), false);
  assert.equal(on.lastDiagnostics.counterfactualSummary.mode, 'counterfactual');
  assert.equal(off.lastDiagnostics.counterfactualSummary, undefined);
  assert.equal(off.stats().counterfactual.mode, 'off');
  assert.equal(on.stats().counterfactual.active, true);
  assert.equal(on.stats().counterfactual.persisted, false);
  // Both brains answer the plain learned input the same way afterward.
  assert.equal(on.respond('milo moves south', { seed: 5, now: T0 }).text, off.respond('milo moves south', { seed: 5, now: T0 }).text);
});
