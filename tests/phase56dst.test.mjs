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

test('phase 56dst block A: empty parts in three-part unions', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers or nurses or in oslo?', { seed }).text, 'ravi and nina', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or nurses or in oslo?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people live in oslo or in bergen or are nurses?', { seed }).text, 'selma, ravi, petra, otto and nina', 'seed ' + seed);
    assert.equal(b.respond('how many people live in oslo or in bergen or are nurses?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('which people live in oslo or in turku or have no job?', { seed }).text, 'milan, nina, selma and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people live in oslo or in turku or have no job?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or in bergen or in oslo?', { seed }).text, 'ravi, selma, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or in bergen or in oslo?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people have a job or live in turku or in oslo?', { seed }).text, 'ravi, nina, otto, hari and milan', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job or live in turku or in oslo?', { seed }).text, 'five', 'seed ' + seed);
  }
});

test('phase 56dst block B: unknown parts in three-part unions', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers or nurses or painters?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or nurses or painters?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or painters or in bergen?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or painters or in bergen?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or nurses or in the mill?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or nurses or in the mill?', { seed }).text, NOTICE, 'seed ' + seed);
  }
});

test('phase 56dst block C: negated parts in unions', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people have no job or have a job?', { seed }).text, 'selma, milan, petra, ravi, nina, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people have no job or have a job?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('which people have a job or have no job?', { seed }).text, 'ravi, nina, otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job or have no job?', { seed }).text, 'seven', 'seed ' + seed);
  }
});

test('phase 56dst block D: already-passing rows unchanged', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people have no job or are nurses or in bergen?', { seed }).text, 'selma, milan, petra, nina, ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people have no job or are nurses or in bergen?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers or are nurses?', { seed }).text, 'nina, otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are not bakers or are nurses?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people live in oslo or are nurses?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('how many people live in oslo or are nurses?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen or turku or oslo?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen or turku or oslo?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which things are made of wood or tin or stone?', { seed }).text, 'the gate, the kettle and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things are made of wood or tin or stone?', { seed }).text, 'three', 'seed ' + seed);
  }
});
