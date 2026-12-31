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

const EXTRA_STORE = [...BASE_STORE, 'hari is a baker'];
const THREE_BAKER_STORE = [...BASE_STORE, 'hari is a baker', 'nina is a baker'];

const SEEDS = [1, 2, 3, 4, 5, 6];

const NOTICE = "The system doesn't know how to respond. Double-tap to teach it";

const JOBS_LIST = 'a baker, a nurse, a pilot and a tailor';

function setup(store) {
  const b = new Brain({ seed: 1 });
  for (const line of store) b.respond(line, { seed: 7 });
  return b;
}

test('phase 56dj job A: material list wordings', () => {
  for (const seed of SEEDS) {
    const b = setup(BASE_STORE);
    assert.equal(b.respond('list the materials', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('name the materials', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('what materials are there?', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('which materials are there?', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('how many materials are there?', { seed }).text, 'three', 'seed ' + seed);
    // guards
    assert.equal(b.respond('name a material', { seed }).text, 'wood', 'seed ' + seed);
    assert.equal(b.respond('name two materials', { seed }).text, 'wood and tin', 'seed ' + seed);
    assert.equal(b.respond('what material is the gate made of?', { seed }).text, 'wood', 'seed ' + seed);
    assert.equal(b.respond('how many things are made of wood?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56dj job B: colour, place and owner list wordings', () => {
  for (const seed of SEEDS) {
    const b = setup(BASE_STORE);
    assert.equal(b.respond('list the colours', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('name the colours', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('how many colours are there?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('list the places', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('name the places', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('list the owners', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('name the owners', { seed }).text, 'petra', 'seed ' + seed);
    // guards
    assert.equal(b.respond('what colours are there?', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('which thing is green?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('which places are there?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('what places are there?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('how many places are there?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people own a thing?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('how many owners are there?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56dj job C: share-a-job verb forms', () => {
  for (const seed of SEEDS) {
    const base = setup(BASE_STORE);
    const extra = setup(EXTRA_STORE);
    // extra store
    assert.equal(extra.respond('does hari share a job with ravi?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(extra.respond('does ravi share a job with hari?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(extra.respond('do ravi and hari share a job?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(extra.respond("who shares hari's job?", { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(extra.respond("which people share hari's job?", { seed }).text, 'ravi', 'seed ' + seed);
    // base store
    assert.equal(base.respond('does hari share a job with nina?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(base.respond('do ravi and nina share a job?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(base.respond('do hari and nina share a job?', { seed }).text, 'no', 'seed ' + seed);
    // guards
    assert.equal(extra.respond('who shares a job with hari?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(extra.respond('which people share a job with hari?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(extra.respond('does hari have the same job as ravi?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(base.respond('does hari have the same job as nina?', { seed }).text, 'no', 'seed ' + seed);
  }
});

test('phase 56dj job D: more than two people with one job', () => {
  for (const seed of SEEDS) {
    const b = setup(THREE_BAKER_STORE);
    const base = setup(BASE_STORE);
    assert.equal(b.respond('which people have the same job as ravi?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(b.respond('which people share a job with ravi?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(b.respond('who shares a job with ravi?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people have the same job as ravi?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many people share a job with ravi?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many people share a job with hari?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people share a job with hari?', { seed }).text, 'ravi and nina', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which people share a job?', { seed }).text, 'ravi, nina and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people share a job?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people have the same job as otto?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people have the same job as otto?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(base.respond('which people share a job with ravi?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(base.respond('how many people share a job with ravi?', { seed }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56dj job E: jobs in a place', () => {
  for (const seed of SEEDS) {
    const b = setup(BASE_STORE);
    assert.equal(b.respond('which jobs do people in bergen have?', { seed }).text, 'a baker and a pilot', 'seed ' + seed);
    assert.equal(b.respond('what jobs do people in bergen have?', { seed }).text, 'a baker and a pilot', 'seed ' + seed);
    assert.equal(b.respond('how many jobs do people in bergen have?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which jobs do people in turku have?', { seed }).text, 'a nurse', 'seed ' + seed);
    assert.equal(b.respond('how many jobs do people in turku have?', { seed }).text, 'one', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which people in bergen have a job?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen have a job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('list the jobs', { seed }).text, JOBS_LIST, 'seed ' + seed);
    assert.equal(b.respond('which people in oslo have a job?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many people in oslo have a job?', { seed }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56dj job F: different jobs and same amount', () => {
  for (const seed of SEEDS) {
    const b = setup(BASE_STORE);
    assert.equal(b.respond('how many different jobs do people have?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many different jobs are there?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things hold the same amount as each other?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold the same amount of stones as each other?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    // guards
    assert.equal(b.respond('how many jobs do people have?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things hold the same number as the barrel?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold the same number as each other?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
  }
});

test('phase 56dj job G: stone totals with have and reversed order', () => {
  for (const seed of SEEDS) {
    const b = setup(BASE_STORE);
    assert.equal(b.respond('how many stones do the crate and the box have?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the crate, the box and the basket have?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('the crate and the box hold how many stones?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('the crate, the box and the basket hold how many stones?', { seed }).text, 'fifteen', 'seed ' + seed);
    // guards
    assert.equal(b.respond('how many stones are in the crate and the box?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the crate hold?', { seed }).text, 'nine', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the holders hold?', { seed }).text, 'nineteen', 'seed ' + seed);
  }
});