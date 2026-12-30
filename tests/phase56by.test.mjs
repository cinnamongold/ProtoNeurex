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

test('phase 56by job A: not in place matches do not live in place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are not in bergen?', { seed }).text, 'milan, nina and hari', 'seed ' + seed);
    assert.equal(b.respond('which people are not in turku?', { seed }).text, 'selma, ravi, petra, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people are not in bergen?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many people are not in turku?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('who is not in bergen?', { seed }).text, 'milan, nina and hari', 'seed ' + seed);
    assert.equal(b.respond('who is not in turku?', { seed }).text, 'selma, ravi, petra, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('which people are not in bergen or turku?', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(b.respond('how many people are not in bergen or turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people are neither in bergen nor in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('who does not live in bergen?', { seed }).text, 'milan, nina and hari', 'seed ' + seed);
  }
});

test('phase 56by job B: and not in place counts', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people live in bergen and not in turku?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen and not in turku?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many people live in turku and not in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen and turku?', { seed }).text, 'six', 'seed ' + seed);
  }
});

test('phase 56by job C: who is in place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('who is in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who is in turku?', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who lives in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
  }
});

test('phase 56by job D: owner counts over people', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people own something?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people own a thing?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people are owners?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people own nothing?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people own the mill?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things does petra own?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things does ravi own?', { seed }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56by job E: things owned by a person', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things does petra own?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('which of the things does petra own?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('which things are owned by petra?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('what does petra own?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('which things does ravi own?', { seed }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56by job F: held in total wording', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones are held in total?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are held altogether?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there in all?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('what is the total number of stones?', { seed }).text, 'nineteen', 'seed ' + seed);
  }
});

test('phase 56by job G: comparison without stones', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which holds more, the crate or the box?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which holds fewer, the crate or the box?', { seed }).text, 'the box', 'seed ' + seed);
    assert.equal(b.respond('which holds less, the crate or the box?', { seed }).text, 'the box', 'seed ' + seed);
    assert.equal(b.respond('which holds more, the box or the barrel?', { seed }).text, 'neither, they both hold four stones', 'seed ' + seed);
    assert.equal(b.respond('which holds more stones, the crate or the box?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which holds more, the crate or the mill?', { seed }).text, NOTICE, 'seed ' + seed);
  }
});
