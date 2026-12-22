import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('adversarial wording set has zero wrong answers', () => {
  const r = spawnSync(process.execPath, ['scripts/adversarial.mjs'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.match(r.stdout, /full system: correct \d+\/\d+, wrong 0, abstained \d+/);
  assert.match(r.stdout, /engine alone: correct \d+\/\d+, wrong 0, abstained \d+/);
});
