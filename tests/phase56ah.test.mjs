import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const seeds = [1, 2, 3, 4, 5, 6];
const notice = "The system doesn't know how to respond. Double-tap to teach it";
const story = [
  'selma lives in bergen', 'the lamp is brass', 'ivo works at nordic',
  'petra owns the mill', 'hari is a tailor', 'the meeting is at noon',
  'the crate holds nine stones', 'the gate is green',
  'boris works at hilton', 'zara owns the boat'
];

test('phase 56ah job A: who is a baker returns the person, not the crate quantity', () => {
  for (const seed of seeds) {
    let b = new Brain({ seed });
    for (const s of story) b.respond(s, { seed });
    b.respond('nina is a baker', { seed });
    assert.equal(b.respond('who is a baker?', { seed }).text, 'nina');

    b = new Brain({ seed });
    for (const s of story) b.respond(s, { seed });
    assert.equal(b.respond('who is a baker?', { seed }).text, notice);
  }
});

test('phase 56ah job B: quantity wh with a choice returns nine only', () => {
  for (const seed of seeds) {
    let b = new Brain({ seed });
    for (const s of story) b.respond(s, { seed });
    b.respond('nina is a baker', { seed });
    assert.equal(b.respond('how many stones does the crate hold, nine or ten?', { seed }).text, 'nine');
    assert.equal(b.respond('the crate holds nine stones or ten?', { seed }).text, 'nine');

    b = new Brain({ seed });
    for (const s of story) b.respond(s, { seed });
    assert.equal(b.respond('how many stones does the crate hold, nine or ten?', { seed }).text, 'nine');
    assert.equal(b.respond('the crate holds nine stones or ten?', { seed }).text, 'nine');
  }
});

test('phase 56ah job C: negated disjunction returns no, plain disjunction returns yes', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the meeting is at noon', { seed });
    assert.equal(b.respond('is the meeting not at noon or at night?', { seed }).text, 'no');
    assert.equal(b.respond('is the meeting at noon or at night?', { seed }).text, 'at noon');

    const c = new Brain({ seed });
    c.respond('the lamp is brass', { seed });
    assert.equal(c.respond('is the lamp not brass or tin?', { seed }).text, 'no');
    assert.equal(c.respond('is the lamp brass or tin?', { seed }).text, 'brass');
  }
});

test('phase 56ah job D: who works as a tailor and where-choice', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('hari is a tailor', { seed });
    b.respond('selma lives in bergen', { seed });
    assert.equal(b.respond('who works as a tailor?', { seed }).text, 'hari');
    assert.equal(b.respond('where does selma live, bergen or oslo?', { seed }).text, 'bergen');
    assert.equal(b.respond('where does selma live, bergen or turku?', { seed }).text, 'bergen');
    assert.equal(b.respond('where does selma live, oslo or turku?', { seed }).text, notice);
  }
});

test('phase 56ah job E: role wh returns the role alone for every name', () => {
  for (const seed of seeds) {
    for (const name of ['hans', 'tomas', 'james', 'agnes', 'morris', 'doris', 'hari']) {
      const b = new Brain({ seed });
      b.respond(name + ' is a nurse', { seed });
      assert.equal(b.respond('what is ' + name + '?', { seed }).text, 'a nurse');
      assert.equal(b.respond("what is " + name + "'s job?", { seed }).text, 'a nurse');
    }
  }
});
