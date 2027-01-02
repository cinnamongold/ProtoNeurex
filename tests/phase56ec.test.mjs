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

function setup() {
  const b = new Brain({ seed: 1 });
  for (const line of BASE_STORE) b.respond(line, { seed: 7 });
  return b;
}

test('phase 56ec block A: intersection with an empty side gives none', () => {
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
  }
});

test('phase 56ec block B: place-and-place intersection', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are in bergen and in oslo?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen and in oslo?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are in turku and in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen and in turku?', { seed }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56ec block C: negated job nobody has', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are not doctors?', { seed }).text, 'selma, milan, ravi, nina, petra, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people are not doctors?', { seed }).text, 'seven', 'seed ' + seed);
  }
});

test('phase 56ec block D: no hand-written doctor shortcut', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are doctors?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people are doctors?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are plumbers?', { seed }).text, "The system doesn't know how to respond. Double-tap to teach it", 'seed ' + seed);
    assert.equal(b.respond('how many people are plumbers?', { seed }).text, "The system doesn't know how to respond. Double-tap to teach it", 'seed ' + seed);
  }
});

test('phase 56ec guards', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are in turku and are nurses?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers and in bergen?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people are nurses and in turku?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers and live in bergen?', { seed }).text, 'selma, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which things hold nine stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers?', { seed }).text, 'nina, otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or doctors?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people are doctors or bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people are doctors and in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers and nurses?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers and bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many things hold no less than four?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people have a job or live in bergen?', { seed }).text, 'ravi, nina, otto, hari, selma and petra', 'seed ' + seed);
  }
});

test('phase 56ec block E: bare class-list union fragment', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('bakers or doctors', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('doctors or bakers', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('nurses or doctors', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('doctors or nurses', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('plumbers or doctors', { seed }).text, "The system doesn't know how to respond. Double-tap to teach it", 'seed ' + seed);
    assert.equal(b.respond('bakers and nurses', { seed }).text, 'none', 'seed ' + seed);
  }
});
