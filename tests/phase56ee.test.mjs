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
const NOTICE = "The system doesn't know how to respond. Double-tap to teach it";

function setup() {
  const b = new Brain({ seed: 1 });
  for (const line of BASE_STORE) b.respond(line, { seed: 7 });
  return b;
}

test('phase 56ee block A: yes when such a person exists', () => {
  for (const seed of SEEDS) {
    const b = setup();
    for (const q of [
      'are there any bakers?',
      'are there any nurses?',
      'are there any tailors?',
      'are there any pilots?',
      'are there bakers?',
      'any bakers?',
      'is there a baker?'
    ]) {
      assert.equal(b.respond(q, { seed }).text, 'yes', 'seed ' + seed + ' ' + q);
    }
  }
});

test('phase 56ee block B: no when the class is known and empty', () => {
  for (const seed of SEEDS) {
    const b = setup();
    for (const q of [
      'are there any doctors?',
      'is there a doctor?',
      'is anyone a doctor?'
    ]) {
      assert.equal(b.respond(q, { seed }).text, 'no', 'seed ' + seed + ' ' + q);
    }
  }
});

test('phase 56ee block C: unknown words still decline', () => {
  for (const seed of SEEDS) {
    const b = setup();
    for (const q of [
      'are there any farmers?',
      'is there a farmer?',
      'is anyone a farmer?',
      'are there any things made of metal?',
      'are there any purple things?'
    ]) {
      assert.equal(b.respond(q, { seed }).text, NOTICE, 'seed ' + seed + ' ' + q);
    }
  }
});

test('phase 56ee block D: places and things that exist', () => {
  for (const seed of SEEDS) {
    const b = setup();
    for (const q of [
      'are there any people in bergen?',
      'does anyone live in bergen?',
      'does anyone live in turku?',
      'are there any things made of tin?'
    ]) {
      assert.equal(b.respond(q, { seed }).text, 'yes', 'seed ' + seed + ' ' + q);
    }
  }
});

test('phase 56ee block E: the false answer', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('does anyone own the mill?', { seed }).text, 'yes', 'seed ' + seed);
  }
});

test('phase 56ee block F: guards that must not move', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('is the gate green?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the gate red?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('does ravi live in bergen?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('are there any green things?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is anyone a baker?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are doctors?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people are doctors?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things are made of tin?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen?', { seed }).text, 'four', 'seed ' + seed);
  }
});
