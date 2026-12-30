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

test('phase 56bx job A: how many answers with a number phrase', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many more stones does the crate hold than the basket?', { seed }).text, 'seven stones', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the crate hold more than the box?', { seed }).text, 'five stones', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the barrel hold more than the basket?', { seed }).text, 'two stones', 'seed ' + seed);
    assert.equal(b.respond('how many more stones does the crate hold than the box?', { seed }).text, 'five stones', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the mill hold more than the crate?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many stones does the crate hold?', { seed }).text, 'nine', 'seed ' + seed);
  }
});

test('phase 56bx job B: counts over a combined set', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people are in bergen and turku?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen and turku?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many things does petra own?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people are in bergen or turku?', { seed }).text, 'six', 'seed ' + seed);
  }
});

test('phase 56bx job C: where-role and job wording', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('where do the bakers live?', { seed }).text, 'bergen', 'seed ' + seed);
    assert.equal(b.respond('where do the nurses live?', { seed }).text, 'turku', 'seed ' + seed);
    assert.equal(b.respond('where does the baker live?', { seed }).text, 'bergen', 'seed ' + seed);
    assert.equal(b.respond('which job does ravi have?', { seed }).text, 'baker', 'seed ' + seed);
    assert.equal(b.respond('what job does nina have?', { seed }).text, 'a nurse', 'seed ' + seed);
  }
});

test('phase 56bx job D: who negation forms match which people form', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('who is neither a baker nor a nurse?', { seed }).text, 'otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('who is not a baker or a nurse?', { seed }).text, 'otto, hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('who is not a baker, a nurse or a pilot?', { seed }).text, 'hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('which people are neither bakers nor nurses?', { seed }).text, 'otto, hari, selma, milan and petra', 'seed ' + seed);
  }
});

test('phase 56bx job E: non-holders in the of-the-things form', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which of the things holds nothing?', { seed }).text, 'the gate, the kettle, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('which things hold no stones?', { seed }).text, 'the gate, the kettle, the morning fog and the mill', 'seed ' + seed);
  }
});
