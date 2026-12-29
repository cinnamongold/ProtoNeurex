import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const STORE = [
  'ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor',
  'selma lives in bergen', 'milan lives in turku', 'ravi lives in bergen', 'nina lives in turku',
  'the gate is green', 'the gate is made of wood', 'the kettle is made of tin',
  'the crate holds nine stones', 'the box holds four stones', 'the basket holds two stones',
  'the barrel holds four stones', 'the morning fog is thick', 'petra is the owner of the mill',
  'petra lives in bergen', 'the mill is made of stone', 'otto lives in bergen'
];

function setup() {
  const b = new Brain({ seed: 1 });
  for (const line of STORE) b.respond(line, { seed: 7 });
  return b;
}

const SEEDS = [1, 2, 3, 4, 5, 6];
const NONHOLDERS = 'the gate, the kettle, the morning fog and the mill';

test('phase 56bm job A: three-subject and total-number wordings', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones are in the crate, the box and the basket in total?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the crate, the box and the basket altogether?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the crate, the box and the basket together?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there altogether in the crate, the box and the basket?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there in total in the crate, the box and the basket?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('what is the total number of stones in the crate and the box?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('what is the total number of stones in all the things?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('how many stones do the crate, the box and the basket hold in total?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the crate and the box hold altogether?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there in total?', { seed }).text, 'nineteen', 'seed ' + seed);
  }
});

test('phase 56bm job B: people with no job', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people do not have jobs?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('who does not have a job?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('who has no job?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('which people have no jobs?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('which people are without jobs?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people have no jobs?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many people have no job?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many people do not have a job?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people have no job?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people work?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56bm job C: at all and whatsoever on the negative side', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things do not hold stones at all?', { seed }).text, NONHOLDERS, 'seed ' + seed);
    assert.equal(b.respond('how many things do not hold stones at all?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things hold no stones whatsoever?', { seed }).text, NONHOLDERS, 'seed ' + seed);
    assert.equal(b.respond('which things hold exactly no stones?', { seed }).text, NONHOLDERS, 'seed ' + seed);
    assert.equal(b.respond('which things hold no stones at all?', { seed }).text, NONHOLDERS, 'seed ' + seed);
    assert.equal(b.respond('how many things hold no stones at all?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things hold no stones?', { seed }).text, NONHOLDERS, 'seed ' + seed);
  }
});

test('phase 56bm job D: intensifier wordings', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold a lot more than four stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which things hold way more than four stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold a lot more than four stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things hold just over four stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which things hold far more than four stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which things hold much more than four stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold far more than four stones?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56bm job E: equal and same-number holdings', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('is the crate holding as many stones as the box?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is the crate holding the same number of stones as the box?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is the box holding the same number of stones as the barrel?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the box holding as many stones as the ladder?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('is the crate holding more stones than the box?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the box holding fewer stones than the crate?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the basket holding fewer stones than the barrel?', { seed }).text, 'yes', 'seed ' + seed);
  }
});

test('phase 56bm job F: all the things totals with extra words', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones do all the things in the store hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all of them hold in total?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all the things hold altogether?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all the things hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all these things hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all of the things hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('do all the things hold stones?', { seed }).text, 'yes', 'seed ' + seed);
  }
});
