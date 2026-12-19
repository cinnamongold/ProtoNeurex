// Feature 04: concept abstraction over distributional concept vectors.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const SINGERS = ['ren', 'tavi', 'luma'];
const OBJECTS = ['zenn', 'voss', 'kril'];

function fixtureRows() {
  const rows = [
    ['kavo brings ren', 'ren sings softly'],
    ['milo brings tavi', 'tavi sings softly'],
    ['pico brings ren', 'ren sings softly'],
    ['sora meets luma', 'luma sings softly'],
    ['kavo brings zenn', 'zenn rests quietly'],
    ['pico brings voss', 'voss rests quietly'],
    ['sora meets kril', 'kril rests quietly']
  ];
  for (const x of SINGERS) {
    rows.push(['choir sings ' + x, x + ' sings melod softly']);
    rows.push(['choir sings ' + x, x + ' hums melod softly']);
  }
  for (const x of OBJECTS) {
    rows.push(['quarry shapes ' + x, x + ' rests granit quietly']);
    rows.push(['quarry shapes ' + x, x + ' stacks granit quietly']);
  }
  // Filler experiences dilute the shared frame words without creating a
  // competing "kavo brings *" pattern.
  for (let i = 0; i < 8; i++) {
    rows.push(['kavo wanders grom' + i, 'grom' + i + ' waits here']);
    rows.push(['glim brings darp' + i, 'darp' + i + ' waits there']);
  }
  return rows;
}

const ROWS = fixtureRows();

function trained() {
  const b = new Brain({ seed: 13 });
  for (const [input, reply] of ROWS) b.teach({ input, replyText: reply });
  return b;
}

function run(brain, prompt, seed) {
  const b = Brain.fromSave(JSON.parse(JSON.stringify(brain.snapshot())));
  b.chat = [];
  b.recentOutputs = [];
  const msg = b.respond(prompt, { seed });
  return { msg, brain: b };
}

test('distributional similarity groups invented words into two abstract classes with provenance', () => {
  const b = trained();
  const summary = b.language.abstractionSummary(['ren', 'tavi', 'luma', 'zenn', 'voss', 'kril']);
  assert.equal(summary.mode, 'classes');
  const byKey = Object.fromEntries(summary.keys.map(k => [k.key, k]));
  const singerClass = byKey.ren.classId;
  assert.ok(singerClass);
  assert.equal(byKey.tavi.classId, singerClass);
  assert.equal(byKey.luma.classId, singerClass);
  const objectClass = byKey.zenn.classId;
  assert.ok(objectClass && objectClass !== singerClass);
  assert.equal(byKey.voss.classId, objectClass);
  assert.equal(byKey.kril.classId, objectClass);
  assert.ok(byKey.ren.docs >= 3 && byKey.ren.prototypeTop.includes('sings'));
  assert.ok(b.language.abstractClass('zenn').prototypeTop.some(p => p.key === 'rests'));
  assert.equal(b.language.abstractionFit('ren', 'luma'), 1);
  assert.equal(b.language.abstractionFit('ren', 'zenn'), -1);
  assert.equal(b.language.abstractionFit('ren', 'zorp'), 0);
  const again = trained();
  assert.deepEqual(again.language.abstractionSummary(['ren', 'luma', 'zenn', 'kril']), b.language.abstractionSummary(['ren', 'luma', 'zenn', 'kril']));
});

test('held-out slot transfer picks the reply of the matching abstract class only when abstraction is on', () => {
  const b = trained();
  const score = (brain) => {
    let hit = 0, total = 0;
    for (const [prompt, expect] of [['kavo brings luma', 'sings'], ['kavo brings kril', 'rests']]) {
      for (let seed = 1; seed <= 8; seed++) {
        const { msg, brain: runBrain } = run(brain, prompt, seed);
        total++;
        if (msg && msg.text.includes(expect)) hit++;
        const cands = runBrain.lastDiagnostics.candidates || [];
        assert.ok(Array.isArray(cands));
        if (brain.settings.features.conceptAbstraction) {
          assert.ok(cands.some(c => c.abstraction > 0), 'matching class candidate gets positive fit');
          assert.ok(runBrain.lastDiagnostics.abstractions.classCount > 0);
        }
      }
    }
    return { hit, total };
  };
  const on = score(b);
  assert.equal(on.hit, on.total, `abstraction on accuracy: ${on.hit}/${on.total}`);

  const offBrain = Brain.fromSave(JSON.parse(JSON.stringify(b.snapshot())));
  offBrain.setFeature('conceptAbstraction', false);
  const off = score(offBrain);
  assert.ok(off.hit <= 10, `abstraction off should be near chance: ${off.hit}/${off.total}`);
  assert.ok(on.hit >= off.hit + 5, `on ${on.hit} vs off ${off.hit}`);
});

test('regression: a class-conflicting candidate cannot steal a held-out pick on a low-margin seed', () => {
  const b = trained();
  const { msg, brain: rb } = run(b, 'kavo brings luma', 4);
  assert.equal(msg.text, 'luma sings softly', 'seed 4 must keep the class-matching reply');
  const good = rb.lastDiagnostics.candidates.find(c => c.text === 'luma sings softly');
  const bad = rb.lastDiagnostics.candidates.find(c => c.text === 'luma rests quietly');
  assert.equal(good.abstraction, 1);
  assert.ok(bad && bad.abstraction === -1, 'wrong-class candidate is marked with class conflict');
  assert.ok(good.final > bad.final * 1.3, `class conflict receives a clear discount: ${good.final} vs ${bad.final}`);
});

test('negative control: unseen words have no class and receive no class fit or boost', () => {
  const b = trained();
  assert.equal(b.language.abstractionFit('ren', 'zorp'), 0);
  assert.equal(b.language.abstractionFit('zenn', 'zorp'), 0);
  const summary = b.language.abstractionSummary(['zorp']);
  assert.equal(summary.keys[0].classId, null);
  assert.deepEqual(summary.keys[0].members, []);
  const { msg, brain: runBrain } = run(b, 'kavo brings zorp', 3);
  assert.ok(msg && msg.text.length > 0);
  assert.equal(runBrain.language.abstractionFit('ren', 'zorp'), 0);
  const cands = runBrain.lastDiagnostics.candidates || [];
  assert.ok(cands.every(c => c.abstraction <= 0), 'unknown word gets no positive class fit');
});

test('abstraction retains member links and exceptions without entailing exceptional properties', () => {
  const b = trained();
  // One singer gets an extra individual property. It stays in the singer class
  // because shared evidence dominates, but the private neighbour is retained
  // as an exception and must not transfer to other members or novel inputs.
  b.teach({ input: 'ren solos', replyText: 'ren sings softly and claps' });
  b.language.ensureAbstractions();
  assert.equal(b.language.abstractionFit('ren', 'luma'), 1, 'exceptional member remains in the shared class');
  const cls = b.language.abstractClass('ren');
  assert.ok(cls && cls.members.includes('luma') && cls.members.includes('tavi'));
  assert.equal(cls.memberLinks.length, cls.members.length, 'each member links to supporting examples');
  for (const link of cls.memberLinks) {
    assert.ok(link.docs >= 1 && link.docIds.length >= 1, 'member link carries document provenance');
  }
  const renLink = cls.memberLinks.find(l => l.key === 'ren');
  assert.ok(renLink && renLink.docs >= 4);
  const exc = cls.exceptions.find(e => e.key === 'ren');
  assert.ok(exc, 'member-specific deviation is retained as an exception');
  assert.ok(exc.neighbors.some(n => n.key === 'claps' || n.key === 'solos'), 'exception names the private neighbour evidence');
  assert.ok(exc.docIds.length >= 1);
  const summary = b.language.abstractionSummary(['ren', 'luma'], 4);
  const renEntry = summary.keys.find(k => k.key === 'ren');
  assert.ok(renEntry.memberLinks.length > 0 && renEntry.exceptions.length > 0, 'summary exposes links and exceptions');
  const { msg, brain: rb } = run(b, 'kavo brings luma', 1);
  assert.equal(msg.text, 'luma sings softly');
  assert.ok((rb.lastDiagnostics.candidates || []).every(c => !/claps|solos/.test(c.text)), 'exceptional property is not transferred to another class member');
});

test('abstractions stay bounded and deterministic across a save round trip and feature toggle', () => {
  const b = trained();
  const before = b.language.abstractionSummary(['ren', 'zenn', 'luma', 'kril']);
  assert.ok(before.classCount <= 32);
  const restored = Brain.fromSave(JSON.parse(JSON.stringify(b.snapshot())));
  assert.deepEqual(restored.language.abstractionSummary(['ren', 'zenn', 'luma', 'kril']), before);
  restored.setFeature('conceptAbstraction', false);
  const offSnap = JSON.parse(JSON.stringify(restored.snapshot()));
  const offRestored = Brain.fromSave(offSnap);
  assert.equal(offRestored.settings.features.conceptAbstraction, false);
  const offSummary = offRestored.language.abstractionSummary(['ren', 'zenn']);
  assert.equal(offSummary.mode, 'off');
  assert.equal(offSummary.classCount, 0);
  offRestored.setFeature('conceptAbstraction', true);
  assert.deepEqual(offRestored.language.abstractionSummary(['ren', 'zenn', 'luma', 'kril']), before);
});
