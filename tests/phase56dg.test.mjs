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

const SEEDS = [1, 2, 3, 4, 5, 6];

const NOTICE = "The system doesn't know how to respond. Double-tap to teach it";

function setup() {
  const b = new Brain({ seed: 1 });
  for (const line of STORE) b.respond(line, { seed: 7 });
  return b;
}

test('phase 56dg job A: a place and a job in one question', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people live in bergen and have a job?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people live in bergen and have a job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people live in turku and have a job?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('how many people live in turku and have a job?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('who in bergen has a job?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen have a job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('who in turku has a job?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('who in bergen has no job?', { seed }).text, 'selma and petra', 'seed ' + seed);
    assert.equal(b.respond('who in turku has no job?', { seed }).text, 'milan', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen have a job?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('which people have a job?', { seed }).text, 'ravi, nina, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen and have no job?', { seed }).text, 'selma and petra', 'seed ' + seed);
    assert.equal(b.respond('which people have no job?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
  }
});

test('phase 56dg job B: who works in a place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people work in bergen?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('who works in bergen?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people work in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people work in turku?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('who works in turku?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('how many people work in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people work in oslo?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('how many people work in oslo?', { seed }).text, "The system doesn't know how to respond. Double-tap to teach it", 'seed ' + seed);
    assert.equal(b.respond('which people work?', { seed }).text, 'ravi, nina, otto and hari', 'seed ' + seed);
    assert.equal(b.respond('how many people work?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many different jobs are there?', { seed }).text, 'four', 'seed ' + seed);
  }
});

test('phase 56dg job C: the name a family', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('name a thing', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('name a material', { seed }).text, 'wood', 'seed ' + seed);
    assert.equal(b.respond('name two jobs', { seed }).text, 'a baker and a nurse', 'seed ' + seed);
    assert.equal(b.respond('name one job', { seed }).text, 'a baker', 'seed ' + seed);
    assert.ok(new Set(['a baker','baker','a nurse','nurse','a pilot','pilot','a tailor','tailor']).has(b.respond('name a job', { seed }).text), 'seed ' + seed);
    assert.equal(b.respond('name an animal', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('name a colour', { seed }).text, 'green', 'seed ' + seed);
    assert.equal(b.respond('name a place', { seed }).text, 'bergen', 'seed ' + seed);
    assert.equal(b.respond('name a person', { seed }).text, 'ravi', 'seed ' + seed);
  }
});

test('phase 56dg job D: store wording', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('what things are there?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things does the store have?', { seed }).text, 'eight', 'seed ' + seed);
    assert.equal(b.respond('which things are there?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('what is in the store?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things are in the store?', { seed }).text, 'eight', 'seed ' + seed);
    assert.equal(b.respond('how many things are there?', { seed }).text, 'eight', 'seed ' + seed);
  }
});

test('phase 56dg job E: holder sum wordings', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones are the holders holding?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are all the holders holding?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the holders hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all the holders hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the things hold?', { seed }).text, 'nineteen', 'seed ' + seed);
  }
});

test('phase 56dg job F: no job in two places, and the same job as someone', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people in bergen and turku have no job?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen and turku have no job?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen or turku have no job?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen or turku have no job?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people have the same job as ravi?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('who has the same job as ravi?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people have the same job as ravi?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('who has the same job as otto?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen have the same job?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people have the same job?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many people have the same job?', { seed }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56dg job G: a size sentence typed in chat', () => {
  for (const seed of SEEDS) {
    const b = setup();
    const r = b.respond('the gate is bigger than the kettle', { seed });
    assert.notEqual(r.text, NOTICE, 'seed ' + seed);
    assert.equal(b.factEntries.length, 21, 'seed ' + seed);
    assert.equal(b.respond('is the gate bigger than the kettle?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the kettle bigger than the gate?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('which is bigger, the gate or the kettle?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('which is bigger, the kettle or the gate?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('which is smaller, the gate or the kettle?', { seed }).text, 'the kettle', 'seed ' + seed);
    assert.equal(b.respond('which is larger, the gate or the kettle?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('is the gate smaller than the kettle?', { seed }).text, 'no', 'seed ' + seed);
    b.respond('the kettle is bigger than the mill', { seed });
    assert.equal(b.respond('which is bigger, the gate or the mill?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('is the gate bigger than the mill?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the mill bigger than the gate?', { seed }).text, 'no', 'seed ' + seed);
    const b2 = setup();
    b2.respond('the box is bigger than the crate', { seed });
    assert.equal(b2.respond('which is bigger, the crate or the box?', { seed }).text, 'the box', 'seed ' + seed);
    assert.equal(b2.respond('is the crate larger than the box?', { seed }).text, 'no', 'seed ' + seed);
    const b3 = setup();
    assert.equal(b3.respond('which is bigger, the crate or the box?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b3.respond('is the crate larger than the box?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b3.respond('which holds more, the box or the barrel?', { seed }).text, 'neither, they both hold four stones', 'seed ' + seed);
    assert.equal(b3.respond('which holder is the smallest?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b3.respond('is the barrel as large as the box?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b3.respond('which is bigger, the gate or the moon?', { seed }).text, NOTICE, 'seed ' + seed);
  }
});
