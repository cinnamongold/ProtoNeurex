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

test('phase 56du block A: comma-or in stone-holder union', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold nine, or two stones?', { seed }).text, 'the crate and the basket', 'seed ' + seed);
    assert.equal(b.respond('how many things hold nine, or two stones?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things hold four, or two stones?', { seed }).text, 'the box, the barrel and the basket', 'seed ' + seed);
    assert.equal(b.respond('how many things hold four, or two stones?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold nine, or four stones?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold nine, or three stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold nine, or three stones?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56du block B: thick in thing property union', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things are green or thick?', { seed }).text, 'the gate and the morning fog', 'seed ' + seed);
    assert.equal(b.respond('how many things are green or thick?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things are made of wood or thick?', { seed }).text, 'the gate and the morning fog', 'seed ' + seed);
    assert.equal(b.respond('which things are thick or green?', { seed }).text, 'the gate and the morning fog', 'seed ' + seed);
    assert.equal(b.respond('which things are green or thick or made of wood?', { seed }).text, 'the gate and the morning fog', 'seed ' + seed);
    assert.equal(b.respond('which things are green, or thick?', { seed }).text, 'the gate and the morning fog', 'seed ' + seed);
    assert.equal(b.respond('how many things are thick or made of wood?', { seed }).text, 'two', 'seed ' + seed);
  }
});

test('phase 56du block C: comma-or notice rule', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers, or painters?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which people are bakers, or painters, or nurses?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers, or painters?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('who is a baker, or a painter?', { seed }).text, NOTICE, 'seed ' + seed);
  }
});

test('phase 56du block D: place list with repeated in', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are in bergen, or in turku?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen, or in turku?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people are in oslo, or in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are in oslo, or in bergen?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen or in turku?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
  }
});

test('phase 56du block E: guards unchanged', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold nine or two stones?', { seed }).text, 'the crate and the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold four, two, or nine stones?', { seed }).text, 'the box, the barrel, the basket and the crate', 'seed ' + seed);
    assert.equal(b.respond('which things are green or purple?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which things are solid or green?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which things are made of wood or paint?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which people are bakers, or nurses?', { seed }).text, 'ravi and nina', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen, turku, or oslo?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or in oslo?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people are in oslo, or bakers?', { seed }).text, 'ravi', 'seed ' + seed);
  }
});
