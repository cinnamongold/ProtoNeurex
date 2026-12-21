import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { ENGINE_ABSTENTION_GATE, FACT_ENGINE_GATE, RECALL_ENGINE_GATE } from '../src/generator.js';
import { ENGINE_TARGETS, PHASE33_ENGINE_ALONE } from '../scripts/engine-eval.mjs';

test('fact-level contrast is opt-in, uses only other taught replies and persists in the readout', () => {
  const plain = new Brain({ seed: 1337 });
  plain.teach({ input: 'what color is the car?', replyText: 'blue' });
  const plainSecond = plain.teach({ input: 'what color is the van?', replyText: 'red' });
  assert.equal(plainSecond.neural.association.contrastNegatives, 0, 'default full-system brain keeps the phase 33 readout');
  const brain = new Brain({ seed: 1337, factContrast: true });
  const first = brain.teach({ input: 'what color is the car?', replyText: 'blue' });
  assert.equal(first.neural.association.contrastNegatives, 0);
  const second = brain.teach({ input: 'what color is the van?', replyText: 'red' });
  assert.ok(second.neural.association.contrastNegatives > 0);
  const blue = brain.tokenizer.tokens.find(t => t.text === 'blue');
  const red = brain.tokenizer.tokens.find(t => t.text === 'red');
  assert.ok(blue && red);
  assert.ok(brain._factContrastIds('red').includes(blue.id), 'other fact answer is a contrast negative');
  assert.ok(brain._factContrastIds('blue').includes(red.id), 'other fact answer is a contrast negative');
  const snap = JSON.parse(JSON.stringify(brain.snapshot()));
  const restored = Brain.fromSave(snap);
  assert.equal(restored.settings.factContrast, true);
  assert.deepEqual(restored.neural.snapshot().readout, brain.neural.snapshot().readout);
  assert.ok(restored._factContrastIds('red').includes(blue.id));
});

test('engine-only abstention is off by default and gates low-confidence top choices when enabled', () => {
  const brain = new Brain({ seed: 1337 });
  brain.teach({ input: 'what color is the car?', replyText: 'blue' });
  const raw = brain.respondEngineOnly('what color is the car?', { seed: 7 });
  assert.equal(raw.text, 'blue');
  assert.equal(raw.abstained, undefined);
  const fresh = Brain.fromSave(JSON.parse(JSON.stringify(brain.snapshot())));
  fresh.chat = [];
  fresh.recentOutputs = [];
  const gated = fresh.respondEngineOnly('what color is the car?', { seed: 7, abstain: true });
  assert.equal(gated.kind, 'status');
  assert.equal(gated.abstained, true);
  assert.equal(gated.replyKind, 'engine-abstained');
  assert.equal(fresh.lastDiagnostics.selection.engineAbstention.passed, false);
  assert.equal(fresh.lastDiagnostics.selection.engineAbstention.reason, 'low-score');
  assert.equal(fresh.lastDiagnostics.selection.engine.text, 'blue');
});

test('phase 34 gates expose training-split calibrated floors separate from raw top guessing', () => {
  assert.ok(ENGINE_ABSTENTION_GATE.scoreFloor > 0);
  assert.ok(ENGINE_ABSTENTION_GATE.marginRatioFloor > 0);
  assert.ok(FACT_ENGINE_GATE.scoreFloor > 0);
  assert.ok(RECALL_ENGINE_GATE.scoreFloor > 0);
  assert.match(ENGINE_ABSTENTION_GATE.calibration, /train split/);
  assert.match(FACT_ENGINE_GATE.calibration, /train split/);
  assert.match(RECALL_ENGINE_GATE.calibration, /train split/);
});

test('engine-eval keeps the phase 33 before table and phase 34 targets', () => {
  assert.deepEqual(PHASE33_ENGINE_ALONE['held-out facts'], { correct: 6, total: 108, abstained: 0, wrong: 102 });
  assert.deepEqual(PHASE33_ENGINE_ALONE['wording split'], { correct: 121, total: 240, abstained: 0, wrong: 119 });
  assert.equal(ENGINE_TARGETS.heldOutFacts.correct, 40);
  assert.equal(ENGINE_TARGETS.heldOutFacts.maxWrong, 10);
  assert.equal(ENGINE_TARGETS.heldOutWording.correct, 150);
  assert.deepEqual(ENGINE_TARGETS.reasoningSections, ['comparison', 'category', 'quantities', 'percent']);
});
