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

test('phase 56dq job A: who form of job-or list', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('who is a baker or a nurse?', { seed }).text, 'ravi and nina', 'seed ' + seed);
    assert.equal(b.respond('who are bakers or nurses?', { seed }).text, 'ravi and nina', 'seed ' + seed);
    assert.equal(b.respond('which people are a baker or a nurse?', { seed }).text, 'ravi and nina', 'seed ' + seed);
    assert.equal(b.respond('how many people are a baker or a nurse?', { seed }).text, 'two', 'seed ' + seed);
  }
});

test('phase 56dq job B: not A and not B for jobs', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are not bakers and not nurses?', { seed }).text, 'otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('who is not a baker and not a nurse?', { seed }).text, 'otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are not bakers and not nurses?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('how many people are neither bakers nor nurses?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('which people are neither bakers nor nurses?', { seed }).text, 'otto, hari, selma, milan and petra', 'seed ' + seed);
  }
});

test('phase 56dq job C: not in X and not in Y for places', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('who is not in bergen and not in turku?', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(b.respond('how many people are not in bergen and not in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('who is not in bergen or turku?', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(b.respond('which people do not live in bergen and turku?', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(b.respond('which people live in neither bergen nor turku?', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(b.respond('how many people are not in bergen or turku?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56dq job D: job and negated place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people have a job but are not in bergen?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(b.respond('which people have a job and are not in bergen?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(b.respond('which people have a job and do not live in bergen?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(b.respond('who has a job but does not live in bergen?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job but are not in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people have a job but are not in turku?', { seed }).text, 'ravi, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job but are not in turku?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers and not in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers and not in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers and not in turku?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers and not in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are nurses and not in bergen?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('which people are nurses and not in turku?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people are nurses and not in turku?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are tailors and not in bergen?', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(b.respond('which people do not live in bergen and have a job?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(b.respond('which people are not in bergen and have a job?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(b.respond('which people are not in turku and are nurses?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are not in turku and are tailors?', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen and have a job?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen and are not bakers?', { seed }).text, 'selma, petra and otto', 'seed ' + seed);
  }
});

test('phase 56dq job D2: reversed order and job not in place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people do not live in bergen and have a job?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people do not live in bergen and have a job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people are not in bergen and have a job?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people are not in bergen and have a job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people are not in turku and are nurses?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people are not in turku and are nurses?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are not in turku and are tailors?', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(b.respond('how many people are not in turku and are tailors?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers and not in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers and not in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers and not in turku?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers and not in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people have a job and not in bergen?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job and not in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people have a job and not in turku?', { seed }).text, 'ravi, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job and not in turku?', { seed }).text, 'three', 'seed ' + seed);
  }
});

test('phase 56dq job E: job first, place second', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers and in bergen?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers and in bergen?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen and are bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people are nurses and in turku?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('which people are in turku and are nurses?', { seed }).text, 'nina', 'seed ' + seed);
  }
});

test('phase 56dq job F: singular who form of same-job pair', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('who is a baker and a tailor?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers and tailors?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers and tailors?', { seed }).text, 'none', 'seed ' + seed);
  }
});
