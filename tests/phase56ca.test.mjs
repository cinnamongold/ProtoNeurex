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
const NOTICE = "The system doesn't know how to respond. Double-tap to teach it";

test('phase 56ca job A: people who do not own anything', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people do not own anything?', { seed }).text, 'ravi, nina, otto, hari, selma and milan', 'seed ' + seed);
    assert.equal(b.respond('who does not own anything?', { seed }).text, 'ravi, nina, otto, hari, selma and milan', 'seed ' + seed);
    assert.equal(b.respond('how many people do not own anything?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen own nothing?', { seed }).text, 'selma, ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen and own nothing?', { seed }).text, 'selma, ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen and own nothing?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('name two colours', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('name one colour', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('name a colour in the store', { seed }).text, 'green', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which people own something?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('which things are owned by nobody?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel and the morning fog', 'seed ' + seed);
  }
});

test('phase 56ca job B: holders compared with more/fewer than a thing', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which holder holds more stones than the box?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which holder holds fewer stones than the barrel?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold more than the basket?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold fewer than the crate?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many things does nobody hold?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things are held by nobody?', { seed }).text, 'the gate, the kettle, the morning fog and the mill', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which things hold more than two stones?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold fewer than four stones?', { seed }).text, 'the basket', 'seed ' + seed);
  }
});

test('phase 56ca job C: owner phrasing', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are owners?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('which person is an owner?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('is petra an owner?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('which people are owners of the mill?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('how many owners are there?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('who is the owner of the crate?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('who owns the most things?', { seed }).text, 'petra', 'seed ' + seed);
    // guards
    assert.equal(b.respond('is petra the owner of the mill?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('how many people own something?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56ca job D: less/fewer and larger/smaller comparisons', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('does the crate hold less than the barrel?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('does the barrel hold less than the crate?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does the basket hold less than the box?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the crate larger than the box?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the crate larger than the barrel?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the basket smaller than the box?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the barrel as large as the box?', { seed }).text, 'yes', 'seed ' + seed);
    // guards
    assert.equal(b.respond('does the box hold fewer stones than the crate?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does the crate hold more than the box?', { seed }).text, 'yes', 'seed ' + seed);
  }
});

test('phase 56ca job E: smallest holder and held in', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which holder is the smallest?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('is the basket the smallest holder?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the barrel the smallest holder?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('what is held in the crate?', { seed }).text, 'nine stones', 'seed ' + seed);
    assert.equal(b.respond('what is held in the box?', { seed }).text, 'four stones', 'seed ' + seed);
    assert.equal(b.respond('what is held by the gate?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('what is held by the crate and the box?', { seed }).text, NOTICE, 'seed ' + seed);
    // guards
    assert.equal(b.respond('which holder is the largest?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('what is held by the crate?', { seed }).text, 'nine stones', 'seed ' + seed);
  }
});

test('phase 56ca job F: place and job, negative', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people in bergen are not bakers?', { seed }).text, 'selma, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people in turku are not nurses?', { seed }).text, 'milan', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen are not bakers?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('who in bergen is not a baker?', { seed }).text, 'selma, petra and otto', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which people in bergen are bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people in turku are nurses?', { seed }).text, 'nina', 'seed ' + seed);
  }
});

test('phase 56ca job G: colours', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which colours are in the store?', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('how many colours are in the store?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('name the colour of the gate', { seed }).text, 'green', 'seed ' + seed);
    // guards
    assert.equal(b.respond('what colour is the gate?', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('which things are green?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('name a colour?', { seed }).text, 'green', 'seed ' + seed);
  }
});
