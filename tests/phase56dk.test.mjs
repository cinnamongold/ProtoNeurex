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

const THREE_BAKER_STORE = [...BASE_STORE, 'hari is a baker', 'nina is a baker'];

const SEEDS = [1, 2, 3, 4, 5, 6];

const NOTICE = "The system doesn't know how to respond. Double-tap to teach it";

function setup(store) {
  const b = new Brain({ seed: 1 });
  for (const line of store) b.respond(line, { seed: 7 });
  return b;
}

test('phase 56dk job A: made-of wordings and material list with union', () => {
  for (const seed of SEEDS) {
    const b = setup(BASE_STORE);
    assert.equal(b.respond('which things are made of wood, tin or stone?', { seed }).text, 'the gate, the kettle and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things are made of wood, tin or stone?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things are made of stone or tin?', { seed }).text, 'the kettle and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things are made of tin?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('list every material', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('name every material', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('what are the materials?', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    // guards
    assert.equal(b.respond('what materials are there?', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('which materials are there?', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('name a material', { seed }).text, 'wood', 'seed ' + seed);
  }
});

test('phase 56dk job B: owner wordings', () => {
  for (const seed of SEEDS) {
    const b = setup(BASE_STORE);
    assert.equal(b.respond('how many things have no owner?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('which things have no owner?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel and the morning fog', 'seed ' + seed);
    assert.equal(b.respond('how many owners live in bergen?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which owners live in bergen?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('who owns something in bergen?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('is petra the owner of the crate?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is anyone the owner of the gate?', { seed }).text, 'no', 'seed ' + seed);
    // guards
    assert.equal(b.respond('how many people own something in bergen?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('who is the owner of the mill?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('who is the owner of the gate?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people do not own anything?', { seed }).text, 'ravi, nina, otto, hari, selma and milan', 'seed ' + seed);
    assert.equal(b.respond('how many things does nobody own?', { seed }).text, 'seven', 'seed ' + seed);
  }
});

test('phase 56dk job C: sharing a job in the other direction', () => {
  for (const seed of SEEDS) {
    const base = setup(BASE_STORE);
    const three = setup(THREE_BAKER_STORE);
    assert.equal(three.respond('who does ravi share a job with?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(three.respond('who does hari share a job with?', { seed }).text, 'ravi and nina', 'seed ' + seed);
    assert.equal(three.respond('which people does ravi share a job with?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(base.respond('who does ravi share a job with?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(base.respond('who does hari share a job with?', { seed }).text, 'none', 'seed ' + seed);
    // guards
    assert.equal(three.respond('who shares a job with ravi?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(three.respond('how many people share a job with ravi?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(base.respond('which people share a job with ravi?', { seed }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56dk job D: jobs in a place remaining wordings', () => {
  for (const seed of SEEDS) {
    const b = setup(BASE_STORE);
    assert.equal(b.respond('what jobs do people have in bergen?', { seed }).text, 'a baker and a pilot', 'seed ' + seed);
    assert.equal(b.respond('which jobs do the people in turku have?', { seed }).text, 'a nurse', 'seed ' + seed);
    assert.equal(b.respond('how many jobs are there in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many jobs are there in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which jobs do people in bergen and turku have?', { seed }).text, 'a baker, a nurse and a pilot', 'seed ' + seed);
    assert.equal(b.respond('how many jobs do people in bergen and turku have?', { seed }).text, 'three', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which jobs do people in bergen have?', { seed }).text, 'a baker and a pilot', 'seed ' + seed);
    assert.equal(b.respond('how many jobs do people in turku have?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many jobs do people in oslo have?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which jobs do people in oslo have?', { seed }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56dk job E: the same amount wordings', () => {
  for (const seed of SEEDS) {
    const b = setup(BASE_STORE);
    assert.equal(b.respond('which things hold the same amount of stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold the same amount as the barrel?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things hold the same number as the barrel?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('do the box and the barrel hold the same amount?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('do the crate and the box hold the same amount?', { seed }).text, 'no', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which things hold the same number of stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold the same amount as each other?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold the same number as each other?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which holders hold the same amount?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
  }
});

test('phase 56dk job F: stone totals with all', () => {
  for (const seed of SEEDS) {
    const b = setup(BASE_STORE);
    assert.equal(b.respond('how many stones do all the holders have?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all holders hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the things hold together?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are held by all the holders?', { seed }).text, 'nineteen', 'seed ' + seed);
    // guards
    assert.equal(b.respond('how many stones do the holders hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all the things hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the crate and the box have?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the crate hold?', { seed }).text, 'nine', 'seed ' + seed);
  }
});

test('phase 56dk job G: small single-fact wordings', () => {
  for (const seed of SEEDS) {
    const b = setup(BASE_STORE);
    assert.equal(b.respond('is the kettle green?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is the mill green?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('what material is the kettle?', { seed }).text, 'tin', 'seed ' + seed);
    assert.equal(b.respond('what material is the gate?', { seed }).text, 'wood', 'seed ' + seed);
    assert.equal(b.respond('where do people live?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('what place does ravi live in?', { seed }).text, 'bergen', 'seed ' + seed);
    // guards
    assert.equal(b.respond('is the gate green?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('what colour is the gate?', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('which things are green?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('which places do people live in?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('which place does ravi live in?', { seed }).text, 'bergen', 'seed ' + seed);
    assert.equal(b.respond('which people live in the same place as ravi?', { seed }).text, 'selma, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('what material is the kettle made of?', { seed }).text, 'tin', 'seed ' + seed);
  }
});

test('phase 56dk job H: duplicated conversions removed', () => {
  for (const seed of SEEDS) {
    const b = setup(BASE_STORE);
    assert.equal(b.respond('list the materials', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('name the materials', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('list the colours', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('name the colours', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('list the places', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('name the places', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('list the owners', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('name the owners', { seed }).text, 'petra', 'seed ' + seed);
  }
});
