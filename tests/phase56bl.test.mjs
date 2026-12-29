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

const SEEDS = [1, 2, 3, 4, 5, 6];

test('phase 56bl job A: threshold words are not dropped', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold far more than four stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which things hold much more than four stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold far more than nine stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold exactly four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold exactly four stones?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things hold exactly nine stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold exactly nine stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things hold more than four stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things hold at least four stones?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold at least four stones?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold up to four stones?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
  }
});

test('phase 56bl job B: total phrases give clean totals or notice', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones are in the crate and the box in total?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there altogether in the crate and the box?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there in total in the crate and the box?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the crate, the box and the ladder hold altogether?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('how many stones do the crate and the ladder hold altogether?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});

test('phase 56bl job C: are-there total wordings', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones are there in total?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there all together?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there in all?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones in total?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there altogether?', { seed }).text, 'nineteen', 'seed ' + seed);
  }
});

test('phase 56bl job D: no-job wordings', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people have no job?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many people are without a job?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people have no job?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people do not have jobs?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many people do not work?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many people work?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many people have jobs?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56bl job E: no stones at all', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold no stones at all?', { seed }).text, 'the gate, the kettle, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things hold no stones at all?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things hold no stones?', { seed }).text, 'the gate, the kettle, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things hold no stones?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56bl job F: all the things as subject', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones do all the things hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all these things hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all of the things hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('do all the things hold stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('are all the things holding stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all of them hold?', { seed }).text, 'nineteen', 'seed ' + seed);
  }
});

test('phase 56bl job G: holding comparisons', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('is the crate holding more stones than the box?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the crate holding fewer stones than the box?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('how many more stones does the crate hold than the box?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('how many fewer stones does the box hold than the crate?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
  }
});
