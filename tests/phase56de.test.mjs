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

const SEEDS = [1, 2, 3, 4, 5, 6];

function setup(extraOwner = false) {
  const b = new Brain({ seed: 1 });
  for (const line of STORE) b.respond(line, { seed: 7 });
  if (extraOwner) b.respond('nina is the owner of the crate', { seed: 7 });
  return b;
}

test('phase 56de job A: most owned things tie', () => {
  for (const seed of SEEDS) {
    const b = setup(true);
    assert.equal(b.respond('which people own the most things?', { seed }).text, 'nina and petra', 'seed ' + seed);
    assert.equal(b.respond('who owns the most things?', { seed }).text, 'nina and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people own the most things?', { seed }).text, 'two', 'seed ' + seed);
    const b0 = setup(false);
    assert.equal(b0.respond('which people own the most things?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b0.respond('who owns the most things?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b0.respond('how many people own the most things?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56de job B: who and what is in the store', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('who is in the store?', { seed }).text, 'ravi, nina, otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('what is in the store?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('who is there?', { seed }).text, 'selma, ravi, petra, otto, milan, nina and hari', 'seed ' + seed);
    assert.equal(b.respond('what is there?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many people are in the store?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('how many things are there?', { seed }).text, 'eight', 'seed ' + seed);
  }
});

test('phase 56de job C: have a job with a place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people in the store have a job?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people in the store have a job?', { seed }).text, 'ravi, nina, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen have a job?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen have a job?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people in turku have a job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people in turku have a job?', { seed }).text, 'milan and nina', 'seed ' + seed);
  }
});

test('phase 56de job D: not a job in the store', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people in the store are not bakers?', { seed }).text, 'nina, otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people in the store are not bakers?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people in the store are not pilots?', { seed }).text, 'ravi, nina, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people in the store are not pilots?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people in the store are not tailors?', { seed }).text, 'ravi, nina, otto, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people in the store are not tailors?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen are not nurses?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen are not nurses?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56de job E: owning in the store and owning nothing in a place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people in the store own something?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people in the store own something?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('how many people own nothing in bergen?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('who owns nothing in bergen?', { seed }).text, 'selma, ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('which people own nothing in bergen?', { seed }).text, 'selma, ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen own nothing?', { seed }).text, 'selma, ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people in turku own nothing?', { seed }).text, 'two', 'seed ' + seed);
  }
});

test('phase 56de job F: exact stone counts and store stone total', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which holders hold exactly four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold exactly four stones?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which holders hold exactly nine stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold exactly nine stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which holders hold fewer than the crate?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold fewer than the crate?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the store?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the things?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the store in total?', { seed }).text, 'nineteen', 'seed ' + seed);
  }
});
