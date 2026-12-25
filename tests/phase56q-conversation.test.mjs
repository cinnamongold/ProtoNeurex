import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';

test('five-turn comparison conversation carries the referent and abstains when needed', () => {
  const b = new Brain({ seed: 1 });
  const replies = [];
  const r1 = b.respond('teach: the box is bigger than the jar => the box is bigger than the jar', { seed: 7 });
  replies.push(r1.text);
  const r2 = b.respond('is the box bigger than the jar?', { seed: 7 });
  replies.push(r2.text);
  const r3 = b.respond('and the jar?', { seed: 7 });
  replies.push(r3.text);
  const r4 = b.respond('which is bigger?', { seed: 7 });
  replies.push(r4.text);
  const r5 = b.respond('is the box bigger than the jar?', { seed: 7 });
  replies.push(r5.text);

  assert.equal(r2.text, 'the box is bigger than the jar');
  assert.equal(r3.abstained, true, 'turn 3 abstains instead of copying turn 2');
  assert.equal(r4.text, 'the box is bigger than the jar');
  assert.equal(r5.text, r2.text, 'the same question gives the same answer');
  assert.notEqual(r4.text, r3.text, 'turn 4 does not copy the abstention');
  assert.ok(r4.followupContext && r4.followupContext.chain, 'turn 4 uses the follow-up chain');
});