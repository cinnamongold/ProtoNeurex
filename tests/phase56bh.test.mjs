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

test('phase 56bh job A: count by category', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('how many things are bakers?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things are pilots?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people are nurses?', { seed }).text, 'one', 'seed ' + seed);
    const b2 = setup(['nina is a baker']);
    assert.equal(b2.respond('how many things are bakers?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b2.respond('how many people are bakers?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many things are plumbers?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things are green?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things live in turku?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many things are in bergen?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56bh job B: bound comparisons', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('how many things hold at least nine stones?', { seed }).text, 'one', 'seed ' + seed);
    const b2 = setup(['the jar holds nine stones']);
    assert.equal(b2.respond('how many things hold at least nine stones?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many things hold up to four stones?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many things hold at most two stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things hold at least twenty stones?', { seed }).text, 'none', 'seed ' + seed);
    const b3 = new Brain({ seed });
    b3.respond('the crate holds nine stones', { seed: 7 });
    b3.respond('the box holds four stones', { seed: 7 });
    b3.respond('the ladder', { seed: 7 });
    assert.equal(b3.respond('how many things hold at least the ladder?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('how many things hold more than three stones?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many things hold fewer than nine stones?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many things hold nine stones?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many things hold more than twenty stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many green things hold stones?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('how many things hold stones and are green?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});

test('phase 56bh job C: negated counts', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('how many things do not hold stones?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('how many people do not live in bergen?', { seed }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    const b2 = setup(['hari lives in turku']);
    assert.equal(b2.respond('how many people do not live in bergen?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b2.respond('how many people do not live in turku?', { seed }).text, 'four', 'seed ' + seed);
    const b3 = new Brain({ seed });
    b3.respond('the crate holds nine stones', { seed: 7 });
    b3.respond('the box holds four stones', { seed: 7 });
    b3.respond('the gate holds one stone', { seed: 7 });
    assert.equal(b3.respond('how many things do not hold four stones?', { seed }).text, 'two', 'seed ' + seed);
  }
});

test('phase 56bh job D: least/most pair comparisons and difference sign', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const b = setup();
    assert.equal(b.respond('which holds least stones, the crate or the box?', { seed }).text, 'the box', 'seed ' + seed);
    assert.equal(b.respond('which holds the least stones, the crate or the box?', { seed }).text, 'the box', 'seed ' + seed);
    assert.equal(b.respond('which holds least stones, the box or the crate?', { seed }).text, 'the box', 'seed ' + seed);
    assert.equal(b.respond('which holds the most stones, the box or the barrel?', { seed }).text, 'neither, they both hold four stones', 'seed ' + seed);
    assert.equal(b.respond('which holds more stones, the box or the barrel?', { seed }).text, 'neither, they both hold four stones', 'seed ' + seed);
    assert.equal(b.respond('how many more stones does the basket hold than the crate?', { seed }).text, 'the basket holds fewer stones', 'seed ' + seed);
    assert.equal(b.respond('how many more stones does the box hold than the crate?', { seed }).text, 'the box holds fewer stones', 'seed ' + seed);
    assert.equal(b.respond('how many more stones does the crate hold than the box?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('how many more stones does the box hold than the barrel?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which holds more stones, the box or the barrel?', { seed }).text, 'neither, they both hold four stones', 'seed ' + seed);
    assert.equal(b.respond('which holds the most stones?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which holds the fewest stones?', { seed }).text, 'the basket', 'seed ' + seed);
  }
});
