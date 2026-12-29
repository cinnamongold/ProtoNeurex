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

test('phase 56bp job A: property-filtered counts', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people are neither bakers nor nurses nor pilots?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people are neither bakers nor nurses nor pilots?', { seed }).text, 'hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are there who have jobs?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people are there who have jobs?', { seed }).text, 'ravi, nina, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the mill hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the gate hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the kettle hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the morning fog hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the people hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones are held by the things that are green?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the things that are not wooden hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the things made of wood hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the things made of stone hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the things made of tin hold?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there in the things that are not made of wood?', { seed }).text, 'nineteen', 'seed ' + seed);
  }
});

test('phase 56bp job B: list forms and filtered lists', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers or tailors?', { seed }).text, 'ravi and hari', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers or pilots?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('which people are tailors or pilots?', { seed }).text, 'hari and otto', 'seed ' + seed);
    assert.equal(b.respond('which people are nurses or tailors?', { seed }).text, 'nina and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or tailors?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers or pilots?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many people are tailors or pilots?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen but are not bakers?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen but are not bakers?', { seed }).text, 'selma, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen and have jobs?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('which people live in turku and have jobs?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('how many jobs are there?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many different jobs are there?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many jobs does ravi have?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things hold stones and are made of wood?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which things made of tin hold stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things not made of wood hold stones?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many holders are there?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which nurse is in turku?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('which things hold the same number of stones as the box?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
  }
});