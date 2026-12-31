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

function setup() {
  const b = new Brain({ seed: 1 });
  for (const line of BASE_STORE) b.respond(line, { seed: 7 });
  return b;
}

const NOCOLOUR = 'the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill';

test('phase 56dl job A: having a colour', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things have a colour?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('how many things have a colour?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things have no colour?', { seed }).text, NOCOLOUR, 'seed ' + seed);
    assert.equal(b.respond('how many things have no colour?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('which things do not have a colour?', { seed }).text, NOCOLOUR, 'seed ' + seed);
    assert.equal(b.respond('how many things do not have a colour?', { seed }).text, 'seven', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which things are green?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('how many things are green?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things have no owner?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel and the morning fog', 'seed ' + seed);
    assert.equal(b.respond('how many things have no owner?', { seed }).text, 'seven', 'seed ' + seed);
  }
});

test('phase 56dl job B: having an owner', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many things have an owner?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things does someone own?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things does someone own?', { seed }).text, 'the mill', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which things have an owner?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('who is the owner of the mill?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('who is the owner of the gate?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things does nobody own?', { seed }).text, 'seven', 'seed ' + seed);
  }
});

test('phase 56dl job C: plural property wordings', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('what colour are the things?', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('which colour are the things?', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('what are the colours of the things?', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('what materials do the things have?', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('which materials do the things have?', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('what material are the things?', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('what are the materials of the things?', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('what are the things made of?', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('which material is the gate?', { seed }).text, 'wood', 'seed ' + seed);
    // guards
    assert.equal(b.respond('what colour is the gate?', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('what material is the gate made of?', { seed }).text, 'wood', 'seed ' + seed);
    assert.equal(b.respond('which materials are there?', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('what are the materials?', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
  }
});

test('phase 56dl job D: stone totals with other tail words', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones do the things hold in total?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all the things hold together?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the holders hold all together?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the holders have all together?', { seed }).text, 'nineteen', 'seed ' + seed);
    // guards
    assert.equal(b.respond('how many stones do the things hold together?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the holders hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all the holders have?', { seed }).text, 'nineteen', 'seed ' + seed);
  }
});

test('phase 56dl job E: jobs of the people plural', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which jobs do people have?', { seed }).text, 'a baker, a nurse, a pilot and a tailor', 'seed ' + seed);
    assert.equal(b.respond('what jobs do the people have?', { seed }).text, 'a baker, a nurse, a pilot and a tailor', 'seed ' + seed);
    assert.equal(b.respond('which jobs do the people have?', { seed }).text, 'a baker, a nurse, a pilot and a tailor', 'seed ' + seed);
    assert.equal(b.respond('how many jobs do the people have?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('what jobs do the people in bergen and turku have?', { seed }).text, 'a baker, a nurse and a pilot', 'seed ' + seed);
    assert.equal(b.respond('how many jobs do the people in bergen have?', { seed }).text, 'two', 'seed ' + seed);
    // guards
    assert.equal(b.respond('what jobs do people have?', { seed }).text, 'a baker, a nurse, a pilot and a tailor', 'seed ' + seed);
    assert.equal(b.respond('how many jobs do people have?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which jobs do people in bergen have?', { seed }).text, 'a baker and a pilot', 'seed ' + seed);
    assert.equal(b.respond('which jobs do people in oslo have?', { seed }).text, NOTICE, 'seed ' + seed);
  }
});

test('phase 56dl job F: job with place after', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which job does otto have in bergen?', { seed }).text, 'a pilot', 'seed ' + seed);
    assert.equal(b.respond('what job does otto have in bergen?', { seed }).text, 'a pilot', 'seed ' + seed);
    assert.equal(b.respond('which job does otto have in oslo?', { seed }).text, NOTICE, 'seed ' + seed);
    // guards
    assert.equal(b.respond('which job does otto have?', { seed }).text, 'pilot', 'seed ' + seed);
    assert.equal(b.respond('what job does otto have?', { seed }).text, 'a pilot', 'seed ' + seed);
    assert.equal(b.respond('which job does selma have?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people have a job in bergen?', { seed }).text, 'ravi and otto', 'seed ' + seed);
  }
});

test('phase 56dl job G: subject bleed', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things live in bergen?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which things live in turku?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which people hold stones?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which thing holds the crate stones?', { seed }).text, NOTICE, 'seed ' + seed);
    // guards
    assert.equal(b.respond('who lives in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('which things hold stones?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many things hold stones?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56dl job H: not green', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which things are not green?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things are not green?', { seed }).text, 'none', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which things are not made of tin?', { seed }).text, 'the gate and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things are not made of wood?', { seed }).text, 'two', 'seed ' + seed);
  }
});

test('phase 56dl job G2: things live in a place (taught)', () => {
  for (const seed of SEEDS) {
    const b = new Brain({ seed: 1 });
    for (const line of BASE_STORE) b.respond(line, { seed: 7 });
    b.respond('the kettle lives in bergen', { seed: 7 });
    assert.equal(b.respond('which things live in bergen?', { seed }).text, 'the kettle', 'seed ' + seed);
    assert.equal(b.respond('which thing lives in bergen?', { seed }).text, 'the kettle', 'seed ' + seed);
    assert.equal(b.respond('how many things live in bergen?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things live in turku?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things live in turku?', { seed }).text, 'none', 'seed ' + seed);
    // guards
    assert.equal(b.respond('who lives in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people live in bergen?', { seed }).text, 'selma, ravi, petra and otto', 'seed ' + seed);
  }
});

test('phase 56dl job G3: people hold stones (taught)', () => {
  for (const seed of SEEDS) {
    const b1 = new Brain({ seed: 1 });
    for (const line of BASE_STORE) b1.respond(line, { seed: 7 });
    b1.respond('ravi holds four stones', { seed: 7 });
    assert.equal(b1.respond('which people hold stones?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b1.respond('how many people hold stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b1.respond('which things hold stones?', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b1.respond('how many things hold stones?', { seed }).text, 'four', 'seed ' + seed);

    const b2 = new Brain({ seed: 1 });
    for (const line of BASE_STORE) b2.respond(line, { seed: 7 });
    b2.respond('ravi holds four stones', { seed: 7 });
    b2.respond('nina holds two stones', { seed: 7 });
    assert.equal(b2.respond('which people hold stones?', { seed }).text, 'ravi and nina', 'seed ' + seed);
    assert.equal(b2.respond('how many people hold stones?', { seed }).text, 'two', 'seed ' + seed);
  }
});

test('phase 56dl job G4: thing holds thing stones (taught)', () => {
  for (const seed of SEEDS) {
    const b = new Brain({ seed: 1 });
    for (const line of BASE_STORE) b.respond(line, { seed: 7 });
    b.respond('the box holds the crate stones', { seed: 7 });
    assert.equal(b.respond('which thing holds the crate stones?', { seed }).text, 'the box', 'seed ' + seed);
    assert.equal(b.respond('how many things hold the crate stones?', { seed }).text, 'one', 'seed ' + seed);
  }
});
