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

const SEEDS = [1, 2, 3, 4, 5, 6];
const NOTICE = SYSTEM_NOTICE_TEXT;

test('phase 56cbfix job A: trailing qualifiers do not eat the last subject', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones are in the crate and the box in total?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the crate and the box together?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the crate and the box in all?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the crate, the box and the basket in total?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the crate, the box and the basket together?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the crate, the box and the basket in all?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the crate, the box and the barrel?', { seed }).text, 'seventeen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the basket and the barrel?', { seed }).text, 'six', 'seed ' + seed);
  }
});

test('phase 56cbfix job B: unknown subject gives notice, known empty counts zero', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones are in the crate and the ladder?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the ladder and the box?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many stones are in bergen and turku?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the crate and the mill?', { seed }).text, 'nine', 'seed ' + seed);
    assert.equal(b.respond('how many stones are in the mill and the gate?', { seed }).text, 'zero', 'seed ' + seed);
  }
});