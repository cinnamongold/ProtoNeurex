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

test('phase 56ds block A: three-or-more part unions', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers or nurses or in bergen?', { seed }).text, 'ravi, nina, selma, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or nurses or in bergen?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or nurses or in turku?', { seed }).text, 'ravi, nina and milan', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or nurses or in turku?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen or turku or have a job?', { seed }).text, 'selma, ravi, petra, otto, milan, nina and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen or turku or have a job?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('which people have a job or live in bergen or turku?', { seed }).text, 'ravi, nina, otto, hari, selma, petra and milan', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job or live in bergen or turku?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen or have a job or are nurses?', { seed }).text, 'selma, ravi, petra, otto, nina and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen or have a job or are nurses?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people live in turku or bergen or have no job?', { seed }).text, 'milan, nina, selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people live in turku or bergen or have no job?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or nurses or pilots or in bergen?', { seed }).text, 'ravi, nina, otto, selma and petra', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or nurses or in bergen or in turku?', { seed }).text, 'ravi, nina, selma, petra, otto and milan', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or nurses or in bergen or in turku?', { seed }).text, 'six', 'seed ' + seed);
  }
});

test('phase 56ds block B: thing quantity union', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold two or four or nine stones?', { seed }).text, 'the basket, the box, the barrel and the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold two or four or nine stones?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56ds block C: guards unchanged', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers, nurses or pilots?', { seed }).text, 'ravi, nina and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers, nurses or pilots?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen or turku or oslo?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen or turku or oslo?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or nurses or tailors?', { seed }).text, 'ravi, nina and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or nurses or tailors?', { seed }).text, 'three', 'seed ' + seed);
  }
});
