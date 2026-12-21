import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Brain } from '../src/brain.js';
import { runChainReasoning, CHAIN_REASONING_GATES } from '../src/chain.js';
import { ENGINE_LINEAGE_BYTE_CAP, hasEngineLineage, capLineageText } from '../src/lineage.js';
import { lastAnswerRoute, lastAnswerLineage, lastAnswerReadout } from '../src/ui-helpers.js';
import { loadCorpus, evaluateReasoning, evaluateCategory, evaluateQuantities, evaluatePercent } from '../scripts/eval.mjs';
import { runProbes } from '../scripts/probe-lib.mjs';

const corpus = loadCorpus();
const stripComments = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

test('chain logic has no reasoning-module imports and no built-in domain lists', () => {
  const source = stripComments(readFileSync(new URL('../src/chain.js', import.meta.url), 'utf8'));
  for (const mod of ['comparisons.js', 'categories.js', 'quantities.js', 'percent.js', 'facts.js']) {
    assert.ok(!source.includes(mod), 'chain logic does not import ' + mod);
  }
  for (const call of ['answerComparisonQuestion', 'answerCategoryQuestion', 'answerQuantityQuestion', 'answerPercentQuestion', 'parseComparisonQuestion', 'parseCategoryQuestion', 'parseQuantityQuestion', 'parsePercentQuestion']) {
    assert.ok(!source.includes(call), 'chain logic does not call ' + call);
  }
  for (const word of ['bigger', 'smaller', 'heavier', 'lighter', 'litre', 'kilogram', 'robin', 'anvil']) {
    assert.ok(!source.toLowerCase().includes(word), 'chain logic has no taught-domain word list entry: ' + word);
  }
  assert.ok(Object.keys(CHAIN_REASONING_GATES).length >= 4);
  for (const g of Object.values(CHAIN_REASONING_GATES)) {
    assert.ok(g.scoreFloor > 0 && g.marginFloor >= 0);
  }
});

test('chain step and stop scorers train from walks over taught facts only', () => {
  const brain = new Brain({ seed: 1337 });
  for (const input of ['the box is bigger than the jar', 'the jar is bigger than the coin', 'the coin is bigger than the spoon']) {
    brain.teach({ input, replyText: 'noted' });
  }
  const result = runChainReasoning('is the box bigger than the spoon?', { facts: brain.factEntries });
  assert.ok(result);
  assert.equal(result.route, 'comparison');
  assert.deepEqual(result.factIds, ['exp_1', 'exp_2', 'exp_3']);
  assert.equal(result.text, 'the box is bigger than the jar\nthe jar is bigger than the coin\nthe coin is bigger than the spoon');
  assert.ok(result.model.paths >= 3);
  assert.ok(result.model.nextExamples > 0 && result.model.stopExamples > 0);
  assert.ok(result.model.nextAccuracy >= 0.99 && result.model.stopAccuracy >= 0.99);
  assert.equal(result.inference.inferred, true);
  assert.equal(result.inference.positive, true);
  assert.equal(runChainReasoning('is the spoon smaller than the box?', { facts: brain.factEntries }), null, 'unknown relation wording abstains');
  assert.equal(runChainReasoning('which is the biggest of the box, the jar and the moon?', { facts: brain.factEntries }), null, 'unknown listed item abstains');
});

test('full-system reasoning chain answer has inference fields, lineage and identical reply', () => {
  const brain = new Brain({ seed: 1337 });
  for (const input of ['the box is bigger than the jar', 'the jar is bigger than the coin']) brain.teach({ input, replyText: 'noted' });
  const msg = brain.respond('is the box bigger than the coin?', { seed: 7 });
  assert.equal(msg.text, 'the box is bigger than the jar\nthe jar is bigger than the coin');
  assert.equal(msg.comparisonInference.inferred, true);
  assert.equal(msg.engineDecided, true);
  assert.equal(lastAnswerRoute(msg, brain.lastDiagnostics), 'engine');
  assert.ok(hasEngineLineage(msg));
  assert.deepEqual(msg.engineLineage.factIds, ['exp_1', 'exp_2']);
  assert.match(msg.engineLineage.text, /exp_1: the box is bigger than the jar/);
  const readout = lastAnswerReadout(msg, brain.lastDiagnostics);
  assert.match(readout, /^Last route: engine · exp_1/);
  assert.equal(readout.includes('\n'), false);
  assert.equal(lastAnswerLineage(msg, brain.lastDiagnostics), readout.slice('Last route: engine · '.length));
  assert.ok(brain.lastDiagnostics.selection.engineChain);
});

test('phase 35 chain targets are met engine-alone with zero wrong in each reasoning section', () => {
  const original = Brain.prototype.respond;
  Brain.prototype.respond = function patched(text, opts = {}) { return this.respondEngineOnly(text, { ...opts, abstain: true }); };
  try {
    const checks = [
      ['reasoning', evaluateReasoning, 20], ['category', evaluateCategory, 20],
      ['quantities', evaluateQuantities, 18], ['percent', evaluatePercent, 15]
    ];
    for (const [name, fn, target] of checks) {
      const result = fn(corpus, { seed: 1337, brainSeed: 7 });
      assert.equal(result.wrong, 0, name + ' has zero wrong');
      assert.ok(result.correct >= target, name + ' correct ' + result.correct + ' >= ' + target);
    }
  } finally {
    Brain.prototype.respond = original;
  }
});

test('engine-decided answers across probes and reasoning eval always carry capped one-line lineage', () => {
  const original = Brain.prototype.respond;
  const captured = [];
  Brain.prototype.respond = function patched(text, opts = {}) {
    const msg = original.call(this, text, opts);
    if (msg && msg.role === 'brain') captured.push({ text, msg, diag: this.lastDiagnostics ? this.lastDiagnostics : null });
    return msg;
  };
  try {
    runProbes({ seed: 20261221 });
    evaluateReasoning(corpus, { seed: 1337, brainSeed: 7 });
    evaluateCategory(corpus, { seed: 1337, brainSeed: 7 });
    evaluateQuantities(corpus, { seed: 1337, brainSeed: 7 });
    evaluatePercent(corpus, { seed: 1337, brainSeed: 7 });
  } finally {
    Brain.prototype.respond = original;
  }
  const answeredEngine = captured.filter(x => {
    const m = x.msg;
    if (!m || m.kind === 'status' || m.abstained || m.refused) return false;
    return lastAnswerRoute(m, x.diag) === 'engine';
  });
  assert.ok(answeredEngine.length > 20, 'sample includes many engine-decided answers');
  const missing = answeredEngine.filter(x => !hasEngineLineage(x.msg));
  assert.deepEqual(missing.map(x => x.text), [], 'every engine-decided answer names its supporting taught fact ids');
  for (const x of answeredEngine) {
    const lin = x.msg.engineLineage;
    assert.ok(lin.factIds.length > 0);
    assert.equal(lin.text.includes('\n'), false, 'lineage stays one line');
    assert.ok(Buffer.byteLength(lin.text) <= ENGINE_LINEAGE_BYTE_CAP, 'lineage stays byte capped');
    assert.ok(lin.text.includes(lin.factIds[0]), 'lineage names the first supporting fact id');
  }
});

test('lineage cap and Lab line handle very long taught facts without growing', () => {
  const long = capLineageText('exp_1: ' + 'x'.repeat(1000));
  assert.ok(Buffer.byteLength(long) <= ENGINE_LINEAGE_BYTE_CAP);
  assert.match(long, /\[truncated: shown \d+ of \d+ bytes, cap 240\]/);
  const brain = new Brain({ seed: 7 });
  brain.teach({ input: 'the very long box ' + 'word '.repeat(120) + 'is bigger than the jar', replyText: 'noted' });
  brain.teach({ input: 'the jar is bigger than the coin', replyText: 'noted' });
  const msg = brain.respondEngineOnly('is the very long box bigger than the coin?', { seed: 7 });
  assert.ok(msg.engineDecided && lastAnswerRoute(msg, brain.lastDiagnostics) === 'engine');
  assert.ok(hasEngineLineage(msg));
  const line = lastAnswerReadout(msg, brain.lastDiagnostics);
  assert.equal(line.includes('\n'), false);
  assert.ok(Buffer.byteLength(msg.engineLineage.text) <= ENGINE_LINEAGE_BYTE_CAP);
});
