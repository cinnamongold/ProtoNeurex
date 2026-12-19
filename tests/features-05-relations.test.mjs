// Feature 05: typed relationship induction.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const ROWS = [
  ['kavo hands ren', 'ren smiles'],
  ['milo hands tavi', 'tavi smiles'],
  ['sora passes luma', 'luma smiles'],
  ['pico passes voss', 'voss smiles']
];

function trained() {
  const b = new Brain({ seed:13 });
  for (const [input, reply] of ROWS) b.teach({ input, replyText: reply });
  return b;
}

function run(brain, prompt, seed = 1) {
  const b = Brain.fromSave(JSON.parse(JSON.stringify(brain.snapshot())));
  b.chat = [];
  b.recentOutputs = [];
  const msg = b.respond(prompt, { seed });
  return { msg, brain: b };
}

test('related examples induce one typed relation with closed anchors, an open object slot and provenance', () => {
  const b = trained();
  const keys = b.language.keyList('kavo passes vemi');
  const summary = b.language.relationSummary(keys);
  assert.equal(summary.mode, 'typed');
  assert.equal(summary.count, 1);
  assert.equal(summary.active.length, 1);
  const rel = summary.active[0];
  assert.match(rel.id, /^rel_/);
  assert.equal(rel.support, 4);
  assert.deepEqual(rel.docIds, ['exp_1', 'exp_2', 'exp_3', 'exp_4']);
  const anchors = Object.fromEntries(rel.anchors.map(a => [a.role, a]));
  assert.ok(anchors.subject.keys.includes('kavo') && anchors.subject.keys.includes('sora'));
  assert.ok(anchors.predicate.keys.includes('hands') && anchors.predicate.keys.includes('passes'));
  assert.equal(rel.slots.length, 1);
  assert.equal(rel.slots[0].role, 'object');
  assert.equal(rel.slots[0].open, true);
  assert.deepEqual(rel.released, [4]);
  assert.ok(rel.replyPattern.trim().endsWith('smiles'));
  assert.equal(b.language.matchRelations(b.language.keyList('kavo passes vemi')).length, 1);
});

test('held-out object filler is answered only when typed relations are on', () => {
  const b = trained();
  let onHit = 0, offHit = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const { msg, brain: rb } = run(b, 'kavo passes vemi', seed);
    if (msg.text === 'vemi smiles') onHit++;
    const cands = rb.lastDiagnostics.candidates || [];
    const rel = cands.find(c => c.relation);
    assert.ok(rel, 'relation candidate reported in diagnostics');
    assert.equal(rel.text, 'vemi smiles');
    assert.equal(rel.relation.id, 'rel_1');
    assert.deepEqual(rel.relation.slots.map(s => s.inputPos), [4]);
    assert.equal(rb.lastDiagnostics.relations.active.length, 1);
  }
  assert.ok(onHit >= 7, `typed relations on: ${onHit}/8`);

  const offBrain = trained();
  offBrain.setFeature('typedRelations', false);
  // Feature 08's latent roles learn the same two-predicate skeleton; disable
  // it in this ablation so the test isolates feature 05's contribution.
  offBrain.setFeature('latentRoles', false);
  for (let seed = 1; seed <= 8; seed++) {
    const { msg, brain: rb } = run(offBrain, 'kavo passes vemi', seed);
    if (msg.text === 'vemi smiles') offHit++;
    assert.equal(rb.lastDiagnostics.relations.mode, 'off');
    assert.equal(rb.lastDiagnostics.relations.count, 0);
    assert.ok((rb.lastDiagnostics.candidates || []).every(c => !c.relation));
  }
  assert.equal(offHit, 0, `typed relations off must not construct the relation reply: ${offHit}/8`);
});

test('negative controls: unknown predicate, reversed roles and unknown subject do not trigger the relation', () => {
  const b = trained();
  for (const prompt of ['kavo ziffs vemi', 'vemi passes kavo', 'luma passes kavo', 'zorp hands ren', 'ren hands kavo']) {
    assert.equal(b.language.matchRelations(b.language.keyList(prompt)).length, 0, prompt);
    const { msg, brain: rb } = run(b, prompt, 2);
    assert.ok(msg && msg.text.length > 0);
    assert.equal(rb.lastDiagnostics.relations.active.length, 0);
    assert.ok((rb.lastDiagnostics.candidates || []).every(c => !c.relation), 'no relation candidate for ' + prompt);
  }
  const unknown = run(b, 'kavo ziffs vemi', 1);
  assert.notEqual(unknown.msg.text, 'vemi smiles');
  const reversed = run(b, 'vemi passes kavo', 1);
  assert.notEqual(reversed.msg.text, 'kavo smiles');
});

test('relations update dynamically as new examples arrive and stay bounded', () => {
  const b = trained();
  const before = b.language.relationSummary(b.language.keyList('kavo passes vemi')).active[0];
  assert.equal(before.support, 4);
  b.teach({ input: 'toki hands vemi', replyText: 'vemi smiles' });
  b.language.ensureRelations();
  const after = b.language.relationSummary(b.language.keyList('toki passes kavo')).active[0];
  assert.equal(after.support, 5);
  assert.ok(after.anchors.find(a => a.role === 'subject').keys.includes('toki'));
  assert.ok(after.docIds.includes(b.language.docs.at(-1).id));
  const { msg, brain: rb } = run(b, 'toki passes kavo', 3);
  assert.equal(msg.text, 'kavo smiles');
  assert.ok(rb.lastDiagnostics.candidates.some(c => c.relation && c.text === 'kavo smiles'));
  assert.ok(b.language.ensureRelations().length <= 24);
  const summary = b.language.relationSummary([]);
  assert.ok(summary.count >= 1 && summary.count <= 24);
});

test('induced relations survive a save round trip and feature off persists', () => {
  const b = trained();
  const keys = b.language.keyList('kavo passes vemi');
  const before = b.language.relationSummary(keys);
  const restored = Brain.fromSave(JSON.parse(JSON.stringify(b.snapshot())));
  assert.deepEqual(restored.language.relationSummary(keys), before);
  removed: {
    restored.setFeature('typedRelations', false);
    const offSnap = JSON.parse(JSON.stringify(restored.snapshot()));
    const off = Brain.fromSave(offSnap);
    assert.equal(off.settings.features.typedRelations, false);
    const offSummary = off.language.relationSummary(keys);
    assert.equal(offSummary.mode, 'off');
    assert.equal(offSummary.count, 0);
    assert.deepEqual(offSummary.active, []);
    off.setFeature('typedRelations', true);
    assert.deepEqual(off.language.relationSummary(keys), before);
  }
});
