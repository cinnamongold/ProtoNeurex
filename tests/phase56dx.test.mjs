import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const BASE_STORE = [
  'ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor',
  'selma lives in bergen', 'milan lives in turku', 'ravi lives in bergen', 'nina lives in turku',
  'the gate is green', 'the gate is made of wood', 'the kettle is made of tin',
  'the crate holds nine stones', 'the box holds four stones', 'the basket holds two stones',
  'the barrel holds four stones', 'the morning fog is thick', 'petra is the owner of the mill',
  'petra lives in bergen', 'the mill is made of stone', 'otto lives in bergen'
];

const SEEDS = [1, 2, 3, 4, 5, 6];
const NOTICE = "The system doesn't know how to respond. Double-tap to teach it";

function setup() {
  const b = new Brain({ seed: 1 });
  for (const line of BASE_STORE) b.respond(line, { seed: 7 });
  return b;
}

test('phase 56dx block A: who lives in unknown town first', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('who lives in oslo or in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who lives in paris or in turku?', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('who lives in paris or in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
  }
});

test('phase 56dx block B: bare holding counts', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold nine?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold nine?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things hold two?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('how many things hold two?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things hold four?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold four?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things hold nine or four?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold nine, or four?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold nine, or two, or four?', { seed }).text, 'the crate, the basket, the box and the barrel', 'seed ' + seed);
  }
});

test('phase 56dx block C: guards unchanged', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold nine stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold nine stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things hold four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold four stones?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things hold more than four stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which things hold at least four stones?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold two stones, or nine?', { seed }).text, 'the basket and the crate', 'seed ' + seed);
    assert.equal(b.respond('which things hold nine stones, or four?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold two stones, or four, or nine stones?', { seed }).text, 'the basket, the box, the barrel and the crate', 'seed ' + seed);
    assert.equal(b.respond('who is in oslo or in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people are in oslo or in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people live in oslo or in bergen?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('who lives in bergen or in oslo?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who lives in oslo, in paris, or in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who lives in turku or in bergen?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who lives in oslo?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things are in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things are thick or green?', { seed }).text, 'the gate and the morning fog', 'seed ' + seed);
    assert.equal(b.respond('which things are made of tin, or thick, or green?', { seed }).text, 'the gate, the kettle and the morning fog', 'seed ' + seed);
  }
});
