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

function setup() {
  const b = new Brain({ seed: 1 });
  for (const line of STORE) b.respond(line, { seed: 7 });
  return b;
}

const SEEDS = [1, 2, 3, 4, 5, 6];
const NOTICE = "The system doesn't know how to respond. Double-tap to teach it";

test('phase 56br job A: three-way unions and and-forms', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers or nurses or pilots?', { seed }).text, 'ravi, nina and otto', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or tailors or pilots?', { seed }).text, 'ravi, hari and otto', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers and nurses?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or nurses?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers and nurses?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things are wooden or tin?', { seed }).text, 'the gate and the kettle', 'seed ' + seed);
    assert.equal(b.respond('how many things are wooden or tin?', { seed }).text, 'two', 'seed ' + seed);
  }
});

test('phase 56br job B: not A or B means neither', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people are not bakers or nurses?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers or nurses?', { seed }).text, 'otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are neither bakers nor nurses?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('which people are neither bakers nor nurses?', { seed }).text, 'otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are not bakers?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people are not tailors?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people are not tailors?', { seed }).text, 'ravi, nina, otto, selma, milan and petra', 'seed ' + seed);
  }
});

test('phase 56br job C: a job and a place in one question', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people live in bergen and have no job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen and have no job?', { seed }).text, 'selma and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen and do not have a job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many people do not have a job and live in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people do not have a job and live in bergen?', { seed }).text, 'selma and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people live in turku or have no job?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people live in turku or have no job?', { seed }).text, 'milan, nina, selma and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or live in turku?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or live in turku?', { seed }).text, 'ravi, milan and nina', 'seed ' + seed);
    assert.equal(b.respond('which people have no job and live in bergen?', { seed }).text, 'selma and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people have no job and live in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen or turku and have jobs?', { seed }).text, 'ravi, otto and nina', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen or turku and have jobs?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people have a job and live in bergen?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job and live in bergen?', { seed }).text, 'two', 'seed ' + seed);
  }
});

test('phase 56br job D: at most as many stones as a thing', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many things hold at most as many stones as the crate?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things hold at most as many stones as the crate?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold at most as many stones as the barrel?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold at most as many stones as the barrel?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold at most as many stones as the basket?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things hold at most as many stones as the basket?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('how many things hold at least as many stones as the box?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold at least as many stones as the box?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold at least as many stones as the crate?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things hold exactly as many stones as the crate?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things hold exactly as many stones as the crate?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold more stones than the mill?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56br job E: totals over a group and needed stones', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones do the crate, the box and the mill hold?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the crate, the box and the basket hold?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones would the crate and the box hold together?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the crate need to hold eleven?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many more stones does the crate need to hold eleven?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many stones do the crate and the basket hold together?', { seed }).text, 'eleven', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there in all?', { seed }).text, 'nineteen', 'seed ' + seed);
  }
});

test('phase 56br job F: material words in what-is form and wrong material', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('what is wooden?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('what things are wooden?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('what is tin?', { seed }).text, 'the kettle', 'seed ' + seed);
    assert.equal(b.respond('what things are tin?', { seed }).text, 'the kettle', 'seed ' + seed);
    assert.equal(b.respond('what is stone?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('how many people and things are wooden?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('is the gate metal?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is the mill metal?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is the gate wooden?', { seed }).text, 'The gate is made of wood.', 'seed ' + seed);
    assert.equal(b.respond('is the kettle tin?', { seed }).text, 'The kettle is made of tin.', 'seed ' + seed);
    assert.equal(b.respond('is the crate wooden?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which things are wooden?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('how many things are wooden?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56br job G: two parts when one part asks about a material', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('is the gate green and wooden?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the gate wooden and green?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the kettle tin and does it hold stones?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is the crate wooden and does it hold nine stones?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('does the crate hold nine stones and is it made of wood?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is the box made of wood and does it hold four stones?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is the gate green and made of wood?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does petra own the mill and live in bergen?', { seed }).text, 'yes', 'seed ' + seed);
  }
});

test('phase 56br guards', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people are neither bakers nor nurses nor pilots?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people are neither bakers nor nurses nor pilots?', { seed }).text, 'hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are there who have jobs?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people are there who have jobs?', { seed }).text, 'ravi, nina, otto and hari', 'seed ' + seed);
    for (const subj of ['the mill', 'the gate', 'the kettle', 'the morning fog']) {
      assert.equal(b.respond('how many stones does ' + subj + ' hold?', { seed }).text, 'none', 'seed ' + seed);
    }
    assert.equal(b.respond('how many stones do the people hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones are held by the things that are green?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the things that are not made of wood hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the things made of wood hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the things made of stone hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the things made of tin hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there in the things that are not made of wood?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen or turku?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen and turku?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people live in the same place as ravi?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('who lives in the same place as ravi?', { seed }).text, 'selma, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('who holds the most stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('who holds the fewest stones?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('how many things are not made of wood?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many things are not green?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people are not bakers?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many things hold no stones?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things hold no stones?', { seed }).text, 'the gate, the kettle, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('which things hold stones?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many people do not work?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people do not work?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or nurses?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all the things hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the crate and the basket hold together?', { seed }).text, 'eleven', 'seed ' + seed);
    assert.equal(b.respond('how many jobs are there?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many jobs does ravi have?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which nurse is in turku?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('how many holders are there?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things hold the same number of stones as the box?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold more than four stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things hold more than four stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the crate?', { seed }).text, 'nine', 'seed ' + seed);
    assert.equal(b.respond('what is ravi?', { seed }).text, 'a baker', 'seed ' + seed);
    assert.equal(b.respond('how many things are wooden?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things are tin?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things are stone?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things are wooden?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('which things are tin?', { seed }).text, 'the kettle', 'seed ' + seed);
    assert.equal(b.respond('which things are stone?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the wooden things hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the tin things hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the stone things hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the green things hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things are made of metal?', { seed }).text, "The system doesn't know how to respond. Double-tap to teach it", 'seed ' + seed);
    assert.equal(b.respond('how many things hold stones and are green?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things hold stones and are green?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things hold stones or are green?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('which things hold stones or are green?', { seed }).text, 'the gate, the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold stones and are not green?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things hold stones and are not green?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold stones or are made of wood?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('which things hold stones or are made of wood?', { seed }).text, 'the gate, the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things do not hold stones but are green?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold stones and are made of wood?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things do not hold stones and are not made of wood?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things hold stones but are not made of wood?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold more stones than the mill?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many things hold at least as many stones as the barrel?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold at least as many stones as the barrel?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold exactly as many stones as the crate?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things hold exactly as many stones as the crate?', { seed}).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold the same number of stones as the barrel?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things hold the same number of stones as the barrel?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the holders hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many things hold at most as many stones as the barrel?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold at most as many stones as the barrel?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
  }
});