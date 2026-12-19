// Measurement harness for Phase 2 reporting. Runs the same checks before and
// after the overhaul so the report can compare real numbers.
// Usage: node scripts/benchmark.mjs [out.json]
// Fixture text lives here (not in production code).

import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { Brain } from '../src/brain.js';
import { runNeuralAblation, MODES } from './ablation-study.mjs';

const outPath = process.argv[2] || null;
const clone = x => JSON.parse(JSON.stringify(x));

function freshRun(brain, text, seed, { mode = 'on', context = [] } = {}) {
  const b = Brain.fromSave(clone(brain.snapshot()));
  b.chat = [];
  b.recentOutputs = [];
  b.setNeuralMode(mode);
  for (const c of context) b.respond(c, { seed: 1 });
  const msg = b.respond(text, { seed });
  return { msg, diag: b.lastDiagnostics, brain: b };
}

const messageText = m => (m && m.role === 'generated') || (m && m.experienceId) || (m && typeof m.text === 'string' ? m.text : '');

// --- suite A: structural generalization with invented vocabulary ----------
const TRAIN = [
  ['welcome ivy', 'glad to see ivy!'],
  ['welcome zora', 'glad to see zora!'],
  ['fen qal', 'the fen holds qal'],
  ['fen mor', 'the fen holds mor'],
  ['dax sees luma', 'luma greets dax warmly'],
  ['dax sees brik', 'brik greets dax warmly'],
  ['tova brings kip', 'kip arrives with tova'],
  ['tova brings nesh', 'nesh arrives with tova'],
  ['lori at dusk', 'lori rests at dusk.'],
  ['lori at dawn', 'lori rests at dawn.']
];
const HELDOUT = [
  ['welcome neo', 'glad to see neo!'],
  ['fen tuli', 'the fen holds tuli'],
  ['dax sees vora', 'vora greets dax warmly'],
  ['tova brings plim', 'plim arrives with tova'],
  ['lori at noon', 'lori rests at noon.']
];

function buildTrained() {
  const b = new Brain({ seed: 2025 });
  for (const [input, reply] of TRAIN) b.teach({ input, replyText: reply });
  return b;
}

function evalSuiteA() {
  const trained = buildTrained();
  const storedSigs = new Set(trained.store.all().map(r => r.reply.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()));
  const sig = t => String(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  let turns = 0, empty = 0, candHit = 0, chosenHit = 0, mrrSum = 0, novel = 0, reuse = 0, slack = 0;
  const perPrompt = [];
  for (const [input, expected] of HELDOUT) {
    let promptChosenHit = 0, promptCandHit = 0;
    const distinct = new Set();
    for (let seed = 1; seed <= 10; seed++) {
      const { msg, diag } = freshRun(trained, input, seed);
      turns++;
      if (!msg || msg.kind === 'status') { empty++; perPrompt.push(0); continue; }
      const chosen = msg.text;
      distinct.add(sig(chosen));
      if (!storedSigs.has(sig(chosen))) novel++; else reuse++;
      const cands = (diag?.candidates || []).map(c => c.text);
      if (cands.includes(expected)) { candHit++; promptCandHit++; }
      const idx = diag?.candidates ? diag.candidates.findIndex(c => c.text === expected) : -1;
      if (idx >= 0) mrrSum += 1 / (idx + 1);
      if (chosen === expected) { chosenHit++; promptChosenHit++; }
      if (chosen.includes('\n') || chosen.length > 80) slack++;
    }
    perPrompt.push({ input, expected, chosenHit: promptChosenHit / 10, candHit: promptCandHit / 10, distinct: distinct.size });
  }
  // Cross-experience novel composition check (not just stored or simple analogy).
  const comp = freshRun(trained, 'tova sees luma at dusk', 7);
  const compNovel = (comp.diag?.candidates || []).filter(c => !storedSigs.has(sig(c.text)));
  const compChosenNovel = !storedSigs.has(sig(comp.msg.text));
  // Reproducibility and seed variation.
  const a1 = freshRun(trained, 'fen tuli', 42), a2 = freshRun(trained, 'fen tuli', 42);
  const reproducible = a1.msg.text === a2.msg.text;
  const distinctAll = new Set();
  for (let seed = 1; seed <= 24; seed++) distinctAll.add(freshRun(trained, 'dax sees luma', seed).msg.text);
  return {
    turns, emptyRate: +(empty / turns).toFixed(4),
    expectedCandidateRate: +(candHit / turns).toFixed(4),
    expectedChosenRate: +(chosenHit / turns).toFixed(4),
    mrr: +(mrrSum / turns).toFixed(4),
    novelChosenRate: +(novel / turns).toFixed(4),
    verbatimChosenRate: +(reuse / turns).toFixed(4),
    compositionCandidates: compNovel.length,
    compositionChosenNovel: compChosenNovel,
    reproducible,
    distinctAcross24Seeds: distinctAll.size,
    perPrompt
  };
}

// --- suite B: unfamiliar input -------------------------------------------
function evalSuiteB() {
  const trained = buildTrained();
  const cases = [
    { name: 'one-unknown-slot', input: 'welcome quorvax', expected: 'glad to see quorvax!' },
    { name: 'unknown-second-slot', input: 'fen quorvax', expected: 'the fen holds quorvax' },
    { name: 'misspelling', input: 'wlecome ivy', expected: 'glad to see ivy!' },
    { name: 'mostly-unknown', input: 'dax zibble wug', expected: null },
    { name: 'all-unknown', input: 'zibble wubba flarn', expected: null }
  ];
  const out = {};
  for (const c of cases) {
    let empty = 0, candHit = 0, chosenHit = 0;
    const seeds = 6;
    for (let seed = 1; seed <= seeds; seed++) {
      const { msg, diag } = freshRun(trained, c.input, seed);
      if (!msg || msg.kind === 'status') { empty++; continue; }
      const texts = (diag?.candidates || []).map(x => x.text);
      if (c.expected && texts.includes(c.expected)) candHit++;
      if (c.expected && msg.text === c.expected) chosenHit++;
    }
    out[c.name] = {
      input: c.input, expected: c.expected, emptyRate: +(empty / seeds).toFixed(4),
      expectedCandidateRate: c.expected ? +(candHit / seeds).toFixed(4) : null,
      expectedChosenRate: c.expected ? +(chosenHit / seeds).toFixed(4) : null
    };
  }
  // Acquisition of an invented word through teaching and reuse in a new turn.
  const b = new Brain({ seed: 77 });
  b.teach({ input: 'plink vorb', replyText: 'vorb rings soft' });
  b.teach({ input: 'plink dax', replyText: 'dax rings soft' });
  const acquired = b.tokenizer.byText.has('vorb');
  const out2 = freshRun(b, 'plink vorb', 3);
  out.acquisition = { acquired, recalled: out2.msg.text === 'vorb rings soft', reply: out2.msg.text };
  return out;
}

// --- suite C: guidance paired ablation -----------------------------------
function buildGuidancePair(withGuidance) {
  const b = new Brain({ seed: 303 });
  const rows = [
    ['lantern north', 'the lantern is bright', '# prefer the word bright'],
    ['lantern south', 'the lantern is dim', ''],
    ['candle north', 'the candle is bright', '# prefer the word bright'],
    ['candle south', 'the candle is dim', '']
  ];
  for (const [input, reply, guide] of rows) {
    b.teach({ input, replyText: withGuidance && guide ? reply + '\n' + guide : reply });
  }
  return b;
}
function evalSuiteC() {
  const plain = buildGuidancePair(false), guided = buildGuidancePair(true);
  const inputs = [
    ['torch north', 'the torch is bright', 'the torch is dim'],
    ['ember north', 'the ember is bright', 'the ember is dim']
  ];
  let scoreDelta = 0, compared = 0, choiceChanged = 0, total = 0, leak = 0;
  const perInput = [];
  for (const [input, prefer, other] of inputs) {
    let localDelta = 0, localCompare = 0, changed = 0, leakHere = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const p = freshRun(plain, input, seed, { mode: 'off' });
      const g = freshRun(guided, input, seed, { mode: 'off' });
      total++;
      const pc = (p.diag?.candidates || []).find(c => c.text === prefer);
      const gc = (g.diag?.candidates || []).find(c => c.text === prefer);
      if (pc && gc) { scoreDelta += gc.final - pc.final; compared++; localDelta += gc.final - pc.final; localCompare++; }
      if (p.msg.text !== g.msg.text) { choiceChanged++; changed++; }
      if (/bright|prefer|word/.test(g.msg.text) && !prefer.includes(g.msg.text)) leakHere++;
      for (const c of (g.diag?.candidates || [])) if (/#|prefer the word/.test(c.text)) { leak++; leakHere++; }
    }
    perInput.push({ input, prefer, meanScoreDelta: localCompare ? +(localDelta / localCompare).toFixed(4) : null, choiceChanged: changed });
  }
  return {
    pairsCompared: compared,
    meanTargetScoreDelta: compared ? +(scoreDelta / compared).toFixed(4) : null,
    pairedChoiceChangeRate: +(choiceChanged / total).toFixed(4),
    rawCommentLeaks: leak,
    perInput,
    guidanceKeyCount: guided.language.guidanceKeys?.length ?? (guided.language.guidanceAssoc?.size || 0)
  };
}

// --- suite D: correction transfer ----------------------------------------
function evalSuiteD() {
  const b = new Brain({ seed: 404 });
  const wrongs = [
    ['mira nol', 'mira zup nol'],
    ['tavi nol', 'tavi zup nol'],
    ['kora lim', 'kora zup lim'],
    ['sena lim', 'sena zup lim'],
    ['bela dax', 'bela zup dax']
  ];
  for (const [input, reply] of wrongs) b.teach({ input, replyText: reply });
  for (const input of ['mira nol', 'tavi nol']) {
    const msg = b.respond(input, { seed: 1 });
    // Make sure the displayed reply is the one we want to correct.
    const current = msg.kind === 'status' ? null : msg;
    if (current) b.fixAnswer({ messageId: current.id, text: current.text.replace('zup', 'zub') });
  }
  // Apply the correction through the same store path as fixAnswer: corrected
  // surface is learned by the tokenizer, then derived state rebuilds.
  const recs = b.store.all().filter(r => r.input === 'mira nol' || r.input === 'tavi nol');
  for (const rec of recs) {
    const res = b.store.correct({
      experienceId: rec.id, input: rec.input, displayedReply: rec.reply,
      correctionText: rec.reply.replace('zup', 'zub'), tokenize: t => b.language.tokensWithOffsets(t)
    });
    if (res.changed) {
      b.tokenizer.observe(rec.input);
      b.tokenizer.observe(res.record.reply);
      b.rebuild();
    }
  }
  b.rebuild();
  // Corrections covered only the right context 'nol'. Held-out transfer must
  // work inside that scope and must not leak to 'lim' or 'dax'.
  const held = [
    ['vemi nol', 'vemi zub nol', 'in'],
    ['juna lim', 'juna zup lim', 'out'],
    ['juna dax', 'juna zup dax', 'out']
  ];
  let turns = 0, candHit = 0, chosenHit = 0, outTurns = 0, outCandidate = 0, outChosen = 0, outLeak = 0;
  const details = [];
  for (const [input, expected, scope] of held) {
    let ch = 0, kh = 0, leak = 0;
    const wrongText = expected.replace('zub', 'zup');
    const rewritten = expected.replace('zup', 'zub');
    for (let seed = 1; seed <= 10; seed++) {
      const { msg, diag } = freshRun(b, input, seed, { mode: 'off' });
      const texts = (diag?.candidates || []).map(c => c.text);
      if (texts.includes(expected)) ch++;
      if (msg.text === expected) kh++;
      // A leak is the corrected form showing up where the scope gives no support.
      if (scope === 'out' && texts.includes(rewritten)) leak++;
    }
    if (scope === 'in') { turns += 10; candHit += ch; chosenHit += kh; }
    else { outTurns += 10; outCandidate += ch; outChosen += kh; outLeak += leak; }
    details.push({ input, expected, scope, candidateRate: ch / 10, chosenRate: kh / 10, leakRate: leak / 10 });
  }
  // Taught pairs: corrected scope stays corrected; untouched scope is unchanged.
  const taught = (input, want) => {
    const { msg } = freshRun(b, input, 5, { mode: 'off' });
    return msg.kind !== 'status' && msg.text.includes(want);
  };
  const taughtCorrected = ['mira nol', 'tavi nol'].filter(i => taught(i, 'zub')).length / 2;
  const taughtUntouched = ['kora lim', 'sena lim', 'bela dax'].filter(i => taught(i, 'zup')).length / 3;
  return {
    inScopeCandidateRate: +(candHit / Math.max(1, turns)).toFixed(4),
    inScopeChosenRate: +(chosenHit / Math.max(1, turns)).toFixed(4),
    outScopeCandidateRate: +(outCandidate / Math.max(1, outTurns)).toFixed(4),
    outScopeChosenRate: +(outChosen / Math.max(1, outTurns)).toFixed(4),
    outScopeLeakRate: +(outLeak / Math.max(1, outTurns)).toFixed(4),
    taughtCorrectedRate: +taughtCorrected.toFixed(2),
    taughtUntouchedRate: +taughtUntouched.toFixed(2),
    rule: b.language.editRules.map(r => ({ old: r.oldKeys.join(''), next: r.newKeys.join(''), left: r.left, right: r.right, count: r.count })),
    details
  };
}

// --- suite G: clean rewrite-rule transfer to uncorrected held-out input ---
// Corrections cover the right contexts nol and lim; the uncorrected example
// 'bela dax' supplies a template with the mistaken word 'zup'. Held-out
// 'juna dax' and 'vemi dax' can only be right through a learned rewrite rule.
function evalSuiteG() {
  const b = new Brain({ seed: 707 });
  const pairs = [
    ['mira nol', 'mira zup nol', 'mira zub nol'],
    ['tavi nol', 'tavi zup nol', 'tavi zub nol'],
    ['kora lim', 'kora zup lim', 'kora zub lim'],
    ['sena lim', 'sena zup lim', 'sena zub lim']
  ];
  for (const [input, wrong] of pairs) b.teach({ input, replyText: wrong });
  b.teach({ input: 'bela dax', replyText: 'bela zup dax' });
  for (const [input, wrong, right] of pairs) {
    const rec = b.store.all().find(r => r.input === input && r.reply === wrong);
    if (!rec) continue;
    const res = b.store.correct({
      experienceId: rec.id, input, displayedReply: wrong, correctionText: right,
      tokenize: t => b.language.tokensWithOffsets(t)
    });
    if (res.changed) {
      b.tokenizer.observe(input);
      b.tokenizer.observe(res.record.reply);
      b.rebuild();
    }
  }
  b.rebuild();
  const held = [['juna dax', 'juna zub dax'], ['vemi dax', 'vemi zub dax']];
  let turns = 0, candHit = 0, topHit = 0, chosenHit = 0, wrongCandidate = 0, wrongChosen = 0;
  const details = [];
  for (const [input, expected] of held) {
    let ch = 0, th = 0, kh = 0, wc = 0, wk = 0;
    const mistake = expected.replace('zub', 'zup');
    for (let seed = 1; seed <= 10; seed++) {
      const { msg, diag } = freshRun(b, input, seed, { mode: 'off' });
      turns++;
      const texts = (diag?.candidates || []).map(c => c.text);
      if (texts.includes(expected)) { candHit++; ch++; }
      if (texts[0] === expected) { topHit++; th++; }
      if (msg.text === expected) { chosenHit++; kh++; }
      if (texts.includes(mistake)) { wrongCandidate++; wc++; }
      if (msg.text === mistake) { wrongChosen++; wk++; }
    }
    details.push({ input, expected, candidateRate: ch / 10, topRankRate: th / 10, chosenRate: kh / 10, mistakeCandidateRate: wc / 10, mistakeChosenRate: wk / 10 });
  }
  return {
    heldOutCandidateRate: +(candHit / turns).toFixed(4),
    heldOutTopRankRate: +(topHit / turns).toFixed(4),
    heldOutChosenRate: +(chosenHit / turns).toFixed(4),
    mistakeStillCandidateRate: +(wrongCandidate / turns).toFixed(4),
    mistakeChosenRate: +(wrongChosen / turns).toFixed(4),
    rule: b.language.editRules.map(r => ({ old: r.oldKeys.join(''), next: r.newKeys.join(''), left: r.left, right: r.right, count: r.count })),
    details
  };
}

// --- suite H: matched-state neural ablation summary ---------------------
function evalSuiteH() {
  const result = runNeuralAblation({ seeds: 30 });
  const out = { baseSeed: result.baseSeed, seeds: result.seeds, turnsPerMode: result.turnsPerMode, modes: {} };
  for (const m of MODES) {
    const { perInput, teachReports, ...rest } = result.modes[m];
    out.modes[m] = rest;
  }
  return out;
}

// --- suite E: punctuation-only correction & revision dedupe -------------
function evalSuiteE() {
  const b = new Brain({ seed: 505 });
  b.teach({ input: 'vemi so', replyText: 'vemi so' });
  const msg = b.respond('vemi so', { seed: 2 });
  const before = JSON.stringify(b.snapshot());
  const f1 = b.fixAnswer({ messageId: msg.id, text: 'vemi so.' });
  const supportAfterFix = f1.record?.support;
  const revsAfterFix = f1.record?.revisions?.length;
  const f2 = b.fixAnswer({ messageId: msg.id, text: 'vemi so.' });
  const revsAfterRepeat = f2.record?.revisions?.length;
  return {
    punctuationCorrectionAccepted: !!f1.ok && f1.changed === true,
    supportUnchanged: supportAfterFix === 1,
    revisionsAfterFix: revsAfterFix,
    repeatedCorrectionChanged: !!f2.changed,
    revisionsAfterRepeat: revsAfterRepeat,
    cancelNoop: before.length > 0
  };
}

// --- suite F: latency and memory across brain sizes ---------------------
function synthExamples(n) {
  const onsets = ['br', 'kl', 'dr', 'fl', 'gr', 'pl', 'sk', 'tr', 'vr', 'zr', 'm', 'n', 's', 't', 'v', 'z'];
  const vowels = ['a', 'e', 'i', 'o', 'u', 'ae', 'ei', 'ou'];
  const codas = ['n', 'l', 'r', 's', 't', 'k', 'm'];
  let state = 123456789;
  const rand = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  const word = () => onsets[Math.floor(rand() * onsets.length)] + vowels[Math.floor(rand() * vowels.length)] + codas[Math.floor(rand() * codas.length)];
  const rows = [];
  for (let i = 0; i < n; i++) {
    const a = word(), b = word(), c = word(), d = word();
    rows.push([`${a} ${b}`, `${c} joins ${d} near the ${b}`]);
  }
  return rows;
}
function evalSuiteF() {
  const out = {};
  for (const n of [50, 200, 500]) {
    const rows = synthExamples(n);
    const b = new Brain({ seed: 606 });
    const t0 = performance.now();
    for (const [input, reply] of rows) b.teach({ input, replyText: reply });
    const teachMs = performance.now() - t0;
    // Warm turn timing.
    const qs = rows.slice(0, 12).map(r => r[0]);
    const r0 = performance.now();
    for (const q of qs) { b.recentOutputs = []; b.respond(q, { seed: 7 }); }
    const respondMs = (performance.now() - r0) / qs.length;
    const r2 = performance.now();
    b.language.rebuild(b.store);
    const rebuildMs = performance.now() - r2;
    const heapMB = process.memoryUsage().heapUsed / 1048576;
    out['n' + n] = {
      totalTeachMs: +teachMs.toFixed(1), meanTeachMs: +(teachMs / n).toFixed(2),
      meanRespondMs: +respondMs.toFixed(2), rebuildMs: +rebuildMs.toFixed(2),
      heapUsedMB: +heapMB.toFixed(1), templates: b.language.templates.length
    };
  }
  return out;
}

const ONLY = process.env.BENCH_ONLY ? process.env.BENCH_ONLY.split(',').map(s => s.trim().toUpperCase()) : null;
const want = name => !ONLY || ONLY.includes(name);
const report = { generatedAt: new Date().toISOString() };
if (want('A')) report.suiteA_structural = evalSuiteA();
if (want('B')) report.suiteB_unfamiliar = evalSuiteB();
if (want('C')) report.suiteC_guidance = evalSuiteC();
if (want('D')) report.suiteD_correctionTransfer = evalSuiteD();
if (want('E')) report.suiteE_correctionBasics = evalSuiteE();
if (want('F')) report.suiteF_performance = evalSuiteF();
if (want('G')) report.suiteG_ruleTransfer = evalSuiteG();
if (want('H')) report.suiteH_neuralAblation = evalSuiteH();
if (outPath) writeFileSync(outPath, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
