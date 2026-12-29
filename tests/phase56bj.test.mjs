import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const STORE = [
  'ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor',
  'selma lives in bergen', 'milan lives in turku', 'ravi lives in bergen', 'nina lives in turku',
  'the gate is green', 'the gate is made of wood', 'the kettle is made of tin',
  'the crate holds nine stones', 'the box holds four stones', 'the basket holds two stones',
  'the barrel holds four stones', 'the morning fog is thick', 'petra is the owner of the mill',
  'petra lives in bergen', 'the mill is made of stone', 'otto lives in bergen'
];

function setup() {
  const b = new Brain({ seed: 1 });
  for (const line of STORE) b.respond(line, { seed: 7 });
  return b;
}

test('phase 56bj job A: both-form honours value', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('do the crate and the box both hold nine stones?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('do the crate and the box both hold four stones?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('do the crate and the box both hold thirteen stones?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('do the crate and the basket both hold nine stones?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('does the crate and the box both hold four stones?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('do the box and the barrel both hold four stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('do the crate and the box both hold stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('are the gate and the mill both made of stone?', { seed }).text, 'no', 'seed ' + seed);
  }
});

test('phase 56bj job B: number style and altogether', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('how many people are there?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('how many things are there?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the crate hold?', { seed }).text, 'nine', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the crate and the box hold altogether?', { seed }).text, 'thirteen', 'seed ' + seed);
  }
});

test('phase 56bj job C: counts', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('how many people are there in bergen?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many people and things are there?', { seed }).text, 'fifteen', 'seed ' + seed);
  }
});

test('phase 56bj job D: reverse lookup wordings', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('who holds four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('what holds four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('who holds nine stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which person is a baker?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which person lives in turku?', { seed }).text, 'milan', 'seed ' + seed);
    assert.equal(b.respond('who holds eleven stones?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('which person is a blacksmith?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});

test('phase 56bj job E: three subjects', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('what do the crate, the box and the basket hold?', { seed }).text, 'nine, four and two', 'seed ' + seed);
    assert.equal(b.respond('what do ravi, nina and otto do?', { seed }).text, 'a baker, a nurse and a pilot', 'seed ' + seed);
    assert.equal(b.respond('where do selma, milan and petra live?', { seed }).text, 'bergen, turku and bergen', 'seed ' + seed);
    assert.equal(b.respond('do the crate, the box and the basket all hold stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('what do the crate, the box and the ladder hold?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});

test('phase 56bj job F: existential wordings', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('is there anything green?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('are there any green things?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does anything hold nine stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is anyone a baker?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is anyone in bergen?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is anything made of wood?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is there anything purple?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});