import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1, 2, 3, 4, 5, 6];
const facts = ['ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor', 'selma lives in bergen', 'milan lives in turku', 'the gate is green', 'the crate holds nine stones', 'the morning fog is thick', 'petra is the owner of the mill', 'the kettle is tin'];
const notice = SYSTEM_NOTICE_TEXT;

test('phase 56be job A: compound what-is questions answer both sides', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });

    const r = b.respond('what is ravi and what is nina?', { seed }).text;
    assert.equal(r, 'a baker and a nurse', seed + ' what is ravi and what is nina? -> ' + r);
  }
});

test('phase 56be job B: what are X and Y matches what is behaviour', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });

    assert.equal(b.respond('what are ravi and nina?', { seed }).text, 'ravi is a baker and nina is a nurse', seed + ' what are ravi and nina?');
    assert.equal(b.respond('what are the gate and the kettle?', { seed }).text, 'the gate is green and the kettle is tin', seed + ' what are gate+kettle?');
    assert.equal(b.respond('what are the gate and the crate?', { seed }).text, 'the gate is green and the crate holds nine stones', seed + ' what are gate+crate?');
    assert.equal(b.respond('what are the kettle and the gate?', { seed }).text, 'the kettle is tin and the gate is green', seed + ' what are kettle+gate?');
    assert.equal(b.respond('what are ravi and nina and otto?', { seed }).text, 'ravi is a baker, nina is a nurse and otto is a pilot', seed + ' what are ravi+nina+otto?');
    assert.equal(b.respond('what is the cow and the gate?', { seed }).text, notice, seed + ' what is cow+gate?');
    assert.equal(b.respond('what are the gate and the cord?', { seed }).text, notice, seed + ' what are gate+cord?');
  }
});