import test from 'node:test';
import assert from 'node:assert/strict';
import { NeuralNetwork, codeCells, SNN } from '../src/neural.js';
import { Brain } from '../src/brain.js';
import { buildCandidates } from '../src/generator.js';

function trainedBrain(seed = 91) {
  const b = new Brain({ seed });
  b.teach({ input: 'glorp', replyText: 'the glorp shines brightly' });
  b.teach({ input: 'glorp shines', replyText: 'the glorp shines softly' });
  b.teach({ input: 'vren', replyText: 'the vren shines brightly' });
  return b;
}

test('spiking network has stable structure and real dynamics', () => {
  const net = new NeuralNetwork(7, 512);
  assert.equal(net.n, SNN.START);
  const cells = codeCells(42);
  assert.equal(cells.length, 8);
  assert.equal(new Set(cells).size, 8);
  net.stimulateToken(42, 1.5);
  const before = net.ticks;
  net.step(10);
  assert.equal(net.ticks, before + 10);
  assert.ok(net.activityEnergy() > 0, 'stimulation produces activity traces');
  assert.ok(net.snapshot().weights.every(w => Number.isFinite(w)));
});

test('learning sends feedback into synapses and the readout', () => {
  const brain = new Brain({ seed: 13 });
  const beforeNet = brain.neural.snapshot();
  const res = brain.teach({ input: 'nova', replyText: 'nova glows green' });
  assert.equal(res.ok, true);
  const feedback = res.neural;
  assert.equal(feedback.trained, true);
  assert.ok(feedback.stimulated > 0);
  assert.ok(feedback.readoutTokens.length > 0, 'readout trained on reply tokens');
  assert.ok(feedback.synapseDelta > 0, 'synaptic weights changed');
  assert.ok(feedback.readoutDelta > 0, 'readout weights changed');
  const afterNet = brain.neural.snapshot();
  assert.notDeepEqual(beforeNet.weights, afterNet.weights);
  const replyToken = brain.tokenizer.tokens.find(t => t.text === 'glows');
  assert.ok(brain.neural.readout.has(replyToken.id), 'readout exists for reply token');
  const w = brain.neural.readout.get(replyToken.id);
  assert.ok(w.some(x => x !== 0));
});

test('readout score depends on the activity produced by stimulating a token', () => {
  const brain = trainedBrain(21);
  const token = brain.tokenizer.tokens.find(t => t.text === 'shines');
  const net = brain.neural;
  // Activity from the token plus its learned context.
  net.stimulateToken(brain.tokenizer.byText.get('glorp').id, 1);
  net.step(3);
  net.stimulateToken(token.id, 1);
  net.step(4);
  const act = net.activity();
  const scoreStim = net.readoutScore(token.id, act);
  const zero = new Float32Array(act.length);
  assert.notEqual(scoreStim, 0, 'trained token has a nonzero readout');
  assert.equal(net.readoutScore(token.id, zero), 0);
  assert.ok(scoreStim >= -1 && scoreStim <= 1);
});

test('neural ablation: on, off, frozen and shuffled differ under matched states', () => {
  const base = trainedBrain(31).snapshot();
  const make = mode => {
    const b = Brain.fromSave(JSON.parse(JSON.stringify(base)));
    b.setNeuralMode(mode);
    return b;
  };
  const on = make('on'), off = make('off'), shuffled = make('shuffled');
  const args = { inputText: 'glorp shines', seed: 17, recentOutputs: [] };
  const run = b => buildCandidates({ language: b.language, tokenizer: b.tokenizer, neural: b.neural, ...args, neuralMode: b.settings.neuralMode });
  const rOn = run(on), rOff = run(off), rShuf = run(shuffled);
  assert.equal(rOn.status, 'ok');
  const byText = r => new Map(r.candidates.map(c => [c.text, c]));
  const onMap = byText(rOn), offMap = byText(rOff), shufMap = byText(rShuf);
  let compared = 0, differedOnOff = 0, differedShuf = 0, nonzeroNeural = 0;
  for (const [text, c] of onMap) {
    if (!offMap.has(text)) continue;
    compared++;
    if (Math.abs(c.final - offMap.get(text).final) > 1e-9) differedOnOff++;
    if (Math.abs(c.neuralAlignment) > 1e-6) nonzeroNeural++;
    if (shufMap.has(text) && Math.abs(c.final - shufMap.get(text).final) > 1e-9) differedShuf++;
  }
  assert.ok(compared > 0);
  assert.ok(nonzeroNeural > 0, 'readout contributes nonzero scores when on');
  assert.ok(differedOnOff > 0, 'disabling the readout changes candidate scores');
  assert.ok(differedShuf > 0, 'shuffling activity changes candidate scores');
  assert.ok(rOff.candidates.every(c => c.neuralAlignment === 0), 'off mode has no neural alignment');
  assert.ok(rOn.neural.energyAfter !== undefined || rOn.neural.energyBefore >= 0);
});

test('frozen network runs but does not learn; enabled network learns', () => {
  const base = trainedBrain(44).snapshot();
  const frozen = Brain.fromSave(JSON.parse(JSON.stringify(base)));
  frozen.setNeuralMode('frozen');
  const f0 = frozen.neural.snapshot();
  const fRes = frozen.teach({ input: 'newprompt', replyText: 'fresh frozen phrase' });
  assert.equal(fRes.neural.trained, false);
  assert.ok(fRes.neural.energy > 0, 'frozen network still runs forward');
  const f1 = frozen.neural.snapshot();
  assert.deepEqual(f0.weights, f1.weights, 'frozen mode does not change synapses');
  assert.deepEqual(f0.readout, f1.readout, 'frozen mode does not change readout');

  const on = Brain.fromSave(JSON.parse(JSON.stringify(base)));
  on.setNeuralMode('on');
  const o0 = on.neural.snapshot();
  on.teach({ input: 'newprompt', replyText: 'fresh learned phrase' });
  const o1 = on.neural.snapshot();
  assert.notDeepEqual(o0.weights, o1.weights);
  assert.notDeepEqual(o0.readout, o1.readout);

  const off = Brain.fromSave(JSON.parse(JSON.stringify(base)));
  off.setNeuralMode('off');
  const off0 = off.neural.snapshot();
  const offRes = off.teach({ input: 'newprompt', replyText: 'fresh off phrase' });
  assert.equal(offRes.neural.skipped, true);
  assert.deepEqual(off0.readout, off.neural.snapshot().readout, 'off mode uses no network');
});

test('shuffled control differs from enabled control for the same seed and state', () => {
  const base = trainedBrain(55).snapshot();
  const a = Brain.fromSave(JSON.parse(JSON.stringify(base)));
  const b = Brain.fromSave(JSON.parse(JSON.stringify(base)));
  b.setNeuralMode('shuffled');
  const run = brain => buildCandidates({
    language: brain.language, tokenizer: brain.tokenizer, neural: brain.neural,
    inputText: 'vren shines', seed: 9, recentOutputs: [], neuralMode: brain.settings.neuralMode
  });
  const ra = run(a), rb = run(b);
  const ma = new Map(ra.candidates.map(c => [c.text, c.neuralAlignment]));
  const diffs = rb.candidates.filter(c => ma.has(c.text) && Math.abs(ma.get(c.text) - c.neuralAlignment) > 1e-6);
  assert.ok(diffs.length > 0, 'permuted activity produces different neural alignments');
});
