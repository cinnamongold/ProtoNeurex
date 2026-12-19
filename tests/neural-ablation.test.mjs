import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { buildCandidates } from '../src/generator.js';
import {
  runNeuralAblation, BASE_EXAMPLES, NEW_EXAMPLES, HELDOUT, MODES
} from '../scripts/ablation-study.mjs';

const clone = x => JSON.parse(JSON.stringify(x));

test('all ablation modes share identical store and tokenizer state before inference', () => {
  const base = new Brain({ seed: 77 });
  for (const [input, replyText] of BASE_EXAMPLES) base.teach({ input, replyText });
  const baseSnap = base.snapshot();
  const states = {};
  for (const mode of MODES) {
    const brain = Brain.fromSave(clone(baseSnap));
    brain.setNeuralMode(mode);
    for (const [input, replyText] of NEW_EXAMPLES) brain.teach({ input, replyText });
    const snap = brain.snapshot();
    // Strip wall-clock timestamps: exposure happens at slightly different
    // times in each mode, but every learned count and revision is identical.
    const iso = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
    const stripTime = (k, v) => (/^(at|createdAt|updatedAt|lastSeenAt|lastUsedAt)$/.test(k) || (typeof v === 'string' && iso.test(v))) ? '<time>' : v;
    states[mode] = {
      store: JSON.stringify(snap.experiences, stripTime),
      tokenizer: JSON.stringify(snap.tokenizer),
      settingsMode: snap.settings.neuralMode,
      derivedDocs: JSON.stringify(brain.language.docs, stripTime)
    };
  }
  for (const mode of MODES) {
    assert.equal(states[mode].settingsMode, mode);
    assert.equal(states[mode].store, states.on.store, mode + ' store matches on');
    assert.equal(states[mode].tokenizer, states.on.tokenizer, mode + ' tokenizer matches on');
    assert.equal(states[mode].derivedDocs, states.on.derivedDocs, mode + ' derived docs match on');
  }
});

test('only enabled and shuffled modes update neural weights during new exposure', () => {
  const base = new Brain({ seed: 78 });
  for (const [input, replyText] of BASE_EXAMPLES) base.teach({ input, replyText });
  const baseSnap = base.snapshot();
  const beforeWeights = JSON.stringify(baseSnap.neural.weights);
  const beforeReadout = JSON.stringify(baseSnap.neural.readout);
  for (const mode of MODES) {
    const brain = Brain.fromSave(clone(baseSnap));
    brain.setNeuralMode(mode);
    const reports = NEW_EXAMPLES.map(([input, replyText]) => brain.teach({ input, replyText }).neural);
    const snap = brain.snapshot();
    if (mode === 'off') {
      assert.equal(reports.every(r => r.skipped && !r.trained), true);
      assert.equal(JSON.stringify(snap.neural.weights), beforeWeights);
      assert.equal(JSON.stringify(snap.neural.readout), beforeReadout);
    } else if (mode === 'frozen') {
      assert.equal(reports.every(r => r.trained === false && r.energy > 0), true);
      assert.equal(JSON.stringify(snap.neural.weights), beforeWeights);
      assert.equal(JSON.stringify(snap.neural.readout), beforeReadout);
    } else {
      assert.equal(reports.every(r => r.trained === true), true);
      assert.ok(reports.some(r => r.association && r.association.positives > 0 && r.association.negatives > 0));
      assert.notEqual(JSON.stringify(snap.neural.weights), beforeWeights);
      assert.notEqual(JSON.stringify(snap.neural.readout), beforeReadout);
    }
  }
});

test('shuffled control scrambles token-readout pairing, not candidate generation', () => {
  const brain = new Brain({ seed: 79 });
  for (const [input, replyText] of BASE_EXAMPLES) brain.teach({ input, replyText });
  for (const [input, replyText] of NEW_EXAMPLES) brain.teach({ input, replyText });
  const snap = brain.snapshot();
  const run = mode => {
    const b = Brain.fromSave(clone(snap));
    b.setNeuralMode(mode);
    b.chat = [];
    b.recentOutputs = [];
    return buildCandidates({
      language: b.language, tokenizer: b.tokenizer, neural: b.neural,
      inputText: HELDOUT[0][0], seed: 9, recentOutputs: [], neuralMode: mode
    });
  };
  const enabled = run('on');
  const shuffled = run('shuffled');
  const text = r => r.candidates.find(c => c.text === HELDOUT[0][1]);
  assert.ok(text(enabled) && text(shuffled), 'expected candidate exists in both modes');
  assert.notEqual(text(enabled).neuralAlignment, text(shuffled).neuralAlignment, 'shuffled readout gives a different score');
  // Both expected and competing structural candidates exist in both modes,
  // and their non-neural evidence is identical. Only neural-guided chain
  // paths (which read the readout while building) may add different extras.
  assert.ok(enabled.candidates.some(c => c.text === HELDOUT[0][1]));
  assert.ok(enabled.candidates.some(c => c.text === HELDOUT[0][2]));
  assert.ok(shuffled.candidates.some(c => c.text === HELDOUT[0][1]));
  assert.ok(shuffled.candidates.some(c => c.text === HELDOUT[0][2]));
  assert.equal(text(enabled).base, text(shuffled).base);
  assert.equal(text(enabled).guidance, text(shuffled).guidance);
  assert.equal(text(enabled).correction, text(shuffled).correction);
  assert.equal(text(enabled).context, text(shuffled).context);
});

test('matched-state ablation: enabled readout improves held-out response quality', () => {
  const study = runNeuralAblation({ seeds: 30 });
  const { on, off, frozen, shuffled } = study.modes;
  for (const m of MODES) {
    assert.equal(study.modes[m].statusTurns, 0, m + ' returns replies, not status');
    assert.equal(study.modes[m].expectedCandidateRate, 1, m + ' builds the expected candidate');
    assert.equal(study.modes[m].turns, HELDOUT.length * 30);
  }
  // Learning effect visible in the readout itself.
  assert.equal(off.readoutAbsSumForNewWord, 0);
  assert.equal(frozen.readoutAbsSumForNewWord, 0);
  assert.ok(on.readoutAbsSumForNewWord > 0.5);
  assert.equal(on.readoutAbsSumForNewWord, shuffled.readoutAbsSumForNewWord);
  // Causal effect on alignment: only the enabled readout ranks expected words above competing ones.
  assert.equal(off.meanExpectedAlignment, 0);
  assert.equal(off.meanCompetingAlignment, 0);
  assert.equal(off.expectedBeatsCompetingRate, 0, 'with neural off the two frames tie');
  assert.ok(on.meanExpectedAlignment > on.meanCompetingAlignment + 0.05);
  assert.ok(on.expectedBeatsCompetingRate >= 0.95, 'enabled readout picks the newly taught frame');
  assert.ok(frozen.meanCompetingAlignment > frozen.meanExpectedAlignment + 0.1, 'frozen readout keeps the base-frame bias');
  assert.ok(Math.abs(shuffled.meanExpectedAlignment - shuffled.meanCompetingAlignment) < 0.1, 'shuffled control removes the preference');
  assert.ok(shuffled.expectedBeatsCompetingRate < 0.7);
  // Response quality on held-out prompts.
  assert.ok(on.chosenHitRate >= off.chosenHitRate + 0.05, `on ${on.chosenHitRate} vs off ${off.chosenHitRate}`);
  assert.ok(on.chosenHitRate >= frozen.chosenHitRate + 0.3, `on ${on.chosenHitRate} vs frozen ${frozen.chosenHitRate}`);
  assert.ok(on.chosenHitRate >= shuffled.chosenHitRate + 0.05, `on ${on.chosenHitRate} vs shuffled ${shuffled.chosenHitRate}`);
  assert.ok(on.mrr >= frozen.mrr + 0.3, `on ${on.mrr} vs frozen ${frozen.mrr}`);
  assert.ok(on.mrr >= shuffled.mrr + 0.15, `on ${on.mrr} vs shuffled ${shuffled.mrr}`);
  // Under the shuffled control all prompts still produce candidates, so the
  // difference comes from the readout pairing, not from missing structures.
  assert.equal(shuffled.expectedCandidateRate, 1);
});
