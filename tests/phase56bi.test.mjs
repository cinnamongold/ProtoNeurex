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

function setup(extra = []) {
  const b = new Brain({ seed: 1 });
  for (const line of STORE) b.respond(line, { seed: 7 });
  for (const line of extra) b.respond(line, { seed: 7 });
  return b;
}

test('phase 56bi job A: people vs things counts', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('how many people are there?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('how many things are there?', { seed }).text, 'fifteen', 'seed ' + seed);
    assert.equal(b.respond('how many people do you know?', { seed }).text, 'seven', 'seed ' + seed);
    assert.equal(b.respond('how many people are nurses?', { seed }).text, 'one', 'seed ' + seed);
    const b2 = new Brain({ seed });
    b2.respond('ravi is a baker', { seed: 7 });
    b2.respond('nina is a nurse', { seed: 7 });
    assert.equal(b2.respond('how many people are there?', { seed }).text, 'two', 'seed ' + seed);
    const b3 = new Brain({ seed });
    assert.equal(b3.respond('how many people are there?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});

test('phase 56bi job B: multi-subject asks', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('what do the crate and the box hold?', { seed }).text, 'nine and four', 'seed ' + seed);
    assert.equal(b.respond('what do the crate and the box hold together?', { seed }).text, 'thirteen stones', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the crate hold together with the box?', { seed }).text, 'thirteen', 'seed ' + seed);
    assert.equal(b.respond('what do ravi and nina do?', { seed }).text, 'a baker and a nurse', 'seed ' + seed);
    assert.equal(b.respond('what do the crate and the ladder hold?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});

test('phase 56bi job C: both-form', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('do the crate and the box both hold stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('do the crate and the basket both hold stones?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('are the gate and the kettle both made of wood?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('do the crate and the ladder both hold stones?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('are the gate and the kettle both green?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});

test('phase 56bi job D: fewer-than counts', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('how many fewer stones does the box hold than the crate?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('how many fewer stones does the basket hold than the box?', { seed }).text, 'four stones minus two stones is two stones', 'seed ' + seed);
    assert.equal(b.respond('how many fewer stones does the box hold than the barrel?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many fewer stones does the crate hold than the box?', { seed }).text, 'the crate holds more stones', 'seed ' + seed);
  }
});

test('phase 56bi job E: exists and reverse lookup', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('is anything green?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is anything made of tin?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is anything purple?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('who holds four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which things hold four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which thing holds four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
  }
});