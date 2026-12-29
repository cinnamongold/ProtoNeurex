import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1, 2, 3, 4, 5, 6];
const facts = [
  'ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor',
  'selma lives in bergen', 'milan lives in turku', 'ravi lives in bergen', 'nina lives in turku',
  'the gate is green', 'the gate is made of wood', 'the kettle is made of tin',
  'the crate holds nine stones', 'the box holds four stones', 'the basket holds two stones',
  'the morning fog is thick', 'petra is the owner of the mill', 'petra lives in bergen',
  'the mill is made of stone', 'otto lives in bergen'
];
const notice = SYSTEM_NOTICE_TEXT;

test('phase 56bf job A: arithmetic on quantities', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });
    b.respond('the barrel holds four stones', { seed });

    assert.equal(b.respond('does the crate hold more stones than the box?', { seed }).text, 'yes', seed + ' more crate>box');
    assert.equal(b.respond('does the box hold more stones than the crate?', { seed }).text, 'no', seed + ' more box>crate');
    assert.equal(b.respond('does the crate hold fewer stones than the box?', { seed }).text, 'no', seed + ' fewer crate<box');
    assert.equal(b.respond('does the box hold fewer stones than the crate?', { seed }).text, 'yes', seed + ' fewer box<crate');
    assert.equal(b.respond('does the crate hold more stones than the basket?', { seed }).text, 'yes', seed + ' more crate>basket');
    assert.equal(b.respond('does the box hold more stones than the barrel?', { seed }).text, 'no', seed + ' more box>barrel equal');
    assert.equal(b.respond('does the barrel hold fewer stones than the box?', { seed }).text, 'no', seed + ' fewer barrel<box equal');
    assert.equal(b.respond('which holds more stones, the crate or the box?', { seed }).text, 'the crate', seed + ' which more crate/box');
    assert.equal(b.respond('which holds more stones, the box or the crate?', { seed }).text, 'the crate', seed + ' which more box/crate');
    assert.equal(b.respond('how many stones does the crate and the box hold together?', { seed }).text, 'thirteen', seed + ' total 2');
    assert.equal(b.respond('how many stones do the crate, the box and the basket hold together?', { seed }).text, 'fifteen', seed + ' total 3');
    assert.equal(b.respond('how many more stones does the crate hold than the box?', { seed }).text, 'nine stones minus four stones is five stones', seed + ' diff wording');

    assert.equal(b.respond('how many stones does the crate and the ladder hold together?', { seed }).text, notice, seed + ' total untaught');
    assert.equal(b.respond('does the crate hold more stones than the ladder?', { seed }).text, notice, seed + ' compare untaught');
    assert.equal(b.respond('which holds more stones, the crate or the ladder?', { seed }).text, notice, seed + ' which untaught');
  }
});

test('phase 56bf job B: pronoun it in two-part ask', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });

    assert.equal(b.respond('what colour is the gate and what is it made of?', { seed }).text, 'green and wood', seed + ' colour+material');
    assert.equal(b.respond('what is the gate made of and what colour is it?', { seed }).text, 'wood and green', seed + ' material+colour');
    assert.equal(b.respond('what colour is the gate and what is it made of and how many stones does it hold?', { seed }).text, 'green, wood and none', seed + ' untaught third');
    assert.equal(b.respond('what colour is the cord and what is it made of?', { seed }).text, notice, seed + ' untaught cord');

    const b2 = new Brain({ seed });
    b2.respond('the kettle is tin', { seed });
    assert.equal(b2.respond('what colour is the gate and what is it made of?', { seed }).text, notice, seed + ' fresh kettle no tin leak');
  }
});

test('phase 56bf job C: one subject two relations', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });

    assert.equal(b.respond('does petra own the mill and live in bergen?', { seed }).text, 'yes', seed + ' petra bergen');
    assert.equal(b.respond('does petra own the mill and live in turku?', { seed }).text, 'no', seed + ' petra turku');
    assert.equal(b.respond('is the gate green and made of wood?', { seed }).text, 'yes', seed + ' gate wood');
    assert.equal(b.respond('is the gate green and made of tin?', { seed }).text, 'no', seed + ' gate tin');
    assert.equal(b.respond('does petra own the mill and live in the market?', { seed }).text, notice, seed + ' untaught place');
    assert.equal(b.respond('is the gate made of wood and the kettle made of tin?', { seed }).text, 'yes', seed + ' two-subject');
  }
});
