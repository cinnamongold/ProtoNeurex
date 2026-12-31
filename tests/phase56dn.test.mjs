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

test('phase 56dn job A: people in multiple places', () => {
  for (const seed of SEEDS) {
    const b = setup(['the kettle lives in bergen']);
    assert.equal(b.respond('which people live in bergen and turku?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who lives in bergen or turku?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen or turku?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen and turku?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who is in bergen and turku?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen and turku?', { seed }).text, 'six', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people live in bergen and oslo?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who lives in bergen and oslo?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen and oslo?', { seed }).text, 'four', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people live in bergen and turku and oslo?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who lives in bergen and turku and oslo?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen, turku and oslo?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen and turku and oslo?', { seed }).text, 'six', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people live in oslo and paris?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('who lives in oslo and paris?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people live in oslo and paris?', { seed }).text, 'none', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup(['the kettle lives in bergen']);
    assert.equal(b.respond('who lives in bergen and turku?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who lives in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
  }
});

test('phase 56dn job B: people hold stones', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people hold nine stones?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which people hold four stones?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which people hold more than four stones?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which people hold fewer than nine stones?', { seed }).text, NOTICE, 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup(['ravi holds four stones', 'nina holds two stones']);
    assert.equal(b.respond('which people hold four stones?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people hold four stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people hold nine stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('who holds four stones?', { seed }).text, 'the box, the barrel and ravi', 'seed ' + seed);
    assert.equal(b.respond('which people hold fewer stones than the box?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('which people hold more stones than the box?', { seed }).text, 'none', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('who holds stones?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold stones?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold stones?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56dn job C: jobs in a place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which jobs are there in oslo?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many jobs are there in oslo?', { seed }).text, 'none', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which jobs are there in bergen?', { seed }).text, 'a baker and a pilot', 'seed ' + seed);
    assert.equal(b.respond('how many jobs are there in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which jobs are there in turku?', { seed }).text, 'a nurse', 'seed ' + seed);
    assert.equal(b.respond('how many jobs are there in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which jobs are there?', { seed }).text, 'a baker, a nurse, a pilot and a tailor', 'seed ' + seed);
    assert.equal(b.respond('how many jobs are there?', { seed }).text, 'four', 'seed ' + seed);
  }
});
