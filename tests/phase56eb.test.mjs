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

test('phase 56eb block A: no less than / not less than act like at least', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold no less than ten?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold not less than ten?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold no less than ten stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold not less than eleven stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things hold no less than ten?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things hold not less than ten?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which thing holds no less than ten?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which thing holds not less than ten?', { seed }).text, 'none', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which things hold no less than four?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold not less than four?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold no less than two?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold no less than nine?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which things hold no less than nine stones?', { seed }).text, 'the crate', 'seed ' + seed);
  }
});

test('phase 56eb block B: count must match the list for no less than', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many things hold no less than four?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many things hold no less than nine?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things hold no less than two?', { seed }).text, 'four', 'seed ' + seed);
    // guard
    assert.equal(b.respond('how many things hold no more than two?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56eb block C: contain, have and carry with the number first and stones after', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things contain two or fewer stones?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which things have two or fewer stones?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which things have one or fewer stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things contain ten or more stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things carry ten or more stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things contain two or fewer stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things have two or fewer stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things carry two or fewer stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things contain one or fewer stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things have ten or more stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things carry ten or more stones?', { seed }).text, 'none', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which things contain four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things have four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things carry four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things contain more than four?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things have more than four?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things hold two or fewer stones?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56eb block D: a people union with a part that matches nothing', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people live in bergen or oslo?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen or oslo?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or doctors?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people are doctors or bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or doctors?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are pilots or doctors?', { seed }).text, 'otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are pilots or doctors?', { seed }).text, 'one', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which people live in oslo or bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or nurses?', { seed }).text, 'ravi and nina', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen or turku?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen or turku?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers?', { seed }).text, 'nina, otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('which people live in oslo?', { seed }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56eb block E: job-union rows (regression guard)', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people have a job or live in bergen?', { seed }).text, 'ravi, nina, otto, hari, selma and petra', 'seed ' + seed);
    assert.equal(b.respond('which people have a job or in bergen?', { seed }).text, 'ravi, nina, otto, hari, selma and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job or in bergen?', { seed }).text, 'six', 'seed ' + seed);
  }
});
