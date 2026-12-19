// Neuromodulator and brain chemistry layer (owner extra beyond features 01-40).
// A small bounded proxy model, not a biological simulation and not clinical.
// See docs/CHEMISTRY_RESEARCH.md for sources and docs/CHEMISTRY.md for the
// design, mappings, design-choice constants and limits.
//
// Mapping (all constants below are bounded design choices, not measurements):
// - Phasic dopamine: reward prediction error (outcome - expected reward), from
//   real confirmations/corrections; drives learning rate and exploration
//   temperature (Schultz et al. 1997; Doya 2002).
// - Tonic dopamine: slowly adapting level that gates value/exploration and
//   response vigor (Niv et al. 2007; Grace 1991).
// - Serotonin: patience/value gate; rises with confirmed outcomes, falls with
//   corrections, favors well-supported replies over impulsive alternatives and
//   lowers exploration temperature (Miyazaki et al. 2012; Cools et al. 2011;
//   Daw et al. 2002; Boureau & Dayan 2011).
// - Acetylcholine: attention/encoding gate; rises on novel input and after
//   mistakes, increases learning rate and attention to input coverage (Yu &
//   Dayan 2005; Hasselmo & Sarter 2011; Doya 2002).
// - Norepinephrine: unexpected-uncertainty reset; bursts when absolute RPE
//   crosses a threshold, resets expected reward to baseline and raises
//   exploration (Yu & Dayan 2005; Bouret & Sara 2005; Aston-Jones & Cohen
//   2005; Sara 2009).
// - Homeostasis: fixed exponential relaxation toward baselines plus hard
//   clamps; no value can run away, become NaN or drift indefinitely
//   (Turrigiano & Nelson 2004; Grace 1991).

export const CHEMISTRY_BOUNDS = Object.freeze({
  baselines: Object.freeze({ dopamine: 0.5, serotonin: 0.5, acetylcholine: 0.35, norepinephrine: 0.15 }),
  minLevels: Object.freeze({ dopamine: 0.05, serotonin: 0.05, acetylcholine: 0.02, norepinephrine: 0.0 }),
  maxLevels: Object.freeze({ dopamine: 0.95, serotonin: 0.95, acetylcholine: 0.95, norepinephrine: 0.95 }),
  phasicDopamineMin: -0.6,
  phasicDopamineMax: 0.6,
  phasicDopamineDecay: 0.55,
  norepinephrineDecay: 0.35,
  acetylcholineDecay: 0.45,
  homeostaticRate: 0.06,
  expectedRewardBaseline: 0.5,
  rewardSuccess: 1,
  rewardFailure: -1,
  learningRate: Object.freeze({ base: 0.18, min: 0.06, max: 0.36, daGain: 0.18, achGain: 0.22, neGain: 0.10 }),
  temperature: Object.freeze({ minMultiplier: 0.72, maxMultiplier: 1.38, daGain: 0.55, neGain: 0.30, serotoninGain: 0.35, achGain: 0.08 }),
  candidateFactor: Object.freeze({ minFactor: 0.88, maxFactor: 1.14, serotoninGain: 0.45, achGain: 0.12, supportDenominator: 4 }),
  encoding: Object.freeze({ baseBoost: 0.12, noveltyGain: 0.35, correctionBoost: 0.15 }),
  neResetThreshold: 0.60,
  neResetMinBurst: 0.30,
  neResetMaxBurst: 0.85,
  neuralReward: Object.freeze({ min: 0.35, max: 1.0, daGain: 0.15, achGain: 0.20, neGain: 0.12 }),
  maxEvents: 24
});

const B = CHEMISTRY_BOUNDS;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const finite = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const clampFinite = (v, lo, hi, fallback) => clamp(finite(v, fallback), lo, hi);
const round4 = v => +(Math.round((Number(v) || 0) * 10000) / 10000).toFixed(4);

export function emptyChemistryState() {
  return {
    tonic: { ...B.baselines, acetylcholine: B.baselines.acetylcholine, norepinephrine: B.baselines.norepinephrine },
    phasic: { dopamine: 0, norepinephrine: 0 },
    expectedReward: B.expectedRewardBaseline,
    learningRate: B.learningRate.base,
    events: [],
    totals: { ticks: 0, updates: 0, encodings: 0, confirmations: 0, corrections: 0, resets: 0, ignored: 0 },
    last: null,
    bounds: { ...B, baselines: { ...B.baselines }, minLevels: { ...B.minLevels }, maxLevels: { ...B.maxLevels }, learningRate: { ...B.learningRate }, temperature: { ...B.temperature }, candidateFactor: { ...B.candidateFactor }, encoding: { ...B.encoding }, neuralReward: { ...B.neuralReward } }
  };
}

function cleanState(raw) {
  const s = emptyChemistryState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return s;
  const t = raw.tonic && typeof raw.tonic === 'object' ? raw.tonic : {};
  const p = raw.phasic && typeof raw.phasic === 'object' ? raw.phasic : {};
  s.tonic.dopamine = clampFinite(t.dopamine, B.minLevels.dopamine, B.maxLevels.dopamine, B.baselines.dopamine);
  s.tonic.serotonin = clampFinite(t.serotonin, B.minLevels.serotonin, B.maxLevels.serotonin, B.baselines.serotonin);
  s.tonic.acetylcholine = clampFinite(t.acetylcholine, B.minLevels.acetylcholine, B.maxLevels.acetylcholine, B.baselines.acetylcholine);
  s.tonic.norepinephrine = clampFinite(t.norepinephrine, B.minLevels.norepinephrine, B.maxLevels.norepinephrine, B.baselines.norepinephrine);
  s.phasic.dopamine = clampFinite(p.dopamine, B.phasicDopamineMin, B.phasicDopamineMax, 0);
  s.phasic.norepinephrine = clampFinite(p.norepinephrine, 0, B.maxLevels.norepinephrine - B.baselines.norepinephrine, 0);
  s.expectedReward = clampFinite(raw.expectedReward, -1, 1, B.expectedRewardBaseline);
  const nonNeg = v => (Number.isInteger(v) && v >= 0 ? v : 0);
  for (const k of Object.keys(s.totals)) s.totals[k] = nonNeg(raw.totals?.[k]);
  s.events = (Array.isArray(raw.events) ? raw.events : []).filter(e => e && typeof e === 'object' && !Array.isArray(e)).slice(-B.maxEvents).map(e => ({ ...e }));
  s.last = raw.last && typeof raw.last === 'object' && !Array.isArray(raw.last) ? { ...raw.last } : null;
  s.learningRate = computeLearningRate(s);
  return s;
}

function computeLearningRate(s) {
  const achExcess = Math.max(0, s.tonic.acetylcholine - B.baselines.acetylcholine);
  const neExcess = Math.max(0, s.phasic.norepinephrine);
  const lr = B.learningRate.base
    + B.learningRate.daGain * Math.abs(s.phasic.dopamine)
    + B.learningRate.achGain * achExcess
    + B.learningRate.neGain * neExcess;
  return clampFinite(lr, B.learningRate.min, B.learningRate.max, B.learningRate.base);
}

export function restoreChemistryState(raw) {
  return cleanState(raw);
}

export function chemistryDerived(state) {
  const s = cleanState(state);
  const levels = {
    dopamine: clamp(s.tonic.dopamine + s.phasic.dopamine, B.minLevels.dopamine, B.maxLevels.dopamine),
    serotonin: clamp(s.tonic.serotonin, B.minLevels.serotonin, B.maxLevels.serotonin),
    acetylcholine: clamp(s.tonic.acetylcholine, B.minLevels.acetylcholine, B.maxLevels.acetylcholine),
    norepinephrine: clamp(B.baselines.norepinephrine + s.phasic.norepinephrine, B.minLevels.norepinephrine, B.maxLevels.norepinephrine)
  };
  const t = Math.exp(
    B.temperature.daGain * (levels.dopamine - B.baselines.dopamine)
    + B.temperature.neGain * (levels.norepinephrine - B.baselines.norepinephrine)
    - B.temperature.serotoninGain * (levels.serotonin - B.baselines.serotonin)
    - B.temperature.achGain * (levels.acetylcholine - B.baselines.acetylcholine)
  );
  const temperatureMultiplier = clampFinite(t, B.temperature.minMultiplier, B.temperature.maxMultiplier, 1);
  return { levels, learningRate: computeLearningRate(s), temperatureMultiplier: round4(temperatureMultiplier) };
}

export function chemistryTemperatureMultiplier(state) {
  return chemistryDerived(state).temperatureMultiplier;
}

// Real confirmation/correction updates expected reward, phasic dopamine RPE,
// tonic dopamine/serotonin, acetylcholine on mistakes and the norepinephrine
// reset burst. Returns a new state; never mutates input.
export function chemistryOutcomeUpdate(state, { outcome = 'observed', source = 'teach', novelty = 0, turn = null, at = '' } = {}) {
  const next = cleanState(state);
  const success = outcome === 'success';
  const failure = outcome === 'failure';
  if (!success && !failure) {
    next.totals.ignored++;
    next.last = { type: 'ignored', outcome: String(outcome).slice(0, 24), source: String(source).slice(0, 24), at: String(at ?? '').slice(0, 40), turn: Number.isFinite(turn) ? turn : null };
    return next;
  }
  const reward = success ? B.rewardSuccess : B.rewardFailure;
  const rpe = clamp(reward - next.expectedReward, -1, 1);
  let expected = clamp(next.expectedReward + computeLearningRate(next) * rpe, -1, 1);
  const homeo = B.homeostaticRate;
  next.tonic.dopamine = clamp(next.tonic.dopamine + 0.10 * rpe - homeo * (next.tonic.dopamine - B.baselines.dopamine), B.minLevels.dopamine, B.maxLevels.dopamine);
  next.phasic.dopamine = clamp(rpe * 0.6, B.phasicDopamineMin, B.phasicDopamineMax);
  next.tonic.serotonin = clamp(next.tonic.serotonin + 0.08 * rpe - homeo * (next.tonic.serotonin - B.baselines.serotonin), B.minLevels.serotonin, B.maxLevels.serotonin);
  if (failure) {
    next.tonic.acetylcholine = clamp(next.tonic.acetylcholine + B.encoding.correctionBoost + B.encoding.noveltyGain * clamp(finite(novelty), 0, 1), B.minLevels.acetylcholine, B.maxLevels.acetylcholine);
  } else if (finite(novelty) > 0) {
    next.tonic.acetylcholine = clamp(next.tonic.acetylcholine + 0.5 * B.encoding.noveltyGain * clamp(finite(novelty), 0, 1), B.minLevels.acetylcholine, B.maxLevels.acetylcholine);
  }
  let reset = false;
  if (Math.abs(rpe) >= B.neResetThreshold) {
    reset = true;
    const burst = clamp(B.neResetMinBurst + (Math.abs(rpe) - B.neResetThreshold) * 0.5, B.neResetMinBurst, B.neResetMaxBurst);
    next.phasic.norepinephrine = Math.max(next.phasic.norepinephrine, burst);
    // Reset the running reward expectation to the neutral prior.
    expected = B.expectedRewardBaseline;
    next.totals.resets++;
  }
  next.expectedReward = expected;
  next.learningRate = computeLearningRate(next);
  const event = {
    type: reset ? 'reset' : (success ? 'confirmation' : 'correction'),
    outcome: success ? 'success' : 'failure', source: String(source).slice(0, 32),
    reward: round4(reward), rpe: round4(rpe), reset,
    dopamine: round4(next.tonic.dopamine + next.phasic.dopamine), serotonin: round4(next.tonic.serotonin),
    acetylcholine: round4(next.tonic.acetylcholine), norepinephrine: round4(B.baselines.norepinephrine + next.phasic.norepinephrine),
    expectedReward: round4(next.expectedReward), learningRate: round4(next.learningRate),
    turn: Number.isFinite(turn) ? turn : null, at: String(at ?? '').slice(0, 40)
  };
  next.totals.updates++;
  if (success) next.totals.confirmations++;
  if (failure) next.totals.corrections++;
  next.events.push(event);
  while (next.events.length > B.maxEvents) next.events.shift();
  next.last = event;
  return next;
}

// Encoding attention gate on real new examples / guidance exposure: raises
// acetylcholine with input novelty and updates learning rate without pretending
// a new example is a reward outcome.
export function chemistryObserveExample(state, { novelty = 0, source = 'teach', turn = null, at = '' } = {}) {
  const next = cleanState(state);
  const n = clamp(finite(novelty), 0, 1);
  next.tonic.acetylcholine = clamp(next.tonic.acetylcholine + B.encoding.baseBoost + B.encoding.noveltyGain * n, B.minLevels.acetylcholine, B.maxLevels.acetylcholine);
  next.learningRate = computeLearningRate(next);
  const event = {
    type: 'encoding', source: String(source).slice(0, 32), novelty: round4(n),
    acetylcholine: round4(next.tonic.acetylcholine), learningRate: round4(next.learningRate),
    turn: Number.isFinite(turn) ? turn : null, at: String(at ?? '').slice(0, 40)
  };
  next.totals.encodings++;
  next.totals.updates++;
  next.events.push(event);
  while (next.events.length > B.maxEvents) next.events.shift();
  next.last = event;
  return next;
}

// One real turn of decay and homeostatic relaxation toward baselines. Fixed
// exponential factors guarantee stability for very long runs.
export function chemistryTick(state, { turn = null, at = '' } = {}) {
  const next = cleanState(state);
  next.totals.ticks++;
  next.phasic.dopamine *= (1 - B.phasicDopamineDecay);
  if (Math.abs(next.phasic.dopamine) < 1e-6) next.phasic.dopamine = 0;
  next.phasic.norepinephrine *= (1 - B.norepinephrineDecay);
  if (next.phasic.norepinephrine < 1e-6) next.phasic.norepinephrine = 0;
  next.tonic.acetylcholine = B.baselines.acetylcholine + (next.tonic.acetylcholine - B.baselines.acetylcholine) * (1 - B.acetylcholineDecay);
  next.tonic.dopamine = B.baselines.dopamine + (next.tonic.dopamine - B.baselines.dopamine) * (1 - B.homeostaticRate);
  next.tonic.serotonin = B.baselines.serotonin + (next.tonic.serotonin - B.baselines.serotonin) * (1 - B.homeostaticRate);
  next.tonic.norepinephrine = B.baselines.norepinephrine + (next.tonic.norepinephrine - B.baselines.norepinephrine) * (1 - B.homeostaticRate);
  next.learningRate = computeLearningRate(next);
  return next;
}

export function chemistryNeuralReward(state, base = 0.8) {
  const s = cleanState(state);
  const d = chemistryDerived(s);
  const reward = finite(base, 0.8)
    + B.neuralReward.daGain * (d.levels.dopamine - B.baselines.dopamine)
    + B.neuralReward.achGain * (d.levels.acetylcholine - B.baselines.acetylcholine)
    - B.neuralReward.neGain * (d.levels.norepinephrine - B.baselines.norepinephrine);
  return clampFinite(reward, B.neuralReward.min, B.neuralReward.max, finite(base, 0.8));
}

export function chemistryCandidateFactor(candidate, { featureOn = true, state = null, bounds = CHEMISTRY_BOUNDS } = {}) {
  if (!featureOn) return { factor: 1, normalized: 1, reason: 'feature-off', support: 0, coverage: 0, active: false };
  if (!state || typeof state !== 'object') return { factor: 1, normalized: 1, reason: 'no-chemistry-state', support: 0, coverage: 0, active: false };
  const s = cleanState(state);
  const d = chemistryDerived(s);
  const supportDocs = Array.isArray(candidate?.experienceIds) ? candidate.experienceIds.length : 0;
  const support = clamp(supportDocs / B.candidateFactor.supportDenominator, 0, 1);
  const coverage = clamp(finite(candidate?.coverage), 0, 1);
  const sero = d.levels.serotonin - B.baselines.serotonin;
  const ach = d.levels.acetylcholine - B.baselines.acetylcholine;
  const raw = 1
    + B.candidateFactor.serotoninGain * sero * (support - 0.5) * 2
    + B.candidateFactor.achGain * ach * (coverage - 0.5) * 2;
  const factor = clampFinite(raw, B.candidateFactor.minFactor, B.candidateFactor.maxFactor, 1);
  if (Math.abs(factor - 1) < 1e-9) {
    return { factor: 1, normalized: 1, reason: 'neutral-baseline', support: round4(support), coverage: round4(coverage), active: false };
  }
  const reasons = [];
  if (Math.abs(sero) > 1e-9 && Math.abs(support - 0.5) > 1e-9) reasons.push('serotonin-value-gate');
  if (Math.abs(ach) > 1e-9 && Math.abs(coverage - 0.5) > 1e-9) reasons.push('acetylcholine-attention-gate');
  return { factor: round4(factor), normalized: 1, reason: reasons.join('+') || 'neutral-baseline', support: round4(support), coverage: round4(coverage), active: factor !== 1 };
}

export function summarizeChemistry(state, { mode = 'chemistry', active = true, featureOn = active } = {}) {
  const on = !!featureOn;
  const s = cleanState(state);
  const d = chemistryDerived(s);
  const base = {
    mode: on ? mode : 'off', active: on,
    levels: {
      dopamine: round4(d.levels.dopamine), serotonin: round4(d.levels.serotonin),
      acetylcholine: round4(d.levels.acetylcholine), norepinephrine: round4(d.levels.norepinephrine)
    },
    tonic: {
      dopamine: round4(s.tonic.dopamine), serotonin: round4(s.tonic.serotonin),
      acetylcholine: round4(s.tonic.acetylcholine), norepinephrine: round4(s.tonic.norepinephrine)
    },
    phasic: { dopamine: round4(s.phasic.dopamine), norepinephrine: round4(s.phasic.norepinephrine) },
    baselines: { ...B.baselines },
    expectedReward: round4(s.expectedReward),
    learningRate: round4(d.learningRate),
    temperatureMultiplier: d.temperatureMultiplier,
    eventCount: s.events.length,
    totals: { ...s.totals },
    last: s.last ? { ...s.last } : null,
    bounds: {
      minLevels: { ...B.minLevels }, maxLevels: { ...B.maxLevels },
      phasicDopamineMin: B.phasicDopamineMin, phasicDopamineMax: B.phasicDopamineMax,
      homeostaticRate: B.homeostaticRate, learningRateMin: B.learningRate.min, learningRateMax: B.learningRate.max,
      temperatureMin: B.temperature.minMultiplier, temperatureMax: B.temperature.maxMultiplier,
      candidateFactorMin: B.candidateFactor.minFactor, candidateFactorMax: B.candidateFactor.maxFactor,
      neResetThreshold: B.neResetThreshold, maxEvents: B.maxEvents
    },
    model: 'bounded-neuromodulator-proxy', realWorldClaim: false, clinicalClaim: false,
    reason: on ? (s.totals.updates ? 'feedback-adapted' : 'baseline-neutral') : 'feature-off'
  };
  if (!on) return { ...base, events: [] };
  return { ...base, events: s.events.slice(-8).map(e => ({ ...e })) };
}
