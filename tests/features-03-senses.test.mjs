// Feature 03: dynamic sense separation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const ROWS = [
  ['kavo moves kora at dalen', 'kora glims on the wavo'],
  ['milo moves kora at dalen', 'kora glims on the wavo'],
  ['kavo moves kora in mirn', 'kora brins the zoop'],
  ['milo moves kora in mirn', 'kora brins the zoop']
];

function trained() {
  const b = new Brain({ seed: 13 });
  for (const [input, reply] of ROWS) b.teach({ input, replyText: reply });
  return b;
}

function priorRun(brain, prev, prompt, seed) {
  const b = Brain.fromSave(JSON.parse(JSON.stringify(brain.snapshot())));
  b.chat = [];
  b.recentOutputs = [];
  b.respond(prev, { seed: 1 });
  const msg = b.respond(prompt, { seed });
  return { msg, brain: b };
}

test('one surface key splits into context-dependent senses with prototypes and provenance', () => {
  const b = trained();
  const summary = b.language.senseSummary(['kora']);
  assert.equal(summary.mode, 'context');
  const senses = summary.keys[0].senses;
  assert.equal(senses.length, 2);
  assert.equal(senses[0].docs + senses[1].docs, 4);
  assert.ok(senses.every(s => s.docIds.length === 2 && s.count === 2));
  const keys0 = senses[0].prototypeTop.map(p => p.key);
  const keys1 = senses[1].prototypeTop.map(p => p.key);
  assert.ok(keys0.includes('dalen') || keys0.includes('at'));
  assert.ok(keys1.includes('mirn') || keys1.includes('in'));
  assert.ok(new Set(senses.map(s => s.id)).size === 2);
  assert.equal(b.language.senseSummary(['kora']).keys[0].senses[0].prototypeTop.length > 0, true);
});

test('prior context selects the matching sense on an untrained prompt only when the feature is on', () => {
  const b = trained();
  const cases = [
    ['we stand at dalen', 'wavo', 'we wait in mirn', 'zoop']
  ];
  const score = (brain, expectActive) => {
    let hit = 0, total = 0;
    for (const [prevA, tokenA, prevB, tokenB] of cases) {
      for (const [prev, token] of [[prevA, tokenA], [prevB, tokenB]]) {
        for (let seed = 1; seed <= 8; seed++) {
          const { msg, brain: runBrain } = priorRun(brain, prev, 'tell me about kora', seed);
          total++;
          if (msg && msg.text.includes(token)) hit++;
          const active = runBrain.lastDiagnostics.senses?.active || [];
          if (expectActive) {
            assert.ok(active.some(a => a.key === 'kora' && a.senseId.startsWith('sense:kora:')), 'active sense reported');
          } else {
            assert.equal(active.length, 0, 'no active sense when the feature is off');
          }
        }
      }
    }
    return { hit, total };
  };
  const on = score(b, true);
  assert.ok(on.hit >= 14, `sense on should pick the matching sense: ${on.hit}/${on.total}`);

  const offBrain = Brain.fromSave(JSON.parse(JSON.stringify(b.snapshot())));
  offBrain.setFeature('senseSeparation', false);
  const off = score(offBrain, false);
  assert.ok(off.hit <= 8, `sense off should not lock onto the context: ${off.hit}/${off.total}`);
  assert.ok(on.hit >= off.hit + 5, `on ${on.hit} vs off ${off.hit}`);
});

test('unseen context overlapping one sense prototype picks that sense without collapsing senses', () => {
  const b = trained();
  // 'rest near dalen' is never taught, but overlaps the dalen sense prototype.
  const r = priorRun(b, 'rest near dalen', 'tell me about kora', 2);
  const active = r.brain.lastDiagnostics.senses?.active || [];
  assert.ok(active.some(a => a.key === 'kora' && a.senseId === 'sense:kora:0'), 'unseen context activates the matching sense');
  assert.ok(r.msg.text.includes('wavo') || r.msg.text.includes('glims'), 'unseen context selects a sense-consistent reply');
  const senses = r.brain.language.senseSummary(['kora']).keys[0].senses;
  assert.equal(senses.length, 2, 'both learned senses remain available after an unseen context');
  const other = priorRun(b, 'we rest near mirn', 'tell me about kora', 2);
  assert.ok((other.brain.lastDiagnostics.senses?.active || []).some(a => a.senseId === 'sense:kora:1'));
});

test('negative control: unrelated prior context activates no sense and adds no bias', () => {
  const b = trained();
  const { brain, msg } = priorRun(b, 'we talk about weather', 'tell me about kora', 3);
  assert.ok(msg && msg.kind !== 'status');
  assert.deepEqual(brain.lastDiagnostics.senses?.active, []);
  assert.equal(brain.language.senseProfile(brain.language.keyList('tell me about kora'), brain.language.keyList('we talk about weather')).active.length, 0);
  assert.equal(brain.language.senseScore('kora glims on the wavo', brain.language.keyList('tell me about kora'), brain.language.keyList('we talk about weather')), 0);
});

test('senses update dynamically as new experiences arrive and stay bounded', () => {
  const b = trained();
  assert.equal(b.language.senseSummary(['kora']).keys[0].senses.length, 2);
  b.teach({ input: 'kavo moves kora on the bren', replyText: 'kora hums by the bren' });
  b.teach({ input: 'milo moves kora on the bren', replyText: 'kora hums by the bren' });
  b.language.ensureSenses();
  const three = b.language.senseSummary(['kora']).keys[0].senses;
  assert.equal(three.length, 3);
  assert.ok(three.some(s => s.prototypeTop.some(p => p.key === 'bren')));
  const { msg, brain: runBrain } = priorRun(b, 'we sit by the bren', 'tell me about kora', 2);
  assert.ok(msg.text.includes('bren'));
  const active = runBrain.lastDiagnostics.senses.active;
  assert.equal(active[0].senseId, 'sense:kora:2');

  for (let g = 0; g < 6; g++) {
    const cue = 'zcue' + g;
    b.teach({ input: 'toki moves kora near ' + cue, replyText: 'kora sings the ' + cue + ' song' });
    b.teach({ input: 'lomi moves kora near ' + cue, replyText: 'kora sings the ' + cue + ' song' });
  }
  b.language.ensureSenses();
  const bounded = b.language.senseSummary(['kora']).keys[0].senses;
  assert.ok(bounded.length <= 4, 'sense count is capped per key: ' + bounded.length);
  assert.ok(bounded.length >= 3);
});

test('regression: identical input with contradictory replies does not activate a tied sense', () => {
  const b = new Brain({ seed: 41 });
  b.teach({ input: 'kavo signal', replyText: 'amber light' });
  b.teach({ input: 'kavo signal', replyText: 'cobalt bell' });
  const profile = b.language.senseProfile(b.language.keyList('kavo signal'), []);
  assert.deepEqual(profile.active, [], 'ambiguous context must not pick a sense arbitrarily');
  for (let seed = 1; seed <= 4; seed++) {
    b.recentOutputs = [];
    b.chat = [];
    b.respond('kavo signal', { seed });
    const texts = (b.lastDiagnostics.candidates || []).map(c => c.text);
    assert.ok(texts.includes('amber light') && texts.includes('cobalt bell'));
    assert.equal(b.lastDiagnostics.selection.ambiguous, true);
  }
});

test('sense state survives a save round trip and feature off persists', () => {
  const b = trained();
  const before = b.language.senseSummary(['kora']);
  const snap = JSON.parse(JSON.stringify(b.snapshot()));
  const restored = Brain.fromSave(snap);
  assert.deepEqual(restored.language.senseSummary(['kora']), before);
  restored.setFeature('senseSeparation', false);
  const offSnap = JSON.parse(JSON.stringify(restored.snapshot()));
  const offRestored = Brain.fromSave(offSnap);
  assert.equal(offRestored.settings.features.senseSeparation, false);
  assert.equal(offRestored.language.senseSummary(['kora']).mode, 'off');
  const onAgain = Brain.fromSave(JSON.parse(JSON.stringify(b.snapshot())));
  const { brain: runBrain } = priorRun(onAgain, 'we stand at dalen', 'tell me about kora', 2);
  const cands = runBrain.lastDiagnostics.candidates;
  assert.ok(cands.some(c => c.sense > 0 && c.text.includes('wavo')), 'candidate sense score is in diagnostics');
  const koraEntry = runBrain.lastDiagnostics.senseSummary.keys.find(k => k.key === 'kora');
  assert.ok(koraEntry && koraEntry.senses.length === 2);
});
