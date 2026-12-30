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

test('phase 56bs job A: of-the forms', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many of the things are wooden?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which of the things are wooden?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('how many of the things are made of wood?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which of the things are made of wood?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('how many of the people are bakers?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which of the people are bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many of the people live in bergen?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which of the people live in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many of the people are in turku?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which of the people are in turku?', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('how many of the things hold stones?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which of the things hold stones?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many of the people have jobs?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56bs job B: comma lists inside one role phrase', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people are bakers, nurses or pilots?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers, nurses or pilots?', { seed }).text, 'ravi, nina and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers, nurses and pilots?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers, nurses, pilots or tailors?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers, nurses, pilots or tailors?', { seed }).text, 'ravi, nina, otto and hari', 'seed ' + seed);
  }
});

test('phase 56bs job C: neither/nor on places', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people are neither in bergen nor in turku?', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(b.respond('how many people are neither in bergen nor in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are neither in bergen nor turku?', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(b.respond('how many people are neither in bergen nor turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people live in neither bergen nor turku?', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(b.respond('how many people do not live in turku and do not live in bergen?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56bs job D: same/fewer with other question words and or-values', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('what holds the same number of stones as the barrel?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('what holds the same number of stones as the box?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold the same number as the barrel?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which two things hold the same number of stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which thing holds more stones than any other thing?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which thing holds the most stones of all?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many things hold two or four stones?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold two or four stones?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
  }
});

test('phase 56bs job E: progressive totals', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones are the crate and the box holding in all?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are the crate and the box holding together?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are the crate, the box and the basket holding in all?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are the crate, the box and the basket holding together?', { seed }).text, 'fifteen', 'seed ' + seed);
  }
});

test('phase 56bs job F: people-and-things, places and owner', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people and things are there in the store?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many people and things are in the store?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many people and things are in bergen?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many people and things live in bergen?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many places do people live in?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which places do people live in?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('what places do people live in?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('who is the mill owned by?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('the mill is owned by who?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('does petra own the mill and the gate?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('does petra own the gate?', { seed }).text, 'no', 'seed ' + seed);
  }
});

test('phase 56bs job G: name forms and less-than', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('name a thing made of wood', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('name one thing made of wood', { seed }).text, 'the gate', 'seed ' + seed);
    const namePerson = b.respond('name a person who lives in turku', { seed }).text;
    assert.ok(namePerson === 'nina' || namePerson === 'milan', 'seed ' + seed + ' got ' + namePerson);
    const nameHolder = b.respond('name a thing that holds stones', { seed }).text;
    assert.ok(['the crate', 'the box', 'the basket', 'the barrel'].includes(nameHolder), 'seed ' + seed + ' got ' + nameHolder);
    assert.equal(b.respond('name a thing that holds nine stones', { seed }).text, 'the crate', 'seed ' + seed);
    const lessThan = b.respond('how many stones does the box hold less than nine?', { seed }).text;
    assert.ok(lessThan === NOTICE || lessThan === 'five', 'seed ' + seed + ' got ' + lessThan);
    assert.notEqual(lessThan, 'four', 'seed ' + seed);
  }
});

test('phase 56bs guards', () => {
  for (const seed of SEEDS) {
    const b = setup();
    // 56br key rows
    assert.equal(b.respond('how many people are neither bakers nor nurses nor pilots?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people are neither bakers nor nurses nor pilots?', { seed }).text, 'hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are there who have jobs?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people are there who have jobs?', { seed }).text, 'ravi, nina, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen or turku?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen and turku?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there in all?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('is the gate metal?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is the gate green and wooden?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('how many things hold stones and are green?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things hold stones or are green?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('how many things hold the same number of stones as the barrel?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things hold the same number of stones as the barrel?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many things hold at most as many stones as the barrel?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which things hold at most as many stones as the barrel?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
    // bergen four, turku two
    assert.equal(b.respond('how many people live in bergen?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many people live in turku?', { seed }).text, 'two', 'seed ' + seed);
    // jobs four, holders four
    assert.equal(b.respond('how many jobs are there?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many holders are there?', { seed }).text, 'four', 'seed ' + seed);
    // fifteen people and things
    assert.equal(b.respond('how many people and things are there in the store?', { seed }).text, 'fifteen', 'seed ' + seed);
    // thirteen and fifteen totals
    assert.equal(b.respond('how many stones do the crate and the box hold together?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the crate, the box and the basket hold together?', { seed }).text, 'fifteen', 'seed ' + seed);
    // five not bakers-or-nurses and its list
    assert.equal(b.respond('how many people are not bakers or nurses?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers or nurses?', { seed }).text, 'otto, hari, selma, milan and petra', 'seed ' + seed);
  }
});
