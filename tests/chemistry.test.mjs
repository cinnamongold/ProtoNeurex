// Owner extra: bounded neuromodulator / brain chemistry layer.
// Fixture text is invented and lives only in tests and scripts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { validateSave } from '../src/persistence.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';
import {
  CHEMISTRY_BOUNDS, emptyChemistryState, restoreChemistryState, chemistryDerived,
  chemistryObserveExample, chemistryOutcomeUpdate, chemistryTick, chemistryNeuralReward,
  chemistryCandidateFactor, chemistryTemperatureMultiplier, summarizeChemistry
} from '../src/chemistry.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';
const GUIDANCE = 'prefer amber glow bright light warm soft clear vivid';

function fresh({ chem = true } = {}) {
  const b = new Brain({ seed: 31 });
  b.setFeature('neurochemistry', chem);
  for (const f of ['iterativeRefinement', 'strategySelection', 'adaptiveExploration', 'candidateCompetition']) b.setFeature(f, false);
  return b;
}

function chemistryFixture({ chem = true, confirm = 4 } = {}) {
  const b = fresh({ chem });
  for (const actor of ['kavo', 'milo', 'sora', 'pico']) b.teach({ input: actor + ' carries wick', replyText: 'cobalt shine', now: T0 });
  b.teach({ input: 'tova carries wick', replyText: 'amber glow\n# ' + GUIDANCE, now: T0 });
  for (let i = 0; i < confirm; i++) {
    for (const actor of ['kavo', 'milo', 'sora', 'pico']) b.teach({ input: actor + ' carries wick', replyText: 'cobalt shine', now: T0 });
  }
  return b;
}

function seeded(brain, prompt, seed) {
  const x = Brain.fromSave(clone(brain.snapshot()));
  x.chat = []; x.recentOutputs = [];
  const msg = x.respond(prompt, { seed, now: T0 });
  return { msg, x };
}

const allFinite = (o, path = '') => {
  if (typeof o === 'number') { assert.ok(Number.isFinite(o), 'non-finite at ' + path); return true; }
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) allFinite(v, path + '.' + k);
  return true;
};

test('chemistry state is bounded, clamps NaN/out-of-range input, keeps 24 events and has no slow decay', () => {
  const base = emptyChemistryState();
  assert.equal(base.tonic.dopamine, CHEMISTRY_BOUNDS.baselines.dopamine);
  assert.equal(base.tonic.serotonin, CHEMISTRY_BOUNDS.baselines.serotonin);
  assert.equal(base.tonic.acetylcholine, CHEMISTRY_BOUNDS.baselines.acetylcholine);
  assert.equal(base.learningRate, CHEMISTRY_BOUNDS.learningRate.base);
  assert.equal(base.events.length, 0);
  const dirty = restoreChemistryState({
    tonic: { dopamine: 99, serotonin: -4, acetylcholine: NaN, norepinephrine: 12 },
    phasic: { dopamine: -99, norepinephrine: NaN },
    expectedReward: 100, learningRate: 50,
    events: Array.from({ length: 50 }, () => ({ type: 'encoding' })),
    totals: { ticks: -2, updates: 'x' }
  });
  assert.equal(dirty.tonic.dopamine, CHEMISTRY_BOUNDS.maxLevels.dopamine);
  assert.equal(dirty.tonic.serotonin, CHEMISTRY_BOUNDS.minLevels.serotonin);
  assert.equal(dirty.tonic.acetylcholine, CHEMISTRY_BOUNDS.baselines.acetylcholine);
  assert.equal(dirty.phasic.dopamine, CHEMISTRY_BOUNDS.phasicDopamineMin);
  assert.equal(dirty.phasic.norepinephrine, 0);
  assert.equal(dirty.expectedReward, 1);
  assert.equal(dirty.events.length, 24);
  allFinite(dirty);

  let s = emptyChemistryState();
  for (let i = 0; i < 6000; i++) {
    if (i % 3 === 0) s = chemistryOutcomeUpdate(s, { outcome: 'failure', source: 'correction', novelty: 5, turn: i });
    else if (i % 3 === 1) s = chemistryObserveExample(s, { novelty: 99, source: 'teach', turn: i });
    else s = chemistryTick(s, { turn: i });
    if (i % 500 === 0) {
      const d = chemistryDerived(s);
      allFinite(s);
      allFinite(d);
      for (const k of ['dopamine', 'serotonin', 'acetylcholine', 'norepinephrine']) {
        assert.ok(s.tonic[k] >= CHEMISTRY_BOUNDS.minLevels[k] && s.tonic[k] <= CHEMISTRY_BOUNDS.maxLevels[k]);
        assert.ok(d.levels[k] >= CHEMISTRY_BOUNDS.minLevels[k] && d.levels[k] <= CHEMISTRY_BOUNDS.maxLevels[k]);
      }
      assert.ok(s.phasic.dopamine >= CHEMISTRY_BOUNDS.phasicDopamineMin && s.phasic.dopamine <= CHEMISTRY_BOUNDS.phasicDopamineMax);
      assert.ok(s.events.length <= 24);
      assert.ok(d.learningRate >= CHEMISTRY_BOUNDS.learningRate.min && d.learningRate <= CHEMISTRY_BOUNDS.learningRate.max);
      assert.ok(d.temperatureMultiplier >= CHEMISTRY_BOUNDS.temperature.minMultiplier && d.temperatureMultiplier <= CHEMISTRY_BOUNDS.temperature.maxMultiplier);
    }
  }
  assert.equal(s.events.length, 24);
  assert.ok(s.totals.ticks >= 1900);
  // Long run of ticks settles at baseline quickly (no lingering slow decay).
  let rest = s;
  for (let i = 0; i < 1000; i++) rest = chemistryTick(rest);
  const at1000 = chemistryDerived(rest);
  let rest1 = rest;
  for (let i = 0; i < 5000; i++) rest1 = chemistryTick(rest1);
  const at6000 = chemistryDerived(rest1);
  for (const k of ['dopamine', 'serotonin', 'acetylcholine', 'norepinephrine']) {
    assert.ok(Math.abs(at1000.levels[k] - CHEMISTRY_BOUNDS.baselines[k]) < 0.01, 'level did not settle: ' + k);
    assert.ok(Math.abs(at1000.levels[k] - at6000.levels[k]) < 1e-6, 'slow drift detected: ' + k);
  }
  assert.equal(rest1.phasic.dopamine, 0);
  assert.equal(rest1.phasic.norepinephrine, 0);
  assert.ok(Math.abs(at1000.learningRate - CHEMISTRY_BOUNDS.learningRate.base) < 1e-4);
  assert.ok(Math.abs(at1000.temperatureMultiplier - 1) < 1e-3);
});

test('outcome updates implement phasic dopamine RPE, norepinephrine reset, serotonin and acetylcholine gates', () => {
  const base = emptyChemistryState();
  const success = chemistryOutcomeUpdate(base, { outcome: 'success', source: 'confirmation', turn: 1, at: T0 });
  const ev = success.last;
  assert.equal(ev.type, 'confirmation');
  assert.equal(ev.rpe, 0.5); // 1 - expected 0.5
  assert.equal(ev.reset, false);
  assert.ok(success.phasic.dopamine > 0);
  assert.ok(success.tonic.dopamine > CHEMISTRY_BOUNDS.baselines.dopamine);
  assert.ok(success.tonic.serotonin > CHEMISTRY_BOUNDS.baselines.serotonin);
  assert.ok(success.expectedReward > 0.5 && success.expectedReward < 0.7);
  assert.ok(success.learningRate > CHEMISTRY_BOUNDS.learningRate.base);
  assert.equal(success.totals.confirmations, 1);

  const failure = chemistryOutcomeUpdate(base, { outcome: 'failure', source: 'correction', novelty: 0, turn: 2, at: T0 });
  assert.equal(failure.last.type, 'reset');
  assert.equal(failure.last.rpe, -1);
  assert.equal(failure.last.reset, true);
  assert.ok(failure.phasic.norepinephrine >= CHEMISTRY_BOUNDS.neResetMinBurst);
  assert.equal(failure.expectedReward, CHEMISTRY_BOUNDS.expectedRewardBaseline);
  assert.ok(failure.tonic.serotonin < CHEMISTRY_BOUNDS.baselines.serotonin);
  assert.ok(failure.tonic.dopamine < CHEMISTRY_BOUNDS.baselines.dopamine);
  assert.ok(failure.tonic.acetylcholine > CHEMISTRY_BOUNDS.baselines.acetylcholine);
  assert.ok(chemistryDerived(failure).levels.norepinephrine > CHEMISTRY_BOUNDS.baselines.norepinephrine);
  assert.equal(failure.totals.resets, 1);
  assert.equal(failure.totals.corrections, 1);

  const before = chemistryOutcomeUpdate(base, { outcome: 'observed', source: 'teach' });
  assert.equal(before.totals.ignored, 1);
  assert.equal(before.totals.updates, 0);
  assert.equal(before.events.length, 0);

  const encoded = chemistryObserveExample(base, { novelty: 1, source: 'teach' });
  assert.equal(encoded.last.type, 'encoding');
  assert.ok(encoded.tonic.acetylcholine > CHEMISTRY_BOUNDS.baselines.acetylcholine);
  assert.ok(encoded.learningRate > CHEMISTRY_BOUNDS.learningRate.base);
  const decayed = chemistryTick(encoded);
  assert.ok(decayed.tonic.acetylcholine < encoded.tonic.acetylcholine);
  assert.ok(decayed.tonic.acetylcholine > CHEMISTRY_BOUNDS.baselines.acetylcholine);

  // Neural feedback reward follows the same bounded levels.
  const low = restoreChemistryState({ tonic: { ...base.tonic, acetylcholine: 0.05, dopamine: 0.1 } });
  const high = restoreChemistryState({ tonic: { ...base.tonic, acetylcholine: 0.9, dopamine: 0.9 } });
  assert.ok(chemistryNeuralReward(high, 0.8) > chemistryNeuralReward(base, 0.8));
  assert.ok(chemistryNeuralReward(low, 0.8) < chemistryNeuralReward(base, 0.8));
  assert.ok(chemistryNeuralReward(high, 0.8) <= CHEMISTRY_BOUNDS.neuralReward.max);
  assert.ok(chemistryNeuralReward(low, 0.8) >= CHEMISTRY_BOUNDS.neuralReward.min);
});

test('temperature and candidate gates are bounded, neutral at baseline, and off returns identity', () => {
  const base = emptyChemistryState();
  assert.equal(chemistryTemperatureMultiplier(base), 1);
  const neutral = chemistryCandidateFactor({ experienceIds: ['a', 'b', 'c', 'd'], coverage: 1 }, { featureOn: true, state: base });
  assert.equal(neutral.factor, 1);
  assert.equal(neutral.active, false);
  assert.equal(neutral.reason, 'neutral-baseline');

  const elevated = restoreChemistryState({ tonic: { ...base.tonic, serotonin: 0.85, acetylcholine: 0.75 } });
  const highSupport = chemistryCandidateFactor({ experienceIds: ['a', 'b', 'c', 'd'], coverage: 1 }, { featureOn: true, state: elevated });
  const lowSupport = chemistryCandidateFactor({ experienceIds: ['a'], coverage: 1 }, { featureOn: true, state: elevated });
  assert.ok(highSupport.factor > lowSupport.factor, 'serotonin gate should favor supported replies');
  assert.ok(highSupport.factor <= CHEMISTRY_BOUNDS.candidateFactor.maxFactor);
  assert.ok(lowSupport.factor >= CHEMISTRY_BOUNDS.candidateFactor.minFactor);
  const off = chemistryCandidateFactor({ experienceIds: ['a', 'b', 'c', 'd'], coverage: 1 }, { featureOn: false, state: elevated });
  assert.equal(off.factor, 1);
  assert.equal(off.reason, 'feature-off');
  // Equal support gives equal factors: no arbitrary reply bias.
  const a = chemistryCandidateFactor({ experienceIds: ['a', 'b'], coverage: 1 }, { featureOn: true, state: elevated });
  const b = chemistryCandidateFactor({ experienceIds: ['c', 'd'], coverage: 1 }, { featureOn: true, state: elevated });
  assert.equal(a.factor, b.factor);

  const aroused = restoreChemistryState({ tonic: { ...base.tonic, dopamine: 0.9, serotonin: 0.1 }, phasic: { dopamine: 0.4, norepinephrine: 0.7 } });
  const calm = restoreChemistryState({ tonic: { ...base.tonic, serotonin: 0.9, acetylcholine: 0.8 }, phasic: { dopamine: -0.2, norepinephrine: 0 } });
  assert.ok(chemistryTemperatureMultiplier(aroused) > 1);
  assert.ok(chemistryTemperatureMultiplier(calm) < 1);
  const extreme = restoreChemistryState({ tonic: { dopamine: 0.95, serotonin: 0.05, acetylcholine: 0.02, norepinephrine: 0.5 }, phasic: { dopamine: 0.6, norepinephrine: 0.8 } });
  assert.ok(chemistryTemperatureMultiplier(extreme) <= CHEMISTRY_BOUNDS.temperature.maxMultiplier);
  assert.ok(chemistryTemperatureMultiplier(extreme) >= CHEMISTRY_BOUNDS.temperature.minMultiplier);
  const summary = summarizeChemistry(elevated, { featureOn: true });
  assert.equal(summary.active, true);
  assert.equal(summary.realWorldClaim, false);
  assert.equal(summary.clinicalClaim, false);
  assert.equal(summary.eventCount, 0);
});

test('teach path updates encoding, confirmations and real neural feedback; off path stays neutral', () => {
  const on = fresh();
  const first = on.teach({ input: 'zumi examines lorbex', replyText: 'piko polishes lorbex', now: T0 });
  assert.equal(first.chemistryEncoding.applied, true);
  assert.equal(on.chemistryState.events[0].type, 'encoding');
  assert.ok(on.chemistryState.events[0].novelty > 0);
  assert.ok(on.chemistryState.tonic.acetylcholine > CHEMISTRY_BOUNDS.baselines.acetylcholine + 0.15);
  assert.ok(on.chemistryState.learningRate > CHEMISTRY_BOUNDS.learningRate.base + 0.05);
  const confirm = on.teach({ input: 'zumi examines lorbex', replyText: 'piko polishes lorbex', now: T0 });
  assert.equal(confirm.deduped, true);
  assert.equal(confirm.chemistryOutcome.applied, true);
  assert.equal(confirm.chemistryOutcome.outcome, 'success');
  assert.equal(on.chemistryState.last.type, 'confirmation');
  assert.ok(on.chemistryState.tonic.serotonin > CHEMISTRY_BOUNDS.baselines.serotonin);
  assert.ok(on.chemistryState.expectedReward > CHEMISTRY_BOUNDS.expectedRewardBaseline);
  const reply = on.respond('zumi examines lorbex', { seed: 1, now: T0 });
  assert.equal(reply.chemistry.mode, 'chemistry');
  assert.equal(reply.chemistry.active, true);
  assert.equal(on.lastDiagnostics.selection.chemistry.mode, 'chemistry');
  assert.equal(on.lastDiagnostics.chemistry.active, true);
  assert.equal(on.lastDiagnostics.chemistrySelection.temperatureMultiplier, on.lastDiagnostics.selection.chemistry.temperatureMultiplier);
  assert.ok(on.stats().neurochemistry.eventCount >= 2);

  const off = fresh({ chem: false });
  off.teach({ input: 'zumi examines lorbex', replyText: 'piko polishes lorbex', now: T0 });
  off.teach({ input: 'zumi examines lorbex', replyText: 'piko polishes lorbex', now: T0 });
  assert.equal(off.chemistryState.totals.updates, 0);
  assert.equal(off.chemistryState.events.length, 0);
  assert.equal(off.chemistryState.tonic.acetylcholine, CHEMISTRY_BOUNDS.baselines.acetylcholine);
  off.respond('zumi examines lorbex', { seed: 1, now: T0 });
  assert.equal(off.lastDiagnostics.selection.chemistry.mode, 'off');
  assert.equal(off.lastDiagnostics.selection.chemistry.temperatureMultiplier, 1);
  assert.equal(off.lastDiagnostics.selection.chemistry.chosenFactor, 1);
  assert.equal(off.lastDiagnostics.chemistry.active, false);
  assert.equal(off.chemistryState.totals.ticks, 0);
});

test('correction path fires norepinephrine reset and raises acetylcholine on the real fix path', () => {
  const on = fresh();
  on.teach({ input: 'zumi examines lorbex', replyText: 'piko polishes lorbex', now: T0 });
  on.teach({ input: 'milo examines lorbex', replyText: 'piko polishes lorbex', now: T0 });
  const msg = on.respond('zumi examines lorbex', { seed: 1, now: T0 });
  const beforeLevels = on.chemistrySummary().levels;
  const fix = on.fixAnswer({ messageId: msg.id, text: 'piko cleans lorbex', now: '2026-01-01T00:01:00.000Z' });
  assert.equal(fix.ok, true);
  assert.equal(fix.chemistryOutcome.applied, true);
  assert.equal(fix.chemistryOutcome.outcome, 'failure');
  assert.equal(on.chemistryState.last.outcome, 'failure');
  assert.equal(on.chemistryState.last.reset, true);
  assert.ok(on.chemistryState.phasic.norepinephrine >= CHEMISTRY_BOUNDS.neResetMinBurst);
  assert.ok(on.chemistryState.tonic.serotonin < CHEMISTRY_BOUNDS.baselines.serotonin);
  assert.ok(on.chemistryState.tonic.acetylcholine > beforeLevels.acetylcholine);
  assert.ok(on.lastDiagnostics.chemistry.last.outcome === 'failure');
  assert.equal(on.stats().neurochemistry.totals.corrections, 1);

  const off = fresh({ chem: false });
  off.teach({ input: 'zumi examines lorbex', replyText: 'piko polishes lorbex', now: T0 });
  off.teach({ input: 'milo examines lorbex', replyText: 'piko polishes lorbex', now: T0 });
  const offMsg = off.respond('zumi examines lorbex', { seed: 1, now: T0 });
  const offFix = off.fixAnswer({ messageId: offMsg.id, text: 'piko cleans lorbex', now: '2026-01-01T00:01:00.000Z' });
  assert.equal(offFix.chemistryOutcome, null);
  assert.equal(off.chemistryState.totals.updates, 0);
});

test('ablation: chemistry on favors the support-confirmed reply more often than off, with negative controls', () => {
  const N = 32;
  // Non-exact reordered query isolates chemistry from exact-taught priority.
  const prompt = 'tova wick carries';
  const onBrain = chemistryFixture({ chem: true });
  const offBrain = chemistryFixture({ chem: false });
  let onHits = 0, offHits = 0, onTempDiffs = 0, onGates = 0;
  for (let seed = 1; seed <= N; seed++) {
    const on = seeded(onBrain, prompt, seed).x;
    const off = seeded(offBrain, prompt, seed).x;
    if (on.lastDiagnostics.selection.chosenText === 'cobalt shine') onHits++;
    if (off.lastDiagnostics.selection.chosenText === 'cobalt shine') offHits++;
    const sel = on.lastDiagnostics.selection.chemistry;
    if (sel.temperatureMultiplier !== 1) onTempDiffs++;
    if (sel.chosenNormalizedFactor > 0 && sel.chosenNormalizedFactor < 1) onGates++;
    const osel = off.lastDiagnostics.selection.chemistry;
    assert.equal(osel.mode, 'off');
    assert.equal(osel.active, false);
    assert.equal(osel.temperatureMultiplier, 1);
    assert.equal(osel.chosenFactor, 1);
    assert.equal(off.lastDiagnostics.chemistry.active, false);
  }
  const onRate = onHits / N, offRate = offHits / N;
  assert.ok(onRate >= 0.85, 'chemistry on supported-choice rate too low: ' + onRate);
  assert.ok(offRate <= 0.3, 'chemistry off supported-choice rate too high: ' + offRate);
  assert.ok(onRate - offRate >= 0.5, 'on-vs-off gain too small: ' + (onRate - offRate));
  assert.ok(onTempDiffs > 0, 'chemistry should alter real selection temperature on confirmed state');
  assert.ok(onGates > 0, 'serotonin value gate should discount the low-support choice');
  assert.equal(oHitsWithin(offBrain, prompt, N), offHits, 'off choices are deterministic for given seeds');

  // Negative control 1: neutral chemistry state on gives identical choices to off.
  const neutralOn = Brain.fromSave(clone(onBrain.snapshot()));
  neutralOn._restoreChemistry(emptyChemistryState());
  neutralOn.features = neutralOn.settings.features;
  for (let seed = 1; seed <= 12; seed++) {
    const a = seeded(neutralOn, prompt, seed).x;
    const b = seeded(offBrain, prompt, seed).x;
    assert.equal(a.lastDiagnostics.selection.chosenText, b.lastDiagnostics.selection.chosenText, 'neutral chemistry must not bias choice at seed ' + seed);
    assert.equal(a.lastDiagnostics.selection.chemistry.temperatureMultiplier, 1);
    assert.equal(a.lastDiagnostics.selection.chemistry.applied, false);
    for (const c of a.lastDiagnostics.selection.pool) assert.equal(c.chemistryFactor, 1);
  }
  // Negative control 2: without confirmations the supported choice is not boosted above off.
  const noConfirmOn = chemistryFixture({ chem: true, confirm: 0 });
  const noConfirmOff = chemistryFixture({ chem: false, confirm: 0 });
  let ncOn = 0, ncOff = 0;
  for (let seed = 1; seed <= 12; seed++) {
    if (seeded(noConfirmOn, prompt, seed).x.lastDiagnostics.selection.chosenText === 'cobalt shine') ncOn++;
    if (seeded(noConfirmOff, prompt, seed).x.lastDiagnostics.selection.chosenText === 'cobalt shine') ncOff++;
  }
  assert.ok(ncOn <= ncOff + 3, 'without confirmations chemistry must not manufacture a support preference');
});

function oHitsWithin(brain, prompt, n) {
  let hits = 0;
  for (let seed = 1; seed <= n; seed++) if (seeded(brain, prompt, seed).x.lastDiagnostics.selection.chosenText === 'cobalt shine') hits++;
  return hits;
}

test('persistence round-trips chemistry state and rejects invalid or unbounded saves', () => {
  const b = chemistryFixture({ chem: true });
  seeded(b, 'tova carries wick', 1);
  const summary = b.chemistrySummary();
  const snap = b.snapshot();
  assert.equal(validateSave(clone(snap)).ok, true);
  const restored = Brain.fromSave(clone(snap));
  assert.equal(JSON.stringify(restored.chemistrySummary()), JSON.stringify(summary));
  assert.equal(JSON.stringify(restored.chemistryState), JSON.stringify(b.chemistryState));
  const msg = restored.respond('tova carries wick', { seed: 2, now: T0 });
  assert.equal(msg.chemistry.active, true);

  const badTonic = clone(snap); badTonic.neurochemistry.tonic.dopamine = 5;
  assert.deepEqual(validateSave(badTonic), { ok: false, error: 'Neurochemistry state is invalid' });
  const badNaN = clone(snap); badNaN.neurochemistry.phasic.dopamine = NaN;
  assert.equal(validateSave(badNaN).ok, false);
  const badRate = clone(snap); badRate.neurochemistry.learningRate = 2;
  assert.equal(validateSave(badRate).ok, false);
  const badEvents = clone(snap); badEvents.neurochemistry.events = Array.from({ length: 25 }, () => ({ type: 'encoding' }));
  assert.equal(validateSave(badEvents).ok, false);
  const badTotals = clone(snap); badTotals.neurochemistry.totals.ticks = -1;
  assert.equal(validateSave(badTotals).ok, false);
  assert.throws(() => Brain.fromSave(badTonic), /Neurochemistry state is invalid/);

  // Older saves without the extra field still load at baseline.
  const legacy = clone(snap); delete legacy.neurochemistry;
  assert.equal(validateSave(legacy).ok, true);
  const legacyBrain = Brain.fromSave(legacy);
  assert.equal(legacyBrain.chemistryState.tonic.dopamine, CHEMISTRY_BOUNDS.baselines.dopamine);
  assert.equal(legacyBrain.chemistryState.events.length, 0);
});

test('diagnostics expose chemistry and redact all free text', () => {
  const b = chemistryFixture({ chem: true, confirm: 1 });
  const { x } = seeded(b, 'tova carries wick', 1);
  const report = buildDiagnosticsReport({
    stats: x.stats(), lastDiagnostics: x.lastDiagnostics, settings: x.settings, chat: x.chat, includeChat: false
  });
  for (const c of [report.stats.neurochemistry, report.lastTurn.chemistry, report.lastTurn.chemistrySelection]) {
    assert.ok(c, 'expected chemistry diagnostic block');
    allFinite(c.levels || { dopamine: 1, serotonin: 1, acetylcholine: 1, norepinephrine: 1 });
  }
  assert.equal(report.stats.neurochemistry.active, true);
  assert.equal(report.stats.neurochemistry.realWorldClaim, false);
  assert.equal(report.stats.neurochemistry.clinicalClaim, false);
  assert.ok(report.lastTurn.chemistrySelection);
  const json = JSON.stringify(report.stats.neurochemistry) + JSON.stringify(report.lastTurn.chemistry) + JSON.stringify(report.lastTurn.chemistrySelection);
  for (const word of ['kavo', 'milo', 'sora', 'pico', 'tova', 'wick', 'cobalt', 'amber', 'glow', 'shine', 'prefer']) {
    assert.equal(json.includes(word), false, 'chemistry diagnostics must not leak text: ' + word);
  }
  assert.ok(Array.isArray(report.stats.neurochemistry.events));
  assert.ok(report.stats.neurochemistry.events.length <= 8);
  assert.ok(report.stats.neurochemistry.bounds);
  const summary = summarizeChemistry(x.chemistryState, { featureOn: false });
  assert.equal(summary.mode, 'off');
  assert.equal(summary.events.length, 0);
});
