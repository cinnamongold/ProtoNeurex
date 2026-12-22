import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('no script teaches a test fact wording before scoring it as held-out', () => {
  const diag = readFileSync('scripts/diagnose-engine.mjs', 'utf8');
  // diagnose-engine must not teach base wordings of all facts (incl. test facts).
  assert.doesNotMatch(diag, /brain\.teach\(\{ input: base\.text/);
});
