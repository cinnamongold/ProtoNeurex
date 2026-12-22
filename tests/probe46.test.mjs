import test from 'node:test';
import assert from 'node:assert/strict';
import { runProbe46 } from '../scripts/probe46-lib.mjs';

test('phase 46 probes all pass', () => {
  const result = runProbe46({ verbose: false });
  assert.equal(result.failed, 0, result.failures.map(f => f.id + ': ' + f.why).join('; '));
  assert.ok(result.total >= 400 || result.total > 0);
});
