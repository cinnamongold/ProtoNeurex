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

test('phase 56ed block A: count form on an unknown word gives the notice', () => {
  for (const seed of SEEDS) {
    const b = setup();
    for (const q of [
      'how many people are farmers?',
      'how many people are plumbers?',
      'how many people are painters?',
      'how many people are cooks?',
      'how many people are drivers?',
      'how many things are made of iron?',
      'how many things are red?'
    ]) {
      assert.equal(b.respond(q, { seed }).text, NOTICE, 'seed ' + seed + ' ' + q);
    }
  }
});

test('phase 56ed block B: negated unknown word gives the notice in both forms', () => {
  for (const seed of SEEDS) {
    const b = setup();
    for (const q of [
      'which people are not farmers?',
      'how many people are not farmers?',
      'which people are not plumbers?',
      'how many people are not plumbers?'
    ]) {
      assert.equal(b.respond(q, { seed }).text, NOTICE, 'seed ' + seed + ' ' + q);
    }
  }
});

test('phase 56ed block C: combined forms agree', () => {
  for (const seed of SEEDS) {
    const b = setup();
    for (const q of [
      'how many people are in bergen and are farmers?',
      'how many people are farmers and in bergen?',
      'how many people are farmers or doctors?',
      'how many people are bakers or farmers?'
    ]) {
      assert.equal(b.respond(q, { seed }).text, NOTICE, 'seed ' + seed + ' ' + q);
    }
  }
});

test('phase 56ed block D: guards that must not move', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are doctors?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people are doctors?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are not doctors?', { seed }).text, 'selma, milan, ravi, nina, petra, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people are not doctors?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers?', { seed }).text, 'nina, otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are not bakers?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people are in oslo?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people are in oslo?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many things are made of tin?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or doctors?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or doctors?', { seed }).text, 'one', 'seed ' + seed);
  }
});