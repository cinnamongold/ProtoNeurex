import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const seeds = [1, 2, 3, 4, 5, 6];

test('phase 56am job A: stored values are plain (no time word)', () => {
  const cases = [
    ['milan lives in turku now', 'turku'],
    ['noor works at acme today', 'acme'],
    ['the shop opens at nine tomorrow', 'nine'],
    ['the kettle is tin yesterday', 'tin'],
  ];
  for (const seed of seeds) {
    for (const [stmt, exp] of cases) {
      const b = new Brain({ seed });
      b.respond(stmt, { seed });
      const f = b.listFacts().find(x => x.subject.toLowerCase().includes(stmt.split(' ')[0].toLowerCase()) || true);
      // find the fact whose object we care about
      const facts = b.listFacts();
      const match = facts.find(x => String(x.object).toLowerCase() === exp.toLowerCase());
      assert.ok(match, stmt + ' stored fact missing');
      assert.equal(String(match.object).toLowerCase(), exp.toLowerCase(), stmt);
      // ensure no time word inside stored object
      assert.equal(/now|today|tomorrow|yesterday|tonight/i.test(String(match.object)), false, stmt + ' object has time word');
    }
  }
});

test('phase 56am job B: now question sentence form, plain question plain value, non-matching time phrase plain value', () => {
  // time fact case -> sentence form for now question
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the car is blue now', { seed });
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('what color is the car now?', { seed }).text, 'the car is blue now', 'now question sentence form');
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('what color is the car?', { seed }).text, 'the car is blue now', 'plain question on now-fact wording');
  }
  // non-matching time phrase -> plain value
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the gate is green', { seed });
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('what color is the gate today?', { seed }).text, 'green', 'non-matching time phrase plain');
  }
});

test('phase 56am job C: timeless fact answers time-word question with plain value', () => {
  const cases = [
    ['the gate is green', 'what color is the gate today?', 'green'],
    ['selma lives in bergen', 'where does selma live today?', 'bergen'],
    ['ivo works at nordic', 'where does ivo work today?', 'nordic'],
    ['hari is a tailor', 'what is hari today?', 'a tailor'],
    ['petra owns the mill', 'what does petra own today?', 'the mill'],
    ['the lamp is made of brass', 'what is the lamp made of today?', 'brass'],
    ['the crate holds nine stones', 'how many stones does the crate hold today?', 'nine'],
  ];
  for (const seed of seeds) {
    for (const [stmt, q, exp] of cases) {
      const b = new Brain({ seed });
      b.respond(stmt, { seed });
      b.chat = []; b.recentOutputs = [];
      assert.equal(b.respond(q, { seed }).text, exp, stmt + ' / ' + q);
    }
  }
});

test('phase 56am job B: phase 38 now question sentence form (car)', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the car is blue now', { seed });
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('what color is the car now?', { seed }).text, 'the car is blue now');
  }
});

test('phase 56am job B: multi-clause now sentence form', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the jar was empty on Monday and full on Wednesday', { seed });
    b.respond('the jar is full now', { seed });
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('what is the jar like now?', { seed }).text, 'the jar is full now');
  }
});