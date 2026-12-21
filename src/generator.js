// Candidate construction, scoring and seeded selection.
// No response text is authored here: every candidate is built from the
// learned vocabulary, learned transitions, learned templates and experiences.

import { BOS_ID, EOS_ID, UNK_ID } from './tokenizer.js';
import { makeRng } from './prng.js';
import { parseTemporalQuery } from './features.js';
import { contentTokens, spellingDistance, isQuestionLike } from './facts.js';
import { STRATEGY_BOUNDS, strategyBucketFor, strategyCandidateFactor } from './strategies.js';
import { adaptiveExploration } from './exploration.js';
import { chemistryCandidateFactor, chemistryTemperatureMultiplier } from './chemistry.js';
import { metacognitiveFailureProfile } from './metacognition.js';
import { selfSupervisedCandidateFactor } from './selfsupervised.js';

// Recall-only engine gate. Calibrated on the training split of the fact corpus
// (splitFacts seed 0: 84 facts, 252 questions), never on the held-out split.
// Thresholds are the 5th percentile of the 241 correct direct-recall engine
// tops, floored (score 6.2, margin ratio 0.32). The top must also be a direct
// recall candidate: on that training split all 241 such tops were correct,
// while all 11 non-direct tops were wrong, including 4 high-scoring ones.
// Recalibrate with scripts/engine-eval.mjs --calibrate after neural changes.
export const RECALL_ENGINE_GATE = Object.freeze({
  scoreFloor: 6.2,
  marginRatioFloor: 0.32,
  calibration: 'train split seed 0: 84 facts / 252 questions; 5th percentile of 241 correct direct-recall tops, floored; direct-recall top requirement: 241/241 correct vs 0/11 non-direct (4 high-scoring non-direct tops were wrong)'
});

// Engine-alone abstention gate. Phase 36 replaces the single threshold rule
// with a learned fact-evidence logistic model fitted on the training split
// only (84 training facts in base wording; 168 other training wordings).
// The legacy score and margin floors stay as a necessary safety screen with
// their low-score / small-margin reasons; the learned model adds candidate
// fact support, subject overlap and wording agreement. Held-out facts,
// held-out wording and probe rows were never used to fit weights or pick the
// threshold. Reproduce with scripts/engine-eval.mjs --calibrate-abstention.
export const ENGINE_ABSTENTION_GATE = Object.freeze({
  scoreFloor: 6.5,
  marginRatioFloor: 0.24,
  model: 'facts-evidence-logistic-v1',
  modelThreshold: 0.615,
  calibration: 'train split seed 0: 84 training facts taught in base wording; 168 other training-fact wordings; learned 6-feature fact-evidence logistic model (logScore, marginRatio, candOverlap, candSubject, agreement, logSupportFacts), threshold 0.615 answers 89 training rows correctly with 0 wrong and abstains on 79; legacy score 6.5 / margin ratio 0.24 kept as a safety screen; held-out rows never consulted'
});

// Fact-route engine gate. A fact lookup with one distinct fact answer stays
// unchanged in text; this gate lets the engine take the decision only when
// its top candidate is that same unique fact candidate and passes the
// training-split floors below. Calibrated on the 84-fact training split only.
export const FACT_ENGINE_GATE = Object.freeze({
  scoreFloor: 8.7,
  marginRatioFloor: 0.59,
  calibration: 'train split seed 0: 84 facts / 252 questions; 52 unique-fact engine tops, 52/52 correct; 5th percentile score 8.73 and margin ratio 0.60, floored to 8.7 and 0.59; fact-route only, engine top must equal the single fact answer'
});

export const GENERATOR_DEFAULTS = Object.freeze({
  neuralGain: 0.6,
  guidanceGain: 0.5,
  maxPenalty: 0.2,
  penaltyWindow: 8,
  selectionPool: 6,
  associationGain: 0.9,
  compositionGain: 0.6,
  abstractionGain: 0.65,
  relationGain: 0.8,
  bindingGain: 1.0,
  senseGain: 2.0,
  phraseGain: 1.0,
  roleGain: 1.0,
  agreementGain: 1.0,
  analogyGain: 1.0,
  multiHopGain: 1.5,
  abstractionMismatchPenalty: 0.6,
  beliefStalePenalty: 0.65,
  beliefConfidenceGain: 0.25,
  sourceReliabilityGain: 0.8,
  sourceNeutral: 0.65,
  entityGain: 1.0,
  wmGain: 0.8,
  consolidationGain: 0.5,
  interferenceGain: 0.8,
  replayGain: 0.25,
  noveltyReusePenalty: 0.45,
  noveltyUncertainty: 0.35,
  calibrationThreshold: 0.35,
  calibrationNoveltyPenalty: 0.35,
  calibrationConflictPenalty: 0.25,
  temporalGain: 0.5,
  temporalStalePenalty: 0.75,
  goalGain: 0.3,
  subgoalGain: 0.4,
  constraintGain: 0.6,
  causalGain: 0.35,
  competitionGain: 0.12,
  refinementPenalty: 0.18,
  refinementMaxRounds: 3,
  refinementMinFactor: 0.45,
  attributionPenalty: 0.18,
  attributionOriginPenalty: 0.10,
  attributionMinFactor: 0.55,
  creditPenalty: 0.15,
  creditMinFactor: 0.55,
  strategyGain: 0.5,
  strategyMinFactor: 0.70,
  strategyMaxFactor: 1.30,
  explorationMinPool: 3,
  explorationMaxPool: 8,
  explorationMinTempMultiplier: 0.55,
  explorationMaxTempMultiplier: 1.75,
  selfSupervisedGain: 0.25,
  selfSupervisedMinFactor: 0.85,
  selfSupervisedMaxFactor: 1.25,
  selectionTemperature: 0.48
});

// Normalized surface signature used for duplicate detection and repetition.
// Keeps letters, numbers, combining marks and pictographs (emoji), so emoji
// replies have a real signature while punctuation-only strings stay empty.
export function signature(text) {
  return String(text ?? '').toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\p{Extended_Pictographic}\u200d\ufe0f]+/gu, ' ')
    .trim();
}

// Bounded word edit similarity used only for near-exact input matching.
function wordSimilarity(a, b) {
  if (a === b) return 1;
  const la = a.length, lb = b.length;
  if (!la || !lb) return 0;
  const maxLen = Math.max(la, lb);
  if (Math.abs(la - lb) / maxLen > 0.25) return 0;
  const prev = new Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= lb; j++) {
      const up = prev[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + cost);
      diag = up;
    }
  }
  return 1 - prev[lb] / maxLen;
}

// General recall matching for learned question/answer pairs. A reworded
// question can change word order or add a polite request word. It must still
// carry the same content words as the taught question; light spelling slips
// count as the same word. A missing word or a competing near tie gives no
// match, so the caller abstains.
const RECALL_FRAMING = new Set(['give', 'tell', 'ask', 'show', 'say']);
function recallTokens(text) {
  return [...new Set(contentTokens(text).filter(t => !RECALL_FRAMING.has(t)))];
}
function recallWordSame(a, b) {
  if (a === b) return true;
  if (a.length < 4 || b.length < 4) return false;
  return spellingDistance(a, b) <= 1;
}
function recallQuestionLike(text) {
  return isQuestionLike(text) || /^(?:give|tell|ask|show|say)\b/i.test(String(text || '').trim());
}
function recallFramingText(text) {
  return (String(text || '').toLowerCase().match(/\b(?:give|tell|ask|show|say)\b/g) || []).sort().join(' ');
}
function rewordedRecallMatch(inputText, language) {
  if (!recallQuestionLike(inputText)) return null;
  const query = recallTokens(inputText);
  if (query.length < 2) return null;
  const queryFraming = recallFramingText(inputText);
  const scored = [];
  for (const doc of (language.docs || [])) {
    const taught = doc.rec?.input;
    if (!taught || !recallQuestionLike(taught)) continue;
    const learned = recallTokens(taught);
    if (learned.length !== query.length) continue;
    const used = new Set();
    let fuzzy = 0;
    let complete = true;
    let orderChanged = false;
    let lastIndex = -1;
    for (const q of query) {
      let exact = -1;
      let close = -1;
      for (let i = 0; i < learned.length; i++) {
        if (used.has(i)) continue;
        if (learned[i] === q) { exact = i; break; }
        if (close < 0 && recallWordSame(q, learned[i])) close = i;
      }
      const pick = exact >= 0 ? exact : close;
      if (pick < 0) { complete = false; break; }
      used.add(pick);
      if (pick !== exact) fuzzy++;
      if (pick < lastIndex) orderChanged = true;
      lastIndex = pick;
    }
    if (!complete || used.size !== learned.length) continue;
    // A spelling slip alone, with the same ask and the same word order, is
    // left to the normal paths so a bare typo does not become a new recall
    // route. A slip inside a reworded or reordered ask can match.
    if (fuzzy > 0 && !orderChanged && queryFraming === recallFramingText(taught)) continue;
    scored.push({ doc, score: 1 - 0.05 * fuzzy });
  }
  if (!scored.length) return null;
  scored.sort((a, b) => b.score - a.score || (b.doc.rec.support || 1) - (a.doc.rec.support || 1) || (a.doc.id < b.doc.id ? -1 : 1));
  const best = scored[0];
  const bestSig = signature(best.doc.rec.reply);
  const rival = scored.find(s => signature(s.doc.rec.reply) !== bestSig);
  if (rival && best.score - rival.score < 0.12) return null;
  return {
    score: best.score,
    docs: scored.filter(s => signature(s.doc.rec.reply) === bestSig && best.score - s.score < 0.12).map(s => s.doc)
  };
}

// Exact or one-word near-exact student input match. Punctuation, spacing and
// case normalize through signature(); one substituted word counts as near when
// the word spelling is close enough to be a likely typo, not a new word.
export function inputMatchTier(queryText, taughtText) {
  const query = signature(queryText).split(' ').filter(Boolean);
  const taught = signature(taughtText).split(' ').filter(Boolean);
  if (!query.length || query.length !== taught.length) return null;
  if (query.join(' ') === taught.join(' ')) return 'exact';
  let differences = 0;
  for (let i = 0; i < query.length; i++) {
    if (query[i] === taught[i]) continue;
    differences++;
    if (differences > 1 || wordSimilarity(query[i], taught[i]) < 0.8) return null;
  }
  return differences === 1 ? 'near' : 'exact';
}

// Bounded, context-sensitive repetition penalty.
// Returns a multiplier in [1 - maxPenalty, 1]. It never reaches zero, so an
// old reply is never permanently banned. Short answers get a smaller penalty.
export function repetitionFactor(sig, recentSignatures = [], options = {}) {
  const { maxPenalty, penaltyWindow, shortExempt } = { ...GENERATOR_DEFAULTS, shortExempt: true, ...options };
  if (!sig) return 1;
  let worst = 0;
  const list = recentSignatures.slice(-penaltyWindow);
  for (let i = list.length - 1, d = 1; i >= 0; i--, d++) {
    if (list[i] !== sig) continue;
    const decay = Math.max(0, 1 - (d - 1) / penaltyWindow);
    worst = Math.max(worst, maxPenalty * decay);
  }
  if (shortExempt && sig.split(' ').length <= 2) worst *= 0.35;
  return Math.max(1 - maxPenalty, 1 - worst);
}

// Feature 31: internal candidate competition. Compares the strongest
// candidates pairwise across generic learned evidence dimensions and lets a
// Condorcet consensus winner replace a higher scalar score only when the gap
// is inside the bounded competition gain and the winner is backed by at
// least two independent non-final evidence dimensions. No reliable output
// (neutral factor) when the pool is single, tied, conflicted or the margin is
// too wide.
const COMPETITION_OFF = Object.freeze({
  mode: 'off', active: false, decisive: false, applied: false, reason: 'feature-off',
  entrants: 0, pairs: 0, winnerIndex: -1, winner: null, top: null,
  votesForWinner: 0, votesForTop: 0, evidenceDimensions: [], marginRatio: null,
  factor: 1, provenance: []
});

function competitionCmp(a, b) {
  const voteA = [], voteB = [];
  const add = (name, delta, eps = 0.02) => {
    if (delta > eps) { voteA.push(name); return 1; }
    if (delta < -eps) { voteB.push(name); return -1; }
    return 0;
  };
  add('constraint', (a.constraintFactor ?? 1) - (b.constraintFactor ?? 1), 0.02);
  add('correction', (a.correction ?? 0) - (b.correction ?? 0), 0.05);
  add('support', Math.log1p(a.experienceIds?.length || 0) - Math.log1p(b.experienceIds?.length || 0), 0.1);
  add('guidance', (a.guidance ?? 0) - (b.guidance ?? 0), 0.08);
  add('association', (a.assoc ?? 0) - (b.assoc ?? 0), 0.05);
  const coh = c => (c.relation ? 1 : 0) + (c.agreement ? 1 : 0) + (c.role ? 1 : 0) + (c.phrase ? 1 : 0) + (c.bindings?.length ? 1 : 0) + (c.indirectBoosted ? 1 : 0) + (c.subgoals?.matched ? 1 : 0) + (c.goal?.applied ? 1 : 0);
  add('coherence', coh(a) - coh(b), 0.5);
  const totalA = voteA.length, totalB = voteB.length;
  if (totalA !== totalB) return totalA > totalB ? { winner: a, voteA, voteB } : { winner: b, voteA, voteB };
  if (a.final !== b.final) return a.final > b.final ? { winner: a, voteA, voteB } : { winner: b, voteA, voteB };
  return { winner: a.text.localeCompare(b.text) <= 0 ? a : b, voteA, voteB };
}

export function runCandidateCompetition(candidates, { gain = 0.12 } = {}) {
  const pool = candidates.filter(c => Number.isFinite(c.final) && c.final > 0)
    .slice().sort((a, b) => b.final - a.final || a.text.localeCompare(b.text)).slice(0, 5);
  if (!pool.length) return { ...COMPETITION_OFF, mode: 'competition', active: true, reason: 'no-supported-candidates', entrants: 0 };
  if (pool.length === 1) return { ...COMPETITION_OFF, mode: 'competition', active: true, reason: 'single-supported-candidate', entrants: 1, winnerIndex: 0 };
  // Unresolved contradictions must stay distinguishable from weak evidence:
  // do not let a pairwise consensus silently settle a flagged genuine conflict.
  if (pool.some(c => c.contradiction && c.contradiction.matched && c.contradiction.status === 'unresolved')) {
    return { ...COMPETITION_OFF, mode: 'competition', active: true, decisive: false, reason: 'unresolved-contradiction', entrants: pool.length, pairs: 0, winnerIndex: -1, top: pool[0].text };
  }
  const wins = new Map(pool.map(c => [c, 0]));
  const comparisons = [];
  let pairs = 0;
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      const r = competitionCmp(pool[i], pool[j]);
      wins.set(r.winner, (wins.get(r.winner) || 0) + 1);
      pairs++;
      comparisons.push({ a: i, b: j, winner: pool.indexOf(r.winner), voteA: r.voteA, voteB: r.voteB });
    }
  }
  const condorcet = pool.filter(c => wins.get(c) === pool.length - 1);
  const top = pool[0];
  if (condorcet.length !== 1) {
    return { ...COMPETITION_OFF, mode: 'competition', active: true, decisive: false, reason: 'no-condorcet-winner', entrants: pool.length, pairs, winnerIndex: -1, top: top.text, comparisons };
  }
  const winner = condorcet[0];
  const winnerIndex = pool.indexOf(winner);
  const topComp = comparisons.find(c => (c.a === winnerIndex && c.b === 0) || (c.b === winnerIndex && c.a === 0));
  const dims = winnerIndex === 0 ? [] : (topComp ? (topComp.winner === winnerIndex ? topComp.voteB : topComp.voteA) : []);
  const winnerVotes = dims.length;
  const topVotes = topComp ? (topComp.winner === winnerIndex ? topComp.voteA.length : topComp.voteB.length) : 0;
  const base = {
    ...COMPETITION_OFF, mode: 'competition', active: true, decisive: true, entrants: pool.length, pairs,
    winnerIndex, winner: winner.text, top: top.text, votesForWinner: winnerVotes, votesForTop: topVotes,
    evidenceDimensions: dims, provenance: (winner.experienceIds || []).slice(0, 6), comparisons,
    marginRatio: +(top.final / Math.max(1e-9, winner.final)).toFixed(4)
  };
  if (winnerIndex === 0) {
    return { ...base, applied: false, reason: 'existing-top-consensus', factor: 1 };
  }
  const closeEnough = winner.final * (1 + gain) > top.final;
  if (dims.length < 2) {
    return { ...base, applied: false, reason: 'insufficient-independent-evidence', factor: 1 };
  }
  if (!closeEnough) {
    return { ...base, applied: false, reason: 'top-margin-too-wide', factor: 1 };
  }
  const factor = +(1 + gain).toFixed(4);
  winner.competitionFactor = factor;
  winner.final *= factor;
  return { ...base, applied: true, reason: 'condorcet-consensus-override', factor };
}

// Feature 32: iterative response refinement. Provisional candidates are
// checked for learned structural inconsistencies (constraints, corrections,
// stale belief/time, partial subgoals), unsupported claims relative to learned
// input-related answer vocabulary, and context mismatch (resolved context or
// entity evidence ignored while a rival matches it). One bounded penalty is
// applied per provisional top per round; the loop stops when a top candidate
// is clean, converges, or reaches maxRounds. No text is authored here.
const REFINEMENT_OFF = Object.freeze({
  mode: 'off', active: false, rounds: 0, maxRounds: 3, stopReason: 'feature-off',
  changed: false, penalizedCount: 0, provisional: null, refinedTop: null, trace: [],
  bounds: { maxRounds: 3, penaltyPerIssue: 0.18, minFactor: 0.45 }, reason: 'feature-off'
});

export function assessRefinementCandidate(c, { supportKeys = null, prevKeys = [], bestContext = 0, entityResolved = false, replyContentKeys = null } = {}) {
  const issues = [];
  const push = issue => { if (!issues.includes(issue)) issues.push(issue); };
  const historicalValid = (c.temporalFactor ?? 1) > 1.0001 || c.temporal?.reason === 'valid-at-query-time';
  if (c.constraint && c.constraint.compatible === false && !c.constraint.conflict) push('constraint-violation');
  // Superseded beliefs and past mistakes are valid when a historical query
  // explicitly asks for that state; their own feature factors already model
  // the penalty in the current case, so refinement only adds it when the
  // candidate is not temporally valid at the requested time.
  if (!historicalValid && ((c.correction ?? 0) < -0.05 || (c.correctionEvidence?.mistakes?.length || 0) > 0)) push('correction-mistake');
  if (!historicalValid && ((c.belief && (c.belief.status === 'superseded' || c.belief.status === 'retracted')) || (c.beliefFactor ?? 1) < 0.999)) push('stale-belief');
  if ((c.temporalFactor ?? 1) < 0.999) push('stale-temporal');
  if (c.subgoals && c.subgoals.active && c.subgoals.matched && c.subgoals.coverage > 0 && c.subgoals.matchedSubgoals < c.subgoals.subgoalCount) push('incomplete-subgoals');
  if (prevKeys?.length && bestContext > 0.25 && Object.prototype.hasOwnProperty.call(c, 'context') && (c.context ?? 0) === 0) push('context-mismatch');
  if (entityResolved && c.entityContinuity && c.entityContinuity.matched === false) push('entity-mismatch');
  let unsupported = [];
  if (supportKeys && replyContentKeys) unsupported = replyContentKeys.filter(k => !supportKeys.has(k));
  if (unsupported.length) push('unsupported-claims');
  return { issues, unsupportedKeys: unsupported.slice(0, 8), issueCount: issues.length };
}

export function refineCandidatePool(candidates, { language, inputKeys = [], prevKeys = [], entityResolved = false, options = {} } = {}) {
  const maxRounds = options.refinementMaxRounds ?? 3;
  const penalty = options.refinementPenalty ?? 0.18;
  const minFactor = options.refinementMinFactor ?? 0.45;
  const bounds = { maxRounds, penaltyPerIssue: penalty, minFactor };
  const off = { ...REFINEMENT_OFF, bounds };
  for (const c of candidates) { c.refinementFactor = 1; c.refinementIssues = []; }
  if (!language?.features?.iterativeRefinement) return off;
  if (!candidates.length) return { ...off, mode: 'iterative', active: true, stopReason: 'no-supported-candidates', reason: 'no-supported-candidates', bounds };
  // Supported answer vocabulary for this input: input keys, reply keys of
  // learned documents sharing at least one input key, and provenance docs of
  // each candidate. A reply key outside this set is an unsupported claim.
  const docById = new Map((language.docs || []).map(d => [d.id, d]));
  const inputSet = new Set(inputKeys || []);
  const inputContent = new Set(typeof language.contentKeys === 'function' ? language.contentKeys(inputKeys || []) : inputKeys || []);
  const supportKeys = new Set(inputKeys || []);
  const addTextKeys = t => {
    if (typeof t !== 'string' || !t) return;
    const keys = typeof language.keyList === 'function' ? language.keyList(t) : [];
    for (const k of language.contentKeys(keys)) supportKeys.add(k);
  };
  const addDocKeys = doc => {
    if (!doc) return;
    for (const k of language.contentKeys(doc.replyKeys || [])) supportKeys.add(k);
    for (const k of language.contentKeys(doc.inputKeys || [])) supportKeys.add(k);
    const rec = doc.rec || doc;
    addTextKeys(rec.reply); addTextKeys(rec.input);
    for (const rev of rec.revisions || []) addTextKeys(rev.reply);
  };
  for (const doc of language.docs || []) {
    const shares = (doc.inputKeys || []).some(k => inputSet.has(k) || inputContent.has(k));
    if (shares) addDocKeys(doc);
  }
  for (const c of candidates) for (const id of c.experienceIds || []) addDocKeys(docById.get(id));
  const order = candidates.slice().sort((a, b) => b.final - a.final || a.text.localeCompare(b.text));
  const bestContext = Math.max(0, ...candidates.map(c => Number.isFinite(c.context) ? c.context : 0));
  const firstText = order[0].text;
  let rounds = 0, penalizedCount = 0, changed = false;
  const trace = [];
  let stopReason = 'consistent-provisional-output';
  while (rounds < maxRounds) {
    rounds++;
    const provisional = order[0];
    const replyContentKeys = typeof language.contentKeys === 'function'
      ? language.contentKeys(language.keyList(candidateText(provisional)))
      : [];
    const anyEntityMatch = candidates.some(c => c.entityContinuity && c.entityContinuity.matched === true);
    const assessment = assessRefinementCandidate(provisional, {
      supportKeys, prevKeys, bestContext, entityResolved: !!(entityResolved && anyEntityMatch), replyContentKeys
    });
    provisional.refinementIssues = assessment.issues.slice();
    if (!assessment.issues.length) {
      stopReason = rounds === 1 && trace.length === 0 ? 'consistent-provisional-output' : 'refined-output-consistent';
      break;
    }
    if (provisional.refinementFactor < 1) {
      stopReason = 'best-available-with-issues';
      break;
    }
    const factor = Math.max(minFactor, 1 - penalty * assessment.issues.length);
    const before = provisional.final;
    provisional.final *= factor;
    provisional.refinementFactor = +factor.toFixed(4);
    penalizedCount++;
    changed = true;
    trace.push({
      round: rounds, candidate: provisional.text, issues: assessment.issues.slice(),
      unsupportedCount: assessment.unsupportedKeys.length, factor: +factor.toFixed(4),
      before: +before.toFixed(4), after: +provisional.final.toFixed(4)
    });
    order.sort((a, b) => b.final - a.final || a.text.localeCompare(b.text));
    if (rounds >= maxRounds) { stopReason = 'max-rounds'; break; }
  }
  return {
    mode: 'iterative', active: true, rounds, maxRounds, stopReason, changed, penalizedCount,
    provisional: firstText, refinedTop: order[0].text, trace, bounds,
    reason: stopReason
  };
}

function candidateText(c) { return String(c?.text ?? ''); }

// Feature 33: error attribution. Candidate replies that reuse a key removed by
// a real correction are discounted in proportion to the observed wrong-key
// count; when a correction had no removable old key (insertion/reordering or
// formatting), the traced generation origin is discounted with lower
// confidence instead. Unrelated components and unrelated origins stay neutral.
const ATTRIBUTION_OFF = Object.freeze({
  mode: 'off', active: false, applied: false, factor: 1, matchedKeys: [], matchedKeyCount: 0,
  origin: null, originWrong: 0, keyPenalty: 0, originPenalty: 0, minFactor: 0.55, reason: 'feature-off'
});

export function attributionFactorFor(c, { language, attributionState = null, options = {} } = {}) {
  const minFactor = options.attributionMinFactor ?? 0.55;
  if (!language?.features?.errorAttribution) return { ...ATTRIBUTION_OFF, minFactor };
  const origin = (c.origins && c.origins[0]) || c.kind || null;
  if (!attributionState || typeof attributionState !== 'object' || (!attributionState.keys && !attributionState.origins)) {
    return { ...ATTRIBUTION_OFF, mode: 'learned', active: true, reason: 'no-attribution-state', minFactor, origin };
  }
  // A claim explicitly valid at a historical query time is not an error just
  // because a later correction replaced its key for current use.
  if ((c.temporalFactor ?? 1) > 1.0001 || c.temporal?.reason === 'valid-at-query-time') {
    return { ...ATTRIBUTION_OFF, mode: 'learned', active: true, reason: 'temporally-valid-claim', minFactor, origin };
  }
  const rawKeys = typeof language.keyList === 'function' ? language.keyList(candidateText(c)) : [];
  const replyKeys = [...new Set(rawKeys.filter(k => typeof language._isLexicalKey !== 'function' || language._isLexicalKey(k)))];
  const keysState = attributionState.keys || {};
  const matchedKeys = replyKeys.filter(k => keysState[k] && keysState[k].wrong > 0).slice(0, 8);
  if (matchedKeys.length) {
    const weight = matchedKeys.reduce((n, k) => n + Math.min(2, keysState[k].wrong || 1), 0);
    const keyPenalty = Math.min(1 - minFactor, (options.attributionPenalty ?? 0.18) * weight);
    const factor = Math.max(minFactor, 1 - keyPenalty);
    return {
      mode: 'learned', active: true, applied: factor < 1, factor: +factor.toFixed(4),
      matchedKeys, matchedKeyCount: matchedKeys.length, origin, originWrong: 0,
      keyPenalty: +keyPenalty.toFixed(4), originPenalty: 0, minFactor, reason: 'wrong-key-attribution'
    };
  }
  const originWrong = origin && attributionState.origins?.[origin]?.wrong > 0 ? attributionState.origins[origin].wrong : 0;
  if (originWrong) {
    const originPenalty = Math.min(1 - minFactor, (options.attributionOriginPenalty ?? 0.10) * Math.min(3, originWrong));
    const factor = Math.max(minFactor, 1 - originPenalty);
    return {
      mode: 'learned', active: true, applied: factor < 1, factor: +factor.toFixed(4),
      matchedKeys: [], matchedKeyCount: 0, origin, originWrong,
      keyPenalty: 0, originPenalty: +originPenalty.toFixed(4), minFactor, reason: 'origin-attribution'
    };
  }
  return {
    mode: 'learned', active: true, applied: false, factor: 1, matchedKeys: [], matchedKeyCount: 0,
    origin, originWrong: 0, keyPenalty: 0, originPenalty: 0, minFactor,
    reason: origin ? 'no-matching-attribution' : 'no-candidate-origin'
  };
}

// Feature 34: cross-turn credit assignment. Candidate replies that reuse keys
// credited negatively by selective delayed-correction attribution are
// discounted in proportion to accumulated bounded negative credit. Historical
// claims valid at the query time stay exempt. No text is created here.
const CREDIT_OFF = Object.freeze({
  mode: 'off', active: false, applied: false, factor: 1, matchedKeys: [], matchedKeyCount: 0,
  totalNegative: 0, penalty: 0, minFactor: 0.55, reason: 'feature-off'
});

export function creditFactorFor(c, { language, creditState = null, options = {} } = {}) {
  const minFactor = options.creditMinFactor ?? 0.55;
  if (!language?.features?.crossTurnCredit) return { ...CREDIT_OFF, minFactor };
  if ((c.temporalFactor ?? 1) > 1.0001 || c.temporal?.reason === 'valid-at-query-time') {
    return { ...CREDIT_OFF, mode: 'learned', active: true, reason: 'temporally-valid-claim', minFactor };
  }
  const keysState = creditState && typeof creditState === 'object' ? creditState.keys : null;
  if (!keysState || typeof keysState !== 'object') {
    return { ...CREDIT_OFF, mode: 'learned', active: true, reason: 'no-credit-state', minFactor };
  }
  const rawKeys = typeof language.keyList === 'function' ? language.keyList(candidateText(c)) : [];
  const replyKeys = [...new Set(rawKeys.filter(k => typeof language._isLexicalKey !== 'function' || language._isLexicalKey(k)))];
  const matchedKeys = replyKeys.filter(k => keysState[k] && keysState[k].negative > 0).slice(0, 8);
  if (!matchedKeys.length) {
    return { ...CREDIT_OFF, mode: 'learned', active: true, matchedKeys: [], matchedKeyCount: 0, reason: 'no-matching-credit', minFactor };
  }
  // Each matched key contributes at most 2 units so repeated credit cannot
  // collapse a candidate below the documented floor.
  const totalNegative = matchedKeys.reduce((n, k) => n + Math.min(2, keysState[k].negative || 0), 0);
  const penalty = Math.min(1 - minFactor, (options.creditPenalty ?? 0.15) * totalNegative);
  const factor = Math.max(minFactor, 1 - penalty);
  return {
    mode: 'learned', active: true, applied: factor < 1, factor: +factor.toFixed(4),
    matchedKeys, matchedKeyCount: matchedKeys.length, totalNegative: +totalNegative.toFixed(4),
    penalty: +penalty.toFixed(4), minFactor, reason: 'cross-turn-credit'
  };
}

// Feature 35: learned strategy selection. Candidate strategies are evaluated
// against the current generic circumstance bucket using real correction and
// confirmation outcomes from persisted state; unsupported strategies stay
// neutral. A merged candidate uses its most favorable supported family.
const STRATEGY_OFF = Object.freeze({
  mode: 'off', active: false, applied: false, factor: 1, family: 'other', selectedFamily: 'other',
  families: ['other'], reliability: 0.5, globalReliability: 0.5, confidence: 0, uncertainty: 'none',
  source: 'prior', evidenceCount: 0, delta: 0, reason: 'feature-off', bucket: 'unknown'
});

function strategyFactorForCandidate(c, { language, strategyState = null, bucket = 'unknown', options = {} } = {}) {
  const bounds = {
    ...STRATEGY_BOUNDS, gain: options.strategyGain ?? 0.5,
    minFactor: options.strategyMinFactor ?? 0.70, maxFactor: options.strategyMaxFactor ?? 1.30
  };
  if (!language?.features?.strategySelection) return { ...STRATEGY_OFF, bucket, bounds };
  return strategyCandidateFactor(c, { state: strategyState, bucket, bounds });
}

// Neural activity for this input. In 'off' mode no activity and no readout
// are used. The 'shuffled' control keeps the same activity and readout
// weights but permutes the token-to-readout pairing with the turn seed, so
// learned token associations cannot line up with the prompt activity.
function neuralContext(neural, inputIds, { mode = 'on' } = {}) {
  if (!neural || mode === 'off') return { activity: null, mode, energyBefore: neural ? neural.activityEnergy() : 0 };
  const energyBefore = neural.activityEnergy();
  neural.stimulateIds(inputIds, 1);
  neural.step(4, { plastic: false });
  const activity = neural.activity();
  return { activity, mode, energyBefore, energyAfter: neural.activityEnergy() };
}

function clipTokens(ids, max = 16) {
  return ids.slice(0, max);
}

// Build and score candidates. Returns { status, chosen, candidates, ... }.
export function buildCandidates({ language, tokenizer, neural, inputText: rawInputText, prevText = '', prevPrevText = '', seed = 1, recentOutputs = [], neuralMode = 'on', entityProfile = null, wmProfile = null, replayProfile = null, options = {} }) {
  const cfg = { ...GENERATOR_DEFAULTS, ...options };
  const engineOnly = !!options.engineOnly;
  // Temporal knowledge: an explicit ISO-like timestamp selects a historical
  // query time and is stripped from content matching. Without one the query
  // is current; the raw prompt is untouched when the feature is off.
  const useTemporal = !!language.features?.temporalKnowledge;
  const parsedTemporal = parseTemporalQuery(rawInputText);
  // An ISO date annotation is query metadata in both modes: with temporal
  // knowledge on it selects an interval, with it off the base text is handled
  // exactly like the same query without a date.
  const temporalQuery = { text: parsedTemporal.text, queryTime: useTemporal ? parsedTemporal.queryTime : null, queryText: parsedTemporal.queryText };
  const inputText = temporalQuery.text;
  const inputSeg = tokenizer.segment(inputText, { learn: false });
  const inputIds = inputSeg.filter(t => t.id !== UNK_ID && t.text.trim()).map(t => t.id);
  const inputKeys = language.keyList(inputText);
  if (typeof language.ensureConcepts === 'function') language.ensureConcepts();
  const inputConcept = language.conceptVector(inputKeys);
  // Preceding context: the last one or two user turns, so contextual evidence
  // can match learned similarity across turns rather than exact strings.
  const prevKeys = [
    ...(prevText ? language.keyList(prevText) : []),
    ...(prevPrevText ? language.keyList(prevPrevText) : [])
  ];
  const senseProfile = typeof language.senseProfile === 'function'
    ? language.senseProfile(inputKeys, prevKeys)
    : null;
  const contradictionProfile = typeof language.contradictionProfile === 'function'
    ? language.contradictionProfile(inputKeys, prevKeys)
    : null;
  const goalProfileRaw = typeof language.goalProfile === 'function'
    ? language.goalProfile(inputKeys, prevKeys)
    : null;
  // A dated historical query is answered by the temporal record, not by the
  // current goal outcome; goal hypotheses are still reported but not applied.
  const goalProfile = goalProfileRaw && useTemporal && parsedTemporal.queryTime !== null
    ? { ...goalProfileRaw, applied: false, reason: 'temporal-historical-query' }
    : goalProfileRaw;
  const subgoalProfile = typeof language.subgoalProfile === 'function'
    ? language.subgoalProfile(inputKeys)
    : null;
  const constraintProfile = typeof language.constraintProfile === 'function'
    ? language.constraintProfile(inputKeys)
    : null;
  const causalProfile = typeof language.causalProfile === 'function'
    ? language.causalProfile(inputKeys)
    : null;
  const neuralCtx = neuralContext(neural, inputIds, { mode: neuralMode, seed });
  const activity = neuralCtx.activity;
  const rng = makeRng(seed >>> 0);

  if (!language.docs.length) {
    return {
      status: 'insufficient-language',
      statusText: 'No learned language yet. Teach at least one example so the brain has vocabulary and structure to build a reply.',
      chosen: null, candidates: [], seed, unfamiliar: [],
      retrieval: { broadened: 0, indirect: [], scoredDocs: 0 },
      neural: { mode: neuralMode, energyBefore: neuralCtx.energyBefore, energyAfter: neuralCtx.energyAfter ?? neuralCtx.energyBefore }
    };
  }

  // Shuffled control: same readout weights and activity, but the token ->
  // readout row pairing is permuted with the turn seed. Tokens without a
  // readout row borrow a deterministic random row so the control is complete.
  let shuffleRows = null;
  if (activity && neural && neuralMode === 'shuffled' && neural.readout.size > 1) {
    const ids = [...neural.readout.keys()].sort((a, b) => a - b);
    const rngS = makeRng((seed ^ 0x9e3779b9) >>> 0);
    const perm = ids.slice();
    for (let i = perm.length - 1; i > 0; i--) {
      const j = rngS.int(i + 1);
      const t = perm[i]; perm[i] = perm[j]; perm[j] = t;
    }
    shuffleRows = new Map();
    ids.forEach((id, i) => shuffleRows.set(id, perm[i]));
    shuffleRows.fallback = perm;
  }
  const readoutRowId = id => {
    if (!shuffleRows) return id;
    if (shuffleRows.has(id)) return shuffleRows.get(id);
    return shuffleRows.fallback[id % shuffleRows.fallback.length];
  };
  const neuralAlignIds = ids => {
    if (!activity || !neural || !ids.length) return 0;
    let sum = 0, n = 0;
    for (const id of ids) {
      if (id === UNK_ID || id === BOS_ID || id === EOS_ID) continue;
      sum += neural.readoutScore(readoutRowId(id), activity);
      n++;
    }
    return n ? sum / n : 0;
  };
  const neuralAlignText = text => {
    if (!activity || !neural) return 0;
    const ids = tokenizer.segment(text, { learn: false }).map(t => t.id);
    return neuralAlignIds(ids);
  };

  // Unfamiliar input terms: words with no learned dialogue occurrence and no
  // learned equivalence. They are reported with lexical neighbors only; no
  // meaning is assigned here.
  const unfamiliar = [];
  const seenUnf = new Set();
  if (typeof language.lexicalNeighbors === 'function') {
    for (const t of language.tokens(inputText)) {
      if (!/^[\p{L}\p{N}]/u.test(t.text) || t.text.length < 2) continue;
      const k = t.key;
      if (seenUnf.has(k) || language.vocabKeys.has(k)) continue;
      seenUnf.add(k);
      const eq = language.canonKey(k) !== k;
      const useSubwords = !!language.features?.subwordInduction && typeof tokenizer.pieces === 'function';
      const pieces = useSubwords ? tokenizer.pieces(t.text) : [];
      const subwordCoverage = useSubwords && pieces.length
        ? +(pieces.filter(p => p.kind === 'subword').reduce((n, p) => n + [...p.text].length, 0) / Math.max(1, [...t.text].length)).toFixed(3)
        : 0;
      unfamiliar.push({ key: k, surface: t.text, lexicalNeighbors: language.lexicalNeighbors(k, 3), equivalence: eq, pieces: pieces.map(p => ({ text: p.text, kind: p.kind })), subwordCoverage });
    }
  }

  // 1. Retrieve relevant experiences, broadening when direct evidence is weak.
  const useAggregatedPaths = !!language.features?.multiHopAggregation && typeof language.aggregatePaths === 'function';
  const indirect = useAggregatedPaths
    ? language.aggregatePaths(inputKeys)
    : (typeof language.indirectPaths === 'function' ? language.indirectPaths(inputKeys) : new Map());
  const scoredDocs = [];
  let broadened = 0;
  const indirectEvidence = [];
  const scheduler = options.scheduler && options.scheduler.active && !options.scheduler.cancelled ? options.scheduler : null;
  const schedulerMaxDocs = scheduler && Number.isInteger(scheduler.caps?.maxDocs) && scheduler.caps.maxDocs > 0 ? scheduler.caps.maxDocs : null;
  const useEpisodic = !!language.features?.episodicIndexing && typeof language.episodicDocs === 'function';
  let episodicQuery = null;
  let docPool = language.docs;
  if (useEpisodic) {
    episodicQuery = language.episodicDocs(inputKeys, inputConcept, prevKeys, { indirect });
    docPool = episodicQuery.docs;
  }
  let retrievalLimited = 0;
  if (schedulerMaxDocs && docPool.length > schedulerMaxDocs) {
    retrievalLimited = docPool.length - schedulerMaxDocs;
    docPool = docPool.slice(0, schedulerMaxDocs);
  }
  for (const doc of docPool) {
    const rel = language.relevance(doc, inputKeys, inputConcept, prevKeys, { indirect });
    if (rel.eligible && rel.score > 0) {
      scoredDocs.push({ doc, ...rel });
      if (rel.broadened) broadened++;
      if (rel.paths && rel.paths.length) indirectEvidence.push(...rel.paths.map(p => ({ docId: doc.id, ...p })));
    }
  }
  scoredDocs.sort((a, b) => b.score - a.score || (b.doc.rec.support || 1) - (a.doc.rec.support || 1) || (a.doc.id < b.doc.id ? -1 : 1));
  const focus = scoredDocs.slice(0, 5);
  const rewordedRecall = rewordedRecallMatch(inputText, language);
  const profile = typeof language.guidanceProfile === 'function'
    ? language.guidanceProfile(scoredDocs, inputKeys)
    : null;
  const guidanceKeys = profile && profile.keys.length
    ? profile.keys.map(k => k.key)
    : [];

  const storedSigs = new Set(language.docs.map(d => signature(d.rec.reply)));
  const candidates = [];
  const seenText = new Map();
  let duplicateRoutes = 0;
  const push = (text, kind, base, experienceIds, extra = {}) => {
    const clean = String(text ?? '').trim();
    if (!clean) return;
    const sig = signature(clean);
    if (!sig) return;
    if (seenText.has(sig)) {
      duplicateRoutes++;
      const prev = seenText.get(sig);
      // Keep the strongest base score, merge provenance and structured
      // evidence from later routes to the same reply.
      if (base > prev.base) prev.base = base;
      for (const id of experienceIds) if (id && !prev.experienceIds.includes(id)) prev.experienceIds.push(id);
      if (extra.origin && !prev.origins.includes(extra.origin)) prev.origins.push(extra.origin);
      if (extra.approximations) for (const a of extra.approximations) if (!prev.approximations.some(x => x.input === a.input && x.matched === a.matched)) prev.approximations.push(a);
      if (extra.paths) for (const p of extra.paths) if (!prev.paths.some(x => x.to === p.to && x.from === p.from)) prev.paths.push(p);
      if (extra.applied?.length) {
        for (const a of extra.applied) {
          if (!prev.appliedCorrections.some(x => x.id === a.id)) prev.appliedCorrections.push(a);
          if (a.id && !prev.correctionRuleIds.includes(a.id)) prev.correctionRuleIds.push(a.id);
        }
      }
      if (extra.correctionRuleIds) for (const id of extra.correctionRuleIds) if (!prev.correctionRuleIds.includes(id)) prev.correctionRuleIds.push(id);
      if ((extra.baseRelevance ?? 0) > prev.baseRelevance) prev.baseRelevance = extra.baseRelevance;
      if (extra.factMatch) {
        prev.factMatch = true;
        if (!prev.fact) prev.fact = extra.fact || null;
      }
      return;
    }
    const entry = {
      text: clean, kind, base, experienceIds: [...new Set(experienceIds.filter(Boolean))],
      origins: [extra.origin || kind], verbatim: storedSigs.has(sig), fragmentary: !!extra.fragmentary,
      tokenIds: clipTokens(tokenizer.segment(clean, { learn: false }).map(t => t.id)),
      contentIds: clipTokens(tokenizer.segment(clean, { learn: false }).filter(t => t.id !== UNK_ID && t.text.trim()).map(t => t.id)),
      fact: extra.fact || null, factMatch: !!extra.factMatch,
      appliedCorrections: extra.applied || [], correctionRuleIds: extra.correctionRuleIds || [],
      approximations: extra.approximations || [], paths: extra.paths || [], baseRelevance: extra.baseRelevance ?? 0,
      abstractionFit: extra.abstractionFit ?? 0, bindings: extra.bindings || [], relation: extra.relation || null,
      phrase: extra.phrase || null, role: extra.role || null, agreement: extra.agreement || null, analogy: extra.analogy || null
    };
    seenText.set(sig, entry);
    candidates.push(entry);
  };

  // 1a. Typed fact retrieval. A question that names a learned subject and
  // relation gets the recorded object as a candidate before any wording
  // neighbour. Multiple matching facts stay separate so the normal candidate
  // scoring, selection and confidence path resolve them.
  const factMatches = Array.isArray(options.factMatches) ? options.factMatches : [];
  for (const fm of factMatches) {
    const factBase = 3.1 + 0.7 * (Number(fm.score) || 0) + 0.05 * Math.log1p(Math.max(1, Number(fm.support) || 1));
    push(fm.text || fm.object, 'fact', factBase, [fm.recordId], {
      origin: 'fact', factMatch: true, baseRelevance: fm.score ?? 0,
      fact: {
        subject: fm.subject, relation: fm.relation, object: fm.object, wording: fm.wording,
        kind: fm.kind, recordId: fm.recordId, score: fm.score ?? null,
        queryPattern: fm.queryPattern || null, querySubject: fm.querySubject || null
      }
    });
  }

  // 1b. Historical recall: when a query names a timestamp, claims whose
  // validity interval covers it are proposed with their record provenance.
  if (useTemporal && Number.isFinite(temporalQuery.queryTime) && typeof language.recallAt === 'function') {
    const recalled = language.recallAt(inputText, temporalQuery.queryTime);
    for (const claim of recalled) {
      push(claim.replyText, 'reuse', 2.8 + 0.15 * Math.log1p(Math.max(0, (claim.ageMs || 0) / 3600000)), [claim.recordId], {
        origin: 'temporal', baseRelevance: 1
      });
    }
  }

  // 2. Structural template substitution (learned from aligned examples).
  const segByKey = new Map();
  for (const t of language.tokens(inputText)) if (!segByKey.has(language.canonKey(t.text))) segByKey.set(language.canonKey(t.text), t.text);
  for (const { tpl, newKey, approx = [], minSim = 1, classFit = 0 } of language.matchTemplates(inputKeys, { prevKeys })) {
    const replacement = segByKey.get(newKey) || newKey;
    const text = language.applyTemplate(tpl, replacement);
    const topRel = focus[0]?.score || 0;
    const novelty = newKey === language.canonKey(newKey) && !language.docs.some(d => d.inputKeys.includes(newKey)) ? 0.15 : 0;
    const structural = 0.12 * Math.log1p(Math.max(0, (tpl.patternSupport || 1) - 1));
    // Lexical approximations (for example a misspelled fixed word) lower the
    // base score and are reported as a hypothesis, not as equivalence.
    const approxFactor = approx.length ? 0.72 + 0.28 * minSim : 1;
    const classFactor = classFit > 0 ? 1 + cfg.abstractionGain * classFit : (classFit < 0 ? Math.max(0.35, 1 - cfg.abstractionGain * 0.5) : 1);
    push(text, 'analogy', (0.95 + 0.1 * Math.log1p(tpl.support) + structural + 0.45 * topRel + novelty) * approxFactor * classFactor, [tpl.experienceId], {
      origin: approx.length ? 'fuzzy-template' : 'template', approximations: approx.slice(), baseRelevance: topRel, abstractionFit: classFit
    });
  }

  // 2b. Multi-slot frames: fixed wording from a learned example with every
  // slot filled from the matching input position. This composes replies with
  // two or more substituted parts from a single structure.
  if (typeof language.matchFrames === 'function') {
    for (const { frame, replacements, approx = [], minSim = 1, classFit = 0, bindings = [] } of language.matchFrames(inputKeys, { prevKeys, surfaceByKey: segByKey })) {
      const text = language.applyFrame(frame, replacements);
      const topRel = focus[0]?.score || 0;
      const structural = 0.12 * Math.log1p(Math.max(0, (frame.patternSupport || 1) - 1));
      const approxFactor = approx.length ? 0.72 + 0.28 * minSim : 1;
      const novelSlots = frame.slots.reduce((n, s) => {
        const inp = inputKeys[s.inputPos];
        return n + (inp !== s.key && !language.docs.some(d => d.inputKeys.includes(inp)) ? 1 : 0);
      }, 0);
      const classFactor = classFit > 0 ? 1 + cfg.abstractionGain * classFit : (classFit < 0 ? Math.max(0.35, 1 - cfg.abstractionGain * 0.5) : 1);
      const multiBindings = (language.features?.compositionalBinding && bindings.length)
        ? bindings.filter(b => b.replyPositions.length > 1 || b.inputPositions.length > 1).length
        : 0;
      const bindingFactor = 1 + cfg.bindingGain * Math.min(1, multiBindings);
      const base = (0.92 + 0.1 * Math.log1p(frame.support) + structural + 0.45 * topRel + 0.08 * novelSlots) * approxFactor * classFactor * bindingFactor;
      push(text, 'analogy', base, [frame.experienceId], {
        origin: approx.length ? 'fuzzy-frame' : 'frame', approximations: approx.slice(), baseRelevance: topRel, abstractionFit: classFit, bindings
      });
    }
  }

  // 2c. Typed relationships: after related examples share a reply skeleton and
  // substitution map, closed input positions are typed anchors and the open
  // object slot can be filled by a new member. This runs before the later
  // feature routes so a relation keeps its own structured evidence when
  // another route proposes the same reply text.
  if (typeof language.matchRelations === 'function') {
    for (const { relation, closed, released, classFit = 0 } of language.matchRelations(inputKeys)) {
      const text = language.applyRelation(relation, inputKeys, segByKey);
      const topRel = focus[0]?.score || 0;
      const relClassFactor = classFit > 0 ? 1 + cfg.abstractionGain * classFit : (classFit < 0 ? Math.max(0.35, 1 - cfg.abstractionGain * 0.5 * Math.abs(classFit)) : 1);
      const base = (1.05 + 0.15 * Math.log1p(relation.support) + 0.1 * closed) * (1 + cfg.relationGain) * relClassFactor;
      push(text, 'analogy', base, relation.docIds, {
        origin: 'relation', baseRelevance: topRel, abstractionFit: classFit,
        relation: {
          id: relation.id, anchors: closed, support: relation.support, abstractionFit: +classFit.toFixed(2),
          slots: relation.slots.map(s => ({ inputPos: s.inputPos, role: s.role, replyPositions: s.replyPositions.slice(), released: released.includes(s.inputPos) })),
          docIds: relation.docIds.slice(0, 6), inputPattern: relation.inputPattern, replyPattern: relation.replyPattern
        }
      });
    }
  }

  // 2b2. Hierarchical phrase frames: learned phrase units are placed into a
  // generalized sentence pattern and expanded with learned followers.
  if (typeof language.matchPhraseFrames === 'function') {
    for (const m of language.matchPhraseFrames(inputKeys)) {
      const topRel = focus[0]?.score || 0;
      const base = (1.1 + 0.15 * Math.log1p(m.frame.support) + 0.12 * m.phraseCount + 0.45 * topRel) * (1 + 0.35 * cfg.phraseGain);
      push(m.text, 'composed', base, m.frame.docIds, {
        origin: 'phrase-frame', baseRelevance: topRel,
        phrase: {
          frameId: m.frame.id, support: m.frame.support, docIds: m.frame.docIds.slice(0, 6),
          phrases: m.slots.map(s => ({ phraseId: s.id, text: s.text })),
          followers: m.followers, pattern: m.frame.pattern.map(e => e.type === 'literal' ? e.key : e.type === 'phrase' ? '<PHRASE>' : '<FREE>')
        }
      });
    }
  }

  // 2b3. Latent grammatical roles: a learned mapping skeleton fills open
  // argument roles with novel vocabulary while closed roles stay anchored.
  if (typeof language.matchLatentRoles === 'function') {
    for (const m of language.matchLatentRoles(inputKeys, { surfaceByKey: segByKey })) {
      const topRel = focus[0]?.score || 0;
      const base = (1.0 + 0.1 * Math.log1p(m.frame.support) + 0.05 * m.openPositions.length) * (1 + 0.35 * cfg.roleGain);
      push(m.text, 'analogy', base, m.frame.docIds, {
        origin: 'latent-role', baseRelevance: topRel,
        role: {
          frameId: m.frame.id, support: m.frame.support, docIds: m.frame.docIds.slice(0, 6),
          inputPattern: m.frame.inputPattern, replyPattern: m.frame.replyPattern,
          mapping: m.frame.mapping.map(x => ({ inputPos: x.inputPos, replyPositions: x.replyPositions.slice() })),
          roles: m.roles, openPositions: m.openPositions, novelPositions: m.novelPositions, prediction: m.prediction
        }
      });
    }
  }

  // 2b4. Long-distance agreement/dependency frames: mapped slots fill shared
  // elements and purity-learned cue values fill distant reply positions while
  // intervening filler tokens stay free.
  if (typeof language.matchAgreement === 'function') {
    for (const m of language.matchAgreement(inputKeys, { surfaceByKey: segByKey })) {
      const topRel = focus[0]?.score || 0;
      const base = (1.05 + 0.15 * Math.log1p(m.frame.support) + 0.1 * m.dependencies.length) * (1 + 0.35 * cfg.agreementGain);
      push(m.text, 'analogy', base, m.frame.docIds, {
        origin: 'agreement-frame', baseRelevance: topRel,
        agreement: {
          frameId: m.frame.id, support: m.frame.support, docIds: m.frame.docIds.slice(0, 6),
          inputPattern: m.frame.inputPattern, replyPattern: m.frame.replyPattern,
          mapped: m.mapped, dependencies: m.dependencies, filler: m.filler, cueIndex: m.cueIndex, cueKey: m.cueKey
        }
      });
    }
  }

  // 2b5. Analogical mapping: a source schema supplies position openness and a
  // target-domain example supplies its own literal words for a novel analogy.
  if (typeof language.matchAnalogies === 'function') {
    for (const m of language.matchAnalogies(inputKeys, { surfaceByKey: segByKey })) {
      const topRel = focus[0]?.score || 0;
      const literalCount = (m.frame.pattern || []).filter(p => p.type === 'literal').length;
      const base = (1.0 + 0.12 * Math.log1p(m.frame.sourceSupport) + 0.05 * m.alignment.openPositions.length + 0.08 * literalCount) * (1 + 0.12 * cfg.analogyGain);
      push(m.text, 'analogy', base, [...m.frame.sourceDocIds, ...m.frame.targetDocIds], {
        origin: 'analogical-map', baseRelevance: topRel,
        analogy: {
          frameId: m.frame.id, schemaId: m.frame.schemaId, sourceDocIds: m.frame.sourceDocIds.slice(0, 8),
          targetDocIds: m.frame.targetDocIds.slice(0, 6), sourceSupport: m.frame.sourceSupport, targetSupport: m.frame.targetSupport,
          patternText: m.frame.patternText, replyText: m.frame.replyText, mappingPairs: m.frame.mappingPairs,
          alignment: m.alignment, uncertainty: m.uncertainty, matched: m.matched
        }
      });
    }
  }

  // 3. Reuse of relevant experiences (natural phrase reuse).
  for (const f of focus.slice(0, 4)) {
    push(f.doc.rec.reply, 'reuse', 0.4 + 0.8 * f.score + 0.05 * Math.log1p(f.doc.rec.support || 1), [f.doc.id], {
      origin: 'reuse', baseRelevance: f.score, paths: f.paths || [], approximations: f.fuzzy ? f.approximations : []
    });
  }
  // 3b. Reworded question recall: same content words in another order or with
  // light spelling changes reach the learned answer for that question.
  if (rewordedRecall) {
    for (const doc of rewordedRecall.docs) {
      push(doc.rec.reply, 'reuse', 2.4 + 0.1 * Math.log1p(doc.rec.support || 1), [doc.id], {
        origin: 'recall', baseRelevance: rewordedRecall.score
      });
    }
  }

  // 4. Composition: splice two relevant replies at an observed shared token.
  const focusTokens = focus.map(f => ({
    f,
    seg: tokenizer.segment(f.doc.rec.reply, { learn: false }),
    keys: language.keyList(f.doc.rec.reply)
  }));
  for (let a = 0; a < focusTokens.length; a++) {
    for (let b = 0; b < focusTokens.length; b++) {
      if (a === b) continue;
      const A = focusTokens[a], B = focusTokens[b];
      for (let i = 0; i < A.keys.length; i++) {
        const j = B.keys.indexOf(A.keys[i]);
        if (j < 0 || j >= B.keys.length - 1) continue;
        if (i === A.keys.length - 1 && j === 0) continue;
        const text = A.seg.slice(0, i + 1).map(t => t.text).join('') + B.seg.slice(j + 1).map(t => t.text).join('');
        const shared = (i > 0 && j > 0 && A.keys[i - 1] === B.keys[j - 1]) ? 0.18 : 0;
        push(text, 'composed', 0.35 + 0.45 * (A.f.score + B.f.score) / 2 + shared, [A.f.doc.id, B.f.doc.id], { origin: 'splice' });
      }
      // Clause recombination: first clause of A, last clause of B.
      const splitA = A.f.doc.rec.reply.split(/(?<=[.!?…])\s+/).filter(Boolean);
      const splitB = B.f.doc.rec.reply.split(/(?<=[.!?…])\s+/).filter(Boolean);
      if (splitA.length > 1 || splitB.length > 1) {
        if (splitA[0] && splitB.at(-1) && signature(splitA[0]) !== signature(splitB.at(-1))) {
          push(splitA[0] + ' ' + splitB.at(-1), 'composed', 0.32 + 0.4 * (A.f.score + B.f.score) / 2, [A.f.doc.id, B.f.doc.id], { origin: 'clauses' });
        }
      }
    }
  }

  // 5. Associative generation from learned transitions guided by input
  // associations, neural readout and the seed. This is the novel-composition path.
  // Start-token associations: direct input->reply evidence plus one-hop
  // concept neighbors so unfamiliar inputs still find a supported opening.
  const inputAssoc = new Map();
  const inputContent = [...new Set(language.contentKeys(inputKeys))].slice(0, 8);
  for (const k of inputContent) {
    const row = language.inputReply.get('r:' + k);
    if (row) for (const [rk, w] of row) inputAssoc.set(rk, (inputAssoc.get(rk) || 0) + Math.log1p(w));
  }
  for (const k of inputContent) {
    const neighbors = language.concepts.get(k);
    if (!neighbors) continue;
    const top = [...neighbors].filter(([n, w]) => n.trim() && w > 0 && !inputContent.includes(n))
      .sort((a, b) => b[1] - a[1]).slice(0, 4);
    const rowMax = top.length ? top[0][1] : 1;
    for (const [n, w] of top) {
      const row = language.inputReply.get('r:' + n);
      if (!row) continue;
      const discount = 0.35 * (Math.log1p(w) / Math.log1p(rowMax));
      for (const [rk, rw] of row) inputAssoc.set(rk, (inputAssoc.get(rk) || 0) + discount * Math.log1p(rw));
    }
  }
  const keyToId = new Map();
  const idToKey = new Map();
  for (const doc of language.docs) {
    for (const tok of doc.replyTokens) {
      if (tok.id !== UNK_ID && !keyToId.has(tok.key)) keyToId.set(tok.key, tok.id);
      if (tok.id !== UNK_ID && !keyToId.has(tok.text)) keyToId.set(tok.text, tok.id);
      if (tok.id !== UNK_ID && !idToKey.has(tok.id)) idToKey.set(tok.id, tok.key);
      if (tok.id !== UNK_ID && !idToKey.has(tok.id) && tok.key !== tok.text) idToKey.set(tok.id, tok.text);
    }
  }
  const guideBias = id => {
    if (!profile || !profile.keys || !profile.keys.length) return 0;
    const key = idToKey.get(id);
    return key ? (profile.tokenBias.get(key) || 0) : 0;
  };
  const hasGuideTarget = !!(profile && profile.keys && profile.keys.length && profile.length && profile.length.target !== null && profile.length.target !== undefined);
  const lengthFitFor = count => {
    if (!hasGuideTarget) return 0.5;
    const tol = profile.length.tolerance ?? 1;
    return Math.exp(-Math.abs(count - profile.length.target) / (tol + 1));
  };
  const allIds = [...new Set(language.docs.flatMap(d => d.replyIds))];
  const bosRow = language.cont.get(BOS_ID);
  const bosIds = new Set();
  const bosStartWeights = [];
  if (bosRow) {
    for (const [id, count] of bosRow) {
      if (id === BOS_ID || id === EOS_ID || id === UNK_ID) continue;
      bosIds.add(id);
      const key = idToKey.get(id);
      const assoc = key !== undefined ? (inputAssoc.get(key) || 0) : 0;
      const gb = key !== undefined ? (profile?.tokenBias.get(key) || 0) : 0;
      bosStartWeights.push([id, 0.4 + Math.log1p(count) + 0.8 * assoc + 0.8 * gb]);
    }
  }
  const generateChain = (streamSeed, bosOnly = false) => {
    const r = makeRng(streamSeed);
    const outIds = [];
    let prev2 = null, prev1 = null;
    // Primary surface realisation starts only from learned BOS sentence
    // starters so a leading article survives. Non-BOS starts are kept as
    // fragmentary uncertainty alternatives and are never primary answers.
    let startWeights;
    if (bosOnly) {
      startWeights = bosStartWeights.slice();
    } else {
      startWeights = [];
      for (const [key, w] of inputAssoc) {
        const id = keyToId.get(key);
        if (id !== undefined) startWeights.push([id, 0.4 + w + 0.8 * (profile?.tokenBias.get(key) || 0)]);
      }
      if (!startWeights.length && profile && profile.keys.length) {
        for (const [key, b] of profile.tokenBias) {
          const id = keyToId.get(key);
          if (id !== undefined) startWeights.push([id, 0.4 + 1.2 * b]);
        }
      }
      if (!startWeights.length) {
        for (const [key, w] of language.unigram) {
          const id = Number(key.slice(2));
          if (id === BOS_ID || id === EOS_ID || id === UNK_ID) continue;
          startWeights.push([id, Math.log1p(w)]);
        }
      }
    }
    if (!startWeights.length) return null;
    const softPick = list => {
      const max = Math.max(...list.map(x => x[1]));
      let total = 0;
      const probs = list.map(([id, s]) => { const p = Math.exp((s - max) / 0.7); total += p; return [id, p]; });
      let x = r.next() * total;
      for (const [id, p] of probs) { x -= p; if (x <= 0) return id; }
      return probs[0][0];
    };
    let first = softPick(startWeights.map(([id, w]) => [id, w + cfg.neuralGain * neuralAlignIds([id])]));
    outIds.push(first);
    prev1 = first;
    for (let step = 0; step < 18; step++) {
      const options = language.transitions(prev2, prev1, 12);
      if (!options.length) break;
      const list = options.map(([id, w]) => {
        const neuralBias = cfg.neuralGain * neuralAlignIds([id]);
        const rep = outIds.includes(id) ? -0.8 : 0;
        // Guidance-conditioned chain: learned guidance associations bias the
        // next token, and the learned length target steers the stop choice.
        if (id === EOS_ID) {
          const eos = hasGuideTarget ? 1.4 * (lengthFitFor(outIds.length) - 0.5) : 0.15;
          return [id, 0.45 * Math.log1p(w) + eos];
        }
        const gb = 0.9 * cfg.guidanceGain * guideBias(id);
        return [id, 0.45 * Math.log1p(w) + 0.9 * neuralBias + gb + rep];
      });
      const next = softPick(list);
      if (next === EOS_ID) break;
      if (next === UNK_ID) break;
      outIds.push(next);
      prev2 = prev1; prev1 = next;
      if (tokenizer.decode(outIds).length > 140) break;
    }
    const text = tokenizer.decode(outIds).trim();
    if (!text || text.length > 160) return null;
    return { text, ids: outIds, startedAtBos: bosIds.has(first) };
  };
  const chainBase = 0.5 + 0.3 * (focus[0]?.score || 0);
  const bosChain = generateChain(((seed >>> 0) + 0x2545f491) >>> 0, true);
  if (bosChain) {
    push(bosChain.text, 'generated', chainBase, docsForIds(language, bosChain.ids), { origin: 'transitions' });
  }
  const chainCount = 4;
  for (let s = 0; s < chainCount; s++) {
    const chain = generateChain(((seed >>> 0) + Math.imul(s + 1, 0x9e3779b1)) >>> 0);
    if (!chain) continue;
    const sources = docsForIds(language, chain.ids);
    push(chain.text, 'generated', chainBase, sources, {
      origin: 'transitions', fragmentary: chain.startedAtBos ? undefined : true
    });
  }

  // 5b. Apply learned correction rewrites (bounded) to every candidate built so
  // far, so a correction can transfer to new inputs through any structure.
  if (language.editRules?.length) {
    const baseCount = candidates.length;
    for (let i = 0; i < baseCount; i++) {
      const c = candidates[i];
      const res = language.applyEditRules(c.text);
      if (!res.applied.length) continue;
      const ruleExps = [];
      for (const a of res.applied) {
        const rule = language.editRules.find(r => r.id === a.id);
        if (rule) ruleExps.push(...rule.experiences);
      }
      const conf = Math.max(...res.applied.map(a => a.confidence || 0));
      push(res.text, 'edited', c.base * (0.85 + 0.12 * conf), [...c.experienceIds, ...ruleExps], {
        origin: 'correction-rule', applied: res.applied,
        correctionRuleIds: res.applied.map(a => a.id)
      });
    }
  }

  // Direct taught-pair evidence: an exact or near-exact input match marks the
  // taught reply signature as a direct match, independent of route provenance.
      const directTiers = new Map();
  for (const doc of language.docs) {
    // With temporal knowledge on, a dated query is separate from the plain
    // taught input; with it off, the date is stripped and the query is treated
    // like the same current query.
    const tier = inputMatchTier(useTemporal ? rawInputText : inputText, doc.rec.input);
    if (!tier) continue;
    const replySig = signature(doc.rec.reply);
    if (!replySig) continue;
    const entry = directTiers.get(replySig) || { tier, docIds: [] };
    if (tier === 'exact' && entry.tier !== 'exact') {
      entry.tier = 'exact'; entry.docIds = [doc.id];
    } else if (entry.tier === tier) {
      if (!entry.docIds.includes(doc.id)) entry.docIds.push(doc.id);
    }
    directTiers.set(replySig, entry);
  }
  const factSigs = new Set(candidates.filter(c => c.factMatch).map(c => signature(c.text)));
  const recallTiers = new Map();
  if (rewordedRecall) {
    for (const doc of rewordedRecall.docs) {
      const replySig = signature(doc.rec.reply);
      const entry = recallTiers.get(replySig) || { tier: 'reworded', docIds: [] };
      if (!entry.docIds.includes(doc.id)) entry.docIds.push(doc.id);
      recallTiers.set(replySig, entry);
    }
  }
  for (const c of candidates) {
    c.directMatch = directTiers.get(signature(c.text)) || recallTiers.get(signature(c.text)) || null;
    // A single distinct fact answer is direct evidence. Conflicting fact
    // answers keep directMatch empty so the normal confidence path decides.
    if (!c.directMatch && c.factMatch && factSigs.size === 1) {
      c.directMatch = { tier: 'fact', docIds: c.experienceIds.slice() };
    }
  }

  if (!candidates.length) {
    return {
      status: 'cannot-construct', chosen: null, candidates: [], seed, unfamiliar,
      statusText: 'Learned language exists, but no reply could be built from it yet. Teach a few more examples.',
      retrieval: {
        broadened, indirect: indirectEvidence.slice(0, 6), scoredDocs: scoredDocs.length,
        mode: useEpisodic ? 'indexed' : 'linear', totalDocs: language.docs.length,
        evaluatedDocs: docPool.length, candidateDocs: docPool.length,
        skippedDocs: Math.max(0, language.docs.length - docPool.length),
        postingsQueried: episodicQuery?.stats?.postingsQueried || 0
      },
      episodic: useEpisodic ? { ...episodicQuery.stats, scoredDocs: scoredDocs.length } : {
        mode: 'linear', totalDocs: language.docs.length, candidateDocs: docPool.length,
        evaluatedDocs: docPool.length, skippedDocs: 0, postingsQueried: 0, reduction: 0, scoredDocs: scoredDocs.length
      },
      neural: { mode: neuralMode, energyBefore: neuralCtx.energyBefore, energyAfter: neuralCtx.energyAfter ?? neuralCtx.energyBefore }
    };
  }

  // 6. Score all candidates.
  // Coverage bonus: a novel candidate that explains more input content keys
  // than any verbatim stored reply earns a composition bonus.
  const coverageKeys = [...new Set(language.contentKeys(inputKeys))];
  let bestVerbatimCoverage = 0;
  for (const c of candidates) {
    const replySet = new Set(language.contentKeys(language.keyList(c.text)));
    c.coverage = coverageKeys.reduce((n, k) => n + (replySet.has(k) ? 1 : 0), 0);
    if (c.verbatim && c.coverage > bestVerbatimCoverage) bestVerbatimCoverage = c.coverage;
  }
  const bestNonVerbatimCoverage = candidates.reduce((m, c) => c.verbatim ? m : Math.max(m, c.coverage || 0), 0);
  const recentSigs = recentOutputs.map(signature);
  // Novelty looks only at content keys, and a temporal annotation is query
  // metadata rather than new content whether or not temporal recall is on.
  const noveltyKeySource = parsedTemporal.queryTime !== null ? language.keyList(parsedTemporal.text) : inputKeys;
  const noveltyKeys = [...new Set(language.contentKeys(noveltyKeySource))];
  const noveltyProfile = language.features?.noveltyDetection && typeof language.noveltyProfile === 'function'
    ? language.noveltyProfile(noveltyKeys)
    : { mode: 'off', active: false, status: 'off', score: 0, reason: 'unavailable' };
  // Generic circumstance bucket for learned strategy selection, derived only
  // from computation-trace properties of this turn.
  const strategyBucket = strategyBucketFor({
    novelty: noveltyProfile?.status || 'off',
    coverage: coverageKeys.length ? (bestVerbatimCoverage >= coverageKeys.length ? 'full' : (bestVerbatimCoverage > 0 ? 'partial' : 'none')) : 'empty',
    guidance: profile?.keys?.length ? ((profile.strength ?? 0) >= 0.5 ? 'strong' : 'weak') : 'none',
    context: prevKeys.length > 0,
    plan: !!(subgoalProfile?.active && subgoalProfile.matched),
    constraint: constraintProfile?.active && constraintProfile.matchedRules?.length ? (constraintProfile.decisive ? 'decisive' : 'matched') : 'none',
    temporal: temporalQuery.queryTime !== null ? 'historical' : 'current',
    entity: !!(entityProfile?.resolved && entityProfile.referent)
  });
  for (const c of candidates) {
    const keys = language.keyList(c.text);
    c.relevanceScore = c.baseRelevance || 0;
    c.neuralAlignment = neuralAlignIds(c.contentIds || c.tokenIds);
    c.guidance = language.guidanceScore(keys, guidanceKeys, profile);
    // Correction evidence: boosts corrected forms that match learned scope
    // and discourages the mistaken form in the same scope (never a ban).
    let corr = { score: 0, matches: [], mistakes: [] };
    if (typeof language.correctionEvidence === 'function') {
      try { corr = language.correctionEvidence(c.text); } catch { /* keep base */ }
    }
    const appliedBoost = (c.appliedCorrections || []).reduce((s, a) => s + 0.3 * (a.confidence || 0), 0);
    c.correction = Math.max(-1, Math.min(1.5, corr.score + appliedBoost));
    c.correctionEvidence = { applied: c.appliedCorrections || [], matches: corr.matches, mistakes: corr.mistakes };
    const correctionFactor = Math.max(0.4, Math.min(1.8, 1 + 0.5 * c.correction));
    c.context = typeof language.contextBias === 'function' ? language.contextBias(keys, prevKeys) : 0;
    c.assoc = typeof language.associationScore === 'function' ? language.associationScore(c.text, inputKeys) : 0;
    c.sense = senseProfile && typeof language.senseScoreForProfile === 'function'
      ? language.senseScoreForProfile(keys, senseProfile)
      : 0;
    c.goal = language.features?.goalInference && typeof language.goalCandidate === 'function'
      ? language.goalCandidate(inputKeys, c.text, goalProfile, { gain: cfg.goalGain })
      : { mode: 'off', active: false, applied: false, matched: false, factor: 1, gain: cfg.goalGain, goalId: null, topReplyKey: null, confidence: 0, reason: 'feature-off' };
    c.goalFactor = c.goal?.factor ?? 1;
    c.subgoals = language.features?.subgoalDecomposition && typeof language.subgoalCandidate === 'function'
      ? language.subgoalCandidate(inputKeys, c.text, subgoalProfile, { gain: cfg.subgoalGain })
      : { mode: 'off', active: false, matched: false, factor: 1, gain: cfg.subgoalGain, frameId: null, coverage: 0, matchedSubgoals: 0, subgoalCount: 0, confidence: 0, reason: 'feature-off', dependsOn: [] };
    c.subgoalFactor = c.subgoals?.factor ?? 1;
    c.constraint = language.features?.constraintPropagation && typeof language.constraintCandidate === 'function'
      ? language.constraintCandidate(inputKeys, c.text, constraintProfile, { gain: cfg.constraintGain })
      : { mode: 'off', active: false, applied: false, compatible: null, factor: 1, gain: cfg.constraintGain, requiredCount: 0, satisfiedCount: 0, missingKeys: [], missingCount: 0, confidence: 0, reason: 'feature-off', conflict: false, ruleIds: [] };
    c.constraintFactor = c.constraint?.factor ?? 1;
    c.causal = language.features?.causalHypothesisLearning && typeof language.causalCandidate === 'function'
      ? language.causalCandidate(inputKeys, c.text, causalProfile, { gain: cfg.causalGain })
      : { mode: 'off', active: false, applied: false, matched: false, factor: 1, gain: cfg.causalGain, hypothesisId: null, causeKey: null, effectKey: null, status: null, evidenceLevel: null, confidence: 0, correlationOnly: false, reason: 'feature-off' };
    c.causalFactor = c.causal?.factor ?? 1;
    c.contradiction = typeof language.contradictionCandidate === 'function'
      ? language.contradictionCandidate(keys, contradictionProfile)
      : null;
    c.repetition = repetitionFactor(signature(c.text), recentSigs, { maxPenalty: cfg.maxPenalty, penaltyWindow: cfg.penaltyWindow });
    c.relevance = c.relevanceScore ?? 0;
    // Aggregated multi-hop support for this reply: only paths of two or more
    // hops count, and each path keeps its independence/shared-provenance
    // discount. A reply that names more strongly supported indirect targets
    // explains the input better without letting direct one-hop neighbours win
    // by default.
    let indirectExplain = 0;
    let indirectPaths = [];
    const retrievedCandidate = (c.origins || []).includes('reuse') || (c.baseRelevance ?? 0) > 0;
    if (useAggregatedPaths && indirect && indirect.size && retrievedCandidate) {
      const replyKeys = [...new Set(language.contentKeys(keys))];
      const entries = [];
      for (const k of replyKeys) {
        const h = indirect.get(k);
        if (!h || h.hop < 2 || !(h.weight > 0)) continue;
        // Only independent multi-hop evidence counts; a single provenance
        // chain does not get an extra selection boost beyond its relevance.
        if ((h.independentGroups || 1) < 2) continue;
        const contribution = h.weight * (1 + 0.25 * Math.max(0, (h.independentGroups || 1) - 1)) * (h.sharedDocDiscount ?? 1);
        entries.push({
          target: k, hop: h.hop, weight: +h.weight.toFixed(4), independentGroups: h.independentGroups ?? 1,
          sharedDocDiscount: h.sharedDocDiscount ?? 1, contribution: +contribution.toFixed(4),
          path: h.path, docIds: (h.docIds || []).slice(0, 6)
        });
      }
      entries.sort((a, b) => b.contribution - a.contribution || a.target.localeCompare(b.target));
      const top = entries.slice(0, 3);
      indirectExplain = Math.min(1, top.reduce((n, e) => n + e.contribution, 0));
      indirectPaths = top;
    }
    c.indirectExplain = +indirectExplain.toFixed(4);
    c.indirectPaths = indirectPaths;
    c.indirectBoosted = false;
    // Belief revision: stale claims from corrected/withdrawn evidence are
    // discounted even when another route still constructs their text, and
    // confidence on revised inputs reflects current support versus alternatives.
    let beliefFactor = 1;
    c.belief = null;
    if (language.features?.beliefRevision && typeof language.candidateBelief === 'function') {
      const belief = language.candidateBelief(inputText, c.text);
      if (belief) {
        c.belief = belief;
        if (belief.status === 'superseded' || belief.status === 'retracted') {
          beliefFactor = Math.max(0.1, 1 - cfg.beliefStalePenalty);
        } else if (belief.status === 'active' && belief.revised) {
          beliefFactor = 1 + cfg.beliefConfidenceGain * (belief.confidence - 0.5);
        }
      }
    }
    c.beliefFactor = +beliefFactor.toFixed(4);
    // Temporal knowledge: a claim valid at the query time (or at the latest
    // recorded observation for current queries) is preferred; claims outside
    // their validity interval are discounted. Missing timelines stay neutral.
    let temporalFactor = 1;
    c.temporal = null;
    if (useTemporal && typeof language.temporalCandidate === 'function') {
      c.temporal = language.temporalCandidate(inputText, c.text, {
        queryTime: temporalQuery.queryTime,
        gain: cfg.temporalGain, stalePenalty: cfg.temporalStalePenalty
      });
      temporalFactor = c.temporal.factor;
    }
    c.temporalFactor = +temporalFactor.toFixed(4);
    // Entity continuity: a resolved prior referent boosts replies that name
    // it; unresolved, explicit or missing profiles leave every score neutral.
    let entityFactor = 1;
    c.entityContinuity = null;
    if (language.features?.entityContinuity && entityProfile?.resolved && entityProfile.referent) {
      const replyKeys = new Set(language.contentKeys(keys));
      const matched = replyKeys.has(entityProfile.referent.key);
      c.entityContinuity = {
        mode: entityProfile.mode, referent: entityProfile.referent.key,
        confidence: entityProfile.referent.confidence, matched, sourceTurns: entityProfile.referent.sourceTurns || []
      };
      if (matched) entityFactor = 1 + cfg.entityGain * entityProfile.referent.confidence;
    }
    c.entityFactor = +entityFactor.toFixed(4);
    // Working memory: older still-active goal/entity keys from before the
    // immediately previous turn can lift a reply that reactivates them, but
    // only when the recent-context check did not block the profile.
    let wmFactor = 1;
    c.wm = null;
    if (language.features?.workingMemory && wmProfile?.active && !wmProfile.blockedByRecentContext && wmProfile.focusKeys?.length) {
      const replyKeys = new Set(language.contentKeys(keys));
      const matched = wmProfile.focusKeys.filter(fk => replyKeys.has(fk.key));
      const overlapWeight = matched.reduce((n, fk) => n + (fk.weight || 0), 0);
      const strength = Math.min(1, overlapWeight);
      c.wm = {
        mode: 'working-memory', overlap: +overlapWeight.toFixed(4), strength: +strength.toFixed(4),
        matchedKeys: matched.map(fk => fk.key).slice(0, 6), matchedInput: wmProfile.matchedKeys.slice(0, 6),
        olderGoalTurns: wmProfile.olderGoals.map(g => g.turn).slice(0, 4), unresolved: wmProfile.unresolved.length
      };
      if (strength > 0) wmFactor = 1 + cfg.wmGain * strength;
    }
    c.wmFactor = +wmFactor.toFixed(4);
    // Semantic consolidation: repeated cross-episode input→reply associations
    // boost replies that agree with consolidated links; rare exceptions and
    // missing evidence stay neutral or lower-confidence, never erased.
    const consolidation = scheduler && scheduler.caps?.consolidation === false
      ? { mode: 'scheduled-skip', factor: 1, score: 0, coverage: 0, matched: [], reason: 'scheduler-skipped-consolidation' }
      : (typeof language.consolidationCandidate === 'function'
        ? language.consolidationCandidate(inputKeys, c.text, { gain: cfg.consolidationGain })
        : { mode: 'off', factor: 1, score: 0, coverage: 0, matched: [], reason: 'unavailable' });
    c.consolidation = consolidation;
    c.consolidationFactor = consolidation.factor;
    // Interference management: older representative evidence on an input gets
    // a bounded retention factor when newer conflicting evidence outgrows it.
    const interference = typeof language.interferenceCandidate === 'function'
      ? language.interferenceCandidate(inputKeys, c.text, { gain: cfg.interferenceGain })
      : { mode: 'off', factor: 1, risk: 0, reason: 'unavailable' };
    c.interference = interference;
    c.interferenceFactor = interference.factor;
    // Spaced internal replay: a due replayed document gives a bounded,
    // transient boost to replies citing it; store counts stay untouched.
    let replayFactor = 1;
    c.replay = null;
    if (language.features?.spacedReplay && replayProfile?.mode === 'spaced' && Array.isArray(replayProfile.entries) && c.experienceIds?.length) {
      const candidateKey = [...new Set(keys.filter(k => language._isLexicalKey(k)))].join(' ');
      const matched = replayProfile.entries.filter(e => e.strength > 0 && e.replyKey && e.replyKey === candidateKey && c.experienceIds.includes(e.docId))
        .sort((a, b) => b.strength - a.strength || a.docId.localeCompare(b.docId));
      if (matched.length) {
        const strength = Math.min(1, matched.reduce((n, e) => n + e.strength, 0));
        const reps = Math.max(...matched.map(e => e.reps || 0));
        c.replay = {
          mode: 'spaced', matchedDocIds: matched.map(e => e.docId).slice(0, 4), strength: +strength.toFixed(4), reps,
          boost: +(cfg.replayGain * strength).toFixed(4)
        };
        replayFactor = 1 + cfg.replayGain * strength;
      }
    }
    c.replayFactor = +replayFactor.toFixed(4);
    // Novelty detection: reuse of a verbatim stored reply is discounted for
    // novel or new-pairing inputs so compositional candidates can compete;
    // known inputs stay neutral and the discount never removes a candidate.
    let noveltyFactor = 1;
    c.novelty = null;
    if (noveltyProfile?.active) {
      let factor = 1;
      let reason = 'neutral';
      // Only discount verbatim reuse that is still competitive on input
      // coverage; a low-coverage stored reply is already handled by the
      // composition/coverage bonus and must not be double-penalized.
      const unknownShare = noveltyProfile.keyCount ? (noveltyProfile.unknownCount || 0) / noveltyProfile.keyCount : 0;
      const novelShareEligible = noveltyProfile.status !== 'novel' || unknownShare >= 0.25;
      // Do not discount a reuse that is already grounded by an active contextual
      // sense or by a learned typo-tolerant template; those are not blind reuse.
      const groundedReuse = c.sense > 0 || (c.origins || []).includes('fuzzy-template');
      if (c.verbatim && noveltyProfile.score > 0 && c.coverage >= bestNonVerbatimCoverage && novelShareEligible && !groundedReuse) {
        if (noveltyProfile.status === 'novel') { factor = 1 - cfg.noveltyReusePenalty * noveltyProfile.score; reason = 'discount-verbatim-reuse-novel'; }
        else if (noveltyProfile.status === 'paraphrase') { factor = 1 - cfg.noveltyReusePenalty * 0.35 * noveltyProfile.score; reason = 'discount-verbatim-reuse-paraphrase'; }
        else if (noveltyProfile.status === 'rare-known') { factor = 1 - cfg.noveltyReusePenalty * 0.25 * noveltyProfile.score; reason = 'discount-verbatim-reuse-rare'; }
      }
      noveltyFactor = Math.max(0.2, factor);
      c.novelty = {
        mode: 'distributional', status: noveltyProfile.status, score: noveltyProfile.score,
        verbatim: !!c.verbatim, factor: +noveltyFactor.toFixed(4), reason
      };
    }
    c.noveltyFactor = +noveltyFactor.toFixed(4);
    // Source reliability weights supporting citations by their observed
    // confirmation/correction history. Unknown or uncited sources stay 1.
    const source = language.features?.sourceReliability && typeof language.sourceWeightFor === 'function'
      ? language.sourceWeightFor(c.experienceIds, { gain: cfg.sourceReliabilityGain, neutral: cfg.sourceNeutral }, c.text)
      : { factor: 1, reliability: cfg.sourceNeutral, sources: [] };
    c.sourceFactor = source.factor;
    c.sourceReliability = source.reliability;
    c.sources = source.sources;
    // Error attribution: apply learned wrong-key or traced origin discounts
    // from real corrections to candidate scoring (normalized below).
    const attribution = attributionFactorFor(c, { language, attributionState: options.attributionState, options: cfg });
    c.attributionFactor = attribution.factor;
    c.attributionReason = attribution.reason;
    c.attributionMatchedKeys = attribution.matchedKeys;
    c.attributionOrigin = attribution.origin;
    // Cross-turn credit: learned negative credit from selective delayed
    // corrections discounts candidate replies containing credited keys.
    const credit = creditFactorFor(c, { language, creditState: options.creditState, options: cfg });
    c.creditFactor = credit.factor;
    c.creditReason = credit.reason;
    c.creditMatchedKeys = credit.matchedKeys;
    c.creditTotalNegative = credit.totalNegative;
    // Learned strategy selection over generic generation families.
    const strategy = strategyFactorForCandidate(c, {
      language, strategyState: options.strategyState, bucket: strategyBucket, options: cfg
    });
    c.strategyFamily = strategy.family;
    c.strategyFamilies = strategy.families;
    c.strategySelectedFamily = strategy.selectedFamily;
    c.strategyFactor = strategy.factor;
    c.strategyReliability = strategy.reliability;
    c.strategyGlobalReliability = strategy.globalReliability;
    c.strategyConfidence = strategy.confidence;
    c.strategyUncertainty = strategy.uncertainty;
    c.strategySource = strategy.source;
    c.strategyEvidenceCount = strategy.evidenceCount;
    c.strategyDelta = strategy.delta;
    c.strategyReason = strategy.reason;
    c.strategyBucket = strategyBucket;
    // Feature 38: incremental self-supervised key prediction factor.
    const selfSupervised = selfSupervisedCandidateFactor(c, {
      language, inputKeys, state: options.selfSupervisedState, options: cfg
    });
    c.selfSupervisedFactor = selfSupervised.factor;
    c.selfSupervisedMatchedKeys = selfSupervised.matchedKeys;
    c.selfSupervisedReason = selfSupervised.reason;
    c.selfSupervisedPrediction = selfSupervised.prediction;
    c.selfSupervisedConfidence = selfSupervised.confidence;
    // Neuromodulator layer: bounded serotonin value gate and acetylcholine
    // attention gate multiply candidate factors relative to the strongest
    // candidate. Neutral baseline levels leave every factor exactly 1.
    const chemistry = chemistryCandidateFactor(c, {
      featureOn: !!language.features?.neurochemistry, state: options.chemistryState || null
    });
    c.chemistryFactor = chemistry.factor;
    c.chemistryReason = chemistry.reason;
    c.chemistrySupport = chemistry.support;
    c.chemistryCoverage = chemistry.coverage;
    // Bound frame variables are role substitutions, not class slots; do not
    // apply the mismatch penalty to repeated-variable binding frames.
    const abstractionFactor = c.abstractionFit < 0 && language.features?.conceptAbstraction && !(c.bindings && c.bindings.length)
      ? cfg.abstractionMismatchPenalty : 1;
    // One covered input key is ordinary alignment; only extra concepts that
    // no single verbatim reply explains together earn the composition bonus.
    const coverageBonus = 1 + cfg.compositionGain * Math.max(0, c.coverage - Math.max(1, bestVerbatimCoverage));
    c.final = c.base
      * abstractionFactor
      * (1 + 1.8 * c.neuralAlignment * (neuralMode === 'off' ? 0 : cfg.neuralGain))
      * (1 + cfg.guidanceGain * c.guidance)
      * (1 + cfg.associationGain * c.assoc)
      * coverageBonus
      * correctionFactor
      * (1 + 0.22 * c.context)
      * (1 + cfg.senseGain * c.sense)
      * c.goalFactor
      * c.subgoalFactor
      * c.constraintFactor
      * c.causalFactor
      * (c.contradiction?.factor ?? 1)
      * (1 + cfg.phraseGain * (c.phrase ? 1.8 : 0))
      * (1 + cfg.roleGain * (c.role ? 0.1 : 0))
      * (1 + cfg.agreementGain * (c.agreement ? 0.2 : 0))
      * (1 + cfg.analogyGain * (c.analogy ? 0.1 : 0))
      * beliefFactor
      * temporalFactor
      * entityFactor
      * wmFactor
      * c.interferenceFactor
      * c.replayFactor
      * source.factor
      * c.repetition
      * (c.verbatim ? 0.94 : 1);
  }
  // Consolidation is a relative association preference: normalize by the
  // weakest candidate factor so a boost shared by every candidate (which
  // carries no choice signal) cannot act as a global temperature shift.
  const minConsolidation = candidates.reduce((m, c) => Math.min(m, c.consolidationFactor ?? 1), Infinity);
  // Novelty factors are discounts (<=1); normalize by the largest factor so
  // a discount shared by every candidate cannot sharpen selection globally.
  const maxNovelty = candidates.reduce((m, c) => Math.max(m, c.noveltyFactor ?? 1), 0);
  // Constraint factors are relative: normalize by the largest factor so a
  // requirement shared by every candidate (which carries no choice signal)
  // cannot act as a global temperature shift.
  const maxConstraint = candidates.reduce((m, c) => Math.max(m, c.constraintFactor ?? 1), 0);
  const maxCausal = candidates.reduce((m, c) => Math.max(m, c.causalFactor ?? 1), 0);
  const maxAttribution = candidates.reduce((m, c) => Math.max(m, c.attributionFactor ?? 1), 0);
  const maxCredit = candidates.reduce((m, c) => Math.max(m, c.creditFactor ?? 1), 0);
  const maxSelfSupervised = candidates.reduce((m, c) => Math.max(m, c.selfSupervisedFactor ?? 1), 0);
  const maxChemistry = candidates.reduce((m, c) => Math.max(m, c.chemistryFactor ?? 1), 0);
  for (const c of candidates) {
    const raw = c.consolidationFactor ?? 1;
    const normalized = minConsolidation > 0 ? raw / minConsolidation : 1;
    c.consolidationFactorNormalized = +normalized.toFixed(4);
    const rawNovelty = c.noveltyFactor ?? 1;
    const novNorm = maxNovelty > 0 ? rawNovelty / maxNovelty : 1;
    c.noveltyFactorNormalized = +novNorm.toFixed(4);
    const rawConstraint = c.constraintFactor ?? 1;
    const constraintNorm = maxConstraint > 0 ? rawConstraint / maxConstraint : 1;
    c.constraintFactorNormalized = +constraintNorm.toFixed(4);
    const rawCausal = c.causalFactor ?? 1;
    const causalNorm = maxCausal > 0 ? rawCausal / maxCausal : 1;
    c.causalFactorNormalized = +causalNorm.toFixed(4);
    const rawAttribution = c.attributionFactor ?? 1;
    const attributionNorm = maxAttribution > 0 ? rawAttribution / maxAttribution : 1;
    c.attributionFactorNormalized = +attributionNorm.toFixed(4);
    const rawCredit = c.creditFactor ?? 1;
    const creditNorm = maxCredit > 0 ? rawCredit / maxCredit : 1;
    c.creditFactorNormalized = +creditNorm.toFixed(4);
    const rawSelfSupervised = c.selfSupervisedFactor ?? 1;
    const selfSupervisedNorm = maxSelfSupervised > 0 ? rawSelfSupervised / maxSelfSupervised : 1;
    c.selfSupervisedFactorNormalized = +selfSupervisedNorm.toFixed(4);
    const rawChemistry = c.chemistryFactor ?? 1;
    const chemistryNorm = maxChemistry > 0 ? rawChemistry / maxChemistry : 1;
    c.chemistryFactorNormalized = +chemistryNorm.toFixed(4);
    c.final *= normalized * novNorm * constraintNorm * causalNorm * attributionNorm * creditNorm * selfSupervisedNorm * chemistryNorm * (c.strategyFactor ?? 1);
  }
  // Indirect evidence changes selection only when one retrieved candidate
  // explains the input distinctly better than every other retrieved candidate.
  // Dense concept graphs otherwise give almost every reply a similar
  // multi-hop trace; requiring a 1.35x margin over the runner-up keeps that
  // weak shared signal from perturbing unrelated decisions.
  if (useAggregatedPaths) {
    const eligible = candidates
      .filter(c => c.indirectExplain > 0 && ((c.origins || []).includes('reuse') || (c.baseRelevance ?? 0) > 0))
      .sort((a, b) => b.indirectExplain - a.indirectExplain || a.text.localeCompare(b.text));
    if (eligible.length) {
      const best = eligible[0];
      const runnerUp = eligible[1]?.indirectExplain || 0;
      if (best.indirectExplain >= 0.35 && best.indirectExplain > 1.35 * runnerUp) {
        best.indirectBoosted = true;
        best.final *= 1 + cfg.multiHopGain * best.indirectExplain;
      }
    }
  }
  let competition = { ...COMPETITION_OFF };
  if (language.features?.candidateCompetition) {
    for (const c of candidates) c.competitionFactor = 1;
    competition = runCandidateCompetition(candidates, { gain: cfg.competitionGain });
    if (competition.applied && competition.winnerIndex >= 0) {
      const w = candidates.find(c => c.text === competition.winner);
      if (w) w.competitionFactor = competition.factor;
    }
  }
  // Feature 32: bounded iterative refinement of provisional candidates.
  // Feature 39 may cap the rounds for the active resource budget.
  const scheduledRounds = scheduler && Number.isInteger(scheduler.caps?.refinementMaxRounds)
    ? Math.min(cfg.refinementMaxRounds, scheduler.caps.refinementMaxRounds) : cfg.refinementMaxRounds;
  const refinement = refineCandidatePool(candidates, {
    language, inputKeys, prevKeys, entityResolved: !!(entityProfile?.resolved && entityProfile.referent),
    options: { refinementPenalty: cfg.refinementPenalty, refinementMaxRounds: scheduledRounds, refinementMinFactor: cfg.refinementMinFactor }
  });
  candidates.sort((a, b) => b.final - a.final || a.text.localeCompare(b.text));
  // Retracted evidence may stay visible in diagnostics, but it must not win a
  // reply when any non-retracted candidate exists.
  const usableCandidates = candidates.filter(c => c.belief?.status !== 'retracted');
  const selectionBase = usableCandidates.length ? usableCandidates : candidates;
  // An exact direct taught match wins over majority/generic candidates; if no
  // exact match exists, a near-exact direct match wins. All direct replies for
  // the same input stay selectable so seeded variation and evidence features
  // still operate inside the matched tier.
  const primaryCandidates = selectionBase.filter(c => !c.fragmentary);
  const exactDirect = primaryCandidates.filter(c => c.directMatch?.tier === 'exact');
  const factDirect = primaryCandidates.filter(c => c.factMatch);
  const rewordedDirect = exactDirect.length || factDirect.length ? [] : primaryCandidates.filter(c => c.directMatch?.tier === 'reworded');
  const nearDirect = exactDirect.length || factDirect.length || rewordedDirect.length ? [] : primaryCandidates.filter(c => c.directMatch?.tier === 'near');
  const lexicalDirectPool = exactDirect.length ? exactDirect : (factDirect.length ? factDirect : (rewordedDirect.length ? rewordedDirect : (nearDirect.length ? nearDirect : null)));
  const directPoolTier = exactDirect.length ? 'exact' : (factDirect.length ? 'fact' : (rewordedDirect.length ? 'reworded' : (nearDirect.length ? 'near' : null)));
  const recallPool = directPoolTier === 'exact' ? exactDirect : (directPoolTier === 'reworded' ? rewordedDirect : (directPoolTier === 'near' ? nearDirect : null));
  const directPool = engineOnly ? null : lexicalDirectPool;
  // Candidate-engine ranking before any direct recall pool forces a tier.
  // This is the network's own top choice and the margin over the runner-up.
  const engineRanked = primaryCandidates.length ? primaryCandidates : selectionBase;
  const engineTop = engineRanked[0] || null;
  const engineRunner = engineTop ? (engineRanked.find(c => signature(c.text) !== signature(engineTop.text)) || null) : null;
  const engineChoice = engineTop ? {
    text: engineTop.text,
    final: +engineTop.final.toFixed(6),
    runnerUpText: engineRunner ? engineRunner.text : null,
    runnerUpFinal: engineRunner ? +engineRunner.final.toFixed(6) : null,
    margin: engineRunner ? +(engineTop.final - engineRunner.final).toFixed(6) : null,
    marginRatio: engineRunner ? +((engineTop.final - engineRunner.final) / (Math.abs(engineTop.final) || 1)).toFixed(6) : null,
    candidateCount: engineRanked.length,
    neural: +engineTop.neuralAlignment.toFixed(4),
    directTier: engineTop.directMatch?.tier || null
  } : null;
  // When every input key is unknown there is no learned frame to protect, so
  // fragmentary chains remain selectable alternatives for exploration. If any
  // input key is known, only coherent BOS-started candidates are primary.
  const allInputUnknown = !!(noveltyProfile?.active && Array.isArray(noveltyProfile.keys)
    && noveltyProfile.keys.length > 0 && noveltyProfile.keys.every(k => k.status === 'unknown'));
  // Engine-first competition: the network's own top candidate may answer a
  // direct recall question only when it is one of that question's direct
  // recall candidates and clears the calibrated recall floors. A fact-route
  // question with one distinct fact answer may be decided by the engine only
  // when its top candidate is that exact unique fact answer and clears the
  // separate fact floors, so the answer text cannot change. Reasoning modules,
  // stored layers and conflict paths are untouched.
  const uniqueFactCandidate = factDirect.length === 1 ? factDirect[0] : null;
  const topIsUniqueFact = !!(uniqueFactCandidate && engineTop && signature(engineTop.text) === signature(uniqueFactCandidate.text));
  const gateMarginRatio = engineChoice ? (engineChoice.marginRatio ?? 1) : 0;
  // A direct recall tier with two or more distinct reply texts is ambiguous;
  // the engine gate must not collapse that choice to one seeded winner.
  const recallDistinctReplies = recallPool ? new Set(recallPool.map(c => signature(c.text))).size : 0;
  let gateReason = 'not-recall';
  if (engineOnly) gateReason = 'engine-only';
  else if (recallPool) {
    if (!engineTop || !recallPool.includes(engineTop)) gateReason = 'top-not-recall';
    else if (recallDistinctReplies > 1) gateReason = 'ambiguous-recall';
    else if ((engineChoice?.final ?? 0) < RECALL_ENGINE_GATE.scoreFloor) gateReason = 'low-score';
    else if (gateMarginRatio < RECALL_ENGINE_GATE.marginRatioFloor) gateReason = 'small-margin';
    else gateReason = 'passed';
  } else if (topIsUniqueFact) {
    if ((engineChoice?.final ?? 0) < FACT_ENGINE_GATE.scoreFloor) gateReason = 'fact-low-score';
    else if (gateMarginRatio < FACT_ENGINE_GATE.marginRatioFloor) gateReason = 'fact-small-margin';
    else gateReason = 'passed-fact';
  }
  const engineDecided = !engineOnly && (gateReason === 'passed' || gateReason === 'passed-fact');
  const selectionCandidates = engineOnly
    ? engineRanked
    : (engineDecided ? [engineTop] : (directPool || ((allInputUnknown || !primaryCandidates.length) ? selectionBase : primaryCandidates)));

  // Evidence confidence lowers exploration temperature: strong guidance or
  // neural alignment makes the preferred candidate steadier, while a weak
  // or neutral profile keeps seeded variety. Adaptive exploration uses this
  // pre-pool confidence plus novelty and observed outcomes to choose a
  // bounded pool size and temperature multiplier before seeded selection.
  const evidenceConfidenceFor = (c, conflictedFlag) => {
    const guideMag = Math.min(1, Math.abs(c.guidance || 0) / 2);
    const alignMag = neuralMode === 'off' ? 0 : Math.max(0, Math.min(1, (c.neuralAlignment || 0) * cfg.neuralGain));
    const senseStrength = senseProfile && senseProfile.active
      ? Math.max(0, Math.min(1, senseProfile.active.reduce((n, a) => n + a.match * a.weight, 0)))
      : 0;
    const goalStrength = c.goal?.applied && c.goal?.matched ? Math.min(1, c.goal.confidence || 0) : 0;
    const relationStrength = c.relation ? 1 : 0;
    const bindingStrength = (language.features?.compositionalBinding && (c.bindings || []).length) ? 1 : 0;
    const phraseStrength = c.phrase ? Math.min(1, (c.phrase.followers || []).reduce((n, f) => n + (f.support || 0), 0) / 8) : 0;
    const roleStrength = c.role ? 1 : 0;
    const agreementStrength = c.agreement ? 1 : 0;
    const analogyStrength = c.analogy ? 1 : 0;
    const indirectStrength = c.indirectBoosted ? Math.min(1, c.indirectExplain || 0) : 0;
    const entityStrength = c.entityContinuity?.matched ? Math.min(1, c.entityContinuity.confidence || 0) : 0;
    const wmStrength = c.wm?.strength || 0;
    const temporalStrength = c.temporal && c.temporalFactor > 1 ? Math.min(1, c.temporalFactor - 1) : 0;
    let conf = Math.max(0, Math.min(1, 0.45 * guideMag + 0.8 * alignMag + 0.8 * senseStrength + 0.5 * goalStrength + 0.7 * relationStrength + 0.5 * bindingStrength + 0.5 * phraseStrength + 0.6 * roleStrength + 0.6 * agreementStrength + 0.6 * analogyStrength + 0.5 * indirectStrength + 0.4 * entityStrength + 0.35 * wmStrength + 0.4 * temporalStrength));
    if (conflictedFlag) conf = Math.max(0, conf - 0.5 * Math.max(0.2, contradictionProfile.uncertainty || 0.5));
    else if (unresolvedConflict) conf = Math.max(0, conf - 0.15);
    const novPenalty = noveltyProfile?.active ? cfg.noveltyUncertainty * (noveltyProfile.score || 0) : 0;
    return Math.max(0, conf - novPenalty);
  };
  const unresolvedConflict = !!(contradictionProfile?.active && contradictionProfile.unresolved);
  const preConfidence = evidenceConfidenceFor(selectionCandidates[0], false);
  const exploration = adaptiveExploration({
    featureOn: !!language.features?.adaptiveExploration,
    noveltyScore: noveltyProfile?.active ? (noveltyProfile.score || 0) : 0,
    noveltyStatus: noveltyProfile?.status || 'off',
    confidence: preConfidence,
    state: options.explorationState || null,
    bounds: {
      minPool: cfg.explorationMinPool, basePool: cfg.selectionPool, maxPool: cfg.explorationMaxPool,
      minTempMultiplier: cfg.explorationMinTempMultiplier, maxTempMultiplier: cfg.explorationMaxTempMultiplier
    }
  });
  // 7. Seeded exploration among the strongest supported candidates. The
  // temperature is low relative to score gaps, so a learned preference is
  // usually kept while near-equal supported candidates still vary by seed.
  const scheduledPoolCap = scheduler && Number.isInteger(scheduler.caps?.poolCap) && scheduler.caps.poolCap > 0 ? scheduler.caps.poolCap : null;
  const targetPoolSize = scheduledPoolCap ? Math.min(exploration.poolSize, scheduledPoolCap) : exploration.poolSize;
  const pool = (engineOnly || engineDecided) ? selectionCandidates.slice(0, 1) : selectionCandidates.slice(0, targetPoolSize);
  const top = pool[0].final;
  const topMargin = pool.length > 1 ? (top - pool[1].final) / (top || 1) : 1;
  const poolVariantKeys = new Set(pool.map(c => c.contradiction?.matched ? c.contradiction.replyKey : null).filter(Boolean));
  const conflicted = unresolvedConflict && poolVariantKeys.size >= 2;
  const ambiguous = (pool.length > 1 && topMargin < 0.12 && signature(pool[0].text) !== signature(pool[1].text)) || conflicted;
  const provisionalConfidence = evidenceConfidenceFor(pool[0], conflicted);
  const recentRepeatedFor = c => {
    const sig = signature(c.text);
    if (!sig) return 0;
    return recentSigs.slice(-4).filter(s => s === sig).length;
  };
  let metacognition = metacognitiveFailureProfile({
    featureOn: !!language.features?.metacognitiveFailureDetection,
    candidate: pool[0], candidates, pool,
    noveltyProfile, contradictionProfile, conflicted, unfamiliar, inputKeys,
    duplicateRoutes, recentRepeated: recentRepeatedFor(pool[0])
  });
  const confidence = Math.max(0, Math.min(1, provisionalConfidence - (metacognition.penalty || 0)));
  const noveltyPenalty = noveltyProfile?.active ? cfg.noveltyUncertainty * (noveltyProfile.score || 0) : 0;
  const chemistryTemp = language.features?.neurochemistry && options.chemistryState
    ? chemistryTemperatureMultiplier(options.chemistryState) : 1;
  const temp = Math.max(0.07, cfg.selectionTemperature * exploration.temperatureMultiplier * chemistryTemp * Math.exp(-3 * confidence));
  const explorationProfile = {
    ...exploration, poolSize: targetPoolSize,
    scheduledPoolCap,
    availableCandidates: candidates.length, effectivePoolSize: pool.length,
    effectiveTemperature: +temp.toFixed(4), confidence: +confidence.toFixed(4),
    reason: exploration.reason === 'feature-off' ? 'feature-off' : (exploration.applied ? exploration.reason : 'neutral-exploration')
  };
  let chosen = pool[0];
  let chosenIndex = 0, chosenProbability = 1;
  if (!engineOnly && !engineDecided && pool.length > 1) {
    const weights = pool.map((c, i) => Math.exp((c.final - top) / temp) / (1 + i * 0.08));
    const total = weights.reduce((a, b) => a + b, 0);
    let x = rng.next() * total;
    for (let i = 0; i < pool.length; i++) {
      x -= weights[i];
      if (x <= 0) { chosen = pool[i]; chosenIndex = i; chosenProbability = weights[i] / total; break; }
    }
  }
  // Final metacognitive profile follows the actually chosen candidate when a
  // seeded draw picks another supported reply. Diagnostics stay truthful to
  // the emitted choice.
  if (chosen !== pool[0]) {
    metacognition = metacognitiveFailureProfile({
      featureOn: !!language.features?.metacognitiveFailureDetection,
      candidate: chosen, candidates, pool,
      noveltyProfile, contradictionProfile, conflicted, unfamiliar, inputKeys,
      duplicateRoutes, recentRepeated: recentRepeatedFor(chosen)
    });
  }
  // Calibrated uncertainty: combine evidence strength (weighted supporting
  // documents), consistency (distinct-candidate margin), observed outcomes
  // (corrections, reliability, belief revisions and recent feedback bias),
  // with penalties for distributional novelty and unresolved conflicts.
  // Low confidence stays in calibration details (confidence, unsure, hedged
  // and learned alternatives). The reply itself is one normally written best
  // candidate; raw thresholds are documented in docs/FEATURES.md and never
  // encode domain knowledge.
  let calibration;
  let hedged = false;
  let unsure = false;
  let uncertaintyLevel = 'off';
  if (!language.features?.calibratedUncertainty) {
    calibration = {
      mode: 'off', active: false, confidence: 0, uncertaintyLevel: 'off', unsure: false, hedged: false,
      threshold: cfg.calibrationThreshold, conflictBypass: false, hedgeSuppressed: 'feature-off', alternatives: [],
      components: { evidenceStrength: 0, consistency: 0, outcome: 0, noveltyPenalty: 0, conflictPenalty: 0, outcomeBias: 0 },
      evidenceIds: [], supportSum: 0, revisedDocs: 0, reason: 'feature-off'
    };
  } else {
    const docById = new Map(language.docs.map(doc => [doc.id, doc]));
    const evidenceIds = [...new Set(chosen.experienceIds || [])].slice(0, 16);
    let supportSum = 0, revisedDocs = 0;
    for (const id of evidenceIds) {
      const rec = docById.get(id)?.rec;
      if (!rec) continue;
      supportSum += Math.max(1, Number(rec.support) || 1);
      if (Array.isArray(rec.revisions) && rec.revisions.length > 1) revisedDocs++;
    }
    const evidenceStrength = supportSum / (supportSum + 2);
    const topSig = signature(pool[0].text);
    const rivalSource = directPool ? selectionCandidates : candidates;
    const rival = rivalSource.find(c => signature(c.text) !== topSig);
    const distinctMargin = rival ? Math.max(0, (pool[0].final - rival.final) / (Math.abs(pool[0].final) || 1)) : 0.8;
    const consistency = Math.min(1, distinctMargin / 0.35);
    let outcome = 0.5 + 0.25 * Math.max(-1, Math.min(1, ((chosen.sourceReliability ?? cfg.sourceNeutral) - cfg.sourceNeutral) / Math.max(0.01, 1 - cfg.sourceNeutral)));
    if (chosen.correctionEvidence?.applied?.length) outcome += 0.12;
    if (chosen.correctionEvidence?.mistakes?.length) outcome -= 0.25;
    if (chosen.belief?.status === 'superseded' || chosen.belief?.status === 'retracted') outcome -= 0.35;
    else if (chosen.belief?.status === 'active' && chosen.belief.revised) outcome += 0.08;
    const outcomeBias = Math.max(-0.15, Math.min(0.15, Number(options.calibrationOutcome) || 0));
    outcome = Math.max(0, Math.min(1, outcome + outcomeBias));
    const noveltyScore = noveltyProfile?.active ? (noveltyProfile.score || 0) : 0;
    const conflictUncertainty = (unresolvedConflict && contradictionProfile?.active) ? Math.max(0, contradictionProfile.uncertainty || 0) : 0;
    const noveltyPenalty = cfg.calibrationNoveltyPenalty * noveltyScore;
    const conflictPenalty = cfg.calibrationConflictPenalty * conflictUncertainty;
    // Learned structural construction (typo-tolerant templates, templates,
    // relations, latent roles, temporal recall) is positive evidence that the
    // candidate is grounded in learned structure, not a guess from surface words.
    const originSet = new Set(chosen.origins || []);
    let constructionBonus = 0;
    if (originSet.has('fuzzy-template')) constructionBonus += 0.06;
    for (const tag of ['template', 'relation', 'latent-role', 'temporal']) {
      if (originSet.has(tag)) constructionBonus += 0.06;
    }
    if ((chosen.goalFactor ?? 1) > 1) constructionBonus += 0.06;
    constructionBonus = +Math.min(0.18, constructionBonus).toFixed(4);
    const confidenceCal = Math.max(0, Math.min(0.95, 0.1 + 0.4 * evidenceStrength + 0.35 * consistency + 0.15 * outcome + constructionBonus - noveltyPenalty - conflictPenalty));
    const altCands = [];
    const seenAlt = new Set();
    for (const c of [chosen, ...candidates]) {
      const sig = signature(c.text);
      if (!sig || seenAlt.has(sig)) continue;
      seenAlt.add(sig);
      altCands.push({ text: c.text, final: +c.final.toFixed(4), experienceIds: (c.experienceIds || []).slice(0, 6) });
      if (altCands.length >= 2) break;
    }
    const conflictBypass = conflicted && unresolvedConflict;
    const directTaughtAnswer = !!(chosen.directMatch && chosen.directMatch.tier);
    unsure = confidenceCal < cfg.calibrationThreshold;
    hedged = unsure && !conflictBypass && altCands.length >= 2 && !directTaughtAnswer;
    const hedgeSuppressed = unsure && !hedged
      ? (conflictBypass ? 'conflict-balancing-path' : (directTaughtAnswer && altCands.length >= 2 ? 'direct-taught-match' : 'single-distinct-candidate'))
      : null;
    uncertaintyLevel = confidenceCal < cfg.calibrationThreshold ? 'high' : (confidenceCal < 0.6 ? 'moderate' : 'low');
    calibration = {
      mode: 'calibrated', active: true, confidence: +confidenceCal.toFixed(4), uncertaintyLevel,
      unsure, hedged, threshold: cfg.calibrationThreshold, conflictBypass, hedgeSuppressed,
      alternatives: altCands.map(a => a.text), alternativeFinals: altCands.map(a => a.final),
      components: {
        evidenceStrength: +evidenceStrength.toFixed(4), consistency: +consistency.toFixed(4), outcome: +outcome.toFixed(4),
        noveltyPenalty: +noveltyPenalty.toFixed(4), conflictPenalty: +conflictPenalty.toFixed(4), outcomeBias, constructionBonus
      },
      evidenceIds, supportSum, revisedDocs,
      reason: hedged ? 'low-confidence-learned-alternatives' : (unsure ? 'low-confidence-' + (hedgeSuppressed || 'unhedged') : 'confidence-above-threshold')
    };
  }
  return {
    status: 'ok',
    chosen,
    candidates: candidates.slice(0, 24),
    selection: {
      chosenText: chosen.text,
      engineOnly,
      engineDecided,
      engine: engineChoice,
      engineGate: {
        passed: engineDecided,
        gateKind: gateReason === 'passed-fact' ? 'fact' : 'recall',
        scoreFloor: gateReason === 'passed-fact' ? FACT_ENGINE_GATE.scoreFloor : RECALL_ENGINE_GATE.scoreFloor,
        marginRatioFloor: gateReason === 'passed-fact' ? FACT_ENGINE_GATE.marginRatioFloor : RECALL_ENGINE_GATE.marginRatioFloor,
        topScore: engineChoice ? engineChoice.final : null,
        topMarginRatio: engineChoice ? engineChoice.marginRatio : null,
        topDirectTier: engineChoice ? engineChoice.directTier : null,
        recallPoolTier: directPoolTier === 'fact' ? null : directPoolTier,
        reason: gateReason
      },
      poolSize: pool.length, chosenIndex, chosenProbability: +chosenProbability.toFixed(4),
      temperature: +temp.toFixed(4), temperatureBase: +cfg.selectionTemperature.toFixed(4),
      temperatureMultiplier: +exploration.temperatureMultiplier.toFixed(4),
      confidence: +confidence.toFixed(4), ambiguous, topMargin: +topMargin.toFixed(4),
      calibratedConfidence: calibration.confidence, uncertaintyLevel, unsure, hedged,
      hedgeSuppressed: calibration.hedgeSuppressed ?? null,
      directMatch: chosen.directMatch || null, poolTier: directPool ? (engineDecided ? directPoolTier : (chosen.directMatch?.tier || 'fact')) : null,
      conflicted, variantsInPool: poolVariantKeys.size,
      competition: competition ? {
        mode: competition.mode, active: !!competition.active, decisive: !!competition.decisive,
        applied: !!competition.applied, reason: competition.reason, entrants: competition.entrants,
        pairs: competition.pairs, winnerIndex: competition.winnerIndex, winner: competition.winner || null,
        top: competition.top || null, votesForWinner: competition.votesForWinner, votesForTop: competition.votesForTop,
        evidenceDimensions: competition.evidenceDimensions || [], marginRatio: competition.marginRatio ?? null,
        factor: competition.factor ?? 1, provenance: (competition.provenance || []).slice(0, 6)
      } : null,
      refinement: refinement ? {
        mode: refinement.mode, active: !!refinement.active, rounds: refinement.rounds, maxRounds: refinement.maxRounds,
        stopReason: refinement.stopReason, changed: !!refinement.changed, penalizedCount: refinement.penalizedCount,
        provisional: refinement.provisional || null, refinedTop: refinement.refinedTop || null,
        trace: (refinement.trace || []).map(t => ({ ...t, issues: t.issues.slice() })), bounds: refinement.bounds,
        reason: refinement.reason
      } : null,
      attribution: {
        mode: language.features?.errorAttribution ? 'learned' : 'off', active: !!language.features?.errorAttribution,
        penalizedCandidates: candidates.filter(c => (c.attributionFactor ?? 1) < 1).length,
        minFactor: candidates.reduce((m, c) => Math.min(m, c.attributionFactor ?? 1), 1)
      },
      credit: {
        mode: language.features?.crossTurnCredit ? 'learned' : 'off', active: !!language.features?.crossTurnCredit,
        penalizedCandidates: candidates.filter(c => (c.creditFactor ?? 1) < 1).length,
        minFactor: candidates.reduce((m, c) => Math.min(m, c.creditFactor ?? 1), 1)
      },
      strategy: {
        mode: language.features?.strategySelection ? 'learned' : 'off', active: !!language.features?.strategySelection,
        bucket: strategyBucket,
        boostedCandidates: candidates.filter(c => (c.strategyFactor ?? 1) > 1).length,
        discountedCandidates: candidates.filter(c => (c.strategyFactor ?? 1) < 1).length,
        selectedFamily: chosen.strategySelectedFamily || chosen.strategyFamily || null
      },
      chemistry: {
        mode: language.features?.neurochemistry ? 'chemistry' : 'off', active: !!language.features?.neurochemistry,
        applied: chemistryTemp !== 1 || !!chosen.chemistryReason && chosen.chemistryReason !== 'neutral-baseline' && chosen.chemistryReason !== 'feature-off',
        temperatureMultiplier: +chemistryTemp.toFixed(4),
        chosenFactor: chosen.chemistryFactor ?? 1, chosenNormalizedFactor: chosen.chemistryFactorNormalized ?? 1,
        chosenReason: chosen.chemistryReason || null, chosenSupport: chosen.chemistrySupport ?? 0,
        chosenCoverage: chosen.chemistryCoverage ?? 0,
        boostedCandidates: candidates.filter(c => (c.chemistryFactor ?? 1) > 1).length,
        discountedCandidates: candidates.filter(c => (c.chemistryFactor ?? 1) < 1).length,
        reason: !language.features?.neurochemistry ? 'feature-off' : (chemistryTemp !== 1 ? 'temperature-and-value-gates' : (chosen.chemistryReason || 'neutral-baseline'))
      },
      selfSupervised: {
        mode: language.features?.selfSupervisedLearning ? 'self-supervised' : 'off',
        active: !!language.features?.selfSupervisedLearning,
        applied: (chosen.selfSupervisedFactor ?? 1) > 1,
        factor: chosen.selfSupervisedFactor ?? 1,
        normalizedFactor: chosen.selfSupervisedFactorNormalized ?? 1,
        matchedCount: (chosen.selfSupervisedMatchedKeys || []).length,
        matchedKeys: (chosen.selfSupervisedMatchedKeys || []).slice(0, 8),
        confidence: +(chosen.selfSupervisedConfidence ?? 0).toFixed(4),
        boostedCandidates: candidates.filter(c => (c.selfSupervisedFactor ?? 1) > 1).length,
        reason: chosen.selfSupervisedReason || null
      },
      metacognition: {
        mode: metacognition.mode, active: !!metacognition.active, detected: !!metacognition.detected,
        flagCodes: (metacognition.flagCodes || []).slice(),
        flags: (metacognition.flags || []).map(f => ({ code: f.code, severity: f.severity, evidence: { ...(f.evidence || {}) } })),
        severity: metacognition.severity, penalty: metacognition.penalty,
        confidence: metacognition.confidence, uncertainty: metacognition.uncertainty,
        reason: metacognition.reason
      },
      scheduler: scheduler ? {
        mode: 'scheduled', active: true, level: scheduler.level, workUnits: scheduler.workUnits,
        allocations: { ...(scheduler.allocations || {}) }, caps: { ...(scheduler.caps || {}) },
        executed: (scheduler.executed || []).slice(), skipped: (scheduler.skipped || []).slice(),
        knowledgeRetained: true, reason: scheduler.reason
      } : { mode: 'off', active: false, level: 'generous', knowledgeRetained: true, reason: 'feature-off' },
      exploration: explorationProfile,
      novelty: { mode: noveltyProfile?.mode || 'off', status: noveltyProfile?.status || 'off', score: noveltyProfile?.score || 0, confidencePenalty: +noveltyPenalty.toFixed(4) },
      contradiction: contradictionProfile && contradictionProfile.active ? {
        groupId: contradictionProfile.groupId, kind: contradictionProfile.kind,
        unresolved: contradictionProfile.unresolved, resolved: contradictionProfile.resolved,
        uncertainty: contradictionProfile.uncertainty, scope: contradictionProfile.contextual ? contradictionProfile.contextual.scopeKey : null
      } : null,
      pool: pool.map(c => ({
        text: c.text, final: +c.final.toFixed(4),
        chemistryFactor: c.chemistryFactor ?? 1,
        chemistryFactorNormalized: c.chemistryFactorNormalized ?? 1,
        chemistrySupport: c.chemistrySupport ?? 0,
        chemistryCoverage: c.chemistryCoverage ?? 0
      }))
    },
    retrieval: {
      broadened, indirect: indirectEvidence.slice(0, 6), scoredDocs: scoredDocs.length,
      mode: useEpisodic ? 'indexed' : 'linear', totalDocs: language.docs.length,
      evaluatedDocs: docPool.length, candidateDocs: docPool.length,
      skippedDocs: Math.max(0, language.docs.length - docPool.length),
      postingsQueried: episodicQuery?.stats?.postingsQueried || 0
    },
    episodic: useEpisodic ? { ...episodicQuery.stats, scoredDocs: scoredDocs.length } : {
      mode: 'linear', totalDocs: language.docs.length, candidateDocs: docPool.length,
      evaluatedDocs: docPool.length, skippedDocs: 0, postingsQueried: 0, reduction: 0, scoredDocs: scoredDocs.length
    },
    unfamiliar,
    concepts: typeof language.conceptSummary === 'function' ? language.conceptSummary(inputKeys, 3) : null,
    senses: senseProfile || null,
    goals: goalProfile || null,
    subgoals: subgoalProfile || null,
    constraints: constraintProfile || null,
    causal: causalProfile || null,
    senseSummary: typeof language.senseSummary === 'function' ? language.senseSummary(inputKeys) : null,
    abstractions: typeof language.abstractionSummary === 'function' ? language.abstractionSummary(inputKeys) : null,
    relations: typeof language.relationSummary === 'function' ? language.relationSummary(inputKeys) : null,
    bindings: typeof language.bindingSummary === 'function' ? language.bindingSummary(inputKeys) : null,
    phrases: typeof language.phraseSummary === 'function' ? language.phraseSummary(inputKeys) : null,
    roles: typeof language.latentRoleSummary === 'function' ? language.latentRoleSummary(inputKeys) : null,
    agreements: typeof language.agreementSummary === 'function' ? language.agreementSummary(inputKeys) : null,
    analogies: typeof language.analogySummary === 'function' ? language.analogySummary(inputKeys) : null,
    paths: typeof language.multiHopSummary === 'function' ? language.multiHopSummary(inputKeys) : null,
    contradictions: typeof language.contradictionSummary === 'function' ? language.contradictionSummary(inputKeys, prevKeys) : null,
    beliefs: typeof language.beliefSummary === 'function' ? language.beliefSummary() : null,
    consolidation: typeof language.consolidationSummary === 'function' ? language.consolidationSummary(inputKeys) : null,
    interference: typeof language.interferenceSummary === 'function' ? language.interferenceSummary(inputKeys) : null,
    replay: replayProfile || null,
    novelty: language.features?.noveltyDetection ? noveltyProfile : { ...noveltyProfile, mode: 'off' },
    sources: typeof language.sourceSummary === 'function' ? language.sourceSummary() : null,
    temporal: typeof language.temporalSummary === 'function' ? language.temporalSummary(inputText, temporalQuery.queryTime) : null,
    entities: entityProfile || null,
    workingMemory: wmProfile || null,
          calibration,
      competition,
      refinement,
      hedge: hedged ? { style: 'learned-alternatives', alternativeCount: 2 } : null,
    strategyBucket,
    exploration: explorationProfile,
    metacognition,
    scheduler: scheduler ? {
      mode: 'scheduled', active: true, level: scheduler.level, workUnits: scheduler.workUnits,
      allocations: { ...(scheduler.allocations || {}) }, caps: { ...(scheduler.caps || {}) },
      executed: (scheduler.executed || []).slice(), skipped: (scheduler.skipped || []).slice(),
      knowledgeRetained: true, reason: scheduler.reason, cancellation: false,
      retrievalLimited,
      observed: {
        retrievalDocs: docPool.length, candidates: candidates.length, poolSize: pool.length,
        refinementRounds: refinement?.rounds || 0,
        consolidation: scheduler.caps?.consolidation !== false
      }
    } : {
      mode: 'off', active: false, level: 'generous', knowledgeRetained: true, reason: 'feature-off',
      retrievalLimited: 0,
      observed: { retrievalDocs: docPool.length, candidates: candidates.length, poolSize: pool.length, refinementRounds: refinement?.rounds || 0, consolidation: true }
    },
    guidanceKeys,
    guidance: profile ? {
      keys: profile.keys.map(k => ({ key: k.key, weight: k.weight, docs: k.docs, consistency: k.consistency, conflicted: k.conflicted })),
      conflict: profile.conflict, uncertainty: profile.uncertainty, strength: profile.strength,
      targetLength: profile.length.target, lengthTolerance: profile.length.tolerance,
      targetClauses: profile.clauses.target, sources: profile.sources
    } : null,
    seed,
    neural: {
      mode: neuralMode,
      energyBefore: neuralCtx.energyBefore,
      energyAfter: neuralCtx.energyAfter ?? neuralCtx.energyBefore,
      chosenAlignment: chosen.neuralAlignment
    }
  };
}

function docsForIds(language, ids) {
  const set = new Set(ids);
  const contentIds = new Set();
  for (const doc of language.docs) {
    for (const tok of doc.replyTokens) {
      if (tok.id !== UNK_ID && tok.text.trim()) contentIds.add(tok.id);
    }
  }
  const chainContent = ids.filter(id => id !== UNK_ID && contentIds.has(id)).length;
  const needed = chainContent >= 2 ? 2 : 1;
  const found = [];
  for (const doc of language.docs) {
    let shared = 0;
    for (const tok of doc.replyTokens) {
      if (tok.id !== UNK_ID && tok.text.trim() && set.has(tok.id)) shared++;
    }
    if (shared >= needed) found.push(doc.id);
    if (found.length >= 3) break;
  }
  return found;
}
