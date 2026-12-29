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

test('phase 56ar Job A: negated who/where over mixed facts', () => {
  for (const seed of seeds) {
    const roles = ['ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor'];
    const story = [...roles, 'the gate is green', 'the crate holds nine stones', 'the morning fog is thick', 'selma lives in bergen', 'milan lives in turku'];

    assert.equal(run(story, 'who is not a baker?', seed), 'nina, otto, hari, selma and milan');
    assert.equal(run(story, 'who is not a nurse?', seed), 'ravi, otto, hari, selma and milan');
    assert.equal(run(story, 'who does not live in bergen?', seed), 'milan, ravi, nina, otto and hari');
    assert.equal(run(story, 'who does not live in turku?', seed), 'selma, ravi, nina, otto and hari');
    assert.equal(run(story, 'who is a baker?', seed), 'ravi');

    assert.equal(run([...roles, 'the gate is green'], 'who is not a baker?', seed), 'nina, otto and hari');
    assert.equal(run(['selma lives in bergen', 'milan lives in turku', 'the crate holds nine stones'], 'who does not live in bergen?', seed), 'milan');

    assert.equal(run(roles, 'who is not a blacksmith?', seed), notice);
    assert.equal(run(['ravi is a baker', 'nina is a baker'], 'who is not a baker?', seed), 'none');
    assert.equal(run(['the gate is green'], 'who is not a baker?', seed), notice);
    assert.equal(run(['petra is the owner of the mill'], "isn't petra the owner of the mill?", seed), 'yes');
  }
});

test('phase 56ar Job C: statement and tag questions', () => {
  for (const seed of seeds) {
    const s = ['the gate is green', 'the crate holds nine stones'];
    assert.equal(run(s, 'the gate is green and the crate holds nine stones?', seed), 'yes');
    assert.equal(run(s, 'the gate is green and the crate holds ten stones?', seed), 'no');
    assert.equal(run(['the gate is green'], 'the gate is green, right?', seed), 'yes');
    assert.equal(run(['the gate is green'], 'the gate is not green, right?', seed), 'no');
    assert.equal(run(['the gate is green'], 'green is the gate?', seed), 'yes');
    assert.equal(run(['the gate is green', 'the sky is orange at dusk'], 'the gate is green at noon?', seed), 'yes');
  }
});
