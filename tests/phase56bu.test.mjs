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
const HOLDERS = ['the crate', 'the box', 'the basket', 'the barrel'];

function isHolder(s) { return HOLDERS.includes(s.trim()); }

test('phase 56bu job A: name/list forms', () => {
  for (const seed of SEEDS) {
    const b = setup();
    const t = b.respond('name a town', { seed }).text;
    assert.ok(t === 'bergen' || t === 'turku', 'seed ' + seed + ' got ' + t);
    const c = b.respond('name a city', { seed }).text;
    assert.ok(c === 'bergen' || c === 'turku', 'seed ' + seed + ' got ' + c);

    const two = b.respond('name two things that hold stones', { seed }).text;
    const twoParts = two.split(' and ').map(s => s.trim());
    assert.equal(twoParts.length, 2, 'seed ' + seed + ' got ' + two);
    assert.ok(twoParts.every(isHolder), 'seed ' + seed + ' got ' + two);

    const two4 = b.respond('name two things that hold four stones', { seed }).text;
    assert.equal(two4, 'the box and the barrel', 'seed ' + seed + ' got ' + two4);

    const three = b.respond('name three things that hold stones', { seed }).text;
    const threeParts = three.split(/, | and /).map(s => s.trim()).filter(Boolean);
    assert.equal(threeParts.length, 3, 'seed ' + seed + ' got ' + three);
    assert.ok(threeParts.every(isHolder), 'seed ' + seed + ' got ' + three);

    assert.equal(b.respond('list all the people', { seed }).text, 'selma, ravi, petra, otto, milan, nina and hari', 'seed ' + seed);
    assert.equal(b.respond('list every baker', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('list all the things that hold four stones', { seed }).text, 'the box and the barrel', 'seed ' + seed);

    const mill = b.respond('how many stones does the mill hold fewer than the crate?', { seed }).text;
    assert.ok(mill === 'five' || mill === NOTICE, 'seed ' + seed + ' got ' + mill);

    assert.equal(b.respond('which things are not green, wooden or tin?', { seed }).text, 'the crate, the box, the basket, the barrel and the morning fog', 'seed ' + seed);
    assert.equal(b.respond('how many things are not green, wooden or tin?', { seed }).text, 'five', 'seed ' + seed);
  }
});

test('phase 56bu job B: arithmetic wordings', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones does the box hold fewer than the crate?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('how many stones is the crate holding more than the barrel?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('by how many stones does the crate hold more than the box?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('by how many does the crate hold more stones than the basket?', { seed }).text, 'nine stones minus two stones is seven stones', 'seed ' + seed);
    const mill = b.respond('how many fewer stones does the mill hold than the crate?', { seed }).text;
    assert.ok(mill === 'five' || mill === NOTICE, 'seed ' + seed + ' got ' + mill);

    assert.equal(b.respond('what is nine stones minus four stones?', { seed }).text, 'five stones', 'seed ' + seed);
    assert.equal(b.respond('what is thirteen stones minus four stones?', { seed }).text, 'nine stones', 'seed ' + seed);
    assert.equal(b.respond('how much is nine plus four?', { seed }).text, 'thirteen', 'seed ' + seed);

    // keep working
    assert.equal(b.respond('how many fewer stones does the barrel hold than the crate?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the box hold less than the crate?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('what is nine stones plus four stones?', { seed }).text, 'thirteen stones', 'seed ' + seed);
  }
});

test('phase 56bu job C: more of the N', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many of the four holders hold four stones?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which of the four holders hold four stones?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('which of the four holders hold two stones?', { seed }).text, 'the basket', 'seed ' + seed);

    // keep
    assert.equal(b.respond('how many of the seven people are not bakers?', { seed }).text, 'six', 'seed ' + seed);
    assert.equal(b.respond('how many of the eight things hold stones?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many of the seven people have jobs?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('how many of the eight things are green?', { seed }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56bu job D: place nouns and place plus job', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('which towns are there?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('how many places are there?', { seed }).text, 'two', 'seed ' + seed);
    const v = b.respond('how many villages do people live in?', { seed }).text;
    assert.ok(v === 'two' || v === NOTICE, 'seed ' + seed + ' got ' + v);

    assert.equal(b.respond('how many nurses are in turku?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many pilots are in bergen?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many tailors are in bergen?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('which people are in bergen that are bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many bakers are not in bergen?', { seed }).text, 'none', 'seed ' + seed);

    // keep
    assert.equal(b.respond('how many places do people live in?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers in bergen?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers in bergen?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are nurses in turku?', { seed }).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('which people are pilots in bergen?', { seed }).text, 'otto', 'seed ' + seed);
  }
});

test('phase 56bu job E: two people yes/no place', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('are ravi and otto in bergen?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('are ravi and nina in bergen?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('are hari and nina in turku?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is ravi in bergen and is nina in turku?', { seed }).text, 'yes', 'seed ' + seed);
    const b2 = new Brain({ seed });
    for (const line of STORE) b2.respond(line, { seed: 7 });
    // untaught person
    assert.equal(b2.respond('are ravi and zoe in bergen?', { seed }).text, NOTICE, 'seed ' + seed);
  }
});

test('phase 56bu guards: 56bt rows stay', () => {
  for (const seed of SEEDS) {
    const b = setup();
    assert.equal(b.respond('how many stones are there?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are there in the store?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the things hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones are the things holding?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones in all?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do all the holders hold together?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many stones do the holders hold?', { seed }).text, 'nineteen', 'seed ' + seed);
    assert.equal(b.respond('how many of the seven people are bakers?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which of the seven people are bakers?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many of the eight things are green?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which of the eight things are green?', { seed }).text, 'the gate', 'seed ' + seed);
    assert.equal(b.respond('how many cities do people live in?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which cities do people live in?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('how many towns do people live in?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which towns do people live in?', { seed }).text, 'bergen and turku', 'seed ' + seed);
    assert.equal(b.respond('how many cities are there?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many towns are there?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many things are not made of wood?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things are not made of wood?', { seed }).text, 'the kettle and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many things are not wooden?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('which things are not wooden?', { seed }).text, 'the kettle and the mill', 'seed ' + seed);
    assert.equal(b.respond('how many wooden things hold stones?', { seed }).text, 'zero', 'seed ' + seed);
    assert.equal(b.respond('which wooden things hold stones?', { seed }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things made of wood hold stones?', { seed}).text, 'zero', 'seed ' + seed);
    assert.equal(b.respond('how many people are not bakers, nurses or pilots?', { seed }).text, 'four', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers, nurses or pilots?', { seed }).text, 'hari, selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are not bakers, nurses, pilots or tailors?', { seed }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers, nurses, pilots or tailors?', { seed }).text, 'selma, milan and petra', 'seed ' + seed);
    assert.equal(b.respond('how many people are not bakers or nurses?', { seed }).text, 'five', 'seed ' + seed);
    assert.equal(b.respond('which people are not bakers or nurses?', { seed }).text, 'otto, hari, selma, milan and petra', 'seed ' + seed);
    // name a place may be bergen or turku; accept either
    assert.ok(['bergen','turku'].includes(b.respond('name a place where people live', { seed }).text));
    assert.equal(b.respond('name two people who live in bergen', { seed }).text, 'selma and ravi', 'seed ' + seed);
    assert.equal(b.respond('name all the bakers', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('list the bakers', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('list the things that hold stones', { seed }).text, 'the crate, the box, the basket and the barrel', 'seed ' + seed);
    assert.equal(b.respond('list the people who live in turku', { seed }).text, 'milan and nina', 'seed ' + seed);
    assert.equal(b.respond('is petra a baker?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is selma a baker?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is hari a baker?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is ravi a baker?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is nina a nurse?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does selma have a job?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('does petra have a job?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('does otto have a job?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is hari in bergen?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('which things hold the same number as each other?', { seed }).text, 'the box and the barrel', 'seed ' + seed);
    assert.equal(b.respond('how many more people live in bergen than in turku?', { seed }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('are there more people in bergen than in turku?', { seed }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('are there more people in turku than in bergen?', { seed }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('how many more stones does the crate hold than the barrel?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('how many stones does the box hold less than the crate?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('how many fewer stones does the barrel hold than the crate?', { seed }).text, 'nine stones minus four stones is five stones', 'seed ' + seed);
    assert.equal(b.respond('what is nine stones plus four stones?', { seed }).text, 'thirteen stones', 'seed ' + seed);
    assert.equal(b.respond('which people are bakers in bergen?', { seed }).text, 'ravi', 'seed ' + seed);
    assert.equal(b.respond('how many people are bakers in bergen?', { seed }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('which people are nurses in turku?', { seed}).text, 'nina', 'seed ' + seed);
    assert.equal(b.respond('which people are pilots in bergen?', { seed }).text, 'otto', 'seed ' + seed);
  }
});
