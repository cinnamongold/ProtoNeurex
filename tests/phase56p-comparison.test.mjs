import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

function setup() {
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'the box is bigger than the jar', replyText: 'noted' });
  b.teach({ input: 'the jar is bigger than the coin', replyText: 'noted' });
  b.teach({ input: 'the coin is bigger than the spoon', replyText: 'noted' });
  return b;
}

function ask(b, text) {
  const clone = JSON.parse(JSON.stringify(b.snapshot()));
  const bb = Brain.fromSave(clone);
  bb.chat = [];
  bb.recentOutputs = [];
  return bb.respond(text, { seed: 7 });
}

test('phase 56p: yes/no comparison answers are one true statement', () => {
  const b = setup();
  const cases = [
    ['is the box bigger than the coin?', 'the box is bigger than the coin'],
    ['is the coin smaller than the box?', 'the box is bigger than the coin'],
    ['is the box bigger than the spoon?', 'the box is bigger than the spoon'],
    ['is the jar smaller than the spoon?', 'the jar is bigger than the spoon'],
    ['is the spoon bigger than the box?', 'the box is bigger than the spoon']
  ];
  for (const [q, expected] of cases) {
    const msg = ask(b, q);
    assert.equal(msg.text, expected, q);
  }
  const moon = ask(b, 'is the moon bigger than the box?');
  assert.equal(moon.text, SYSTEM_NOTICE_TEXT);
  assert.equal(moon.abstained, true);
});