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

test('phase 56dw block A: three-plus property unions in taught order', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things are thick, green, or made of wood?', { seed }).text, 'the gate and the morning fog', 'seed ' + seed);
    assert.equal(b.respond('which things are made of tin, or thick, or green?', { seed }).text, 'the gate, the kettle and the morning fog', 'seed ' + seed);
    assert.equal(b.respond('how many things are thick, green, or made of wood?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things are thick, green, made of wood, or made of tin?', { seed }).text, 'the gate, the kettle and the morning fog', 'seed ' + seed);
  }
});

test('phase 56dw block B: stone union with bare last part', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold nine stones, or two stones, or four?', { seed }).text, 'the crate, the basket, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold nine stones, or two stones, or four?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things hold nine stones, or two, or four?', { seed }).text, 'the crate, the basket, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold four stones, or nine, or two?', { seed }).text, 'the box, the barrel, the crate and the basket', 'seed ' + seed);
    assert.equal(b.respond('how many things hold four stones, or nine, or two?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56dw block C: guards unchanged', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things are green or thick?', { seed }).text, 'the gate and the morning fog', 'seed ' + seed);
    assert.equal(b.respond('which things hold two stones, or four, or nine stones?', { seed }).text, 'the basket, the box, the barrel and the crate', 'seed ' + seed);
    assert.equal(b.respond('which things are made of wood, tin, or stone?', { seed }).text, 'the gate, the kettle and the mill', 'seed ' + seed);
  }
});