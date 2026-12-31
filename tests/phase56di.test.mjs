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

const SEEDS = [1, 2, 3, 4, 5, 6];

const NOTICE = "The system doesn't know how to respond. Double-tap to teach it";

const JOBS_LIST = 'a baker, a nurse, a pilot and a tailor';
const THINGS_LIST = 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill';

function setup(store) {
  const b = new Brain({ seed: 1 });
  for (const line of store) b.respond(line, { seed: 7 });
  return b;
}

test('phase 56di job A: which people share a job', () => {
  for (const seed of SEEDS) {
    const base = setup(BASE_STORE);
    const extra = setup(EXTRA_STORE);
    // extra store
    assert.equal(extra.respond('which people share a job?', { seed }).text, 'ravi and hari', 'seed ' + seed);
    assert.equal(extra.respond('which people do the same job?', { seed }).text, 'ravi and hari', 'seed ' + seed);
    assert.equal(extra.respond('who shares a job with ravi?', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(extra.respond('which people share a job with hari?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(extra.respond('who does the same job as ravi?', { seed }).text, 'hari', 'seed ' + seed);
    // base store
    assert.equal(base.respond('which people share a job?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(base.respond('which people do the same job?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(base.respond('which people share jobs?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(base.respond('who shares a job?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(base.respond('who shares the same job?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(base.respond('who shares a job with nina?', { seed }).text, 'none', 'seed ' + seed);
    // guards both
    assert.equal(base.respond('which people have the same job?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(extra.respond('which people have the same job?', { seed }).text, 'ravi and hari', 'seed ' + seed);
    assert.equal(base.respond('which people have the same job as nina?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(extra.respond('which people have the same job as nina?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(base.respond('who has the same job as otto?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(extra.respond('who has the same job as otto?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(base.respond('who has the same job as ravi?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(extra.respond('who has the same job as ravi?', { seed }).text, 'hari', 'seed ' + seed);
  }
});

test('phase 56di job B: how many people share a job', () => {
  for (const seed of SEEDS) {
    const base = setup(BASE_STORE);
    const extra = setup(EXTRA_STORE);
    // extra store
    assert.equal(extra.respond('how many people share a job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(extra.respond('how many people do the same job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(extra.respond('how many people share the same job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(extra.respond('how many people have the same job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(extra.respond('how many people do the same job as hari?', { seed }).text, 'one', 'seed ' + seed);
    // base store
    assert.equal(base.respond('how many people share a job?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(base.respond('how many people do the same job?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(base.respond('how many people share the same job?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(base.respond('how many people have the same job?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(base.respond('how many people have the same job as ravi?', { seed }).text, 'none', 'seed ' + seed);
    // guards
    assert.equal(extra.respond('how many people have the same job as ravi?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(base.respond('how many people have a job?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(extra.respond('how many people have a job?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56di job C: same-job yes/no and which form', () => {
  for (const seed of SEEDS) {
    const base = setup(BASE_STORE);
    const extra = setup(EXTRA_STORE);
    // extra store
    assert.equal(extra.respond('does hari have the same job as ravi?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(extra.respond('which people share a job with hari?', { seed }).text, 'ravi', 'seed ' + seed);
    // base store
    assert.equal(base.respond('does hari have the same job as nina?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(base.respond('does ravi have the same job as otto?', { seed }).text, 'no', 'seed ' + seed);
    // both stores
    assert.equal(base.respond('do ravi and otto have the same job?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(extra.respond('do ravi and otto have the same job?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(base.respond('do ravi and nina have the same job?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(extra.respond('do ravi and nina have the same job?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(extra.respond('do ravi and hari have the same job?', { seed }).text, 'yes', 'seed ' + seed);
    // guards
    assert.equal(base.respond('which people have the same job as ravi?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(extra.respond('which people have the same job as ravi?', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(base.respond('how many people have the same job as ravi?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(extra.respond('how many people have the same job as ravi?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56di job D: job list wordings', () => {
  for (const seed of SEEDS) {
    const b = setup(BASE_STORE);
    assert.equal(b.respond('list the jobs', { seed }).text, JOBS_LIST, 'seed ' + seed);
    assert.equal(b.respond('list all the jobs', { seed }).text, JOBS_LIST, 'seed ' + seed);
    assert.equal(b.respond('name the jobs', { seed }).text, JOBS_LIST, 'seed ' + seed);
    assert.equal(b.respond('what are the jobs?', { seed }).text, JOBS_LIST, 'seed ' + seed);
    assert.equal(b.respond('what jobs do people have?', { seed }).text, JOBS_LIST, 'seed ' + seed);
    assert.equal(b.respond('how many jobs do people have?', { seed }).text, 'four', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which jobs are there?', { seed }).text, JOBS_LIST, 'seed ' + seed);
    assert.equal(b.respond('what jobs are there?', { seed }).text, JOBS_LIST, 'seed ' + seed);
    assert.equal(b.respond('how many jobs are there?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('name a job', { seed }).text, 'a baker', 'seed ' + seed);
    assert.equal(b.respond('which job does ravi have?', { seed }).text, 'baker', 'seed ' + seed);
  }
});

test('phase 56di job E: things list wordings', () => {
  for (const seed of SEEDS) {
    const b = setup(BASE_STORE);
    assert.equal(b.respond('list the things', { seed }).text, THINGS_LIST, 'seed ' + seed);
    assert.equal(b.respond('name the things', { seed }).text, THINGS_LIST, 'seed ' + seed);
    // guards
    assert.equal(b.respond('list all the things', { seed }).text, THINGS_LIST, 'seed ' + seed);
    assert.equal(b.respond('name all the things', { seed }).text, THINGS_LIST, 'seed ' + seed);
    assert.equal(b.respond('what things does the store have?', { seed }).text, THINGS_LIST, 'seed ' + seed);
    assert.equal(b.respond('what things are there?', { seed }).text, THINGS_LIST, 'seed ' + seed);
  }
});

test('phase 56di job F: the fewest', () => {
  for (const seed of SEEDS) {
    const b = setup(BASE_STORE);
    assert.equal(b.respond('which thing holds the fewest?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which holder holds the fewest?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which thing holds the fewest stones?', { seed }).text, 'the basket', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which holder holds the least?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which holders hold the least?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which holders hold the least stones?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which holders hold the most?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which thing holds the most stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold more than the basket?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which holders hold more than the basket?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
  }
});
