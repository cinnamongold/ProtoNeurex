// Honest engine-only baseline. This answers the eval corpus and probe harness
// with the candidate engine as the only decider: no reasoning modules, no fact
// lookup, no stored layers and no direct recall tier forcing. The top-scored
// candidate is used whenever one exists; otherwise the engine abstains.
// Usage: node scripts/engine-eval.mjs [--json /tmp/engine-baseline.json]
import { writeFileSync } from 'node:fs';
import { Brain } from '../src/brain.js';
import { loadCorpus, splitFacts, evaluate, normalize } from './eval.mjs';
import { buildCandidates } from '../src/generator.js';
import { runProbes } from './probe-lib.mjs';

const EVAL_SECTIONS = [
  'exact taught', 'held-out facts', 'wording base', 'wording split',
  'negation', 'tense', 'comparison', 'category', 'quantities', 'percent',
  'quantifier', 'estimates', 'conversational', 'layers', 'single reply'
];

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
    const msg = this.respondEngineOnly(text, opts);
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
  const evalResult = withEngineOnly(() => evaluate(corpus, { seed, brainSeed, splitSeed, testFraction, verbose: false }));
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
    'single reply': summarizePart(evalResult.singleReply)
  };

  // Probes: only rows whose final reply came from the engine-only responder
  // count as engine-decided. Synthetic refusal/count rows are excluded.
  let probeFinal = new WeakSet();
  const events = [];
  const probes = (() => {
    const previous = Brain.prototype.respond;
    probeFinal = new WeakSet();
    Brain.prototype.respond = function engineOnlyProbeRespond(text, opts = {}) {
      const msg = this.respondEngineOnly(text, opts);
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
    settings: { seed, brainSeed, splitSeed, testFraction, probeSeed },
    eval: sections,
    probes: { total: probes.total, passed: probes.passed, failed: probes.failed, engineDecided: probeTotal, byPath: probePaths }
  };
}

export function renderEngineBaseline(result) {
  const lines = [];
  const pct = (n, total) => total ? (100 * n / total).toFixed(1) + '%' : '0.0%';
  lines.push('## Engine-only baseline: what the network does alone');
  lines.push('');
  lines.push('Mode: the candidate engine is the only decider. It skips deterministic reasoning modules, fact lookup, stored layers and direct recall forcing. It picks its top-scored candidate whenever one exists and abstains only when no candidate can be built. Reproduce with `node scripts/engine-eval.mjs` (or `--heldout` for the 240-question learning check, `--calibrate` for the training-split recall gate).');
  lines.push('');
  lines.push('| Eval section | Correct | Total | Abstained | Wrong |');
  lines.push('|---|---:|---:|---:|---:|');
  for (const name of EVAL_SECTIONS) {
    const s = result.eval[name];
    if (!s) continue;
    lines.push(`| ${name} | ${s.correct} | ${s.total} | ${s.abstained} | ${s.wrong} |`);
  }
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
  const w = result.eval['wording split'];
  const ex = result.eval['exact taught'];
  lines.push(`Plain reading: alone, the engine answers ${ex.correct}/${ex.total} exact-taught questions and ${w.correct}/${w.total} held-out wording questions, with ${ex.wrong + w.wrong} wrong answers across those two splits. Held-out facts score ${result.eval['held-out facts'].correct}/${result.eval['held-out facts'].total}. Raw engine top-choice guessing is not safe enough to replace direct recall or fact lookup everywhere; a calibrated confidence gate is needed before it may decide.`);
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
  const brain = new Brain({ seed });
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

// Measure the engine's own top-choice accuracy on the 240 held-out wording
// questions (paraphrase, reordered, misspelling) after seeing only the base
// wording of each fact. This never teaches the evaluated wordings.
export function measureHeldOutWording({ seed = 1337, brainSeed = 7 } = {}) {
  const clone = value => JSON.parse(JSON.stringify(value));
  const corpus = loadCorpus();
  const brain = new Brain({ seed });
  for (const fact of corpus.facts) {
    const base = fact.questions.find(q => q.kind === 'base');
    brain.teach({ input: base.text, replyText: fact.answer });
  }
  const snapshot = clone(brain.snapshot());
  const byKind = {};
  let correct = 0, total = 0, directTop = 0, directCorrect = 0;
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
      total++;
      if (ok) correct++;
      const directTier = result.selection?.engine?.directTier || null;
      if (['exact', 'near', 'reworded'].includes(directTier)) { directTop++; if (ok) directCorrect++; }
      byKind[q.kind] = byKind[q.kind] || { total: 0, correct: 0 };
      byKind[q.kind].total++;
      if (ok) byKind[q.kind].correct++;
    }
  }
  return { total, correct, accuracy: +(correct / Math.max(1, total)).toFixed(4), directTop, directCorrect, byKind };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  let jsonPath = null;
  let outPath = null;
  let calibrate = false;
  let heldout = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') jsonPath = args[++i];
    else if (args[i] === '--out') outPath = args[++i];
    else if (args[i] === '--calibrate') calibrate = true;
    else if (args[i] === '--heldout') heldout = true;
    else throw new Error('unknown argument: ' + args[i]);
  }
  if (heldout) {
    const measured = measureHeldOutWording();
    console.log(JSON.stringify(measured, null, 2));
    if (jsonPath) writeFileSync(jsonPath, JSON.stringify({ generatedAt: new Date().toISOString(), ...measured }, null, 2));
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
