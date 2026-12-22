import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Brain } from '../src/brain.js';
import { SIGNAL_MODELS, learnAntonymPairs, learnedQueryNegation, learnedTense } from '../src/signals.js';
import { ENGINE_LINEAGE_BYTE_CAP, hasEngineLineage } from '../src/lineage.js';
import { lastAnswerRoute, lastAnswerReadout } from '../src/ui-helpers.js';
import { runChainReasoning } from '../src/chain.js';
import {
  loadCorpus, evaluatePolarity, evaluateReasoning, evaluateConversational, evaluateLayers
} from '../scripts/eval.mjs';
import { calibrateSignals } from '../scripts/calibrate-signals.mjs';

const corpus = loadCorpus();
const norm = s => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

function engineCase(part, section, fn) {
  const original = Brain.prototype.respond;
  const bag = [];
  Brain.prototype.respond = function patched(text, opts = {}) {
    const priorChatLength = this.chat.length;
    const msg = this.respondEngineOnly(text, { ...opts, abstain: true });
    bag.push({ input: text, msg, priorChatLength, diag: this.lastDiagnostics });
    return msg;
  };
  try {
    const sub = section === 'conversational' ? { conversational: { cases: [part] } } : { layers: { cases: [part] } };
    fn(sub);
  } finally {
    Brain.prototype.respond = original;
  }
  return bag;
}

function fullCase(part, section, fn) {
  const original = Brain.prototype.respond;
  const bag = [];
  Brain.prototype.respond = function patched(text, opts = {}) {
    const msg = original.call(this, text, opts);
    bag.push({ input: text, msg });
    return msg;
  };
  try {
    const sub = section === 'conversational' ? { conversational: { cases: [part] } } : { layers: { cases: [part] } };
    fn(sub);
  } finally {
    Brain.prototype.respond = original;
  }
  return bag;
}

test('phase 37 guard: every engine answer on a conversational or layer item names the dialogue evidence in its capped lineage', () => {
  const original = Brain.prototype.respond;
  const captured = [];
  Brain.prototype.respond = function patched(text, opts = {}) {
    const msg = this.respondEngineOnly(text, { ...opts, abstain: true });
    captured.push({ input: text, msg, diag: this.lastDiagnostics });
    return msg;
  };
  let conv, layers;
  try {
    conv = evaluateConversational(corpus, { seed: 1337, brainSeed: 7 });
    layers = evaluateLayers(corpus, { seed: 1337, brainSeed: 7 });
  } finally {
    Brain.prototype.respond = original;
  }
  assert.equal(conv.total, 30);
  assert.equal(conv.wrong, 0, 'conversational stays at zero wrong');
  assert.ok(conv.correct >= 20, 'conversational engine-alone target >= 20, got ' + conv.correct);
  assert.equal(layers.total, 25);
  assert.equal(layers.wrong, 0, 'layers stay at zero wrong');
  assert.ok(layers.correct >= 15, 'layers engine-alone target >= 15, got ' + layers.correct);

  const answers = captured.filter(c => c.msg && c.msg.engineDecided === true && !c.msg.abstained && !c.msg.refused && c.msg.dialogueContext);
  assert.ok(answers.length > 0, 'the engine answered some dialogue items');
  const conversationAnswers = answers.filter(c => c.msg.dialogueContext?.kind === 'conversation');
  const layerAnswers = answers.filter(c => c.msg.dialogueContext?.kind?.startsWith('layer'));
  assert.ok(conversationAnswers.length > 0, 'some engine dialogue answers use recent turns');
  assert.ok(layerAnswers.length > 0, 'some engine dialogue answers use layer circumstances');
  for (const { input, msg, diag } of answers) {
    const ctx = msg.dialogueContext;
    assert.ok(ctx, 'engine dialogue answer has dialogueContext evidence for: ' + input);
    assert.ok(hasEngineLineage(msg), 'engine dialogue answer keeps lineage for: ' + input);
    assert.equal(msg.engineLineage.text.includes('\n'), false, 'lineage stays one line');
    assert.ok(Buffer.byteLength(msg.engineLineage.text) <= ENGINE_LINEAGE_BYTE_CAP, 'lineage stays capped');
    assert.ok(msg.engineLineage.factIds.length >= 1, 'lineage names at least one fact or layer');
    assert.equal(lastAnswerRoute(msg, diag), 'engine', 'dialogue engine answer keeps the engine route for lineage readout');
    const readout = lastAnswerReadout(msg, diag);
    assert.match(readout, /^Last route: engine · /);
    if (ctx.kind === 'conversation') {
      assert.ok(ctx.factId && Number.isInteger(ctx.turn) && ctx.turn >= 1, 'conversation evidence names the fact and turn');
      assert.ok(msg.engineLineage.text.includes('turn ' + ctx.turn), 'lineage text names the turn used');
      assert.ok(msg.engineLineage.factIds.includes(ctx.factId));
      assert.ok(ctx.evidence === 'recent-turn' || ctx.evidence === 'last-fact');
    } else {
      assert.ok(ctx.layerId, 'layer evidence names the layer used');
      assert.ok(msg.engineLineage.factIds.includes(ctx.layerId), 'lineage names the layer id');
      assert.ok(msg.engineLineage.text.includes(ctx.layerId), 'lineage readout shows the layer id');
      assert.ok(ctx.evidence === 'named-context' || ctx.evidence === 'circumstance-key' || ctx.evidence === 'fixed-message' || ctx.evidence === 'stored-layer-text' || ctx.evidence === 'recent-turn' || ctx.evidence === 'taught-layer');
      assert.ok(msg.layerUsed || ctx.kind === 'layer-fallback' || ctx.kind === 'layer-previous' || ctx.evidence === 'taught-layer');
    }
  }
});

test('phase 37 guard: no engine answer on a conversational or layer item is given when full-system meaning differs', () => {
  let compared = 0;
  for (const [section, fn, parts] of [
    ['conversational', evaluateConversational, corpus.conversational.cases],
    ['layers', evaluateLayers, corpus.layers.cases]
  ]) {
    for (const part of parts) {
      const eng = engineCase(part, section, sub => fn(sub, { seed: 1337, brainSeed: 7 }));
      const full = fullCase(part, section, sub => fn(sub, { seed: 1337, brainSeed: 7 }));
      assert.equal(eng.length, full.length, section + ' ' + part.id + ' has the same response count in both modes');
      for (let i = 0; i < eng.length; i++) {
        const e = eng[i].msg;
        const f = full[i].msg;
        if (!e || e.engineDecided !== true || e.abstained || e.refused) continue;
        compared++;
        assert.equal(norm(e.text), norm(f?.text),
          section + ' ' + part.id + ' step ' + (i + 1) + ' engine answered differently from full system: ' + e.text + ' vs ' + f?.text);
      }
    }
  }
  assert.ok(compared >= 50, 'guard compared engine answers against full system, compared=' + compared);
});

test('phase 37 learned signals are calibrated from the training split and close negation/tense/dialogue targets', () => {
  assert.match(SIGNAL_MODELS.trainedOn, /train split/);
  assert.equal(SIGNAL_MODELS.dialogueFact.weights.length, 8);
  assert.equal(SIGNAL_MODELS.dialogueLayer.weights.length, 13);
  assert.equal(SIGNAL_MODELS.polarity.weights.length, 8);
  const calibrated = calibrateSignals();
  assert.equal(calibrated.rows.fact, 504);
  assert.ok(calibrated.rows.layer > 0);
  assert.ok(calibrated.dialogueFact.weights.some(w => Math.abs(w) > 0.1));
  assert.ok(calibrated.dialogueLayer.weights.some(w => Math.abs(w) > 0.1));
  assert.equal(learnedQueryNegation('what is not silver?').negated, true);
  assert.equal(learnedQueryNegation('what color is the kettle?').negated, false);
  assert.equal(learnedTense('what was the color of the kettle?').kind, 'past');
  assert.equal(learnedTense('what will the kettle be?').kind, 'future');
  assert.equal(learnedTense('what color is the kettle?').kind, null);
  const source = readFileSync(new URL('../src/signals.js', import.meta.url), 'utf8');
  for (const invented of ['lorbex', 'quokka', 'glimble', 'zorland', 'copper kettle', 'garden gate', 'paper lantern', 'blue scarf', 'stone bridge', 'torva']) {
    assert.equal(source.toLowerCase().includes(invented), false, 'signals source has no eval item text: ' + invented);
  }

  const original = Brain.prototype.respond;
  let polarity, reasoning;
  Brain.prototype.respond = function patched(text, opts = {}) { return this.respondEngineOnly(text, { ...opts, abstain: true }); };
  try {
    polarity = evaluatePolarity(corpus, { seed: 1337, brainSeed: 7 });
    reasoning = evaluateReasoning(corpus, { seed: 1337, brainSeed: 7 });
  } finally {
    Brain.prototype.respond = original;
  }
  assert.equal(polarity.negation.wrong, 0, 'negation stays at zero wrong');
  assert.ok(polarity.negation.correct >= 14, 'negation target >= 14, got ' + polarity.negation.correct);
  assert.equal(polarity.tense.wrong, 0, 'tense stays at zero wrong');
  assert.ok(polarity.tense.correct >= 12, 'tense target >= 12, got ' + polarity.tense.correct);
  assert.equal(reasoning.wrong, 0, 'comparison stays at zero wrong');
  assert.ok(reasoning.correct >= 26, 'comparison keeps phase 36 correct, got ' + reasoning.correct);
});

test('reverse comparatives close only when an antonym pairing is taught, otherwise they abstain', () => {
  const b = new Brain({ seed: 1 });
  for (const input of ['the anvil is heavier than the kettlebell', 'the kettlebell is heavier than the satchel']) {
    b.teach({ input, replyText: 'noted' });
  }
  const withoutPairing = runChainReasoning('is the satchel lighter than the anvil?', { facts: b.factEntries });
  assert.equal(withoutPairing, null, 'reverse wording abstains with no taught opposite pairing');
  assert.deepEqual([...learnAntonymPairs(['lighter is the opposite of heavier']).entries()].sort(), [['heavier', 'lighter'], ['lighter', 'heavier']]);
  b.teach({ input: 'lighter is the opposite of heavier', replyText: 'noted' });
  const reverse = runChainReasoning('is the satchel lighter than the anvil?', { facts: b.factEntries });
  assert.ok(reverse && reverse.text.includes('heavier than'));
  assert.deepEqual(reverse.factIds, ['exp_2', 'exp_1']);
  const reverseNo = runChainReasoning('is the anvil lighter than the satchel?', { facts: b.factEntries });
  assert.ok(reverseNo);
  assert.equal(reverseNo.inference.negative, true);
  const superlative = runChainReasoning('which is the lightest of the anvil, the kettlebell and the satchel?', { facts: b.factEntries });
  assert.ok(superlative);
  assert.equal(superlative.inference.winner, 'the satchel');
});

test('dialogue lineage stays capped on a long taught fact wording', () => {
  const b = new Brain({ seed: 1337 });
  const subject = 'the very long ' + 'word '.repeat(60) + 'thing';
  b.respond('teach: ' + subject + ' is blue => blue');
  const msg = b.respondEngineOnly('what color is ' + subject + '?', { seed: 7 });
  assert.equal(msg.engineDecided, true);
  assert.ok(hasEngineLineage(msg));
  assert.equal(msg.engineLineage.text.includes('\n'), false);
  assert.ok(Buffer.byteLength(msg.engineLineage.text) <= ENGINE_LINEAGE_BYTE_CAP);
  assert.ok(msg.dialogueContext);
  assert.equal(lastAnswerRoute(msg, b.lastDiagnostics), 'engine');
});
