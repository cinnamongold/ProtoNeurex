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

test('phase 56bo job A: location and, same place, superlatives, compound, neither, store count', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people live in bergen and turku?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people live in turku and bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen or turku?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people live in the same place as ravi?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('who lives in the same place as ravi?', { seed }).text, 'selma, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people live in the same place as milan?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('who lives in the same place as milan?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('who holds the most stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('who holds the fewest stones?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold stones but are not made of wood?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many people are neither bakers nor nurses?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('which people are neither bakers nor nurses?', { seed }).text, 'otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are there in the store?', { seed }).text, 'seven', 'seed ' + seed);
  }
});

test('phase 56bo job B: category counts, but not, job list, nurse turku, total people, pair comparison', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many bakers are there?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many nurses are there?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many pilots are there?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many tailors are there?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers but not nurses?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers but not nurses?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people have a job?', { seed }).text, 'ravi, nina, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('how many nurses live in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which nurse lives in turku?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('what is the total number of people?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('which thing holds more stones, the crate or the box?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which thing holds fewer stones, the box or the crate?', { seed }).text, 'the box', 'seed ' + seed);
  }
});

test('phase 56bo job C: totals with between them, altogether and fronted phrase', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones do the crate, the box and the basket hold between them?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('what do the crate and the box hold between them?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the four holders have between them?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all the holders have between them?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones altogether do the things hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('across all the things, how many stones are there?', { seed }).text, 'nineteen', 'seed ' + seed);
  }
});