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

test('phase 56bq job A: property order', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people are in turku but not nurses?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are in turku but not nurses?', { seed }).text, 'milan', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers and live in bergen?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers and live in bergen?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are nurses and live in turku?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('how many people are nurses and live in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people have a job and live in bergen?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job and live in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people have no job and live in bergen?', { seed }).text, 'selma and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people have no job and live in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen or turku and have jobs?', { seed }).text, 'ravi, otto and nina', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen or turku and have jobs?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen and have jobs?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen but are not bakers?', { seed }).text, 'selma, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen but are not bakers?', { seed }).text, 'three', 'seed ' + seed);
  }
});

test('phase 56bq job B: material words', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many things are wooden?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things are wooden?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('how many things are tin?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things are tin?', { seed }).text, 'the kettle', 'seed ' + seed);
    assert.equal(b.respond('how many things are stone?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things are stone?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the wooden things hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the tin things hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the stone things hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the green things hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things are made of wood?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things are made of wood?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('how many things are made of tin?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things are made of tin?', { seed }).text, 'the kettle', 'seed ' + seed);
    assert.equal(b.respond('how many things are made of stone?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things are made of stone?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things are made of metal?', { seed }).text, "The system doesn't know how to respond. Double-tap to teach it", 'seed ' + seed);
  }
});

test('phase 56bq job C: groups on holding stones', () => {
  for (const seed of SEEDS) {
    const b = setup();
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
  }
});

test('phase 56bq job D: counts against a stone count', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many things hold more stones than the mill?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many things hold at least as many stones as the barrel?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold at least as many stones as the barrel?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold exactly as many stones as the crate?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things hold exactly as many stones as the crate?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold the same number of stones as the barrel?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things hold the same number of stones as the barrel?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the holders hold?', { seed }).text, 'nineteen', 'seed ' + seed);
  }
});

test('phase 56bq job E: conditions not dropped', () => {
  for (const seed of SEEDS) {
    const b = setup();
    const notice = 'The system doesn\'t know how to respond. Double-tap to teach it';
    assert.equal(b.respond('how many stones would the crate hold with two more?', { seed }).text, 'eleven', 'seed ' + seed);
    assert.equal(b.respond('if the crate had two more stones, how many would it hold?', { seed }).text, notice, 'seed ' + seed);
    assert.equal(b.respond('if the crate gave four stones to the box, how many would the box hold?', { seed }).text, notice, 'seed ' + seed);
    assert.equal(b.respond('the crate gives four stones to the box, how many does the box have?', { seed }).text, notice, 'seed ' + seed);
  }
});

test('phase 56bq job F: untaught material', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones do the things made of metal hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things are made of metal?', { seed }).text, "The system doesn't know how to respond. Double-tap to teach it", 'seed ' + seed);
    assert.equal(b.respond('which things are made of metal?', { seed }).text, 'The system doesn\'t know how to respond. Double-tap to teach it', 'seed ' + seed);
  }
});

test('phase 56bq guards', () => {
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
  }
});