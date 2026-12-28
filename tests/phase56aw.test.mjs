import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1, 2, 3, 4, 5, 6];

test('phase 56aw job A: tell me about X matches what do you know about X', () => {
  for (const seed of seeds) {
    const facts = ['ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor', 'selma lives in bergen', 'milan lives in turku', 'the gate is green', 'the crate holds nine stones', 'the morning fog is thick', 'petra is the owner of the mill', 'the kettle is tin'];
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });
    const things = ['ravi', 'nina', 'otto', 'hari', 'selma', 'milan', 'the gate', 'the crate', 'the morning fog', 'petra', 'the kettle'];
    for (const thing of things) {
      assert.equal(
        b.respond('tell me about ' + thing, { seed }).text,
        b.respond('what do you know about ' + thing + '?', { seed }).text
      );
    }
    assert.equal(b.respond('tell me about the gate', { seed }).text, 'green');
    assert.equal(b.respond('tell me about petra', { seed }).text, 'the owner of the mill');
    assert.notEqual(b.respond('tell me about the gate', { seed }).text, 'tin');
    assert.notEqual(b.respond('tell me about petra', { seed }).text, 'green');

    const c = new Brain({ seed });
    assert.equal(c.respond('tell me about the cord', { seed }).text, SYSTEM_NOTICE_TEXT);
  }
});

test('phase 56aw job B: ownership questions', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('petra is the owner of the mill', { seed });
    b.respond('zara owns the boat', { seed });
    b.respond('otto is a pilot', { seed });
    assert.equal(b.respond('who owns the mill?', { seed }).text, 'petra');
    assert.equal(b.respond('what does petra own?', { seed }).text, 'the mill');
    assert.equal(b.respond('does petra own the mill?', { seed }).text, 'yes');
    assert.equal(b.respond('does petra own the boat?', { seed }).text, 'no');
    assert.equal(b.respond('is petra the owner of the boat?', { seed }).text, 'no');

    const b2 = new Brain({ seed });
    b2.respond('petra owns the mill', { seed });
    b2.respond('petra is the owner of the mill', { seed });
    assert.equal(b2.respond('who owns the mill?', { seed }).text, 'petra');
    assert.equal(b2.respond('what does petra own?', { seed }).text, 'the mill');

    const b3 = new Brain({ seed });
    b3.respond('mira is the owner of the car', { seed });
    b3.respond('zara owns the boat', { seed });
    assert.equal(b3.respond('who owns the car?', { seed }).text, 'mira');
    assert.equal(b3.respond('what does mira own?', { seed }).text, 'the car');
  }
});

test('phase 56aw job C: negated who for ownership', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('petra is the owner of the mill', { seed });
    b.respond('zara owns the boat', { seed });
    assert.equal(b.respond('who does not own the mill?', { seed }).text, 'zara');
    assert.equal(b.respond('who does not own the boat?', { seed }).text, 'petra');

    const b2 = new Brain({ seed });
    b2.respond('petra is the owner of the mill', { seed });
    assert.equal(b2.respond('who does not own the mill?', { seed }).text, SYSTEM_NOTICE_TEXT);
  }
});