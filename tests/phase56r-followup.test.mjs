import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';

test('reversed owner, inverse comparison, and job questions resolve', () => {
  const b1 = new Brain({ seed: 1 });
  b1.respond('teach: the cabin belongs to pia => pia', { seed: 7 });
  const r1 = b1.respond('the cabin belongs to who?', { seed: 7 });
  assert.equal(r1.text, 'pia');

  const b2 = new Brain({ seed: 1 });
  b2.respond('teach: the tin is taller than the mug => the tin is taller than the mug', { seed: 7 });
  const r2 = b2.respond('which is shorter?', { seed: 7 });
  assert.equal(r2.text, 'the mug is shorter than the tin');
  const r3 = b2.respond('which is heavier?', { seed: 7 });
  assert.equal(r3.abstained, true, 'no taught pair fixes the direction');

  const b3 = new Brain({ seed: 1 });
  b3.respond("teach: mira's job is nurse => nurse", { seed: 7 });
  const r4 = b3.respond("mira's job is what?", { seed: 7 });
  assert.equal(r4.text, 'nurse');
});

