import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const seeds = [1, 2, 3, 4, 5, 6];
const timeWords = ['now', 'today', 'tomorrow', 'yesterday', 'tonight', 'this morning'];

const cases = [
  { stmt: 'the door is red {w}', q: 'what color is the door?', val: 'red', q2: 'what color is the door {w}?', val2: 'the door is red {w}' },
  { stmt: 'the key is in the drawer {w}', q: 'where is the key?', val: 'the drawer', q2: 'where is the key {w}?', val2: 'the key is in the drawer {w}' },
  { stmt: 'noor works at acme {w}', q: 'where does noor work?', val: 'acme', q2: 'where does noor work {w}?', val2: 'noor works at acme {w}' },
  { stmt: 'the book belongs to alice {w}', q: 'who owns the book?', val: 'alice', q2: 'who owns the book {w}?', val2: 'the book belongs to alice {w}' },
  { stmt: 'the kettle is made of tin {w}', q: 'what is the kettle made of?', val: 'tin', q2: 'what is the kettle made of {w}?', val2: 'the kettle is made of tin {w}' },
  { stmt: 'the box has nine apples {w}', q: 'how many apples does the box have?', val: 'nine apples', q2: 'how many apples does the box have {w}?', val2: 'the box has nine apples {w}' },
  { stmt: 'the shop opens at nine {w}', q: 'when does the shop open?', val: 'nine', q2: 'when does the shop open {w}?', val2: 'the shop opens at nine {w}' },
  { stmt: 'the jar is full {w}', q: 'what is the jar like?', val: 'full', q2: 'what is the jar like {w}?', val2: 'the jar is full {w}' },
];

test('phase 56an: plain question gets plain value, time-word question gets sentence form', () => {
  for (const seed of seeds) {
    for (const w of timeWords) {
      for (const c of cases) {
        const stmt = c.stmt.replace('{w}', w);
        const b = new Brain({ seed });
        b.respond(stmt, { seed });
        b.chat = []; b.recentOutputs = [];
        assert.equal(b.respond(c.q, { seed }).text, c.val, stmt + ' / ' + c.q);
        b.chat = []; b.recentOutputs = [];
        const q2 = c.q2.replace('{w}', w);
        assert.equal(b.respond(q2, { seed }).text, c.val2.replace('{w}', w), stmt + ' / ' + q2);
      }
    }
  }
});
