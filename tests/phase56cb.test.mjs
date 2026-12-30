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

test('phase 56cb job A: name family plain names', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('name something', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('name someone', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('name something green', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('name something that holds stones', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('name a holder', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('name something that owns nothing', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('name someone who owns nothing', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('name someone in bergen', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('name something in the store', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('name every owner', { seed }).text, 'petra', 'seed ' + seed);
    // guards
    assert.equal(b.respond('name two people', { seed }).text, 'selma and milan', 'seed ' + seed);
    assert.equal(b.respond('name two things', { seed }).text, 'the gate and the kettle', 'seed ' + seed);
    assert.equal(b.respond('name three things', { seed }).text, 'the gate, the kettle and the crate', 'seed ' + seed);
    assert.equal(b.respond('name a colour?', { seed }).text, 'green', 'seed ' + seed);
  }
});

test('phase 56cb job B: owner truth', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many things are owned by nobody?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('how many things are held by nobody?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things do not have an owner?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel and the morning fog', 'seed ' + seed);
    assert.equal(b.respond('is anyone an owner?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is anyone not an owner?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('which things have an owner?', { seed }).text, 'the mill', 'seed ' + seed);
    assert.equal(b.respond('does the mill have an owner?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does the gate have an owner?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('who owns the crate?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people own things?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('who owns things?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('does petra own anything?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does ravi own anything?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('which people own the most things?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('which people own more than one thing?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen own something?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen own something?', { seed }).text, 'one', 'seed ' + seed);
    // guards
    assert.equal(b.respond('which people are owners?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are not owners?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people own nothing?', { seed }).text, 'ravi, nina, otto, hari, selma and milan', 'seed ' + seed);
    assert.equal(b.respond('how many things does petra own?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56cb job C: holder comparisons with holder as subject', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which holder holds less than the box?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which holders hold less than the crate?', { seed }).text, 'the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which holders hold more than the basket?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold more than four stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold less than nine stones?', { seed }).text, 'three', 'seed ' + seed);
    // guards
    assert.equal(b.respond('how many holders hold two stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which holder holds fewer stones than the barrel?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold more than the basket?', { seed }).text, 'three', 'seed ' + seed);
  }
});

test('phase 56cb job D: small gaps', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones are in the crate, the box and the basket?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many green things are there?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('what colours are there?', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('who is an owner?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('are there any owners?', { seed }).text, 'yes', 'seed ' + seed);
    // guards
    assert.equal(b.respond('how many things are green?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things are made of wood?', { seed }).text, 'the gate', 'seed ' + seed);
  }
});
