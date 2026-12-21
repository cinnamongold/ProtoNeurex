import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Brain } from '../src/brain.js';
import { RECALL_ENGINE_GATE } from '../src/generator.js';
import { lastAnswerRoute } from '../src/ui-helpers.js';

test('engine-only mode uses the top candidate and skips direct recall forcing', () => {
  const brain = new Brain({ seed: 1337 });
  brain.teach({ input: 'what color is the car?', replyText: 'blue' });
  brain.teach({ input: 'what color is the van?', replyText: 'red' });
  const msg = brain.respondEngineOnly('what color is the car?', { seed: 7 });
  assert.equal(msg.text, 'blue');
  assert.equal(msg.replyKind, 'engine-only');
  assert.equal(brain.lastDiagnostics.engineOnly, true);
  assert.equal(brain.lastDiagnostics.selection.engineOnly, true);
  assert.equal(brain.lastDiagnostics.selection.engineDecided, false);
  assert.equal(brain.lastDiagnostics.selection.engine.text, 'blue');
});

test('recall engine gate lets a confident direct top answer and records the route', () => {
  const brain = new Brain({ seed: 1337 });
  brain.teach({ input: 'what color is the car?', replyText: 'blue' });
  brain.teach({ input: 'what color is the van?', replyText: 'red' });
  const msg = brain.respond('what color is the car?', { seed: 7 });
  assert.equal(msg.text, 'blue');
  const sel = brain.lastDiagnostics.selection;
  assert.equal(sel.engineDecided, true);
  assert.equal(sel.engineGate.passed, true);
  assert.equal(sel.engineGate.topDirectTier, 'exact');
  assert.equal(sel.engineGate.reason, 'passed');
  assert.ok(sel.engine.final >= RECALL_ENGINE_GATE.scoreFloor);
  assert.ok((sel.engine.marginRatio ?? 1) >= RECALL_ENGINE_GATE.marginRatioFloor);
  assert.equal(lastAnswerRoute(msg, brain.lastDiagnostics), 'engine');
});

test('recall engine gate falls back when the top is not a direct recall candidate', () => {
  const brain = new Brain({ seed: 1337 });
  brain.teach({ input: 'what color is the car?', replyText: 'blue' });
  brain.teach({ input: 'what color is the van?', replyText: 'red' });
  brain.respond('tell me about the car', { seed: 7 });
  const sel = brain.lastDiagnostics.selection;
  assert.equal(sel.engineDecided, false);
  assert.equal(sel.engineGate.passed, false);
  assert.ok(['not-recall', 'top-not-recall'].includes(sel.engineGate.reason));
});

test('spaced neural reviews trigger after 12 further new teachings', () => {
  const brain = new Brain({ seed: 1337 });
  for (let i = 0; i < 13; i++) {
    brain.teach({ input: `item ${i} is a test`, replyText: `value ${i}` });
  }
  assert.equal(brain._neuralTeachCount, 13);
  const last = brain.lastNeuralFeedback;
  assert.equal(last.passes, 1);
  assert.equal(last.spacedReviews, 1);
  assert.ok(brain._neuralReviewQueue.every(item => item.due > 13));
});

test('feedback passes option repeats exposure and reports the pass count', () => {
  const one = new Brain({ seed: 1337 });
  const three = new Brain({ seed: 1337 });
  for (const b of [one, three]) {
    b.tokenizer.observe('the sky is blue');
    b.tokenizer.observe('blue');
  }
  const r1 = one._feedback('the sky is blue', 'blue', { passes: 1 });
  const r3 = three._feedback('the sky is blue', 'blue', { passes: 3 });
  assert.equal(r1.passes, 1);
  assert.equal(r3.passes, 3);
  assert.ok(r3.stimulated > r1.stimulated);
  assert.ok(r3.synapseDelta > 0);
  assert.ok(r3.readoutDelta > 0);
});

test('last-route labels cover the main decision routes', () => {
  assert.equal(lastAnswerRoute({ kind: 'generated', text: 'blue' }, { selection: { engineDecided: true } }), 'engine');
  assert.equal(lastAnswerRoute({ kind: 'generated', text: 'blue', layerUsed: true }, {}), 'layer');
  assert.equal(lastAnswerRoute({ kind: 'generated', text: 'blue', comparisonInference: { inferred: true } }, {}), 'comparison');
  assert.equal(lastAnswerRoute({ kind: 'generated', text: 'blue' }, { selection: {}, candidates: [{ text: 'blue', directMatch: { tier: 'exact' }, origins: [] }] }), 'recall');
  assert.equal(lastAnswerRoute({ kind: 'generated', text: 'blue' }, { selection: {}, candidates: [{ text: 'blue', origins: ['fact'] }] }), 'fact');
  assert.equal(lastAnswerRoute({ kind: 'status', text: 'not learned', abstained: true }, {}), 'abstain');
  assert.equal(lastAnswerRoute(null, {}), '—');
});

test('the Lab has the one-line last-route readout', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  assert.match(html, /id="lastRoute"[^>]*>Last route: —<\/p>/);
  assert.match(ui, /lastAnswerRoute/);
  assert.match(ui, /m\.role === 'brain'/);
  assert.match(ui, /'Last route: ' \+ lastAnswerRoute/);
});
