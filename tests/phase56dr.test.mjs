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

test('phase 56dr block A: class-or-place union', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers or in bergen?', { seed }).text, 'ravi, selma, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who is a nurse or in turku?', { seed }).text, 'nina and milan', 'seed ' + seed);
    assert.equal(b.respond('which people have a job or live in bergen?', { seed }).text, 'ravi, nina, otto, hari, selma and petra', 'seed ' + seed);
    assert.equal(b.respond('which people are nurses or live in bergen?', { seed }).text, 'nina, selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or in bergen?', { seed }).text, 'four', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are in turku or bergen?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people are nurses or tailors?', { seed }).text, 'nina and hari', 'seed ' + seed);
  }
});

test('phase 56dr block A2: place-first or job union', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people live in bergen or have a job?', { seed }).text, 'selma, ravi, petra, otto, nina and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen or have a job?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people live in turku or have a job?', { seed }).text, 'milan, nina, ravi, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people live in turku or have a job?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen or are bakers?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen or are bakers?', { seed }).text, 'four', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people have a job or in bergen?', { seed }).text, 'ravi, nina, otto, hari, selma and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job or in bergen?', { seed }).text, 'six', 'seed ' + seed);
  }
});

test('phase 56dr block B: negated job with a place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are not bakers and live in bergen?', { seed }).text, 'selma, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are not bakers and live in bergen?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many people are not bakers and are not in bergen?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers and are not in bergen?', { seed }).text, 'nina, hari and milan', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are in bergen and are not bakers?', { seed }).text, 'selma, petra and otto', 'seed ' + seed);
  }
});

test('phase 56dr block C: but in a pair', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are not bakers but are in bergen?', { seed }).text, 'selma, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people do not live in bergen but do live in turku?', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('which people do not live in turku but do live in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people live in bergen but not turku?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people have a job but are not in bergen?', { seed }).text, 'nina and hari', 'seed ' + seed);
  }
});

test('phase 56dr block D: thing union', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold nine stones or four stones?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold nine stones or four stones?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold nine stones or two stones?', { seed }).text, 'the crate and the basket', 'seed ' + seed);
    assert.equal(b.respond('how many things hold nine stones or two stones?', { seed }).text, 'two', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things are made of wood or tin?', { seed }).text, 'the gate and the kettle', 'seed ' + seed);
  }
});

test('phase 56dr block E: job with a negated job', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people have a job and are not bakers?', { seed }).text, 'nina, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job and are not bakers?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers and have a job?', { seed }).text, 'nina, otto and hari', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are not bakers?', { seed }).text, 'nina, otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('which people have a job and live in bergen?', { seed }).text, 'ravi and otto', 'seed ' + seed);
  }
});

test('phase 56dr block F: negated place with no job', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are not in bergen and have no job?', { seed }).text, 'milan', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people have no job and live in bergen?', { seed }).text, 'selma and petra', 'seed ' + seed);
    assert.equal(b.respond('which people have no job?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
  }
});
