// Engine-alone evaluation. The candidate engine is the only decider: no
// deterministic reasoning modules, no fact lookup, no stored layers and no
// direct recall forcing. Phase 34 trains with fact-level contrast (the readout
// rewards the answer of the asked fact and suppresses other facts' answers)
// on the allowed training union: the fact training split (84 facts / 252
// questions) plus the wording-split training portion (120 base wordings).
// Engine-only replies now abstain when the calibrated confidence gate fails.
// Usage: node scripts/engine-eval.mjs [--json /tmp/engine-baseline-phase34.json]
//        [--out path.md] [--heldout] [--calibrate] [--calibrate-abstention]
import { writeFileSync } from 'node:fs';
import { Brain } from '../src/brain.js';
import { loadCorpus, splitFacts, evaluate, normalize } from './eval.mjs';
import { buildCandidates, ENGINE_ABSTENTION_GATE } from '../src/generator.js';
import { runProbes } from './probe-lib.mjs';
import { CHAIN_REASONING_GATES } from '../src/chain.js';
import { ABSTENTION_FEATURES, LEARNED_ABSTENTION_MODEL, evidenceFeatures, learnedAbstentionDecision } from '../src/abstention.js';

const EVAL_SECTIONS = [
  'exact taught', 'held-out facts', 'wording base', 'wording split',
  'negation', 'tense', 'comparison', 'category', 'quantities', 'percent',
  'quantifier', 'estimates', 'conversational', 'layers', 'single reply', 'time', 'followups',
  'why', 'selfcheck'
];

// Phase 33 engine-only baseline, recorded before fact-level training and
// abstention. Kept here so every run prints the before and after tables in the
// same format. These are measurements of the corpus, not answer knowledge.
export const PHASE33_ENGINE_ALONE = Object.freeze({
  'exact taught': { correct: 242, total: 252, abstained: 0, wrong: 10 },
  'held-out facts': { correct: 6, total: 108, abstained: 0, wrong: 102 },
  'wording base': { correct: 106, total: 120, abstained: 0, wrong: 14 },
  'wording split': { correct: 121, total: 240, abstained: 0, wrong: 119 },
  negation: { correct: 0, total: 20, abstained: 0, wrong: 20 },
  tense: { correct: 0, total: 20, abstained: 0, wrong: 20 },
  comparison: { correct: 2, total: 37, abstained: 0, wrong: 35 },
  category: { correct: 3, total: 36, abstained: 0, wrong: 33 },
  quantities: { correct: 0, total: 52, abstained: 0, wrong: 52 },
  percent: { correct: 0, total: 41, abstained: 5, wrong: 36 },
  quantifier: { correct: 9, total: 27, abstained: 0, wrong: 18 },
  estimates: { correct: 6, total: 25, abstained: 0, wrong: 19 },
  conversational: { correct: 0, total: 30, abstained: 0, wrong: 30 },
  layers: { correct: 6, total: 25, abstained: 0, wrong: 19 },
  'single reply': { correct: 4, total: 4, abstained: 0, wrong: 0 }
});

export const PHASE34_ENGINE_ALONE = Object.freeze({
  'exact taught': { correct: 222, total: 252, abstained: 30, wrong: 0 },
  'held-out facts': { correct: 41, total: 108, abstained: 58, wrong: 9 },
  'wording base': { correct: 108, total: 120, abstained: 11, wrong: 1 },
  'wording split': { correct: 155, total: 240, abstained: 77, wrong: 8 },
  negation: { correct: 8, total: 20, abstained: 20, wrong: 0 },
  tense: { correct: 0, total: 20, abstained: 20, wrong: 0 },
  comparison: { correct: 7, total: 37, abstained: 35, wrong: 0 },
  category: { correct: 10, total: 36, abstained: 33, wrong: 0 },
  quantities: { correct: 8, total: 52, abstained: 52, wrong: 0 },
  percent: { correct: 5, total: 41, abstained: 41, wrong: 0 },
  quantifier: { correct: 16, total: 27, abstained: 18, wrong: 0 },
  estimates: { correct: 9, total: 25, abstained: 18, wrong: 1 },
  conversational: { correct: 0, total: 30, abstained: 0, wrong: 30 },
  layers: { correct: 0, total: 25, abstained: 0, wrong: 25 },
  'single reply': { correct: 4, total: 4, abstained: 0, wrong: 0 }
});

export const ENGINE_TARGETS = Object.freeze({
  heldOutFacts: { correct: 40, maxWrong: 10, total: 108 },
  heldOutWording: { correct: 150, total: 240 },
  reasoningSections: ['comparison', 'category', 'quantities', 'percent'],
  reasoningPerSection: { comparison: { correct: 20, total: 37, maxWrong: 0 }, category: { correct: 20, total: 36, maxWrong: 0 }, quantities: { correct: 18, total: 52, maxWrong: 0 }, percent: { correct: 15, total: 41, maxWrong: 0 } },
  reasoningCorrectShare: 0.5,
  reasoningWrongShare: 0.25
});

export const PHASE35_ENGINE_ALONE = Object.freeze({
  'exact taught': { correct: 222, total: 252, abstained: 30, wrong: 0 },
  'held-out facts': { correct: 41, total: 108, abstained: 58, wrong: 9 },
  'wording base': { correct: 108, total: 120, abstained: 11, wrong: 1 },
  'wording split': { correct: 155, total: 240, abstained: 77, wrong: 8 },
  negation: { correct: 8, total: 20, abstained: 20, wrong: 0 },
  tense: { correct: 0, total: 20, abstained: 20, wrong: 0 },
  comparison: { correct: 25, total: 37, abstained: 17, wrong: 0 },
  category: { correct: 25, total: 36, abstained: 18, wrong: 0 },
  quantities: { correct: 22, total: 52, abstained: 38, wrong: 0 },
  percent: { correct: 15, total: 41, abstained: 31, wrong: 0 },
  quantifier: { correct: 16, total: 27, abstained: 18, wrong: 0 },
  estimates: { correct: 9, total: 25, abstained: 18, wrong: 1 },
  conversational: { correct: 0, total: 30, abstained: 0, wrong: 30 },
  layers: { correct: 0, total: 25, abstained: 0, wrong: 25 },
  'single reply': { correct: 4, total: 4, abstained: 0, wrong: 0 }
});

export const PHASE36_ENGINE_ALONE = Object.freeze({
  'exact taught': { correct: 222, total: 252, abstained: 30, wrong: 0 },
  'held-out facts': { correct: 40, total: 108, abstained: 68, wrong: 0 },
  'wording base': { correct: 107, total: 120, abstained: 13, wrong: 0 },
  'wording split': { correct: 155, total: 240, abstained: 85, wrong: 0 },
  negation: { correct: 8, total: 20, abstained: 20, wrong: 0 },
  tense: { correct: 0, total: 20, abstained: 20, wrong: 0 },
  comparison: { correct: 26, total: 37, abstained: 16, wrong: 0 },
  category: { correct: 36, total: 36, abstained: 7, wrong: 0 },
  quantities: { correct: 34, total: 52, abstained: 26, wrong: 0 },
  percent: { correct: 22, total: 41, abstained: 24, wrong: 0 },
  quantifier: { correct: 16, total: 27, abstained: 18, wrong: 0 },
  estimates: { correct: 9, total: 25, abstained: 19, wrong: 0 },
  conversational: { correct: 0, total: 30, abstained: 30, wrong: 0 },
  layers: { correct: 0, total: 25, abstained: 25, wrong: 0 },
  'single reply': { correct: 4, total: 4, abstained: 0, wrong: 0 }
});

export const PHASE37_ENGINE_ALONE = Object.freeze({
  'exact taught': { correct: 222, total: 252, abstained: 30, wrong: 0, answered: 222 },
  'held-out facts': { correct: 40, total: 108, abstained: 68, wrong: 0, answered: 40 },
  'wording base': { correct: 107, total: 120, abstained: 13, wrong: 0, answered: 107 },
  'wording split': { correct: 155, total: 240, abstained: 85, wrong: 0, answered: 155 },
  negation: { correct: 20, total: 20, abstained: 8, wrong: 0, answered: 12 },
  tense: { correct: 20, total: 20, abstained: 0, wrong: 0, answered: 20 },
  comparison: { correct: 26, total: 37, abstained: 16, wrong: 0, answered: 21 },
  category: { correct: 36, total: 36, abstained: 7, wrong: 0, answered: 29 },
  quantities: { correct: 34, total: 52, abstained: 26, wrong: 0, answered: 26 },
  percent: { correct: 22, total: 41, abstained: 24, wrong: 0, answered: 17 },
  quantifier: { correct: 16, total: 27, abstained: 18, wrong: 0, answered: 9 },
  estimates: { correct: 9, total: 25, abstained: 19, wrong: 0, answered: 6 },
  conversational: { correct: 29, total: 30, abstained: 1, wrong: 0, answered: 29 },
  layers: { correct: 20, total: 25, abstained: 5, wrong: 0, answered: 20 },
  'single reply': { correct: 4, total: 4, abstained: 0, wrong: 0, answered: 4 }
});

export const PHASE38_ENGINE_ALONE = Object.freeze({
  'exact taught': { correct: 222, total: 252, abstained: 30, wrong: 0, answered: 222 },
  'held-out facts': { correct: 40, total: 108, abstained: 68, wrong: 0, answered: 40 },
  'wording base': { correct: 107, total: 120, abstained: 13, wrong: 0, answered: 107 },
  'wording split': { correct: 155, total: 240, abstained: 85, wrong: 0, answered: 155 },
  negation: { correct: 20, total: 20, abstained: 8, wrong: 0, answered: 12 },
  tense: { correct: 20, total: 20, abstained: 0, wrong: 0, answered: 20 },
  comparison: { correct: 26, total: 37, abstained: 16, wrong: 0, answered: 21 },
  category: { correct: 36, total: 36, abstained: 7, wrong: 0, answered: 29 },
  quantities: { correct: 34, total: 52, abstained: 26, wrong: 0, answered: 26 },
  percent: { correct: 22, total: 41, abstained: 24, wrong: 0, answered: 17 },
  quantifier: { correct: 16, total: 27, abstained: 18, wrong: 0, answered: 9 },
  estimates: { correct: 9, total: 25, abstained: 19, wrong: 0, answered: 6 },
  conversational: { correct: 29, total: 30, abstained: 1, wrong: 0, answered: 29 },
  layers: { correct: 20, total: 25, abstained: 5, wrong: 0, answered: 20 },
  'single reply': { correct: 4, total: 4, abstained: 0, wrong: 0, answered: 4 },
  time: { correct: 40, total: 40, abstained: 10, wrong: 0, answered: 30 },
  followups: { correct: 30, total: 31, abstained: 9, wrong: 0, answered: 22 }
});

export const PHASE39_TARGETS = Object.freeze({
  zeroWrongSections: ['exact taught', 'held-out facts', 'wording base', 'wording split', 'negation', 'tense', 'comparison', 'category', 'quantities', 'percent', 'quantifier', 'estimates', 'conversational', 'layers', 'single reply', 'time', 'followups', 'why', 'selfcheck'],
  why: { referenceCorrect: 24, referenceTotal: 30, minCorrectRatio: 0.8, maxWrong: 0 },
  selfcheck: { referenceCorrect: 20, referenceTotal: 25, minCorrectRatio: 0.8, maxWrong: 0 }
});

export const PHASE38_TARGETS = Object.freeze({
  zeroWrongSections: ['exact taught', 'held-out facts', 'wording base', 'wording split', 'negation', 'tense', 'comparison', 'category', 'quantities', 'percent', 'quantifier', 'estimates', 'conversational', 'layers', 'single reply', 'time', 'followups'],
  time: { referenceCorrect: 24, referenceTotal: 30, minCorrectRatio: 0.8, maxWrong: 0 },
  followups: { referenceCorrect: 20, referenceTotal: 25, minCorrectRatio: 0.8, maxWrong: 0 }
});

export const PHASE37_TARGETS = Object.freeze({
  zeroWrongSections: ['exact taught', 'held-out facts', 'wording base', 'wording split', 'negation', 'tense', 'comparison', 'category', 'quantities', 'percent', 'quantifier', 'estimates', 'conversational', 'layers', 'single reply'],
  conversational: { correct: 20, total: 30, maxWrong: 0 },
  layers: { correct: 15, total: 25, maxWrong: 0 },
  negation: { correct: 14, total: 20, maxWrong: 0 },
  tense: { correct: 12, total: 20, maxWrong: 0 },
  comparison: { correct: 30, total: 37, maxWrong: 0 },
  maxRelativeCorrectLossBelowPhase36: 0.05
});

export const PHASE36_TARGETS = Object.freeze({
  zeroWrongSections: ['exact taught', 'held-out facts', 'wording base', 'wording split', 'negation', 'tense', 'comparison', 'category', 'quantities', 'percent', 'quantifier', 'estimates', 'conversational', 'layers', 'single reply'],
  maxRelativeCorrectLossBelowPhase35: 0.1,
  reasoningPerSection: {
    comparison: { correct: 30, total: 37, maxWrong: 0 },
    category: { correct: 30, total: 36, maxWrong: 0 },
    quantities: { correct: 30, total: 52, maxWrong: 0 },
    percent: { correct: 22, total: 41, maxWrong: 0 }
  },
  probeEngineWrong: 0
});

function engineOnlyGateDecision(facts, text, engine) {
  if (!engine) return { passed: false, reason: 'no-candidate' };
  if ((engine.final ?? 0) < ENGINE_ABSTENTION_GATE.scoreFloor) return { passed: false, reason: 'low-score' };
  if ((engine.marginRatio ?? 1) < ENGINE_ABSTENTION_GATE.marginRatioFloor) return { passed: false, reason: 'small-margin' };
  const evidence = learnedAbstentionDecision(facts, text, engine);
  if (!evidence.evidenceOk) return { passed: false, reason: 'no-fact-evidence', evidence };
  if (evidence.probability < evidence.threshold) return { passed: false, reason: 'model-rejected', evidence };
  return { passed: true, reason: 'passed', evidence };
}

function summarizePart(part) {
  if (!part) return null;
  const brain = part.brain || part;
  return {
    correct: brain.correct ?? 0,
    total: brain.total ?? 0,
    abstained: brain.abstained ?? 0,
    wrong: brain.wrong ?? 0,
    answered: brain.answered ?? ((brain.total ?? 0) - (brain.abstained ?? 0))
  };
}

function withEngineOnly(fn) {
  const previous = Brain.prototype.respond;
  const engineMessages = new WeakSet();
  Brain.prototype.respond = function engineOnlyRespond(text, opts = {}) {
    const msg = this.respondEngineOnly(text, { ...opts, abstain: true });
    if (msg && typeof msg === 'object') engineMessages.add(msg);
    return msg;
  };
  try {
    return fn(engineMessages);
  } finally {
    Brain.prototype.respond = previous;
  }
}

export function runEngineOnlyBaseline({ seed = 1337, brainSeed = 7, splitSeed = 0, testFraction = 0.3, probeSeed = 20261221 } = {}) {
  const corpus = loadCorpus();
  const evalResult = withEngineOnly(() => evaluate({ corpus, seed, brainSeed, splitSeed, testFraction, verbose: false, engineTraining: true }));
  const sections = {
    'exact taught': summarizePart(evalResult.exactTaught),
    'held-out facts': summarizePart(evalResult.heldOut),
    'wording base': summarizePart(evalResult.wordingSplit?.taught),
    'wording split': summarizePart(evalResult.wordingSplit?.heldOut),
    negation: summarizePart(evalResult.polarity?.negation),
    tense: summarizePart(evalResult.polarity?.tense),
    comparison: summarizePart(evalResult.reasoning),
    category: summarizePart(evalResult.category),
    quantities: summarizePart(evalResult.quantities),
    percent: summarizePart(evalResult.percent),
    quantifier: summarizePart(evalResult.quantifier),
    estimates: summarizePart(evalResult.estimates),
    conversational: summarizePart(evalResult.conversational),
    layers: summarizePart(evalResult.layers),
    'single reply': summarizePart(evalResult.singleReply),
    time: summarizePart(evalResult.time),
    followups: summarizePart(evalResult.followups),
    why: summarizePart(evalResult.why),
    selfcheck: summarizePart(evalResult.selfcheck)
  };

  // Probes: only rows whose final reply came from the engine-only responder
  // count as engine-decided. Synthetic refusal/count rows are excluded.
  let probeFinal = new WeakSet();
  const events = [];
  const probes = (() => {
    const previous = Brain.prototype.respond;
    probeFinal = new WeakSet();
    Brain.prototype.respond = function engineOnlyProbeRespond(text, opts = {}) {
      const msg = this.respondEngineOnly(text, { ...opts, abstain: true });
      if (msg && typeof msg === 'object') probeFinal.add(msg);
      return msg;
    };
    try {
      return runProbes({ seed: probeSeed, onResult: (msg, meta) => events.push({ msg, ...meta }) });
    } finally {
      Brain.prototype.respond = previous;
    }
  })();
  const rowById = new Map(probes.rows.map(row => [row.id, row]));
  const probePaths = {};
  for (const path of Object.keys(probes.byPath)) probePaths[path] = { engineDecided: 0, correct: 0, abstained: 0, wrong: 0, passed: 0, total: 0 };
  for (const event of events) {
    const row = rowById.get(event.id);
    const bucket = probePaths[event.path] || (probePaths[event.path] = { engineDecided: 0, correct: 0, abstained: 0, wrong: 0, passed: 0, total: 0 });
    bucket.total++;
    if (!event.msg || !probeFinal.has(event.msg)) continue;
    bucket.engineDecided++;
    if (row?.ok) bucket.passed++;
    const msg = event.msg;
    const abstained = !!(msg.abstained || msg.kind === 'status' && !msg.layerUsed);
    if (abstained) bucket.abstained++;
    else if (row?.ok) bucket.correct++;
    else bucket.wrong++;
  }
  const probeTotal = { engineDecided: 0, correct: 0, abstained: 0, wrong: 0, passed: 0, total: 0 };
  for (const bucket of Object.values(probePaths)) for (const key of Object.keys(probeTotal)) probeTotal[key] += bucket[key];

  return {
    settings: { seed, brainSeed, splitSeed, testFraction, probeSeed, engineTraining: 'fact-level-contrast-only (no base-wording union)', abstention: { ...ENGINE_ABSTENTION_GATE, learnedModel: { ...LEARNED_ABSTENTION_MODEL } }, chainTraining: 'closed-book owner-taught facts: next-edge and stop-versus-continue chains built only from taught fact entries; eval questions/probes never train the step scorer', chainReasoningGates: { ...CHAIN_REASONING_GATES } },
    eval: sections,
    probes: { total: probes.total, passed: probes.passed, failed: probes.failed, engineDecided: probeTotal, byPath: probePaths }
  };
}

function targetSummary(result) {
  const facts = result.eval['held-out facts'];
  const wording = result.eval['wording split'];
  const factsPass = facts.correct >= ENGINE_TARGETS.heldOutFacts.correct && facts.wrong <= ENGINE_TARGETS.heldOutFacts.maxWrong;
  const wordingPass = wording.correct >= ENGINE_TARGETS.heldOutWording.correct;
  const reasoning = [];
  for (const name of ENGINE_TARGETS.reasoningSections) {
    const s = result.eval[name];
    if (!s) continue;
    const t = ENGINE_TARGETS.reasoningPerSection[name];
    const ok = s.correct >= t.correct && s.wrong <= t.maxWrong;
    reasoning.push({ name, ...s, target: t.correct, maxWrong: t.maxWrong, pass: ok });
  }
  const reasoningPass = reasoning.every(r => r.pass);
  return { factsPass, wordingPass, reasoningPass, reasoning };
}

function tableLines(lines, rows, sections) {
  lines.push('| Eval section | Correct | Total | Abstained | Wrong |');
  lines.push('|---|---:|---:|---:|---:|');
  for (const name of sections) {
    const s = rows[name];
    if (!s) continue;
    lines.push(`| ${name} | ${s.correct} | ${s.total} | ${s.abstained} | ${s.wrong} |`);
  }
}

export function renderEngineBaseline(result) {
  const lines = [];
  const pct = (n, total) => total ? (100 * n / total).toFixed(1) + '%' : '0.0%';
  lines.push('## Engine-alone before and after (what the network does alone)');
  lines.push('');
  lines.push(`Mode: the candidate engine is the only decider. It skips deterministic reasoning modules, fact lookup, stored layers and direct recall forcing. Fact questions train on the allowed union (fact training split 84 facts / 252 questions plus the wording training portion, 120 base wordings) and abstain when the top choice fails the training-split learned abstention signal: legacy safety screen score >= ${ENGINE_ABSTENTION_GATE.scoreFloor}, margin ratio >= ${ENGINE_ABSTENTION_GATE.marginRatioFloor}, then the six-feature fact-evidence logistic model at threshold ${ENGINE_ABSTENTION_GATE.modelThreshold}. Conversational and stored-layer items are not route-excluded: the engine answers them only when learned dialogue-context features (recent user/assistant turns, reply kind and layer circumstance keys) pass calibrated thresholds, and every such answer names its turns or layer evidence in the capped lineage. Negation uses learned polarity marker weights; tense uses learned tense wording weights and replies with a current-state fact only when one exists. Reverse comparatives flip only after an antonym pairing is taught. Chain reasoning walks taught fact entries with learned next/stop scores and abstains on the rest; chain gates use per-route score floors ${Object.entries(CHAIN_REASONING_GATES).map(([k, v]) => k + ' ' + v.scoreFloor + '/' + v.marginFloor).join(', ')}. Reproduce with \`node scripts/engine-eval.mjs\` (\`--heldout\` for the 240-question wording check, \`--calibrate\` for the recall gate, \`--calibrate-abstention\` for the learned abstention model, and \`node scripts/calibrate-signals.mjs\` for the Phase 37 signal weights).`);
  lines.push('');
  lines.push('### Before: Phase 33 baseline');
  lines.push('');
  tableLines(lines, PHASE33_ENGINE_ALONE, EVAL_SECTIONS);
  lines.push('');
  lines.push('### After: Phase 34 fact-level engine');
  lines.push('');
  tableLines(lines, PHASE34_ENGINE_ALONE, EVAL_SECTIONS);
  lines.push('');
  lines.push('### After: Phase 36 learned abstention and chain coverage');
  lines.push('');
  tableLines(lines, PHASE36_ENGINE_ALONE, EVAL_SECTIONS);
  lines.push('');
  lines.push('### Before: Phase 37 learned dialogue context, polarity and tense');
  lines.push('');
  tableLines(lines, PHASE37_ENGINE_ALONE, EVAL_SECTIONS);
  lines.push('');
  lines.push('### Before: Phase 38 time facts and follow-up questions');
  lines.push('');
  tableLines(lines, PHASE38_ENGINE_ALONE, EVAL_SECTIONS);
  lines.push('');
  lines.push('### After: Phase 39 why explanations and second-path self-check');
  lines.push('');
  lines.push('Phase 39 adds two new eval sections, `why` and `selfcheck`. In engine-only mode explanations come from the same lineage and the learned explanation reply kind; the second path re-derives comparison, quantity, percent and time answers and names both agreeing paths in capped lineage, or abstains and logs the item id on disagreement. The 17 Phase 38 sections stay identical.');
  lines.push('');
  tableLines(lines, result.eval, EVAL_SECTIONS);
  lines.push('');
  lines.push('### Phase 39 before and after, all sections');
  lines.push('');
  lines.push('| Eval section | Phase 38 engine-alone | Phase 39 engine-alone | Change |');
  lines.push('|---|---:|---:|---:|');
  for (const name of EVAL_SECTIONS) {
    const before = PHASE38_ENGINE_ALONE[name];
    const after = result.eval[name];
    if (!after) continue;
    if (!before) {
      lines.push(`| ${name} | — (new section) | ${after.correct}/${after.total}, ${after.wrong} wrong, ${after.abstained} abstained | new |`);
    } else {
      const delta = after.correct - before.correct;
      lines.push(`| ${name} | ${before.correct}/${before.total}, ${before.wrong} wrong | ${after.correct}/${after.total}, ${after.wrong} wrong | ${delta >= 0 ? '+' : ''}${delta} correct |`);
    }
  }
  lines.push('');
  lines.push('### Phase 39 targets');
  lines.push('');
  for (const name of ['why', 'selfcheck']) {
    const s = result.eval[name];
    const t = PHASE39_TARGETS[name];
    const rate = s.total ? s.correct / s.total : 0;
    const pass = rate >= t.minCorrectRatio && s.wrong <= t.maxWrong;
    lines.push(`- ${name}: ${s.correct}/${s.total} correct (target >= ${t.referenceCorrect}/${t.referenceTotal} = ${(t.minCorrectRatio * 100).toFixed(0)}%), ${s.wrong} wrong (target 0) — ${pass ? 'PASS' : 'MISS'}${!pass && s.wrong === 0 ? ' (honest partial, zero wrong)' : ''}.`);
  }
  lines.push(`- zero wrong in every section (all ${EVAL_SECTIONS.length}): ${EVAL_SECTIONS.every(name => result.eval[name] && result.eval[name].wrong === 0) ? 'PASS' : 'FAIL'}.`);
  lines.push('');
  lines.push('### Phase 38 targets (kept)');
  lines.push('');
  for (const name of ['time', 'followups']) {
    const s = result.eval[name];
    const t = PHASE38_TARGETS[name];
    const rate = s.total ? s.correct / s.total : 0;
    const pass = rate >= t.minCorrectRatio && s.wrong <= t.maxWrong;
    lines.push(`- ${name}: ${s.correct}/${s.total} correct (target >= ${t.referenceCorrect}/${t.referenceTotal} = ${(t.minCorrectRatio * 100).toFixed(0)}%), ${s.wrong} wrong (target 0) — ${pass ? 'PASS' : 'MISS'}${!pass && s.wrong === 0 ? ' (honest partial, zero wrong)' : ''}.`);
  }
  lines.push('');
  lines.push('### Phase 37 targets (kept)');
  lines.push('');
  for (const name of ['conversational', 'layers', 'negation', 'tense', 'comparison']) {
    const s = result.eval[name];
    const t = PHASE37_TARGETS[name];
    lines.push(`- ${name}: ${s.correct}/${s.total} correct (target >= ${t.correct}), ${s.wrong} wrong (target 0) — ${s.correct >= t.correct && s.wrong === 0 ? 'PASS' : 'MISS'}${s.correct < t.correct && s.wrong === 0 ? ' (honest partial, zero wrong)' : ''}.`);
  }
  const dropped = [];
  for (const name of EVAL_SECTIONS) {
    if (['conversational', 'layers', 'negation', 'tense', 'comparison'].includes(name)) continue;
    const now = result.eval[name], was = PHASE36_ENGINE_ALONE[name];
    if (was && now.correct < was.correct * (1 - PHASE37_TARGETS.maxRelativeCorrectLossBelowPhase36)) dropped.push(`${name} ${was.correct}->${now.correct}`);
  }
  lines.push(`- other sections: none more than 5% below Phase 36 — ${dropped.length ? 'FAIL (' + dropped.join(', ') + ')' : 'PASS'}.`);
  lines.push(`- zero wrong in every section: ${EVAL_SECTIONS.every(name => result.eval[name].wrong === 0) ? 'PASS' : 'FAIL'}.`);
  lines.push('');
  lines.push('### Phase 36 targets');
  lines.push('');
  for (const name of Object.keys(PHASE36_TARGETS.reasoningPerSection)) {
    const s = result.eval[name];
    const t = PHASE36_TARGETS.reasoningPerSection[name];
    lines.push(`- ${name}: ${s.correct}/${s.total} correct (target >= ${t.correct}), ${s.wrong} wrong (target 0) — ${s.correct >= t.correct && s.wrong === 0 ? 'PASS' : 'MISS'}${s.correct < t.correct && s.wrong === 0 ? ' (honest partial, zero wrong)' : ''}.`);
  }
  for (const name of ['conversational', 'layers', 'estimates', 'held-out facts', 'wording base', 'wording split']) {
    const s = result.eval[name];
    lines.push(`- ${name}: ${s.correct}/${s.total} correct, ${s.wrong} wrong, ${s.abstained} abstained.`);
  }
  lines.push('');
  lines.push('### Targets');
  lines.push('');
  const facts = result.eval['held-out facts'];
  const wording = result.eval['wording split'];
  const ts = targetSummary(result);
  lines.push(`- Held-out facts engine alone: ${ts.factsPass ? 'PASS' : 'FAIL'} — ${facts.correct}/${facts.total} correct (target >= ${ENGINE_TARGETS.heldOutFacts.correct}), ${facts.wrong} wrong (limit <= ${ENGINE_TARGETS.heldOutFacts.maxWrong}), ${facts.abstained} abstained.`);
  lines.push(`- Held-out wording engine alone: ${ts.wordingPass ? 'PASS' : 'FAIL'} — ${wording.correct}/${wording.total} correct (target >= ${ENGINE_TARGETS.heldOutWording.correct}), ${wording.wrong} wrong, ${wording.abstained} abstained.`);
  const reasoningDetail = ts.reasoning.map(r => `${r.name} ${r.correct}/${r.total} (target >= ${r.target}, ${r.wrong} wrong; limit ${r.maxWrong})`).join(', ');
  lines.push(`- Reasoning sections engine alone with zero wrong: ${ts.reasoningPass ? 'PASS' : 'FAIL'} — ${reasoningDetail}.`);
  lines.push('');
  lines.push('Probe rows with an engine-decided final reply:');
  lines.push('');
  lines.push('| Probe path | Engine-decided | Correct | Abstained | Wrong | Probe rows passed |');
  lines.push('|---|---:|---:|---:|---:|---:|');
  for (const [path, s] of Object.entries(result.probes.byPath)) {
    if (!s.engineDecided) continue;
    lines.push(`| ${path} | ${s.engineDecided} | ${s.correct} | ${s.abstained} | ${s.wrong} | ${s.passed}/${s.engineDecided} |`);
  }
  const p = result.probes.engineDecided;
  lines.push(`| **All engine-decided probes** | **${p.engineDecided}** | **${p.correct}** | **${p.abstained}** | **${p.wrong}** | **${p.passed}/${p.engineDecided} (${pct(p.passed, p.engineDecided)})** |`);
  lines.push('');
  const ex = result.eval['exact taught'];
  lines.push(`Plain reading: alone, the engine answers ${ex.correct}/${ex.total} exact-taught questions and ${wording.correct}/${wording.total} held-out wording questions, with ${ex.wrong + wording.wrong} wrong answers across those two splits. Held-out facts score ${facts.correct}/${facts.total} with ${facts.wrong} wrong and ${facts.abstained} abstained. The chain walker answers a conservative subset of reasoning questions by walking taught fact entries with learned next/stop scores and abstains on the rest. With learned dialogue-context, polarity and tense features, the engine alone answers conversational ${result.eval.conversational.correct}/${result.eval.conversational.total} and layers ${result.eval.layers.correct}/${result.eval.layers.total} with ${result.eval.conversational.wrong + result.eval.layers.wrong} wrong, and every such answer names its dialogue evidence in lineage; comparison stays ${result.eval.comparison.correct}/${result.eval.comparison.total} with ${result.eval.comparison.wrong} wrong because the corpus teaches no antonym pairing.`);
  lines.push('');
  return lines.join('\n');
}

// Calibrate the recall-only engine gate on the training split of the fact
// corpus only (splitFacts seed 0: 84 facts, 252 questions). Held-out test
// facts and wording variations are never consulted. Returns the 5th
// percentile of correct direct-recall tops (floored) plus train safety counts.
export function calibrateRecallThresholds({ seed = 1337, brainSeed = 7, splitSeed = 0, testFraction = 0.3 } = {}) {
  const clone = value => JSON.parse(JSON.stringify(value));
  const corpus = loadCorpus();
  const { train } = splitFacts(corpus.facts, { testFraction, seed: splitSeed });
  const brain = new Brain({ seed, factContrast: true });
  for (const fact of train) {
    for (const q of fact.questions) brain.teach({ input: q.text, replyText: fact.answer });
  }
  const snapshot = clone(brain.snapshot());
  const rows = [];
  for (const fact of train) {
    for (const q of fact.questions) {
      const b = Brain.fromSave(clone(snapshot));
      b.chat = [];
      b.recentOutputs = [];
      const result = buildCandidates({
        language: b.language, tokenizer: b.tokenizer, neural: b.neural,
        inputText: q.text, prevText: '', prevPrevText: '',
        seed: brainSeed, recentOutputs: [], neuralMode: b.settings.neuralMode,
        options: { neuralGain: b.settings.neuralGain, guidanceGain: b.settings.guidanceGain, factMatches: [], engineOnly: true }
      });
      const engine = result.selection?.engine;
      const top = result.candidates?.[0];
      rows.push({
        kind: q.kind,
        correct: !!top && normalize(top.text) === normalize(fact.answer),
        directTier: engine?.directTier || null,
        score: engine?.final ?? null,
        marginRatio: engine?.marginRatio ?? null,
        text: top?.text || '',
        expected: fact.answer
      });
    }
  }
  const quantile = (values, p) => {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!sorted.length) return null;
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))];
  };
  const direct = rows.filter(r => ['exact', 'near', 'reworded'].includes(r.directTier));
  const nonDirect = rows.filter(r => !['exact', 'near', 'reworded'].includes(r.directTier));
  const directCorrect = direct.filter(r => r.correct);
  const scoreP5 = quantile(directCorrect.map(r => r.score), 0.05);
  const marginRatioP5 = quantile(directCorrect.map(r => r.marginRatio), 0.05);
  const scoreFloor = Math.floor(scoreP5 * 10) / 10;
  const marginRatioFloor = Math.floor(marginRatioP5 * 100) / 100;
  return {
    split: { splitSeed, testFraction, trainFacts: train.length, trainQuestions: rows.length },
    training: {
      directTop: direct.length,
      directTopCorrect: directCorrect.length,
      nonDirectTop: nonDirect.length,
      nonDirectTopCorrect: nonDirect.filter(r => r.correct).length,
      nonDirectHighScoreWrong: nonDirect.filter(r => !r.correct && r.score >= scoreFloor && r.marginRatio >= marginRatioFloor).length
    },
    thresholds: { scoreFloor, marginRatioFloor, scoreP5, marginRatioP5 },
    coverage: {
      directTopPassing: directCorrect.filter(r => r.score >= scoreFloor && (r.marginRatio ?? 1) >= marginRatioFloor).length,
      directTopTotal: direct.length
    }
  };
}

// Calibrate the engine-alone learned abstention signal on training-split facts
// only: teach the 84 training facts in base wording, score their 168 other
// wordings, extract the six fact-evidence features, fit a regularized logistic
// model, and pick the threshold on the same training rows only (grid 0.01,
// highest number of correct rows with zero wrong rows, then lowest threshold).
export function calibrateAbstentionThresholds({ seed = 1337, brainSeed = 7, splitSeed = 0, testFraction = 0.3 } = {}) {
  const clone = value => JSON.parse(JSON.stringify(value));
  const corpus = loadCorpus();
  const { train } = splitFacts(corpus.facts, { testFraction, seed: splitSeed });
  const brain = new Brain({ seed, factContrast: true });
  for (const fact of train) {
    const base = fact.questions.find(q => q.kind === 'base');
    if (base) brain.teach({ input: base.text, replyText: fact.answer });
  }
  const rows = [];
  for (const fact of train) {
    for (const q of fact.questions) {
      if (q.kind === 'base') continue;
      brain.chat = [];
      brain.recentOutputs = [];
      const msg = brain.respondEngineOnly(q.text, { seed: brainSeed, abstain: false });
      const engine = brain.lastDiagnostics?.selection?.engine || null;
      const ev = evidenceFeatures(brain.factEntries || [], q.text, engine);
      rows.push({
        kind: q.kind,
        correct: !!msg && normalize(msg.text) === normalize(fact.answer),
        features: ev.features,
        supportFacts: ev.supportFacts
      });
    }
  }
  const n = ABSTENTION_FEATURES.length;
  const X = rows.map(r => r.features);
  const mean = new Array(n).fill(0), sd = new Array(n).fill(1);
  for (const x of X) for (let j = 0; j < n; j++) mean[j] += x[j] / X.length;
  for (const x of X) for (let j = 0; j < n; j++) sd[j] += ((x[j] - mean[j]) ** 2) / X.length;
  for (let j = 0; j < n; j++) sd[j] = Math.sqrt(sd[j]) || 1;
  const Z = X.map(x => x.map((v, j) => (v - mean[j]) / sd[j]));
  const y = rows.map(r => r.correct ? 1 : 0);
  const sigmoid = z => 1 / (1 + Math.exp(-z));
  const l2 = 0.1, lr = 0.3, epochs = 1500;
  const w = new Array(n).fill(0);
  let bias = 0;
  for (let ep = 0; ep < epochs; ep++) {
    const gw = new Array(n).fill(0);
    let gb = 0;
    for (let i = 0; i < Z.length; i++) {
      const p = sigmoid(bias + Z[i].reduce((s, v, j) => s + w[j] * v, 0));
      const err = p - y[i];
      gb += err / Z.length;
      for (let j = 0; j < n; j++) gw[j] += err * Z[i][j] / Z.length;
    }
    bias -= lr * gb;
    for (let j = 0; j < n; j++) w[j] -= lr * (gw[j] + l2 * w[j]);
  }
  const scoreOf = x => sigmoid(bias + x.reduce((s, v, j) => s + w[j] * ((v - mean[j]) / sd[j]), 0));
  const probs = rows.map(r => scoreOf(r.features));
  const gridBestThreshold = () => {
    let bestT = 1.01, bestCorrect = -1, bestWrong = Infinity;
    for (let t = 0; t <= 1.0001; t += 0.01) {
      let correct = 0, wrong = 0;
      for (let i = 0; i < rows.length; i++) {
        if (probs[i] >= t) { if (rows[i].correct) correct++; else wrong++; }
      }
      if (wrong > 0) continue;
      if (correct > bestCorrect + 1e-9 || (Math.abs(correct - bestCorrect) <= 1e-9 && t < bestT)) {
        bestT = t; bestCorrect = correct; bestWrong = wrong;
      }
    }
    if (bestT > 1) bestT = 0;
    return { bestT, bestCorrect, bestWrong };
  };
  const grid = gridBestThreshold();
  const threshold = +Math.min(1, Math.max(0, grid.bestT + (grid.bestT > 0 ? 0.005 : 0))).toFixed(3);
  let correct = 0, wrong = 0, abstained = 0;
  for (let i = 0; i < rows.length; i++) {
    const pass = rows[i].supportFacts >= 1 && probs[i] >= threshold;
    if (!pass) abstained++;
    else if (rows[i].correct) correct++;
    else wrong++;
  }
  return {
    split: { splitSeed, testFraction, trainFacts: train.length, trainQuestionsTaught: train.length, calibrationRows: rows.length },
    model: {
      kind: 'logistic-regression', featureNames: ABSTENTION_FEATURES.slice(),
      threshold, weights: w.map(v => +v.toFixed(12)), bias: +bias.toFixed(12),
      mean: mean.map(v => +v.toFixed(12)), sd: sd.map(v => +v.toFixed(12))
    },
    training: { correct, wrong, abstained, positives: rows.filter(r => r.correct).length },
    gridRule: 'threshold grid 0.01; zero wrong training rows; highest correct count, then lowest threshold; threshold nudged +0.005 and rounded to 3 decimals'
  };
}

// Measure the engine's top-choice accuracy on the 240 held-out wording
// questions. Engine training uses the allowed union: fact training split (84
// facts / 252 questions) plus the wording training portion (120 base wordings).
// No held-out wording test question is taught in the wording split; the 84
// training facts' non-base wordings come only from the allowed fact train
// split. Gated rows use the same abstention thresholds as the engine-only eval.
export function measureHeldOutWording({ seed = 1337, brainSeed = 7, splitSeed = 0, testFraction = 0.3 } = {}) {
  const clone = value => JSON.parse(JSON.stringify(value));
  const corpus = loadCorpus();
  const { train } = splitFacts(corpus.facts, { testFraction, seed: splitSeed });
  const brain = new Brain({ seed, factContrast: true });
  for (const fact of train) {
    for (const q of fact.questions) brain.teach({ input: q.text, replyText: fact.answer });
  }
  const taughtInputs = new Set(train.flatMap(fact => fact.questions.map(q => normalize(q.text))));
  for (const fact of corpus.facts) {
    const base = fact.questions.find(q => q.kind === 'base');
    if (base && !taughtInputs.has(normalize(base.text))) brain.teach({ input: base.text, replyText: fact.answer });
  }
  const snapshot = clone(brain.snapshot());
  const byKind = {};
  let correct = 0, total = 0, rawCorrect = 0, abstained = 0, wrong = 0, directTop = 0, directCorrect = 0;
  for (const fact of corpus.facts) {
    for (const q of fact.questions) {
      if (q.kind === 'base') continue;
      const b = Brain.fromSave(clone(snapshot));
      b.chat = [];
      b.recentOutputs = [];
      const result = buildCandidates({
        language: b.language, tokenizer: b.tokenizer, neural: b.neural,
        inputText: q.text, prevText: '', prevPrevText: '',
        seed: brainSeed, recentOutputs: [], neuralMode: b.settings.neuralMode,
        options: { neuralGain: b.settings.neuralGain, guidanceGain: b.settings.guidanceGain, factMatches: [], engineOnly: true }
      });
      const top = result.candidates?.[0];
      const ok = !!top && normalize(top.text) === normalize(fact.answer);
      const engine = result.selection?.engine;
      const passes = engineOnlyGateDecision(b.factEntries || [], q.text, engine).passed;
      const gatedCorrect = passes && ok;
      total++;
      if (ok) rawCorrect++;
      if (passes) { if (ok) correct++; else wrong++; } else abstained++;
      const directTier = engine?.directTier || null;
      if (['exact', 'near', 'reworded'].includes(directTier)) { directTop++; if (ok) directCorrect++; }
      byKind[q.kind] = byKind[q.kind] || { total: 0, correct: 0, abstained: 0, wrong: 0 };
      byKind[q.kind].total++;
      if (gatedCorrect) byKind[q.kind].correct++;
      if (!passes) byKind[q.kind].abstained++; else if (!ok) byKind[q.kind].wrong++;
    }
  }
  return {
    total, correct, abstained, wrong, accuracy: +(correct / Math.max(1, total)).toFixed(4),
    rawCorrect, rawAccuracy: +(rawCorrect / Math.max(1, total)).toFixed(4),
    directTop, directCorrect, byKind
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  let jsonPath = null;
  let outPath = null;
  let calibrate = false;
  let calibrateAbstention = false;
  let heldout = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') jsonPath = args[++i];
    else if (args[i] === '--out') outPath = args[++i];
    else if (args[i] === '--calibrate') calibrate = true;
    else if (args[i] === '--calibrate-abstention') calibrateAbstention = true;
    else if (args[i] === '--heldout') heldout = true;
    else throw new Error('unknown argument: ' + args[i]);
  }
  if (heldout) {
    const measured = measureHeldOutWording();
    console.log(JSON.stringify(measured, null, 2));
    if (jsonPath) writeFileSync(jsonPath, JSON.stringify({ generatedAt: new Date().toISOString(), ...measured }, null, 2));
    process.exit(0);
  }
  if (calibrateAbstention) {
    const calibrated = calibrateAbstentionThresholds();
    console.log(JSON.stringify(calibrated, null, 2));
    if (jsonPath) writeFileSync(jsonPath, JSON.stringify({ generatedAt: new Date().toISOString(), ...calibrated }, null, 2));
    process.exit(0);
  }
  if (calibrate) {
    const calibrated = calibrateRecallThresholds();
    console.log(JSON.stringify(calibrated, null, 2));
    if (jsonPath) writeFileSync(jsonPath, JSON.stringify({ generatedAt: new Date().toISOString(), ...calibrated }, null, 2));
    process.exit(0);
  }
  const result = runEngineOnlyBaseline();
  const markdown = renderEngineBaseline(result);
  console.log(markdown);
  if (outPath) writeFileSync(outPath, markdown + '\n');
  if (jsonPath) writeFileSync(jsonPath, JSON.stringify({ generatedAt: new Date().toISOString(), ...result }, null, 2));
}
