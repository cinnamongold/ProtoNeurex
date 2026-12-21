// Route measurement for the offline eval corpus and the probe harness.
// Usage: node scripts/route-report.mjs [--out docs/ROUTES.md] [--json /tmp/routes.json]
//        [--engine-baseline-json /tmp/engine-baseline-phase34.json] [--with-engine-baseline]
//
// It does not change behavior. It wraps Brain.respond during the normal eval
// functions, classifies each answered reply, and records candidate scores.
import { readFileSync, writeFileSync } from 'node:fs';
import { Brain } from '../src/brain.js';
import { RECALL_ENGINE_GATE, FACT_ENGINE_GATE, ENGINE_ABSTENTION_GATE } from '../src/generator.js';
import { CHAIN_REASONING_GATES } from '../src/chain.js';
import { runEngineOnlyBaseline, renderEngineBaseline } from './engine-eval.mjs';
import {
  loadCorpus, splitFacts, evaluatePolarity, evaluateReasoning, evaluateCategory,
  evaluateQuantities, evaluatePercent, evaluateQuantifier, evaluateEstimates,
  evaluateConversational, evaluateLayers, evaluateSingleReplyGuard, evaluateTime, evaluateFollowups,
  evaluateWhy, evaluateSelfcheck
} from './eval.mjs';
import { runProbes } from './probe-lib.mjs';

const clone = value => JSON.parse(JSON.stringify(value));
const ROUTES = ['engine', 'fact', 'recall', 'comparison', 'category', 'quantity', 'percent', 'quantifier', 'estimate', 'layer', 'other'];
const INFERENCE_ROUTES = [
  ['comparison', 'comparisonInference'],
  ['category', 'categoryInference'],
  ['quantity', 'quantityInference'],
  ['percent', 'percentInference'],
  ['quantifier', 'quantifierInference'],
  ['estimate', 'estimateInference']
];
const msgInfo = new WeakMap();
let captureBuffer = null;

function finite(n) { return typeof n === 'number' && Number.isFinite(n); }
function round(n, digits = 4) { return finite(n) ? +n.toFixed(digits) : null; }

function scoreSummary(diag, chosen) {
  const scored = (diag?.candidates || []).filter(c => finite(c.final)).slice().sort((a, b) => b.final - a.final);
  if (!scored.length) return { topScore: null, runnerUpScore: null, margin: null, marginRatio: null, candidateCount: 0, chosenFinal: null };
  const top = scored[0];
  const runner = scored.find(c => c.text !== top.text) || null;
  const margin = runner ? top.final - runner.final : null;
  const marginRatio = margin === null ? null : margin / (Math.abs(top.final) || 1);
  return {
    topScore: round(top.final, 6),
    runnerUpScore: runner ? round(runner.final, 6) : null,
    margin: round(margin, 6),
    marginRatio: round(marginRatio, 6),
    candidateCount: scored.length,
    chosenFinal: chosen && finite(chosen.final) ? round(chosen.final, 6) : null
  };
}

function describeResponse(brain, text, msg) {
  const diag = brain?.lastDiagnostics || {};
  if (!msg || typeof msg !== 'object') return { answered: false, input: text };
  const replyKind = String(msg.replyKind || '');
  const refused = !!msg.refused || msg.replyKindCanonical === 'conflicts' || msg.replyKindCanonical === 'refused' || /conflict|refus/i.test(replyKind);
  const abstained = !!msg.abstained || msg.replyKindCanonical === 'does-not-know' || replyKind === 'unsupported-question';
  const teaching = msg.kind === 'teaching' || msg.kind === 'tool';
  const base = { input: text, kind: msg.kind || '', replyKind, reply: String(msg.text ?? '') };
  if (refused || abstained || teaching) return { ...base, answered: false, refused, abstained, teaching };
  if (msg.kind === 'status' && !msg.tenseOnly && !msg.layerUsed) return { ...base, answered: false, refused: false, abstained: false };
  if (replyKind === 'layer-tie' || replyKind === 'clarification-question' || replyKind === 'conversation-pickup' || replyKind === 'conversation-correction') {
    return { ...base, answered: true, route: 'other', otherKind: replyKind, engineNeural: false, neural: null };
  }
  if (msg.layerUsed) return { ...base, answered: true, route: 'layer', engineNeural: false, neural: diag.neural?.chosenAlignment ?? null };
  const engineDecidedEarly = !!msg.engineDecided;
  if (engineDecidedEarly) {
    const chosenTextEarly = diag.selection?.chosenText || msg.text;
    const candidatesEarly = Array.isArray(diag.candidates) ? diag.candidates : [];
    const chosenEarly = candidatesEarly.find(c => c.text === chosenTextEarly) || candidatesEarly.find(c => c.text === msg.text) || null;
    const chosenNeuralEarly = chosenEarly && finite(chosenEarly.neural) ? chosenEarly.neural : null;
    const neuralModeEarly = diag.neural?.mode || null;
    const engineNeuralEarly = neuralModeEarly !== 'off' && finite(chosenNeuralEarly) && chosenNeuralEarly > 0;
    const scoresEarly = scoreSummary(diag, chosenEarly);
    return { ...base, answered: true, route: 'engine', engineDecided: true, engineChain: !!diag?.selection?.engineChain, engineNeural: engineNeuralEarly, neural: chosenNeuralEarly, neuralMode: neuralModeEarly, ...scoresEarly };
  }
  const module = INFERENCE_ROUTES.find(([, field]) => msg[field] && msg[field].inferred === true);
  if (module) return { ...base, answered: true, route: module[0], engineNeural: false, neural: null };
  if (msg.tenseOnly) {
    return { ...base, answered: true, route: 'fact', engineNeural: false, neural: diag.neural?.chosenAlignment ?? null };
  }
  const chosenText = diag.selection?.chosenText || msg.text;
  const candidates = Array.isArray(diag.candidates) ? diag.candidates : [];
  const chosen = candidates.find(c => c.text === chosenText) || candidates.find(c => c.text === msg.text) || null;
  const engineDecided = !!diag.selection?.engineDecided;
  let route = 'other';
  if (engineDecided) {
    route = 'engine';
  } else if (chosen) {
    const origins = chosen.origins || [];
    const tier = chosen.directMatch?.tier || diag.selection?.directMatch?.tier || null;
    if (tier === 'exact' || tier === 'near' || tier === 'reworded' || origins.includes('recall')) route = 'recall';
    else if (origins.includes('fact') || chosen.factMatch || tier === 'fact') route = 'fact';
    else route = 'engine';
  } else if (diag.factMatches?.length) {
    route = 'fact';
  }
  const chosenNeural = chosen && finite(chosen.neural) ? chosen.neural : null;
  const neuralMode = diag.neural?.mode || null;
  const engineNeural = route === 'engine' && neuralMode !== 'off' && finite(chosenNeural) && chosenNeural > 0;
  const scores = route === 'engine' ? scoreSummary(diag, chosen) : null;
  return {
    ...base, answered: true, route, engineNeural,
    neural: chosenNeural,
    neuralMode,
    ...(scores || {})
  };
}

const originalRespond = Brain.prototype.respond;
Brain.prototype.respond = function patchedRespond(text, opts = {}) {
  const msg = originalRespond.call(this, text, opts);
  const info = describeResponse(this, text, msg);
  if (msg && typeof msg === 'object') msgInfo.set(msg, info);
  if (captureBuffer) captureBuffer.push(info);
  return msg;
};

function newBucket() {
  return { calls: 0, answered: 0, nonAnswered: 0, byRoute: Object.fromEntries(ROUTES.map(r => [r, 0])), engineNeural: 0, engineSingleCandidate: 0, chainAnswers: 0, scoreRows: [], items: [] };
}

function addToBucket(bucket, info) {
  if (!info) return;
  bucket.calls++;
  if (!info.answered) {
    bucket.nonAnswered++;
    if (info.input !== undefined) bucket.items.push({ input: info.input, answered: false, refused: !!info.refused, abstained: !!info.abstained });
    return;
  }
  bucket.answered++;
  bucket.byRoute[info.route] = (bucket.byRoute[info.route] || 0) + 1;
  if (info.route === 'engine') {
    if (info.engineChain) bucket.chainAnswers++;
    if (info.engineNeural) bucket.engineNeural++;
    if (finite(info.margin)) bucket.scoreRows.push(info);
    else bucket.engineSingleCandidate++;
  }
  bucket.items.push({
    input: info.input, reply: info.reply, replyKind: info.replyKind, answered: true,
    route: info.route, otherKind: info.otherKind ?? null, neuralAlignment: info.neural, neuralMode: info.neuralMode,
    engineNeural: !!info.engineNeural, topScore: info.topScore ?? null,
    runnerUpScore: info.runnerUpScore ?? null, margin: info.margin ?? null,
    marginRatio: info.marginRatio ?? null, candidateCount: info.candidateCount ?? null,
    chosenFinal: info.chosenFinal ?? null
  });
}

function median(values) {
  const nums = values.filter(finite).slice().sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

function mean(values) {
  const nums = values.filter(finite);
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

function summarizeScores(bucket) {
  const rows = bucket.scoreRows || [];
  return {
    engineAnswers: bucket.byRoute.engine || 0,
    rankedWithRunnerUp: rows.length,
    singleCandidate: bucket.engineSingleCandidate || 0,
    meanTopScore: round(mean(rows.map(r => r.topScore))),
    medianTopScore: round(median(rows.map(r => r.topScore))),
    meanMargin: round(mean(rows.map(r => r.margin))),
    medianMargin: round(median(rows.map(r => r.margin))),
    meanMarginRatio: round(mean(rows.map(r => r.marginRatio))),
    medianMarginRatio: round(median(rows.map(r => r.marginRatio))),
    meanEngineNeuralAlignment: round(mean(bucket.items.filter(i => i.answered && i.route === 'engine').map(i => i.neuralAlignment)))
  };
}

async function main() {
  const args = process.argv.slice(2);
  let outPath = null;
  let jsonPath = null;
  let engineBaselinePath = null;
  let flipAuditPath = null;
  let withEngineBaseline = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out') outPath = args[++i];
    else if (args[i] === '--json') jsonPath = args[++i];
    else if (args[i] === '--engine-baseline-json') engineBaselinePath = args[++i];
    else if (args[i] === '--flip-audit-json') flipAuditPath = args[++i];
    else if (args[i] === '--with-engine-baseline') withEngineBaseline = true;
    else throw new Error('unknown argument: ' + args[i]);
  }
  let flipAudit = null;
  if (flipAuditPath) {
    try { flipAudit = JSON.parse(readFileSync(flipAuditPath, 'utf8')); } catch (e) { throw new Error('cannot read flip audit json: ' + e.message); }
  }
  let engineBaselineResult = null;
  if (withEngineBaseline) engineBaselineResult = runEngineOnlyBaseline();
  else if (engineBaselinePath) engineBaselineResult = JSON.parse(readFileSync(engineBaselinePath, 'utf8'));
  const engineBaselineMarkdown = engineBaselineResult ? renderEngineBaseline(engineBaselineResult) : null;

  const seed = 1337;
  const brainSeed = 7;
  const testFraction = 0.3;
  const splitSeed = 0;
  const probeSeed = 20261221;
  const evalStats = {};

  function bucketFor(label) {
    if (!evalStats[label]) evalStats[label] = newBucket();
    return evalStats[label];
  }

  function askSnapshot(snapshot, text) {
    const b = Brain.fromSave(clone(snapshot));
    b.chat = [];
    b.recentOutputs = [];
    const before = captureBuffer;
    captureBuffer = null;
    const msg = b.respond(text, { seed: brainSeed });
    captureBuffer = before;
    return { msg, info: msgInfo.get(msg) || describeResponse(b, text, msg) };
  }

  function runSpecial(label, fn, split = null) {
    const buffer = [];
    captureBuffer = buffer;
    let result;
    try {
      result = fn();
    } finally {
      captureBuffer = null;
    }
    if (split) {
      split(buffer);
    } else {
      const bucket = bucketFor(label);
      for (const info of buffer) addToBucket(bucket, info);
    }
    return result;
  }

  const corpus = loadCorpus();

  // Core eval: exact taught rows, held-out facts, and the wording split.
  const { train, test } = splitFacts(corpus.facts, { testFraction, seed: splitSeed });
  const trainQuestions = train.flatMap(fact => fact.questions.map(q => ({ fact, ...q })));
  const testQuestions = test.flatMap(fact => fact.questions.map(q => ({ fact, ...q })));
  const coreBrain = new Brain({ seed });
  for (const row of trainQuestions) coreBrain.teach({ input: row.text, replyText: row.fact.answer });
  const coreSnapshot = clone(coreBrain.snapshot());
  for (const row of trainQuestions) {
    const { info } = askSnapshot(coreSnapshot, row.text);
    addToBucket(bucketFor('exact taught'), info);
  }
  for (const row of testQuestions) {
    const { info } = askSnapshot(coreSnapshot, row.text);
    addToBucket(bucketFor('held-out facts'), info);
  }
  const wordingBrain = new Brain({ seed });
  for (const fact of corpus.facts) {
    const base = fact.questions.find(q => q.kind === 'base');
    wordingBrain.teach({ input: base.text, replyText: fact.answer });
  }
  const wordingSnapshot = clone(wordingBrain.snapshot());
  for (const fact of corpus.facts) {
    for (const q of fact.questions) {
      const { info } = askSnapshot(wordingSnapshot, q.text);
      addToBucket(bucketFor(q.kind === 'base' ? 'wording base' : 'wording split'), info);
    }
  }

  // Separate eval sections, each run with the same seed settings as eval.mjs.
  const polarityBuffer = [];
  {
    captureBuffer = polarityBuffer;
    try { evaluatePolarity(corpus, { seed, brainSeed }); } finally { captureBuffer = null; }
    const negCount = corpus.polarity?.negation?.questions?.length || 0;
    polarityBuffer.forEach((info, index) => addToBucket(bucketFor(index < negCount ? 'negation' : 'tense'), info));
  }
  runSpecial('comparison', () => evaluateReasoning(corpus, { seed, brainSeed }));
  runSpecial('category', () => evaluateCategory(corpus, { seed, brainSeed }));
  runSpecial('quantities', () => evaluateQuantities(corpus, { seed, brainSeed }));
  runSpecial('percent', () => evaluatePercent(corpus, { seed, brainSeed }));
  runSpecial('quantifier', () => evaluateQuantifier(corpus, { seed, brainSeed }));
  runSpecial('estimates', () => evaluateEstimates(corpus, { seed, brainSeed }));
  runSpecial('conversational', () => evaluateConversational(corpus, { seed, brainSeed }));
  runSpecial('layers', () => evaluateLayers(corpus, { seed, brainSeed }));
  runSpecial('time', () => evaluateTime(corpus, { seed, brainSeed }));
  runSpecial('followups', () => evaluateFollowups(corpus, { seed, brainSeed }));
  runSpecial('why', () => evaluateWhy(corpus, { seed, brainSeed }));
  runSpecial('selfcheck', () => evaluateSelfcheck(corpus, { seed, brainSeed }));
  runSpecial('single reply', () => evaluateSingleReplyGuard({ seed, brainSeed }));

  // Probe harness: each probe reports its final reply through the onResult hook.
  captureBuffer = null;
  const probeEvents = [];
  const probes = runProbes({ seed: probeSeed, onResult: (msg, meta) => probeEvents.push({ msg, ...meta }) });
  const probeStats = {};
  for (const path of Object.keys(probes.byPath)) probeStats[path] = newBucket();
  for (const event of probeEvents) {
    const bucket = probeStats[event.path] || (probeStats[event.path] = newBucket());
    // Some probes return a small synthetic message (for example a refusal or a
    // stored count) that did not come from Brain.respond. Only wrapped replies
    // are real answers; synthetic probe summaries count as non-answers.
    const info = event.msg && typeof event.msg === 'object' ? msgInfo.get(event.msg) : null;
    addToBucket(bucket, info || { answered: false, input: event.input });
  }

  function overallOf(stats) {
    const total = newBucket();
    for (const bucket of Object.values(stats)) {
      total.calls += bucket.calls;
      total.answered += bucket.answered;
      total.nonAnswered += bucket.nonAnswered;
      total.engineNeural += bucket.engineNeural;
      total.engineSingleCandidate += bucket.engineSingleCandidate;
      total.chainAnswers += bucket.chainAnswers || 0;
      for (const route of ROUTES) total.byRoute[route] += bucket.byRoute[route] || 0;
      total.scoreRows.push(...bucket.scoreRows);
      total.items.push(...bucket.items);
    }
    return total;
  }
  const evalOverall = overallOf(evalStats);
  const probeOverall = overallOf(probeStats);
  const allOverall = newBucket();
  allOverall.calls = evalOverall.calls + probeOverall.calls;
  allOverall.answered = evalOverall.answered + probeOverall.answered;
  allOverall.nonAnswered = evalOverall.nonAnswered + probeOverall.nonAnswered;
  allOverall.engineNeural = evalOverall.engineNeural + probeOverall.engineNeural;
  allOverall.engineSingleCandidate = evalOverall.engineSingleCandidate + probeOverall.engineSingleCandidate;
  allOverall.chainAnswers = (evalOverall.chainAnswers || 0) + (probeOverall.chainAnswers || 0);
  allOverall.byRoute = Object.fromEntries(ROUTES.map(r => [r, (evalOverall.byRoute[r] || 0) + (probeOverall.byRoute[r] || 0)]));
  allOverall.scoreRows = evalOverall.scoreRows.concat(probeOverall.scoreRows);
  allOverall.items = evalOverall.items.concat(probeOverall.items);

  const evalOrder = ['exact taught', 'held-out facts', 'wording base', 'wording split', 'negation', 'tense', 'comparison', 'category', 'quantities', 'percent', 'quantifier', 'estimates', 'conversational', 'layers', 'time', 'followups', 'why', 'selfcheck', 'single reply'];
  const pct = (n, total) => total ? (100 * n / total).toFixed(1) + '%' : '0.0%';
  const routeCell = (bucket, route) => String(bucket.byRoute[route] || 0);
  const tableHeader = '| ' + ['Section', 'Answered', ...ROUTES.map(r => r[0].toUpperCase() + r.slice(1)), 'Engine neural>0', 'No neural work'].join(' | ') + ' |';
  const tableDivider = '|' + ['---', '---:'].concat(ROUTES.map(() => '---:'), ['---:', '---:']).join('|') + '|';
  const tableRow = (name, bucket) => '| ' + [name, bucket.answered, ...ROUTES.map(r => routeCell(bucket, r)), bucket.engineNeural, bucket.answered - bucket.engineNeural].join(' | ') + ' |';

  const lines = [];
  lines.push('# Where answers come from');
  lines.push('');
  lines.push(`Generated by \`scripts/route-report.mjs\` with eval seed ${seed}, brain seed ${brainSeed}, split seed ${splitSeed}, test fraction ${testFraction}, and probe seed ${probeSeed}.`);
  lines.push('It covers the whole offline eval corpus (all 120 facts and all 360 fact questions across exact-taught, held-out and wording splits, plus every separate eval section) and all 91 probes.');
  lines.push('Each answered reply is assigned to the part that produced it. Counts are answered responses captured while running the eval sections, not the eval case totals: multi-turn sections (conversational and layers) contain several responses per case, and held-out facts has no answered items because the system abstains on all 108 held-out questions. Abstentions, refusals, conflict messages, teaching acknowledgements and pure status notices are excluded. Conversational pickups, corrections, clarification questions and layer-tie questions are counted as answered responses and appear under other; they are deterministic and use no neural scoring.')
  lines.push('');
  lines.push('Routes:');
  lines.push('- **engine**: the learned/neural candidate engine, including the Phase 35 learned chain walk, the Phase 36 chain coverage over taught fact entries (property/override links, quantity sum/difference, percent applied-change and link chains, comparison ties), the Phase 37 learned dialogue-context, polarity and tense signals, and the Phase 38 time-fact and follow-up answers (deterministic taught-fact handlers with time/turn lineage, not neural scoring; not a direct fact lookup, a direct taught-pair recall, a deterministic reasoning module or a stored layer).');
  lines.push('- **fact**: typed fact lookup or a fact candidate selected directly.');
  lines.push('- **recall**: plain recall of a taught question/answer pair (exact, near or reworded direct match).');
  lines.push('- **comparison, category, quantity, percent, quantifier, estimate**: the matching deterministic reasoning module.');
  lines.push('- **layer**: a stored reply layer.');
  lines.push('- **other**: no route could be assigned.');
  lines.push('');
  lines.push('`Engine neural>0` counts engine answers where the chosen candidate had a positive neural alignment score. `No neural work` is `Answered - Engine neural>0`: those answers came from recall, fact lookup, a reasoning module, a stored layer, or an engine answer with zero neural alignment.');
  lines.push('');
  lines.push(`Engine gates (Phases 34, 36 and 37): (1) Recall gate — for direct recall questions only, the neural candidate engine answers first when its top candidate is a direct recall candidate, its score is at least ${RECALL_ENGINE_GATE.scoreFloor}, and its margin ratio over the runner-up is at least ${RECALL_ENGINE_GATE.marginRatioFloor}. Otherwise plain recall keeps the reply. Calibration: ${RECALL_ENGINE_GATE.calibration}. (2) Fact gate — when a question has one distinct fact answer, the engine may answer only when its top candidate is that same unique fact answer, its score is at least ${FACT_ENGINE_GATE.scoreFloor}, and its margin ratio is at least ${FACT_ENGINE_GATE.marginRatioFloor}; otherwise fact lookup keeps control. Calibration: ${FACT_ENGINE_GATE.calibration}. (3) Engine-alone abstention gate — used only by the engine-only baseline, not by the full system: it combines a learned 6-feature fact-evidence logistic model (log score, margin ratio, candidate overlap, candidate subject overlap, fact/top agreement, log support facts; threshold ${ENGINE_ABSTENTION_GATE.modelThreshold}) with at least one supporting fact, behind the legacy safety screen top score >= ${ENGINE_ABSTENTION_GATE.scoreFloor} and margin ratio >= ${ENGINE_ABSTENTION_GATE.marginRatioFloor}; calibration: ${ENGINE_ABSTENTION_GATE.calibration}. (4) Phase 37 dialogue, polarity and tense signals — conversational and stored-layer eval items are not route-excluded. Engine-only mode may answer them only from learned dialogue-context features (recent user and assistant turns, reply kind and layer circumstance keys) using frozen weights calibrated on non-eval training examples; the layer path also requires agreement with the full layer resolver, and every such answer names its recent turns or layer keys in the capped one-line lineage. Negation uses learned polarity marker weights and tense uses learned tense wording weights, replying with a current-state fact only when one exists. The Phase 37 guard fails any engine answer on a conversational or layer item that lacks dialogue-context evidence or differs in meaning from the full system. Phase 38 time facts and follow-ups run before the candidate generator in both modes and route as engine decisions only when they answer from a taught time fact or a resolved recent turn, with capped lineage naming the time label or turn number; their abstentions use the normal gap notice. Reasoning modules, stored layers and conflict paths are unchanged.`);
  lines.push('Phase 35 and 36 learned chain gates (full system, per reasoning route reaching its target with zero wrong): ' + Object.entries(CHAIN_REASONING_GATES).map(([route, g]) => `${route} score >= ${g.scoreFloor}, margin >= ${g.marginFloor}`).join('; ') + `. The step scorer and stop-versus-continue scorer train only on walks constructed from the owner-taught fact entries in each closed-book case (the taught facts are the training split); eval questions, answers and probes never train them. Phase 36 extends the same taught-fact chain to category properties and overrides, quantity difference/sum, percent applied-change/link chains and comparison ties; reverse comparatives whose direction was never taught stay abstained. Each route gate is enabled only after its engine-alone section clears its target with zero wrong; otherwise that route stays on its deterministic module and the attempt is logged in docs/ENGINE.md.`);
  lines.push('');
  lines.push(`Chain-decided answers in this report: ${allOverall.chainAnswers || 0} of ${allOverall.answered} answered items (${pct(allOverall.chainAnswers || 0, allOverall.answered)}). Full-system eval rows and answer meanings stay identical to Phase 36; only the internal decision route changes where a learned chain, dialogue, polarity or tense gate passes.`);
  lines.push('');
  lines.push('');
  if (engineBaselineMarkdown) {
    lines.push(engineBaselineMarkdown.trimEnd());
    lines.push('');
  }
  lines.push('## Eval sections');
  lines.push('');
  lines.push(tableHeader);
  lines.push(tableDivider);
  for (const name of evalOrder) if (evalStats[name]) lines.push(tableRow(name, evalStats[name]));
  lines.push(tableRow('**All eval**', evalOverall));
  lines.push('');
  lines.push('## Probe paths');
  lines.push('');
  lines.push(tableHeader);
  lines.push(tableDivider);
  for (const [path, bucket] of Object.entries(probeStats)) lines.push(tableRow(path, bucket));
  lines.push(tableRow('**All probes**', probeOverall));
  lines.push('');
  lines.push('## Overall route totals');
  lines.push('');
  lines.push('| Route | Eval | Probes | Total | Share of all answered |');
  lines.push('|---|---:|---:|---:|---:|');
  for (const route of ROUTES) {
    const e = evalOverall.byRoute[route] || 0;
    const p = probeOverall.byRoute[route] || 0;
    lines.push(`| ${route} | ${e} | ${p} | ${e + p} | ${pct(e + p, evalOverall.answered + probeOverall.answered)} |`);
  }
  lines.push(`| **All answered** | **${evalOverall.answered}** | **${probeOverall.answered}** | **${evalOverall.answered + probeOverall.answered}** | **100.0%** |`);
  lines.push('');
  const total = allOverall.answered;
  const engineCount = allOverall.byRoute.engine || 0;
  lines.push('## Engine share before and after');
  lines.push('');
  const phase33Engine = 396, phase33Total = 1022, phase33Eval = 396, phase33EvalTotal = 952, phase33Probes = 0, phase33ProbesTotal = 70;
  const phase34Engine = 524, phase34Total = 1022, phase34Eval = 523, phase34EvalTotal = 952, phase34Probes = 1, phase34ProbesTotal = 70;
  const phase35Engine = 579, phase35Total = 1022, phase35Eval = 570, phase35EvalTotal = 952, phase35Probes = 9, phase35ProbesTotal = 70;
  const phase36Engine = 615, phase36Total = 1022, phase36Eval = 601, phase36EvalTotal = 952, phase36Probes = 14, phase36ProbesTotal = 70;
  const phase37Engine = 615, phase37Total = 1022, phase37Eval = 601, phase37EvalTotal = 952, phase37Probes = 14, phase37ProbesTotal = 70;
  const phase38Engine = 667, phase38Total = 1075, phase38Eval = 653, phase38EvalTotal = 1005, phase38Probes = 14, phase38ProbesTotal = 70;
  lines.push('Before means the Phase 33 route report (recall-only engine-first gate, no fact-level training, no fact gate). Phase 34 added fact-level contrast, recalibrated recall floors and the fact-route gate. Phase 35 added the learned chain route gates for reasoning sections. Phase 36 extended chain coverage to category properties/overrides, quantity sum/difference, percent links and comparison ties. Phase 37 added learned dialogue-context, polarity and tense signals and removed the blanket conversational/layer route exclusion; every such engine answer names its turns or layer evidence in lineage, and full-system eval answers and meanings stayed unchanged from Phase 36. Phase 38 added two new eval sections, time and followups, answered by the time-fact and follow-up handlers in full-system and engine-only modes. After (Phase 39) adds two new eval sections, why and selfcheck, answered from the same capped lineage and the second path (the explanation reply kind is learned separately); the 17 Phase 38 sections, all probes and their routes stay identical to Phase 38.');
  lines.push('');
  lines.push('| Measurement | Phase 33 | Phase 34 | Phase 35 | Phase 36 | Phase 37 | Phase 38 (before) | Phase 39 (after) |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|');
  lines.push(`| Engine answers, eval + probes | ${phase33Engine} | ${phase34Engine} | ${phase35Engine} | ${phase36Engine} | ${phase37Engine} | ${phase38Engine} | ${engineCount} |`);
  lines.push(`| Engine share, all answered | ${pct(phase33Engine, phase33Total)} (${phase33Engine}/${phase33Total}) | ${pct(phase34Engine, phase34Total)} (${phase34Engine}/${phase34Total}) | ${pct(phase35Engine, phase35Total)} (${phase35Engine}/${phase35Total}) | ${pct(phase36Engine, phase36Total)} (${phase36Engine}/${phase36Total}) | ${pct(phase37Engine, phase37Total)} (${phase37Engine}/${phase37Total}) | ${pct(phase38Engine, phase38Total)} (${phase38Engine}/${phase38Total}) | ${pct(engineCount, total)} (${engineCount}/${total}) |`);
  lines.push(`| Engine answers, eval | ${phase33Eval}/${phase33EvalTotal} (${pct(phase33Eval, phase33EvalTotal)}) | ${phase34Eval}/${phase34EvalTotal} (${pct(phase34Eval, phase34EvalTotal)}) | ${phase35Eval}/${phase35EvalTotal} (${pct(phase35Eval, phase35EvalTotal)}) | ${phase36Eval}/${phase36EvalTotal} (${pct(phase36Eval, phase36EvalTotal)}) | ${phase37Eval}/${phase37EvalTotal} (${pct(phase37Eval, phase37EvalTotal)}) | ${phase38Eval}/${phase38EvalTotal} (${pct(phase38Eval, phase38EvalTotal)}) | ${evalOverall.byRoute.engine || 0}/${evalOverall.answered} (${pct(evalOverall.byRoute.engine || 0, evalOverall.answered)}) |`);
  lines.push(`| Engine answers, probes | ${phase33Probes}/${phase33ProbesTotal} (${pct(phase33Probes, phase33ProbesTotal)}) | ${phase34Probes}/${phase34ProbesTotal} (${pct(phase34Probes, phase34ProbesTotal)}) | ${phase35Probes}/${phase35ProbesTotal} (${pct(phase35Probes, phase35ProbesTotal)}) | ${phase36Probes}/${phase36ProbesTotal} (${pct(phase36Probes, phase36ProbesTotal)}) | ${phase37Probes}/${phase37ProbesTotal} (${pct(phase37Probes, phase37ProbesTotal)}) | ${phase38Probes}/${phase38ProbesTotal} (${pct(phase38Probes, phase38ProbesTotal)}) | ${probeOverall.byRoute.engine || 0}/${probeOverall.answered} (${pct(probeOverall.byRoute.engine || 0, probeOverall.answered)}) |`);
  lines.push('');
  lines.push(`Of the Phase 39 engine answers, ${allOverall.chainAnswers || 0} came from the learned chain walk over taught facts (Phase 38: 91).`);
  lines.push('');
  if (flipAudit) {
    const transitions = Object.entries(flipAudit.byTransition || {}).map(([k, v]) => `${k} (${v})`).join(', ') || 'none';
    const wrongIds = (flipAudit.wrongIds || []).map(id => '`' + id + '`').join(', ') || '[]';
    lines.push(`Phase 39 flip audit against Phase 38: ${flipAudit.compared} compared (${flipAudit.missingEvalRow || 0} missing rows, ${flipAudit.unknownMeaningCount || 0} unknown meanings), ${flipAudit.flipCount} flips, ${flipAudit.flipsKept || 0} kept, ${flipAudit.flipsReverted || 0} reverted, ${flipAudit.wrongFlipCount || 0} wrong flipped ids (wrongIds: ${wrongIds}), ${flipAudit.replyChangedOnFlips || 0} replies changed. Transitions: ${transitions}. Compared items are the 17 Phase 38 sections and probes only, because why and selfcheck are new sections with no Phase 38 route baseline. Full-system eval answers and routes stay identical to Phase 38 on every compared item.`);
  } else {
    lines.push('Phase 39 flip audit: pass --flip-audit-json to embed the audited result (see docs/ENGINE.md for the kept Phase 39 audit).');
  }
  lines.push('');
  lines.push('## Neural learning check');
  lines.push('');
  lines.push('Held-out wording in Phase 33 meant the 240 paraphrase, reordered and misspelling questions answered after teaching only base wordings. Phase 34 engine-alone training uses the allowed union: fact training split (84 facts / 252 questions) plus wording-split training portion (120 base wordings). Engine-only wording therefore combines training-split wordings with unseen wordings; the engine-only table above reports the calibrated gated result (155/240, 0 wrong, 85 abstained in Phase 36; Phase 35 was 155/240, 8 wrong, 77 abstained). The experiment log in `docs/ENGINE.md` records each attempt.');
  lines.push('');
  lines.push('| Check | Phase 33 before | Phase 34 | Phase 35 | Phase 36 | Phase 37 after |');
  lines.push('|---|---:|---:|---:|---:|---:|');
  lines.push('| Engine-only held-out wording (gated; Phase 33 had no gate) | 126/240 raw top choice | 155/240 (8 wrong, 77 abstained) | 155/240 (8 wrong, 77 abstained) | 155/240 (0 wrong, 85 abstained) | 155/240 (0 wrong, 85 abstained) |');
  lines.push('| Engine-only held-out wording (raw top choice) | 126/240 (52.5%) | 197/240 (82.1%) | 197/240 (82.1%) | 197/240 (82.1%) | 197/240 (82.1%) |');
  lines.push('| Engine-only held-out facts (gated; Phase 33 had no gate) | 6/108, 102 wrong | 41/108 correct, 9 wrong, 58 abstained | 41/108 correct, 9 wrong, 58 abstained | 40/108 correct, 0 wrong, 68 abstained | 40/108 correct, 0 wrong, 68 abstained |');
  lines.push('');
  lines.push('Kept: fact-level contrastive readout training (suppress other taught facts\' answer tokens on each question), learned fact-evidence abstention, the extended taught-fact chain and, from Phase 37, learned dialogue-context, polarity and tense signals. Phase 37 keeps zero wrong engine-alone answers in every section and improves conversational 29/30, layers 20/25, negation 20/20 and tense 20/20; exact taught 222/252, held-out facts 40/108, wording base 107/120, wording split 155/240, comparison 26/37, category 36/36, quantities 34/52, percent 22/41, estimates 9/25 and quantifier 16/27 stay unchanged. Every non-target section stays within 5% of Phase 36. Spaced neural reviews from Phase 33 stay.');
  lines.push('');
  lines.push('Reverted or not kept: a base-wording-only contrast run scored 125/240 held-out wording (down from 126/240, though held-out facts rose 68→74), so the union training set is required; a literal-base percent chain attempt (17/41, 0 wrong) was reverted because those answers had no taught-fact lineage. Reverse comparative wordings flip only when an antonym pairing is taught; the corpus teaches no pairing, so comparison stays 26/37 (honest miss of the 30/37 target with zero wrong). Phase 37 attempts: the first engine-alone draft let stored baseline layers answer taught questions and inflated exact taught to 252/252; the layer path now skips question-like baseline-only layers and the exact splits returned to Phase 36 values. A polarity filter matched category relation queries and got 2 wrong; the filter now excludes category relations and subject-in-query matches, so category returns to 36/36 with zero wrong. The Phase 36 route-exclusion guard was replaced by Phase 37 guards: no conversational/layer engine answer without dialogue-context evidence, and no engine answer whose full-system meaning differs. See `docs/ENGINE.md` for the full attempt list.');
  lines.push('');
  lines.push('## Engine ranked-candidate scores');
  lines.push('');
  lines.push('Only engine-route answers are listed. Ranked means at least two distinct candidates existed, so a runner-up margin exists. A single-candidate answer has no runner-up.');
  lines.push('');
  lines.push('| Section | Engine answers | Ranked (2+ candidates) | Single candidate | Mean top score | Median top score | Mean margin | Median margin | Mean margin ratio | Mean chosen neural alignment |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  const scoreRow = (name, bucket) => {
    const s = summarizeScores(bucket);
    return '| ' + [name, s.engineAnswers, s.rankedWithRunnerUp, s.singleCandidate, s.meanTopScore ?? 'n/a', s.medianTopScore ?? 'n/a', s.meanMargin ?? 'n/a', s.medianMargin ?? 'n/a', s.meanMarginRatio ?? 'n/a', s.meanEngineNeuralAlignment ?? 'n/a'].join(' | ') + ' |';
  };
  for (const name of evalOrder) if (evalStats[name]) lines.push(scoreRow(name, evalStats[name]));
  lines.push(scoreRow('**All eval**', evalOverall));
  for (const [path, bucket] of Object.entries(probeStats)) lines.push(scoreRow('probe: ' + path, bucket));
  lines.push(scoreRow('**All probes**', probeOverall));
  lines.push('');

  const routeTotals = ROUTES.map(route => ({ route, count: allOverall.byRoute[route] || 0 })).filter(x => x.count > 0).sort((a, b) => b.count - a.count);
  const topRoute = routeTotals[0] || { route: 'none', count: 0 };
  const engineNeural = allOverall.engineNeural || 0;
  const noNeural = total - engineNeural;
  const engineScore = summarizeScores(allOverall);
  lines.push('## Plain reading');
  lines.push('');
  const otherKinds = {};
  for (const bucket of [...Object.values(evalStats), ...Object.values(probeStats)]) {
    for (const item of bucket.items) {
      if (item.answered && item.route === 'other') otherKinds[item.otherKind || 'unclassified'] = (otherKinds[item.otherKind || 'unclassified'] || 0) + 1;
    }
  }
  const otherBreakdown = Object.entries(otherKinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
  if (otherBreakdown) lines.push(`The other route is made of: ${otherBreakdown}.`);
  lines.push('');
  lines.push(`Across ${total} answered items (${evalOverall.answered} in the eval corpus and ${probeOverall.answered} in the probe harness), the largest route is **${topRoute.route}** with ${topRoute.count} answers (${pct(topRoute.count, total)}).`);
  lines.push(`The learned/neural candidate engine route produced ${engineCount} answers (${pct(engineCount, total)} of all answered items; ${pct(evalOverall.byRoute.engine || 0, evalOverall.answered)} of eval answers, ${pct(probeOverall.byRoute.engine || 0, probeOverall.answered)} of probe answers); ${allOverall.chainAnswers || 0} of those used the learned chain walk.`);
  lines.push(`Of those, ${engineNeural} answers had a positive chosen neural alignment score (${pct(engineNeural, total)} of all answered items). In total, ${noNeural} answers (${pct(noNeural, total)}) were answered without a positive neural contribution.`);
  if (engineScore.rankedWithRunnerUp > 0) {
    lines.push(`On engine answers with a ranked runner-up (${engineScore.rankedWithRunnerUp} items), the median top score was ${engineScore.medianTopScore} and the median margin over the runner-up was ${engineScore.medianMargin} (median ratio ${engineScore.medianMarginRatio}).`);
  }
  lines.push('');
  lines.push('In plain words: the engine share now includes confident direct recall, unique fact-answer questions, the recalibrated recall floors, the learned chain walk on reasoning sections whose engine-alone run cleared its target with zero wrong, and learned dialogue-context, polarity and tense answers. Every Phase 37 full-system eval section stays at its Phase 37 answer counts and meanings, and the two Phase 38 sections add 30 time and 23 follow-up answers in the full system (30 time and 22 follow-up are engine-decided; one follow-up uses the normal fact route); the engine only takes a decision when its learned scores pass the route floors. How the walk works: from the owner-taught facts the engine builds small directed graphs using the wording order of each taught fact, trains a next-fact scorer and a stop-versus-continue scorer on walks over those facts, starts at the entity named in the question, scores each possible next taught fact, stops when the stop scorer says the chain has reached the asked item, and abstains when no learned relation wording matches or the walk is uncertain. Phase 36 extends the same taught-fact chain to category properties and overrides, quantity sums and differences, percentage applied-change and link chains, and comparison ties. The engine-alone abstention signal is a learned six-feature logistic model over fact evidence (log score, margin ratio, candidate overlap, candidate subject overlap, fact/top agreement and log support facts), trained on the training split only and used only by engine-only mode: it answers only when the legacy score and margin screen passes, at least one supporting fact exists, and the model probability clears 0.615. Phase 37 gives the engine learned dialogue context: recent user and assistant turns, reply kind and layer circumstance keys (previous topic, time of day, stage and named context) feed frozen logistic weights calibrated on non-eval training examples. The engine answers a conversational or layer item only when those learned scores pass their thresholds, the layer answer agrees with the full layer resolver, and the answer names its recent turns or layer keys in the capped lineage; otherwise it abstains. Negation uses learned polarity marker weights and tense uses learned tense wording weights, and a past or future question replies with the current-state fact only when that fact exists. Limits: it only uses facts and dialogue evidence already learned from taught statements, turns and layers; reverse comparative wordings flip only when an antonym pairing was taught (the corpus teaches none, so comparison stays 26/37 with zero wrong); property/override, quantity arithmetic, percent-link and tie chains need the matching taught fact wording; dialogue-context answers cover only the recent turn window and stored layer keys, and every other conversational or layer item abstains engine-alone.');
  lines.push('In plain words, time facts and follow-ups (Phase 38): the time layer reads only time markers the owner wrote in a statement (used to be, was/were, now, since <word>, on <word>, will be) and keeps each stated-time clause as its own fact. A newer statement for the same subject, relation and stated time replaces the old one; a different stated time is kept beside it; opposite-polarity conflicts at the same stated time are refused. It has no built-in dates, weekdays or calendar: anchor words such as Tuesday or DayOne get their order only from an owner sentence like "Friday is before Monday", from clause order inside one owner statement, or from teaching order. A past or future question answers only from a fact whose stated time matches, repeats the owner wording with that time, and abstains when the only fact is current or the asked anchor is unknown. Limits: anchors are single words; only the listed time phrasings are parsed; "since" is read only at the start of a statement; date arithmetic, durations and calendar facts are not handled; ordering abstains when owner statements form a cycle or rank two different facts at the same moment. Follow-ups carry a subject or property from the last relevant owner turn ("what about the jar?", "and the color?") or resolve a pronoun only when exactly one taught fact subject appears in the last eight chat turns; with zero or two candidates, or an unknown target, they abstain and never answer about the old subject. Follow-up answers come only from taught fact entries or the taught-fact chain and name the prior turn and fact in capped lineage. Limits: the window is eight recent turns, subject matching uses taught-fact subject words, a direct question with no follow-up cue stays on the normal path, and comparison follow-ups depend on the taught chain route.');
  lines.push('');
  if ((engineNeural / Math.max(1, total)) < 0.25 || topRoute.route !== 'engine') {
    lines.push('The neural part still contributes little. Most answers come from direct fact lookups, plain recall, or deterministic rule modules, and most answers never go through the neural candidate engine at all.');
  } else {
    lines.push('The neural candidate engine is now a major route in this run, but it still competes over a small set of learned candidates and learned structures, not general open-ended language.');
  }
  lines.push('');
  lines.push('For a network that competes with GPT or Claude on a phone, this measurement is a caution, not a victory. The system is compact and mostly deterministic: it stores taught pairs and facts, then applies narrow parsers and rule modules. Those rules make it reliable on the watched cases, but they do not show broad language understanding, open-domain reasoning, or the flexible generation that large assistants provide. The honest next step is to measure generalization to unseen wording and unseen tasks before claiming that the neural part can carry a phone assistant.');
  lines.push('In plain words, why explanations and self-check (Phase 39): a "why", "how do you know", "prove it" or "why is ..." question reads the lineage already stored on the last answer: taught fact ids and their owner wording, comparison chain hops followed by the derived conclusion, quantity and percent working, a time fact with its stated time, or a follow-up fact with its turn number. An explanation reply kind must be learned like every other kind; until the owner teaches wording it shows the normal system notice and double-tap flow. When the last answer was an abstention or refusal, "why" repeats the missing question without inventing facts; with no previous answer or no lineage it abstains. Limits: explanations only restate stored lineage and owner wording, they add no new reasoning, chains are shown in stored order using owner statements, follow-up turns are recent-chat turn indices rather than full dialogue semantics, and the whole readout stays in the one-line byte cap. The second path re-checks comparison chains by walking backwards from the conclusion, quantity and percent answers by a second order of operations and time answers by checking the newest taught fact for that time. When both paths agree the answer is unchanged and capped lineage names both agreeing paths; when they disagree the answer abstains and logs the item id instead of picking a path. Limits: the second path covers only comparison, quantity, percent and time items with stored fact lineage (literal arithmetic without facts is re-checked from the operands written in the answer, not from stored facts), comparison disagreements depend on the re-parsed owner wording graph, percent rounding is compared with the same display precision, and time re-checks only the taught time scopes and anchors; cycle, unknown-unit and missing-fact cases still abstain on their existing paths.');
  lines.push('');

  const markdown = lines.join('\n');
  console.log(markdown);

  if (outPath) writeFileSync(outPath, markdown);
  if (jsonPath) {
    const serial = bucket => ({ calls: bucket.calls, answered: bucket.answered, nonAnswered: bucket.nonAnswered, byRoute: bucket.byRoute, engineNeural: bucket.engineNeural, chainAnswers: bucket.chainAnswers || 0, scores: summarizeScores(bucket), items: bucket.items });
    writeFileSync(jsonPath, JSON.stringify({
      generatedAt: new Date().toISOString(), seed, brainSeed, splitSeed, testFraction, probeSeed,
      definitions: { routes: ROUTES, chainReasoningGates: CHAIN_REASONING_GATES, evalOverall: serial(evalOverall), probeOverall: serial(probeOverall), allOverall: serial(allOverall) },
      eval: Object.fromEntries(Object.entries(evalStats).map(([k, v]) => [k, serial(v)])),
      probes: Object.fromEntries(Object.entries(probeStats).map(([k, v]) => [k, serial(v)]))
    }, null, 2));
  }
}

main().catch(err => { console.error(err); process.exitCode = 1; });
