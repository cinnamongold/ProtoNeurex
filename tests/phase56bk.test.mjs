import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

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

test('phase 56bk job A: raw operator wordings give clean totals', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('how many stones are in the crate and the box?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there in the crate and the box?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the crate and the box and the basket?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the crate?', { seed }).text, 'nine', 'seed ' + seed);
  }
});

test('phase 56bk job B: things holding no stones', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('which things hold no stones?', { seed }).text, 'the gate, the kettle, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things hold no stones?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which things do not hold stones?', { seed }).text, 'the gate, the kettle, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things do not hold stones?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56bk job C: people work', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('how many people work?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many people have jobs?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many people do not work?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});

test('phase 56bk job D: people in bergen or turku', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('how many people live in bergen or turku?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many people live in turku and bergen?', { seed }).text, 'six', 'seed ' + seed);
  }
});

test('phase 56bk job E: progressive both-form', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('are the crate and the barrel both holding four stones?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('are the box and the barrel both holding four stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('are the crate, the box and the basket all holding stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('are the crate and the ladder both holding stones?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('do the crate and the box both hold four stones?', { seed }).text, 'no', 'seed ' + seed);
  }
});

test('phase 56bk job F: total wordings', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('how many stones do the crate and the box hold in all?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all of them hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones in total?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('what is the total number of stones?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there altogether?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the crate, the box, the basket and the barrel hold altogether?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many people and things are there?', { seed }).text, 'fifteen', 'seed ' + seed);
  }
});

test('phase 56bk job G: list vs count threshold', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('how many things hold more than four stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which things hold more than four stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which things hold more than two stones?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold fewer than four stones?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which things hold at least nine stones?', { seed }).text, 'the crate', 'seed ' + seed);
  }
});
