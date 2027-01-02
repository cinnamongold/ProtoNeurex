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

test('phase 56dh job A: ownership counts', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people own things?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people own something?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people own the mill?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people own things?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('which people own the mill?', { seed }).text, 'petra', 'seed ' + seed);
    assert.equal(b.respond('how many people own nothing?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('which people own nothing?', { seed }).text, 'ravi, nina, otto, hari, selma and milan', 'seed ' + seed);
  }
});

test('phase 56dh job B: doesn\'t and plural job wordings', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond("who doesn't have a job?", { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('who doesnt have a job?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('who does not have a job?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('which people have jobs in bergen?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people have jobs in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people have jobs in turku?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('how many people have jobs in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people have a job in bergen?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen have a job?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('which people have no job?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('which people have a job?', { seed }).text, 'ravi, nina, otto and hari', 'seed ' + seed);
  }
});

test('phase 56dh job C: no job in a place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many people have no job in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people have no job in bergen?', { seed }).text, 'selma and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people have no job in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people have no job in turku?', { seed }).text, 'milan', 'seed ' + seed);
    assert.equal(b.respond('who has no job in bergen?', { seed }).text, 'selma and petra', 'seed ' + seed);
    assert.equal(b.respond('which people in bergen have no job?', { seed }).text, 'selma and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people in bergen have no job?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people in turku have no job?', { seed }).text, 'milan', 'seed ' + seed);
    assert.equal(b.respond('how many people in turku have no job?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people have no job in oslo?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people have no job in oslo?', { seed }).text, NOTICE, 'seed ' + seed);
  }
});

test('phase 56dh job D: a job in two places', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which people have a job in turku or bergen?', { seed }).text, 'ravi, nina and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job in turku or bergen?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job in bergen or turku?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people have a job in bergen and turku?', { seed }).text, 'ravi, nina and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people have a job?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people have a job in bergen?', { seed }).text, 'ravi and otto', 'seed ' + seed);
  }
});

test('phase 56dh job E: people who work in two places', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('who works in bergen and turku?', { seed }).text, 'ravi, nina and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people work in bergen and turku?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('how many people work in turku and bergen?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people work in bergen or turku?', { seed }).text, 'ravi, nina and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people work in bergen or turku?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('who in bergen works?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('who in turku works?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('who in oslo works?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('who works in bergen?', { seed }).text, 'ravi and otto', 'seed ' + seed);
    assert.equal(b.respond('how many people work in bergen?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many people work in oslo?', { seed }).text, "The system doesn't know how to respond. Double-tap to teach it", 'seed ' + seed);
    assert.equal(b.respond('which people work in oslo?', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('which people work?', { seed }).text, 'ravi, nina, otto and hari', 'seed ' + seed);
  }
});

test('phase 56dh job F: the name a family', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('name two materials', { seed }).text, 'wood and tin', 'seed ' + seed);
    assert.equal(b.respond('name three materials', { seed }).text, 'wood, tin and stone', 'seed ' + seed);
    assert.equal(b.respond('name a colour and a job', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('name a store', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('name a material', { seed }).text, 'wood', 'seed ' + seed);
    assert.equal(b.respond('name a holder', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('name two people', { seed }).text, 'selma and milan', 'seed ' + seed);
    assert.equal(b.respond('name two things', { seed }).text, 'the gate and the kettle', 'seed ' + seed);
    assert.equal(b.respond('name an animal', { seed }).text, NOTICE, 'seed ' + seed);
    assert.equal(b.respond('name a colour', { seed }).text, 'green', 'seed ' + seed);
  }
});

test('phase 56dh job G: job list and store things', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which jobs are there?', { seed }).text, 'a baker, a nurse, a pilot and a tailor', 'seed ' + seed);
    assert.equal(b.respond('what jobs are there?', { seed }).text, 'a baker, a nurse, a pilot and a tailor', 'seed ' + seed);
    assert.equal(b.respond('how many jobs are there?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many different jobs are there?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('name a job', { seed }).text, 'a baker', 'seed ' + seed);
    assert.equal(b.respond('which job does ravi have?', { seed }).text, 'baker', 'seed ' + seed);
    assert.equal(b.respond('what things does the store have?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('which things does the store have?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things does the store have?', { seed }).text, 'eight', 'seed ' + seed);
    assert.equal(b.respond('what things are there?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('which things are there?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill', 'seed ' + seed);
    assert.equal(b.respond('what is in the store?', { seed }).text, 'the gate, the kettle, the crate, the box, the basket, the barrel, the morning fog and the mill', 'seed ' + seed);
  }
});

test('phase 56dh job H: holder superlatives and same hold', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which holders hold the most?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which holder holds the most?', { seed }).text, 'the crate', 'seed ' + seed);
    assert.equal(b.respond('which holders hold the least?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which holder holds the least?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which holders hold the same amount?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('do the crate and the box hold the same?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('do the box and the barrel hold the same?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('which holders hold more than the basket?', { seed }).text, 'the crate, the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many holders hold more than the basket?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which holder is the smallest?', { seed }).text, 'the basket', 'seed ' + seed);
    assert.equal(b.respond('which holds more, the box or the barrel?', { seed }).text, 'neither, they both hold four stones', 'seed ' + seed);
    assert.equal(b.respond('do the crate and the box hold the same number of stones?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('do the box and the barrel hold the same number of stones?', { seed }).text, 'yes', 'seed ' + seed);
  }
});
