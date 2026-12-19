import test from 'node:test';
import assert from 'node:assert/strict';
import { Tokenizer, PAD_ID, BOS_ID, EOS_ID, UNK_ID } from '../src/tokenizer.js';

test('tokenizer round-trips text exactly, including punctuation and unicode', () => {
  const tk = new Tokenizer();
  const samples = ['hello world!', '  leading and trailing  ', 'café — “quoted”', 'line one\nline two', ''];
  for (const s of samples) {
    tk.observe(s);
    const ids = tk.encode(s);
    assert.equal(tk.decode(ids), s);
  }
  assert.deepEqual([PAD_ID, BOS_ID, EOS_ID], [0, 1, 2]);
});

test('new and invented words are acquired at runtime with stable ids', () => {
  const tk = new Tokenizer();
  tk.observe('zorblax');
  const word = tk.tokens.find(t => t.text === 'zorblax');
  assert.ok(word && word.id > 2 && word.kind === 'word');
  const seg = tk.segment('zorblax', { learn: false });
  assert.equal(seg.length, 1);
  assert.equal(seg[0].id, word.id);
  const before = tk.tokens.map(t => [t.text, t.id]);
  tk.observe('quuxification vlorptastic');
  tk.induceSubwords({ minFrequency: 1 });
  for (const [text, id] of before) assert.equal(tk.byText.get(text).id, id, 'id changed for ' + text);
  assert.equal(tk.decode(tk.encode('zorblax quuxification')), 'zorblax quuxification');
});

test('subword induction discovers frequent fragments and keeps boundaries reversible', () => {
  const tk = new Tokenizer();
  for (let i = 0; i < 5; i++) tk.observe('ababab');
  const created = tk.induceSubwords({ minFrequency: 3, maxMerges: 4 });
  assert.ok(created.length >= 1, 'a subword is created');
  assert.ok(created.some(c => c.text === 'ab'));
  const ab = tk.byText.get('ab');
  assert.ok(ab && ab.kind === 'subword');
  const seg = tk.segment('abab', { learn: false });
  assert.deepEqual(seg.map(t => t.text), ['ab', 'ab']);
  assert.equal(tk.decode(seg.map(t => t.id)), 'abab');
  assert.ok(tk.merges.some(m => m.id === ab.id));
});

test('serialization round-trip and v1 migration keep ids and are idempotent', () => {
  const tk = new Tokenizer();
  tk.observe('welcome zorb');
  const saved = tk.serialize();
  const restored = Tokenizer.from(saved);
  assert.deepEqual(restored.serialize(), saved);
  const ids = restored.encode('welcome zorb');
  assert.deepEqual(ids, tk.encode('welcome zorb'));
  restored.observe('brandnew');
  assert.equal(restored.decode(ids), 'welcome zorb');

  const v1 = { version: 1, chars: ['a', 'b', ' '] };
  const m1 = Tokenizer.migrate(v1);
  const m2 = Tokenizer.migrate(m1);
  assert.deepEqual(m1, m2, 'migration is idempotent');
  const tk2 = Tokenizer.from(m1);
  assert.equal(tk2.byText.get('a').id, 3);
  assert.equal(tk2.byText.get('b').id, 4);
  tk2.observe('ab ba');
  assert.equal(tk2.byText.get('a').id, 3, 'old char ids survive expansion');
  assert.equal(tk2.decode(tk2.encode('ab ba')), 'ab ba');
});

test('unknown characters without learning are reported, not invented', () => {
  const tk = new Tokenizer();
  const seg = tk.segment('qz', { learn: false });
  assert.ok(seg.every(t => t.id === UNK_ID));
  assert.equal(tk.byText.has('q'), false);
});
