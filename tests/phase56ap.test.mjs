import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const seeds = [1, 2, 3, 4, 5, 6];
const notice = "The system doesn't know how to respond. Double-tap to teach it";

const story = ['the gate is green', 'the sky is orange at dusk', 'the door is red at noon'];

test('phase 56ap Job A: one subject time fact does not touch another subject', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const s of story) b.respond(s, { seed });
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('what color is the gate tonight?', { seed }).text, 'green');
    assert.equal(b.respond('what color is the gate at noon?', { seed }).text, 'green');
    assert.equal(b.respond('what color is the gate this morning?', { seed }).text, 'green');
    assert.equal(b.respond('at dusk, what color is the gate?', { seed }).text, 'green');
    assert.equal(b.respond('what colour is the gate tonight?', { seed }).text, 'green');
    assert.equal(b.respond('which color is the gate tonight?', { seed }).text, 'green');
    assert.equal(b.respond('what color is the sky?', { seed }).text, 'orange');
    assert.equal(b.respond('what color is the door?', { seed }).text, 'red');
    // new subject learned after
    const b2 = new Brain({ seed });
    for (const s of story) b2.respond(s, { seed });
    b2.respond('the boat is yellow', { seed });
    b2.chat = []; b2.recentOutputs = [];
    assert.equal(b2.respond('what color is the boat tonight?', { seed }).text, 'yellow');
  }
});

test('phase 56ap Job B: never answer with another subject fact', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const s of story) b.respond(s, { seed });
    b.respond('what color is the door?', { seed });
    b.chat = []; b.recentOutputs = [];
    const m = b.respond('tell me the color of the gate tonight', { seed });
    assert.notEqual(m.text, 'the door is red at noon');
    assert.ok(m.text === 'green' || m.text === notice);
  }
});

test('phase 56ap Job C: conflicting time facts and morning handling', () => {
  for (const seed of seeds) {
    // conflicting door facts
    const b = new Brain({ seed });
    b.respond('the door is red at noon', { seed });
    b.respond('the door is blue at night', { seed });
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('what color is the door?', { seed }).text, notice);
    assert.equal(b.respond('what color is the door at noon?', { seed }).text, 'red');
    assert.equal(b.respond('what color is the door at night?', { seed }).text, 'blue');
    // gate yes/no
    const b2 = new Brain({ seed });
    for (const s of story) b2.respond(s, { seed });
    b2.chat = []; b2.recentOutputs = [];
    assert.equal(b2.respond('is the gate green tonight?', { seed }).text, 'yes');
    assert.equal(b2.respond('is the gate red tonight?', { seed }).text, 'no');
    // sky now abstains
    const b3 = new Brain({ seed });
    b3.respond('the sky is orange at dusk', { seed });
    b3.chat = []; b3.recentOutputs = [];
    assert.equal(b3.respond('what color is the sky now?', { seed }).text, notice);
    // morning handling
    const b4 = new Brain({ seed });
    b4.respond('the cup is white in the morning', { seed });
    b4.chat = []; b4.recentOutputs = [];
    assert.equal(b4.respond('what color is the cup in the morning?', { seed }).text, 'white');
    assert.equal(b4.respond('what color is the cup?', { seed }).text, 'white');
  }
});

test('phase 56ap Job D: when and what time agree on conflict and trailing marker', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the shop opens at nine tomorrow', { seed });
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('when does the shop open tomorrow?', { seed }).text, 'nine tomorrow');
    assert.equal(b.respond('at what time does the shop open tomorrow?', { seed }).text, 'nine tomorrow');
    assert.equal(b.respond('when does the shop open?', { seed }).text, 'nine');
    assert.equal(b.respond('what time does the shop open?', { seed }).text, 'nine');
  }
});