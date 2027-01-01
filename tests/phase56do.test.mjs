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

test('phase 56do job A: people-only stone superlatives', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people hold the most stones?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which people hold the fewest stones?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which people hold the same number of stones?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many people hold the most stones?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many people hold the fewest stones?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many people hold the same number of stones?', { seed }).text, NOTICE, 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup(['ravi holds four stones', 'nina holds four stones']);
    assert.equal(b.respond('which people hold the most stones?', { seed }).text, 'ravi and nina', 'seed ' + seed);
    assert.equal(b.respond('which people hold the fewest stones?', { seed }).text, 'ravi and nina', 'seed ' + seed);
    assert.equal(b.respond('which people hold the same number of stones?', { seed }).text, 'ravi and nina', 'seed ' + seed);
    assert.equal(b.respond('how many people hold the most stones?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many people hold the fewest stones?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many people hold the same number of stones?', { seed }).text, 'two', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('who holds the most stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which thing holds the most stones?', { seed }).text, 'the crate', 'seed ' + seed);
  }
});

test('phase 56do job B: and not for places', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people live in bergen and not turku?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people live in turku and not bergen?', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('who is in turku and not oslo?', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('which people work in bergen and not turku?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('who lives in bergen and not turku?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who lives in turku and not bergen?', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('who lives in turku and not oslo?', { seed }).text, 'milan and nina', 'seed ' + seed);
  }
});

test('phase 56do job C: do not live in X and Y', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people do not live in bergen and turku?', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(b.respond('how many people do not live in bergen and turku?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56do job D: singular thing property conjunction', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which thing is green and made of wood?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('which thing is made of wood and green?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('which thing is green and thick?', { seed }).text, NOTICE, 'seed ' + seed);
  }
});

test('phase 56do fix F2: and not work', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people live in bergen and not work?', { seed }).text, 'selma and petra', 'seed ' + seed);
    assert.equal(b.respond('which people live in turku and not work?', { seed }).text, 'milan', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen and not work?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people have a job and not live in turku?', { seed }).text, 'ravi, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen and have a job?', { seed }).text, 'ravi and otto', 'seed ' + seed);
  }
});

test('phase 56do fix F3: category conjunction', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers and not nurses?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers and not nurses?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers but not nurses?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people are nurses and not bakers?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('who is a baker and not a nurse?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen and turku have a job?', { seed }).text, 'ravi, nina and otto', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('which job does selma have?', { seed }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56dp A: do not hold people lists', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people do not hold stones?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people do not hold stones?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('who does not hold stones?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people do not hold four stones?', { seed }).text, 'selma, milan, ravi, nina, petra and otto', 'seed ' + seed);
  }
});

test('phase 56dp B: plural who are', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('who are bakers and not nurses?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('who are bakers but not nurses?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('who are nurses and not bakers?', { seed }).text, 'nina', 'seed ' + seed);
  }
});

test('phase 56dp C: who lives but not', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('who lives in bergen but not turku?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who lives in turku but not bergen?', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('who is in turku but not oslo?', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('who is in bergen but not turku?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who works in turku but not bergen?', { seed }).text, 'nina', 'seed ' + seed);
  }
});

test('phase 56dp D: not made of wood and tin', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things are not made of wood and tin?', { seed }).text, 'the mill', 'seed ' + seed);
  }
});

test('phase 56dp E: in bergen and not a baker', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are in bergen and not a baker?', { seed }).text, 'selma, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen and not a baker?', { seed }).text, 'three', 'seed ' + seed);
  }
});

test('phase 56dp F: things in bergen', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things are in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things are in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things live in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things live in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which thing lives in bergen?', { seed }).text, 'none', 'seed ' + seed);
  }
  for (const seed of SEEDS) {
    const b = setup(['the mill is in bergen']);
    assert.equal(b.respond('which things are in bergen?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things are in bergen?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things live in bergen?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things live in bergen?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which thing lives in bergen?', { seed }).text, 'the mill', 'seed ' + seed);
  }
});
