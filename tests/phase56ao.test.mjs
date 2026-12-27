import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const seeds = [1, 2, 3, 4, 5, 6];
const notice = "The system doesn't know how to respond. Double-tap to teach it";
const timeWords = ['now', 'today', 'tomorrow', 'yesterday', 'tonight', 'this morning'];

test('phase 56ao Job A: yes/no question with time word answers yes/no', () => {
  for (const seed of seeds) {
    for (const tw of timeWords) {
      const b = new Brain({ seed });
      b.respond('the gate is green', { seed });
      b.chat = []; b.recentOutputs = [];
      assert.equal(b.respond(`is the gate green ${tw}?`, { seed }).text, 'yes', tw);
    }
    // negated forms
    const b1 = new Brain({ seed });
    b1.respond('the gate is green', { seed });
    b1.chat = []; b1.recentOutputs = [];
    assert.equal(b1.respond("isn't the gate green now?", { seed }).text, 'yes');
    const b2 = new Brain({ seed });
    b2.respond('the gate is green', { seed });
    b2.chat = []; b2.recentOutputs = [];
    assert.equal(b2.respond('is the gate not green now?', { seed }).text, 'no');
    // other yes/no shapes already working
    const b3 = new Brain({ seed });
    b3.respond('the crate holds nine stones', { seed });
    b3.chat = []; b3.recentOutputs = [];
    assert.equal(b3.respond('does the crate hold nine stones now?', { seed }).text, 'yes');
    const b4 = new Brain({ seed });
    b4.respond('the tea is sweet', { seed });
    b4.chat = []; b4.recentOutputs = [];
    assert.equal(b4.respond('is the tea sweet now?', { seed }).text, 'yes');
  }
});

test('phase 56ao Job B: bare time words work in every relation', () => {
  const story = ['selma lives in bergen', 'ivo works at nordic', 'petra owns the mill', 'hari is a tailor', 'the crate holds nine stones', 'the lamp is made of brass', 'the gate is green', 'the tea is sweet'];
  for (const seed of seeds) {
    // tailor role
    for (const tw of timeWords) {
      const b = new Brain({ seed });
      for (const s of story) b.respond(s, { seed });
      b.chat = []; b.recentOutputs = [];
      assert.equal(b.respond(`who is a tailor ${tw}?`, { seed }).text, 'hari', tw);
      const b2 = new Brain({ seed });
      for (const s of story) b2.respond(s, { seed });
      b2.chat = []; b2.recentOutputs = [];
      assert.equal(b2.respond(`what is hari ${tw}?`, { seed }).text, 'a tailor', tw);
    }
    // location
    const b3 = new Brain({ seed });
    for (const s of story) b3.respond(s, { seed });
    b3.chat = []; b3.recentOutputs = [];
    assert.equal(b3.respond('where does selma live tomorrow?', { seed }).text, 'bergen');
    const b4 = new Brain({ seed });
    for (const s of story) b4.respond(s, { seed });
    b4.chat = []; b4.recentOutputs = [];
    assert.equal(b4.respond('where does selma live this morning?', { seed }).text, 'bergen');
    // ownership
    const b5 = new Brain({ seed });
    for (const s of story) b5.respond(s, { seed });
    b5.chat = []; b5.recentOutputs = [];
    assert.equal(b5.respond('who owns the mill this morning?', { seed }).text, 'petra');
    // quantity
    for (const tw of ['tomorrow', 'yesterday', 'tonight', 'this morning']) {
      const b = new Brain({ seed });
      for (const s of story) b.respond(s, { seed });
      b.chat = []; b.recentOutputs = [];
      assert.equal(b.respond(`how many stones does the crate hold ${tw}?`, { seed }).text, 'nine', tw);
    }
  }
});

test('phase 56ao Job C: conflicting time facts never hand back the other time value', () => {
  for (const seed of seeds) {
    const story = ['the crate holds nine stones at noon', 'the crate holds ten stones at night'];
    const b = new Brain({ seed });
    for (const s of story) b.respond(s, { seed });
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('how many stones does the crate hold at noon?', { seed }).text, 'nine');
    const b2 = new Brain({ seed });
    for (const s of story) b2.respond(s, { seed });
    b2.chat = []; b2.recentOutputs = [];
    assert.equal(b2.respond('how many stones does the crate hold at night?', { seed }).text, 'ten');
    const b3 = new Brain({ seed });
    for (const s of story) b3.respond(s, { seed });
    b3.chat = []; b3.recentOutputs = [];
    assert.equal(b3.respond('how many stones does the crate hold?', { seed }).text, notice);
    const b4 = new Brain({ seed });
    for (const s of story) b4.respond(s, { seed });
    b4.chat = []; b4.recentOutputs = [];
    assert.equal(b4.respond('does the crate hold nine stones?', { seed }).text, notice);
    const b5 = new Brain({ seed });
    for (const s of story) b5.respond(s, { seed });
    b5.chat = []; b5.recentOutputs = [];
    assert.equal(b5.respond('does the crate hold nine stones at noon?', { seed }).text, 'yes');
    const b6 = new Brain({ seed });
    for (const s of story) b6.respond(s, { seed });
    b6.chat = []; b6.recentOutputs = [];
    assert.equal(b6.respond('does the crate hold ten stones at night?', { seed }).text, 'yes');
  }
});

test('phase 56ao Job D: when and what time agree', () => {
  for (const seed of seeds) {
    const story = ['the meeting is at noon', 'the meeting is at nine tomorrow'];
    const b = new Brain({ seed });
    for (const s of story) b.respond(s, { seed });
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('when is the meeting?', { seed }).text, notice);
    const b2 = new Brain({ seed });
    for (const s of story) b2.respond(s, { seed });
    b2.chat = []; b2.recentOutputs = [];
    assert.equal(b2.respond('what time is the meeting?', { seed }).text, notice);
    // single fact
    const b3 = new Brain({ seed });
    b3.respond('the shop opens at nine tomorrow', { seed });
    b3.chat = []; b3.recentOutputs = [];
    assert.equal(b3.respond('when does the shop open?', { seed }).text, 'nine');
    const b4 = new Brain({ seed });
    b4.respond('the shop opens at nine tomorrow', { seed });
    b4.chat = []; b4.recentOutputs = [];
    assert.equal(b4.respond('when does the shop open tomorrow?', { seed }).text, 'the shop opens at nine tomorrow');
  }
});
