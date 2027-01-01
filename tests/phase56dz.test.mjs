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

test('phase 56dz block A: comparison with no possible match answers none', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold more than nine?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold more than ten?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold more than nine stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold more than ten stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold less than two?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold less than one?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold fewer than two?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold less than two stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold fewer than two stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold at least ten?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold at least ten stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold at least eleven?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things hold less than two?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things hold more than nine?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things hold at least ten?', { seed }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56dz block B: or more and or fewer mean the comparison', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold two or more?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold two or more?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things hold two or more stones?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold two or more stones?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things hold two stones or more?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold two stones or more?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things hold four or more?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold four or more?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold four stones or more?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold four stones or more?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold four stones or fewer?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold four stones or fewer?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold nine stones or more?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold nine stones or more?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things hold two stones or fewer?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('how many things hold two stones or fewer?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56dz block C: union of holding conditions applies each part', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold more than two or two?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold more than two or two?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things hold more than four or fewer than two?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold more than four or fewer than two?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things hold more than nine or fewer than two?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things hold more than nine or fewer than two?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold more than four or four?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold four or more than four?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold more than two stones or two stones?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold two stones or more than four stones?', { seed }).text, 'the crate and the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold four stones or more than four stones?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
  }
});

test('phase 56dz block D: either A or B reads exactly like A or B', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold either two or four?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold either two or four?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold either four or two?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold either two or nine?', { seed }).text, 'the crate and the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold either nine or two?', { seed }).text, 'the crate and the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold either two or four stones?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
  }
});

test('phase 56dz guards', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold at least zero?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold at least nine?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which things hold at least nine stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which things hold at least four?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold more than four?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which things hold more than two?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold less than four?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold fewer than four?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold at most two?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold at most four?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold at most four?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold exactly four?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold exactly two?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold exactly nine?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold exactly four?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things hold two or four?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold two, or four?', { seed }).text, 'the basket, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold two or four stones?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold two or four or nine?', { seed }).text, 'the basket, the box, the barrel and the crate', 'seed ' + seed);
    assert.equal(b.respond('which things hold nine or two?', { seed }).text, 'the crate and the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold nine?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which things hold four?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold two?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold three?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold ten?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold one?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold zero?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold one stone?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold two stones?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold nine stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which things hold two and four?', { seed }).text, NOTICE, 'seed ' + seed);
  }
});
