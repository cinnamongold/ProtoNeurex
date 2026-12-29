import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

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

test('phase 56bn job A: totals, passive and word order', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('what is the total number of stones in all the things?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('what is the total number of stones in the crate?', { seed }).text, 'nine', 'seed ' + seed);
    assert.equal(b.respond('what is the total number of stones in the store?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('what is the total number of stones held by all the things?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are held by all the things?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are held by the crate and the box?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are held altogether by the crate, the box and the basket?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones in total are in the crate, the box and the basket?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are held by the crate?', { seed }).text, 'nine stones', 'seed ' + seed);
  }
});

test('phase 56bn job B: difference wordings', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones does the crate hold more than the box?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('what is the difference in stones between the crate and the box?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('what is the difference between the crate and the box?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
  }
});

test('phase 56bn job C: equality over pair and multi-subject forms', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('do the box and the barrel hold the same number of stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('are the box and the barrel holding the same number of stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('are the box and the basket holding the same number of stones?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('are the box, the barrel and the basket all holding the same number of stones?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('are the crate, the box, the basket and the barrel all holding the same number of stones?', { seed }).text, 'no', 'seed ' + seed);
  }
});

test('phase 56bn job D: category counts and negated counts', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people are bakers or nurses?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many bakers and nurses are there?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many people are not bakers?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers?', { seed }).text, 'nina, otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are not tailors?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people do not live in bergen?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('who does not live in bergen?', { seed }).text, 'milan, nina and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people do not live in turku?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('who does not live in turku?', { seed }).text, 'selma, ravi, petra, otto and hari', 'seed ' + seed);
  }
});

test('phase 56bn job E: yes/no on totals', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('do the crate and the box hold thirteen stones altogether?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the total number of stones nineteen?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the total number of stones twenty?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('do all the things hold nineteen stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('do all the things hold twenty stones?', { seed }).text, 'no', 'seed ' + seed);
  }
});

test('phase 56bn job F: superlatives with things/thing', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold the most stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which thing holds the fewest stones?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold the fewest stones?', { seed }).text, 'the basket', 'seed ' + seed);
  }
});
