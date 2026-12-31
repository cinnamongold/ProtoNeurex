import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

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

test('phase 56dd job A: job word before the place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which bakers are in bergen?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which nurses are in turku?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('how many bakers are in bergen?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many nurses live in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which bakers live in bergen?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which bakers are in turku?', { seed }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56dd job B: in the store with a job or a place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people in the store are bakers?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people in the store are bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people in the store are nurses?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people in the store are nurses?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('how many people in the store live in bergen?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people in the store live in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people in the store live in turku?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people in the store live in turku?', { seed }).text, 'milan and nina', 'seed ' + seed);
  }
});

test('phase 56dd job C: holder property forms', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which holders hold some stones?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things are holders?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things are holders?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which holders hold the most stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold the most stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold the fewest stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the holders hold in total?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there in the holders in total?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in all the holders?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('which things hold stones in the store?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold stones in the store?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56dd job D: who owns what, with a place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people own something in bergen?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people own something in bergen?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('how many people own something in turku?', { seed }).text, 'zero', 'seed ' + seed);
    assert.equal(b.respond('which things do people own?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things do people own?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56dd job E: how many things someone owns, exactly', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people own exactly one thing?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('how many people own exactly one thing?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('who owns one thing?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('which people own two things?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people own two things?', { seed }).text, 'zero', 'seed ' + seed);
    assert.equal(b.respond('which people own at least one thing?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('how many people own at least one thing?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people own no things?', { seed }).text, 'ravi, nina, otto, hari, selma and milan', 'seed ' + seed);
    assert.equal(b.respond('how many people own no things?', { seed }).text, 'six', 'seed ' + seed);
  }
});

test('phase 56dd job F: a place list with an empty place in it', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people are in bergen, turku and oslo?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen, turku and oslo in total?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen and turku in total?', { seed }).text, 'six', 'seed ' + seed);
  }
});