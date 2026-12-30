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

test('phase 56bz job A: people who are not owners', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people own nothing?', { seed }).text, 'ravi, nina, otto, hari, selma and milan', 'seed ' + seed);
    assert.equal(b.respond('who owns nothing?', { seed }).text, 'ravi, nina, otto, hari, selma and milan', 'seed ' + seed);
    assert.equal(b.respond('which people own nothing at all?', { seed }).text, 'ravi, nina, otto, hari, selma and milan', 'seed ' + seed);
    assert.equal(b.respond('which people are not owners?', { seed }).text, 'ravi, nina, otto, hari, selma and milan', 'seed ' + seed);
    assert.equal(b.respond('how many people are not owners?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people are not owners of the mill?', { seed }).text, 'ravi, nina, otto, hari, selma and milan', 'seed ' + seed);
    // guards
    assert.equal(b.respond('how many people own nothing?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people own something?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people own the mill?', { seed }).text, 'petra', 'seed ' + seed);
  }
});

test('phase 56bz job B: which people own something', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people own something?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('who owns something?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('which people own a thing?', { seed }).text, 'petra', 'seed ' + seed);
    // guards
    assert.equal(b.respond('who owns the mill?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are owners?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56bz job C: things owned and things nobody owns', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things are owned?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('which things are owned by people?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things are owned?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things does nobody own?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel and the morning fog', 'seed ' + seed);
    assert.equal(b.respond('how many things does nobody own?', { seed }).text, 'seven', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which things are owned by petra?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('which things does ravi own?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things does petra own?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56bz job D: what is held by a thing', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('what is held by the crate?', { seed }).text, 'nine stones', 'seed ' + seed);
    assert.equal(b.respond('what is held by the box?', { seed }).text, 'four stones', 'seed ' + seed);
    assert.equal(b.respond('what is held by the mill?', { seed }).text, NOTICE, 'seed ' + seed);
    // guards
    assert.equal(b.respond('how many stones are held by the crate?', { seed }).text, 'nine stones', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the crate hold?', { seed }).text, 'nine', 'seed ' + seed);
  }
});

test('phase 56bz job E: yes no comparison and no negative difference', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('does the crate hold more than the box?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does the box hold more than the crate?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('does the crate hold more than the barrel?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the box holding more than the barrel?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the crate hold less than the barrel?', { seed }).text, NOTICE, 'seed ' + seed);
    // guards
    assert.equal(b.respond('does the crate hold nine stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does the mill hold more than the crate?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many stones does the box hold less than the crate?', { seed }).text, 'five stones', 'seed ' + seed);
  }
});

test('phase 56bz job F: most and fewest with holder and largest', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which holder holds the most stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which holder holds the fewest stones?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which holder is the largest?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('is the crate the largest holder?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the crate the biggest holder?', { seed }).text, 'yes', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which thing holds the most stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which thing holds the fewest stones?', { seed }).text, 'the basket', 'seed ' + seed);
  }
});

test('phase 56bz job G: place and job in one question', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people in bergen are bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people in turku are nurses?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen are nurses?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('who in bergen is a baker?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('who lives in bergen and not in turku?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    // guards
    assert.equal(b.respond('how many people live in bergen and are bakers?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
  }
});

test('phase 56bz job H: name a colour', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('name a colour?', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('name a colour that is in the store?', { seed }).text, 'green', 'seed ' + seed);
    // guards
    assert.equal(b.respond('name a thing?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('name a person?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('name a place?', { seed }).text, 'bergen', 'seed ' + seed);
  }
});