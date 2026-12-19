// Feature 10: analogical mapping.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const ROWS = [
  ['kavo brings ren the bright cup', 'ren raises the bright cup'],
  ['milo brings tavi the bright cup', 'tavi raises the bright cup'],
  ['sora brings luma the bright cup', 'luma raises the bright cup'],
  ['pico brings voss the bright cup', 'voss raises the bright cup'],
  ['toki passes bela the warm stone', 'bela guards the warm stone'],
  ['vemi carries luko the silver orb', 'luko polishes the silver orb']
];

const clone = x => JSON.parse(JSON.stringify(x));

function trained(seed = 31) {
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
  return { msg, brain: b, texts: (diag.candidates || []).map(c => c.text), cands: diag.candidates || [], analogies: diag.analogies };
}

function analogyCands(r) {
  return r.cands.filter(c => c.origins.includes('analogical-map'));
}

test('analogical schema maps positions, openness and literal substitutions across different reply words', () => {
  const b = trained();
  b.language.ensureAnalogies();
  assert.equal(b.language.analogySchemas.length, 1);
  const schema = b.language.analogySchemas[0];
  assert.equal(schema.support, 4);
  assert.deepEqual(schema.docIds, ['exp_1', 'exp_2', 'exp_3', 'exp_4']);
  assert.equal(schema.mappingPairs, '2>0,3>2,4>3,5>4');
  assert.equal(schema.openness[0].open, true);
  assert.equal(schema.openness[1].open, false);
  assert.equal(schema.openness[1].sourceKey, 'brings');
  assert.equal(schema.openness[2].open, true);
  assert.equal(schema.openness[4].open, false);
  assert.equal(schema.openness[4].sourceKey, 'bright');
  assert.equal(schema.replyLiterals.length, 1);
  assert.equal(schema.replyLiterals[0].key, 'raises');

  const warm = b.language.analogies.find(f => f.targetDocId === 'exp_5');
  assert.ok(warm, 'single target example inherits source openness with its own literals');
  assert.equal(warm.patternText, '_ passes _ the warm stone');
  assert.deepEqual(warm.openPositions, [0, 2]);
  assert.equal(warm.sourceSupport, 4);
  assert.equal(warm.targetSupport, 1);
  assert.equal(warm.uncertainty.level, 'high');
  assert.equal(warm.uncertainty.reason, 'single-example-target-cluster');
  assert.ok(warm.alignments.some(a => a.side === 'input' && a.source === 'brings' && a.target === 'passes'));
  assert.ok(warm.alignments.some(a => a.side === 'input' && a.source === 'bright' && a.target === 'warm'));
  assert.ok(warm.alignments.some(a => a.side === 'input' && a.source === 'cup' && a.target === 'stone'));
  assert.ok(warm.alignments.some(a => a.side === 'reply' && a.source === 'raises' && a.target === 'guards'));

  const orb = b.language.analogies.find(f => f.targetDocId === 'exp_6');
  assert.equal(orb.patternText, '_ carries _ the silver orb');
  assert.equal(orb.replyText, '* polishes * * *');
  const s = b.language.analogySummary(b.language.keyList('nora passes kori the warm stone'));
  assert.equal(s.mode, 'analogical-schemas');
  assert.equal(s.schemaCount, 1);
  assert.equal(s.frameCount, 2);
  assert.equal(s.active.length, 1);
  assert.equal(s.active[0].uncertainty.level, 'high');
  assert.ok(s.active[0].alignment.alignments.length >= 3);
});

test('novel analogies in two target domains compose only with the feature on', () => {
  const b = trained();
  const warm = fresh(b, 'nora passes kori the warm stone', 2);
  assert.equal(warm.msg.text, 'kori guards the warm stone');
  const wc = analogyCands(warm);
  assert.equal(wc.length, 1);
  assert.equal(wc[0].analogy.schemaId, 'schema_1');
  assert.equal(wc[0].analogy.sourceSupport, 4);
  assert.equal(wc[0].analogy.targetSupport, 1);
  assert.deepEqual(wc[0].analogy.alignment.novelOpenPositions, [0, 2]);
  assert.equal(wc[0].analogy.uncertainty.level, 'high');
  assert.equal(wc[0].analogy.sourceDocIds.length, 4);
  assert.equal(warm.analogies.active.length, 1);

  const orb = fresh(b, 'tavi carries miri the silver orb', 2);
  assert.equal(orb.msg.text, 'miri polishes the silver orb');
  assert.ok(analogyCands(orb).some(c => c.text === 'miri polishes the silver orb'));

  // A known target subject still works when the patient is new.
  const knownSubject = fresh(b, 'toki passes voss the warm stone', 2);
  assert.equal(knownSubject.msg.text, 'voss guards the warm stone');

  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('analogyMapping', false);
  for (const [prompt, expected] of [
    ['nora passes kori the warm stone', 'kori guards the warm stone'],
    ['tavi carries miri the silver orb', 'miri polishes the silver orb']
  ]) {
    const r = fresh(off, prompt, 2);
    assert.equal(analogyCands(r).length, 0, 'feature off builds no analogical candidate');
    assert.equal(r.texts.includes(expected), false, 'feature off cannot construct the novel analogy: ' + expected);
    assert.equal(r.analogies.mode, 'off');
    assert.equal(r.analogies.active.length, 0);
    assert.equal(r.analogies.frameCount, 0);
  }
});

test('negative controls: misleading surface similarity mixes do not activate analogical frames', () => {
  const b = trained();
  const controls = [
    'nora brings kori the warm stone',   // source verb shape plus target object words
    'nora passes kori the bright cup',   // target verb shape plus source object words
    'nora passes kori the warm orb',     // target verb plus mixed target object words
    'nora carries miri the warm stone',  // second target verb plus first target object words
    'nora brings kori the bright cup',   // source domain with only an open substitution
    'nora passes kori warm stone'        // missing target literal
  ];
  for (const prompt of controls) {
    const r = fresh(b, prompt, 4);
    assert.equal(analogyCands(r).length, 0, 'no analogical candidate for: ' + prompt);
    assert.equal(r.analogies.active.length, 0, 'no active analogy for: ' + prompt);
  }
  // A genuinely new patient in the target frame is allowed.
  const ok = fresh(b, 'nora passes vemi the warm stone', 4);
  assert.ok(analogyCands(ok).some(c => c.text === 'vemi guards the warm stone'));
});

test('analogical schema and frame state survive round trips and toggle persistence', () => {
  const b = trained();
  const keys = b.language.keyList('nora passes kori the warm stone');
  const before = b.language.analogySummary(keys);
  const restored = Brain.fromSave(clone(b.snapshot()));
  const after = restored.language.analogySummary(keys);
  assert.deepEqual(after, before);
  const t1 = fresh(b, 'nora passes kori the warm stone', 5);
  const t2 = fresh(restored, 'nora passes kori the warm stone', 5);
  assert.equal(t1.msg.text, t2.msg.text);
  assert.deepEqual(t1.texts, t2.texts);
  assert.deepEqual(t1.cands.find(c => c.analogy), t2.cands.find(c => c.analogy));

  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('analogyMapping', false);
  const reloaded = Brain.fromSave(clone(off.snapshot()));
  assert.equal(reloaded.settings.features.analogyMapping, false);
  assert.equal(reloaded.language.analogySummary(keys).mode, 'off');
  assert.equal(reloaded.language.analogies.length, 0);
  assert.equal(reloaded.language.analogySchemas.length, 0);
});

test('a second target example lowers analogical uncertainty and grows the target cluster dynamically', () => {
  const b = trained();
  b.teach({ input: 'mira passes vela the warm stone', replyText: 'vela guards the warm stone' });
  const s = b.language.analogySummary(b.language.keyList('nora passes kori the warm stone'));
  assert.equal(s.schemaCount, 2);
  assert.ok(s.frames.some(f => f.targetSupport >= 2 && f.uncertainty.level === 'moderate'));
  const act = s.active.find(a => a.text === 'kori guards the warm stone');
  assert.ok(act, 'analogical prediction remains active after target evidence grows');
  assert.equal(act.uncertainty.level, 'moderate');
  const r = fresh(b, 'nora passes kori the warm stone', 2);
  assert.equal(r.msg.text, 'kori guards the warm stone');
});
