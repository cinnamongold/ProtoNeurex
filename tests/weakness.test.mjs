import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';
import { BrainStorage, MemoryBackend } from '../src/persistence.js';
import { runProbes } from '../scripts/probe-lib.mjs';

const clone = value => JSON.parse(JSON.stringify(value));

function teach(brain, input) {
  const res = brain.teach({ input, replyText: 'noted' });
  assert.equal(res.ok, true, input);
}

test('an explicit new value for a single-valued fact replaces the old value and survives reload', () => {
  const b = new Brain({ seed: 4 });
  teach(b, 'the zafo is blue');
  teach(b, 'the zafo is red');
  const facts = b.listFacts().filter(f => f.relation === 'color');
  assert.equal(facts.length, 1, 'only the new color is an active fact');
  assert.equal(facts[0].object, 'red');
  const reply = b.respond('what color is the zafo?', { seed: 7 });
  assert.match(reply.text, /\bred\b/i);
  assert.doesNotMatch(reply.text, /\bblue\b/i);
  assert.notEqual(reply.replyKind, 'hedged', 'the new single value is stated with certainty');
  const records = b.snapshot().experiences.records;
  const old = records.find(r => r.input === 'the zafo is blue');
  assert.ok(old && old.withdrawnAt, 'the old record is withdrawn audit evidence');
  assert.equal(records.find(r => r.input === 'the zafo is red').withdrawnAt, undefined);

  teach(b, 'the mug is glass');
  teach(b, 'the mug is wood');
  const materials = b.listFacts().filter(f => f.relation === 'material' && f.subject === 'the mug');
  assert.equal(materials.length, 1);
  assert.equal(materials[0].object, 'wood');
  assert.match(b.respond('what is the mug made of?', { seed: 7 }).text, /wood/i);

  teach(b, 'the bag has 12 apples');
  teach(b, 'the bag has 5 apples');
  const counts = b.listFacts().filter(f => f.relation === 'quantity' && f.quantityFamily === 'count');
  assert.equal(counts.length, 1, 'only the new count stays active');
  assert.match(b.respond('how many apples are in the bag?', { seed: 7 }).text, /5 apples/);

  const raw = b.snapshot();
  const restored = Brain.fromSave(clone(raw));
  restored.chat = []; restored.recentOutputs = [];
  assert.equal(restored.listFacts().filter(f => f.relation === 'color').length, 1);
  assert.match(restored.respond('what color is the zafo?', { seed: 7 }).text, /red/i);
  assert.doesNotMatch(restored.respond('what color is the zafo?', { seed: 7 }).text, /blue/i);

  const storage = new BrainStorage(new MemoryBackend());
  assert.equal(storage.save(raw).ok, true);
  const loaded = storage.load();
  assert.equal(loaded.ok, true);
  const fromStorage = Brain.fromSave(loaded.save);
  fromStorage.chat = []; fromStorage.recentOutputs = [];
  assert.match(fromStorage.respond('what color is the zafo?', { seed: 7 }).text, /red/i);
});

test('multi-valued facts are not withdrawn by a different explicit fact of another kind', () => {
  const b = new Brain({ seed: 4 });
  teach(b, 'the box is bigger than the jar');
  teach(b, 'the box is bigger than the coin');
  teach(b, 'the bag has 12 apples');
  teach(b, 'the bag has 5 pears');
  assert.equal(b.listFacts().filter(f => f.relation === 'comparison').length, 2);
  assert.equal(b.listFacts().filter(f => f.relation === 'quantity' && f.quantityFamily === 'count').length, 2);
});

test('a natural two-way comparison question uses a known chain and still abstains when unknown', () => {
  const b = new Brain({ seed: 4 });
  teach(b, 'the zafo is heavier than the miri');
  teach(b, 'the miri is heavier than the toben');
  const known = b.respond('which is heavier, the zafo or the toben?', { seed: 7 });
  assert.notEqual(known.text, ABSTAIN_TEXT);
  assert.match(known.text, /zafo/i);
  assert.match(known.text, /toben/i);
  assert.match(known.text, /heavier/i);
  const unknown = b.respond('which is heavier, the zafo or the kibo?', { seed: 7 });
  assert.equal(unknown.text, ABSTAIN_TEXT, 'no invented comparison for an unknown item');
});

test('the probe harness covers every required path, records every failure field and is deterministic', () => {
  const first = runProbes({ seed: 991 });
  const second = runProbes({ seed: 991 });
  assert.deepEqual(first.rows.map(r => [r.id, r.ok, r.reply]), second.rows.map(r => [r.id, r.ok, r.reply]));
  assert.equal(first.total, first.rows.length);
  assert.equal(first.failed, first.failures.length);
  assert.equal(first.passed + first.failed, first.total);
  assert.ok(first.total >= 80, 'broad probe coverage');
  const required = ['recall', 'reload', 'facts', 'fact-change', 'corrections', 'negation', 'tense', 'comparison',
    'category', 'quantities', 'percent', 'quantifiers', 'estimates', 'layers', 'conversational',
    'unlearned', 'nonsense', 'long-input', 'empty-input', 'repeat'];
  for (const path of required) assert.ok(first.byPath[path]?.total > 0, 'probe path present: ' + path);
  const severities = new Set(['wrong-answer', 'false-certainty', 'invented-detail', 'missed-answer', 'wrong-refusal', 'unclear-wording']);
  for (const f of first.failures) {
    for (const field of ['input', 'reply', 'expected', 'module', 'severity', 'why']) assert.ok(f[field], `${f.id} has ${field}`);
    assert.ok(severities.has(f.severity), f.id + ' severity');
  }
  const seen = new Set();
  for (const r of first.ranked) {
    assert.equal(seen.has(r.cause), false, 'cause counted once: ' + r.cause);
    seen.add(r.cause);
    assert.equal(r.count, r.probes.length);
  }
  const ids = new Set(first.rows.map(r => r.id));
  for (const id of ['change-color-explicit', 'change-material-explicit', 'reload-change', 'comparison-natural-or',
    'recall-reword-tell', 'recall-reword-give', 'fact-color-yes-no', 'fact-action', 'fact-location-is-in',
    'long-filler-before-question', 'quantity-total-count', 'quantifier-all-property']) {
    assert.ok(ids.has(id), 'watching probe present: ' + id);
    assert.equal(first.rows.find(r => r.id === id).ok, true, 'watching probe passes: ' + id);
  }
});
