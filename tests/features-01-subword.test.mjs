// Feature 01: incremental subword induction.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { Tokenizer } from '../src/tokenizer.js';

const ROWS = [
  ['kavo zorflick ren', 'ren glows softly'],
  ['milo zorflick tavi', 'tavi glows softly'],
  ['sora zorflick luma', 'luma glows softly'],
  ['pico zorflick nora', 'nora glows softly']
];

function trained() {
  const b = new Brain({ seed: 11 });
  for (const [input, reply] of ROWS) b.teach({ input, replyText: reply });
  return b;
}

function fresh(brain, input, seed) {
  const b = Brain.fromSave(JSON.parse(JSON.stringify(brain.snapshot())));
  b.chat = [];
  b.recentOutputs = [];
  const msg = b.respond(input, { seed });
  return { msg, brain: b, texts: (b.lastDiagnostics.candidates || []).map(c => c.text) };
}

test('subword merges are induced automatically during ordinary teaching', () => {
  const b = trained();
  assert.ok(b.tokenizer.observations >= 8);
  const auto = b.tokenizer.merges.filter(m => m.trigger === 'auto');
  assert.ok(auto.length >= 1, 'automatic merge pass ran without a manual call');
  for (const m of auto) {
    assert.ok(Number.isInteger(m.id) && m.id > 2);
    assert.ok(m.count >= b.tokenizer.auto.minFrequency);
    assert.ok(Number.isInteger(m.at) && m.at > 0);
    assert.equal(m.trigger, 'auto');
  }
  const idsBefore = b.tokenizer.tokens.map(t => [t.text, t.id]);
  b.teach({ input: 'newrow zorflick', replyText: 'newrow glows' });
  for (const [text, id] of idsBefore) assert.equal(b.tokenizer.byText.get(text).id, id, 'old id stable: ' + text);
});

test('held-out word with a learned stem reaches a novel fuzzy-template reply only with the feature on', () => {
  const b = trained();
  const on = fresh(b, 'kavo zorflickishly vemi', 1);
  assert.ok(on.texts.includes('vemi glows softly'), 'fuzzy template uses induced pieces: ' + on.texts.slice(0, 5));
  assert.equal(on.brain.lastDiagnostics.candidates[0].text, 'vemi glows softly');
  assert.ok(on.brain.lastDiagnostics.candidates[0].origins.includes('fuzzy-template'));
  assert.ok(on.brain.lastDiagnostics.candidates[0].approximations.length >= 1);

  const offBrain = Brain.fromSave(JSON.parse(JSON.stringify(b.snapshot())));
  offBrain.setFeature('subwordInduction', false);
  const off = fresh(offBrain, 'kavo zorflickishly vemi', 1);
  assert.equal(off.texts.includes('vemi glows softly'), false, 'feature off does not reach the fuzzy template');
  assert.ok(off.brain.language.lexicalSimilarity('zorflickishly', 'zorflick') < 0.7);
  const onSim = on.brain.language.lexicalSimilarity('zorflickishly', 'zorflick');
  assert.ok(onSim >= 0.7, 'subword similarity crosses the fuzzy threshold: ' + onSim);
  assert.ok(onSim > off.brain.language.lexicalSimilarity('zorflickishly', 'zorflick'));
});

test('negative control: an unrelated word does not gain the template through subwords', () => {
  const b = trained();
  const { texts } = fresh(b, 'kavo bronskishly vemi', 1);
  assert.equal(texts.includes('vemi glows softly'), false);
  const info = b.tokenizer.subwordSimilarity('bronskishly', 'zorflick');
  assert.equal(info.sharedChars, 0);
});

test('subword state and behavior survive a save round trip and v2 tokenizer migration', () => {
  const b = trained();
  const before = fresh(b, 'kavo zorflickishly vemi', 1);
  const snap = b.snapshot();
  const restored = Brain.fromSave(JSON.parse(JSON.stringify(snap)));
  assert.deepEqual(restored.tokenizer.serialize(), b.tokenizer.serialize());
  assert.equal(restored.stats().merges, b.stats().merges);
  assert.equal(restored.stats().autoMerges, b.stats().autoMerges);
  const after = fresh(restored, 'kavo zorflickishly vemi', 1);
  assert.deepEqual(after.texts, before.texts);
  assert.equal(after.msg.text, before.msg.text);

  const v2 = { ...b.tokenizer.serialize(), version: 2 };
  delete v2.wordFreq;
  delete v2.observations;
  const migrated = Tokenizer.migrate(v2);
  assert.equal(migrated.version, 3);
  const again = Tokenizer.migrate(migrated);
  assert.deepEqual(again, migrated, 'migration is idempotent');
  const tk = Tokenizer.from(v2);
  assert.ok(tk.merges.length === b.tokenizer.merges.length);
  assert.ok(tk.wordFreq.size > 0, 'word counts reconstructed for later auto passes');
});

test('pair evidence records frequency, compression gain and contexts, and rejects suffix fragments that harm interpretation', () => {
  const tk = new Tokenizer({ autoSubwords: false });
  for (let i = 0; i < 6; i++) {
    for (const w of ['zax', 'tax', 'sax', 'pax', 'axon']) tk.observe(w, { auto: false });
    tk.observe('zorflick', { auto: false });
  }
  const created = tk.induceSubwords({ minFrequency: 6, maxMerges: 12 });
  assert.ok(created.length >= 1, 'prefix stems are still induced');
  const report = tk.subwordReport();
  const learned = report.learned[0];
  assert.ok(learned.frequency >= 6 && learned.compressionGain === learned.frequency);
  assert.ok(Number.isInteger(learned.contexts) && learned.contexts >= 1);
  assert.ok(learned.prefixTypes >= 1 && learned.wordTypes >= 1);
  const axKey = tk.byText.get('a').id + ':' + tk.byText.get('x').id;
  assert.ok(report.rejected.some(r => r.key === axKey));
  assert.ok(report.candidates.every(c => c.frequency >= 1 && c.compressionGain === c.frequency && Number.isInteger(c.contexts) && c.contexts >= 1));
  assert.ok(report.candidates.some(c => c.frequency >= 6 && c.contexts >= 1 && c.prefixTypes >= 1));
  const rejected = report.rejected.find(r => r.text === 'ax');
  assert.ok(rejected, 'suffix-dominant fragment ax is rejected despite high compression');
  assert.equal(rejected.reason, 'suffix-dominant');
  assert.ok(rejected.compressionGain >= 24 && rejected.contexts >= 1 && rejected.prefixTypes === 1 && rejected.suffixTypes === 4);
  assert.equal(tk.merges.some(m => m.text === 'ax'), false);
  assert.ok(created.some(c => 'zorflick'.startsWith(c.text) && c.text.length >= 2), 'zorflick stem is learned instead');
  assert.ok(tk.subwordSimilarity('zorflickishly', 'zorflick').sharedChars >= 2, 'held-out related word keeps stem interpretation');
  const seg = tk.segment('zorflickishly zax tax', { learn: true });
  assert.equal(tk.decode(seg.map(t => t.id)), 'zorflickishly zax tax', 'boundaries stay reversible');
  const restored = Tokenizer.from(JSON.parse(JSON.stringify(tk.serialize())));
  assert.deepEqual(restored.serialize(), tk.serialize());
  assert.deepEqual(restored.subwordReport().rejected, tk.subwordReport().rejected);
});

test('auto induction stays bounded and manual induction still works with the feature off', () => {
  const tk = new Tokenizer();
  for (let i = 0; i < 120; i++) tk.observe('florvax' + (i % 5) + ' florvant' + (i % 3));
  assert.ok(tk.merges.length <= 8 * Math.ceil(120 / tk.auto.interval) + 128, 'auto merge budget is bounded');
  assert.ok(tk.wordFreq.size <= 2048);
  for (const t of tk.tokens) assert.equal(typeof t.id, 'number');
  const manual = new Tokenizer();
  for (let i = 0; i < 4; i++) manual.observe('ababab');
  const created = manual.induceSubwords({ minFrequency: 3, maxMerges: 3 });
  assert.ok(created.some(c => c.text === 'ab'));
  assert.equal(manual.decode(manual.encode('abab')), 'abab');
});
