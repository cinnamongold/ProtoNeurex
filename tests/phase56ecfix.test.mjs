import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const BASE_STORE = [
  'ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor',
  'selma lives in bergen', 'milan lives in turku', 'ravi lives in bergen', 'nina lives in turku',
  'the gate is green', 'the gate is made of wood', 'the kettle is made of tin',
  'the crate holds nine stones', 'the box holds four stones', 'the basket holds two stones',
  'the barrel holds four stones', 'the morning fog is thick', 'petra is the owner of the mill',
  'petra lives in bergen', 'the mill is made of stone', 'otto lives in bergen',
];

const SEEDS = [1, 2, 3, 4, 5, 6];

function setup() {
  const b = new Brain({ seed: 1 });
  for (const line of BASE_STORE) b.respond(line, { seed: 7 });
  return b;
}

test('phase 56ecfix block A: same-place AND', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are in bergen and in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen and in bergen?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people are in turku and in turku?', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('how many people are in turku and in turku?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people are in oslo and in oslo?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen and in oslo?', { seed }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56ecfix block B: unknown job words', () => {
  for (const seed of SEEDS) {
    const b = setup();
    for (const job of ['farmers', 'cooks', 'drivers']) {
      assert.equal(b.respond('which people are ' + job + '?', { seed }).text, "The system doesn't know how to respond. Double-tap to teach it", 'seed ' + seed + ' ' + job);
      assert.equal(b.respond('how many people are ' + job + '?', { seed }).text, "The system doesn't know how to respond. Double-tap to teach it", 'seed ' + seed + ' ' + job);
    }
    assert.equal(b.respond('which people are not farmers?', { seed }).text, "The system doesn't know how to respond. Double-tap to teach it", 'seed ' + seed);
    assert.equal(b.respond('how many people are not farmers?', { seed }).text, "The system doesn't know how to respond. Double-tap to teach it", 'seed ' + seed);
  }
});

test('phase 56ecfix block C: 56ec rows that must stay', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers and doctors?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are doctors and in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are tailors and doctors?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are pilots and doctors?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are doctors and tailors?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are in oslo and in turku?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold nine stones and four stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things hold nine stones and four stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen and in oslo?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen and in oslo?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are in turku and in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen and in turku?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are not doctors?', { seed }).text, 'selma, milan, ravi, nina, petra, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people are not doctors?', { seed }).text, 'seven', 'seed ' + seed);
  }
});

test('phase 56ecfix block D: guards', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers and bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people are nurses and nurses?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers and in bergen?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people are nurses and in turku?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen or in turku?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people are in oslo and in oslo?', { seed }).text, 'none', 'seed ' + seed);
  }
});
