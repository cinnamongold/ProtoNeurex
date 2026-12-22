import test from 'node:test';
import assert from 'node:assert/strict';
import { runProbe46 } from '../scripts/probe46-lib.mjs';

test('hard wording keeps most probes passing after filler stripping', () => {
  const result = runProbe46({ seeds: [20261221], hard: true, verbose: false });
  assert.ok(result.failed <= 30, result.failed + ' hard probes failed');
});
