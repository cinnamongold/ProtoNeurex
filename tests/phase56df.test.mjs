import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const STORE = [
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
  for (const line of STORE) b.respond(line, { seed: 7 });
  return b;
}

test('phase 56df job A: more wordings for has a job in a place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people who live in bergen have a job?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people who live in bergen have a job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people living in bergen have a job?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people living in bergen have a job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people from bergen have a job?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people from bergen have a job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people have a job in bergen?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people from turku have a job?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('how many people from turku have a job?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen have jobs?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen have jobs?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people in turku have jobs?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('how many people in turku have jobs?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen have a job?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen have a job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people in turku have a job?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('how many people in turku have a job?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people have a job?', { seed }).text, 'ravi, nina, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56df job B: people in a place with no job', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people in bergen have no job?', { seed }).text, 'selma and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen have no job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen do not have a job?', { seed }).text, 'selma and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen do not have a job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people in turku have no job?', { seed }).text, 'milan', 'seed ' + seed);
    assert.equal(b.respond('how many people in turku do not have a job?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people in the store have no job?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people in the store have no job?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people in oslo have no job?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many people in oslo have no job?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people have no job?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people have no job?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('who has no job?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
  }
});

test('phase 56df job C: a list of two places plus a job', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people in bergen and turku have a job?', { seed }).text, 'ravi, nina and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen and turku have a job?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen or turku have a job?', { seed }).text, 'ravi, nina and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen or turku have a job?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen and turku?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen and turku?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen or turku?', { seed }).text, 'six', 'seed ' + seed);
  }
});

test('phase 56df job D: same place, places, things in the store, bigger/smaller', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people live in the same place as ravi?', { seed }).text, 'selma, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people live in the same place as ravi?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people live in the same place as nina?', { seed }).text, 'milan', 'seed ' + seed);
    assert.equal(b.respond('how many people live in the same place as nina?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('what places are there?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('what things are in the store?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('which is bigger, the crate or the box?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which is larger, the crate or the box?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which is smaller, the crate or the box?', { seed }).text, 'the box', 'seed ' + seed);
    assert.equal(b.respond('which places are there?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('how many places are there?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things are in the store?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things are in the store?', { seed }).text, 'eight', 'seed ' + seed);
    assert.equal(b.respond('is the crate larger than the box?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('which holds more, the box or the barrel?', { seed }).text, 'neither, they both hold four stones', 'seed ' + seed);
  }
});

test('phase 56df job E: job words', () => {
  const allowed = new Set(['a baker', 'baker', 'a nurse', 'nurse', 'a pilot', 'pilot', 'a tailor', 'tailor']);
  for (const seed of SEEDS) {
    const b = setup();
    assert.ok(allowed.has(b.respond('name a job', { seed }).text), 'seed ' + seed);
    assert.equal(b.respond('which job does selma have?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('what job does selma have?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people have the same job?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which job does ravi have?', { seed }).text, 'baker', 'seed ' + seed);
    assert.equal(b.respond('how many different jobs are there?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many people work?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people work?', { seed }).text, 'ravi, nina, otto and hari', 'seed ' + seed);
  }
});

test('phase 56df job F: holder stone totals and hypothetical counts', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones do all the holders hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are the crate and the box holding?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are the crate, the box and the basket holding?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones would the crate hold with one more?', { seed }).text, 'ten', 'seed ' + seed);
    assert.equal(b.respond('how many stones would the crate hold with two more?', { seed }).text, 'eleven', 'seed ' + seed);
    assert.equal(b.respond('how many stones are the crate and the box holding together?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the crate hold?', { seed }).text, 'nine', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the crate and the box?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there in total?', { seed }).text, 'nineteen', 'seed ' + seed);
  }
});
