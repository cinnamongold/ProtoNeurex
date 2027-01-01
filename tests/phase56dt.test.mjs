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

test('phase 56dt block A: comma-or lists', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers, nurses, or pilots?', { seed }).text, 'ravi, nina and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers, nurses, or pilots?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people are pilots, bakers, or nurses?', { seed }).text, 'otto, ravi and nina', 'seed ' + seed);
    assert.equal(b.respond('how many people are pilots, bakers, or nurses?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers, or nurses, or pilots?', { seed }).text, 'ravi, nina and otto', 'seed ' + seed);
    assert.equal(b.respond('which things hold nine, four, or two stones?', { seed }).text, 'the crate, the box, the barrel and the basket', 'seed ' + seed);
  }
});

test('phase 56dt block B: bare class word after a place part', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are in turku or nurses or bakers?', { seed }).text, 'milan, nina and ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people are in turku or nurses or bakers?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen or bakers or nurses?', { seed }).text, 'selma, ravi, petra, otto and nina', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen or bakers or nurses?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen or bakers or nurses?', { seed }).text, 'selma, ravi, petra, otto and nina', 'seed ' + seed);
  }
});

test('phase 56dt block C: two-part unknown parts', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers or painters?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or painters?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which people are wizards or bakers?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen or wizards?', { seed }).text, NOTICE, 'seed ' + seed);
  }
});

test('phase 56dt block D: thing material union with unknown part', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things are made of wood or rubber?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many things are made of wood or rubber?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which things are green or made of rubber?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which things are made of rubber or glass or wood?', { seed }).text, NOTICE, 'seed ' + seed);
  }
});

test('phase 56dt block E: guards unchanged', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers or in oslo?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people are in turku or nurses?', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or nurses or pilots?', { seed }).text, 'ravi, nina and otto', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers, nurses or pilots?', { seed }).text, 'ravi, nina and otto', 'seed ' + seed);
    assert.equal(b.respond('which things hold two, four or nine stones?', { seed }).text, 'the basket, the box, the barrel and the crate', 'seed ' + seed);
    assert.equal(b.respond('which things are made of wood, tin or stone?', { seed }).text, 'the gate, the kettle and the mill', 'seed ' + seed);
    assert.equal(b.respond('which things are made of tin or wood?', { seed }).text, 'the gate and the kettle', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen or are bakers or are nurses?', { seed }).text, 'selma, ravi, petra, otto and nina', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen, turku, or oslo?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or nurses or painters?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which people have no job or have a job?', { seed }).text, 'selma, milan, petra, ravi, nina, otto and hari', 'seed ' + seed);
  }
});
