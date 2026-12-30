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

test('phase 56bt job A: stone totals in other wordings', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones are there?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there in the store?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the things hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are the things holding?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones in all?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all the holders hold together?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the holders hold?', { seed }).text, 'nineteen', 'seed ' + seed);
  }
});

test('phase 56bt job B: of the N noun', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many of the seven people are bakers?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which of the seven people are bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many of the eight things are green?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which of the eight things are green?', { seed }).text, 'the gate', 'seed ' + seed);
    const ht = b.respond('how many of the four holders hold two stones?', { seed }).text;
    assert.ok(ht === NOTICE || ht === 'one', 'seed ' + seed + ' got ' + ht);
  }
});

test('phase 56bt job C: place nouns', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many cities do people live in?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which cities do people live in?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('how many towns do people live in?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which towns do people live in?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('how many cities are there?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many towns are there?', { seed }).text, 'two', 'seed ' + seed);
  }
});

test('phase 56bt job D: not-material and adjective forms', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many things are not made of wood?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things are not made of wood?', { seed }).text, 'the kettle and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things are not wooden?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things are not wooden?', { seed }).text, 'the kettle and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many wooden things hold stones?', { seed }).text, 'zero', 'seed ' + seed);
    assert.equal(b.respond('which wooden things hold stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things made of wood hold stones?', { seed }).text, 'zero', 'seed ' + seed);
  }
});

test('phase 56bt job E: comma-list negation', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people are not bakers, nurses or pilots?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers, nurses or pilots?', { seed }).text, 'hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are not bakers, nurses, pilots or tailors?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers, nurses, pilots or tailors?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are not bakers or nurses?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers or nurses?', { seed }).text, 'otto, hari, selma, milan and petra', 'seed ' + seed);
  }
});

test('phase 56bt job F: name and list forms', () => {
  for (const seed of SEEDS) {
    const b = setup();
    const place = b.respond('name a place where people live', { seed }).text;
    assert.ok(place === 'bergen' || place === 'turku', 'seed ' + seed + ' got ' + place);
    assert.equal(b.respond('name two people who live in bergen', { seed }).text, 'selma and ravi', 'seed ' + seed);
    assert.equal(b.respond('name all the bakers', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('list the bakers', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('list the things that hold stones', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('list the people who live in turku', { seed }).text, 'milan and nina', 'seed ' + seed);
  }
});

test('phase 56bt job G: yes/no on a fact not stated, and jobs', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('is petra a baker?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is selma a baker?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is hari a baker?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is ravi a baker?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is nina a nurse?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does selma have a job?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('does petra have a job?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('does otto have a job?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is hari in bergen?', { seed }).text, 'no', 'seed ' + seed);
  }
});

test('phase 56bt job H: group comparisons and plain difference', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things hold the same number as each other?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many more people live in bergen than in turku?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('are there more people in bergen than in turku?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('are there more people in turku than in bergen?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('how many more stones does the crate hold than the barrel?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the box hold less than the crate?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('how many fewer stones does the barrel hold than the crate?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('what is nine stones plus four stones?', { seed }).text, 'thirteen stones', 'seed ' + seed);
  }
});

test('phase 56bt job I: property plus place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are bakers in bergen?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers in bergen?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are nurses in turku?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('which people are pilots in bergen?', { seed }).text, 'otto', 'seed ' + seed);
  }
});

test('phase 56bt guards', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people live in bergen?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many people live in turku?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many jobs are there?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many holders are there?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the holders hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many people and things are there in the store?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the crate and the box hold together?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the crate, the box and the basket hold together?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many people are not bakers or nurses?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers or nurses?', { seed }).text, 'otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many things hold at most as many stones as the barrel?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold at most as many stones as the barrel?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('is the gate metal?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is the gate green and wooden?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('how many things hold stones and are green?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things hold stones or are green?', { seed }).text, 'five', 'seed ' + seed);
  }
});
