import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const seeds = [1, 2, 3, 4, 5, 6];
const notice = "The system doesn't know how to respond. Double-tap to teach it";

function run(setup, q, seed) {
  const b = new Brain({ seed });
  for (const s of setup) b.respond(s, { seed });
  b.chat = []; b.recentOutputs = [];
  return b.respond(q, { seed }).text;
}

const story = ['ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor',
  'selma lives in bergen', 'milan lives in turku', 'the gate is green', 'the crate holds nine stones',
  'the morning fog is thick', 'petra is the owner of the mill'];

test('phase 56as Job A: bare statement confirms', () => {
  for (const seed of seeds) {
    const setup = ['the gate is green', 'the crate holds nine stones'];
    assert.equal(run(setup, 'the gate is green', seed), 'yes');
    assert.equal(run(setup, 'the gate is red', seed), notice);
    const b = new Brain({ seed });
    assert.equal(b.respond('the door is blue', { seed }).text, notice);
    assert.equal(b.factEntries.length, 1);
  }
});

test('phase 56as Job B: compound statement false clause', () => {
  for (const seed of seeds) {
    const setup = ['the gate is green', 'the crate holds nine stones', 'ravi is a baker'];
    assert.equal(run(setup, 'the gate is green and the crate holds ten stones?', seed), 'no');
    assert.equal(run(setup, 'the gate is green and the crate holds nine stones?', seed), 'yes');
    assert.equal(run(setup, 'the gate is green and the crate holds nine stones and ravi is a baker?', seed), 'yes');
    assert.equal(run(setup, 'the gate is green and the crate holds ten stones and ravi is a baker?', seed), 'no');
    assert.equal(run(setup, 'the gate is green and the cord holds nine stones?', seed), notice);
  }
});

test('phase 56as Job C: negation about untaught value abstains', () => {
  for (const seed of seeds) {
    assert.equal(run(story, 'who is not a blacksmith?', seed), notice);
    assert.equal(run(story, 'what is not purple?', seed), notice);
    assert.equal(run(story, 'who does not live in lima?', seed), notice);
    assert.equal(run(story, 'who is not a tailor?', seed), 'ravi, nina, otto, selma and milan');
    assert.equal(run(story, 'who does not live in bergen?', seed), 'milan, ravi, nina, otto and hari');
  }
});

test('phase 56as Job D: either/or names true side', () => {
  for (const seed of seeds) {
    const setup = ['the gate is green'];
    assert.equal(run(setup, 'is the gate green or red?', seed), 'green');
    assert.equal(run(setup, 'is the gate green or blue?', seed), 'green');
    assert.equal(run(setup, 'is the gate red or purple?', seed), notice);
    assert.equal(run(setup, 'is the gate red or blue?', seed), 'no');
  }
});
