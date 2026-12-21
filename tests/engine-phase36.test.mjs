import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { LEARNED_ABSTENTION_MODEL } from '../src/abstention.js';
import { ENGINE_ABSTENTION_GATE as GENERATOR_GATE } from '../src/generator.js';
import { ENGINE_LINEAGE_BYTE_CAP, hasEngineLineage } from '../src/lineage.js';
import { lastAnswerRoute, lastAnswerReadout } from '../src/ui-helpers.js';
import { runChainReasoning } from '../src/chain.js';
import {
  loadCorpus, evaluateReasoning, evaluateCategory, evaluateQuantities, evaluatePercent,
  evaluateConversational, evaluateLayers
} from '../scripts/eval.mjs';
import { PHASE35_ENGINE_ALONE, PHASE36_TARGETS } from '../scripts/engine-eval.mjs';

const corpus = loadCorpus();

test('learned abstention model is trained on the training split only and exported with its gate', () => {
  assert.equal(LEARNED_ABSTENTION_MODEL.kind, 'logistic-regression');
  assert.equal(LEARNED_ABSTENTION_MODEL.weights.length, 6);
  assert.equal(LEARNED_ABSTENTION_MODEL.mean.length, 6);
  assert.equal(LEARNED_ABSTENTION_MODEL.sd.length, 6);
  assert.ok(LEARNED_ABSTENTION_MODEL.threshold > 0 && LEARNED_ABSTENTION_MODEL.threshold < 1);
  assert.match(LEARNED_ABSTENTION_MODEL.training.split, /train split/);
  assert.equal(LEARNED_ABSTENTION_MODEL.training.wrong, 0);
  assert.equal(GENERATOR_GATE.model, 'facts-evidence-logistic-v1');
  assert.equal(GENERATOR_GATE.modelThreshold, LEARNED_ABSTENTION_MODEL.threshold);
  assert.match(GENERATOR_GATE.calibration, /train split/);
  assert.match(GENERATOR_GATE.calibration, /held-out rows never consulted/);
});

test('route exclusion: the engine never decides on any conversational or layer eval item', () => {
  const original = Brain.prototype.respond;
  const captured = [];
  const engineDecisions = [];
  Brain.prototype.respond = function patched(text, opts = {}) {
    const msg = this.respondEngineOnly(text, { ...opts, abstain: true });
    captured.push(msg ? { kind: msg.kind, replyKind: msg.replyKind, engineDecided: msg.engineDecided, abstained: msg.abstained, routeExcluded: msg.routeExcluded } : null);
    if (msg && msg.kind !== 'status' && !msg.abstained && msg.engineDecided === true) engineDecisions.push({ text, reply: msg.text });
    return msg;
  };
  let conv, layers;
  try {
    conv = evaluateConversational(corpus, { seed: 1337, brainSeed: 7 });
    layers = evaluateLayers(corpus, { seed: 1337, brainSeed: 7 });
  } finally {
    Brain.prototype.respond = original;
  }
  assert.deepEqual(engineDecisions, [], 'no engine decision may be made on conversational or layer items');
  assert.equal(captured.filter(m => m && m.kind !== 'status').length, 0, 'every engine-only reply there is a status abstention');
  assert.ok(captured.every(m => m && m.abstained === true), 'every captured reply starts as an abstention');
  assert.equal(conv.total, 30);
  assert.equal(conv.wrong, 0);
  assert.equal(conv.abstained, 30);
  assert.equal(layers.total, 25);
  assert.equal(layers.wrong, 0);
  assert.equal(layers.abstained, 25);
  for (const row of [...conv.rows, ...layers.rows]) {
    assert.equal(row.wrong, false);
    assert.equal(row.abstained, true);
    assert.ok(row.routeExcluded && ['conversational', 'layers'].includes(row.routeExcluded.route));
  }
});

test('phase 36 engine-alone reasoning stays at zero wrong and meets every reachable target', () => {
  const original = Brain.prototype.respond;
  Brain.prototype.respond = function patched(text, opts = {}) { return this.respondEngineOnly(text, { ...opts, abstain: true }); };
  let results;
  try {
    results = {
      comparison: evaluateReasoning(corpus, { seed: 1337, brainSeed: 7 }),
      category: evaluateCategory(corpus, { seed: 1337, brainSeed: 7 }),
      quantities: evaluateQuantities(corpus, { seed: 1337, brainSeed: 7 }),
      percent: evaluatePercent(corpus, { seed: 1337, brainSeed: 7 })
    };
  } finally {
    Brain.prototype.respond = original;
  }
  for (const [name, result] of Object.entries(results)) {
    assert.equal(result.wrong, 0, name + ' stays at zero wrong');
    const base = PHASE35_ENGINE_ALONE[name];
    assert.ok(result.correct >= Math.ceil(base.correct * 0.9), name + ' keeps at least 90% of phase 35 correct');
  }
  assert.ok(results.category.correct >= PHASE36_TARGETS.reasoningPerSection.category.correct);
  assert.ok(results.quantities.correct >= PHASE36_TARGETS.reasoningPerSection.quantities.correct);
  assert.ok(results.percent.correct >= PHASE36_TARGETS.reasoningPerSection.percent.correct);
  // Comparison is an honest partial: reverse comparative wordings are never taught.
  assert.ok(results.comparison.correct >= basePhase35('comparison'));
});

function basePhase35(name) { return PHASE35_ENGINE_ALONE[name].correct; }

test('chain answers add property inheritance, override, quantity arithmetic, percent links and ties with full lineage', () => {
  const cat = new Brain({ seed: 1337 });
  for (const input of ['a robin is a bird', 'a bird is an animal', 'birds can fly', 'a penguin is a bird', 'the penguin cannot fly', 'a rose is a flower', 'a flower is a plant', 'plants can grow']) {
    cat.teach({ input, replyText: 'noted' });
  }
  const fly = runChainReasoning('can a robin fly?', { facts: cat.factEntries });
  assert.equal(fly.text, 'a robin is a bird\nbirds can fly');
  assert.deepEqual(fly.factIds, ['exp_1', 'exp_3']);
  assert.equal(fly.inference.override, false);
  const grow = runChainReasoning('can a rose grow?', { facts: cat.factEntries });
  assert.equal(grow.text, 'a rose is a flower\na flower is a plant\nplants can grow');
  assert.deepEqual(grow.factIds, ['exp_6', 'exp_7', 'exp_8']);
  const msg = cat.respondEngineOnly('can a rose grow?', { seed: 7 });
  assert.equal(msg.engineDecided, true);
  assert.equal(lastAnswerRoute(msg, cat.lastDiagnostics), 'engine');
  assert.ok(hasEngineLineage(msg));
  assert.equal(msg.engineLineage.text.includes('\n'), false);
  assert.ok(Buffer.byteLength(msg.engineLineage.text) <= ENGINE_LINEAGE_BYTE_CAP);
  for (const id of grow.factIds) assert.ok(msg.engineLineage.text.includes(id), 'lineage keeps hop id ' + id);
  const penguin = runChainReasoning('can a penguin fly?', { facts: cat.factEntries });
  assert.equal(penguin.text, 'The penguin cannot fly.');
  assert.equal(penguin.inference.override, true);
  assert.ok(penguin.factIds.includes('exp_5') && penguin.factIds.includes('exp_3'), 'override names member fact and ancestor class fact');

  const qb = new Brain({ seed: 1337 });
  for (const input of ['the box weighs 5 kg', 'the jar weighs 2 kg', 'the bag has 12 apples', 'the basket has 5 apples']) qb.teach({ input, replyText: 'noted' });
  const diff = runChainReasoning('what is the difference in weight between the box and the jar?', { facts: qb.factEntries });
  assert.equal(diff.text, '5 kg - 2 kg = 3 kg');
  assert.deepEqual(diff.factIds, ['exp_1', 'exp_2']);
  const sum = runChainReasoning('what is the total number of apples in the bag and the basket?', { facts: qb.factEntries });
  assert.equal(sum.text, '12 apples + 5 apples = 17 apples');
  assert.deepEqual(sum.factIds, ['exp_3', 'exp_4']);

  const pb = new Brain({ seed: 1337 });
  for (const input of ['the jar holds 400 ml', 'the box is 20% heavier than the jar']) pb.teach({ input, replyText: 'noted' });
  const link = runChainReasoning('how much does the box weigh?', { facts: pb.factEntries });
  assert.equal(link.text, 'the box is 20% heavier than the jar: 20% of 400 ml is 80 ml; 400 ml + 80 ml = 480 ml');
  assert.deepEqual(link.factIds, ['exp_2', 'exp_1']);
  const rel = runChainReasoning('what is 20% heavier than the jar?', { facts: pb.factEntries });
  assert.equal(rel.text, '20% of 400 ml is 80 ml; 400 ml + 80 ml = 480 ml');
  assert.equal(runChainReasoning('what is 20% lighter than the jar?', { facts: pb.factEntries }), null, 'untaught reverse direction abstains');

  const rb = new Brain({ seed: 1337 });
  for (const input of ['the anvil is heavier than the kettlebell', 'the kettlebell is heavier than the satchel', 'the barrel is heavier than the satchel']) rb.teach({ input, replyText: 'noted' });
  const tie = runChainReasoning('which is the heaviest of the anvil, the barrel and the satchel?', { facts: rb.factEntries });
  assert.equal(tie.inference.tie, true);
  assert.deepEqual(tie.inference.tied, ['the anvil', 'the barrel']);
  assert.deepEqual(tie.factIds, ['exp_1', 'exp_2', 'exp_3']);
});

test('a long multi-hop chain lineage keeps every hop fact id inside the capped one-line readout', () => {
  const brain = new Brain({ seed: 1337 });
  const longA = 'very long box ' + 'word '.repeat(55) + 'alpha';
  const longB = 'very long jar ' + 'term '.repeat(55) + 'beta';
  brain.teach({ input: 'the ' + longA + ' is bigger than the ' + longB, replyText: 'noted' });
  brain.teach({ input: 'the ' + longB + ' is bigger than the coin', replyText: 'noted' });
  brain.teach({ input: 'the coin is bigger than the spoon', replyText: 'noted' });
  const msg = brain.respondEngineOnly('is the ' + longA + ' bigger than the spoon?', { seed: 7 });
  assert.equal(msg.engineDecided, true);
  assert.ok(hasEngineLineage(msg));
  assert.deepEqual(msg.engineLineage.factIds.slice().sort(), ['exp_1', 'exp_2', 'exp_3']);
  for (const id of msg.engineLineage.factIds) assert.ok(msg.engineLineage.text.includes(id), 'every hop fact id stays in the capped line: ' + id);
  assert.equal(msg.engineLineage.text.includes('\n'), false);
  assert.ok(Buffer.byteLength(msg.engineLineage.text) <= ENGINE_LINEAGE_BYTE_CAP);
  const readout = lastAnswerReadout(msg, brain.lastDiagnostics);
  assert.match(readout, /^Last route: engine · exp_1/);
  assert.equal(readout.includes('\n'), false);
});
