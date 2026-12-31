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

test('phase 56cc job A: people in a place doing a job', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people in bergen are bakers?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people in turku are nurses?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen are nurses?', { seed }).text, 'zero', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen are bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people in turku are nurses?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen own something?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56cc job B: in the store totals', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people are in the store?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('how many things are in the store?', { seed }).text, 'eight', 'seed ' + seed);
    assert.equal(b.respond('which things are in the store?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('which people are in the store?', { seed }).text, 'ravi, nina, otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are there?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('how many things are there?', { seed }).text, 'eight', 'seed ' + seed);
  }
});

test('phase 56cc job C: holders and what they hold', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which holders hold stones?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which holders hold nothing?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold stones?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold nothing?', { seed }).text, 'zero', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the holders?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are held by the holders?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the holders hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many holders are there?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold more than four stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold less than nine stones?', { seed }).text, 'three', 'seed ' + seed);
  }
});

test('phase 56cc job D: people who own fewer or more things', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people own fewer things than petra?', { seed }).text, 'ravi, nina, otto, hari, selma and milan', 'seed ' + seed);
    assert.equal(b.respond('how many people own fewer things than petra?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('who owns fewer things than petra?', { seed }).text, 'ravi, nina, otto, hari, selma and milan', 'seed ' + seed);
    assert.equal(b.respond('which people own more things than petra?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people own more things than petra?', { seed }).text, 'zero', 'seed ' + seed);
    assert.equal(b.respond('which people own more things than ravi?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('how many people own more things than ravi?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people own fewer things than ravi?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people own fewer things than ravi?', { seed }).text, 'zero', 'seed ' + seed);
    assert.equal(b.respond('which people own the most things?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('how many people own the most things?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56cc job E: people sums with a total qualifier', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people are in bergen and turku in total?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen and turku together?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen and turku?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen and turku?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the crate and the box and the basket and the barrel?', { seed }).text, 'nineteen', 'seed ' + seed);
  }
});