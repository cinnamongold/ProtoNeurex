import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { lastAnswerRoute } from '../src/ui-helpers.js';

test('phase 52 warm chat: candidate retrieval runs on second turn', () => {
  const brain = new Brain({ seed: 7 });
  brain.teach({ input: 'the kava is blue', replyText: 'blue' });
  const q1 = brain.respondEngineOnly('what color is the kava?', { seed: 7 });
  const q2 = brain.respondEngineOnly('what color is the kava?', { seed: 7 });
  assert.ok(q1 && q2, 'both turns produce answers');
  assert.equal(String(q1.text).trim(), 'blue');
  assert.equal(String(q2.text).trim(), 'blue');
  assert.equal(lastAnswerRoute(q1, brain.lastDiagnostics), 'engine');
  // second turn must still run candidate retrieval (warm chat), not skip it
  assert.ok(Array.isArray(brain.lastDiagnostics?.factMatches) && brain.lastDiagnostics.factMatches.length > 0, 'warm turn has candidate fact matches');
  assert.ok(!q2.abstained && !q2.refused, 'warm turn is not abstained');
});
