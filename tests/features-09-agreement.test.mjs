// Feature 09: agreement and dependency induction.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const ROWS = [
  ['kavo brings ren with the old lantern borta', 'ren shines warm'],
  ['milo brings tavi with the old lantern zel', 'tavi shines cool'],
  ['kavo brings luma with the tall lantern zel', 'luma shines cool'],
  ['milo brings tavi with the tall lantern borta', 'tavi shines warm']
];

const clone = x => JSON.parse(JSON.stringify(x));

function trained(seed = 29) {
  const b = new Brain({ seed });
  for (const [input, replyText] of ROWS) b.teach({ input, replyText });
  return b;
}

function fresh(brain, prompt, seed = 1) {
  const b = Brain.fromSave(clone(brain.snapshot()));
  b.chat = [];
  b.recentOutputs = [];
  const msg = b.respond(prompt, { seed });
  const diag = b.lastDiagnostics;
  return { msg, brain: b, texts: (diag.candidates || []).map(c => c.text), cands: diag.candidates || [], agreements: diag.agreements };
}

function agreementCands(r) {
  return r.cands.filter(c => c.origins.includes('agreement-frame'));
}

test('long-distance dependency is induced from co-variation purity without built-in agreement rules', () => {
  const b = trained();
  b.language.ensureAgreement();
  assert.equal(b.language.agreementFrames.length, 1);
  const f = b.language.agreementFrames[0];
  assert.equal(f.support, 4);
  assert.deepEqual(f.docIds, ['exp_1', 'exp_2', 'exp_3', 'exp_4']);
  assert.equal(f.replyPattern, '* shines <DEP0>');
  assert.equal(f.cueAtEnd, true);
  assert.equal(f.mapped.length, 1);
  assert.equal(f.mapped[0].inputPos, 2);
  assert.equal(f.mapped[0].replyPos, 0);
  assert.deepEqual(f.mapped[0].values.slice().sort(), ['luma', 'ren', 'tavi']);
  assert.equal(f.dependencies.length, 1);
  const d = f.dependencies[0];
  assert.equal(d.inputPos, 7);
  assert.equal(d.replyPos, 2);
  assert.equal(d.purity, 1);
  assert.ok(d.distance >= 4);
  assert.deepEqual({ ...d.valueByCue }, { borta: 'warm', zel: 'cool' });
  assert.deepEqual(d.cueValues.slice().sort(), ['borta', 'zel']);
  assert.equal(d.cueDocIds.borta.length, 2);
  const s = b.language.agreementSummary(b.language.keyList('sora brings luma with the tall lantern borta'));
  assert.equal(s.mode, 'dependencies');
  assert.equal(s.active.length, 1);
  assert.equal(s.active[0].filler.length, 4);
  assert.equal(s.active[0].dependencies[0].value, 'warm');
  assert.equal(s.frames[0].dependencies[0].purity, 1);
});

test('held-out construction with an unseen subject and intervening phrase composes only with the feature on', () => {
  const b = trained();
  const on = fresh(b, 'sora brings luma with the tall lantern borta', 2);
  assert.equal(on.msg.text, 'luma shines warm');
  const ac = agreementCands(on);
  assert.equal(ac.length, 1);
  assert.equal(ac[0].agreement.frameId, 'agr_1');
  assert.equal(ac[0].agreement.support, 4);
  assert.equal(ac[0].agreement.docIds.length, 4);
  assert.equal(ac[0].agreement.dependencies[0].cue, 'borta');
  assert.equal(ac[0].agreement.dependencies[0].value, 'warm');
  assert.equal(ac[0].agreement.filler.length, 4);
  assert.equal(on.agreements.active.length, 1);

  // Longer free intervening phrase still resolves from the final cue position.
  const longer = fresh(b, 'sora brings luma near the long bright lantern borta', 2);
  assert.equal(longer.msg.text, 'luma shines warm');
  assert.equal(longer.agreements.active[0].filler.length, 5);

  // Completely unseen object gets its learned reply shape and cue value.
  const novel = fresh(b, 'sora brings vemi with the tall lantern zel', 2);
  assert.equal(novel.msg.text, 'vemi shines cool');
  assert.ok(agreementCands(novel).some(c => c.text === 'vemi shines cool'));

  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('agreementInduction', false);
  let offHits = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const r = fresh(off, 'sora brings luma with the tall lantern borta', seed);
    assert.equal(agreementCands(r).length, 0, 'feature off creates no agreement candidate');
    assert.equal(r.agreements.mode, 'off');
    assert.equal(r.agreements.active.length, 0);
    if (r.msg.text === 'luma shines warm') offHits++;
  }
  assert.equal(offHits, 0, 'feature off does not choose the agreed reply');
  const offNovel = fresh(off, 'sora brings vemi with the tall lantern zel', 2);
  assert.equal(offNovel.texts.includes('vemi shines cool'), false, 'feature off cannot construct the unseen object reply');
});

test('negative controls: unknown cue, missing cue, wrong marker position and swapped slot are rejected', () => {
  const b = trained();
  const rejected = [
    'sora brings luma with the tall lantern flim',    // unseen cue at the learned position
    'sora brings luma with the tall lantern',         // cue missing
    'sora brings borta with the tall lantern luma',   // cue value in object slot, object word at cue position
    'sora brings luma borta'                         // no intervening phrase
  ];
  for (const prompt of rejected) {
    const r = fresh(b, prompt, 4);
    assert.equal(agreementCands(r).length, 0, 'no agreement candidate for: ' + prompt);
    assert.equal(r.agreements.active.length, 0, 'no active agreement frame for: ' + prompt);
  }
  // A cue word earlier in the filler does not override the learned final-position cue.
  const misleading = fresh(b, 'sora brings luma with the borta lantern zel', 4);
  assert.equal(misleading.msg.text, 'luma shines cool');
  assert.equal(agreementCands(misleading)[0].agreement.dependencies[0].cue, 'zel');
  assert.equal(agreementCands(misleading)[0].agreement.dependencies[0].inputPos, 7);
});

test('dependency state survives save round trips and feature toggle persistence', () => {
  const b = trained();
  const before = b.language.agreementSummary(b.language.keyList('sora brings luma with the tall lantern borta'));
  const restored = Brain.fromSave(clone(b.snapshot()));
  const after = restored.language.agreementSummary(b.language.keyList('sora brings luma with the tall lantern borta'));
  assert.deepEqual(after, before);
  const t1 = fresh(b, 'sora brings luma with the tall lantern borta', 5);
  const t2 = fresh(restored, 'sora brings luma with the tall lantern borta', 5);
  assert.equal(t1.msg.text, t2.msg.text);
  assert.deepEqual(t1.texts, t2.texts);
  assert.deepEqual(t1.cands.find(c => c.agreement), t2.cands.find(c => c.agreement));

  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('agreementInduction', false);
  const reloaded = Brain.fromSave(clone(off.snapshot()));
  assert.equal(reloaded.settings.features.agreementInduction, false);
  assert.equal(reloaded.language.agreementSummary([]).mode, 'off');
  assert.equal(reloaded.language.agreementFrames.length, 0);
});

test('new contrast evidence extends the learned cue table dynamically', () => {
  const b = trained();
  b.teach({ input: 'sora brings ren with the old lantern morn', replyText: 'ren shines warm' });
  b.teach({ input: 'luma brings tavi with the tall lantern morn', replyText: 'tavi shines warm' });
  const s = b.language.agreementSummary(b.language.keyList('sora brings luma with the tall lantern morn'));
  assert.equal(s.active.length, 1);
  assert.equal(s.active[0].support, 6);
  assert.equal(s.active[0].dependencies[0].cue, 'morn');
  assert.equal(s.active[0].dependencies[0].value, 'warm');
  assert.ok(s.frames[0].dependencies[0].cueValues.includes('morn'));
  const r = fresh(b, 'sora brings vemi with the tall lantern morn', 2);
  assert.equal(r.msg.text, 'vemi shines warm');
});
