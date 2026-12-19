// Feature 07: hierarchical phrase discovery.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const ROWS = [
  ['kavo hears the red gate and the blue bell', 'the red gate creaks and the blue bell rings'],
  ['milo hears the red gate and the blue bell', 'the red gate creaks and the blue bell rings'],
  ['sora hears the blue bell beside the red gate', 'the blue bell rings beside the red gate creaks'],
  ['tavi hears the blue bell beside the red gate', 'the blue bell rings beside the red gate creaks'],
  ['pico carries the gold key', 'the gold key glints'],
  ['nora carries the gold key', 'the gold key glints'],
  ['vemi polishes the gold key', 'the gold key glints'],
  ['zuki polishes the gold key', 'the gold key glints']
];

const clone = x => JSON.parse(JSON.stringify(x));

function trained(seed = 17) {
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
  return { msg, brain: b, texts: (diag.candidates || []).map(c => c.text), cands: diag.candidates || [], phrases: diag.phrases };
}

function phraseCands(r) {
  return r.cands.filter(c => c.origins.includes('phrase-frame'));
}

test('phrases and nested sub-phrases are discovered with support, hierarchy and provenance', () => {
  const b = trained();
  b.language.ensurePhrases();
  const byText = new Map(b.language.phrases.map(p => [p.text, p]));
  for (const text of ['the red gate', 'the blue bell', 'the gold key']) {
    const p = byText.get(text);
    assert.ok(p, 'discovered phrase: ' + text);
    assert.equal(p.support, 4);
    assert.equal(p.docIds.length, 4);
    assert.equal(p.level, 0);
    assert.ok(p.children.length >= 2, 'nested sub-phrases are linked: ' + text);
    assert.ok(p.children.every(id => byText.get(text).keys.length > [...byIdLookup(b, id).keys].length));
  }
  const bell = byText.get('blue bell');
  assert.ok(bell && bell.level >= 1 && bell.parent);
  const parent = byIdLookup(b, bell.parent);
  assert.ok(parent.keys.includes('blue') && parent.keys.includes('bell'));
  assert.equal(parent.text, 'the blue bell');
  const followers = [...b.language.phraseFollowers.values()];
  assert.ok(followers.some(f => f.phraseId === byText.get('the gold key').id && f.key === 'glints' && f.support === 4));
  const frames = b.language.phraseFrames;
  assert.ok(frames.some(f => f.patternText === '<FREE> hears <PHRASE> and <PHRASE>' && f.support === 2));
  assert.ok(frames.some(f => f.patternText === '<FREE> polishes <PHRASE>' && f.support === 2));
});

function byIdLookup(b, id) {
  return b.language.phrases.find(p => p.id === id);
}

test('segmentation into learned phrase units stays exactly reversible', () => {
  const b = trained();
  const text = 'Sora hears the blue bell and the Gold Key!';
  const seg = b.language.segmentPhrases(text);
  assert.equal(seg.reversible, true);
  assert.equal(seg.reconstructed, text);
  assert.equal(seg.full.map(u => u.text).join(''), text);
  const learned = seg.lexical.filter(u => u.type === 'phrase').map(u => u.text);
  assert.deepEqual(learned, ['the blue bell', 'the Gold Key']);
  const s = b.language.phraseSummary(b.language.keyList('Sora hears the blue bell and the gold key!'));
  assert.equal(s.segmentation.reversible, true);
  assert.equal(s.mode, 'phrases');
  assert.ok(s.phraseCount >= 9 && s.frameCount >= 4);
});

test('held-out sentences with learned units in new positions are composed only with the feature on', () => {
  const b = trained();
  const r = fresh(b, 'sora hears the blue bell and the gold key', 2);
  assert.equal(r.msg.text, 'the blue bell rings and the gold key glints');
  const pc = phraseCands(r);
  assert.equal(pc.length, 1);
  assert.equal(pc[0].text, 'the blue bell rings and the gold key glints');
  assert.ok(pc[0].phrase.support >= 2 && pc[0].phrase.followers.length === 2);
  assert.ok(pc[0].phrase.phrases.every(p => p.phraseId && p.text));
  assert.ok(r.phrases.active.length >= 1);
  assert.equal(r.phrases.segmentation.reversible, true);

  // New position: the same phrase appears where a different phrase was taught.
  const r2 = fresh(b, 'sora carries the red gate', 2);
  assert.equal(r2.msg.text, 'the red gate creaks');
  assert.ok(phraseCands(r2).some(c => c.text === 'the red gate creaks'));

  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('phraseDiscovery', false);
  const rOff = fresh(off, 'sora hears the blue bell and the gold key', 2);
  assert.equal(phraseCands(rOff).length, 0, 'feature off builds no phrase-frame candidate');
  assert.notEqual(rOff.msg.text, 'the blue bell rings and the gold key glints');
  assert.equal(rOff.phrases.mode, 'off');
  assert.equal(rOff.phrases.active.length, 0);
  assert.equal(rOff.phrases.segmentation, null);
  assert.equal(rOff.phrases.frameCount, 0);
});

test('negative controls: unknown phrases and wrong connector or slot count do not trigger phrase frames', () => {
  const b = trained();
  const controls = [
    'sora carries the copper key',
    'sora leaves the blue bell and the gold key',
    'sora hears the blue bell and the silver key',
    'sora carries the blue bell and the gold key',
    'luma polishes the copper key'
  ];
  for (const prompt of controls) {
    const r = fresh(b, prompt, 3);
    assert.equal(phraseCands(r).length, 0, 'no phrase-frame candidate for: ' + prompt);
    assert.equal(r.phrases.active.length, 0, 'no active phrase frame for: ' + prompt);
  }
  // A known phrase in a known structure is allowed (new combination, not a negative).
  const ok = fresh(b, 'sora carries the blue bell', 3);
  assert.ok(phraseCands(ok).some(c => c.text === 'the blue bell rings'));
});

test('phrase state survives save round trips, feature toggle persistence, and dynamic learning', () => {
  const b = trained();
  const before = b.language.phraseSummary(b.language.keyList('sora hears the blue bell and the gold key'));
  const restored = Brain.fromSave(clone(b.snapshot()));
  const after = restored.language.phraseSummary(b.language.keyList('sora hears the blue bell and the gold key'));
  assert.deepEqual(after, before);
  const beforeTurn = fresh(b, 'sora hears the blue bell and the gold key', 4);
  const afterTurn = fresh(restored, 'sora hears the blue bell and the gold key', 4);
  assert.equal(afterTurn.msg.text, beforeTurn.msg.text);
  assert.deepEqual(afterTurn.texts, beforeTurn.texts);

  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('phraseDiscovery', false);
  const reloadedOff = Brain.fromSave(clone(off.snapshot()));
  assert.equal(reloadedOff.settings.features.phraseDiscovery, false);
  assert.equal(reloadedOff.language.phraseSummary([]).mode, 'off');
  assert.equal(reloadedOff.language.phraseFrames.length, 0);

  // Four new examples make a previously unseen phrase cross the support floor.
  const grown = Brain.fromSave(clone(b.snapshot()));
  grown.teach({ input: 'luma carries the warm stone', replyText: 'the warm stone hums' });
  grown.teach({ input: 'tavi carries the warm stone', replyText: 'the warm stone hums' });
  grown.teach({ input: 'kavo polishes the warm stone', replyText: 'the warm stone hums' });
  grown.teach({ input: 'milo polishes the warm stone', replyText: 'the warm stone hums' });
  grown.language.ensurePhrases();
  const stone = grown.language.phrases.find(p => p.text === 'the warm stone');
  assert.ok(stone && stone.support === 4, 'new phrase learned after enough evidence');
  const novel = fresh(grown, 'sora polishes the warm stone', 2);
  assert.ok(phraseCands(novel).some(c => c.text === 'the warm stone hums'));
});
