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
const PEOPLE = 'selma, ravi, petra, otto, milan, nina and hari';
const THINGS = 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill';
const HOLDERS = 'the crate, the box, the basket and the barrel';

test('phase 56bw job A: name/list family', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('name the people', { seed }).text, PEOPLE, 'seed ' + seed);
    assert.equal(b.respond('name the persons', { seed }).text, PEOPLE, 'seed ' + seed);
    assert.equal(b.respond('name each person', { seed }).text, PEOPLE, 'seed ' + seed);
    assert.equal(b.respond('name every one', { seed }).text, PEOPLE, 'seed ' + seed);
    assert.equal(b.respond('list the people', { seed }).text, PEOPLE, 'seed ' + seed);

    assert.equal(b.respond('name everything', { seed }).text, THINGS, 'seed ' + seed);
    assert.equal(b.respond('name all things', { seed }).text, THINGS, 'seed ' + seed);
    assert.equal(b.respond('list all the things', { seed }).text, THINGS, 'seed ' + seed);
    assert.equal(b.respond('list all things', { seed }).text, THINGS, 'seed ' + seed);

    assert.equal(b.respond('name all the things', { seed }).text, THINGS, 'seed ' + seed);
    assert.equal(b.respond('name all persons', { seed }).text, PEOPLE, 'seed ' + seed);
    assert.equal(b.respond('name every thing', { seed }).text, THINGS, 'seed ' + seed);
    assert.equal(b.respond('name every person', { seed }).text, PEOPLE, 'seed ' + seed);

    assert.equal(b.respond('name every person who lives in bergen', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('name all the people who live in turku', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('list every person in turku', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('list every person in bergen', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);

    assert.equal(b.respond('name every thing that holds four stones', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('list every thing that holds four stones', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('name every thing that holds two stones', { seed }).text, 'the basket', 'seed ' + seed);

    assert.equal(b.respond('name every thing in the store', { seed }).text, THINGS, 'seed ' + seed);
    assert.equal(b.respond('name all the things in the store', { seed }).text, THINGS, 'seed ' + seed);

    assert.equal(b.respond('name every holder', { seed }).text, HOLDERS, 'seed ' + seed);
    assert.equal(b.respond('name all the holders', { seed }).text, HOLDERS, 'seed ' + seed);
    assert.equal(b.respond('list every holder', { seed }).text, HOLDERS, 'seed ' + seed);

    // keep 56bv rows
    assert.equal(b.respond('name every baker', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('name every nurse', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('name every tailor', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(b.respond('name every pilot', { seed }).text, 'otto', 'seed ' + seed);
    assert.equal(b.respond('name all the bakers', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('name all the nurses', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('name all the people', { seed }).text, PEOPLE, 'seed ' + seed);
    assert.equal(b.respond('name every thing', { seed }).text, THINGS, 'seed ' + seed);
    assert.equal(b.respond('list every person who lives in bergen', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('list every person who lives in turku', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('list every thing that holds nine stones', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('list every thing that holds two stones', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('list every things that hold nine stones', { seed }).text, 'the crate', 'seed ' + seed);

    assert.equal(b.respond('name every baker in turku', { seed }).text, 'none', 'seed ' + seed);

    // role plus place must resolve the set, not a fact.
    assert.equal(b.respond('name every tailor who lives in turku', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('list every nurse who lives in bergen', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('name every baker who lives in turku', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('name every pilot who lives in turku', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('list every tailor in bergen', { seed }).text, 'hari', 'seed ' + seed);
    assert.equal(b.respond('name every baker who lives in bergen', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('name every nurse who lives in turku', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('list every pilot in bergen', { seed }).text, 'otto', 'seed ' + seed);
    assert.equal(b.respond('name all the people who are in turku', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('name every person who lives in bergen and is a baker', { seed }).text, 'ravi', 'seed ' + seed);
  }
});

test('phase 56bw job A general: unresolved name/list questions give notice', () => {
  for (const seed of SEEDS) {
    const b = setup();
    for (const q of [
      'name every thing that is green and made of wood',
      'name every person who is not a baker',
      'list every thing that holds one stone',
      'name every person in the store',
      'list every building',
      'name every holder in bergen'
    ]) {
      const x = b.respond(q, { seed }).text;
      assert.ok(x === NOTICE || !/\b(is|are|lives|holds|made|green)\b/i.test(x), 'seed ' + seed + ' got ' + x);
    }
  }
});

test('phase 56bw job B: fewer than the crate', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('of the four holders, which holds fewer stones than the crate?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which of the four holders holds fewer stones than the crate?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which of the holders hold fewer stones than the crate?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);

    assert.equal(b.respond('which holds the fewest stones?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which holds the most stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('how many of the four holders hold four stones?', { seed }).text, 'two', 'seed ' + seed);
  }
});

test('phase 56bw job C: multiplication and division', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('what is four times two?', { seed }).text, 'eight', 'seed ' + seed);
    assert.equal(b.respond('what is five times three?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('what is two times nine?', { seed }).text, 'eighteen', 'seed ' + seed);

    assert.equal(b.respond('what is half of ten?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('what is half of twelve?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('what is ten divided by two?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('what is twelve divided by four?', { seed }).text, 'three', 'seed ' + seed);

    assert.equal(b.respond('what is nine stones minus the four stones the box holds?', { seed }).text, 'five stones', 'seed ' + seed);
    assert.equal(b.respond('what is twelve minus four?', { seed }).text, 'eight', 'seed ' + seed);
    assert.equal(b.respond('what is twenty minus nine?', { seed }).text, 'eleven', 'seed ' + seed);

    assert.equal(b.respond('what is thirty plus twenty five?', { seed }).text, 'fifty-five', 'seed ' + seed);
    assert.equal(b.respond('what is ninety nine minus ninety?', { seed }).text, 'nine', 'seed ' + seed);

    for (const q of [
      'what is four times two?', 'what is five times three?', 'what is two times nine?',
      'what is half of ten?', 'what is half of twelve?', 'what is ten divided by two?',
      'what is twelve divided by four?', 'what is thirty plus twenty five?',
      'what is ninety nine minus ninety?'
    ]) {
      const x = b.respond(q, { seed }).text;
      assert.ok(!/null|NaN|^\\d+$/.test(x), 'seed ' + seed + ' got ' + x);
    }

    assert.equal(b.respond('what is half of eleven?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('what is ten divided by three?', { seed }).text, NOTICE, 'seed ' + seed);
  }
});

test('phase 56bw guards: 56bv rows stay', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many things are there?', { seed }).text, 'eight', 'seed ' + seed);
    assert.equal(b.respond('how many people are there?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('which places are there?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('how many places are there?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('does the crate hold the most stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does the basket hold the fewest stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the mill one of the holders?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is the crate a holder?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('how many more stones does the barrel hold than the box?', { seed }).text, 'zero', 'seed ' + seed);
    assert.equal(b.respond('who is a baker in bergen?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('who is a baker in turku?', { seed }).text, 'none', 'seed ' + seed);
    const t = b.respond('how many people live in each place?', { seed }).text;
    assert.ok(t !== 'none', 'seed ' + seed + ' got ' + t);
  }
});
