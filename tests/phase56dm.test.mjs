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

function setup(extra = []) {
  const b = new Brain({ seed: 1 });
  for (const line of BASE_STORE) b.respond(line, { seed: 7 });
  for (const line of extra) b.respond(line, { seed: 7 });
  return b;
}

test('phase 56dm job A: things are in a place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things are in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things are in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things are in turku?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things are in turku?', { seed }).text, 'none', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which people are in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are in turku?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things live in bergen?', { seed }).text, 'none', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup(['the kettle lives in bergen']);
    assert.equal(b.respond('which things are in bergen?', { seed }).text, 'the kettle', 'seed ' + seed);
    assert.equal(b.respond('how many things are in bergen?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things are in turku?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things are in turku?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things live in bergen?', { seed }).text, 'the kettle', 'seed ' + seed);
  }
});

test('phase 56dm job B: who holds stones (regression)', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('who holds stones?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many people hold stones?', { seed }).text, NOTICE, 'seed ' + seed);
    // guards
    assert.equal(b.respond('which things hold stones?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold stones?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56dm job C: people hold more or fewer stones', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people hold more stones than the box?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which people hold fewer stones than the box?', { seed }).text, NOTICE, 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup(['ravi holds nine stones']);
    assert.equal(b.respond('which people hold more stones than the box?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people hold more stones than the crate?', { seed }).text, 'none', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup(['ravi holds nine stones', 'nina holds two stones']);
    assert.equal(b.respond('which people hold more stones than the box?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people hold fewer stones than the box?', { seed }).text, 'nina', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold more stones than the box?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which things hold fewer stones than the crate?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
  }
});

test('phase 56dm job D: not made of wood or tin', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things are not made of wood or tin?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things are not made of wood or tin?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things are not made of tin or wood?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('which things are neither made of wood nor tin?', { seed }).text, 'the mill', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which things are not made of wood?', { seed }).text, 'the kettle and the mill', 'seed ' + seed);
    assert.equal(b.respond('which things are not made of tin?', { seed }).text, 'the gate and the mill', 'seed ' + seed);
    assert.equal(b.respond('which things are made of wood or tin?', { seed }).text, 'the gate and the kettle', 'seed ' + seed);
    assert.equal(b.respond('how many things are made of wood or tin?', { seed }).text, 'two', 'seed ' + seed);
  }
});

test('phase 56dm job E: jobs in a place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which jobs are there in bergen?', { seed }).text, 'a baker and a pilot', 'seed ' + seed);
    assert.equal(b.respond('which jobs are there in turku?', { seed }).text, 'a nurse', 'seed ' + seed);
    assert.equal(b.respond('how many jobs are there in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many jobs are there in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which jobs are there in oslo?', { seed }).text, 'none', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which jobs do people in bergen have?', { seed }).text, 'a baker and a pilot', 'seed ' + seed);
    assert.equal(b.respond('how many jobs do people in oslo have?', { seed }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56dm job F: owners', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('who are the owners?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('which owners are there?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('how many owners are there?', { seed }).text, 'one', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which people are owners?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('who is the owner of the mill?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('who is the owner of the gate?', { seed }).text, 'none', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup(['hari is the owner of the kettle']);
    assert.equal(b.respond('who are the owners?', { seed }).text, 'petra and hari', 'seed ' + seed);
  }
});

test('phase 56dm job G: people in multiple places', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('who lives in bergen and turku?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup(['the kettle lives in bergen']);
    assert.equal(b.respond('who lives in bergen and turku?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which things live in bergen?', { seed }).text, 'the kettle', 'seed ' + seed);
    assert.equal(b.respond('how many things live in bergen?', { seed }).text, 'one', 'seed ' + seed);
  }
});
