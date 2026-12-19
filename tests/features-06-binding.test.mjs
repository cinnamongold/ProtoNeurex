// Feature 06: compositional concept binding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const ROWS = [
  ['kavo sends ren', 'ren greets ren warmly'],
  ['milo sends tavi', 'tavi greets tavi warmly'],
  ['ren greets ren', 'ren bows to ren']
];

function trained() {
  const b = new Brain({ seed: 13 });
  // Isolate binding from feature 38 key prediction.
  b.setFeature('selfSupervisedLearning', false);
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

test('repeated reply references become bound variables with positions, frame provenance and release flags', () => {
  const b = trained();
  const summary = b.language.bindingSummary(b.language.keyList('kavo sends vemi'));
  assert.equal(summary.mode, 'bound');
  assert.ok(summary.multiRefFrames >= 3);
  assert.equal(summary.active.length, 1);
  const active = summary.active[0];
  assert.match(active.experienceId, /^exp_/);
  assert.ok(active.repeatedSlots >= 1);
  const binding = active.bindings[0];
  assert.equal(binding.key, 'ren');
  assert.equal(binding.boundKey, 'vemi');
  assert.equal(binding.released, true);
  assert.deepEqual(binding.replyPositions, [0, 4]);
  assert.deepEqual(binding.inputPositions, [4]);
  const repeatedIn = b.language.bindingSummary(b.language.keyList('kavo greets kavo'));
  const rep = repeatedIn.active.find(a => a.bindings.some(x => x.inputPositions.length > 1));
  assert.ok(rep, 'repeated input variable frame reported');
  const rb = rep.bindings[0];
  assert.equal(rb.key, 'ren');
  assert.equal(rb.boundKey, 'kavo');
  assert.deepEqual(rb.inputPositions, [0, 4]);
  assert.deepEqual(rb.replyPositions, [0, 6]);
  assert.equal(rb.released, true);
});

test('novel filler and consistent repeated variables compose only when binding is on', () => {
  const b = trained();
  let onHit = 0, offHit = 0;
  for (const [prompt, expect] of [['kavo sends vemi', 'vemi greets vemi warmly'], ['kavo greets kavo', 'kavo bows to kavo']]) {
    for (let seed = 1; seed <= 8; seed++) {
      const { msg, brain: rb } = run(b, prompt, seed);
      if (msg.text === expect) onHit++;
      const rel = (rb.lastDiagnostics.candidates || []).find(c => c.bindings && c.bindings.length);
      assert.ok(rel, 'bound candidate reported in diagnostics');
      assert.equal(rel.text, expect);
      assert.ok(rel.bindings.some(x => x.replyPositions.length > 1 || x.inputPositions.length > 1));
      assert.equal(rb.lastDiagnostics.bindings.mode, 'bound');
      assert.ok(rb.lastDiagnostics.bindings.active.length >= 1);
    }
  }
  assert.ok(onHit >= 15, `binding on accuracy: ${onHit}/16`);

  const offBrain = trained();
  offBrain.setFeature('compositionalBinding', false);
  for (const [prompt, expect] of [['kavo sends vemi', 'vemi greets vemi warmly'], ['kavo greets kavo', 'kavo bows to kavo']]) {
    for (let seed = 1; seed <= 8; seed++) {
      const { msg, brain: rb } = run(offBrain, prompt, seed);
      if (msg.text === expect) offHit++;
      assert.equal(rb.lastDiagnostics.bindings.mode, 'off');
      assert.equal(rb.lastDiagnostics.bindings.multiRefFrames, 0);
      assert.ok((rb.lastDiagnostics.candidates || []).every(c => !c.bindings || c.bindings.length === 0));
    }
  }
  assert.equal(offHit, 0, `binding off must not compose repeated references: ${offHit}/16`);
});

test('negative control: inconsistent repeated input keys are rejected instead of guessing one binding', () => {
  const b = trained();
  const keys = b.language.keyList('kavo greets vemi');
  assert.equal(b.language.matchFrames(keys).length, 0);
  const { msg, brain: rb } = run(b, 'kavo greets vemi', 2);
  assert.ok(msg && msg.text.length > 0);
  assert.equal(rb.lastDiagnostics.bindings.active.length, 0);
  assert.ok((rb.lastDiagnostics.candidates || []).every(c => !c.bindings || c.bindings.length === 0));
  assert.notEqual(msg.text, 'kavo bows to kavo');
  assert.notEqual(msg.text, 'vemi bows to vemi');
});

test('swapped roles and novel combinations get distinct bound interpretations', () => {
  const b = new Brain({ seed: 17 });
  b.teach({ input: 'kavo bestows ren', replyText: 'kavo crowns ren and ren thanks kavo' });
  b.teach({ input: 'milo bestows tavi', replyText: 'milo crowns tavi and tavi thanks milo' });
  const forward = 'zuki crowns nora and nora thanks zuki';
  const swapped = 'nora crowns zuki and zuki thanks nora';
  for (let seed = 1; seed <= 8; seed++) {
    const f = run(b, 'zuki bestows nora', seed);
    const s = run(b, 'nora bestows zuki', seed);
    assert.equal(f.msg.text, forward, 'novel combination binds subject and object to their reply roles');
    assert.equal(s.msg.text, swapped, 'swapping input roles swaps the bound reply positions');
    assert.notEqual(f.msg.text, s.msg.text, 'role order is preserved, not averaged as a bag');
    const fc = (f.brain.lastDiagnostics.candidates || []).find(c => c.text === forward && c.bindings && c.bindings.length);
    assert.ok(fc, 'forward bound candidate reported in diagnostics');
    assert.ok(fc.bindings.filter(x => x.replyPositions.length > 1).length >= 2, 'both variables bind repeated reply roles');
    assert.equal(f.brain.lastDiagnostics.bindings.mode, 'bound');
    assert.ok(f.brain.lastDiagnostics.bindings.active.length >= 1);
  }
  const off = Brain.fromSave(JSON.parse(JSON.stringify(b.snapshot())));
  off.setFeature('compositionalBinding', false);
  for (const [prompt, expect] of [['zuki bestows nora', forward], ['nora bestows zuki', swapped]]) {
    const r = run(off, prompt, 3);
    assert.equal(r.brain.lastDiagnostics.bindings.mode, 'off');
    assert.ok((r.brain.lastDiagnostics.candidates || []).every(c => !c.bindings || c.bindings.length === 0));
    assert.ok(!(r.brain.lastDiagnostics.candidates || []).some(c => c.text === expect), 'feature off cannot compose the bound roles');
  }
});

test('binding frames update dynamically as new examples arrive', () => {
  const b = trained();
  const before = b.language.bindingSummary(b.language.keyList('kavo sends vemi')).multiRefFrames;
  const newDoc = b.teach({ input: 'sora sends luma', replyText: 'luma greets luma warmly' });
  const afterSummary = b.language.bindingSummary(b.language.keyList('sora sends kori'));
  assert.ok(afterSummary.multiRefFrames >= before + 1);
  assert.equal(afterSummary.active.length, 1);
  assert.ok(afterSummary.active[0].experienceId);
  const { msg, brain: rb } = run(b, 'sora sends kori', 3);
  assert.equal(msg.text, 'kori greets kori warmly');
  assert.ok(rb.lastDiagnostics.candidates.some(c => c.text === 'kori greets kori warmly' && c.bindings.length > 0));
  assert.ok(rb.lastDiagnostics.bindings.active.length >= 1);
  assert.ok(b.language.bindingSummary([]).multiRefFrames <= b.language.frames.length);
  assert.ok(newDoc !== undefined);
});

test('binding state survives a save round trip and feature off persists', () => {
  const b = trained();
  const keys = b.language.keyList('kavo sends vemi');
  const before = b.language.bindingSummary(keys);
  const restored = Brain.fromSave(JSON.parse(JSON.stringify(b.snapshot())));
  assert.deepEqual(restored.language.bindingSummary(keys), before);
  restored.setFeature('compositionalBinding', false);
  const offSnap = JSON.parse(JSON.stringify(restored.snapshot()));
  const off = Brain.fromSave(offSnap);
  assert.equal(off.settings.features.compositionalBinding, false);
  const offSummary = off.language.bindingSummary(keys);
  assert.equal(offSummary.mode, 'off');
  assert.equal(offSummary.multiRefFrames, 0);
  assert.deepEqual(offSummary.active, []);
  off.setFeature('compositionalBinding', true);
  assert.deepEqual(off.language.bindingSummary(keys), before);
  const { msg, brain: rb } = run(off, 'kavo sends vemi', 2);
  assert.equal(msg.text, 'vemi greets vemi warmly');
  assert.equal(rb.lastDiagnostics.bindings.mode, 'bound');
});
