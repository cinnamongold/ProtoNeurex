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
const HOLDERS = ['the crate', 'the box', 'the basket', 'the barrel'];

function isHolder(s) { return HOLDERS.includes(s.trim()); }

test('phase 56bv job A: name family', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('name every baker', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('name every nurse', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('name every tailor', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(b.respond('name every pilot', { seed }).text, 'otto', 'seed ' + seed);
    // keep
    assert.equal(b.respond('name all the bakers', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('name all the nurses', { seed }).text, 'nina', 'seed ' + seed);

    assert.equal(b.respond('name all the people', { seed }).text, 'selma, ravi, petra, otto, milan, nina and hari', 'seed ' + seed);
    assert.equal(b.respond('name every person', { seed }).text, 'selma, ravi, petra, otto, milan, nina and hari', 'seed ' + seed);
    assert.equal(b.respond('name every thing', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill', 'seed ' + seed);

    assert.equal(b.respond('list every person who lives in bergen', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('list every person who lives in turku', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('list every thing that holds nine stones', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('list every thing that holds two stones', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('list every things that hold nine stones', { seed }).text, 'the crate', 'seed ' + seed);
  }
});

test('phase 56bv job B: counts of things and places', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many things are there?', { seed }).text, 'eight', 'seed ' + seed);
    assert.equal(b.respond('how many things are in the store?', { seed }).text, 'eight', 'seed ' + seed);
    assert.equal(b.respond('how many people are there?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('which places are there?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('which towns are there?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('which cities are there?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('which villages are there?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('how many places are there?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many towns are there?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many cities are there?', { seed }).text, 'two', 'seed ' + seed);
  }
});

test('phase 56bv job C: number words above twenty', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('what is ninety stones minus forty stones?', { seed }).text, 'fifty stones', 'seed ' + seed);
    assert.equal(b.respond('what is thirty stones minus ten stones?', { seed }).text, 'twenty stones', 'seed ' + seed);
    assert.equal(b.respond('what is twenty stones minus five stones?', { seed }).text, 'fifteen stones', 'seed ' + seed);
    assert.equal(b.respond('what is twelve plus nine?', { seed }).text, 'twenty-one', 'seed ' + seed);
    const t = b.respond('what is ninety plus forty?', { seed }).text;
    assert.ok(t === 'one hundred and thirty' || t === NOTICE, 'seed ' + seed + ' got ' + t);
    for (const q of ['what is ninety stones minus forty stones?', 'what is twelve plus nine?', 'what is ninety plus forty?']) {
      const x = b.respond(q, { seed }).text;
      assert.ok(!/null|NaN|^\d+$/.test(x), 'seed ' + seed + ' got ' + x);
    }
  }
});

test('phase 56bv job D: most fewest membership', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('does the crate hold the most stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does the basket hold the fewest stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does the box hold the most stones?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is the crate holding the most stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('which thing holds the most stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('is the mill one of the holders?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is the gate a holder?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is the crate a holder?', { seed }).text, 'yes', 'seed ' + seed);
  }
});

test('phase 56bv job E: zero diff who plus place per place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many more stones does the barrel hold than the box?', { seed }).text, 'zero', 'seed ' + seed);
    assert.equal(b.respond('how many more stones does the crate hold than the box?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('who is a baker in bergen?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('who is a nurse in turku?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('who is a baker in turku?', { seed }).text, 'none', 'seed ' + seed);
    const t = b.respond('how many people live in each place?', { seed }).text;
    assert.ok(t !== 'none', 'seed ' + seed + ' got ' + t);
  }
});

test('phase 56bv guards: 56bu rows stay', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('list all the people', { seed }).text, 'selma, ravi, petra, otto, milan, nina and hari', 'seed ' + seed);
    assert.equal(b.respond('list every baker', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('list all the things that hold four stones', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many people are there?', { seed }).text, 'seven', 'seed ' + seed);
  }
});
