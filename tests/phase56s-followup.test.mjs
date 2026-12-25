import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

test('bare inverse comparison settles over mass chain', () => {
  const b = new Brain({ seed: 1 });
  b.respond('the anvil is heavier than the sack', { seed: 2 });
  b.respond('the sack is heavier than the pouch', { seed: 2 });
  const m1 = b.respond('which is lighter?', { seed: 2 });
  assert.ok(!String(m1.text).includes("doesn't know"));
  const m2 = b.respond('which is shorter?', { seed: 2 });
  assert.ok(!String(m2.text).includes("doesn't know"));
});
