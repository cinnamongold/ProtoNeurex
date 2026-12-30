import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const STORE = [
  'ravi is a baker',
  'nina is a nurse',
  'otto is a pilot',
  'hari is a tailor',
  'selma lives in bergen',
  'milan lives in turku',
  'ravi lives in bergen',
  'nina lives in turku',
  'the gate is green',
  'the gate is made of wood',
  'the kettle is made of tin',
  'the crate holds nine stones',
  'the box holds four stones',
  'the basket holds two stones',
  'the barrel holds four stones',
  'the morning fog is thick',
  'petra is the owner of the mill',
  'petra lives in bergen',
  'the mill is made of stone',
  'otto lives in bergen'
];

function setup(extra = []) {
  const b = new Brain({ seed: 1 });
  for (const line of STORE) b.respond(line, { seed: 7 });
  for (const line of extra) b.respond(line, { seed: 7 });
  return b;
}

test('phase 56bg job A: arithmetic on quantities', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('how many things hold stones?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many things hold fewer than nine stones?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many things hold more than three stones?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many things hold nine stones?', { seed }).text, 'one', 'seed ' + seed);
    const b2 = setup(['the jar holds nine stones']);
    assert.equal(b2.respond('how many things hold nine stones?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many things hold more than twenty stones?', { seed }).text, 'none', 'seed ' + seed);
    const b3 = new Brain({ seed });
    b3.respond('the crate holds nine stones', { seed: 7 });
    b3.respond('the box holds four stones', { seed: 7 });
    b3.respond('the ladder', { seed: 7 });
    assert.equal(b3.respond('how many things hold more than the ladder?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('how many things hold more stones than the crate?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things are in bergen?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many things live in bergen?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56bg job B: comparisons where the amounts are equal', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('which holds more stones, the box or the barrel?', { seed }).text, 'neither, they both hold four stones', 'seed ' + seed);
    assert.equal(b.respond('which holds more stones, the barrel or the box?', { seed }).text, 'neither, they both hold four stones', 'seed ' + seed);
    assert.equal(b.respond('how many more stones does the box hold than the barrel?', { seed }).text, 'zero', 'seed ' + seed);
    assert.equal(b.respond('how many more stones does the barrel hold than the box?', { seed }).text, 'zero', 'seed ' + seed);
    assert.equal(b.respond('does the box hold the same number of stones as the barrel?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does the box hold as many stones as the barrel?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does the crate hold the same number of stones as the box?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('which holds more stones, the crate or the box?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which holds fewer stones, the crate or the box?', { seed }).text, 'the box', 'seed ' + seed);
    assert.equal(b.respond('how many more stones does the crate hold than the box?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
  }
});

test('phase 56bg job C: most and fewest across the store', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('which holds the most stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which holds the fewest stones?', { seed }).text, 'the basket', 'seed ' + seed);
    const b2 = setup(['the jar holds nine stones']);
    assert.equal(b2.respond('which holds the most stones?', { seed }).text, 'the crate and the jar', 'seed ' + seed);
    const b3 = setup(['the sack holds two stones']);
    assert.equal(b3.respond('which holds the fewest stones?', { seed }).text, 'the basket and the sack', 'seed ' + seed);
    const b4 = new Brain({ seed });
    b4.respond('the crate holds nine stones', { seed: 7 });
    assert.equal(b4.respond('which holds the most stones?', { seed }).text, 'the crate', 'seed ' + seed);
    const b5 = new Brain({ seed });
    assert.equal(b5.respond('which holds the most stones?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    const b6 = new Brain({ seed });
    b6.respond('the crate holds nine stones', { seed: 7 });
    b6.respond('the box holds four stones', { seed: 7 });
    b6.respond('the ladder', { seed: 7 });
    assert.equal(b6.respond('which holds the most stones?', { seed }).text, 'the crate', 'seed ' + seed);
  }
});
