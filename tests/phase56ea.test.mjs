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

function setup() {
  const b = new Brain({ seed: 1 });
  for (const line of BASE_STORE) b.respond(line, { seed: 7 });
  return b;
}

test('phase 56ea block 1: no more than / no fewer than act like at most / at least', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold no more than one?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold no more than one stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold no fewer than ten?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold no fewer than ten stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things hold no more than one?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things hold no fewer than ten?', { seed }).text, 'none', 'seed ' + seed);
    // guards: two and four stay as they are
    assert.equal(b.respond('which things hold no more than two?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold no fewer than four?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
  }
});

test('phase 56ea block 2: number before comparison word keeps the comparison', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold two or fewer stones?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold one or fewer stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold ten or more stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things hold two or fewer stones?', { seed }).text, 'one', 'seed ' + seed);
    // guard
    assert.equal(b.respond('which things hold four stones or fewer?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
  }
});

test('phase 56ea block 3: a union part matching nothing does not wipe the union', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold at least eleven stones or two?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('how many things hold at least eleven stones or two?', { seed }).text, 'one', 'seed ' + seed);
    // guard
    assert.equal(b.respond('which things hold at least eleven or two stones?', { seed }).text, 'the basket', 'seed ' + seed);
  }
});

test('phase 56ea block 4: singular which thing with comparison notices', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which thing holds more than nine?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which thing holds fewer than two?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which thing holds at least ten?', { seed }).text, 'none', 'seed ' + seed);
    // stones forms already say none
    assert.equal(b.respond('which thing holds more than nine stones?', { seed }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56ea block 5: exactly A or exactly B and exactly two or four', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold exactly ten or exactly eleven?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things hold exactly ten or exactly eleven?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold exactly two or exactly four?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold exactly two or exactly four?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold exactly four or exactly two?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold exactly two or exactly nine?', { seed }).text, 'the crate and the basket', 'seed ' + seed);
  }
});

test('phase 56ea block 6: contain, have and carry for plain numbers and comparisons', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things contain more than four?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which things have more than four?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things have more than four?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things contain more than nine?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things have more than nine stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things carry more than nine stones?', { seed }).text, 'none', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which things contain four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things have four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things carry four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold more than four?', { seed }).text, 'the crate', 'seed ' + seed);
  }
});
