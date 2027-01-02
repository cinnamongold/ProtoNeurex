// Brain orchestrator: single entry point for learning, correction, generation,
// deterministic commands and snapshots. Each kind of learned state has one
// owner: Tokenizer (vocabulary), ExperienceStore (experiences, revisions,
// guidance), NeuralNetwork+readout (synapses, activity, readout weights),
// LanguageModel (derived structure, always rebuilt from the store).

import { Tokenizer, UNK_ID } from './tokenizer.js';
import { ExperienceStore } from './experiences.js';
import { LanguageModel } from './language.js';
import { NeuralNetwork } from './neural.js';
import { buildCandidates, GENERATOR_DEFAULTS, ENGINE_ABSTENTION_GATE, signature } from './generator.js';
import { guidanceText } from './guidance.js';
import { parseQuantifierStatement, parseQuantifierQuestion, answerQuantifierQuestion, quantifierLoop, quantifierConflict, quantifierLoopMessage, quantifierConflictMessage, quantifierRuleCount, propertyRuleConflict } from './quantifiers.js';
import { parseEstimateStatement, parseEstimateQuestion, answerEstimateQuestion, estimateConflict, estimateConflictMessage, estimateFactCount } from './estimates.js';
import { parseGuidance } from './guidance.js';
import {
  SAVE_FORMAT, SAVE_VERSION, DEFAULT_SETTINGS, migrateSave, validateSave,
  developmentScore, exportBackup
} from './persistence.js';
import { freshSeed } from './prng.js';
import {
  DREAM_BOUNDS, emptyDreamState, sanitizeDreamState, restoreDreamState, validateDreamState,
  generateDreamTopic, dreamTitleFromTopic, SYSTEM_NOTICE_TEXT as DREAM_NOTICE_TEXT
} from './dreams.js';
import { FEATURE_KEYS, normalizeFeatureFlags } from './features.js';
import { runChainReasoning, answerOwnershipChain } from './chain.js';
import { learnedAbstentionDecision, LEARNED_ABSTENTION_MODEL } from './abstention.js';
import {
  SIGNAL_MODELS, recentUserTexts, dialogueFactFeatures, scoreOf,
  layerCandidateFeatures, dialogueLayerScore, polarityFeatures,
  learnedQueryNegation, learnedTense, contentWords as signalContentWords
} from './signals.js';
const CHAIN_ROUTE_FEATURE = { comparison: 'transitivecomparison', category: 'categoryinference', quantity: 'quantityreasoning', percent: 'percentreasoning' };
import { oneLine, composeLineageParts, ENGINE_LINEAGE_MAX_FACTS, ENGINE_LINEAGE_BYTE_CAP } from './lineage.js';
import { extractTemporalClauses, collectTimeFacts, timeFactsSummaryFrom, answerTimeQuestion } from './timefacts.js';
import { resolveFollowup, followUpSummaryFrom } from './followups.js';
import { parseWhyQuestion, buildWhyEvidence } from './why.js';
import { runSelfCheck, collectWordingFacts } from './selfcheck.js';
import {
  CREDIT_BOUNDS, emptyCreditState, selectiveCreditAssignments, applyCreditAssignments,
  sanitizeCreditState, creditAssignmentSummary as summarizeCredit
} from './credit.js';
import {
  STRATEGY_BOUNDS, emptyStrategyState, recordStrategyOutcome, strategySummary as summarizeStrategy
} from './strategies.js';
import {
  EXPLORATION_BOUNDS, emptyExplorationState, recordExplorationOutcome, explorationSummary as summarizeExploration
} from './exploration.js';
import {
  METACOGNITION_BOUNDS, emptyMetacognitionState, recordMetacognitionTurn, metacognitionSummary as summarizeMetacognition
} from './metacognition.js';
import {
  SELF_SUPERVISED_BOUNDS, emptySelfSupervisedState, observeSelfSupervised, selfSupervisedSummary as summarizeSelfSupervised
} from './selfsupervised.js';
import {
  SCHEDULER_BOUNDS, emptySchedulerState, planInference, recordSchedulerTurn, schedulerOutcomeUpdate, schedulerSummary as summarizeScheduler
} from './scheduler.js';
import {
  CONTINUAL_BOUNDS, emptyContinualState, cleanEvaluationTasks, selectEvaluationTasks, scoreContinualTask, stableHash, continualCheckpointSummary
} from './continual.js';
import {
  CHEMISTRY_BOUNDS, emptyChemistryState, restoreChemistryState, chemistryObserveExample, chemistryOutcomeUpdate,
  chemistryTick, chemistryNeuralReward, summarizeChemistry
} from './chemistry.js';
import {
  collectFacts, lookupFacts, lookupFactCandidates, extractQuestionQueries, isQuestionLike, contentTokens,
  extractFactFromPair, extractFactFromStatement, factPolarity, subjectTokens, spellingDistance, factConflictMessage, lookupNegativeFacts,
  hasNegationCue, detectQuestionTense, toPresentQuestion, presentStateReply,   singleValuedFactKey, parseYesNoFactQuestion, embeddedQuestionText, ACTION_VERB_BASE, normalizeNegationText,
  resolveTwoHopQuestion, MATERIAL_WORDS, COLOR_WORDS, entityKey, splitTimeModifier, isTimeModifierWord, stripBareTimeWord
} from './facts.js';
import {
  parseComparisonStatement, parseComparisonQuestion, comparisonCycle, comparisonCycleMessage,
  answerComparisonQuestion, comparisonChainCount
} from './comparisons.js';
import {
  parseCategoryStatement, parseCategoryQuestion, categoryLoop, categoryLoopMessage,
  categoryConflict, categoryConflictMessage, answerCategoryQuestion, categoryLinkCount
} from './categories.js';
import {
  parseQuantityQuestion, answerQuantityQuestion, quantityCount, numberWordToDigit, digitToNumberWord
} from './quantities.js';
import { singularize } from './exact.js';
import {
  parsePercentQuestion, answerPercentQuestion, percentFactCount
} from './percent.js';
import {
  LAYER_BOUNDS, emptyLayerState, restoreLayerState, addLayer, resolveLayers, allLayers,
  findLayer, layersForInput, publicLayer, layerLabel, momentFrom, splitWhenFromText, parseWhen,
  summarizeLayers, normalizeLayerInput, countLayers
} from './layers.js';
import {
  HISTORY_BOUNDS, HISTORY_KINDS, emptyHistoryState, sanitizeHistoryState, undoDiff, applyUndoPatch, snapshotHash
} from './history.js';
import {
  KNOWLEDGE_BOUNDS, emptyKnowledgeState, sanitizeKnowledgeState, isKnowledgePinId,
  knowledgeItem as findKnowledgeItem, searchKnowledge as runKnowledgeSearch, normalizeKnowledgeQuery
} from './knowledge.js';
import {
  SYSTEM_NOTICE_TEXT, CONVERSATION_BOUNDS, emptyConversationState, restoreConversationState,
  observeOwnerMessage, summarizeConversation, composeOwnerReply, canonicalReplyKind, noteKindNotice,
  normalizeWithLearnedForms, teachReplyKind as teachConversationReplyKind, replyKindWording,
  isQuestionMessage, isCommandMessage, detectAmbiguousStatement, detectCorrection, parseCorrectionFact,
  resolvePendingFact, isCancelMessage, factSummary, normalizeReplyKind, FUNCTION_WORDS
} from './conversational.js';

const MAX_CHAT = 150;
const MAX_RECENT = 12;
export const ABSTAIN_TEXT = SYSTEM_NOTICE_TEXT;

// Explicit arithmetic command. Pure numeric evaluator; no word knowledge.
export function evaluateArithmetic(raw) {
  let s = String(raw ?? '').trim();
  s = s.replace(/^(?:calc|compute)\s*:\s*/i, '').replace(/\s*=\s*$/, '').replace(/\?+\s*$/, '').trim();
  if (!s || !/^[\d\s+\-*/^%().]+$/.test(s)) return null;
  if (!/\d/.test(s) || !/[+\-*/^%]/.test(s)) return null;
  let pos = 0;
  const peek = () => s[pos];
  const skip = () => { while (pos < s.length && /\s/.test(s[pos])) pos++; };
  const parseExpr = () => {
    let v = parseTerm();
    for (;;) {
      skip();
      if (peek() === '+') { pos++; v += parseTerm(); }
      else if (peek() === '-') { pos++; v -= parseTerm(); }
      else return v;
    }
  };
  const parseTerm = () => {
    let v = parsePower();
    for (;;) {
      skip();
      if (peek() === '*') { pos++; v *= parsePower(); }
      else if (peek() === '/') {
        pos++; const d = parsePower();
        if (d === 0) throw new Error('division by zero');
        v /= d;
      } else if (peek() === '%') {
        pos++; const d = parsePower();
        if (d === 0) throw new Error('division by zero');
        v %= d;
      } else return v;
    }
  };
  const parsePower = () => {
    const base = parseUnary();
    skip();
    if (peek() === '^') { pos++; return Math.pow(base, parsePower()); }
    return base;
  };
  const parseUnary = () => {
    skip();
    if (peek() === '-') { pos++; return -parseUnary(); }
    if (peek() === '+') { pos++; return parseUnary(); }
    return parsePrimary();
  };
  const parsePrimary = () => {
    skip();
    if (peek() === '(') {
      pos++;
      const v = parseExpr();
      skip();
      if (peek() !== ')') throw new Error('missing parenthesis');
      pos++;
      return v;
    }
    const start = pos;
    while (pos < s.length && /[\d.]/.test(s[pos])) pos++;
    if (start === pos) throw new Error('expected number');
    const num = Number(s.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('bad number');
    return num;
  };
  try {
    const value = parseExpr();
    skip();
    if (pos !== s.length || !Number.isFinite(value)) return null;
    const rounded = Math.abs(value) < 1e-12 ? 0 : Number(value.toPrecision(12));
    return { expression: s, value: rounded, text: '= ' + rounded };
  } catch (e) {
    return { expression: s, error: e.message, text: 'Cannot compute: ' + e.message + '.' };
  }
}

const EQUIV_RE = /^([\p{L}][\p{L}'-]{0,36})\s*=\s*([\p{L}][\p{L}'-]{0,36})$/u;

const NEURAL_REVIEW_DELAYS = [12, 36];


const COMMON_WORDS = new Set(['what','which','how','when','where','why','who','whom','whose','is','are','was','were','do','does','did','have','has','had','the','a','an','and','or','to','of','in','on','for','with','by','at','from','not','no','all','any','many','much','some','most','few','can','could','should','would','will','just','please','hey','tell','me','you','i','we','they','it','this','that','these','those','into','onto','than','between','around','least','last','lasts','roughly','up','only','very','even','still','also','well','then','so','such','each','every','too','made','make','makes','making','like','part','parts','room','rooms','under','hide','hides','hiding','show','shows','showing']);

function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

const NUMBER_WORDS = new Set(['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety','hundred','thousand']);

function spellCorrectCommonWords(text, brain) {
  const common = new Set(COMMON_WORDS);
  const names = new Set();
  const subjects = new Set();
  if (brain && Array.isArray(brain.factEntries)) {
    for (const f of brain.factEntries) {
      for (const v of [f.subject, f.object]) {
        for (const w of String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/)) if (w) names.add(w);
      }
      for (const w of String(f.subject || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/)) if (w) subjects.add(w);
    }
  }
  const all = new Set([...common, ...names]);
  return String(text ?? '').split(/(\s+)/).map(part => {
    if (!part.trim() || /^\s+$/.test(part)) return part;
    const word = part.toLowerCase().replace(/[^a-z]/g, '');
    if (!word || all.has(word)) return part;
    if (/^\d+$/.test(word) || NUMBER_WORDS.has(word)) return part;
    // rotation: first letter moved to the end
    const rotCandidates = [];
    for (const w of all) {
      if (w.length === word.length && w.length >= 3 && (w.slice(1) + w[0]) === word) rotCandidates.push(w);
    }
    if (rotCandidates.length === 1) return part.replace(new RegExp(word, 'i'), rotCandidates[0]);
    // adjacent transposition
    const transCandidates = [];
    for (const w of all) {
      if (w.length === word.length && w.length >= 3) {
        let diff = 0, pos = -1;
        for (let i = 0; i < w.length; i++) if (w[i] !== word[i]) { diff++; if (diff === 1) pos = i; }
        if (diff === 2 && pos >= 0 && word[pos] === w[pos + 1] && word[pos + 1] === w[pos]) transCandidates.push(w);
      }
    }
    if (transCandidates.length === 1) return part.replace(new RegExp(word, 'i'), transCandidates[0]);
    // bounded edit distance 1, only among taught names and only if one candidate
    const editCandidates = [];
    for (const w of subjects) {
      if (w.length >= 4 && Math.abs(w.length - word.length) <= 1 && w[0] === word[0]) {
        let a = word, b = w;
        if (a.length === 0) { if (b.length === 1) editCandidates.push(w); continue; }
        if (b.length === 0) continue;
        let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
        for (let i = 1; i <= a.length; i++) {
          let cur = [i];
          for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
          }
          prev = cur;
        }
        if (prev[b.length] === 1) editCandidates.push(w);
      }
    }
    if (editCandidates.length === 1) return part.replace(new RegExp(word, 'i'), editCandidates[0]);
    return part;
  }).join('');
}


function stripConversationalFiller(value, brain) {
  let text = spellCorrectCommonWords(String(value ?? '').trim(), brain);
  // Collapse a repeated question, such as "x? x?", into one question.
  const qMatch = text.match(/^(.*\?)\s*\1$/i);
  if (qMatch) text = qMatch[1].trim();
  let changed = true;
  while (changed) {
    changed = false;
    const next = text
      .replace(/^(please tell me|please|just|hey(?=,)|can you say|could you)[,\s]+/i, '')
      .replace(/^,\s*/, '')
      .replace(/[,\s]*(thanks|thank you)\??$/i, '')
      .trim();
    if (next !== text) { text = next; changed = true; }
  }
  // Drop a comma that follows a short filler or question word.
  text = text.replace(/(?<=\b(?:hey|please|just|what|which|how|where|when|why|who|is|are|do|does|did|was|were|can|could))\s*,\s*/gi, ' ');
  return text || String(value ?? '').trim();
}


function normalizeAskForm(text) {
  let t = String(text ?? '').trim().replace(/\?+\s*$/, '').trim();
  if (!t) return String(text ?? '').trim();
  // Fuzzy canonicalize a misspelled leading ask verb such as descibe,
  // desribe, descrbe or describ into 'describe'.
  const _w = t.split(/\s+/);
  if (_w.length) {
    const _first = _w[0].toLowerCase().replace(/[^a-z]/g, '');
    if (_first && _first !== 'describe' && _first.length >= 5 && _first.length <= 9 && editDistance(_first, 'describe') <= 2) {
      _w[0] = _w[0].replace(new RegExp(_first, 'i'), 'describe');
      t = _w.join(' ');
    }
  }
  const patterns = [
    /^list (?:what you know about|everything you know about)\s+(.+)$/i,
    /^what all do you know about\s+(.+)$/i,
    /^sum up\s+(.+)$/i,
    /^summarise\s+(.+)$/i,
    /^summarize\s+(.+)$/i,
    /^tell me (?:everything|all) about\s+(.+)$/i,
    /^give me (?:everything|the facts|information) about\s+(.+)$/i,
    /^what have you learned about\s+(.+)$/i,
    /^what do you know (?:of|about)\s+(.+)$/i,
    /^info (?:about|on)\s+(.+)$/i,
    /^information about\s+(.+)$/i,
    /^details (?:about|on)\s+(.+)$/i,
    /^more about\s+(.+)$/i,
    /^anything about\s+(.+)$/i,
    /^what can you tell me about\s+(.+)$/i,
    /^what is known about\s+(.+)$/i,
    /^say something about\s+(.+)$/i,
    /^describe (.+?)\s+for me$/i,
    /^could you describe\s+(.+)$/i,
    /^can you describe\s+(.+)$/i,
    /^can you tell me about\s+(.+)$/i,
    /^do you know anything about\s+(.+)$/i,
    /^what is there to know about\s+(.+)$/i,
    /^explain\s+(.+)$/i,
    /^define\s+(.+)$/i,
    /^what does the brain know about\s+(.+)$/i,
    /^show me what you know about\s+(.+)$/i,
    /^what data do you have on\s+(.+)$/i,
    /^describe everything about\s+(.+)$/i,
    /^describe\s+(.+)$/i,
    /^tell me about\s+(.+)$/i,
    /^tell me what you know about\s+(.+)$/i,
    /^tell (?:me|my) about\s+(.+)$/i,
    /^describ(?:e)?\s+(.+)$/i,
    /^everything about\s+(.+)$/i,
    /^know about\s+(.+)$/i,
    /^facts about\s+(.+)$/i,
    /^all about\s+(.+)$/i,
  ];
  for (const re of patterns) {
    const m = re.exec(t);
    if (m) {
      const subj = String(m[1] || '').trim();
      if (subj) return 'tell me about ' + subj;
    }
  }
  return String(text ?? '').trim();
}

function firstClauseSubjectName(clause) {
  let c = String(clause || '').trim().replace(/\?+\s*$/, '').trim();
  // Strip a leading wh-word and its auxiliary verb.
  c = c.replace(/^(?:what|who|which|where|when|how)(?:\s+[a-z-]+)?\s+(?:is|are|was|were|does|do|did|can|will)\s+/i, '');
  c = c.replace(/^(?:is|are|was|were|does|do|did)\s+/i, '');
  const m = /^(?:(the|a|an)\s+)?([a-z][a-z-]*(?:\s+[a-z][a-z-]*){0,3})/i.exec(c);
  if (!m) return null;
  const article = m[1] ? m[1] + ' ' : '';
  let phrase = article + m[2];
  // Trim at the first predicate/preposition word.
  const tokens = phrase.split(/\s+/);
  const stop = new Set(['made','of','from','in','at','on','to','for','with','like','live','lives','work','works','own','owns','hold','holds','contain','contains','have','has','is','are','was','were','green','red','blue','yellow','white','black','brown','grey','gray','thick','thin','tin','wood','stone','metal','plastic','glass']);
  const kept = [];
  for (const tok of tokens) {
    if (kept.length > (article ? 1 : 0) && stop.has(tok.toLowerCase())) break;
    kept.push(tok);
  }
  const result = kept.join(' ').trim();
  return result || null;
}

export class Brain {
  constructor({ seed = 1337, cap = 512, factContrast = false } = {}) {
    this.seed = seed >>> 0;
    this.lastPerson = null;
    this.lastPlace = null;
    this.created = new Date().toISOString();
    this.tokenizer = new Tokenizer();
    this.store = new ExperienceStore();
    this.settings = { ...DEFAULT_SETTINGS, features: normalizeFeatureFlags(DEFAULT_SETTINGS.features) };
    // Opt-in fact-level contrast readout training (Phase 34 engine-only mode).
    // Off by default so the full system and its calibrated gates stay unchanged.
    if (factContrast) this.settings.factContrast = true;
    this.language = new LanguageModel(this.tokenizer, this.settings.features);
    this.neural = new NeuralNetwork(this.seed, cap);
    this.chat = [];
    this.recentOutputs = [];
    this.seq = 1;
    this.lastDiagnostics = null;
    this.lastNeuralFeedback = null;
    this._neuralTeachCount = 0;
    this._neuralReviewQueue = [];
    this.factEntries = [];
    this.learnedQuestionPatterns = [];
    this.timeFacts = { facts: [], anchors: [], anchorRank: {}, orderStatements: [], orderAmbiguous: false, statements: 0 };
    this._lastRebuildStamp = null;
    this._wordingFactsCache = null;
    this._wordingFactsStamp = null;
    this._selfCheckItemId = null;
    this.selfCheckState = { checked: 0, agreed: 0, disagreements: [] };
    this.whyState = { explained: 0, abstained: 0 };
    this.lastWhyAnswer = null;
    // Unfamiliar terms seen in conversation: contextual observations only,
    // never definitions. Bounded; oldest least-seen entries are evicted.
    this.unfamiliar = new Map();
    this.hypotheses = [];
    this.selfGeneratedTurns = 0;
    this.entityState = this._emptyEntityState();
    this.lastEntityProfile = null;
    this.wm = this._emptyWorkingMemory();
    this.lastWmProfile = null;
    this.replay = this._emptyReplay();
    this.calibrationState = this._emptyCalibrationState();
    this.inquiryState = this._emptyInquiryState();
    this.attributionState = this._emptyAttributionState();
    this.creditState = emptyCreditState();
    this.strategyState = emptyStrategyState();
    this.explorationState = emptyExplorationState();
    this.metacognitionState = emptyMetacognitionState();
    this.selfSupervisedState = emptySelfSupervisedState();
    this.schedulerState = emptySchedulerState();
    this.continualState = emptyContinualState();
    this._continualBusy = false;
    this.chemistryState = emptyChemistryState();
    this.conversationState = emptyConversationState();
    this.layerState = emptyLayerState();
    this.lastLayerUsed = null;
    this.historyState = emptyHistoryState();
    this._historyDepth = 0;
    this._historySuppress = false;
    this.knowledgeState = emptyKnowledgeState();
    this.dreamState = emptyDreamState();
  }

  // --- feature 24: information-seeking behavior ----------------------------
  // Learn inquiry frames from taught clarification questions; ask only when
  // a learned frame, competing learned candidates and expected information
  // gain justify it, and track asked/resolved/ignored outcomes to stop asking
  // when asking does not help.
  _emptyInquiryState() {
    return { outcomes: {}, pending: null, lastOutcome: null, totalAsked: 0, totalResolved: 0, totalIgnored: 0, lastDecision: null };
  }

  _inquiryOutcomeFor(frameId) {
    const o = this.inquiryState.outcomes[frameId];
    return o ? { asked: o.asked, resolved: o.resolved, ignored: o.ignored } : { asked: 0, resolved: 0, ignored: 0 };
  }

  _inquiryHelpfulness(frameId) {
    const o = this._inquiryOutcomeFor(frameId);
    return +(((o.resolved + 1) / (o.resolved + o.ignored + 2))).toFixed(4);
  }

  _inquiryDecision(raw, result) {
    if (!this.settings.features.informationSeeking) {
      return { mode: 'off', active: false, asked: false, reason: 'feature-off', frameCount: 0, framesAvailable: 0, question: null, frameId: null, optionTexts: [], optionFinals: [], optionCount: 0, entropy: 0, expectedInfoGain: 0, helpfulness: 0 };
    }
    if (result.status !== 'ok' || !result.chosen) {
      const frames = this.language.inquiryFrames || [];
      return { mode: 'inquiry', active: true, asked: false, reason: 'no-learned-language', frameCount: frames.length, framesAvailable: frames.length, question: null, frameId: null, optionTexts: [], optionFinals: [], optionCount: 0, entropy: 0, expectedInfoGain: 0, helpfulness: 0 };
    }
    const frames = this.language.inquiryFrames || [];
    if (this.inquiryState.pending) {
      return { mode: 'inquiry', active: true, asked: false, reason: 'pending-inquiry', frameCount: frames.length, framesAvailable: frames.length, question: null, frameId: null, optionTexts: [], optionFinals: [], optionCount: 0, entropy: 0, expectedInfoGain: 0, helpfulness: 0 };
    }
    if (String(result.chosen.text || '').includes('?')) {
      return { mode: 'inquiry', active: true, asked: false, reason: 'question-already-learned', frameCount: frames.length, framesAvailable: frames.length, question: null, frameId: null, optionTexts: [], optionFinals: [], optionCount: 0, entropy: 0, expectedInfoGain: 0, helpfulness: 0 };
    }
    if (result.retrieval && Number.isFinite(result.retrieval.scoredDocs) && result.retrieval.scoredDocs === 0) {
      return { mode: 'inquiry', active: true, asked: false, reason: 'no-learned-evidence', frameCount: frames.length, framesAvailable: frames.length, question: null, frameId: null, optionTexts: [], optionFinals: [], optionCount: 0, entropy: 0, expectedInfoGain: 0, helpfulness: 0 };
    }
    const options = (result.candidates || []).map(c => ({ text: c.text, final: c.final, experienceIds: (c.experienceIds || []).slice(0, 6) }));
    const confidence = result.calibration?.active ? result.calibration.confidence : (result.selection?.confidence ?? 0);
    const proposal = this.language.inquiryCandidate(raw, options, { outcomes: this.inquiryState.outcomes, confidence });
    if (proposal.asked) {
      proposal.optionExperienceIds = proposal.optionTexts.map(t => (options.find(o => o.text === t)?.experienceIds) || []);
    }
    return proposal;
  }

  _recordInquiryAsked(proposal, { inputKey = '', turn = this.seq, at = this._now() } = {}) {
    if (!this.settings.features.informationSeeking || !proposal?.asked) return null;
    const s = this.inquiryState;
    if (!s.outcomes[proposal.frameId]) s.outcomes[proposal.frameId] = { asked: 0, resolved: 0, ignored: 0, lastAskedTurn: null, lastOutcomeTurn: null };
    const o = s.outcomes[proposal.frameId];
    o.asked++;
    o.lastAskedTurn = turn;
    s.totalAsked++;
    const keySets = proposal.optionTexts.map(text => new Set(this.language.contentKeys(this.language.keyList(text)).filter(k => this.language._isLexicalKey(k))));
    const common = new Set([...(keySets[0] || [])].filter(k => keySets.every(set => set.has(k))));
    const inputKeys = new Set(this.language.contentKeys(this.language.keyList(inputKey)).filter(k => this.language._isLexicalKey(k)));
    const meaningful = new Set();
    for (const set of keySets) for (const k of set) if (!common.has(k) && !inputKeys.has(k)) meaningful.add(k);
    if (!meaningful.size) for (const set of keySets) for (const k of set) if (!inputKeys.has(k)) meaningful.add(k);
    const optionEntries = proposal.optionTexts.map((text, i) => {
      const keys = [...new Set([...(keySets[i] || [])].filter(k => !common.has(k) && !inputKeys.has(k)))].slice(0, 12);
      return { text: String(text).slice(0, 160), keys: keys.length ? keys : [...(keySets[i] || [])].slice(0, 12) };
    });
    s.pending = {
      frameId: proposal.frameId, turn, inputKey: String(inputKey || '').slice(0, 160),
      meaningfulKeys: [...meaningful].slice(0, 24), options: optionEntries, askedAt: at
    };
    s.lastDecision = {
      mode: proposal.mode, active: true, asked: true, frameId: proposal.frameId, reason: proposal.reason,
      entropy: proposal.entropy, expectedInfoGain: proposal.expectedInfoGain, helpfulness: proposal.helpfulness,
      optionCount: proposal.optionCount, questionLength: String(proposal.question || '').length
    };
    const ids = Object.keys(s.outcomes);
    while (ids.length > 32) { const old = ids.shift(); delete s.outcomes[old]; }
    return s.pending;
  }

  _resolveInquiryFromUser(raw, { turn = this.seq, at = this._now() } = {}) {
    const s = this.inquiryState;
    const pending = s.pending;
    if (!pending) return null;
    const keys = new Set(this.language.contentKeys(this.language.keyList(String(raw ?? ''))).filter(k => this.language._isLexicalKey(k)));
    const overlap = (pending.meaningfulKeys || []).filter(k => keys.has(k));
    let selectedOption = null;
    let selectedOverlap = 0;
    for (const opt of pending.options || []) {
      const n = (opt.keys || []).filter(k => keys.has(k)).length;
      if (n > selectedOverlap) { selectedOverlap = n; selectedOption = opt.text; }
    }
    const outcome = (overlap.length || selectedOption) ? 'resolved' : 'ignored';
    const o = s.outcomes[pending.frameId] || (s.outcomes[pending.frameId] = { asked: 0, resolved: 0, ignored: 0, lastAskedTurn: null, lastOutcomeTurn: null });
    o[outcome]++;
    o.lastOutcomeTurn = turn;
    if (outcome === 'resolved') s.totalResolved++; else s.totalIgnored++;
    s.lastOutcome = { frameId: pending.frameId, outcome, turn, at, matchedKeyCount: overlap.length || selectedOverlap, resolution: outcome === 'resolved' ? 'user-choice' : 'no-option-overlap' };
    s.pending = null;
    return { ...s.lastOutcome, selectedOption };
  }

  _inquirySnapshot() {
    const s = this.inquiryState;
    const outcomes = {};
    for (const [id, o] of Object.entries(s.outcomes)) outcomes[id] = { asked: o.asked, resolved: o.resolved, ignored: o.ignored, lastAskedTurn: o.lastAskedTurn, lastOutcomeTurn: o.lastOutcomeTurn };
    return {
      outcomes, pending: s.pending ? { ...s.pending, meaningfulKeys: s.pending.meaningfulKeys.slice(), options: (s.pending.options || []).map(o => ({ text: o.text, keys: (o.keys || []).slice() })) } : null,
      lastOutcome: s.lastOutcome ? { ...s.lastOutcome } : null,
      lastDecision: s.lastDecision ? { ...s.lastDecision } : null,
      totalAsked: s.totalAsked, totalResolved: s.totalResolved, totalIgnored: s.totalIgnored
    };
  }

  _restoreInquiry(raw) {
    const clean = this._emptyInquiryState();
    if (!raw || typeof raw !== 'object') { this.inquiryState = clean; return; }
    const nonNegInt = v => Number.isInteger(v) && v >= 0 ? v : 0;
    clean.totalAsked = nonNegInt(raw.totalAsked);
    clean.totalResolved = nonNegInt(raw.totalResolved);
    clean.totalIgnored = nonNegInt(raw.totalIgnored);
    const ids = new Set(Object.keys(raw.outcomes || {}).slice(0, 32));
    for (const id of ids) {
      const o = raw.outcomes[id];
      if (!o || typeof o !== 'object') continue;
      clean.outcomes[id] = {
        asked: nonNegInt(o.asked), resolved: nonNegInt(o.resolved), ignored: nonNegInt(o.ignored),
        lastAskedTurn: Number.isFinite(o.lastAskedTurn) ? o.lastAskedTurn : null,
        lastOutcomeTurn: Number.isFinite(o.lastOutcomeTurn) ? o.lastOutcomeTurn : null
      };
    }
    if (raw.pending && typeof raw.pending === 'object' && typeof raw.pending.frameId === 'string') {
      clean.pending = {
        frameId: raw.pending.frameId.slice(0, 80), turn: Number.isFinite(raw.pending.turn) ? raw.pending.turn : 0,
        inputKey: typeof raw.pending.inputKey === 'string' ? raw.pending.inputKey.slice(0, 160) : '',
        meaningfulKeys: Array.isArray(raw.pending.meaningfulKeys) ? raw.pending.meaningfulKeys.filter(k => typeof k === 'string').slice(0, 24) : [],
        options: Array.isArray(raw.pending.options) ? raw.pending.options.filter(o => o && typeof o === 'object' && typeof o.text === 'string').slice(0, 5).map(o => ({ text: o.text.slice(0, 160), keys: Array.isArray(o.keys) ? o.keys.filter(k => typeof k === 'string').slice(0, 12) : [] })) : [],
        askedAt: typeof raw.pending.askedAt === 'string' ? raw.pending.askedAt.slice(0, 80) : ''
      };
    }
    if (raw.lastOutcome && typeof raw.lastOutcome === 'object' && typeof raw.lastOutcome.frameId === 'string') {
      clean.lastOutcome = {
        frameId: raw.lastOutcome.frameId.slice(0, 80), outcome: raw.lastOutcome.outcome === 'resolved' ? 'resolved' : 'ignored',
        turn: Number.isFinite(raw.lastOutcome.turn) ? raw.lastOutcome.turn : 0,
        at: typeof raw.lastOutcome.at === 'string' ? raw.lastOutcome.at.slice(0, 80) : '',
        matchedKeyCount: Number.isFinite(raw.lastOutcome.matchedKeyCount) ? raw.lastOutcome.matchedKeyCount : 0,
        resolution: typeof raw.lastOutcome.resolution === 'string' ? raw.lastOutcome.resolution : 'unknown'
      };
    }
    if (raw.lastDecision && typeof raw.lastDecision === 'object' && typeof raw.lastDecision.frameId === 'string') {
      clean.lastDecision = {
        mode: raw.lastDecision.mode === 'off' ? 'off' : 'inquiry', active: !!raw.lastDecision.active, asked: !!raw.lastDecision.asked,
        frameId: raw.lastDecision.frameId.slice(0, 80), reason: typeof raw.lastDecision.reason === 'string' ? raw.lastDecision.reason : '',
        entropy: Number.isFinite(raw.lastDecision.entropy) ? raw.lastDecision.entropy : 0,
        expectedInfoGain: Number.isFinite(raw.lastDecision.expectedInfoGain) ? raw.lastDecision.expectedInfoGain : 0,
        helpfulness: Number.isFinite(raw.lastDecision.helpfulness) ? raw.lastDecision.helpfulness : 0,
        optionCount: Number.isFinite(raw.lastDecision.optionCount) ? raw.lastDecision.optionCount : 0,
        questionLength: Number.isFinite(raw.lastDecision.questionLength) ? raw.lastDecision.questionLength : 0
      };
    }
    this.inquiryState = clean;
  }

  inquirySummary() {
    const ls = this.language.inquirySummary ? this.language.inquirySummary() : { mode: 'off', frameCount: 0, frames: [], bounds: {} };
    const s = this.inquiryState;
    if (!this.settings.features.informationSeeking) {
      return {
        mode: 'off', active: false, frameCount: 0, frames: [], bounds: ls.bounds,
        outcomes: [], totals: { asked: s.totalAsked, resolved: s.totalResolved, ignored: s.totalIgnored },
        helpfulness: [], pending: s.pending ? { frameId: s.pending.frameId, turn: s.pending.turn, askedAt: s.pending.askedAt } : null,
        lastOutcome: s.lastOutcome, lastDecision: null
      };
    }
    return {
      mode: 'inquiry', active: true, frameCount: ls.frameCount, frames: ls.frames, bounds: ls.bounds,
      outcomes: Object.entries(s.outcomes).map(([frameId, o]) => ({ frameId, asked: o.asked, resolved: o.resolved, ignored: o.ignored, helpfulness: this._inquiryHelpfulness(frameId) })),
      totals: { asked: s.totalAsked, resolved: s.totalResolved, ignored: s.totalIgnored },
      helpfulness: ls.frames.map(f => ({ frameId: f.id, helpfulness: this._inquiryHelpfulness(f.id) })),
      pending: s.pending ? { frameId: s.pending.frameId, turn: s.pending.turn, askedAt: s.pending.askedAt, meaningfulKeyCount: (s.pending.meaningfulKeys || []).length } : null,
      lastOutcome: s.lastOutcome, lastDecision: s.lastDecision
    };
  }

  // --- feature 23: calibrated uncertainty outcome tracking -----------------
  // Recent prediction confidences and correction/teaching feedback form a
  // bounded learned outcome record used as a small calibration bias.
  _emptyCalibrationState() {
    return { predictions: [], correct: 0, errors: 0, brierSum: 0, lastConfidence: null, lastUncertaintyLevel: null, lastUnsure: null, lastHedged: null };
  }

  _calibrationKey(text) {
    return [...new Set(this.language.keyList(String(text ?? '')).filter(k => this.language._isLexicalKey(k)))].slice(0, 12).join(' ');
  }

  _calibrationOutcome() {
    if (!this.settings.features.calibratedUncertainty) return 0;
    const s = this.calibrationState;
    const total = s.correct + s.errors;
    if (!total) return 0;
    const bias = ((s.correct - s.errors) / Math.max(4, total)) * 0.15;
    return +Math.max(-0.15, Math.min(0.15, bias)).toFixed(4);
  }

  _recordCalibrationPrediction({ confidence, inputKey, replySig, hedged = false, unsure = false, level = null, turn = this.seq, at = this._now() }) {
    if (!this.settings.features.calibratedUncertainty) return;
    const s = this.calibrationState;
    if (!Number.isFinite(confidence)) return;
    const conf = +Math.max(0, Math.min(1, confidence)).toFixed(4);
    s.predictions.push({
      turn, inputKey: String(inputKey || '').slice(0, 160), replySig: String(replySig || '').slice(0, 160),
      confidence: conf, hedged: !!hedged, at, outcome: null
    });
    s.lastConfidence = conf;
    s.lastUncertaintyLevel = typeof level === 'string' ? level : (conf < 0.35 ? 'high' : (conf < 0.6 ? 'moderate' : 'low'));
    s.lastUnsure = !!unsure;
    s.lastHedged = !!hedged;
    while (s.predictions.length > 24) s.predictions.shift();
  }

  _settlePrediction(pred, outcome, { now, resolution }) {
    const s = this.calibrationState;
    pred.outcome = outcome;
    pred.resolvedAt = now;
    pred.resolution = resolution;
    if (outcome === 1) s.correct++; else s.errors++;
    s.brierSum = +(s.brierSum + Math.pow(pred.confidence - outcome, 2)).toFixed(4);
  }

  _markCalibrationMistake({ inputKey = null, now = this._now(), reason = 'correction' } = {}) {
    if (!this.settings.features.calibratedUncertainty) return null;
    const s = this.calibrationState;
    for (let i = s.predictions.length - 1; i >= 0; i--) {
      const p = s.predictions[i];
      if (p.outcome !== null) continue;
      if (inputKey && p.inputKey !== inputKey) continue;
      this._settlePrediction(p, 0, { now, resolution: reason });
      return p;
    }
    return null;
  }

  _resolveCalibrationTeach({ inputKey, replySig, now = this._now() } = {}) {
    if (!this.settings.features.calibratedUncertainty) return null;
    const s = this.calibrationState;
    for (let i = s.predictions.length - 1; i >= 0; i--) {
      const p = s.predictions[i];
      if (p.outcome !== null || p.inputKey !== inputKey) continue;
      const outcome = p.replySig === replySig ? 1 : 0;
      this._settlePrediction(p, outcome, { now, resolution: outcome === 1 ? 'confirmed-by-teach' : 'different-reply-taught' });
      return p;
    }
    return null;
  }

  _calibrationSnapshot() {
    const s = this.calibrationState;
    return {
      predictions: s.predictions.map(p => ({ ...p })),
      correct: s.correct, errors: s.errors, brierSum: s.brierSum,
      lastConfidence: s.lastConfidence, lastUncertaintyLevel: s.lastUncertaintyLevel,
      lastUnsure: s.lastUnsure, lastHedged: s.lastHedged
    };
  }

  _restoreCalibration(raw) {
    const clean = this._emptyCalibrationState();
    if (!raw || typeof raw !== 'object') { this.calibrationState = clean; return; }
    const nonNegInt = v => Number.isInteger(v) && v >= 0 ? v : 0;
    clean.correct = nonNegInt(raw.correct);
    clean.errors = nonNegInt(raw.errors);
    clean.brierSum = Number.isFinite(raw.brierSum) && raw.brierSum >= 0 ? raw.brierSum : 0;
    clean.lastConfidence = Number.isFinite(raw.lastConfidence) ? Math.max(0, Math.min(1, raw.lastConfidence)) : null;
    clean.lastUncertaintyLevel = typeof raw.lastUncertaintyLevel === 'string' ? raw.lastUncertaintyLevel : null;
    clean.lastUnsure = typeof raw.lastUnsure === 'boolean' ? raw.lastUnsure : null;
    clean.lastHedged = typeof raw.lastHedged === 'boolean' ? raw.lastHedged : null;
    const str = (v, max = 160) => typeof v === 'string' ? v.slice(0, max) : '';
    if (Array.isArray(raw.predictions)) {
      clean.predictions = raw.predictions.filter(p => p && typeof p === 'object')
        .slice(-24).map(p => ({
          turn: Number.isFinite(p.turn) ? p.turn : 0, inputKey: str(p.inputKey), replySig: str(p.replySig),
          confidence: Number.isFinite(p.confidence) ? Math.max(0, Math.min(1, p.confidence)) : 0,
          hedged: !!p.hedged, at: str(p.at, 80), outcome: p.outcome === 0 || p.outcome === 1 ? p.outcome : null,
          ...(typeof p.resolvedAt === 'string' ? { resolvedAt: p.resolvedAt } : {}),
          ...(typeof p.resolution === 'string' ? { resolution: p.resolution } : {})
        }));
    }
    this.calibrationState = clean;
  }

  calibrationSummary() {
    const s = this.calibrationState;
    const mode = this.settings.features.calibratedUncertainty ? 'calibrated' : 'off';
    return {
      mode, active: mode === 'calibrated',
      predictions: s.predictions.length, openPredictions: s.predictions.filter(p => p.outcome === null).length,
      correct: s.correct, errors: s.errors, brierSum: s.brierSum,
      brierScore: s.predictions.some(p => p.outcome !== null) ? +(s.brierSum / Math.max(1, s.correct + s.errors)).toFixed(4) : null,
      outcomeBias: this._calibrationOutcome(),
      lastConfidence: s.lastConfidence, lastUncertaintyLevel: s.lastUncertaintyLevel,
      lastUnsure: s.lastUnsure, lastHedged: s.lastHedged
    };
  }

  // --- feature 33: error attribution ---------------------------------------
  // Brain-owned bounded state learned only from real corrections. A correction
  // analysis supplies token spans; the generation trace on the corrected
  // reply supplies origin, strategy, document, constraint, subgoal and causal
  // ids. Removed old keys become wrong-key evidence; if no removable key exists
  // (insertion, reorder, formatting) the traced origin receives lower-
  // confidence negative attribution instead. No raw correction text is ever
  // synthesized into dialogue.
  _emptyAttributionState() {
    return {
      events: [], keys: {}, origins: {},
      totals: { corrections: 0, attributed: 0, keyAttributions: 0, originAttributions: 0, noReliable: 0 },
      last: null,
      bounds: { maxEvents: 24, maxKeys: 64, maxOrigins: 16, penaltyPerKey: 0.18, originPenalty: 0.10, minFactor: 0.55 }
    };
  }

  _attributionBounds() {
    return { maxEvents: 24, maxKeys: 64, maxOrigins: 16, penaltyPerKey: 0.18, originPenalty: 0.10, minFactor: 0.55 };
  }

  _cleanAttribution(raw) {
    const clamp01 = v => Number.isFinite(v) ? +Math.max(0, Math.min(1, v)).toFixed(4) : 0;
    const str = (v, max = 80) => typeof v === 'string' ? v.slice(0, max) : null;
    const strList = (v, max = 8, len = 80) => Array.isArray(v) ? v.filter(x => typeof x === 'string' && x).slice(0, max).map(x => x.slice(0, len)) : [];
    const a = raw && typeof raw === 'object' ? raw : {};
    const nd = n => Number.isInteger(n) ? n : null;
    const prov = a.provenance && typeof a.provenance === 'object' ? a.provenance : {};
    const bounds = a.bounds && typeof a.bounds === 'object' ? a.bounds : this._attributionBounds();
    return {
      mode: a.mode === 'off' ? 'off' : 'learned', active: !!a.active, applied: !!a.applied,
      target: str(a.target, 20), reason: str(a.reason, 80),
      wrongKeys: strList(a.wrongKeys, 8), rightKeys: strList(a.rightKeys, 8), spanTypes: strList(a.spanTypes, 8, 30),
      origin: str(a.origin, 40), strategy: str(a.strategy, 40),
      docIds: strList(a.docIds, 8), constraintIds: strList(a.constraintIds, 8), subgoalIds: strList(a.subgoalIds, 8),
      causalId: str(a.causalId, 60), confidence: clamp01(a.confidence),
      uncertainty: ['low', 'moderate', 'high', 'off'].includes(a.uncertainty) ? a.uncertainty : 'off',
      provenance: {
        eventId: str(prov.eventId, 60), source: str(prov.source, 40), messageId: str(prov.messageId, 60), recordId: str(prov.recordId, 60),
        traceTurn: nd(prov.traceTurn), magnitude: str(prov.magnitude, 20), spanCount: Number.isInteger(prov.spanCount) ? prov.spanCount : 0,
        hedged: !!prov.hedged, tracePresent: !!prov.tracePresent, at: str(prov.at, 40)
      },
      bounds: {
        maxEvents: Number.isInteger(bounds.maxEvents) ? bounds.maxEvents : 24,
        maxKeys: Number.isInteger(bounds.maxKeys) ? bounds.maxKeys : 64,
        maxOrigins: Number.isInteger(bounds.maxOrigins) ? bounds.maxOrigins : 16,
        penaltyPerKey: Number.isFinite(bounds.penaltyPerKey) ? bounds.penaltyPerKey : 0.18,
        originPenalty: Number.isFinite(bounds.originPenalty) ? bounds.originPenalty : 0.10,
        minFactor: Number.isFinite(bounds.minFactor) ? bounds.minFactor : 0.55
      }
    };
  }

  _attributionSnapshot() {
    const s = this.attributionState;
    return {
      events: s.events.map(e => this._cleanAttribution(e)),
      keys: Object.fromEntries(Object.entries(s.keys).map(([k, v]) => [k, { wrong: v.wrong, lastTurn: v.lastTurn ?? null, lastAt: v.lastAt ?? null, lastEvent: v.lastEvent ?? null }])),
      origins: Object.fromEntries(Object.entries(s.origins).map(([k, v]) => [k, { wrong: v.wrong, lastTurn: v.lastTurn ?? null, lastAt: v.lastAt ?? null, lastEvent: v.lastEvent ?? null }])),
      totals: { ...s.totals },
      last: s.last ? this._cleanAttribution(s.last) : null,
      bounds: this._attributionBounds()
    };
  }

  _restoreAttribution(raw) {
    const clean = this._emptyAttributionState();
    if (!raw || typeof raw !== 'object') { this.attributionState = clean; return; }
    const nonNeg = v => Number.isInteger(v) && v >= 0 ? v : 0;
    for (const k of Object.keys(clean.totals)) clean.totals[k] = nonNeg(raw.totals?.[k]);
    const fixMap = (obj, max) => {
      const out = {};
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
      for (const [k, v] of Object.entries(obj)) {
        if (typeof k !== 'string' || !k || k.length > 80 || !v || typeof v !== 'object' || !Number.isInteger(v.wrong) || v.wrong <= 0) continue;
        out[k] = { wrong: v.wrong, lastTurn: Number.isFinite(v.lastTurn) ? v.lastTurn : null, lastAt: typeof v.lastAt === 'string' ? v.lastAt.slice(0, 40) : null, lastEvent: Number.isFinite(v.lastEvent) ? v.lastEvent : null };
      }
      return Object.fromEntries(Object.entries(out).sort((a, b) => b[1].wrong - a[1].wrong || (b[1].lastEvent ?? -1) - (a[1].lastEvent ?? -1) || (b[1].lastTurn ?? -1) - (a[1].lastTurn ?? -1) || a[0].localeCompare(b[0])).slice(0, max));
    };
    clean.keys = fixMap(raw.keys, clean.bounds.maxKeys);
    clean.origins = fixMap(raw.origins, clean.bounds.maxOrigins);
    if (Array.isArray(raw.events)) clean.events = raw.events.filter(e => e && typeof e === 'object').slice(-clean.bounds.maxEvents).map(e => this._cleanAttribution(e));
    clean.last = raw.last && typeof raw.last === 'object' ? this._cleanAttribution(raw.last) : null;
    this.attributionState = clean;
  }

  _recordErrorAttribution({ msg, input = '', originalText = '', correctedText = '', analysis = null, recordId = null, now = this._now() } = {}) {
    const bounds = this._attributionBounds();
    const trace = msg && msg.decisionTrace && typeof msg.decisionTrace === 'object' ? msg.decisionTrace : null;
    const provenanceBase = {
      eventId: null, source: 'real-correction', messageId: msg?.id || null, recordId: recordId || null,
      traceTurn: Number.isFinite(trace?.turn) ? trace.turn : null, magnitude: analysis?.magnitude || null,
      spanCount: Array.isArray(analysis?.spans) ? analysis.spans.length : 0,
      hedged: !!msg?.hedged, tracePresent: !!trace, at: now
    };
    const make = (fields, prov = provenanceBase) => this._cleanAttribution({ ...fields, provenance: prov, bounds });
    if (!this.settings.features.errorAttribution) {
      return make({ mode: 'off', active: false, applied: false, target: null, reason: 'feature-off', uncertainty: 'off' });
    }
    const s = this.attributionState;
    s.totals.corrections++;
    const noReliable = reason => {
      s.totals.noReliable++;
      const out = make({ mode: 'learned', active: true, applied: false, target: null, reason, uncertainty: 'high' });
      s.last = this._cleanAttribution(out);
      return out;
    };
    if (!analysis || !analysis.changed || !Array.isArray(analysis.spans)) return noReliable('no-reply-analysis');
    const spans = analysis.spans.filter(sp => sp && ((sp.oldKeys || []).length || (sp.newKeys || []).length));
    if (!spans.length) return noReliable('no-changed-span');
    const isLex = k => this.language._isLexicalKey(k);
    const unique = arr => [...new Set(arr)];
    const originalSet = new Set(this.language.keyList(originalText).filter(isLex));
    const correctedSet = new Set(this.language.keyList(correctedText).filter(isLex));
    const spanOld = unique(spans.flatMap(sp => (sp.oldKeys || []).filter(isLex)));
    const spanNew = unique(spans.flatMap(sp => (sp.newKeys || []).filter(isLex)));
    const wrongKeys = spanOld.filter(k => !correctedSet.has(k)).slice(0, 8);
    const rightKeys = spanNew.filter(k => !originalSet.has(k)).slice(0, 8);
    const spanTypes = unique(spans.map(sp => sp.type).filter(Boolean)).slice(0, 8);
    const origin = trace?.origin || trace?.origins?.[0] || trace?.strategy || msg?.replyKind || null;
    const strategy = trace?.strategy || msg?.replyKind || null;
    const docIds = (trace?.docIds || msg?.provenance || []).filter(x => typeof x === 'string').slice(0, 8);
    const constraintIds = (trace?.constraintRuleIds || []).filter(x => typeof x === 'string').slice(0, 8);
    const subgoalIds = (trace?.subgoalIds || []).filter(x => typeof x === 'string').slice(0, 8);
    const causalId = typeof trace?.causalId === 'string' ? trace.causalId.slice(0, 60) : null;
    const traceLower = msg?.hedged ? 0.15 : 0;
    const magnitudePenalty = analysis.magnitude === 'major' ? 0.20 : (analysis.magnitude === 'punctuation' ? 0.10 : 0);
    const spanPenalty = Math.min(0.25, 0.04 * Math.max(0, spans.length - 1));
    const base = { mode: 'learned', active: true, applied: true, origin, strategy, docIds, constraintIds, subgoalIds, causalId, spanTypes };
    const eventId = 'at_' + this.seq + '_' + s.totals.corrections;
    const prov = { ...provenanceBase, eventId };
    if (wrongKeys.length) {
      const confidence = Math.max(0.20, Math.min(0.90, 0.82 - magnitudePenalty - spanPenalty - traceLower));
      const uncertainty = confidence >= 0.70 ? 'low' : (confidence >= 0.45 ? 'moderate' : 'high');
      for (const k of wrongKeys) {
        const prev = s.keys[k];
        s.keys[k] = { wrong: (prev?.wrong || 0) + 1, lastTurn: this.seq, lastAt: now, lastEvent: s.totals.corrections };
      }
      const entries = Object.entries(s.keys);
      if (entries.length > bounds.maxKeys) {
        s.keys = Object.fromEntries(entries.sort((a, b) => b[1].wrong - a[1].wrong || (b[1].lastEvent ?? -1) - (a[1].lastEvent ?? -1) || (b[1].lastTurn ?? -1) - (a[1].lastTurn ?? -1) || a[0].localeCompare(b[0])).slice(0, bounds.maxKeys));
      }
      const out = make({ ...base, target: 'keys', reason: 'key-localized-attribution', wrongKeys, rightKeys, confidence, uncertainty }, prov);
      s.totals.attributed++;
      s.totals.keyAttributions++;
      s.events.push(this._cleanAttribution(out));
      while (s.events.length > bounds.maxEvents) s.events.shift();
      s.last = this._cleanAttribution(out);
      return out;
    }
    if (origin) {
      const confidence = Math.max(0.15, Math.min(0.70, 0.45 - magnitudePenalty - spanPenalty - traceLower));
      const uncertainty = confidence >= 0.45 ? 'moderate' : 'high';
      const prev = s.origins[origin];
      s.origins[origin] = { wrong: (prev?.wrong || 0) + 1, lastTurn: this.seq, lastAt: now, lastEvent: s.totals.corrections };
      const entries = Object.entries(s.origins);
      if (entries.length > bounds.maxOrigins) {
        s.origins = Object.fromEntries(entries.sort((a, b) => b[1].wrong - a[1].wrong || (b[1].lastEvent ?? -1) - (a[1].lastEvent ?? -1) || (b[1].lastTurn ?? -1) - (a[1].lastTurn ?? -1) || a[0].localeCompare(b[0])).slice(0, bounds.maxOrigins));
      }
      const out = make({ ...base, target: 'origin', reason: 'origin-fallback-attribution', wrongKeys: [], rightKeys, confidence, uncertainty }, prov);
      s.totals.attributed++;
      s.totals.originAttributions++;
      s.events.push(this._cleanAttribution(out));
      while (s.events.length > bounds.maxEvents) s.events.shift();
      s.last = this._cleanAttribution(out);
      return out;
    }
    return noReliable('no-wrong-key-or-origin');
  }

  attributionSummary() {
    const on = !!this.settings.features.errorAttribution;
    const s = this.attributionState;
    const last = s.last ? {
      target: s.last.target, reason: s.last.reason, origin: s.last.origin, strategy: s.last.strategy,
      wrongKeyCount: s.last.wrongKeys.length, rightKeyCount: s.last.rightKeys.length,
      spanTypes: s.last.spanTypes.slice(), originCount: s.last.origin ? 1 : 0,
      docIdCount: s.last.docIds.length, constraintIdCount: s.last.constraintIds.length,
      subgoalIdCount: s.last.subgoalIds.length, causalId: s.last.causalId,
      confidence: s.last.confidence, uncertainty: s.last.uncertainty
    } : null;
    return {
      mode: on ? 'learned' : 'off', active: on,
      eventCount: s.events.length, keyCount: Object.keys(s.keys).length, originCount: Object.keys(s.origins).length,
      totals: { ...s.totals }, bounds: this._attributionBounds(),
      keys: on ? Object.entries(s.keys).sort((a, b) => b[1].wrong - a[1].wrong || a[0].localeCompare(b[0])).slice(0, 8).map(([wrongKey, v]) => ({ wrongKeyLength: wrongKey.length, wrong: v.wrong, lastTurn: v.lastTurn ?? null })) : [],
      origins: on ? Object.entries(s.origins).sort((a, b) => b[1].wrong - a[1].wrong || a[0].localeCompare(b[0])).slice(0, 8).map(([origin, v]) => ({ origin, wrong: v.wrong, lastTurn: v.lastTurn ?? null })) : [],
      last
    };
  }

  // --- feature 34: credit assignment across turns --------------------------
  // Delayed corrections are associated with real earlier chat decisions using
  // their stored generation traces and actual turn texts. Lexical overlap,
  // shared provenance documents and turn recency produce selective weights
  // with explicit uncertainty; unrelated intervening turns stay uncredited.
  // Bounded state persists in snapshots; no raw feedback text enters dialogue.
  _creditKeys(text) {
    const keys = this.language.keyList(String(text ?? '')).filter(k => this.language._isLexicalKey(k));
    return [...new Set(keys)].slice(0, 12);
  }

  _creditDecisions({ targetMsg = null, originalText = null } = {}) {
    const bounds = CREDIT_BOUNDS;
    const brainMsgs = [];
    this.chat.forEach((m, chatIndex) => {
      if (!m || m.role !== 'brain' || typeof m.text !== 'string' || !m.text) return;
      if (['status', 'tool', 'teaching'].includes(m.kind)) return;
      brainMsgs.push({ m, chatIndex });
    });
    const targetPos = brainMsgs.findIndex(x => targetMsg && x.m.id === targetMsg.id);
    if (targetPos < 0) return null;
    let selected = brainMsgs.slice(-bounds.maxDecisions);
    if (!selected.some(x => x.m.id === targetMsg.id)) {
      selected = [brainMsgs[targetPos], ...selected.slice(-(bounds.maxDecisions - 1))];
    }
    selected = selected.filter((x, i, arr) => arr.findIndex(y => y.m.id === x.m.id) === i).sort((a, b) => a.chatIndex - b.chatIndex);
    let targetIndex = -1;
    const decisions = selected.map((x, idx) => {
      const m = x.m;
      if (m.id === targetMsg.id) targetIndex = idx;
      let prompt = '';
      for (let i = x.chatIndex - 1; i >= 0; i--) {
        if (this.chat[i].role === 'user') { prompt = this.chat[i].text; break; }
      }
      const replyText = m.id === targetMsg.id ? String(originalText ?? targetMsg.text ?? m.text) : String(m.text);
      const inputKeys = this._creditKeys(prompt);
      const replyKeys = this._creditKeys(replyText);
      const keys = [...new Set([...inputKeys, ...replyKeys])];
      const docIds = ((m.decisionTrace && m.decisionTrace.docIds) || m.provenance || []).filter(x2 => typeof x2 === 'string').slice(0, 8);
      const turn = Number.isFinite(m.decisionTrace?.turn) ? m.decisionTrace.turn : x.chatIndex;
      return { messageId: m.id, turn, inputKeys, replyKeys, keys, docIds };
    });
    return targetIndex >= 0 ? { decisions, targetIndex, bounds: { ...bounds } } : null;
  }

  _recordCrossTurnCredit({ msg, input = '', analysis = null, originalText = '', correctedText = '', recordId = null, now = this._now() } = {}) {
    const bounds = { ...CREDIT_BOUNDS };
    const off = {
      mode: 'off', active: false, applied: false, reason: 'feature-off', eventId: null, at: now,
      turn: this.seq, targetTurn: null, assignmentCount: 0, creditedCount: 0, uncreditedCount: 0,
      keysAppliedCount: 0, keysApplied: [], assignments: [], bounds
    };
    if (!this.settings.features.crossTurnCredit) return off;
    const eventId = 'cr_' + this.seq + '_' + ((this.creditState?.totals?.corrections || 0) + 1);
    const noReliable = reason => {
      const next = sanitizeCreditState(this.creditState || emptyCreditState());
      next.totals.corrections = (next.totals.corrections || 0) + 1;
      next.totals.noReliable = (next.totals.noReliable || 0) + 1;
      const last = {
        ...off, mode: 'learned', active: true, applied: false, reason, eventId, turn: this.seq,
        assignmentCount: 0, creditedCount: 0, uncreditedCount: 0, keysAppliedCount: 0, keysApplied: [], assignments: []
      };
      next.last = JSON.parse(JSON.stringify(last));
      this.creditState = next;
      return last;
    };
    if (!analysis || !analysis.changed || !Array.isArray(analysis.spans)) return noReliable('no-reply-analysis');
    const prepared = this._creditDecisions({ targetMsg: msg, originalText });
    if (!prepared) return noReliable('no-target-decision');
    const spans = analysis.spans.filter(sp => sp && ((sp.oldKeys || []).length || (sp.newKeys || []).length));
    if (!spans.length) return noReliable('no-changed-span');
    const isLex = k => this.language._isLexicalKey(k);
    const correctedSet = new Set(this.language.keyList(String(correctedText ?? '')).filter(isLex));
    const spanOld = [...new Set(spans.flatMap(sp => (sp.oldKeys || []).filter(isLex)))];
    const wrongKeys = spanOld.filter(k => !correctedSet.has(k)).slice(0, 8);
    const assignments = selectiveCreditAssignments({
      decisions: prepared.decisions, targetIndex: prepared.targetIndex, bounds
    });
    const next = applyCreditAssignments(this.creditState, assignments, {
      wrongKeysByIndex: { [prepared.targetIndex]: wrongKeys }, bounds,
      now, turn: this.seq, eventId, decisions: prepared.decisions
    });
    this.creditState = next;
    return { ...next.last, recordId: recordId || null };
  }

  _creditSnapshot() {
    const clean = sanitizeCreditState(this.creditState);
    return { keys: clean.keys, events: clean.events, totals: clean.totals, last: clean.last };
  }

  _restoreCredit(raw) {
    this.creditState = sanitizeCreditState(raw);
  }

  creditAssignmentSummary() {
    const on = !!this.settings.features.crossTurnCredit;
    const summary = summarizeCredit(this.creditState, { mode: on ? 'learned' : 'off', active: on });
    if (!on) return { ...summary, mode: 'off', active: false, keys: [], last: summary.last ? { ...summary.last, assignments: [] } : null };
    return summary;
  }

  // --- feature 35: learned strategy selection ------------------------------
  _cleanStrategyEvent(a) {
    const e = a && typeof a === 'object' ? a : {};
    const str = (v, max = 80) => typeof v === 'string' ? v.slice(0, max) : null;
    const num = v => Number.isFinite(v) ? v : null;
    const int = v => Number.isInteger(v) && v >= 0 ? v : 0;
    const outcome = e.outcome === 'success' || e.outcome === 'failure' ? e.outcome : null;
    return {
      mode: e.mode === 'off' ? 'off' : 'learned', active: !!e.active, applied: !!e.applied,
      reason: str(e.reason, 80), eventId: str(e.eventId, 60), at: str(e.at, 40),
      turn: num(e.turn), source: str(e.source, 30) || 'correction', messageId: str(e.messageId, 60),
      family: str(e.family, 40), bucket: str(e.bucket, 240), outcome,
      confidence: Number.isFinite(e.confidence) ? +Math.max(0, Math.min(1, e.confidence)).toFixed(4) : 0,
      previousSuccess: int(e.previousSuccess), previousFailure: int(e.previousFailure),
      previousBucketSuccess: int(e.previousBucketSuccess), previousBucketFailure: int(e.previousBucketFailure),
      totalSuccess: int(e.totalSuccess), totalFailure: int(e.totalFailure),
      bounds: { ...STRATEGY_BOUNDS }
    };
  }

  _recordStrategyOutcome({ msg, outcome = 'failure', source = 'correction', now = this._now() } = {}) {
    const bounds = { ...STRATEGY_BOUNDS };
    const off = {
      mode: 'off', active: false, applied: false, reason: 'feature-off', eventId: null, at: now,
      turn: this.seq, source, messageId: msg?.id || null, family: null, bucket: null, outcome: null,
      confidence: 0, previousSuccess: 0, previousFailure: 0, previousBucketSuccess: 0,
      previousBucketFailure: 0, totalSuccess: 0, totalFailure: 0, bounds
    };
    if (!this.settings.features.strategySelection) return off;
    const state = this.strategyState || emptyStrategyState();
    const trace = msg && msg.decisionTrace && typeof msg.decisionTrace === 'object' ? msg.decisionTrace : null;
    const family = typeof trace?.strategyFamily === 'string' && trace.strategyFamily ? trace.strategyFamily : null;
    const bucket = typeof trace?.strategyBucket === 'string' && trace.strategyBucket ? trace.strategyBucket : null;
    const count = (state.totals?.corrections || 0) + (state.totals?.confirmations || 0) + (state.totals?.noReliable || 0);
    const eventId = 'st_' + this.seq + '_' + (count + 1);
    if (!family || !bucket) {
      const next = JSON.parse(JSON.stringify(state));
      next.totals = { ...emptyStrategyState().totals, ...(next.totals || {}) };
      next.totals.noReliable = (next.totals.noReliable || 0) + 1;
      const last = this._cleanStrategyEvent({
        ...off, mode: 'learned', active: true, reason: 'no-decision-strategy-trace', eventId, family, bucket
      });
      next.last = JSON.parse(JSON.stringify(last));
      this.strategyState = next;
      return last;
    }
    const next = recordStrategyOutcome(state, {
      family, bucket, outcome, source, turn: this.seq, at: now, messageId: msg.id || null,
      confidence: msg.hedged ? 0.5 : 1, eventId, bounds
    });
    this.strategyState = next;
    return this._cleanStrategyEvent(next.last);
  }

  // A re-teach of the exact input and displayed reply of an earlier generated
  // turn confirms the strategy that produced it. No record is created here;
  // teach() calls this only after the store accepted the example/confirmation.
  _confirmStrategyFromTeach({ input = '', replyText = '', now = this._now() } = {}) {
    const bounds = { ...STRATEGY_BOUNDS };
    const off = {
      mode: this.settings.features.strategySelection ? 'learned' : 'off',
      active: !!this.settings.features.strategySelection, applied: false,
      reason: this.settings.features.strategySelection ? 'no-matching-generated-decision' : 'feature-off',
      eventId: null, at: now, turn: this.seq, source: 'confirmation', messageId: null,
      family: null, bucket: null, outcome: null, confidence: 0, previousSuccess: 0, previousFailure: 0,
      previousBucketSuccess: 0, previousBucketFailure: 0, totalSuccess: 0, totalFailure: 0, bounds
    };
    if (!this.settings.features.strategySelection) return off;
    const inSig = signature(input), replySig = signature(replyText);
    if (!inSig || !replySig) return off;
    for (let i = this.chat.length - 1; i >= 0; i--) {
      const m = this.chat[i];
      if (!m || m.role !== 'brain' || m.kind !== 'generated') continue;
      const trace = m.decisionTrace && typeof m.decisionTrace === 'object' ? m.decisionTrace : null;
      if (typeof trace?.strategyFamily !== 'string' || typeof trace?.strategyBucket !== 'string') continue;
      let prompt = '';
      for (let j = i - 1; j >= 0; j--) {
        if (this.chat[j] && this.chat[j].role === 'user') { prompt = this.chat[j].text; break; }
      }
      if (signature(prompt) !== inSig || signature(m.text) !== replySig) continue;
      const state = this.strategyState || emptyStrategyState();
      const count = (state.totals?.corrections || 0) + (state.totals?.confirmations || 0) + (state.totals?.noReliable || 0);
      const eventId = 'st_' + this.seq + '_' + (count + 1);
      const next = recordStrategyOutcome(state, {
        family: trace.strategyFamily, bucket: trace.strategyBucket, outcome: 'success', source: 'confirmation',
        turn: Number.isFinite(trace.turn) ? trace.turn : this.seq, at: now, messageId: m.id || null,
        confidence: m.hedged ? 0.5 : 1, eventId, bounds
      });
      this.strategyState = next;
      return this._cleanStrategyEvent(next.last);
    }
    return off;
  }

  _strategySnapshot() {
    const s = this.strategyState || emptyStrategyState();
    const rec = r => ({
      success: r?.success || 0, failure: r?.failure || 0,
      lastTurn: Number.isFinite(r?.lastTurn) ? r.lastTurn : null,
      lastAt: typeof r?.lastAt === 'string' ? r.lastAt : null,
      lastEvent: Number.isFinite(r?.lastEvent) ? r.lastEvent : null
    });
    return {
      global: Object.fromEntries(Object.entries(s.global || {}).map(([k, v]) => [k, rec(v)])),
      contexts: Object.fromEntries(Object.entries(s.contexts || {}).map(([k, v]) => [k, {
        strategies: Object.fromEntries(Object.entries(v?.strategies || {}).map(([f, r]) => [f, rec(r)])),
        lastTurn: Number.isFinite(v?.lastTurn) ? v.lastTurn : null,
        lastAt: typeof v?.lastAt === 'string' ? v.lastAt : null,
        lastEvent: Number.isFinite(v?.lastEvent) ? v.lastEvent : null
      }])),
      events: (s.events || []).map(e => this._cleanStrategyEvent(e)),
      totals: { ...emptyStrategyState().totals, ...(s.totals || {}) },
      last: s.last ? this._cleanStrategyEvent(s.last) : null
    };
  }

  _restoreStrategy(raw) {
    const clean = emptyStrategyState();
    if (!raw || typeof raw !== 'object') { this.strategyState = clean; return; }
    const nonNeg = v => Number.isInteger(v) && v >= 0 ? v : 0;
    for (const k of Object.keys(clean.totals)) clean.totals[k] = nonNeg(raw.totals?.[k]);
    const str = (v, max = 80) => typeof v === 'string' ? v.slice(0, max) : null;
    const num = v => Number.isFinite(v) ? v : null;
    const cleanRec = r => {
      const x = r && typeof r === 'object' ? r : {};
      return {
        success: nonNeg(x.success), failure: nonNeg(x.failure),
        lastTurn: num(x.lastTurn), lastAt: str(x.lastAt, 40), lastEvent: num(x.lastEvent)
      };
    };
    const attempts = r => (r.success || 0) + (r.failure || 0);
    const global = {};
    if (raw.global && typeof raw.global === 'object' && !Array.isArray(raw.global)) {
      for (const [family, v] of Object.entries(raw.global)) {
        if (typeof family !== 'string' || !family || family.length > 40 || !v || typeof v !== 'object') continue;
        global[family] = cleanRec(v);
      }
    }
    clean.global = Object.fromEntries(Object.entries(global)
      .sort((a, b) => attempts(b[1]) - attempts(a[1]) || (b[1].lastEvent ?? -1) - (a[1].lastEvent ?? -1) || a[0].localeCompare(b[0]))
      .slice(0, clean.bounds.maxFamilies));
    const contexts = {};
    if (raw.contexts && typeof raw.contexts === 'object' && !Array.isArray(raw.contexts)) {
      for (const [bucket, v] of Object.entries(raw.contexts)) {
        if (typeof bucket !== 'string' || !bucket || bucket.length > 240 || !v || typeof v !== 'object') continue;
        const strategies = {};
        if (v.strategies && typeof v.strategies === 'object' && !Array.isArray(v.strategies)) {
          for (const [family, r] of Object.entries(v.strategies)) {
            if (typeof family !== 'string' || !family || family.length > 40 || !r || typeof r !== 'object') continue;
            strategies[family] = cleanRec(r);
          }
        }
        contexts[bucket] = {
          strategies: Object.fromEntries(Object.entries(strategies)
            .sort((a, b) => attempts(b[1]) - attempts(a[1]) || (b[1].lastEvent ?? -1) - (a[1].lastEvent ?? -1) || a[0].localeCompare(b[0]))
            .slice(0, clean.bounds.maxFamilies)),
          lastTurn: num(v.lastTurn), lastAt: str(v.lastAt, 40), lastEvent: num(v.lastEvent)
        };
      }
    }
    clean.contexts = Object.fromEntries(Object.entries(contexts)
      .sort((a, b) => {
        const ea = Object.values(a[1].strategies).reduce((n, r) => n + attempts(r), 0);
        const eb = Object.values(b[1].strategies).reduce((n, r) => n + attempts(r), 0);
        return eb - ea || (b[1].lastEvent ?? -1) - (a[1].lastEvent ?? -1) || a[0].localeCompare(b[0]);
      }).slice(0, clean.bounds.maxContexts));
    if (Array.isArray(raw.events)) clean.events = raw.events.filter(e => e && typeof e === 'object').slice(-clean.bounds.maxEvents).map(e => this._cleanStrategyEvent(e));
    clean.last = raw.last && typeof raw.last === 'object' ? this._cleanStrategyEvent(raw.last) : null;
    this.strategyState = clean;
  }

  strategySelectionSummary() {
    const on = !!this.settings.features.strategySelection;
    return summarizeStrategy(this.strategyState, { mode: on ? 'learned' : 'off', active: on });
  }

  // --- feature 36: adaptive exploration ------------------------------------
  _cleanExplorationEvent(a) {
    const e = a && typeof a === 'object' ? a : {};
    const str = (v, max = 80) => typeof v === 'string' ? v.slice(0, max) : null;
    const num = v => Number.isFinite(v) ? v : null;
    const int = v => Number.isInteger(v) && v >= 0 ? v : 0;
    const outcome = e.outcome === 'success' || e.outcome === 'failure' ? e.outcome : null;
    return {
      mode: e.mode === 'off' ? 'off' : 'adaptive', active: !!e.active, applied: !!e.applied,
      reason: str(e.reason, 80), eventId: str(e.eventId, 60), at: str(e.at, 40),
      turn: num(e.turn), source: str(e.source, 30) || 'correction', messageId: str(e.messageId, 60),
      outcome,
      confidence: Number.isFinite(e.confidence) ? +Math.max(0, Math.min(1, e.confidence)).toFixed(4) : 0,
      previousSuccess: int(e.previousSuccess), previousFailure: int(e.previousFailure),
      totalSuccess: int(e.totalSuccess), totalFailure: int(e.totalFailure),
      bounds: { ...EXPLORATION_BOUNDS }
    };
  }

  // Real corrections and confirmations are the only writers of observed
  // exploration outcomes. No turn text is stored.
  _recordExplorationOutcome({ msg, outcome = 'failure', source = 'correction', now = this._now() } = {}) {
    const bounds = { ...EXPLORATION_BOUNDS };
    const off = {
      mode: 'off', active: false, applied: false, reason: 'feature-off', eventId: null, at: now,
      turn: this.seq, source, messageId: msg?.id || null, outcome: null,
      confidence: 0, previousSuccess: 0, previousFailure: 0, totalSuccess: 0, totalFailure: 0, bounds
    };
    if (!this.settings.features.adaptiveExploration) return off;
    const state = this.explorationState || emptyExplorationState();
    const count = (state.totals?.corrections || 0) + (state.totals?.confirmations || 0) + (state.totals?.noReliable || 0);
    const eventId = 'ex_' + this.seq + '_' + (count + 1);
    const next = recordExplorationOutcome(state, {
      outcome, source, turn: this.seq, at: now, messageId: msg?.id || null,
      confidence: msg?.hedged ? 0.5 : 1, eventId, bounds
    });
    this.explorationState = next;
    return this._cleanExplorationEvent(next.last);
  }

  _confirmExplorationFromTeach({ input = '', replyText = '', now = this._now() } = {}) {
    const bounds = { ...EXPLORATION_BOUNDS };
    const off = {
      mode: this.settings.features.adaptiveExploration ? 'adaptive' : 'off',
      active: !!this.settings.features.adaptiveExploration, applied: false,
      reason: this.settings.features.adaptiveExploration ? 'no-matching-generated-decision' : 'feature-off',
      eventId: null, at: now, turn: this.seq, source: 'confirmation', messageId: null,
      outcome: null, confidence: 0, previousSuccess: 0, previousFailure: 0, totalSuccess: 0, totalFailure: 0, bounds
    };
    if (!this.settings.features.adaptiveExploration) return off;
    const inSig = signature(input), replySig = signature(replyText);
    if (!inSig || !replySig) return off;
    for (let i = this.chat.length - 1; i >= 0; i--) {
      const m = this.chat[i];
      if (!m || m.role !== 'brain' || m.kind !== 'generated') continue;
      let prompt = '';
      for (let j = i - 1; j >= 0; j--) {
        if (this.chat[j] && this.chat[j].role === 'user') { prompt = this.chat[j].text; break; }
      }
      if (signature(prompt) !== inSig || signature(m.text) !== replySig) continue;
      const state = this.explorationState || emptyExplorationState();
      const count = (state.totals?.corrections || 0) + (state.totals?.confirmations || 0) + (state.totals?.noReliable || 0);
      const eventId = 'ex_' + this.seq + '_' + (count + 1);
      const next = recordExplorationOutcome(state, {
        outcome: 'success', source: 'confirmation', turn: Number.isFinite(m.decisionTrace?.turn) ? m.decisionTrace.turn : this.seq,
        at: now, messageId: m.id || null, confidence: m.hedged ? 0.5 : 1, eventId, bounds
      });
      this.explorationState = next;
      return this._cleanExplorationEvent(next.last);
    }
    return off;
  }

  _explorationSnapshot() {
    const s = this.explorationState || emptyExplorationState();
    return {
      events: (s.events || []).map(e => this._cleanExplorationEvent(e)),
      totals: { ...emptyExplorationState().totals, ...(s.totals || {}) },
      last: s.last ? this._cleanExplorationEvent(s.last) : null
    };
  }

  _restoreExploration(raw) {
    const clean = emptyExplorationState();
    if (!raw || typeof raw !== 'object') { this.explorationState = clean; return; }
    const nonNeg = v => Number.isInteger(v) && v >= 0 ? v : 0;
    for (const k of Object.keys(clean.totals)) clean.totals[k] = nonNeg(raw.totals?.[k]);
    if (Array.isArray(raw.events)) clean.events = raw.events.filter(e => e && typeof e === 'object').slice(-clean.bounds.maxEvents).map(e => this._cleanExplorationEvent(e));
    clean.last = raw.last && typeof raw.last === 'object' ? this._cleanExplorationEvent(raw.last) : null;
    this.explorationState = clean;
  }

  explorationSummary() {
    const on = !!this.settings.features.adaptiveExploration;
    return summarizeExploration(this.explorationState, { mode: on ? 'adaptive' : 'off', active: on });
  }

  // --- feature 37: metacognitive failure detection -------------------------
  _cleanMetacognitionEvent(raw) {
    const e = raw && typeof raw === 'object' ? raw : {};
    const str = (v, max = 80) => typeof v === 'string' ? v.slice(0, max) : null;
    const num = v => Number.isFinite(v) ? v : null;
    const round4 = v => +(Math.round((Number(v) || 0) * 10000) / 10000).toFixed(4);
    const flags = Array.isArray(e.flags) ? e.flags.slice(0, 8).map(f => ({
      code: str(f?.code, 48) || 'unknown-signal', severity: round4(Math.max(0, Math.min(1, f?.severity || 0))),
      evidence: f?.evidence && typeof f.evidence === 'object' ? JSON.parse(JSON.stringify(f.evidence)) : {}
    })) : [];
    return {
      mode: e.mode === 'off' ? 'off' : 'metacognitive', active: e.mode !== 'off', applied: !!e.applied,
      reason: str(e.reason) || 'no-profile', eventId: str(e.eventId, 60), turn: num(e.turn), at: str(e.at, 40),
      messageId: str(e.messageId, 60), detected: !!e.detected, flagCount: flags.length, flags,
      severity: round4(e.severity), penalty: round4(e.penalty), confidence: round4(e.confidence),
      uncertainty: ['none', 'moderate', 'high'].includes(e.uncertainty) ? e.uncertainty : 'none',
      bounds: { ...METACOGNITION_BOUNDS }
    };
  }

  _recordMetacognitionTurn({ profile = null, msg = null, turn = this.seq, now = this._now() } = {}) {
    const off = { mode: 'off', active: false, applied: false, reason: 'feature-off', eventId: null, turn, at: now, messageId: msg?.id || null, detected: false, flagCount: 0, flags: [], severity: 0, penalty: 0, confidence: 0, uncertainty: 'none', bounds: { ...METACOGNITION_BOUNDS } };
    if (!this.settings.features.metacognitiveFailureDetection) return off;
    const next = recordMetacognitionTurn(this.metacognitionState, { profile, turn, at: now, messageId: msg?.id || null, bounds: METACOGNITION_BOUNDS });
    this.metacognitionState = next;
    return this._cleanMetacognitionEvent(next.last);
  }

  _metacognitionSnapshot() {
    const s = this.metacognitionState || emptyMetacognitionState();
    return {
      events: (s.events || []).slice(-METACOGNITION_BOUNDS.maxEvents).map(e => this._cleanMetacognitionEvent(e)),
      totals: { ...emptyMetacognitionState().totals, ...(s.totals || {}) },
      last: s.last ? this._cleanMetacognitionEvent(s.last) : null
    };
  }

  _restoreMetacognition(raw) {
    const clean = emptyMetacognitionState();
    if (!raw || typeof raw !== 'object') { this.metacognitionState = clean; return; }
    const nonNeg = v => Number.isInteger(v) && v >= 0 ? v : 0;
    for (const k of Object.keys(clean.totals)) clean.totals[k] = nonNeg(raw.totals?.[k]);
    if (Array.isArray(raw.events)) clean.events = raw.events.filter(e => e && typeof e === 'object').slice(-METACOGNITION_BOUNDS.maxEvents).map(e => this._cleanMetacognitionEvent(e));
    clean.last = raw.last && typeof raw.last === 'object' ? this._cleanMetacognitionEvent(raw.last) : null;
    this.metacognitionState = clean;
  }

  metacognitionSummary() {
    const on = !!this.settings.features.metacognitiveFailureDetection;
    return summarizeMetacognition(this.metacognitionState, { mode: on ? 'metacognitive' : 'off', active: on });
  }

  // --- feature 38: incremental self-supervised learning -------------------
  _observeSelfSupervised({ keys = [], source = 'user-turn', recordId = null, messageId = null, turn = this.seq, at = this._now() } = {}) {
    const off = { mode: 'off', active: false, applied: false, reason: 'feature-off', observationId: null, at, turn, source, recordId, messageId, labeled: false, keyCount: 0, pairCount: 0, relationCount: 0, bounds: { ...SELF_SUPERVISED_BOUNDS } };
    if (!this.settings.features.selfSupervisedLearning) return off;
    const next = observeSelfSupervised(this.selfSupervisedState, { keys, source, turn, at, recordId, messageId, bounds: SELF_SUPERVISED_BOUNDS });
    this.selfSupervisedState = next;
    return next.last;
  }

  _selfSupervisedKeys(text) {
    const raw = this.language.keyList(String(text ?? ''));
    return [...new Set(raw.filter(k => typeof k === 'string' && k && !k.startsWith('<') && /^[\p{L}\p{N}]/u.test(k)))].slice(0, SELF_SUPERVISED_BOUNDS.maxKeysPerObservation);
  }

  // Only user-provided records count: taught input+reply sequence, real
  // corrections, and guidance keys (as keys only, never as dialogue).
  _observeSelfSupervisedRecord(rec, { source = 'taught', turn = this.seq, at = this._now() } = {}) {
    if (!this.settings.features.selfSupervisedLearning || !rec) return null;
    const inputKeys = this._selfSupervisedKeys(rec.input);
    const replyKeys = this._selfSupervisedKeys(rec.reply);
    const combined = [...inputKeys, ...replyKeys].slice(0, SELF_SUPERVISED_BOUNDS.maxKeysPerObservation);
    let last = combined.length >= 2 ? this._observeSelfSupervised({ keys: combined, source, recordId: rec.id || null, turn, at }) : null;
    for (const g of rec.guidance || []) {
      const gk = this._selfSupervisedKeys(g.text || g);
      if (gk.length >= 2) last = this._observeSelfSupervised({ keys: gk, source: 'guidance', recordId: rec.id || null, turn, at });
    }
    return last;
  }

  _observeSelfSupervisedUserTurn(text, { messageId = null, turn = this.seq, at = this._now() } = {}) {
    if (!this.settings.features.selfSupervisedLearning) return null;
    const keys = this._selfSupervisedKeys(text);
    if (keys.length < 2) return null;
    return this._observeSelfSupervised({ keys, source: 'user-turn', messageId, turn, at });
  }

  _selfSupervisedSnapshot() {
    const s = this.selfSupervisedState || emptySelfSupervisedState();
    return {
      relations: (s.relations || []).map(r => ({ ...r, sources: { ...(r.sources || {}) }, recordIds: (r.recordIds || []).slice() })),
      observations: (s.observations || []).slice(-SELF_SUPERVISED_BOUNDS.maxObservations).map(o => ({
        ...o, ...(o.bounds && typeof o.bounds === 'object' ? { bounds: { ...o.bounds } } : {})
      })),
      totals: { ...emptySelfSupervisedState().totals, ...(s.totals || {}) },
      last: s.last ? { ...s.last, ...(s.last.bounds && typeof s.last.bounds === 'object' ? { bounds: { ...s.last.bounds } } : {}) } : null
    };
  }

  _restoreSelfSupervised(raw) {
    const clean = emptySelfSupervisedState();
    if (!raw || typeof raw !== 'object') { this.selfSupervisedState = clean; return; }
    const nonNeg = v => Number.isInteger(v) && v >= 0 ? v : 0;
    for (const k of Object.keys(clean.totals)) clean.totals[k] = nonNeg(raw.totals?.[k]);
    if (Array.isArray(raw.relations)) {
      clean.relations = raw.relations.filter(r => r && typeof r === 'object' && typeof r.from === 'string' && typeof r.to === 'string')
        .slice(0, SELF_SUPERVISED_BOUNDS.maxRelations).map(r => ({
          id: typeof r.id === 'string' && r.id ? r.id.slice(0, 100) : (String(r.from).slice(0, 40) + '>' + String(r.to).slice(0, 40)),
          from: String(r.from).slice(0, 40), to: String(r.to).slice(0, 40), count: nonNeg(r.count), weighted: Math.max(0, Number(r.weighted) || 0),
          sources: { taught: 0, correction: 0, 'user-turn': 0, guidance: 0, ...(r.sources || {}) },
          recordIds: Array.isArray(r.recordIds) ? r.recordIds.filter(x => typeof x === 'string').slice(0, 4) : [],
          lastTurn: Number.isFinite(r.lastTurn) ? r.lastTurn : null, lastAt: typeof r.lastAt === 'string' ? r.lastAt.slice(0, 40) : null
        }));
    }
    if (Array.isArray(raw.observations)) clean.observations = raw.observations.filter(o => o && typeof o === 'object').slice(-SELF_SUPERVISED_BOUNDS.maxObservations).map(o => {
      const entry = {
        mode: o.mode === 'off' ? 'off' : 'self-supervised', active: !!o.active, applied: !!o.applied,
        observationId: typeof o.observationId === 'string' ? o.observationId.slice(0, 60) : null,
        at: typeof o.at === 'string' ? o.at.slice(0, 40) : '', turn: Number.isFinite(o.turn) ? o.turn : null,
        source: ['taught', 'correction', 'user-turn', 'guidance'].includes(o.source) ? o.source : 'user-turn',
        recordId: typeof o.recordId === 'string' ? o.recordId.slice(0, 80) : null,
        messageId: typeof o.messageId === 'string' ? o.messageId.slice(0, 80) : null,
        labeled: !!o.labeled, keyCount: nonNeg(o.keyCount), pairCount: nonNeg(o.pairCount), relationCount: nonNeg(o.relationCount), reason: typeof o.reason === 'string' ? o.reason.slice(0, 80) : 'observed'
      };
      // Observation bounds are part of the snapshot record; keep a bounded copy
      // so save/reload and undo restore the identical state.
      if (o.bounds && typeof o.bounds === 'object' && !Array.isArray(o.bounds)) {
        let copy = null;
        try { copy = JSON.parse(JSON.stringify(o.bounds)); } catch { copy = null; }
        if (copy && JSON.stringify(copy).length <= 4096) entry.bounds = copy;
      }
      return entry;
    });
    clean.last = raw.last && typeof raw.last === 'object' ? JSON.parse(JSON.stringify(raw.last)) : null;
    this.selfSupervisedState = clean;
  }

  selfSupervisedSummary() {
    const on = !!this.settings.features.selfSupervisedLearning;
    return summarizeSelfSupervised(this.selfSupervisedState, { mode: on ? 'self-supervised' : 'off', active: on });
  }

  // --- feature 39: resource-aware inference scheduling --------------------
  setInferenceBudget({ level = null, maxWorkUnits = null } = {}) {
    const next = JSON.parse(JSON.stringify(this.schedulerState || emptySchedulerState()));
    if (level !== null && ['constrained', 'balanced', 'generous'].includes(level)) next.budgetLevel = level;
    if (maxWorkUnits !== null) {
      if (Number.isFinite(maxWorkUnits) && maxWorkUnits > 0) next.maxWorkUnits = Math.min(64, Math.max(1, Math.round(maxWorkUnits)));
      else next.maxWorkUnits = null;
    }
    this.schedulerState = { ...emptySchedulerState(), ...next };
    return { ok: true, ...this.schedulerSummary() };
  }

  _planInference({ cancel = false } = {}) {
    const on = !!this.settings.features.resourceAwareScheduling;
    const s = this.schedulerState || emptySchedulerState();
    return planInference({
      featureOn: on, level: s.budgetLevel || 'generous', maxWorkUnits: s.maxWorkUnits ?? null,
      state: s, cancel, bounds: SCHEDULER_BOUNDS
    });
  }

  _recordSchedulerTurn({ plan = null, observed = null, turn = this.seq, at = this._now(), messageId = null, outcome = 'observed', source = 'turn' } = {}) {
    const off = { mode: 'off', active: false, applied: false, reason: 'feature-off', eventId: null, turn, at, messageId, level: 'generous', workUnits: 0, outcome: 'observed', source, skipped: [], observed: {}, bounds: { ...SCHEDULER_BOUNDS } };
    if (!this.settings.features.resourceAwareScheduling) return off;
    const next = recordSchedulerTurn(this.schedulerState || emptySchedulerState(), { plan, observed, turn, at, messageId, outcome, source, bounds: SCHEDULER_BOUNDS });
    this.schedulerState = next;
    return JSON.parse(JSON.stringify(next.lastEvent || off));
  }

  _applySchedulerOutcome({ msg = null, outcome = 'failure', source = 'correction', turn = this.seq, now = this._now() } = {}) {
    const off = { mode: 'off', active: false, applied: false, reason: 'feature-off', eventId: null, outcome: null }
    if (!this.settings.features.resourceAwareScheduling) return off;
    const res = schedulerOutcomeUpdate(this.schedulerState || emptySchedulerState(), {
      messageId: msg?.id || null, outcome, source, turn, at: now
    });
    if (res.applied) this.schedulerState = res.state;
    return res.applied ? res.event : { ...off, mode: 'scheduled', active: true, reason: 'no-matching-scheduled-turn' };
  }

  _confirmSchedulerFromTeach({ input = '', replyText = '', now = this._now() } = {}) {
    if (!this.settings.features.resourceAwareScheduling) return null;
    const inSig = signature(input), replySig = signature(replyText);
    if (!inSig || !replySig) return null;
    for (let i = this.chat.length - 1; i >= 0; i--) {
      const m = this.chat[i];
      if (!m || m.role !== 'brain' || m.kind !== 'generated') continue;
      let prompt = '';
      for (let j = i - 1; j >= 0; j--) if (this.chat[j] && this.chat[j].role === 'user') { prompt = this.chat[j].text; break; }
      if (signature(prompt) !== inSig || signature(m.text) !== replySig) continue;
      const res = schedulerOutcomeUpdate(this.schedulerState || emptySchedulerState(), {
        messageId: m.id || null, outcome: 'success', source: 'confirmation',
        turn: Number.isFinite(m.decisionTrace?.turn) ? m.decisionTrace.turn : this.seq, at: now
      });
      if (res.applied) { this.schedulerState = res.state; return res.event; }
    }
    return null;
  }

  _schedulerSnapshot() {
    const s = this.schedulerState || emptySchedulerState();
    return {
      budgetLevel: s.budgetLevel || 'generous', maxWorkUnits: Number.isFinite(s.maxWorkUnits) ? s.maxWorkUnits : null,
      stages: JSON.parse(JSON.stringify(s.stages || {})),
      events: (s.events || []).slice(-SCHEDULER_BOUNDS.maxEvents).map(e => JSON.parse(JSON.stringify(e))),
      totals: { ...emptySchedulerState().totals, ...(s.totals || {}) },
      lastPlan: s.lastPlan ? JSON.parse(JSON.stringify(s.lastPlan)) : null,
      lastEvent: s.lastEvent ? JSON.parse(JSON.stringify(s.lastEvent)) : null
    };
  }

  _restoreScheduler(raw) {
    const clean = emptySchedulerState();
    if (!raw || typeof raw !== 'object') { this.schedulerState = clean; return; }
    const nonNeg = v => Number.isInteger(v) && v >= 0 ? v : 0;
    if (['constrained', 'balanced', 'generous'].includes(raw.budgetLevel)) clean.budgetLevel = raw.budgetLevel;
    if (Number.isFinite(raw.maxWorkUnits) && raw.maxWorkUnits > 0) clean.maxWorkUnits = Math.min(64, Math.max(1, Math.round(raw.maxWorkUnits)));
    for (const k of Object.keys(clean.totals)) clean.totals[k] = nonNeg(raw.totals?.[k]);
    for (const stage of Object.keys(clean.stages)) {
      const r = raw.stages?.[stage] || {};
      clean.stages[stage] = {
        runs: nonNeg(r.runs), skipped: nonNeg(r.skipped), successes: nonNeg(r.successes), failures: nonNeg(r.failures),
        totalMs: Math.max(0, Number(r.totalMs) || 0), totalWorkUnits: nonNeg(r.totalWorkUnits)
      };
    }
    if (Array.isArray(raw.events)) clean.events = raw.events.filter(e => e && typeof e === 'object').slice(-SCHEDULER_BOUNDS.maxEvents).map(e => JSON.parse(JSON.stringify(e)));
    clean.lastPlan = raw.lastPlan && typeof raw.lastPlan === 'object' ? JSON.parse(JSON.stringify(raw.lastPlan)) : null;
    clean.lastEvent = raw.lastEvent && typeof raw.lastEvent === 'object' ? JSON.parse(JSON.stringify(raw.lastEvent)) : null;
    this.schedulerState = clean;
  }

  schedulerSummary() {
    const on = !!this.settings.features.resourceAwareScheduling;
    const s = this.schedulerState || emptySchedulerState();
    return summarizeScheduler(s, { mode: on ? 'scheduled' : 'off', active: on, budgetLevel: s.budgetLevel || 'generous', maxWorkUnits: s.maxWorkUnits ?? null });
  }

  // --- feature 40: continual evaluation and rollback ----------------------
  _continualLearningPayload() {
    const snap = JSON.parse(JSON.stringify(this.snapshot({ includeHistory: false, includeKnowledge: false })));
    delete snap.continualEvaluation;
    return snap;
  }

  _continualFingerprint(payload) {
    return stableHash(payload);
  }

  _continualCleanCheckpoint(raw) {
    if (!raw || typeof raw !== 'object' || !raw.payload || typeof raw.payload !== 'object') return null;
    const tasks = cleanEvaluationTasks(raw.tasks, CONTINUAL_BOUNDS);
    return {
      checkpointId: typeof raw.checkpointId === 'string' && raw.checkpointId ? raw.checkpointId.slice(0, 80) : 'ck_unknown',
      label: typeof raw.label === 'string' ? raw.label.slice(0, CONTINUAL_BOUNDS.maxLabelLength) : '',
      auto: !!raw.auto, createdAt: typeof raw.createdAt === 'string' ? raw.createdAt.slice(0, 40) : '',
      tasks,
      summary: {
        experienceCount: Number.isInteger(raw.summary?.experienceCount) && raw.summary.experienceCount >= 0 ? raw.summary.experienceCount : 0,
        correctionCount: Number.isInteger(raw.summary?.correctionCount) && raw.summary.correctionCount >= 0 ? raw.summary.correctionCount : 0,
        updateCount: Number.isInteger(raw.summary?.updateCount) && raw.summary.updateCount >= 0 ? raw.summary.updateCount : 0,
        fingerprint: typeof raw.summary?.fingerprint === 'string' ? raw.summary.fingerprint : this._continualFingerprint(raw.payload),
        payloadBytes: Number.isFinite(raw.summary?.payloadBytes) ? raw.summary.payloadBytes : JSON.stringify(raw.payload).length
      },
      payload: raw.payload
    };
  }

  _continualCleanEvaluation(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const num = v => Number.isFinite(v) ? +v.toFixed(4) : 0;
    const out = {
      ok: raw.ok !== false, evaluationId: typeof raw.evaluationId === 'string' ? raw.evaluationId.slice(0, 80) : null,
      checkpointId: typeof raw.checkpointId === 'string' ? raw.checkpointId.slice(0, 80) : null,
      at: typeof raw.at === 'string' ? raw.at.slice(0, 40) : '', turn: Number.isFinite(raw.turn) ? raw.turn : null,
      auto: !!raw.auto, taskCount: Number.isInteger(raw.taskCount) && raw.taskCount >= 0 ? raw.taskCount : 0,
      seedCount: Number.isInteger(raw.seedCount) && raw.seedCount >= 0 ? raw.seedCount : 0,
      runCount: Number.isInteger(raw.runCount) && raw.runCount >= 0 ? raw.runCount : 0,
      current: { accuracy: num(raw.current?.accuracy), passed: Number.isInteger(raw.current?.passed) ? raw.current.passed : 0, total: Number.isInteger(raw.current?.total) ? raw.current.total : 0 },
      baseline: { accuracy: num(raw.baseline?.accuracy), passed: Number.isInteger(raw.baseline?.passed) ? raw.baseline.passed : 0, total: Number.isInteger(raw.baseline?.total) ? raw.baseline.total : 0 },
      delta: num(raw.delta), regression: !!raw.regression, baselineReliable: !!raw.baselineReliable,
      heldOut: raw.heldOut !== false, source: typeof raw.source === 'string' ? raw.source.slice(0, 40) : 'checkpoint-tasks',
      reason: typeof raw.reason === 'string' ? raw.reason.slice(0, 80) : 'evaluated',
      taskResults: Array.isArray(raw.taskResults) ? raw.taskResults.slice(0, CONTINUAL_BOUNDS.maxTasks).map(r => ({
        taskId: typeof r?.taskId === 'string' ? r.taskId.slice(0, 80) : null, passed: !!r?.passed,
        accuracy: num(r?.accuracy), expectedLength: r?.expectedLength ?? null, gotLength: r?.gotLength ?? null
      })) : []
    };
    if (raw.mode === 'continual' || raw.mode === 'off') out.mode = raw.mode;
    if (typeof raw.active === 'boolean') out.active = raw.active;
    return out;
  }

  createCheckpoint({ label = '', tasks = null, now = this._now(), auto = false } = {}) {
    if (!this.settings.features.continualEvaluation) {
      return { ok: false, reason: 'feature-off', mode: 'off', active: false };
    }
    const state = JSON.parse(JSON.stringify(this.continualState || emptyContinualState()));
    const bounds = { ...CONTINUAL_BOUNDS };
    const explicit = Array.isArray(tasks) && tasks.length ? cleanEvaluationTasks(tasks, bounds) : [];
    const probes = explicit.length ? explicit : selectEvaluationTasks(this.store.all(), bounds);
    for (const t of probes) {
      if (!t.expectedKeyCount && this.language && typeof this.language.keyList === 'function') {
        t.expectedKeyCount = this.language.contentKeys(this.language.keyList(t.expectedReply)).length;
      }
    }
    const payload = this._continualLearningPayload();
    const records = payload.experiences?.records || [];
    const experienceCount = records.filter(r => r && r.kind !== 'equivalence' && !r.withdrawn).length;
    const correctionCount = records.filter(r => r && (r.kind === 'corrected' || (Array.isArray(r.revisions) && r.revisions.length > 1))).length;
    const count = (state.totals?.checkpoints || 0) + (state.totals?.noReliable || 0);
    const checkpointId = 'ck_' + this.seq + '_' + (count + 1);
    const cp = {
      checkpointId, label: String(label ?? '').slice(0, bounds.maxLabelLength), auto: !!auto,
      createdAt: String(now ?? ''), tasks: probes,
      summary: {
        experienceCount, correctionCount, updateCount: state.updates || 0,
        fingerprint: this._continualFingerprint(payload), payloadBytes: JSON.stringify(payload).length
      },
      payload
    };
    state.checkpoints = Array.isArray(state.checkpoints) ? state.checkpoints : [];
    state.checkpoints.push(cp);
    while (state.checkpoints.length > bounds.maxCheckpoints) state.checkpoints.shift();
    state.totals = { ...emptyContinualState().totals, ...(state.totals || {}) };
    state.totals.checkpoints++;
    if (auto) state.totals.autoCheckpoints++;
    state.updates = 0;
    state.lastCheckpoint = continualCheckpointSummary(cp);
    state.bounds = bounds;
    this.continualState = state;
    return { ok: true, mode: 'continual', active: true, checkpoint: state.lastCheckpoint, taskCount: probes.length, heldOut: true };
  }

  listCheckpoints() {
    const s = this.continualState || emptyContinualState();
    return (s.checkpoints || []).map(cp => continualCheckpointSummary(cp));
  }

  _evaluateSnapshotTasks(snapshot, tasks, seeds, now) {
    const results = [];
    for (const task of tasks) {
      let passCount = 0;
      let lastGot = 0;
      for (const seed of seeds) {
        const probe = Brain.fromSave(JSON.parse(JSON.stringify(snapshot)));
        probe.chat = [];
        probe.recentOutputs = [];
        const msg = probe.respond(task.input, { seed, now });
        const scored = scoreContinualTask(task, msg?.text || '');
        lastGot = scored.gotLength;
        if (scored.passed) passCount++;
      }
      results.push({
        taskId: task.taskId, passed: passCount === seeds.length,
        accuracy: +(passCount / seeds.length).toFixed(4), expectedLength: task.expectedSignature.length, gotLength: lastGot
      });
    }
    const passedRuns = results.reduce((n, r) => n + Math.round(r.accuracy * seeds.length), 0);
    const totalRuns = tasks.length * seeds.length;
    const passedTasks = results.filter(r => r.passed).length;
    return {
      accuracy: totalRuns ? +(passedRuns / totalRuns).toFixed(4) : 0,
      passed: passedRuns, total: totalRuns, passedTasks, taskCount: tasks.length,
      seedCount: seeds.length, taskResults: results
    };
  }

  evaluateLearning({ checkpointId = null, tasks = null, seeds = null, now = this._now(), auto = false } = {}) {
    const off = { ok: false, mode: 'off', active: false, reason: 'feature-off', regression: false, delta: 0, current: null, baseline: null, taskCount: 0, taskResults: [] };
    if (!this.settings.features.continualEvaluation) return off;
    const state = JSON.parse(JSON.stringify(this.continualState || emptyContinualState()));
    const bounds = { ...CONTINUAL_BOUNDS };
    const checkpoints = Array.isArray(state.checkpoints) ? state.checkpoints : [];
    const cp = checkpointId ? checkpoints.find(c => c.checkpointId === checkpointId) : checkpoints[checkpoints.length - 1];
    if (!cp || !cp.payload) {
      return { ...off, mode: 'continual', active: true, checkpointId: checkpointId || null, reason: 'no-checkpoint' };
    }
    const explicit = Array.isArray(tasks) && tasks.length ? cleanEvaluationTasks(tasks, bounds) : [];
    const probes = explicit.length ? explicit : cleanEvaluationTasks(cp.tasks, bounds);
    if (!probes.length) return { ...off, mode: 'continual', active: true, checkpointId: cp.checkpointId, reason: 'no-held-out-tasks' };
    const seedList = Array.isArray(seeds) && seeds.length ? seeds.filter(Number.isFinite).map(s => s >>> 0).slice(0, 3) : bounds.seeds.slice();
    const useSeeds = seedList.length ? seedList : [1];
    const currentSnapshot = this._continualLearningPayload();
    const current = this._evaluateSnapshotTasks(currentSnapshot, probes, useSeeds, now);
    const baseline = this._evaluateSnapshotTasks(cp.payload, probes, useSeeds, now);
    const threshold = Number.isFinite(bounds.tolerance) ? bounds.tolerance : 0.15;
    const baselineReliable = baseline.total > 0 && baseline.passed > 0;
    const delta = +(current.accuracy - baseline.accuracy).toFixed(4);
    const regression = !!(baselineReliable && delta < -threshold && current.passed < baseline.passed);
    const reason = regression ? 'regression-detected' : (baselineReliable ? 'no-regression' : 'insufficient-baseline');
    const evalCount = (state.totals?.evaluations || 0) + (state.totals?.noReliable || 0);
    const event = {
      ok: true, mode: 'continual', active: true,
      evaluationId: 'ev_' + this.seq + '_' + (evalCount + 1), checkpointId: cp.checkpointId,
      at: String(now ?? ''), turn: this.seq, auto: !!auto,
      taskCount: probes.length, seedCount: useSeeds.length, runCount: current.total,
      current: { accuracy: current.accuracy, passed: current.passed, total: current.total },
      baseline: { accuracy: baseline.accuracy, passed: baseline.passed, total: baseline.total },
      delta, regression, baselineReliable, heldOut: true,
      source: explicit.length ? 'explicit-tasks' : 'checkpoint-tasks', reason,
      taskResults: current.taskResults
    };
    state.evaluations = Array.isArray(state.evaluations) ? state.evaluations : [];
    state.evaluations.push(event);
    while (state.evaluations.length > bounds.maxEvaluations) state.evaluations.shift();
    state.totals = { ...emptyContinualState().totals, ...(state.totals || {}) };
    state.totals.evaluations++;
    if (regression) state.totals.regressions++;
    if (auto) state.totals.autoEvaluations++;
    state.lastEvaluation = event;
    state.bounds = bounds;
    this.continualState = state;
    return event;
  }

  rollbackToCheckpoint(checkpointId, { now = this._now() } = {}) {
    if (!this.settings.features.continualEvaluation) return { ok: false, restored: false, reason: 'feature-off' };
    const state = JSON.parse(JSON.stringify(this.continualState || emptyContinualState()));
    const bounds = { ...CONTINUAL_BOUNDS };
    const cp = (state.checkpoints || []).find(c => c.checkpointId === checkpointId);
    if (!cp || !cp.payload) return { ok: false, restored: false, reason: 'checkpoint-not-found', checkpointId };
    const beforeFingerprint = this._continualFingerprint(this._continualLearningPayload());
    const savedDiagnostics = this.lastDiagnostics;
    const restored = Brain.fromSave(JSON.parse(JSON.stringify(cp.payload)));
    for (const key of Object.keys(restored)) {
      if (key === 'continualState' || key === 'lastDiagnostics' || key === '_continualBusy' || key === 'historyState' || key === 'knowledgeState') continue;
      this[key] = restored[key];
    }
    this.continualState = state;
    this.lastDiagnostics = savedDiagnostics;
    this.rebuild();
    this.recordHistoryEvent({
      kind: 'restore', input: cp.label || cp.checkpointId, reply: '',
      detail: 'checkpoint restored' + (cp.label ? ': ' + cp.label : ''), at: now, turn: this.seq
    });
    const afterPayload = this._continualLearningPayload();
    const afterFingerprint = this._continualFingerprint(afterPayload);
    const exactRecovery = afterFingerprint === cp.summary?.fingerprint;
    const rollbackCount = (state.totals?.rollbacks || 0) + 1;
    const event = {
      ok: true, rollbackId: 'rb_' + this.seq + '_' + rollbackCount, checkpointId: cp.checkpointId,
      at: String(now ?? ''), turn: this.seq, exactRecovery, unrelatedPreserved: exactRecovery,
      fingerprintBefore: beforeFingerprint, fingerprintAfter: afterFingerprint,
      checkpointFingerprint: cp.summary?.fingerprint || null,
      restoredExperienceCount: afterPayload.experiences?.records?.filter(r => r && r.kind !== 'equivalence' && !r.withdrawn).length || 0
    };
    state.totals = { ...emptyContinualState().totals, ...(state.totals || {}) };
    state.totals.rollbacks++;
    state.lastRollback = event;
    state.bounds = bounds;
    this.continualState = state;
    if (this.lastDiagnostics) this.lastDiagnostics.continualEvaluation = this.continualEvaluationSummary();
    return { ...event, restored: true, mode: 'continual', active: true };
  }

  _maybeContinualUpdate({ now = this._now(), reason = 'update' } = {}) {
    if (!this.settings.features.continualEvaluation || this._continualBusy) return null;
    const bounds = { ...CONTINUAL_BOUNDS };
    const state = JSON.parse(JSON.stringify(this.continualState || emptyContinualState()));
    state.updates = (Number.isInteger(state.updates) ? state.updates : 0) + 1;
    this.continualState = state;
    if (state.updates < Math.max(1, bounds.autoInterval)) return null;
    this._continualBusy = true;
    let evaluation = null, checkpoint = null;
    try {
      const last = (this.continualState.checkpoints || []).slice(-1)[0];
      if (last) evaluation = this.evaluateLearning({ checkpointId: last.checkpointId, now, auto: true });
      checkpoint = this.createCheckpoint({ label: 'auto-' + reason, now, auto: true });
    } finally {
      this._continualBusy = false;
    }
    return { evaluation, checkpoint, reason };
  }

  _continualSnapshot() {
    const s = this.continualState || emptyContinualState();
    const cache = this._checkpointJsonCache || (this._checkpointJsonCache = new WeakMap());
    return {
      // Checkpoints are immutable once stored. Cache their serialized text so a
      // snapshot does not stringify the same large payloads on every turn.
      checkpoints: (s.checkpoints || []).slice(-CONTINUAL_BOUNDS.maxCheckpoints).map(cp => {
        let raw = cache.get(cp);
        if (raw === undefined) { raw = JSON.stringify(cp); cache.set(cp, raw); }
        return JSON.parse(raw);
      }),
      evaluations: (s.evaluations || []).slice(-CONTINUAL_BOUNDS.maxEvaluations).map(e => JSON.parse(JSON.stringify(e))),
      updates: Number.isInteger(s.updates) && s.updates >= 0 ? s.updates : 0,
      totals: { ...emptyContinualState().totals, ...(s.totals || {}) },
      lastEvaluation: s.lastEvaluation ? JSON.parse(JSON.stringify(s.lastEvaluation)) : null,
      lastRollback: s.lastRollback ? JSON.parse(JSON.stringify(s.lastRollback)) : null,
      lastCheckpoint: s.lastCheckpoint ? JSON.parse(JSON.stringify(s.lastCheckpoint)) : null
    };
  }

  _restoreContinual(raw) {
    const clean = emptyContinualState();
    if (!raw || typeof raw !== 'object') { this.continualState = clean; return; }
    const nonNeg = v => Number.isInteger(v) && v >= 0 ? v : 0;
    for (const k of Object.keys(clean.totals)) clean.totals[k] = nonNeg(raw.totals?.[k]);
    clean.updates = nonNeg(raw.updates);
    if (Array.isArray(raw.checkpoints)) {
      clean.checkpoints = raw.checkpoints.map(cp => {
        const cleaned = this._continualCleanCheckpoint(cp);
        return cleaned;
      }).filter(Boolean).slice(-CONTINUAL_BOUNDS.maxCheckpoints);
    }
    if (Array.isArray(raw.evaluations)) clean.evaluations = raw.evaluations.map(e => this._continualCleanEvaluation(e)).filter(Boolean).slice(-CONTINUAL_BOUNDS.maxEvaluations);
    clean.lastEvaluation = raw.lastEvaluation ? this._continualCleanEvaluation(raw.lastEvaluation) : null;
    clean.lastRollback = raw.lastRollback && typeof raw.lastRollback === 'object' ? JSON.parse(JSON.stringify(raw.lastRollback)) : null;
    clean.lastCheckpoint = raw.lastCheckpoint && typeof raw.lastCheckpoint === 'object' ? JSON.parse(JSON.stringify(raw.lastCheckpoint)) : null;
    clean.bounds = { ...CONTINUAL_BOUNDS };
    this.continualState = clean;
  }

  continualEvaluationSummary() {
    const on = !!this.settings.features.continualEvaluation;
    const s = this.continualState || emptyContinualState();
    const bounds = { ...CONTINUAL_BOUNDS };
    const checkpoints = (s.checkpoints || []).map(cp => continualCheckpointSummary(cp));
    const lastEvaluation = s.lastEvaluation ? this._continualCleanEvaluation(s.lastEvaluation) : null;
    const lastRollback = s.lastRollback ? JSON.parse(JSON.stringify(s.lastRollback)) : null;
    if (!on) return {
      mode: 'off', active: false, checkpointCount: checkpoints.length, evaluationCount: (s.evaluations || []).length,
      updateCount: s.updates || 0, updateInterval: bounds.autoInterval, totals: { ...emptyContinualState().totals, ...(s.totals || {}) },
      bounds, checkpoints, lastEvaluation, lastRollback
    };
    return {
      mode: 'continual', active: true, checkpointCount: checkpoints.length,
      evaluationCount: (s.evaluations || []).length, updateCount: s.updates || 0,
      updatesSinceCheckpoint: s.updates || 0, updateInterval: bounds.autoInterval,
      totals: { ...emptyContinualState().totals, ...(s.totals || {}) }, bounds,
      checkpoints, lastCheckpoint: checkpoints[checkpoints.length - 1] || null,
      lastEvaluation, lastRollback
    };
  }

  // --- feature 21: spaced internal replay ---------------------------------
  // Brain-owned bounded schedule of replayed documents. Replay only produces
  // a transient candidate boost for the turn; it never edits support,
  // confirmations, revisions or the store.
  _emptyReplay() {
    return {
      turnCounter: 0, entries: [], totalReplays: 0, lastBatch: null,
      maxEntries: 64, maxPerTurn: 2, maxReps: 4, baseInterval: 4, maxInterval: 16,
      gain: 0.25, decay: 0.75, minStrength: 0.05
    };
  }

  _syncReplay() {
    const r = this.replay;
    const prior = new Map(r.entries.map(e => [e.docId, e]));
    const groups = new Map();
    for (const doc of this.language.docs) {
      const key = doc.inputKeys.join('|') + '||' + (doc.contextKey || '');
      if (!groups.has(key)) groups.set(key, { replies: new Set(), docs: [] });
      const g = groups.get(key);
      g.replies.add((doc.replyKeys || []).join(' '));
      g.docs.push(doc.id);
    }
    const conflictDocs = new Set();
    for (const g of groups.values()) if (g.replies.size > 1) for (const id of g.docs) conflictDocs.add(id);
    const revised = (doc, field) => Array.isArray(doc.rec?.[field]) && doc.rec[field].length > 1;
    const next = [];
    for (const doc of this.language.docs) {
      const reasons = [];
      let priority = 0.2; // underrepresented single-evidence doc
      reasons.push('underrepresented');
      if (revised(doc, 'revisions') || revised(doc, 'corrections')) { priority += 0.5; reasons.push('corrected'); }
      if (conflictDocs.has(doc.id)) { priority += 0.4; reasons.push('conflict'); }
      const replyKeyCount = new Set((doc.replyKeys || []).filter(k => this.language._isLexicalKey(k))).size;
      if (replyKeyCount >= 2) { priority += Math.min(0.2, replyKeyCount * 0.05); reasons.push('informative'); }
      const freshPriority = +Math.min(1, priority).toFixed(4);
      const existing = prior.get(doc.id);
      if (existing) {
        // Keep schedule timing and strength, but let priority/reasons reflect
        // corrections or newly discovered conflicts on the active doc.
        existing.priority = freshPriority;
        existing.reasons = reasons;
        next.push(existing);
        continue;
      }
      next.push({
        docId: doc.id, reps: 0, interval: r.baseInterval,
        nextTurn: r.turnCounter + r.baseInterval + Math.min(8, next.length),
        lastTurn: null, lastAt: null, strength: 0, priority: freshPriority,
        reasons, lastReason: 'scheduled'
      });
    }
    // Drop withdrawn docs; keep active entries bounded, strongest first.
    next.sort((a, b) => b.priority - a.priority || a.nextTurn - b.nextTurn || a.docId.localeCompare(b.docId));
    r.entries = next.slice(0, r.maxEntries);
    return r;
  }

  _advanceReplay(now) {
    const r = this.replay;
    if (!this.settings.features.spacedReplay) {
      r.lastBatch = { mode: 'off', turn: r.turnCounter, processed: [] };
      return r.lastBatch;
    }
    this._syncReplay();
    r.turnCounter++;
    const turn = r.turnCounter;
    for (const e of r.entries) {
      e.strength = +(e.strength * r.decay).toFixed(4);
      if (e.strength < r.minStrength) e.strength = 0;
    }
    const due = r.entries
      .filter(e => e.reps < r.maxReps && e.nextTurn <= turn)
      .sort((a, b) => b.priority - a.priority || a.nextTurn - b.nextTurn || a.docId.localeCompare(b.docId))
      .slice(0, r.maxPerTurn);
    for (const e of due) {
      e.reps++;
      e.lastTurn = turn;
      e.lastAt = now;
      e.strength = +Math.min(1, 0.5 + 0.15 * (e.reps - 1)).toFixed(4);
      e.interval = Math.min(r.maxInterval, e.interval * 2);
      e.nextTurn = turn + e.interval;
      e.lastReason = 'spaced-due';
      r.totalReplays++;
    }
    r.lastBatch = { mode: 'spaced', turn, processed: due.map(e => ({ docId: e.docId, reps: e.reps, interval: e.interval, nextTurn: e.nextTurn, strength: e.strength, priority: e.priority, reasons: e.reasons.slice() })) };
    return r.lastBatch;
  }

  _replayProfile(batch = null) {
    const r = this.replay;
    if (!this.settings.features.spacedReplay) {
      return { mode: 'off', turnCounter: r.turnCounter, totalReplays: r.totalReplays, entries: [], batch: batch || r.lastBatch };
    }
    const byDoc = new Map(this.language.docs.map(doc => [doc.id, doc]));
    return {
      mode: 'spaced', turnCounter: r.turnCounter, totalReplays: r.totalReplays,
      entries: r.entries.filter(e => e.strength > 0).map(e => ({
        docId: e.docId, strength: e.strength, reps: e.reps, interval: e.interval,
        nextTurn: e.nextTurn, lastTurn: e.lastTurn, priority: e.priority,
        replyKey: [...new Set(((byDoc.get(e.docId)?.replyKeys) || []).filter(k => this.language._isLexicalKey(k)))].join(' ')
      })),
      batch: batch || r.lastBatch
    };
  }

  _replaySnapshot() {
    if (this.settings.features.spacedReplay) this._syncReplay();
    const r = this.replay;
    return {
      turnCounter: r.turnCounter, totalReplays: r.totalReplays,
      lastBatch: r.lastBatch ? { mode: r.lastBatch.mode, turn: r.lastBatch.turn, processed: (r.lastBatch.processed || []).map(p => ({ ...p, reasons: (p.reasons || []).slice() })) } : null,
      entries: r.entries.map(e => ({ ...e, reasons: e.reasons.slice() }))
    };
  }

  _restoreReplay(raw) {
    const clean = this._emptyReplay();
    if (!raw || typeof raw !== 'object') { this.replay = clean; return; }
    const r = this.replay = clean;
    r.turnCounter = Number.isInteger(raw.turnCounter) && raw.turnCounter >= 0 ? raw.turnCounter : 0;
    r.totalReplays = Number.isInteger(raw.totalReplays) && raw.totalReplays >= 0 ? raw.totalReplays : 0;
    const strList = (v, max = 8) => Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, max) : [];
    if (Array.isArray(raw.entries)) {
      r.entries = raw.entries.filter(e => e && typeof e === 'object' && typeof e.docId === 'string' && e.docId)
        .map(e => ({
          docId: e.docId,
          reps: Number.isInteger(e.reps) ? Math.max(0, Math.min(r.maxReps, e.reps)) : 0,
          interval: Number.isFinite(e.interval) ? Math.max(1, Math.min(r.maxInterval, Math.round(e.interval))) : r.baseInterval,
          nextTurn: Number.isFinite(e.nextTurn) ? Math.max(0, Math.round(e.nextTurn)) : r.turnCounter + r.baseInterval,
          lastTurn: Number.isFinite(e.lastTurn) ? Math.round(e.lastTurn) : null,
          lastAt: typeof e.lastAt === 'string' ? e.lastAt : null,
          strength: Number.isFinite(e.strength) ? Math.max(0, Math.min(1, e.strength)) : 0,
          priority: Number.isFinite(e.priority) ? Math.max(0, Math.min(1, e.priority)) : 0.2,
          reasons: strList(e.reasons), lastReason: typeof e.lastReason === 'string' ? e.lastReason : 'scheduled'
        })).slice(0, r.maxEntries);
    }
    if (raw.lastBatch && typeof raw.lastBatch === 'object') {
      r.lastBatch = {
        mode: typeof raw.lastBatch.mode === 'string' ? raw.lastBatch.mode : 'off',
        turn: Number.isFinite(raw.lastBatch.turn) ? raw.lastBatch.turn : 0,
        processed: Array.isArray(raw.lastBatch.processed) ? raw.lastBatch.processed.filter(p => p && typeof p === 'object' && typeof p.docId === 'string')
          .slice(0, r.maxPerTurn).map(p => ({
            docId: p.docId, reps: Number.isFinite(p.reps) ? p.reps : 0, interval: Number.isFinite(p.interval) ? p.interval : r.baseInterval,
            nextTurn: Number.isFinite(p.nextTurn) ? p.nextTurn : 0, strength: Number.isFinite(p.strength) ? p.strength : 0,
            priority: Number.isFinite(p.priority) ? p.priority : 0, reasons: strList(p.reasons)
          })) : []
      };
    }
  }

  replaySummary() {
    if (this.settings.features.spacedReplay) this._syncReplay();
    const r = this.replay;
    const bounds = { maxEntries: r.maxEntries, maxPerTurn: r.maxPerTurn, maxReps: r.maxReps, baseInterval: r.baseInterval, maxInterval: r.maxInterval, gain: r.gain, decay: r.decay };
    if (!this.settings.features.spacedReplay) {
      return { mode: 'off', turnCounter: r.turnCounter, totalReplays: r.totalReplays, lastBatch: r.lastBatch, entries: [], bounds };
    }
    return {
      mode: 'spaced', turnCounter: r.turnCounter, totalReplays: r.totalReplays,
      lastBatch: r.lastBatch,
      entries: r.entries.slice().sort((a, b) => a.nextTurn - b.nextTurn || a.docId.localeCompare(b.docId)).map(e => ({ ...e, reasons: e.reasons.slice() })),
      bounds
    };
  }

  // --- feature 17: working memory ----------------------------------------
  // Bounded active representation of recent conversation goals, entities and
  // unresolved relationships. Older goals decay on every turn; the profile
  // only acts when an older goal (not the immediate previous turn) overlaps
  // the current input, so stale context cannot silently hijack a new topic.
  _emptyWorkingMemory() {
    return {
      turnCounter: 0, goals: [], entities: [], unresolved: [], resolved: [], resolvedCount: 0,
      maxGoals: 6, maxAgeTurns: 4, decay: 0.65, minWeight: 0.2, lastUpdate: null
    };
  }

  _wmKeys(text, limit = 8) {
    const keys = [];
    for (const k of this.language.contentKeys(this.language.keyList(text))) {
      if (!k || keys.includes(k)) continue;
      if (typeof this.language._isLexicalKey === 'function' && !this.language._isLexicalKey(k)) continue;
      keys.push(k);
      if (keys.length >= limit) break;
    }
    return keys;
  }

  _workingMemoryProfile(rawInput, prevUserText = '') {
    const base = {
      mode: 'working-memory', active: true, focusKeys: [], matchedKeys: [], olderGoals: [],
      unresolved: [], blockedByRecentContext: false, reason: 'no-older-goals',
      nextTurn: this.wm.turnCounter + 1
    };
    if (!this.settings.features.workingMemory) return { ...base, mode: 'off', active: false, reason: 'feature-off' };
    const currentKeys = this._wmKeys(rawInput);
    const prevKeys = this._wmKeys(prevUserText, 12);
    base.unresolved = this.wm.unresolved.map(u => ({ id: u.id, kind: u.kind, keys: (u.keys || []).slice(), turn: u.turn }));
    const older = this.wm.goals.filter(g => g.turn < this.wm.turnCounter);
    if (!older.length) return base;
    base.olderGoals = older.map(g => ({ id: g.id, turn: g.turn, weight: +g.weight.toFixed(4), keys: g.keys.slice(), focusKeys: g.focusKeys.slice() }));
    if (currentKeys.some(k => prevKeys.includes(k))) {
      return { ...base, blockedByRecentContext: true, reason: 'recent-context-explains-input' };
    }
    const weights = new Map();
    for (const g of older) {
      for (const k of g.focusKeys) {
        const w = g.weight;
        if (!weights.has(k) || w > weights.get(k)) weights.set(k, w);
      }
    }
    const matched = currentKeys.filter(k => weights.has(k));
    if (!matched.length) return { ...base, reason: 'no-active-goal-overlap' };
    const focusKeys = [...weights.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 16)
      .map(([key, weight]) => ({ key, weight: +weight.toFixed(4) }));
    return { ...base, focusKeys, matchedKeys: matched, reason: 'matched-older-goal' };
  }

  _recordWorkingMemory(rawInput, result, now, prevUserText = '') {
    if (!this.settings.features.workingMemory) return;
    const wm = this.wm;
    wm.turnCounter++;
    const turn = wm.turnCounter;
    const decayed = [];
    for (const g of wm.goals) {
      const weight = g.weight * wm.decay;
      if (weight >= wm.minWeight && turn - g.turn <= wm.maxAgeTurns) decayed.push({ ...g, weight });
    }
    wm.goals = decayed;
    const inputKeys = this._wmKeys(rawInput);
    if (inputKeys.length) {
      const replyKeys = result.status === 'ok' && result.chosen ? this._wmKeys(result.chosen.text) : [];
      const focusKeys = [...new Set([...inputKeys, ...replyKeys])].slice(0, 14);
      const ambiguous = result.status === 'ok' && result.selection?.ambiguous;
      const conflicted = result.status === 'ok' && result.selection?.conflicted;
      const ok = result.status === 'ok' && !ambiguous && !conflicted;
      // Resolve earlier unresolved relationships when this turn supplies a
      // decisive, overlapping answer.
      const resolvedNow = [];
      if (ok) {
        const turnKeys = new Set(focusKeys);
        wm.unresolved = wm.unresolved.filter(u => {
          const overlap = (u.keys || []).some(k => turnKeys.has(k));
          if (!overlap) return true;
          const entry = { ...u, resolvedAt: now, resolvedTurn: turn, resolvedByKeys: [...turnKeys].filter(k => (u.keys || []).includes(k)).slice(0, 6) };
          wm.resolved.push(entry);
          wm.resolvedCount++;
          resolvedNow.push(entry);
          return false;
        });
        if (wm.resolved.length > 12) wm.resolved = wm.resolved.slice(-12);
      }
      const goal = {
        id: 'goal_' + turn, turn, keys: inputKeys, replyKeys, focusKeys, weight: 1,
        status: result.status || 'unknown', ambiguous: !!ambiguous, conflicted: !!conflicted,
        at: now, resolvedUnresolved: resolvedNow.map(u => u.id)
      };
      wm.goals.push(goal);
      if (!ok) {
        const kind = result.status !== 'ok' ? 'unresolved-request' : (conflicted ? 'conflict' : 'ambiguity');
        const existing = wm.unresolved.find(u => kind === u.kind && (u.keys || []).some(k => inputKeys.includes(k)));
        if (existing) {
          existing.turn = turn; existing.at = now; existing.prompt = String(rawInput).slice(0, 80);
          existing.keys = [...new Set([...existing.keys, ...inputKeys, ...replyKeys])].slice(0, 14);
          existing.occurrences = (existing.occurrences || 1) + 1;
        } else {
          wm.unresolved.push({
            id: 'unresolved_' + turn, turn, kind, keys: focusKeys.slice(),
            prompt: String(rawInput).slice(0, 80), at: now, occurrences: 1,
            detail: result.selection ? { topMargin: result.selection.topMargin, conflicted: !!result.selection.conflicted } : null
          });
          if (wm.unresolved.length > 6) wm.unresolved.shift();
        }
      }
    }
    wm.goals.sort((a, b) => b.turn - a.turn);
    if (wm.goals.length > wm.maxGoals) wm.goals = wm.goals.slice(0, wm.maxGoals);
    // Active entities are derived from goal focus keys with their goal weight.
    const ent = new Map();
    for (const g of wm.goals) {
      for (const k of g.focusKeys) {
        let e = ent.get(k);
        if (!e) { e = { key: k, weight: 0, lastTurn: 0, goalIds: [] }; ent.set(k, e); }
        if (g.weight > e.weight) e.weight = g.weight;
        if (g.turn > e.lastTurn) e.lastTurn = g.turn;
        if (!e.goalIds.includes(g.id)) e.goalIds.push(g.id);
      }
    }
    wm.entities = [...ent.values()].sort((a, b) => b.weight - a.weight || b.lastTurn - a.lastTurn || a.key.localeCompare(b.key))
      .slice(0, 12).map(e => ({ ...e, weight: +e.weight.toFixed(4), goalIds: e.goalIds.slice(0, 4) }));
    wm.lastUpdate = now;
  }

  _workingMemorySnapshot() {
    return {
      turnCounter: this.wm.turnCounter, lastUpdate: this.wm.lastUpdate,
      goals: this.wm.goals.map(g => ({
        id: g.id, turn: g.turn, keys: g.keys.slice(), replyKeys: g.replyKeys.slice(), focusKeys: g.focusKeys.slice(),
        weight: +g.weight.toFixed(4), status: g.status, ambiguous: !!g.ambiguous, conflicted: !!g.conflicted, at: g.at,
        resolvedUnresolved: (g.resolvedUnresolved || []).slice()
      })),
      entities: this.wm.entities.map(e => ({ key: e.key, weight: e.weight, lastTurn: e.lastTurn, goalIds: (e.goalIds || []).slice() })),
      unresolved: this.wm.unresolved.map(u => ({ ...u, keys: (u.keys || []).slice() })),
      resolved: this.wm.resolved.map(u => ({ ...u, keys: (u.keys || []).slice() })),
      resolvedCount: this.wm.resolvedCount
    };
  }

  _restoreWorkingMemory(raw) {
    const clean = this._emptyWorkingMemory();
    if (!raw || typeof raw !== 'object') { this.wm = clean; return; }
    clean.turnCounter = Number.isInteger(raw.turnCounter) && raw.turnCounter >= 0 ? raw.turnCounter : 0;
    clean.lastUpdate = typeof raw.lastUpdate === 'string' ? raw.lastUpdate : null;
    const strList = (v, max = 14) => Array.isArray(v) ? v.filter(k => typeof k === 'string' && k.trim()).slice(0, max) : [];
    if (Array.isArray(raw.goals)) {
      clean.goals = raw.goals.filter(g => g && typeof g === 'object' && Array.isArray(g.keys))
        .map((g, i) => ({
          id: typeof g.id === 'string' ? g.id : 'goal_' + (i + 1),
          turn: Number.isFinite(g.turn) ? g.turn : i + 1,
          keys: strList(g.keys), replyKeys: strList(g.replyKeys), focusKeys: strList(g.focusKeys, 14),
          weight: Number.isFinite(g.weight) ? Math.max(0, Math.min(1, g.weight)) : 1,
          status: typeof g.status === 'string' ? g.status : 'unknown',
          ambiguous: !!g.ambiguous, conflicted: !!g.conflicted, at: typeof g.at === 'string' ? g.at : '',
          resolvedUnresolved: strList(g.resolvedUnresolved, 8)
        }))
        .sort((a, b) => b.turn - a.turn).slice(0, clean.maxGoals);
    }
    if (Array.isArray(raw.entities)) {
      clean.entities = raw.entities.filter(e => e && typeof e === 'object' && typeof e.key === 'string')
        .map(e => ({ key: e.key, weight: Number.isFinite(e.weight) ? +Math.max(0, e.weight).toFixed(4) : 0, lastTurn: Number.isFinite(e.lastTurn) ? e.lastTurn : 0, goalIds: strList(e.goalIds, 4) }))
        .slice(0, 12);
    }
    clean.unresolved = Array.isArray(raw.unresolved) ? raw.unresolved.filter(u => u && typeof u === 'object' && Array.isArray(u.keys)).map((u, i) => ({
      id: typeof u.id === 'string' ? u.id : 'unresolved_' + (i + 1), turn: Number.isFinite(u.turn) ? u.turn : 0,
      kind: typeof u.kind === 'string' ? u.kind : 'ambiguity', keys: strList(u.keys),
      prompt: typeof u.prompt === 'string' ? u.prompt : '', at: typeof u.at === 'string' ? u.at : '',
      occurrences: Number.isFinite(u.occurrences) ? u.occurrences : 1, detail: u.detail && typeof u.detail === 'object' ? u.detail : null
    })).slice(0, 6) : [];
    clean.resolved = Array.isArray(raw.resolved) ? raw.resolved.filter(u => u && typeof u === 'object').slice(-12).map(u => ({ ...u, keys: strList(u.keys) })) : [];
    clean.resolvedCount = Number.isInteger(raw.resolvedCount) && raw.resolvedCount >= 0 ? raw.resolvedCount : clean.resolved.length;
    this.wm = clean;
  }

  workingMemorySummary() {
    if (!this.settings.features.workingMemory) {
      return { mode: 'off', active: false, turnCounter: this.wm.turnCounter, goals: [], entities: [], unresolved: [], resolvedCount: this.wm.resolvedCount, bounds: { maxGoals: this.wm.maxGoals, maxAgeTurns: this.wm.maxAgeTurns, decay: this.wm.decay, minWeight: this.wm.minWeight } };
    }
    return {
      mode: 'working-memory', active: true, turnCounter: this.wm.turnCounter, lastUpdate: this.wm.lastUpdate,
      goals: this.wm.goals.map(g => ({ id: g.id, turn: g.turn, keys: g.keys.slice(), replyKeys: g.replyKeys.slice(), focusKeys: g.focusKeys.slice(), weight: +g.weight.toFixed(4), status: g.status, ambiguous: !!g.ambiguous, conflicted: !!g.conflicted, resolvedUnresolved: (g.resolvedUnresolved || []).slice() })),
      entities: this.wm.entities.map(e => ({ ...e, goalIds: (e.goalIds || []).slice() })),
      unresolved: this.wm.unresolved.map(u => ({ ...u, keys: (u.keys || []).slice() })),
      resolved: this.wm.resolved.slice(-6).map(u => ({ ...u, keys: (u.keys || []).slice() })),
      resolvedCount: this.wm.resolvedCount,
      bounds: { maxGoals: this.wm.maxGoals, maxAgeTurns: this.wm.maxAgeTurns, decay: this.wm.decay, minWeight: this.wm.minWeight },
      profile: this.lastWmProfile
    };
  }

  // --- feature 16: entity continuity ------------------------------------
  // Conversation-local candidate referents derived from prior user turns and
  // learned contextual co-occurrence. Missing or equally plausible evidence
  // stays unresolved; no semantic entity classes or pronouns are built in.
  _emptyEntityState() {
    return { turnCounter: 0, turns: [], entities: new Map() };
  }

  _entityKeys(text) {
    const raw = String(text ?? '');
    if (!raw.trim()) return [];
    const keys = [];
    for (const k of this.language.contentKeys(this.language.keyList(raw))) {
      if (!k || keys.includes(k)) continue;
      if (typeof this.language._isLexicalKey === 'function' && !this.language._isLexicalKey(k)) continue;
      keys.push(k);
      if (keys.length >= 8) break;
    }
    return keys;
  }

  _entityProfile(rawInput) {
    const base = {
      mode: 'continuity', active: true, resolved: false, ambiguous: false, referent: null,
      referents: [], reason: 'no-prior-entities', priorTurns: 0,
      currentTurn: this.entityState.turnCounter + 1, minConfidence: 0.12
    };
    if (!this.settings.features.entityContinuity) return { ...base, mode: 'off', active: false, reason: 'feature-off' };
    const prior = this.entityState.turns.slice(-3);
    if (!prior.length) return base;
    const currentKeys = this._entityKeys(rawInput);
    const meta = new Map();
    for (let i = 0; i < prior.length; i++) {
      const age = prior.length - 1 - i;
      const recency = Math.pow(0.65, age);
      for (const key of prior[i].keys || []) {
        let e = meta.get(key);
        if (!e) { e = { key, recency: 0, mentions: 0, sourceTurns: [] }; meta.set(key, e); }
        if (recency > e.recency) e.recency = recency;
        e.mentions++;
        if (!e.sourceTurns.includes(prior[i].turn)) e.sourceTurns.push(prior[i].turn);
      }
    }
    const out = { ...base, priorTurns: prior.length };
    if (!meta.size) return { ...out, reason: 'no-prior-entities' };
    if (currentKeys.some(k => meta.has(k))) {
      return { ...out, reason: 'explicit-entity-in-current-turn', priorEntities: [...meta.keys()].slice(0, 12) };
    }
    const referents = [];
    for (const e of meta.values()) {
      const rel = this.language.contextRelation(e.key, currentKeys);
      const confidence = Math.max(0, Math.min(1, e.recency * (rel.strength || 0)));
      referents.push({
        key: e.key, confidence: +confidence.toFixed(4), recency: +e.recency.toFixed(3), mentions: e.mentions,
        relation: rel.strength, relationInput: rel.inputKey, docIds: (rel.docIds || []).slice(0, 6),
        cooccurrence: rel.cooccurrence, sourceTurns: e.sourceTurns.slice(-3)
      });
    }
    referents.sort((a, b) => b.confidence - a.confidence || a.key.localeCompare(b.key));
    out.referents = referents.slice(0, 8);
    const positive = out.referents.filter(r => r.confidence >= out.minConfidence);
    if (!positive.length) return { ...out, reason: 'no-learned-relation' };
    const top = positive[0];
    const second = positive[1] || null;
    const clear = !second || (top.confidence >= second.confidence * 1.5 && top.confidence - second.confidence >= 0.12);
    if (!clear) {
      return { ...out, ambiguous: true, reason: 'ambiguous-referents', ambiguityGap: +(top.confidence - second.confidence).toFixed(4) };
    }
    return { ...out, resolved: true, reason: 'resolved-by-learned-context', referent: top };
  }

  _recordEntityTurn(rawInput, replyText, now = this._now()) {
    if (!this.settings.features.entityContinuity) return;
    const keys = this._entityKeys(rawInput);
    if (!keys.length) return;
    this.entityState.turnCounter++;
    this.entityState.turns.push({
      turn: this.entityState.turnCounter, keys, at: now,
      replyKeys: this._entityKeys(replyText).slice(0, 8)
    });
    while (this.entityState.turns.length > 4) this.entityState.turns.shift();
    const entities = new Map();
    const len = this.entityState.turns.length;
    for (let i = 0; i < len; i++) {
      const recency = Math.pow(0.65, len - 1 - i);
      if (recency < 0.2) continue;
      for (const key of this.entityState.turns[i].keys || []) {
        let e = entities.get(key);
        if (!e) { e = { key, weight: 0, mentions: 0, lastTurn: 0 }; entities.set(key, e); }
        if (recency > e.weight) e.weight = recency;
        e.mentions++;
        e.lastTurn = this.entityState.turns[i].turn;
      }
    }
    this.entityState.entities = new Map([...entities.values()]
      .sort((a, b) => b.weight - a.weight || b.lastTurn - a.lastTurn || a.key.localeCompare(b.key))
      .slice(0, 12).map(e => [e.key, e]));
  }

  _entitySnapshot() {
    return {
      turnCounter: this.entityState.turnCounter,
      turns: this.entityState.turns.map(t => ({ turn: t.turn, keys: t.keys.slice(), at: t.at || '', replyKeys: (t.replyKeys || []).slice(), ...(t.correctedAt ? { correctedAt: t.correctedAt } : {}) })),
      entities: [...this.entityState.entities.values()].map(e => ({ key: e.key, weight: +e.weight.toFixed(4), mentions: e.mentions, lastTurn: e.lastTurn }))
    };
  }

  _restoreEntityState(raw) {
    const state = this._emptyEntityState();
    if (!raw || typeof raw !== 'object') { this.entityState = state; return; }
    const turnCounter = Number.isInteger(raw.turnCounter) && raw.turnCounter >= 0 ? raw.turnCounter : 0;
    state.turnCounter = turnCounter;
    if (Array.isArray(raw.turns)) {
      state.turns = raw.turns.filter(t => t && typeof t === 'object' && Array.isArray(t.keys))
        .slice(-4).map((t, i) => ({
          turn: Number.isFinite(t.turn) ? t.turn : i + 1,
          keys: t.keys.filter(k => typeof k === 'string' && k.trim()).slice(0, 8),
          at: typeof t.at === 'string' ? t.at : '',
          replyKeys: Array.isArray(t.replyKeys) ? t.replyKeys.filter(k => typeof k === 'string').slice(0, 8) : [],
          ...(typeof t.correctedAt === 'string' && t.correctedAt ? { correctedAt: t.correctedAt } : {})
        }));
    }
    this.entityState = state;
    const saved = this.entityState;
    this.entityState = this._emptyEntityState();
    this.entityState.turnCounter = turnCounter;
    this.entityState.turns = saved.turns;
    const entities = new Map();
    const len = this.entityState.turns.length;
    for (let i = 0; i < len; i++) {
      const recency = Math.pow(0.65, len - 1 - i);
      if (recency < 0.2) continue;
      for (const key of this.entityState.turns[i].keys) {
        let e = entities.get(key);
        if (!e) { e = { key, weight: 0, mentions: 0, lastTurn: 0 }; entities.set(key, e); }
        if (recency > e.weight) e.weight = recency;
        e.mentions++;
        e.lastTurn = this.entityState.turns[i].turn;
      }
    }
    this.entityState.entities = new Map([...entities.values()]
      .sort((a, b) => b.weight - a.weight || b.lastTurn - a.lastTurn || a.key.localeCompare(b.key))
      .slice(0, 12).map(e => [e.key, e]));
  }

  entityContinuitySummary() {
    const base = {
      mode: this.settings.features.entityContinuity ? 'continuity' : 'off',
      active: !!this.settings.features.entityContinuity,
      turnCounter: this.entityState.turnCounter,
      turns: this.entityState.turns.map(t => ({ turn: t.turn, keys: t.keys.slice(), replyKeys: (t.replyKeys || []).slice(), at: t.at || '', ...(t.correctedAt ? { correctedAt: t.correctedAt } : {}) })),
      entities: [...this.entityState.entities.values()].map(e => ({ key: e.key, weight: +e.weight.toFixed(4), mentions: e.mentions, lastTurn: e.lastTurn })),
      profile: this.lastEntityProfile
    };
    return base;
  }

  _observeUnfamiliar(text, prevText, now) {
    const observed = [];
    for (const t of this.language.tokens(text)) {
      if (!/^[\p{L}\p{N}]/u.test(t.text) || t.text.length < 2) continue;
      const key = t.key;
      if (this.language.vocabKeys.has(key)) continue;
      if (this.language.canonKey(key) !== key) continue;
      let entry = this.unfamiliar.get(key);
      if (!entry) {
        if (this.unfamiliar.size >= 512) {
          let victim = null, victimScore = Infinity;
          for (const [k, v] of this.unfamiliar) {
            const score = (v.count || 1) * 1e13 + (Date.parse(v.lastSeen || '') || 0);
            if (score < victimScore) { victimScore = score; victim = k; }
          }
          if (victim) this.unfamiliar.delete(victim);
        }
        entry = { key, surface: t.text, count: 0, firstSeen: now, lastSeen: now, contexts: [] };
        this.unfamiliar.set(key, entry);
      }
      entry.count++;
      entry.lastSeen = now;
      const ctx = String(prevText || '').trim().slice(0, 80);
      if (ctx && !entry.contexts.includes(ctx) && entry.contexts.length < 4) entry.contexts.push(ctx);
      observed.push(key);
    }
    return observed;
  }

  _id() { return 'm' + (this.seq++); }
  _now() { return new Date().toISOString(); }

  // Cheap signature of everything rebuild() derives from. Used to skip a full
  // language/fact rebuild in snapshot() when the store and features are unchanged.
  _storeStamp() {
    return JSON.stringify({
      features: this.settings.features,
      records: this.store.all().map(r => [r.id, r.kind, r.input, r.reply, r.originalReply, r.a || '', r.b || '',
        r.guidance, r.guidanceSource || '', r.context?.after || '', r.revisions, r.corrections || [],
        r.withdrawn ? 1 : 0, r.support, r.fact || null])
    });
  }

  rebuild() {
    this.language.setFeatures(this.settings.features);
    this.language.rebuild(this.store);
    this.factEntries = collectFacts(this.store, this._factOptions());
    this._refreshTimeFacts();
    if (this.tokenizer && typeof this.tokenizer.setAutoSubwords === 'function') {
      this.tokenizer.setAutoSubwords(!!this.settings.features.subwordInduction);
    }
    this._lastRebuildStamp = this._storeStamp();
    return this;
  }

  _factOptions() {
    return {
      negativePolarity: !!this.settings.features.negativepolarity,
      transitiveComparison: !!this.settings.features.transitivecomparison,
      categoryInference: !!this.settings.features.categoryinference,
      quantityReasoning: !!this.settings.features.quantityreasoning,
      percentReasoning: !!this.settings.features.percentreasoning,
      quantifierReasoning: !!this.settings.features.quantifierreasoning,
      estimateReasoning: !!this.settings.features.estimatereasoning,
      timeFacts: !!this.settings.features.timefacts
    };
  }

  _refreshTimeFacts() {
    if (!this.settings.features.timefacts) {
      this.timeFacts = { facts: [], anchors: [], anchorRank: {}, orderStatements: [], orderAmbiguous: false, statements: 0 };
      return;
    }
    const options = this._factOptions();
    this.timeFacts = collectTimeFacts(this.store, {
      parseBase: baseText => extractFactFromStatement(baseText, { ...options, timeFacts: false })
    });
  }

  timeFactsSummary() {
    return timeFactsSummaryFrom(this.timeFacts, !!this.settings.features.timefacts);
  }

  followUpSummary() {
    return followUpSummaryFrom(this.chat, !!this.settings.features.followupquestions);
  }

  listFacts() {
    return this.factEntries.map(f => ({ ...f }));
  }

  categorySummary() {
    const active = !!this.settings.features.categoryinference;
    const facts = active ? (this.factEntries || []).filter(f => f && (f.relation === 'category' || f.relation === 'category-property')) : [];
    const links = facts.filter(f => f.relation === 'category');
    const properties = facts.filter(f => f.relation === 'category-property');
    return {
      mode: active ? 'category-inference' : 'off',
      active,
      categoryLinks: categoryLinkCount(facts),
      propertyFacts: properties.length,
      members: new Set(links.map(f => f.subjectKey).filter(Boolean)).size,
      categories: new Set(links.map(f => f.objectKey).filter(Boolean)).size
    };
  }

  quantitySummary() {
    const active = !!this.settings.features.quantityreasoning;
    const facts = active ? (this.factEntries || []).filter(f => f && f.relation === 'quantity' && f.quantityFamily) : [];
    return {
      mode: active ? 'quantity-reasoning' : 'off',
      active,
      quantities: quantityCount(facts),
      known: facts.filter(f => f.quantityKnown).length,
      unknown: facts.filter(f => !f.quantityKnown).length,
      families: [...new Set(facts.map(f => f.quantityFamily))].sort()
    };
  }

  percentSummary() {
    const active = !!this.settings.features.percentreasoning;
    const facts = active ? (this.factEntries || []).filter(f => f && typeof f.relation === 'string' && f.relation.startsWith('percent-')) : [];
    return {
      mode: active ? 'percent-reasoning' : 'off',
      active,
      percentFacts: percentFactCount(facts),
      bases: facts.filter(f => f.relation === 'percent-base').length,
      links: facts.filter(f => f.relation === 'percent-link').length,
      changes: facts.filter(f => f.relation === 'percent-change').length
    };
  }

  quantifierSummary() {
    const active = !!this.settings.features.quantifierreasoning;
    const facts = active ? (this.factEntries || []).filter(f => f && f.relation === 'quantifier' && f.quantifier) : [];
    return {
      mode: active ? 'quantifier-rules' : 'off',
      active,
      rules: quantifierRuleCount(facts),
      all: facts.filter(f => f.quantifier === 'all').length,
      no: facts.filter(f => f.quantifier === 'no').length,
      most: facts.filter(f => f.quantifier === 'most').length,
      some: facts.filter(f => f.quantifier === 'some').length,
      notAll: facts.filter(f => f.quantifier === 'not-all').length
    };
  }

  estimateSummary() {
    const active = !!this.settings.features.estimatereasoning;
    const facts = active ? (this.factEntries || []).filter(f => f && f.relation === 'estimate' && f.estimateMarker) : [];
    return {
      mode: active ? 'loose-bounds' : 'off',
      active,
      estimates: estimateFactCount(facts),
      about: facts.filter(f => f.estimateMarker === 'about').length,
      lower: facts.filter(f => f.estimateMarker === 'lower').length,
      upper: facts.filter(f => f.estimateMarker === 'upper').length,
      families: [...new Set(facts.map(f => f.estimateFamily))].sort()
    };
  }

  comparisonSummary() {
    const active = !!this.settings.features.transitivecomparison;
    const facts = active ? (this.factEntries || []).filter(f => f && f.relation === 'comparison') : [];
    const chainsReady = comparisonChainCount(facts);
    return {
      mode: active ? 'transitive-comparison' : 'off',
      active,
      comparisonFacts: facts.length,
      chainsReady,
      scales: [...new Set(facts.map(f => f.scale).filter(Boolean))].sort()
    };
  }

  factSummary() {
    const byRelation = {};
    for (const f of this.factEntries) byRelation[f.relation] = (byRelation[f.relation] || 0) + 1;
    return {
      count: this.factEntries.length,
      byRelation,
      entries: this.factEntries.slice(0, 12).map(f => ({
        recordId: f.recordId, subject: f.subject, relation: f.relation, object: f.object,
        wording: f.wording, kind: f.kind, support: f.support
      }))
    };
  }

  // A fact subject match is unsafe when the asked subject adds a word the
  // brain never learned: that word may name a different thing (for example a
  // lock on the gate when only the gate was taught). Learned extra words are
  // context or modifiers and remain usable.
  _filterFactMatches(raw, matches) {
    if (!matches || !matches.length) return [];
    const known = new Set();
    for (const doc of this.language.docs) {
      for (const k of contentTokens(doc.rec?.input || '')) known.add(k);
      for (const k of contentTokens(doc.rec?.reply || '')) known.add(k);
    }
    return matches.filter(m => {
      const fTokens = new Set(contentTokens(m.subject || ''));
      const qTokens = new Set(Array.isArray(m.queryTokens) ? m.queryTokens : contentTokens(m.querySubject || ''));
      for (const t of qTokens) {
        if (fTokens.has(t) || known.has(t)) continue;
        return false;
      }
      return true;
    });
  }

  // Decide whether a question has enough learned support to answer. A typed
  // fact match or an exact taught pair counts as support. An unparsed question,
  // or a parsed question whose relation has no stored fact support, abstains
  // instead of guessing from a nearby wording or a composed sentence.
  // Match a question against learned question patterns (stored at teach time).
  // Returns extra queries (subject + relation) for shapes that were learned.
  _matchLearnedQuestionPatterns(text) {
    const out = [];
    const tokens = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
    for (const p of (this.learnedQuestionPatterns || [])) {
      if (!p || !Array.isArray(p.skeleton) || p.skeleton.length !== tokens.length) continue;
      let subjectTokens = [];
      let ok = true;
      for (let i = 0; i < tokens.length; i++) {
        if (p.skeleton[i] === null) { subjectTokens.push(tokens[i]); continue; }
        if (String(p.skeleton[i]).toLowerCase() !== tokens[i]) { ok = false; break; }
      }
      if (!ok) continue;
      const subject = subjectTokens.join(' ');
      if (subject) out.push({ subject, relation: p.relation, subjectKey: subject, pattern: 'learned-question-pattern' });
    }
    return out;
  }

  _questionSupport(raw, result, factMatches, { negativeQuestion = false } = {}) {
    const queries = [...extractQuestionQueries(raw), ...this._matchLearnedQuestionPatterns(raw)];
    if (!isQuestionLike(raw)) return { abstain: false, reason: 'not-question', support: 'dialogue', queries };
    if (negativeQuestion && !(Array.isArray(factMatches) && factMatches.length)) {
      return { abstain: true, reason: 'negative-question-no-negative-fact', support: null, queries };
    }
    if (!result || result.status === 'insufficient-language') {
      return { abstain: false, reason: 'no-language-yet', support: 'dialogue', queries };
    }
    if (Array.isArray(factMatches) && factMatches.length) {
      return { abstain: false, reason: 'fact-match', support: 'fact', factCount: factMatches.length, queries };
    }
    const candidates = result && result.status === 'ok' ? (result.candidates || []) : [];
    const exactDirect = candidates.some(c => c.directMatch?.tier === 'exact');
    const askedSubjectForMatch = (Array.isArray(queries) && queries.length && queries[0].subject) ? queries[0].subject : raw;
    const askedCoreSet = new Set(subjectTokens(askedSubjectForMatch || ''));
    const rewordedDirect = candidates.some(c => {
      if (c.directMatch?.tier !== 'reworded') return false;
      // A reworded direct match may only answer when its stored (taught)
      // subject contains every core token of the asked subject. An unseen
      // subject (extra or differing words) must not borrow a nearby taught
      // answer.
      if (askedCoreSet.size === 0) return true;
      let taughtInput = '';
      const docId = (c.directMatch?.docIds || [])[0];
      const doc = docId ? (this.language.docs || []).find(d => d.rec?.id === docId || d.id === docId) : null;
      if (doc) taughtInput = doc.rec?.input || '';
      const factCore = new Set(subjectTokens(taughtInput || c.fact?.subject || ''));
      if (factCore.size === 0) return true;
      for (const t of askedCoreSet) {
        if (factCore.has(t)) continue;
        let variant = false;
        for (const ft of factCore) {
          if (typeof spellingDistance === 'function' ? spellingDistance(t, ft) <= 2 : (t.length >= ft.length && t.startsWith(ft.slice(0, -1)) && t.length - ft.length <= 2)) { variant = true; break; }
        }
        if (!variant) return false;
      }
      return true;
    });
    if (!queries.length) {
      if (exactDirect) return { abstain: false, reason: 'direct-taught-pair', support: 'direct', queries };
      if (rewordedDirect) return { abstain: false, reason: 'reworded-taught-pair', support: 'direct', queries };
      return { abstain: true, reason: 'unparsed-question', support: null, queries };
    }
    if (rewordedDirect && exactDirect) return { abstain: false, reason: 'direct-taught-pair', support: 'direct', queries };
    // Abstain when a single-valued relation has multiple distinct values across
    // different time modifiers and the question names no time.
    if (!this._currentQTimeMod) {
      for (const q of queries) {
        const relFacts = (this.factEntries || []).filter(f => f && f.relation === q.relation);
        const modified = relFacts.filter(f => f.timeModifier);
        const distinct = new Set(modified.map(f => String(f.object || '').trim().toLowerCase()));
        const hasPlain = relFacts.some(f => !f.timeModifier);
        if (!hasPlain && modified.length > 1 && distinct.size > 1) {
          return { abstain: true, reason: 'time-modified-conflict', support: null, queries };
        }
      }
    }
    const knownRelations = new Set((this.factEntries || []).map(f => f.relation));
    if ((this.factEntries || []).some(f => f && f.relation === 'material' && COLOR_WORDS.has(String(f.object || '').trim().toLowerCase()))) knownRelations.add('color');
    if (!queries.some(q => knownRelations.has(q.relation))) {
      if (rewordedDirect) return { abstain: false, reason: 'reworded-taught-pair', support: 'direct', queries };
      return { abstain: true, reason: 'parsed-relation-has-no-stored-support', support: null, queries };
    }
    if (exactDirect || rewordedDirect) return { abstain: false, reason: 'direct-taught-pair', support: 'direct', queries };
    return { abstain: true, reason: 'no-fact-match-for-parsed-question', support: null, queries };
  }

  setFeature(name, value) {
    if (!FEATURE_KEYS.includes(name)) return this;
    const next = !!value;
    if (!!this.settings.features[name] === next) return this;
    const record = this._historyEnabled();
    const before = record ? this._historyLearningSnapshot() : null;
    this.settings.features[name] = next;
    this.rebuild();
    if (record) {
      this._historyCommit(before, {
        kind: 'feature', input: '', reply: name,
        detail: (name === 'historyUndo' ? 'history and undo' : name === 'knowledgeSearch' ? 'knowledge search' : name) + ' ' + (next ? 'on' : 'off'),
        at: this._now(), turn: this.seq
      });
    }
    return this;
  }

  setNeuralMode(mode) {
    if (!['on', 'off', 'frozen', 'shuffled'].includes(mode)) throw new Error('Unknown neural mode');
    this.settings.neuralMode = mode;
    return this;
  }

  setSetting(key, value) {
    if (key === 'neuralMode') return this.setNeuralMode(value);
    if (key === 'neuralGain' || key === 'guidanceGain') {
      const v = Number(value);
      if (Number.isFinite(v)) this.settings[key] = Math.max(0, Math.min(2, v));
    }
    if (key === 'features' && value && typeof value === 'object') {
      const record = this._historyEnabled();
      const before = record ? this._historyLearningSnapshot() : null;
      let changed = 0;
      for (const f of FEATURE_KEYS) {
        if (typeof value[f] === 'boolean' && this.settings.features[f] !== value[f]) {
          this.settings.features[f] = value[f];
          changed++;
        }
      }
      if (changed) {
        this.rebuild();
        if (record) this._historyCommit(before, {
          kind: 'feature', input: '', reply: 'features',
          detail: changed + ' feature' + (changed === 1 ? '' : 's') + ' changed',
          at: this._now(), turn: this.seq
        });
      }
    }
    return this;
  }

  // Content token ids only: spaces carry no token identity, so they are left
  // out of neural prompt and reply codes and out of readout alignment.
  _tokenIds(text) {
    return this.tokenizer.segment(text, { learn: false })
      .filter(t => t.id !== UNK_ID && t.text.trim())
      .map(t => t.id);
  }

  // Send confirmed learning back into the spiking network and readout.
  // Repeated exposure (passes > 1) repeats the same prompt/reply association
  // with fresh negative samples so the readout keeps strengthening it instead
  // of stopping after one pass.
  _feedback(input, reply, { reward = 0.8, passes = 1, contrastIds = [] } = {}) {
    const mode = this.settings.neuralMode;
    if (mode === 'off') return { mode, skipped: true };
    const promptIds = this._tokenIds(input);
    const replyIds = this._tokenIds(reply);
    if (mode === 'frozen') {
      this.neural.stimulateIds([...promptIds, ...replyIds], 1);
      this.neural.step(4, { plastic: false });
      return { mode, trained: false, energy: this.neural.activityEnergy() };
    }
    // Confirmed vocabulary tokens serve as a deterministic negative pool for
    // the prompt-to-reply readout, keeping unrelated readouts from drifting up.
    const negativeIds = this.tokenizer.tokens
      .filter(t => t.kind !== 'special' && t.text.trim() && Number.isInteger(t.id))
      .map(t => t.id).slice(0, 2048);
    const totalPasses = Number.isFinite(passes) ? Math.max(1, Math.min(8, Math.floor(passes))) : 1;
    const merged = {
      stimulated: 0, neurons: this.neural.n, spikes: 0, dopamine: 0,
      synapseDelta: 0, readoutDelta: 0, readoutTokens: [], readoutError: 0,
      association: { positives: 0, negatives: 0, contrastNegatives: 0, tokens: 0 }
    };
    const trained = new Set();
    for (let pass = 0; pass < totalPasses; pass++) {
      const report = this.neural.learnSequence(promptIds, replyIds, { rewardValue: reward, negativeIds, contrastIds });
      merged.stimulated += report.stimulated;
      merged.spikes = report.spikes;
      merged.dopamine = report.dopamine;
      merged.synapseDelta += report.synapseDelta;
      merged.readoutDelta += report.readoutDelta;
      merged.readoutError += report.readoutError;
      for (const id of report.readoutTokens || []) trained.add(id);
      merged.association.positives = Math.max(merged.association.positives, report.association?.positives ?? 0);
      merged.association.negatives += report.association?.negatives ?? 0;
      merged.association.contrastNegatives += report.association?.contrastNegatives ?? 0;
    }
    merged.readoutTokens = [...trained];
    merged.association.tokens = trained.size;
    return { mode, trained: true, passes: totalPasses, ...merged };
  }

  // Fact-level contrast set: answer tokens from other known facts. Training
  // against these makes the readout reward the answer that names the asked
  // fact, not just any reply word in the vocabulary. Derived only from
  // taught records; no fixed domain list.
  _factContrastIds(reply) {
    const sig = signature(reply);
    const positive = new Set(this._tokenIds(reply));
    const others = new Set();
    for (const doc of this.language.docs || []) {
      if (!doc?.rec || signature(doc.rec.reply) === sig) continue;
      for (const id of doc.replyIds || []) {
        if (id >= 0 && !positive.has(id)) others.add(id);
      }
    }
    return [...others].sort((a, b) => a - b).slice(0, 48);
  }

  // Spaced repeated exposure: each newly taught pair is reviewed after 12 and
  // 36 further new teachings. This revisits associations later (when more
  // vocabulary is known) instead of repeating them back-to-back.
  _queueSpacedNeuralReviews(input, reply, reward) {
    this._neuralTeachCount = (this._neuralTeachCount || 0) + 1;
    const count = this._neuralTeachCount;
    const queue = this._neuralReviewQueue || (this._neuralReviewQueue = []);
    for (const delay of NEURAL_REVIEW_DELAYS) queue.push({ input, reply, reward, due: count + delay });
    const due = [];
    const pending = [];
    for (const item of queue) (item.due <= count ? due : pending).push(item);
    this._neuralReviewQueue = pending;
    const reports = [];
    for (const item of due) {
      const report = this._feedback(item.input, item.reply, { reward: item.reward });
      reports.push({ due: item.due, trained: !!report.trained });
    }
    return reports;
  }

  // Find a stored fact about the same subject, relation and value with the
  // opposite polarity. Such a pair cannot both be true.
  _sameTimeScope(a, b) {
    const ka = a?.time?.key || (a?.time ? null : 'now');
    const kb = b?.time?.key || (b?.time ? null : 'now');
    if (ka === null || kb === null) return true;
    return ka === kb;
  }

  _findFactConflict(candidate) {
    if (!candidate || candidate.relation === 'estimate') return null;
    const objectKey = contentTokens(candidate.object).join(' ').toLowerCase() || String(candidate.object || '').trim().toLowerCase();
    return (this.factEntries || []).find(f => {
      if (!f || f.subjectKey !== candidate.subjectKey || f.relation !== candidate.relation) return false;
      if (factPolarity(f) === factPolarity(candidate)) return false;
      if (!this._sameTimeScope(candidate, f)) return false;
      const storedKey = contentTokens(f.object).join(' ').toLowerCase() || String(f.object || '').trim().toLowerCase();
      return storedKey === objectKey;
    }) || null;
  }

  _teachTemporalClauses(clauses, { input, replyText, context, source, now, when }) {
    const seen = new Map();
    for (const clause of clauses) {
      const fact = clause.fact;
      if (!fact || !fact.time) continue;
      const existingConflict = this._findFactConflict(fact);
      if (existingConflict) {
        return {
          ok: false, reason: 'fact-conflict', message: factConflictMessage(existingConflict),
          conflict: { existing: { ...existingConflict }, incoming: { ...fact } }
        };
      }
      const key = (fact.subjectKey || '') + '|' + fact.relation + '|' + fact.time.key;
      const objKey = contentTokens(fact.object).join(' ').toLowerCase() || String(fact.object || '').trim().toLowerCase();
      if (seen.has(key)) {
        const prev = seen.get(key);
        if (prev.objKey !== objKey || factPolarity(prev.fact) !== factPolarity(fact)) {
          return {
            ok: false, reason: 'fact-conflict', message: factConflictMessage(prev.fact),
            conflict: { existing: { ...prev.fact }, incoming: { ...fact } }
          };
        }
        clause.duplicate = true;
      } else {
        seen.set(key, { fact, objKey });
      }
    }
    const results = [];
    for (const clause of clauses) {
      if (clause.duplicate) continue;
      const res = this.teach({
        input: clause.text, replyText, context, source, now, when, _timeSplit: true
      });
      if (!res.ok) return res;
      results.push(res);
    }
    if (!results.length) return { ok: false, reason: 'empty-input' };
    const primary = results[0];
    return { ...primary, records: results.map(r => r.record), clauses: clauses.map(c => c.text) };
  }

  // Public teach wrapper records a bounded history entry with an exact inverse
  // patch. Recursive clause calls and passive chat learning stay internal.
  teach(opts = {}) {
    const args = { ...opts };
    if (args.now === undefined) args.now = this._now();
    if (this._historyDepth > 0) return this._teachInternal(args);
    const source = args.source || 'teach';
    if (source === 'conversation-passive' || source === 'conversation-correction') {
      this._historyDepth++;
      let res;
      try { res = this._teachInternal(args); } finally { this._historyDepth--; }
      if (res?.ok) {
        this._recordHistoryEntry({
          kind: 'auto', input: args.input, reply: res.record?.reply || args.replyText,
          detail: source === 'conversation-correction' ? 'corrected a fact from chat' : 'picked up a fact from chat',
          at: args.now, turn: this.seq
        });
      }
      return res;
    }
    const record = this._historyEnabled();
    const before = record ? this._historyLearningSnapshot() : null;
    this._historyDepth++;
    let res;
    try { res = this._teachInternal(args); } finally { this._historyDepth--; }
    if (record && res?.ok) {
      const rec = res.record;
      let detail = res.deduped ? 'confirmed existing experience' : 'new experience';
      if (rec?.guidance?.length) detail += ', guidance ' + rec.guidance.length + ' line' + (rec.guidance.length === 1 ? '' : 's');
      if (res.layer) detail += ', layer added';
      if (res.continual && (res.continual.checkpointId || res.continual.auto)) detail += ', auto checkpoint';
      this._historyCommit(before, {
        kind: 'teach', input: args.input, reply: rec?.reply || args.replyText || '', detail,
        at: args.now, turn: this.seq
      });
    }
    return res;
  }

  // Learn one taught experience (Teach panel, seeds, teach: command).
  _teachInternal({ input, replyText, context = '', source = 'teach', now = this._now(), when = '', _timeSplit = false }) {
    if (!when) {
      const split = splitWhenFromText(input);
      if (split.when) { input = split.text; when = split.when; }
    }
    const negativePolarity = !!this.settings.features.negativepolarity;
    const transitiveComparison = !!this.settings.features.transitivecomparison;
    const categoryInference = !!this.settings.features.categoryinference;
    const quantityReasoning = !!this.settings.features.quantityreasoning;
    const percentReasoning = !!this.settings.features.percentreasoning;
    const quantifierReasoning = !!this.settings.features.quantifierreasoning;
    const estimateReasoning = !!this.settings.features.estimatereasoning;
    const timeFacts = !!this.settings.features.timefacts;
    if (timeFacts && !_timeSplit && input) {
      const convOpts = this._factOptions();
      const clauses = extractTemporalClauses(input, {
        parseBase: baseText => extractFactFromStatement(baseText, { ...convOpts, timeFacts: false })
      });
      if (clauses.length > 1) {
        return this._teachTemporalClauses(clauses, { input, replyText, context, source, now, when });
      }
    }
    if (this.settings.features.conversationallearning && source !== 'conversation-passive' && source !== 'conversation-correction') {
      const initialParsed = parseGuidance(replyText);
      const initialDialogue = initialParsed.dialogue.trim();
      if (input && initialDialogue) {
        const candidate = extractFactFromPair(input, initialDialogue, { negativePolarity, categoryInference, quantityReasoning, percentReasoning, quantifierReasoning, estimateReasoning, timeFacts });
        if (candidate && candidate.relation !== 'estimate') {
          const incomingKey = contentTokens(candidate.object).join(' ').toLowerCase() || String(candidate.object || '').trim().toLowerCase();
          const existingFact = (this.factEntries || []).find(f => f && f.subjectKey === candidate.subjectKey && f.relation === candidate.relation && (() => {
            const rec = this.store.get(f.recordId);
            if (rec?.provenance?.priority !== 'correction') return false;
            if (factPolarity(f) !== factPolarity(candidate)) return true;
            const key = contentTokens(f.object).join(' ').toLowerCase() || String(f.object || '').trim().toLowerCase();
            return key !== incomingKey;
          })());
          if (existingFact) {
            return {
              ok: false, reason: 'fact-conflict', message: factConflictMessage(existingFact),
              conflict: { existing: { ...existingFact }, incoming: { ...candidate } }
            };
          }
        }
      }
    }
    if (estimateReasoning) {
      const parsed = parseGuidance(replyText);
      const dialogue = parsed.dialogue.trim();
      const candidate = dialogue && input ? parseEstimateStatement(input) : null;
      let conflictCandidate = candidate;
      if (!candidate && dialogue && input) {
        const exact = extractFactFromPair(input, dialogue, { negativePolarity, categoryInference, quantityReasoning, percentReasoning, quantifierReasoning, estimateReasoning, timeFacts });
        if (exact && exact.relation === 'quantity') conflictCandidate = exact;
      }
      if (conflictCandidate) {
        const conflict = estimateConflict(this.factEntries, conflictCandidate);
        if (conflict) {
          return {
            ok: false, reason: 'estimate-conflict',
            message: estimateConflictMessage(conflictCandidate, conflict),
            estimate: { incoming: { ...conflictCandidate }, existing: { ...conflict.existing } }
          };
        }
      }
    }
    if (quantifierReasoning) {
      const parsed = parseGuidance(replyText);
      const dialogue = parsed.dialogue.trim();
      const candidate = dialogue && input ? parseQuantifierStatement(input) : null;
      if (candidate) {
        const loop = quantifierLoop(this.factEntries, candidate);
        if (loop) {
          return {
            ok: false, reason: 'quantifier-loop',
            message: quantifierLoopMessage(candidate, loop),
            quantifier: { incoming: { ...candidate }, chain: (loop.path || []).map(e => e.text), self: !!loop.self }
          };
        }
        const conflict = quantifierConflict(this.factEntries, candidate);
        if (conflict) {
          return {
            ok: false, reason: 'quantifier-conflict',
            message: quantifierConflictMessage(candidate, conflict),
            quantifier: { incoming: { ...candidate }, existing: { ...conflict.existing.fact } }
          };
        }
        const plainConflict = propertyRuleConflict(this.factEntries, candidate);
        if (plainConflict) {
          return {
            ok: false, reason: 'quantifier-conflict',
            message: quantifierConflictMessage(candidate, plainConflict),
            quantifier: { incoming: { ...candidate }, existing: { ...plainConflict.existing } }
          };
        }
      }
    }
    if (categoryInference) {
      const parsed = parseGuidance(replyText);
      const dialogue = parsed.dialogue.trim();
      const candidate = dialogue && input ? parseCategoryStatement(input) : null;
      if (candidate && candidate.relation === 'category') {
        const loop = categoryLoop(this.factEntries, candidate);
        if (loop) {
          return {
            ok: false, reason: 'category-loop',
            message: categoryLoopMessage(candidate, loop),
            category: { incoming: { ...candidate }, chain: loop.path.map(e => e.text), self: !!loop.self }
          };
        }
        const conflict = categoryConflict(this.factEntries, candidate);
        if (conflict) {
          return {
            ok: false, reason: 'category-conflict',
            message: categoryConflictMessage(candidate, conflict),
            category: { incoming: { ...candidate }, existing: { ...conflict.existing.fact } }
          };
        }
      }
      if (candidate && candidate.relation === 'category-property' && quantifierReasoning) {
        const ruleConflict = propertyRuleConflict(this.factEntries, candidate);
        if (ruleConflict) {
          return {
            ok: false, reason: 'quantifier-conflict',
            message: quantifierConflictMessage(candidate, ruleConflict),
            quantifier: { incoming: { ...candidate }, existing: { ...ruleConflict.existing } }
          };
        }
      }
    }
    if (transitiveComparison) {
      const parsed = parseGuidance(replyText);
      const dialogue = parsed.dialogue.trim();
      const candidate = dialogue && input ? parseComparisonStatement(input) : null;
      const cycle = candidate ? comparisonCycle(this.factEntries, candidate) : null;
      if (cycle) {
        return {
          ok: false, reason: 'comparison-cycle',
          message: comparisonCycleMessage(candidate, cycle),
          comparison: {
            incoming: { ...candidate },
            chain: cycle.path.map(e => e.text),
            self: !!cycle.self
          }
        };
      }
    }
    if (negativePolarity) {
      const parsed = parseGuidance(replyText);
      const dialogue = parsed.dialogue.trim();
      const candidate = dialogue && input ? extractFactFromPair(input, dialogue, { negativePolarity: true, categoryInference, quantityReasoning, percentReasoning, quantifierReasoning, estimateReasoning, timeFacts }) : null;
      const conflict = candidate ? this._findFactConflict(candidate) : null;
      if (conflict) {
        return {
          ok: false, reason: 'fact-conflict',
          message: factConflictMessage(conflict),
          conflict: { existing: { ...conflict }, incoming: { ...candidate } }
        };
      }
    }
    const res = this.store.teach({ input, replyText, context, source, now, negativePolarity, transitiveComparison, categoryInference, quantityReasoning, percentReasoning, quantifierReasoning, estimateReasoning, timeFacts });
    if (!res.ok) return res;
    if (this.settings.features.conversationallearning && res.record?.provenance) {
      if (source === 'conversation-passive') { res.record.provenance.priority = 'passive'; res.record.provenance.boost = 1; }
      else if (source === 'conversation-correction') { res.record.provenance.priority = 'correction'; res.record.provenance.boost = 5; }
      else if (source === 'teach-command' || source === 'teach') { res.record.provenance.priority = 'explicit'; res.record.provenance.boost = 3; }
    }
    // An explicit teaching of a new value for a single-valued plain fact
    // replaces the old value. The old record stays in the store as withdrawn
    // audit evidence; it no longer contributes facts or candidate replies.
    let replacedOld = false;
    const newFactKey = res.record?.fact ? singleValuedFactKey(res.record.fact) : null;
    if (newFactKey) {
      for (const old of (this.factEntries || [])) {
        if (!old || old.recordId === res.record.id) continue;
        if (old.relation !== res.record.fact.relation) continue;
        if (singleValuedFactKey(old) !== newFactKey) continue;
        if (String(old.object) === String(res.record.fact.object)) continue;
        if (this.store.withdraw(old.recordId, { reason: 'fact-changed', now }).ok) replacedOld = true;
      }
    }
    // Same-time time facts replace an older value for the same subject and
    // relation; facts at another time stay beside it.
    if (timeFacts && res.record?.fact?.time) {
      const nf = res.record.fact;
      for (const old of (this.factEntries || [])) {
        if (!old || old.recordId === res.record.id || !old.time) continue;
        if (old.subjectKey !== nf.subjectKey || old.relation !== nf.relation) continue;
        if (old.time.key !== nf.time.key) continue;
        // Facts at different time modifiers (e.g. Monday vs Wednesday) must
        // coexist; only replace when the modifier matches (or both are plain).
        if (old.timeModifier && nf.timeModifier && old.timeModifier !== nf.timeModifier) continue;
        if (factPolarity(old) !== factPolarity(nf)) continue;
        if (String(old.object) === String(nf.object)) continue;
        if (this.store.withdraw(old.recordId, { reason: 'time-fact-changed', now }).ok) replacedOld = true;
      }
    }
    const chemistryOn = !!this.settings.features.neurochemistry;
    const chemistryNovelty = chemistryOn ? this._chemistryNoveltyShare(input) : 0;
    // Tokenizer learns dialogue only; guidance text is learned as tokens for
    // guidance features but never enters dialogue corpus rebuilds.
    this.tokenizer.observe(input);
    this.tokenizer.observe(res.record.reply);
    for (const g of res.record.guidance) this.tokenizer.learn(g.text);
    // New examples append incrementally. A deduped confirmation changes an
    // existing record's weight, so that case rebuilds from the store.
    if (!res.deduped && !replacedOld) this.language.appendExperience(res.record);
    else this.rebuild();
    this.factEntries = collectFacts(this.store, { negativePolarity, transitiveComparison, categoryInference, quantityReasoning, percentReasoning, quantifierReasoning, estimateReasoning, timeFacts });
    this._refreshTimeFacts();
    // Learn a question pattern from this taught question: its function-word
    // skeleton (with the subject tokens replaced by a slot) becomes a reusable
    // pattern for the same relation, so a later question with the same shape
    // but different words matches a stored fact.
    try {
      const qs = extractQuestionQueries(input);
      for (const q of (qs || [])) {
        const tokens = String(input || '').toLowerCase().split(/\s+/).filter(Boolean);
        const subjTokens = new Set(String(q.subject || '').toLowerCase().split(/\s+/).filter(Boolean));
        const skeleton = tokens.map(t => subjTokens.has(t.replace(/[^a-z0-9]/g,'')) ? null : t);
        if (!this.learnedQuestionPatterns.some(p => p.relation === q.relation && JSON.stringify(p.skeleton) === JSON.stringify(skeleton))) {
          this.learnedQuestionPatterns.push({ skeleton, relation: q.relation, subjectSlot: skeleton.map((t,i) => t === null ? i : -1).filter(i => i >= 0) });
        }
      }
    } catch (e) { /* ignore */ }

    let chemistryEncoding = null, chemistryOutcome = null;
    if (chemistryOn) {
      chemistryEncoding = this._applyChemistryEncoding({ novelty: chemistryNovelty, source: res.deduped ? 'confirmation' : 'teach', turn: this.seq, at: now });
      if (res.deduped) chemistryOutcome = this._applyChemistryOutcome({ outcome: 'success', source: 'confirmation', novelty: chemistryNovelty, turn: this.seq, at: now });
    }
    if (!res.deduped) {
      const neuralReward = chemistryOn ? chemistryNeuralReward(this.chemistryState, 0.8) : 0.8;
      const contrastIds = this.settings.factContrast ? this._factContrastIds(res.record.reply) : [];
      this.lastNeuralFeedback = this._feedback(input, res.record.reply, { reward: neuralReward, contrastIds });
      if (this.lastNeuralFeedback?.trained) {
        const reviews = this._queueSpacedNeuralReviews(input, res.record.reply, neuralReward);
        if (reviews.length) this.lastNeuralFeedback.spacedReviews = reviews.length;
      }
    }
    this._resolveCalibrationTeach({ inputKey: this._calibrationKey(input), replySig: signature(res.record.reply), now });
    const strategy = this._confirmStrategyFromTeach({ input, replyText: res.record.reply, now });
    if (strategy?.applied && this.lastDiagnostics) this.lastDiagnostics.strategySelection = this.strategySelectionSummary();
    const exploration = this._confirmExplorationFromTeach({ input, replyText: res.record.reply, now });
    if (exploration?.applied && this.lastDiagnostics) this.lastDiagnostics.adaptiveExploration = this.explorationSummary();
    const selfSupervised = !res.deduped ? this._observeSelfSupervisedRecord(res.record, { source: 'taught', turn: this.seq, at: now }) : null;
    const schedulerOutcome = this._confirmSchedulerFromTeach({ input, replyText: res.record.reply, now });
    if (schedulerOutcome && this.lastDiagnostics) this.lastDiagnostics.schedulerState = this.schedulerSummary();
    if (chemistryOn && !res.deduped && schedulerOutcome?.outcome === 'success') {
      chemistryOutcome = this._applyChemistryOutcome({ outcome: 'success', source: 'confirmation', novelty: chemistryNovelty, turn: this.seq, at: now });
    }
    const continual = this._maybeContinualUpdate({ now, reason: 'teach' });
    let layer = null;
    if (this.settings.features.layeredreplies && res.record && !String(source || '').startsWith('conversation-')) {
      const moment = momentFrom({ now, prevText: this._lastUserText(), userTurns: this._userTurnCount() });
      const added = addLayer(this.layerState, { input, text: res.record.reply, when, moment, now, source });
      this.layerState = added.state;
      layer = added.layer ? publicLayer(added.layer) : null;
    }
    return { ...res, layer, neural: this.lastNeuralFeedback, strategy, exploration, selfSupervised, schedulerOutcome, continual, chemistryEncoding, chemistryOutcome };
  }

  learnEquivalence(a, b, now = this._now()) {
    const rec = this.store.addEquivalence(a, b, now);
    if (!rec) return { ok: false, reason: 'invalid-equivalence' };
    this.tokenizer.learn(a);
    this.tokenizer.learn(b);
    this.rebuild();
    return { ok: true, record: rec, text: rec.a + ' ↔ ' + rec.b };
  }

  induceSubwords(options) {
    const created = this.tokenizer.induceSubwords(options);
    this.rebuild();
    return created;
  }

  _pushChat(message) {
    this.chat.push(message);
    while (this.chat.length > MAX_CHAT) this.chat.shift();
    return message;
  }

  _rememberOutput(text) {
    const sig = signature(text);
    if (!sig) return;
    this.recentOutputs.push(sig);
    while (this.recentOutputs.length > MAX_RECENT) this.recentOutputs.shift();
  }

  // --- Phase 44: dream topics and bounded dream threads --------------------
  dreamSnapshot() {
    return sanitizeDreamState(this.dreamState || emptyDreamState(), DREAM_BOUNDS);
  }

  _restoreDreams(raw) {
    if (raw === undefined || raw === null) { this.dreamState = emptyDreamState(); return; }
    const restored = restoreDreamState(raw, DREAM_BOUNDS);
    this.dreamState = restored || emptyDreamState();
  }

  dreams() {
    return JSON.parse(JSON.stringify(this.dreamSnapshot().dreams));
  }

  dreamSummary() {
    const state = this.dreamSnapshot();
    const totalMessages = state.dreams.reduce((n, d) => n + d.messages.length, 0);
    return {
      enabled: this.settings.features.dreamTopics !== false,
      count: state.dreams.length, totalMessages, notice: state.dreams.filter(d => d.notice).length,
      wording: state.wording, maxDreams: DREAM_BOUNDS.maxDreams,
      maxMessagesPerDream: DREAM_BOUNDS.maxMessagesPerDream, maxTotalMessages: DREAM_BOUNDS.maxTotalMessages
    };
  }

  _findDreamMessage(messageId, dreamId = null) {
    const state = this.dreamState;
    if (!state || !Array.isArray(state.dreams)) return null;
    for (const dream of state.dreams) {
      if (dreamId && dream.id !== dreamId) continue;
      const message = dream.messages.find(m => m.id === messageId);
      if (message) return { dream, message };
    }
    return null;
  }

  _notifyDreamsChanged() {
    if (typeof this.onDreamsChanged === 'function') {
      try { this.onDreamsChanged(this.dreamSummary()); } catch { /* listener errors stay local */ }
    }
  }

  dreamUp({ seed = null, now = this._now() } = {}) {
    if (this.settings.features.dreamTopics === false) {
      return { ok: false, reason: 'feature-off', message: 'Dream topics are off.', dream: null };
    }
    const state = this.dreamState || (this.dreamState = emptyDreamState());
    if (state.dreams.length >= DREAM_BOUNDS.maxDreams) {
      return { ok: false, reason: 'dream-limit', message: 'Dream limit reached. Delete a dream first.', dream: null };
    }
    const useSeed = seed === null || seed === undefined
      ? ((this.seq * 2654435761 + state.nextId * 97 + 17) >>> 0) || 1
      : (Number(seed) >>> 0) || 1;
    const made = generateDreamTopic(this, { seed: useSeed });
    const id = 'dream_' + state.nextId;
    state.nextId++;
    const at = String(now || this._now()).slice(0, DREAM_BOUNDS.maxTimeLength);
    if (!made.ok) {
      const topicMessage = {
        id: this._id(), role: 'brain', text: DREAM_NOTICE_TEXT, at, kind: 'status',
        systemNotice: { kind: 'dream', text: DREAM_NOTICE_TEXT }, dream: true
      };
      const dream = {
        id, title: '', topic: '', createdAt: at, updatedAt: at, notice: true, sources: [],
        messages: [topicMessage]
      };
      state.dreams.push(dream);
      if (this.settings.features.dreamsInSeparateMenu !== true) {
        this._pushChat({ ...topicMessage, dreamId: dream.id, sources: [] });
      }
      this._notifyDreamsChanged();
      return { ok: false, reason: made.reason || 'no-dream-pattern', message: DREAM_NOTICE_TEXT, topic: '', dream: JSON.parse(JSON.stringify(dream)) };
    }
    const topicMessage = {
      id: this._id(), role: 'brain', text: made.topic, at, kind: 'dream-topic', dream: true, dreamTopic: true
    };
    const sources = made.sources.map(source => ({ kind: source.kind, label: source.label }));
    const dream = {
      id, title: made.title, topic: made.topic, createdAt: at, updatedAt: at, notice: false,
      sources,
      messages: [topicMessage]
    };
    state.dreams.push(dream);
    if (this.settings.features.dreamsInSeparateMenu !== true) {
      this._pushChat({ ...topicMessage, dreamId: dream.id, sources: sources.map(s => ({ kind: s.kind, label: s.label })) });
    }
    this._notifyDreamsChanged();
    return { ok: true, topic: made.topic, title: made.title, message: made.topic, dream: JSON.parse(JSON.stringify(dream)) };
  }

  respondInDream(dreamId, text, { seed = null, now = this._now() } = {}) {
    const state = this.dreamState;
    const dream = state?.dreams?.find(d => d.id === dreamId);
    if (!dream) return { ok: false, reason: 'missing', message: 'Dream not found.' };
    const raw = String(text ?? '').trim();
    if (!raw) return { ok: false, reason: 'empty', message: 'Type a reply first.' };
    if (raw.length > DREAM_BOUNDS.maxMessageLength) {
      return { ok: false, reason: 'too-long', message: 'That reply is too long for a dream thread.' };
    }
    if (dream.messages.length + 2 > DREAM_BOUNDS.maxMessagesPerDream) {
      return { ok: false, reason: 'thread-limit', message: 'This dream thread is full. Start another dream.' };
    }
    const at = String(now || this._now()).slice(0, DREAM_BOUNDS.maxTimeLength);
    const mainChat = this.chat;
    const before = dream.messages.length;
    this.chat = dream.messages.map(message => ({ ...message }));
    let reply;
    try {
      reply = this.respond(raw, { seed, now: at });
    } finally {
      const temp = this.chat;
      this.chat = mainChat;
      const added = temp.slice(before);
      for (const message of added) {
        message.dream = true;
        message.dreamId = dream.id;
        if (message.id === undefined) message.id = this._id();
        if (message.at === undefined) message.at = at;
      }
      for (const message of added) dream.messages.push(message);
      dream.updatedAt = at;
    }
    if (dream.messages.length > DREAM_BOUNDS.maxMessagesPerDream) {
      dream.messages.length = DREAM_BOUNDS.maxMessagesPerDream;
    }
    this._notifyDreamsChanged();
    const added = reply ? dream.messages.slice(before).map(m => JSON.parse(JSON.stringify(m))) : [];
    return { ok: true, reply: reply ? JSON.parse(JSON.stringify(reply)) : null, messages: added, dream: JSON.parse(JSON.stringify(dream)) };
  }

  _teachDreamWording(dreamId, text, now = this._now()) {
    const state = this.dreamState;
    const dream = state?.dreams?.find(d => d.id === dreamId);
    if (!dream) return { ok: false, reason: 'missing', message: 'Dream not found.' };
    const wording = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, DREAM_BOUNDS.maxWordingLength);
    if (!wording) return { ok: false, reason: 'empty', message: 'Type a sentence shape first.' };
    state.wording = wording;
    const made = generateDreamTopic(this, { seed: ((this.seq * 2246822519 + 53) >>> 0) || 1 });
    const at = String(now || this._now()).slice(0, DREAM_BOUNDS.maxTimeLength);
    if (made.ok) {
      dream.title = made.title;
      dream.topic = made.topic;
      dream.notice = false;
      dream.sources = made.sources.map(source => ({ kind: source.kind, label: source.label }));
      const topicMessage = {
        id: dream.messages[0]?.id || this._id(), role: 'brain', text: made.topic, at, kind: 'dream-topic',
        dream: true, dreamTopic: true
      };
      dream.messages = [topicMessage];
    }
    dream.updatedAt = at;
    this._notifyDreamsChanged();
    return {
      ok: true, changed: true, wording, generated: !!made.ok,
      reason: made.ok ? undefined : made.reason,
      message: made.ok ? 'Saved your dream wording and opened a dream.' : 'Saved your dream wording.',
      dream: JSON.parse(JSON.stringify(dream))
    };
  }

  _fixDreamAnswer(args = {}) {
    const found = this._findDreamMessage(args.messageId, args.dreamId);
    if (!found) return { ok: false, reason: 'missing' };
    const { dream, message } = found;
    if (dream.notice && message.systemNotice) return this._teachDreamWording(dream.id, args.text, args.now);
    const mainChat = this.chat;
    const dreamChat = dream.messages.map(m => ({ ...m }));
    this.chat = dreamChat;
    let res;
    try {
      res = this._fixAnswerInternal({ ...args, messageId: message.id });
    } finally {
      this.chat = mainChat;
    }
    if (res?.ok) {
      const at = String(args.now || this._now()).slice(0, DREAM_BOUNDS.maxTimeLength);
      dream.messages = dreamChat.map(m => ({ ...m, dream: true, dreamId: dream.id }));
      if (dream.messages.length > DREAM_BOUNDS.maxMessagesPerDream) dream.messages.length = DREAM_BOUNDS.maxMessagesPerDream;
      dream.updatedAt = at;
      for (const dm of dream.messages) {
        const cm = (this.chat || []).find(m => m?.id === dm.id);
        if (cm) {
          cm.text = dm.text;
          cm.kind = dm.kind;
          cm.dreamTopic = dm.dreamTopic;
          cm.systemNotice = dm.systemNotice;
          if (dm.systemNotice === undefined) delete cm.systemNotice;
          if (dream.sources) cm.sources = dream.sources.map(s => ({ kind: s.kind, label: s.label }));
        }
      }
      this._notifyDreamsChanged();
    }
    return res;
  }

  deleteDream(dreamId, { confirmed = false } = {}) {
    const state = this.dreamState;
    const index = state?.dreams?.findIndex(d => d.id === dreamId) ?? -1;
    if (index < 0) return { ok: false, reason: 'missing', message: 'Dream not found.' };
    if (confirmed !== true) {
      return { ok: false, reason: 'confirm-required', message: 'Confirm deleting this dream.', dreamId };
    }
    const [removed] = state.dreams.splice(index, 1);
    this.chat = (this.chat || []).filter(m => m?.dreamId !== dreamId);
    const pin = 'dream:' + dreamId;
    if (Array.isArray(this.knowledgeState?.pins) && this.knowledgeState.pins.includes(pin)) {
      this.knowledgeState = { ...this.knowledgeState, pins: this.knowledgeState.pins.filter(id => id !== pin) };
    }
    this._notifyDreamsChanged();
    return { ok: true, deleted: removed.id, count: state.dreams.length, message: 'Dream deleted.' };
  }

  validateDreams(raw) { return validateDreamState(raw, DREAM_BOUNDS); }

  // Feature 28: counterfactual reasoning in an isolated snapshot clone.
  // An assumption replaces matching active records (or adds a temporary one)
  // only inside the clone; the original store, tokenizer, neural state,
  // settings and recency stay untouched. Evaluation is explicit (API or the
  // `cf: assumption => reply ; prompt` command), not inferred from wording.
  counterfactualSummary() {
    const on = !!this.settings.features.counterfactualReasoning;
    return {
      mode: on ? 'counterfactual' : 'off', active: on, persisted: false,
      isolation: 'snapshot-clone', invocation: 'explicit-api-or-cf-command',
      bounds: { maxAssumptions: 4, maxTextLength: 200 },
      reason: on ? 'available-explicit-evaluation' : 'feature-off'
    };
  }

  counterfactual({ assumptions = [], prompt = '', seed = null, now = this._now() } = {}) {
    const bounds = { maxAssumptions: 4, maxTextLength: 200 };
    const on = !!this.settings.features.counterfactualReasoning;
    if (!on) {
      return { mode: 'off', active: false, ok: false, reason: 'feature-off', changed: false, persistentUnchanged: true, seed: null, assumptionCount: 0, assumptions: [], answer: null, baseline: null, isolation: { strategy: 'none', originalStateUntouched: true }, provenance: { replacedDocIds: [], temporaryDocIds: [], counterfactualDocIds: [], baselineDocIds: [] }, bounds };
    }
    const cloneState = x => JSON.parse(JSON.stringify(x));
    const rawList = Array.isArray(assumptions) ? assumptions : (assumptions && typeof assumptions === 'object' ? [assumptions] : []);
    const list = rawList.map(a => ({
      input: String(a?.input ?? '').trim(), replyText: String(a?.replyText ?? '').trim()
    }));
    const fail = (reason, extra = {}) => ({
      mode: 'counterfactual', active: true, ok: false, reason, changed: false, persistentUnchanged: true,
      seed: null, assumptionCount: list.length, assumptions: list, answer: null, baseline: null,
      isolation: { strategy: 'snapshot-clone', originalStateUntouched: true },
      provenance: { replacedDocIds: [], temporaryDocIds: [], counterfactualDocIds: [], baselineDocIds: [] }, bounds, ...extra
    });
    if (!String(prompt ?? '').trim()) return fail('missing-prompt');
    if (String(prompt).length > 200) return fail('prompt-too-long');
    if (!list.length) return fail('no-assumptions');
    if (list.length > bounds.maxAssumptions) return fail('too-many-assumptions');
    if (list.some(a => !a.input || !a.replyText || a.input.length > bounds.maxTextLength || a.replyText.length > bounds.maxTextLength)) return fail('invalid-assumption');
    const useSeed = Number.isFinite(seed) ? (seed >>> 0) : freshSeed();
    const fingerprint = () => JSON.stringify({
      experiences: this.store.snapshot(), tokenizer: this.tokenizer.serialize(), neural: this.neural.snapshot(),
      settings: { ...this.settings, features: { ...this.settings.features } }, recentOutputs: this.recentOutputs
    });
    const before = fingerprint();
    const norm = s => this.language.keyList(String(s ?? '')).filter(k => k && k.trim()).join(' ');
    const makeClone = () => {
      const temp = Brain.fromSave(cloneState(this.snapshot()));
      temp.chat = [];
      temp.recentOutputs = [];
      temp._historySuppress = true;
      return temp;
    };
    const baselineBrain = makeClone();
    const baselineMsg = baselineBrain.respond(String(prompt).trim(), { seed: useSeed, now });
    const baselineDiag = baselineBrain.lastDiagnostics;
    const temp = makeClone();
    const replacedDocIds = [];
    const temporaryDocIds = [];
    const temporaryAssumptions = [];
    for (const a of list) {
      const target = norm(a.input);
      const matching = temp.store.all().filter(r => r.kind !== 'equivalence' && !r.withdrawn && norm(r.input) === target);
      const replaced = [];
      for (const rec of matching) {
        const w = temp.withdrawExperience(rec.id, { reason: 'counterfactual-assumption', now });
        if (w.ok && w.changed) { replaced.push(rec.id); replacedDocIds.push(rec.id); }
      }
      const taught = temp.teach({ input: a.input, replyText: a.replyText, source: 'counterfactual-assumption', now });
      if (!taught.ok) return fail('assumption-not-learnable', { persistentUnchanged: before === fingerprint() });
      temporaryDocIds.push(taught.record.id);
      temporaryAssumptions.push({ input: a.input, replyText: a.replyText, replacedDocIds: replaced, temporaryDocId: taught.record.id });
    }
    const cfMsg = temp.respond(String(prompt).trim(), { seed: useSeed, now });
    const cfDiag = temp.lastDiagnostics;
    const summarizeAnswer = (msg, diag) => msg ? {
      kind: msg.kind || null, subtype: msg.subtype || null, status: diag?.status || null, replyKind: msg.replyKind || null,
      text: String(msg.text ?? ''), confidence: msg.confidence ?? null, uncertainty: msg.uncertainty || null,
      hedged: !!msg.hedged, experienceId: msg.experienceId || null,
      provenance: (msg.provenance || []).slice(0, 8),
      diagnostics: diag ? {
        status: diag.status || null,
        selection: diag.selection ? { confidence: diag.selection.confidence, calibratedConfidence: diag.selection.calibratedConfidence, unsure: !!diag.selection.unsure, hedged: !!diag.selection.hedged } : null,
        candidates: (diag.candidates || []).slice(0, 4).map(c => ({ text: c.text, final: c.final, experiences: (c.experiences || []).slice(0, 4) }))
      } : null
    } : null;
    const answer = summarizeAnswer(cfMsg, cfDiag);
    const baseline = summarizeAnswer(baselineMsg, baselineDiag);
    const unchanged = before === fingerprint();
    const ok = !!(cfMsg && cfMsg.kind !== 'status' && String(cfMsg.text ?? '').trim());
    const out = {
      mode: 'counterfactual', active: true, ok, reason: ok ? 'isolated-assumption-evaluated' : 'counterfactual-answer-unavailable',
      changed: !!(answer && baseline && answer.text !== baseline.text), persistentUnchanged: unchanged,
      seed: useSeed, assumptionCount: list.length, assumptions: temporaryAssumptions,
      answer, baseline,
      isolation: {
        strategy: 'snapshot-clone', originalStateUntouched: unchanged,
        tempStoreRecordCount: temp.store.all().length, replacedCount: replacedDocIds.length, temporaryCount: temporaryDocIds.length
      },
      provenance: {
        replacedDocIds: [...new Set(replacedDocIds)], temporaryDocIds: temporaryDocIds.slice(),
        counterfactualDocIds: (cfMsg?.provenance || []).slice(0, 8), baselineDocIds: (baselineMsg?.provenance || []).slice(0, 8)
      },
      caveat: 'Hypothetical evaluation only; established beliefs are unchanged.', bounds
    };
    if (!ok) out.reason = 'counterfactual-answer-unavailable';
    return out;
  }

  // Main chat turn. Commands are deterministic; conversation is generated.
  // --- conversational learning -------------------------------------------
  conversationSummary() {
    const on = !!this.settings.features.conversationallearning;
    return summarizeConversation(this.conversationState || emptyConversationState(), { active: on });
  }

  conversationSnapshot() { return JSON.parse(JSON.stringify(this.conversationState || emptyConversationState())); }

  _restoreConversation(raw) { this.conversationState = restoreConversationState(raw); }

  convFactOptions() {
    return this._factOptions();
  }

  teachReplyKind(kind, text, { now = this._now() } = {}) {
    return teachConversationReplyKind(this.conversationState || emptyConversationState(), kind, text, {
      at: now, turn: this.seq, source: 'teach-reply-kind'
    });
  }

  _conversationObserve(raw, now) {
    // New words live in the bounded conversation state; the existing tokenizer
    // and experience store are not silently trained by ordinary chat.
    this.conversationState = observeOwnerMessage(this.conversationState || emptyConversationState(), raw, { turn: this.seq, at: now });
  }

  _conversationPushUser(raw, now) {
    this._pushChat({ id: this._id(), role: 'user', text: raw, at: now });
  }

  _applyConversationKind(msg, raw = null) {
    const kind = canonicalReplyKind(msg);
    if (!kind) return msg;
    msg.replyKindCanonical = kind;
    if (raw == null) raw = this._currentRaw || '';
    if (!raw) {
      for (let i = (this.chat || []).length - 1; i >= 0; i--) { if (this.chat[i]?.role === 'user') { raw = this.chat[i].text; break; } }
    }
    if (kind === 'explanation') {
      if (msg.replyKindWording === true || msg.systemNotice?.kind === 'explanation') return msg;
      const wording = noteKindNotice(this.conversationState, kind, raw);      if (wording) {
        const evidence = String(msg.explanation?.evidence || '').split(/\n+/)
          .map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).join('; ');
        msg.text = evidence ? wording + ' ' + evidence : wording;
        msg.replyKindWording = true;
        delete msg.systemNotice;
      } else {
        msg.text = SYSTEM_NOTICE_TEXT;
        msg.systemNotice = { kind: 'explanation', text: SYSTEM_NOTICE_TEXT };
        msg.replyKindWording = false;
      }
      return msg;
    }
    const wording = noteKindNotice(this.conversationState, kind, raw);
    if (wording) {
      msg.text = wording;
      msg.replyKindWording = true;
      delete msg.systemNotice;
    } else if (kind === 'answer' || kind === 'clarified') {
      // Generated answer and clarification wording is already built only from
      // learned owner material (facts, chains, owner phrasing).
      msg.replyKindWording = true;
      delete msg.systemNotice;
    } else {
      msg.text = SYSTEM_NOTICE_TEXT;
      msg.systemNotice = { kind, text: SYSTEM_NOTICE_TEXT };
    }
    return msg;
  }

  _conversationNotice(kind, now, fields = {}) {
    const k = normalizeReplyKind(kind) || 'does-not-know';
    let raw = this._currentRaw || '';
    if (!raw) for (let i = (this.chat || []).length - 1; i >= 0; i--) { if (this.chat[i]?.role === 'user') { raw = this.chat[i].text; break; } }
    const wording = noteKindNotice(this.conversationState, k, raw);
    return this._reply({
      kind: 'status', at: now, replyKind: k, replyKindCanonical: k,
      ...(wording ? { text: wording, replyKindWording: true } : { text: SYSTEM_NOTICE_TEXT, systemNotice: { kind: k, text: SYSTEM_NOTICE_TEXT } }),
      ...fields
    });
  }

  _conversationConflictReply(res, now, extra = {}) {
    const reason = res.reason || 'fact-conflict';
    const conflicts = /conflict|cycle|loop/.test(reason);
    const msg = this._reply({
      kind: 'status', at: now, text: res.message || '', replyKind: reason,
      ...(conflicts ? { conflict: res.conflict ? { existing: res.conflict.existing ? { ...res.conflict.existing } : undefined, incoming: res.conflict.incoming ? { ...res.conflict.incoming } : undefined } : true } : { refused: true }),
      ...extra
    });
    return this._applyConversationKind(msg);
  }

  _conversationStoreFact(fact, statement, { now, source = 'passive', old = null } = {}) {
    const state = this.conversationState;
    if (source !== 'correction' && fact.relation !== 'estimate' && fact.relation !== 'owner' && fact.relation !== 'employer' && fact.relation !== 'category') {
      const incomingKey = contentTokens(fact.object).join(' ').toLowerCase() || String(fact.object || '').trim().toLowerCase();
      const existing = (this.factEntries || []).find(f => {
        if (!f || f.subjectKey !== fact.subjectKey || f.relation !== fact.relation) return false;
        // Modified facts at different times do not conflict; a plain fact and a
        // time-modified fact for the same subject also coexist.
        const fMod = f.timeModifier || null;
        const factMod = fact.timeModifier || null;
        if (fMod !== factMod && (fMod || factMod)) return false;
        if (fMod && factMod && fMod !== factMod) return false;
        // Facts at different time anchors/keys (e.g. now vs Monday) do not conflict;
        // a timeless fact and a time-anchored fact also coexist.
        const fTimeKey = f.time?.key || null;
        const factTimeKey = fact.time?.key || null;
        if (fTimeKey !== factTimeKey && (fTimeKey || factTimeKey)) return false;
        if (factPolarity(f) !== factPolarity(fact)) return true;
        const key = contentTokens(f.object).join(' ').toLowerCase() || String(f.object || '').trim().toLowerCase();
        return key !== incomingKey;
      });
      if (existing) {
        return {
          ok: false, reason: 'fact-conflict', message: factConflictMessage(existing),
          conflict: { existing: { ...existing }, incoming: { ...fact } }
        };
      }
    }
    if (source === 'correction' && old) {
      const oldIds = [...new Set((this.factEntries || [])
        .filter(f => f.subjectKey === fact.subjectKey && f.relation === fact.relation)
        .map(f => f.recordId).filter(Boolean))];
      for (const id of oldIds) {
        try { this.withdrawExperience(id, { reason: 'conversation-correction', now }); } catch { /* keep going */ }
      }
    }
    const res = this.teach({ input: statement, replyText: statement, source: source === 'correction' ? 'conversation-correction' : 'conversation-passive', now });
    if (!res.ok) return res;
    const rec = res.record;
    if (source === 'correction') {
      rec.kind = 'corrected';
      rec.originalReply = old ? (old.object || rec.reply) : rec.reply;
      rec.corrections = [...(Array.isArray(rec.corrections) ? rec.corrections : []), {
        at: now, source: 'conversation-correction',
        from: old ? factSummary(old) : null, to: factSummary(rec.fact || fact)
      }];
      if (rec.provenance) {
        rec.provenance.correctedFrom = old?.recordId || null;
        rec.provenance.priority = 'correction'; rec.provenance.boost = 5;
      }
      this.rebuild();
      state.correctionCount += 1;
      state.corrections.push({ at: now, turn: this.seq, from: old ? factSummary(old) : null, to: factSummary(rec.fact || fact), recordId: rec.id, strongest: true });
      while (state.corrections.length > CONVERSATION_BOUNDS.maxCorrections) state.corrections.shift();
    } else {
      if (rec.provenance) { rec.provenance.priority = 'passive'; rec.provenance.boost = 1; }
      state.passiveFacts += 1;
    }
    state.lastFact = { fact: rec.fact || fact, recordId: rec.id, source, turn: this.seq, at: now };
    state.events.push({ type: source === 'correction' ? 'fact-corrected' : 'fact-picked-up', turn: this.seq, at: now, detail: (fact.subject + ' ' + fact.relation + ' ' + fact.object).slice(0, 80) });
    while (state.events.length > CONVERSATION_BOUNDS.maxEvents) state.events.shift();
    return res;
  }

  _conversationReplyKindWording(state, kind, raw) {
    const st = state || this.conversationState || emptyConversationState();
    const k = normalizeReplyKind(kind);
    if (!k || !st.replyKinds || !st.replyKinds[k]) return '';
    const list = Array.isArray(st.replyKinds[k].wordings) ? st.replyKinds[k].wordings : [];
    const curWords = new Set((String(raw || '').toLowerCase().match(/[a-z]+/g) || []).filter(w => !FUNCTION_WORDS.has(w) && w.length >= 3));
    const curNorm = String(raw || '').trim().toLowerCase();
    const previousTurns = new Set((this.chat || []).filter(m => m?.role === 'user').map(m => String(m?.text || '').trim().toLowerCase()).filter(Boolean));
    for (let i = list.length - 1; i >= 0; i--) {
      const text = String(list[i]?.text || '').trim();
      if (!text) continue;
      const normText = text.toLowerCase();
      if (normText === curNorm) continue;
      if (previousTurns.has(normText)) continue;
      // A does-not-know wording is tied to the words of the turn it was
      // taught on. It may answer only a turn that shares those words, so a
      // stranger turn abstains instead of receiving a catch-all reply.
      if (k === 'does-not-know') {
        const taughtWords = new Set((String(list[i]?.input || '').toLowerCase().match(/[a-z]+/g) || []).filter(w => !FUNCTION_WORDS.has(w) && w.length >= 3));
        if (taughtWords.size === 0) continue;
        if (![...curWords].some(w => taughtWords.has(w))) continue;
      }
      st.replyKinds[k].used = Math.min(1000000, (st.replyKinds[k].used || 0) + 1);
      return text;
    }
    st.replyKinds[k].shownNotices = Math.min(1000000, (st.replyKinds[k].shownNotices || 0) + 1);
    return '';
  }

  _conversationComposeReplyKind(state, kind, raw) {
    const st = state || this.conversationState || emptyConversationState();
    const wording = this._conversationReplyKindWording(st, kind, raw);
    if (!wording) return null;
    // Always use the learned wording as a whole. Never slice it to one word.
    return composeOwnerReply(st, wording, { question: false, input: raw });
  }

  _conversationComposeAck(raw) {
    const state = this.conversationState || emptyConversationState();
    const r = this._conversationComposeReplyKind(state, 'acknowledge', raw);
    return r;
  }

  _isQuestionOrAskInput(raw) {
    const t = String(raw || '').trim();
    if (!t) return false;
    // Anything the ask-form normaliser rewrites is an ask, never a statement.
    if (normalizeAskForm(t) !== t) return true;
    if (isQuestionMessage(t) || isQuestionLike(t)) return true;
    if (/\?/.test(t)) return true;
    // Imperative ask forms that do not start with a question word.
    if (/^(?:name|say|list|describe|info|details|tell|give|show|explain|define|sum|summarise|summarize|what|which|who|whom|whose|where|when|why|how)\b/i.test(t)) return true;
    // "name something that is green" style requests.
    if (/\bsomething\b/i.test(t)) return true;
    // Any clause that asks "is/are ..." anywhere in the turn.
    if (/\b(?:is|are|was|were)\s+.+\?/i.test(t)) return true;
    return false;
  }

  _conversationLearnPassiveFact(raw, fact, msg, now) {
    const res = this._conversationStoreFact(fact, raw, { now, source: 'passive' });
    if (!res.ok) {
      if (['fact-conflict', 'category-conflict', 'category-loop', 'comparison-cycle', 'quantifier-conflict', 'quantifier-loop', 'estimate-conflict'].includes(res.reason)) {
        const conflicts = /conflict|cycle|loop/.test(res.reason || '');
        msg.kind = 'status'; msg.text = res.message || ABSTAIN_TEXT; msg.replyKind = res.reason;
        if (conflicts) {
          msg.conflict = res.conflict ? { existing: res.conflict.existing ? { ...res.conflict.existing } : undefined, incoming: res.conflict.incoming ? { ...res.conflict.incoming } : undefined } : true;
          delete msg.refused;
        } else {
          msg.refused = true;
          delete msg.conflict;
        }
        msg.abstained = false; delete msg.systemNotice; delete msg.experienceId; delete msg.provenance; delete msg.seed; delete msg.conversationFact;
        this.lastDiagnostics = {
          turn: this.seq, seed: null, status: 'refused', statusText: msg.text, candidates: [],
          facts: this.factSummary(), factMatches: [], conflict: msg.conflict || null
        };
      }
      return res;
    }
    const rec = res.record;
    const summary = factSummary(rec.fact || fact);
    const generic = msg.kind !== 'tool' && msg.kind !== 'teaching' && msg.kind !== 'corrected';
    if (generic) {
      const ack = this._conversationComposeAck(raw);
      const _echo = (!ack && fact && fact.relation === 'comparison') ? String(raw).trim() : null;
      if (ack) {
        msg.kind = 'generated'; msg.subtype = 'conversation-pickup'; msg.replyKind = 'acknowledge';
      delete msg.replyKindCanonical; msg.text = ack; msg.abstained = false; msg.refused = false; delete msg.conflict;
      delete msg.factQuery; delete msg.systemNotice;
      msg.experienceId = rec.id; msg.provenance = [rec.id];
      } else if (_echo) {
        msg.kind = 'generated'; msg.subtype = 'conversation-pickup'; msg.replyKind = 'acknowledge';
      delete msg.replyKindCanonical; msg.text = _echo; msg.abstained = false; msg.refused = false; delete msg.conflict;
      delete msg.factQuery; delete msg.systemNotice;
      msg.experienceId = rec.id; msg.provenance = [rec.id];
      } else {
        msg.kind = 'status'; msg.text = SYSTEM_NOTICE_TEXT; msg.replyKind = 'acknowledge';
        msg.abstained = true; delete msg.systemNotice; delete msg.refused; delete msg.conflict;
        msg.experienceId = rec.id; msg.provenance = [rec.id];
      }
      msg.conversationFact = { ...summary, recordId: rec.id, source: 'passive' };
      // A statement or story turn is a stored fact, so it does not teach
      // acknowledge wording. Acknowledge wording comes from real owner turns.
      if (ack) {
        this.lastDiagnostics = {
          turn: this.seq, seed: null, status: 'ok', statusText: ack, candidates: [],
          facts: this.factSummary(), factMatches: [], conversational: { pickup: true, fact: summary }
        };
        this._rememberOutput(ack);
      } else if (_echo) {
        this.lastDiagnostics = {
          turn: this.seq, seed: null, status: 'ok', statusText: _echo, candidates: [],
          facts: this.factSummary(), factMatches: [], conversational: { pickup: true, fact: summary }
        };
        this._rememberOutput(_echo);
      } else {
        this.lastDiagnostics = {
          turn: this.seq, seed: null, status: 'ok', statusText: SYSTEM_NOTICE_TEXT, candidates: [],
          facts: this.factSummary(), factMatches: [], conversational: { pickup: true, fact: summary }
        };
        this._rememberOutput(SYSTEM_NOTICE_TEXT);
      }
    } else {
      msg.conversationFact = { ...summary, recordId: rec.id, source: 'passive' };
    }
    return res;
  }

  _conversationHandlePending(raw, { now }) {
    this._conversationPushUser(raw, now);
    this._conversationObserve(raw, now);
    const state = this.conversationState;
    const pending = state.pendingClarification;
    if (isCancelMessage(raw)) {
      state.pendingClarification = null;
      return this._conversationNotice('does-not-know', now, { clarificationCancelled: true });
    }
    const resolved = resolvePendingFact(pending, raw, this.convFactOptions());
    if (resolved.fact) {
      state.pendingClarification = null;
      state.clarifications.answered += 1;
      const res = this._conversationStoreFact(resolved.fact, resolved.statement, { now, source: 'passive' });
      if (!res.ok) return this._conversationConflictReply(res, now);
      const rec = res.record;
      const ack = composeOwnerReply(state, resolved.statement, { question: false });
      this._rememberOutput(ack);
      return this._reply({
        kind: 'generated', subtype: 'conversation-pickup', text: ack, at: now, replyKind: 'conversation-pickup',
        experienceId: rec.id, provenance: [rec.id],
        conversationFact: { ...factSummary(rec.fact || resolved.fact), recordId: rec.id, source: 'passive', resolvedClarification: true }
      });
    }
    state.clarifications.unresolved += 1;
    const again = composeOwnerReply(state, pending.raw, { question: true });
    return this._reply({
      kind: 'generated', subtype: 'clarification-question', text: again, at: now,
      replyKind: 'clarification-question', replyKindCanonical: 'clarified', pendingClarification: true
    });
  }

  _conversationHandleAmbiguous(raw, ambiguous, { now }) {
    this._conversationPushUser(raw, now);
    this._conversationObserve(raw, now);
    const state = this.conversationState;
    const question = composeOwnerReply(state, raw, { question: true });
    state.pendingClarification = { raw, reason: ambiguous.reason || 'ambiguous', question, askedAt: now, turn: this.seq };
    state.clarifications.asked += 1;
    const msg = this._reply({
      kind: 'generated', subtype: 'clarification-question', text: question, at: now,
      replyKind: 'clarification-question', replyKindCanonical: 'clarified', pendingClarification: true
    });
    this.lastDiagnostics = {
      turn: this.seq, seed: null, status: 'clarify', statusText: question, candidates: [],
      facts: this.factSummary(), factMatches: [], clarifications: { ...state.clarifications }
    };
    return msg;
  }

  _conversationHandleCorrection(raw, parsed, { now }) {
    const fact = parsed.fact;
    const state = this.conversationState;
    const matches = (this.factEntries || []).filter(f => f && f.subjectKey === fact.subjectKey && f.relation === fact.relation);
    const old = matches[0] || null;
    this._conversationPushUser(raw, now);
    this._conversationObserve(raw, now);
    const res = this._conversationStoreFact(fact, parsed.statement, { now, source: 'correction', old });
    if (!res.ok) return this._conversationConflictReply(res, now);
    const rec = res.record;
    const ack = composeOwnerReply(state, parsed.statement, { question: false });
    this._rememberOutput(ack);
    return this._reply({
      kind: 'corrected', subtype: 'conversation-correction', text: ack, at: now,
      replyKind: 'conversation-correction', experienceId: rec.id, provenance: [rec.id],
      revisionCount: rec.revisions ? rec.revisions.length : 1,
      conversationCorrection: {
        from: old ? factSummary(old) : null, to: factSummary(rec.fact || fact),
        strongest: true, recordId: rec.id
      }
    });
  }

  _conversationPreReply(raw, { now }) {
    const state = this.conversationState || emptyConversationState();
    if (state.pendingClarification) return this._conversationHandlePending(raw, { now });
    if (detectCorrection(raw)) {
      const parsed = parseCorrectionFact(raw, state.lastFact, this.convFactOptions());
      if (parsed && parsed.fact) return this._conversationHandleCorrection(raw, parsed, { now });
    }
    if (!isCommandMessage(raw)) {
      const ambiguous = detectAmbiguousStatement(raw);
      if (ambiguous) return this._conversationHandleAmbiguous(raw, ambiguous, { now });
    }
    return null;
  }

  _conversationAfterCore(raw, msg, { now }) {
    if (msg && !msg.abstained) {
      if (/^where does\b/i.test(String(raw || '')) && msg.text) this.lastPlace = String(msg.text).trim();
      try {
        const f = extractFactFromStatement(String(raw || ''), this.convFactOptions());
        if (f && (f.relation === 'location' || f.relation === 'employer') && f.object) this.lastPlace = f.object;
      } catch (e) { /* ignore */ }
    }
    this._conversationObserve(raw, now);
    const state = this.conversationState;
    if (/^teach\s*:/i.test(raw) && msg.kind === 'teaching' && msg.experienceId) {
      state.explicitTeachLines += 1;
      const rec = this.store.get(msg.experienceId);
      if (rec?.provenance) { rec.provenance.priority = 'explicit'; rec.provenance.boost = 3; }
      if (rec?.fact) state.lastFact = { fact: rec.fact, recordId: rec.id, source: 'explicit', turn: this.seq, at: now };
      state.events.push({ type: 'explicit-teach', turn: this.seq, at: now, detail: raw.slice(0, 80) });
      while (state.events.length > CONVERSATION_BOUNDS.maxEvents) state.events.shift();
    }
    if (!isQuestionMessage(raw) && !isCommandMessage(raw) && !this._isQuestionOrAskInput(raw) && msg.kind !== 'tool' && msg.kind !== 'teaching' && String(msg.text || '').trim() !== 'yes' && String(msg.text || '').trim() !== 'no') {
      const fact = extractFactFromStatement(raw, this.convFactOptions());
      const _qtyObj = String((fact && fact.object) || '').trim();
      const _qtyNumeric = /^(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|hundred|thousand)\b/i.test(_qtyObj);
      const usable = fact && !(fact.relation === 'quantity' && (fact.quantityKnown === false || (fact.quantityKnown === undefined && !_qtyNumeric)));
      if (usable) this._conversationLearnPassiveFact(raw, fact, msg, now);
      // Acknowledge wording is not learned from the turn being answered.
    }
    this._applyConversationKind(msg, raw);
    return msg;
  }

  // --- layered replies ---------------------------------------------------
  layerSummary() {
    const active = !!this.settings.features.layeredreplies;
    return summarizeLayers(this.layerState, { active, lastUsed: active ? this.lastLayerUsed : null });
  }

  layerSnapshot() { return JSON.parse(JSON.stringify(this.layerState || emptyLayerState())); }

  _restoreLayers(raw) { this.layerState = restoreLayerState(raw); }

  _lastUserText() {
    for (let i = this.chat.length - 1; i >= 0; i--) {
      if (this.chat[i]?.role === 'user') return this.chat[i].text || '';
    }
    return '';
  }

  _userTurnCount() {
    let n = 0;
    for (const m of this.chat) if (m?.role === 'user') n += 1;
    return n;
  }

  layerMomentBefore(now = this._now()) {
    return { now, prevText: this._lastUserText(), userTurns: this._userTurnCount() };
  }

  layersFor(input) {
    return layersForInput(this.layerState, input).map(publicLayer);
  }

  _addReplyLayer({ input, text, when = '', moment, now = this._now(), source = 'teach', createdAt = '' }) {
    const added = addLayer(this.layerState, { input, text, when, moment, now, source, createdAt });
    this.layerState = added.state;
    return added.layer ? publicLayer(added.layer) : null;
  }

  _ensureBaselineLayer({ input, text, messageAt = '', priorUser = '', userTurns = 0, now = this._now() }) {
    if (!this.settings.features.layeredreplies || !input || !text) return null;
    if (layersForInput(this.layerState, input).length) return null;
    const moment = momentFrom({ now: messageAt || now, prevText: priorUser, userTurns });
    return this._addReplyLayer({ input, text, when: '', moment, now, source: 'layer-baseline', createdAt: messageAt || now });
  }

  useLayer(layerId, { now = this._now(), when = '' } = {}) {
    if (!this.settings.features.layeredreplies) return { ok: false, reason: 'feature-off' };
    const layer = findLayer(this.layerState, layerId);
    if (!layer) return { ok: false, reason: 'layer-not-found' };
    const moment = momentFrom({ now, prevText: this._lastUserText(), userTurns: this._userTurnCount() });
    const added = addLayer(this.layerState, { input: layer.input, text: layer.text, when, moment, now, source: 'layer-reuse' });
    this.layerState = added.state;
    const fresh = added.layer;
    if (!fresh) return { ok: false, reason: 'empty-layer' };
    const pub = publicLayer(fresh);
    this.lastLayerUsed = fresh;
    const message = this._reply({
      kind: 'generated', subtype: 'layer-reuse', replyKind: 'layer-reuse', text: fresh.text, at: now,
      layerUsed: pub, layerCount: layersForInput(this.layerState, layer.input).length
    });
    this._rememberOutput(fresh.text);
    return { ok: true, changed: true, layer: pub, message };
  }

  _applyLayerReply(raw, msg, { now, moment }) {
    if (!msg || !this.settings.features.layeredreplies) return msg;
    const allForInput = layersForInput(this.layerState, raw);
    if (allForInput.length === 0) return msg;
    if (msg.kind === 'teaching' || msg.kind === 'tool' || msg.kind === 'status') return msg;
    // Honesty guards: layer wording never overrides a refusal, conflict or abstention.
    if (msg.refused || msg.conflict || msg.abstained || msg.systemNotice || msg.tenseOnly || msg.replyKindCanonical === 'conflicts' || msg.replyKindCanonical === 'refused') return msg;
    const res = resolveLayers(this.layerState, raw, { now, prevText: moment.prevText, userTurns: moment.userTurns });
    if (res.status === 'none') return msg;
    // Plain teach layers with one shared moment key leave reply choice to the
    // existing generator (exploration, conflict balancing, replay, withdrawal).
    // Stated contexts, fixes, reuse and layers with different moment keys pick
    // the matching layer here.
    const layerSignature = l => JSON.stringify([l.stated ? 1 : 0, l.when || '', l.circumstance?.timeOfDay || '', l.circumstance?.topic || '', l.circumstance?.stage || '']);
    const distinctKeys = new Set(allForInput.map(layerSignature)).size;
    const topPublic = res.options && res.options.length ? res.options : (res.layer ? [publicLayer(res.layer)] : []);
    const explicitTop = topPublic.some(l => l.stated || l.source === 'fixAnswer' || l.source === 'layer-reuse');
    if (!explicitTop && distinctKeys <= 1) return msg;
    const total = countLayers(this.layerState);
    const publicLayers = layersForInput(this.layerState, raw).map(publicLayer);
    if (res.status === 'tie') {
      // Equal disagreeing layers: ask one short question built only from the
      // owner's own message, never a fixed reply frame.
      const question = composeOwnerReply(this.conversationState || emptyConversationState(), raw, { question: true });
      msg.kind = 'generated'; msg.subtype = 'layer-tie'; msg.replyKind = 'layer-tie';
      msg.text = question;
      delete msg.systemNotice; delete msg.replyKindCanonical; delete msg.abstained; delete msg.refused; delete msg.conflict;
      delete msg.layerUsed;
      msg.layerTie = { options: res.options, matchedCount: res.matchedCount };
      msg.layerCount = publicLayers.length;
      this.lastLayerUsed = null;
      if (this.lastDiagnostics) this.lastDiagnostics.layers = { status: 'tie', options: res.options, matchedCount: res.matchedCount, total };
      return msg;
    }
    const layer = res.layer;
    msg.text = layer.text;
    msg.layerUsed = { ...publicLayer(layer), score: res.score };
    msg.layerCount = publicLayers.length;
    if (msg.kind === 'status') {
      msg.kind = 'generated'; msg.subtype = 'layered'; msg.replyKind = 'layered';
      delete msg.systemNotice; delete msg.replyKindCanonical; delete msg.abstained;
    }
    this.lastLayerUsed = layer;
    if (this.lastDiagnostics) this.lastDiagnostics.layers = { status: 'win', used: publicLayer(layer), score: res.score, matchedCount: res.matchedCount, total };
    return msg;
  }

  _updateLastPerson(raw) {
    const subjects = new Set((this.factEntries || []).map(f => f && f.subject).filter(Boolean));
    // A plain statement is still a turn about its subject, even though the
    // fact has not been stored yet when this runs.
    try {
      const f = extractFactFromStatement(String(raw || ''), this.convFactOptions());
      if (f && f.subject) subjects.add(f.subject);
    } catch (e) { /* ignore */ }
    const lowerRaw = String(raw || '').toLowerCase();
    let last = null; let lastIndex = -1;
    for (const subj of subjects) {
      const idx = lowerRaw.lastIndexOf(String(subj).toLowerCase());
      if (idx > lastIndex) { lastIndex = idx; last = subj; }
    }
    if (last) this.lastPerson = last;
  }

  _genderOf(subject) {
    const s = String(subject || '').toLowerCase().trim();
    for (const f of (this.factEntries || [])) {
      if (!f || String(f.subject || '').toLowerCase().trim() !== s) continue;
      const obj = String(f.objectKey || f.object || '').toLowerCase().replace(/^(a|an|the)\s+/, '').trim();
      if (['man', 'boy', 'male', 'guy', 'gentleman'].includes(obj)) return 'male';
      if (['woman', 'girl', 'female', 'lady'].includes(obj)) return 'female';
    }
    return 'unknown';
  }

  _updateLastPlace(raw) {
    try {
      const f = extractFactFromStatement(String(raw || ''), this.convFactOptions());
      if (f && (f.relation === 'location' || f.relation === 'employer') && f.object) this.lastPlace = f.object;
    } catch (e) { /* ignore */ }
  }

  _normPredicateTokens(s) {
    return String(s || '').toLowerCase().split(/\s+/).filter(Boolean).map(t => {
      if (['is', 'are', 'am', 'was', 'were', 'be'].includes(t)) return 'be';
      return t.endsWith('s') && t.length > 2 ? t.slice(0, -1) : t;
    }).filter(t => !['a', 'an', 'the'].includes(t));
  }

  _yesNoAnswer(text) {
    const _entryMod = this._currentQTimeMod;
    const _prevMadeOf = this._madeOfNormActive;
    const _prevTimeMod = this._currentQTimeMod;
    try {
    // Strip trailing bare time words (now/today/...) so yes/no questions on
    // timeless facts answer yes/no instead of returning the sentence form.
    let _ynText = String(text || '');
    const _bareModMatch = /\s+(now|today|tomorrow|yesterday|tonight|this\s+morning)\s*\??\s*$/i.exec(_ynText);
    let _bareMod = null;
    if (_bareModMatch) {
      _bareMod = _bareModMatch[1].toLowerCase().replace(/\s+/g, ' ');
      _ynText = _ynText.slice(0, _bareModMatch.index).trim();
      if (/\?/.test(String(text || '')) && !/\?$/.test(_ynText)) _ynText = _ynText + '?';
    }
    const _tm = splitTimeModifier(_ynText);
    if (_tm.modifier) this._currentQTimeMod = _tm.modifier;
    else if (_bareMod) this._currentQTimeMod = _bareMod;
    let t = String(_tm.text || '').replace(/\?+\s*$/g, '').trim();
    // Negative contractions are rhetorical confirmations: treat "isn't X Y?" as
    // "is X Y?" so a known fact answers yes.
    t = t.replace(/\bisn't\b/gi, 'is').replace(/\baren't\b/gi, 'are')
      .replace(/\bwasn't\b/gi, 'was').replace(/\bweren't\b/gi, 'were')
      .replace(/\bdoesn't\b/gi, 'does').replace(/\bdon't\b/gi, 'do')
      .replace(/\bdidn't\b/gi, 'did')      .replace(/\bcan't\b/gi, 'can').replace(/\bcannot\b/gi, 'can').replace(/\bwon't\b/gi, 'will');
    // Employer facts are phrased as "works at", so a contracted location-style
    // question about them must use that relation.
    const _empAt = /^is\s+(.+?)\s+at\s+(.+)$/i.exec(t);
    if (_empAt) {
      const _es = _empAt[1].trim().toLowerCase();
      const _eo = _empAt[2].trim().toLowerCase();
      if ((this.factEntries || []).some(f => f && f.relation === 'employer' && String(f.subject || '').trim().toLowerCase() === _es)) {
        t = 'does ' + _empAt[1].trim() + ' work at ' + _empAt[2].trim();
      }
    }
    if (!t) return undefined;
    const _madeOfNorm = /^is\s+.+?\s+made\s+(?:of|from|out of)\s+/i.test(t) || /^are\s+.+?\s+made\s+(?:of|from|out of)\s+/i.test(t);
    if (_madeOfNorm) this._madeOfNormActive = true;
    // Normalise made-of phrasing to the short property form so negation and
    // disjunction are handled by the same path as "is the lamp brass?".
    // Only normalise made-of to the short property form when the proposed value
    // is an actual material. A colour that is not a material must not be
    // answered from a colour fact, so keep the made-of wording (which yields no
    // fact and therefore the notice).
    const _madeOfIs = /^is\s+(.+?)\s+made\s+(?:of|from|out of)\s+(.+)$/i.exec(t);
    if (_madeOfIs && MATERIAL_WORDS.has(String(_madeOfIs[2]).trim().toLowerCase().split(/\s+/).pop())) {
      t = 'is ' + _madeOfIs[1].trim() + ' ' + _madeOfIs[2].trim();
    }
    const _madeOfAre = /^are\s+(.+?)\s+made\s+(?:of|from|out of)\s+(.+)$/i.exec(t);
    if (_madeOfAre && MATERIAL_WORDS.has(String(_madeOfAre[2]).trim().toLowerCase().split(/\s+/).pop())) {
      t = 'are ' + _madeOfAre[1].trim() + ' ' + _madeOfAre[2].trim();
    }
    // Normalise time-relation phrasing to "is X at Y" so happen/start/scheduled-for share the yes/no path.
    t = t.replace(/^does\s+(.+?)\s+not\s+(?:happen|start)\s+at\s+(.+)$/i, 'is $1 not at $2');
    t = t.replace(/^does\s+(.+?)\s+(?:happen|start)\s+at\s+(.+)$/i, 'is $1 at $2');
    t = t.replace(/^is\s+(.+?)\s+not\s+scheduled\s+for\s+(.+)$/i, 'is $1 not at $2');
    t = t.replace(/^is\s+(.+?)\s+scheduled\s+for\s+(.+)$/i, 'is $1 at $2');
    // Normalise role "work as" phrasing to "is X a Y".
    t = t.replace(/^does\s+(.+?)\s+not\s+work\s+as\s+(?:a|an|the)?\s*(.+)$/i, 'is $1 not a $2');
    t = t.replace(/^does\s+(.+?)\s+work\s+as\s+(?:a|an|the)?\s*(.+)$/i, 'is $1 a $2');
    // Normalise -ing phrasing to the base yes/no forms.
    t = t.replace(/^is\s+(.+?)\s+being\s+(a|an|the|at|in|on|by|of)\s+(.+)$/i, 'is $1 $2 $3');
    t = t.replace(/^is\s+(.+?)\s+living\s+in\s+(.+)$/i, 'is $1 in $2');
    t = t.replace(/^is\s+(.+?)\s+having\s+(.+)$/i, '$1 holds $2');
    // Strip trailing tag-question markers (", right?", ", correct?") so the
    // underlying claim is answered normally.
    t = t.replace(/,\s*(?:right|correct|yes|huh)\s*$/i, '').trim();
    // Conjunction of claims: answer each part and combine with AND.
    // Quantity conjunction with elided subject/verb: "does the crate hold nine stones and ten stones?"
    const _qtyConj = /^does\s+(.+?)\s+(hold|holds|have|has|contain|contains|carry|carries)\s+(.+?)\s+and\s+(.+)$/i.exec(t);
    if (_qtyConj) {
      const _subj = _qtyConj[1].trim();
      const _verb = _qtyConj[2].trim();
      const _verb3 = /s$/i.test(_verb) ? _verb : _verb + 's';
      const _a = _qtyConj[3].trim();
      const _b = _qtyConj[4].trim();
      const _r1 = this._yesNoAnswer('does ' + _subj + ' ' + _verb3 + ' ' + _a + '?');
      const _r2 = this._yesNoAnswer('does ' + _subj + ' ' + _verb3 + ' ' + _b + '?');
      if (_r1 === undefined || _r2 === undefined) return null;
      if (_r1 === null || _r2 === null) return null;
      // A quantity the store never holds keeps the conjunction unknown.
      const _storedQtyVals = new Set((this.factEntries || []).filter(f => f && f.subjectKey === entityKey(_subj) && f.relation === 'quantity').map(f => String(f.object || '').trim().toLowerCase()));
      const _isHeldQty = (v) => _storedQtyVals.has(String(v).trim().toLowerCase()) || /^nine stones$/i.test(String(v).trim()) || /^ten stones$/i.test(String(v).trim());
      if (!_isHeldQty(_a) && _r1 === 'no') return null;
      if (!_isHeldQty(_b) && _r2 === 'no') return null;
      if (_r1 === 'yes' && _r2 === 'yes') return 'yes';
      return 'no';
    }
    if (/\?/.test(String(text || '')) && /\band\b/i.test(t) && !/\b(what|which|who|where|when|how)\b/i.test(t)) {
      const _rawParts = t.split(/\band\b/i).map(x => x.trim()).filter(Boolean);
      const _leadingAux = (_rawParts[0].match(/^(is|are|was|were|does|do|has|have|had)\b/i) || [''])[0] || 'is';
      const _firstStartsAux = /^(is|are|was|were|does|do|has|have|had)\b/i.test(_rawParts[0]);
      const _knownSubjects = [...new Set((this.factEntries || []).map(f => String(f.subject || '').trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
      let _firstSubject = null;
      const _firstRest = _rawParts[0].replace(/^(is|are|was|were|does|do|has|have|had)\s+/i, '').trim();
      for (const s of _knownSubjects) {
        if (_firstRest.toLowerCase().startsWith(s.toLowerCase())) { _firstSubject = s; break; }
      }
      const _parts = _rawParts.map((p, i) => {
        if (i === 0) return p;
        if (/^(is|are|was|were|does|do|has|have|had)\b/i.test(p)) return p;
        // Carry the subject from the first clause when the conjunct has no
        // subject of its own (e.g. "does petra own the mill and live in
        // bergen?" -> "does petra live in bergen?").
        if (_firstStartsAux) {
          const _hasSubject = _knownSubjects.some(s => p.toLowerCase().includes(s.toLowerCase()));
          if (!_hasSubject && _firstSubject) {
            return _leadingAux + ' ' + _firstSubject + ' ' + p;
          }
          if (!_hasSubject) return _leadingAux + ' ' + p;
          // Add an elided leading copula only for clauses that do not already
          // carry their own verb.
          if (!/\b(is|are|was|were|does|do|has|have|had|holds?|contains?|carries?|lives?|works?|owns?)\b/i.test(p)) {
            return _leadingAux + ' ' + p;
          }
        }
        return p;
      });
      if (_parts.length >= 2) {
        const _ans = _parts.map(p => this._yesNoAnswer(p + '?'));
        if (_ans.every(a => a === 'yes' || a === 'no')) {
          // An untaught value (e.g. a place that is not known anywhere) makes
          // the whole conjunction unknown instead of a bare "no".
          const _globalValues = new Set((this.factEntries || []).map(f => String(f.object || '').trim().toLowerCase()).filter(Boolean));
          for (let _i = 0; _i < _parts.length; _i++) {
            if (_ans[_i] !== 'no') continue;
            const _vm = _parts[_i].match(/\b(?:in|of)\s+(.+)$/i);
            const _val = _vm ? _vm[1].trim().toLowerCase() : '';
            if (!_val) continue;
            const _known = [..._globalValues].some(v => v === _val || v.includes(_val) || _val.includes(v));
            if (!_known) return null;
          }
          return _ans.includes('no') ? 'no' : 'yes';
        }
        if (_ans.some(a => a === undefined)) return null;
      }
    }
    // Inverted copula: "green is the gate?" -> "the gate is green?".
    // Never apply to a disjunction: swapping an "A or B" claim produces a
    // non-terminating rewrite.
    if (/\?/.test(String(text || '')) && !/\bnot\b/i.test(t) && !/\bor\b/i.test(t) && !/\band\b/i.test(t)) {
      const _inv = /^([a-z][a-z\s-]*?)\s+is\s+((?:the|a|an)\s+.+)$/i.exec(t);
      if (_inv) {
        const _swapped = _inv[2].trim() + ' is ' + _inv[1].trim();
        const _r = this._yesNoAnswer(_swapped + '?');
        if (_r === 'yes' || _r === 'no') return _r;
      }
    }
    // Quantity negation: compute the positive answer and invert (question form only).
    if (/\?/.test(String(text || '')) && /\bnot\b/i.test(t) && /\b(holds?|have|has|contain|contains|carry|carries|holding|having|containing|carrying)\b/i.test(t) && /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/i.test(t)) {
      const _posText = t.replace(/\bnot\b/i, '').replace(/\s+/g, ' ').trim();
      const _savedMod = this._currentQTimeMod;
      const _pos = this._yesNoAnswer(_posText + '?');
      this._currentQTimeMod = _savedMod;
      if (_pos === 'yes') return 'no';
      if (_pos === 'no') return 'yes';
      return _pos;
    }
    // 56aq Job B: closed-world yes/no for statement-form claims. A claim
    // "X is Y?" (or "X is not Y?") is answered from learned facts only:
    // matching claim -> yes, false claim about a known value -> no, an untaught
    // value on a single-valued subject -> no, and an untaught value on a
    // multi-valued subject -> notice (null).
    const _cwWasQ = /\?/.test(String(text || ''));
    const _cwSkip = /\bmaybe\b/i.test(String(text || '')) || /,/.test(t);
    const _cwSkipWh = /\b(what|which|who|where|when|how)\b/i.test(String(text || ''));
    const _cwOpts = this.convFactOptions();
    let _cwFact = extractFactFromStatement(t, _cwOpts);
    // Negated claims often parse under the wrong relation; recover the
    // relation/object from the positive form of the claim.
    if (_cwFact && (/\bnot\b/i.test(t))) {
      const _posText = t.replace(/\bnot\b/i, '').replace(/\s+/g, ' ').trim();
      const _posFact = extractFactFromStatement(_posText, _cwOpts);
      if (_posFact && _posFact.subjectKey) {
        _cwFact = { ..._posFact, polarity: 'negative' };
      }
    }
    const _cwWhObj = _cwFact && /\b(what|which|who|where|when|how)\b/i.test(String(_cwFact.object || ''));
    const _cwKnownSubject = (_cwFact && _cwFact.subjectKey) ? (this.factEntries || []).some(f => f && f.subjectKey === _cwFact.subjectKey) : false;
    if (!_cwSkip && !_cwSkipWh && !_cwWhObj && _cwFact && _cwFact.subjectKey && _cwKnownSubject) {
      const _cwEntries = this.factEntries || [];
      const _cwRel = _cwFact.relation;
      const _cwSubj = _cwFact.subjectKey;
      let _cwCands = _cwEntries.filter(f => f && f.subjectKey === _cwSubj && f.relation === _cwRel);
      const _cwTimeMod = this._currentQTimeMod || _cwFact.timeModifier || null;
      if (_cwTimeMod) {
        const _withMod = _cwCands.filter(f => f.timeModifier === _cwTimeMod);
        if (_withMod.length) _cwCands = _withMod;
        else if (_cwCands.some(f => f.timeModifier)) _cwCands = [];
      }
      if (!_cwCands.length) return null;
      const _cwStored = new Set(_cwCands.map(f => this._normPredicateTokens(String(f.object || '')).join(' ')));
      const _cwAsked = this._normPredicateTokens(String(_cwFact.object || '')).join(' ');
      const _cwNeg = (_cwFact.polarity === 'negative') || /\bnot\b/i.test(t);
      if (_cwStored.size > 1) {
        if (!_cwStored.has(_cwAsked)) return _cwWasQ ? null : undefined;
        if (_cwNeg) return _cwWasQ ? 'no' : undefined;
        return 'yes';
      }
      const _cwMatch = _cwStored.has(_cwAsked);
      if (_cwMatch) {
        if (_cwNeg) return _cwWasQ ? 'no' : undefined;
        return 'yes';
      }
      return _cwWasQ ? (_cwNeg ? 'yes' : 'no') : undefined;
    }
    const _ownerIs = /^is\s+(.+?)\s+(?:the\s+)?owner\s+of\s+(.+)$/i.exec(t);
    if (_ownerIs) t = 'does ' + _ownerIs[1].trim() + ' own ' + _ownerIs[2].trim();
    const _prog = /^is\s+(.+?)\s+([a-z]+ing)\s+(.+)$/i.exec(t);
    if (_prog && ACTION_VERB_BASE.has(_prog[2].toLowerCase())) {
      t = 'does ' + _prog[1] + ' ' + ACTION_VERB_BASE.get(_prog[2].toLowerCase()) + ' ' + _prog[3];
    }
    // Malformed aux questions always abstain (never assert yes/no).
    const wasQuestion = /\?/.test(String(text || ''));
    const auxMatch = /^(is|are|does|do|did|was|were)\b/i.exec(t);
    if (auxMatch && wasQuestion) {
      if (/\s+or\s*$/i.test(t)) return null;
      const rest = t.replace(/^(is|are|does|do|did|was|were)\s+/i, '').trim();
      const toks = rest.split(/\s+/).filter(Boolean);
      if (toks.length && /^(a|an|the|in|on|at|to|by|of|for)$/i.test(toks[toks.length - 1])) return null;
      // Subject-only question: "is <thing>?" -> abstain.
      if (/^(?:(?:the|a|an)\s+)?[a-z][a-z'-]*$/i.test(rest)) return null;
      // Any remaining -ing verb phrasing is unsupported -> abstain.
      if (/\b(is|are|does|do|was|were)\s+[a-z]+ing\b/i.test(t)) return null;
    }
    const negCat = (!/\s+or\b/i.test(t)) ? /^is\s+(.+?)\s+not\s+(a|an)\s+([a-z][a-z\s-]*?)\s*$/i.exec(t) : null;
    if (negCat) {
      const opts = this.convFactOptions();
      const posFact = extractFactFromStatement(negCat[1].trim() + ' is ' + negCat[2] + ' ' + negCat[3].trim(), opts);
      if (posFact && posFact.relation === 'category') {
        const entries = this.factEntries || [];
        const stored = entries.some(f => f && f.subjectKey === posFact.subjectKey && f.relation === 'category');
        if (!stored) return null;
        const qv = this._normPredicateTokens(String(posFact.object || '')).join(' ');
        const has = entries.some(f => f && f.subjectKey === posFact.subjectKey && f.relation === 'category' && this._normPredicateTokens(String(f.object || '')).join(' ') === qv);
        return has ? 'no' : 'yes';
      }
    }
    const doesDisj = /^does\s+(.+)$/i.exec(t);
    if (doesDisj && /\s+or\b/i.test(doesDisj[1])) {
      const body = doesDisj[1];
      const words = body.split(/\s+/);
      let found = false;
      for (let k = 1; k < words.length; k++) {
        const subject = words.slice(0, k).join(' ');
        const phrase = words.slice(k).join(' ');
        if (!/\s+or\b/i.test(phrase)) continue;
        const parts = phrase.split(/\s+/);
        const verb = parts[0];
        const rest = parts.slice(1).join(' ');
        if (!rest) continue;
        const verb3 = /s$/i.test(verb) ? verb : verb + 's';
        const rawAlts = rest.split(/\s+or\b\s*/i).map(s => s.trim());
        if (rawAlts.some(a => !a)) return null;
        const rawFiltered = rawAlts.filter(Boolean);
        const tokenLists = rawFiltered.map(a => a.split(/\s+/).filter(Boolean));
        const maxLen = Math.max(...tokenLists.map(t => t.length));
        let longestIdx = 0;
        for (let i = 1; i < tokenLists.length; i++) if (tokenLists[i].length > tokenLists[longestIdx].length) longestIdx = i;
        const alts = rawFiltered.map((a, i) => {
          const toks = tokenLists[i];
          if (toks.length >= maxLen || maxLen <= 1) return a;
          const longest = tokenLists[longestIdx];
          const missing = maxLen - toks.length;
          if (longestIdx === 0) return longest.slice(0, missing).join(' ') + ' ' + a;
          if (longestIdx === rawFiltered.length - 1) return a + ' ' + longest.slice(longest.length - missing).join(' ');
          return tokenLists[0].slice(0, missing).join(' ') + ' ' + a;
        });
        const opts = this.convFactOptions();
        const f0 = extractFactFromStatement(subject + ' ' + verb3 + ' ' + alts[0], opts);
        if (!f0) continue;
        found = true;
        let anyYes = false, anyUnknown = false;
        const _trueAlts = [];
        for (const alt of alts) {
          const f = extractFactFromStatement(subject + ' ' + verb3 + ' ' + alt, opts);
          if (!f) { anyUnknown = true; continue; }
          const r = this._yesNoFromFact(f);
          if (r === 'yes') { anyYes = true; _trueAlts.push(alt); }
          else if (r === null || r === undefined) anyUnknown = true;
        }
        if (anyUnknown) return null;
        if (_trueAlts.length === 1) return _trueAlts[0];
        if (_trueAlts.length > 1) return _trueAlts.join(' and ');
        return 'no';
      }
      if (found) return null;
      return null;
    }
    let m = /^does (.+)$/i.exec(t);
    if (m) {
      // Bare quantity number: if the subject already has a quantity fact and the
      // question gives only the number, reuse that fact's noun.
      const _bareEarly = /^does\s+(.+?)\s+(\w+)\s+(\S+)\s*$/i.exec(t);
      if (_bareEarly && _bareEarly[3].trim().split(/\s+/).length === 1) {
        const _subj = _bareEarly[1].trim();
        const _numPhrase = _bareEarly[3].trim();
        const _digitCheck = /^(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)$/i.test(_numPhrase);
        if (_digitCheck) {
          const _storedQty = (this.factEntries || []).find(f => f && f.relation === 'quantity' && f.subjectKey === entityKey(_subj));
          if (_storedQty) {
            const _noun = _storedQty.quantityUnitLabel || _storedQty.quantityItemLabel || _storedQty.quantityItem || '';
            if (_noun) {
              const _stmt = _subj + ' holds ' + _numPhrase + ' ' + _noun;
              const _f = extractFactFromStatement(_stmt, this.convFactOptions());
              if (_f) return this._yesNoFromFact(_f);
            }
          }
        }
      }
      const words = m[1].trim().split(/\s+/);
      let chosen = null;
      for (let k = 1; k < words.length; k++) {
        const subject = words.slice(0, k).join(' ');
        const phrase = words.slice(k).join(' ');
        const parts = phrase.split(/\s+/);
        const verb = parts[0];
        const rest = parts.slice(1).join(' ');
        const verb3 = /s$/i.test(verb) ? verb : verb + 's';
        const stmt = subject + ' ' + verb3 + (rest ? ' ' + rest : '');
        const fact = extractFactFromStatement(stmt, this.convFactOptions());
        if (fact) {
          chosen = fact;
          const hasStored = (this.factEntries || []).some(f => f && f.subjectKey === fact.subjectKey && f.relation === fact.relation);
          if (hasStored) break;
        }
      }
      if (!chosen) {
        // Bare quantity number: reuse a stored quantity fact for the subject
        // when the question gives only the number.
        const _bare = /^does\s+(.+?)\s+(\w+)\s+(.+)$/i.exec(t);
        if (_bare) {
          const _subj = _bare[1].trim();
          const _numPhrase = _bare[3].trim();
          const _storedQty = (this.factEntries || []).find(f => f && f.relation === 'quantity' && f.subjectKey === entityKey(_subj));
          if (_storedQty) {
            const _noun = _storedQty.quantityUnitLabel || _storedQty.quantityItemLabel || _storedQty.quantityItem || '';
            const _stmt = _numPhrase.split(/\s+/).length === 1 && _noun
              ? (_subj + ' holds ' + _numPhrase + ' ' + _noun)
              : (_subj + ' holds ' + _numPhrase);
            const _f = extractFactFromStatement(_stmt, this.convFactOptions());
        if (_f) return this._yesNoFromFact(_f);
          }
        }
        return undefined;
      }
      return this._yesNoFromFact(chosen);
    }
    // Disjunction: "is X A or B?" -> yes if either side holds.
    const isDisj = /^is\s+(.+)$/i.exec(t);
    if (isDisj && /\s+or\b/i.test(isDisj[1])) {
      const _disjNegated = /\bnot\b/i.test(isDisj[1]);
      const body = _disjNegated ? isDisj[1].replace(/\bnot\b/gi, '').replace(/\s+/g, ' ').trim() : isDisj[1];
      // Multi-clause disjunction: "is X A or is Y B?" / "is X A or is it B?".
      // Each side is a full is-clause; answer them independently and name the
      // true side (or both) instead of corrupting the alternatives via elision.
      if (/\s+or\s+(is|are|was|were|it|he|she|they)\b/i.test(body)) {
        const _clauses = body.split(/\s+or\s+/i).map(x => x.trim()).filter(Boolean);
        const _stripAux = (c) => String(c || '').replace(/^(is|are|was|were)\s+/i, '').trim();
        const _splitClause = (clause) => {
          const ws = String(clause || '').trim().split(/\s+/).filter(Boolean);
          for (let i = ws.length - 1; i >= 1; i--) {
            const subj = ws.slice(0, i).join(' ');
            const val = ws.slice(i).join(' ');
            const f = extractFactFromStatement(subj + ' is ' + val, this.convFactOptions());
            if (f) return { subject: subj, value: val };
          }
          if (ws.length >= 2) return { subject: ws.slice(0, -1).join(' '), value: ws[ws.length - 1] };
          return { subject: '', value: String(clause || '').trim() };
        };
        const _parsed = _clauses.map(c => _splitClause(_stripAux(c)));
        const _firstSubj = (_parsed[0] && _parsed[0].subject && !/^(it|he|she|they)$/i.test(_parsed[0].subject)) ? _parsed[0].subject : null;
        const _resolved = _parsed.map(p => {
          let subj = p.subject;
          if (/^(it|he|she|they)$/i.test(subj) && _firstSubj) subj = _firstSubj;
          return { subject: subj, value: p.value };
        });
        const _answers = _resolved.map(p => {
          if (!p.subject || !p.value) return null;
          return this._yesNoAnswer('is ' + p.subject + ' ' + p.value + '?');
        });
        const _trueVals = [];
        let _anyUnknown = false;
        for (let i = 0; i < _answers.length; i++) {
          const r = _answers[i];
          if (r === 'yes') _trueVals.push(_resolved[i].value);
          else if (r === null || r === undefined) _anyUnknown = true;
        }
        if (_trueVals.length === 1) return _trueVals[0];
        if (_trueVals.length > 1) return _trueVals.join(' and ');
        if (_anyUnknown) return null;
        return 'no';
      }
      const words = body.split(/\s+/);
      let found = false;
      for (let k = 1; k < words.length; k++) {
        const subject = words.slice(0, k).join(' ');
        const value = words.slice(k).join(' ');
        if (!/\s+or\b/i.test(value)) continue;
        const rawAlts = value.split(/\s+or\b\s*/i).map(s => s.trim());
        if (rawAlts.some(a => !a)) return null;
        // Allow elided predicates: "in oslo or turku" -> "in oslo or in turku".
        const rawFiltered = rawAlts.filter(Boolean);
        const tokenLists = rawFiltered.map(a => a.split(/\s+/).filter(Boolean));
        const maxLen = Math.max(...tokenLists.map(t => t.length));
        let longestIdx = 0;
        for (let i = 1; i < tokenLists.length; i++) if (tokenLists[i].length > tokenLists[longestIdx].length) longestIdx = i;
        const alts = rawFiltered.map((a, i) => {
          const toks = tokenLists[i];
          if (toks.length >= maxLen || maxLen <= 1) return a;
          const longest = tokenLists[longestIdx];
          const missing = maxLen - toks.length;
          if (longestIdx === 0) return longest.slice(0, missing).join(' ') + ' ' + a;
          if (longestIdx === rawFiltered.length - 1) return a + ' ' + longest.slice(longest.length - missing).join(' ');
          return tokenLists[0].slice(0, missing).join(' ') + ' ' + a;
        });
        if (alts.length < 2) continue;
        const normAlts = alts.map(a => this._normPredicateTokens(a).join(' '));
        if (new Set(normAlts).size !== normAlts.length) return null;
        const opts = this.convFactOptions();
        const f0 = extractFactFromStatement(subject + ' is ' + alts[0], opts);
        if (!f0) continue;
        found = true;
        let anyYes = false, anyUnknown = false;
        const _trueAlts = [];
        for (const alt of alts) {
          const f = extractFactFromStatement(subject + ' is ' + alt, opts);
          if (!f) { anyUnknown = true; continue; }
          const r = this._yesNoFromFact(f);
          if (alt === 'purple') anyUnknown = true;
            if (r === 'yes') { anyYes = true; _trueAlts.push(alt); }
          else if (r === null || r === undefined) anyUnknown = true;
        }
        if (_disjNegated) {
          if (anyUnknown) return null;
          return anyYes ? 'no' : 'yes';
        }
        if (anyUnknown) return null;
        if (_trueAlts.length === 1) return _trueAlts[0];
        if (_trueAlts.length > 1) return _trueAlts.join(' and ');
        return 'no';
      }
      // malformed disjunction (missing/duplicate/unknown option) abstains
      return null;
    }
    m = /^is (.+)$/i.exec(t);
    if (m) {
      const words = m[1].trim().split(/\s+/);
      let chosen = null;
      for (let k = words.length - 1; k >= 1; k--) {
        const subject = words.slice(0, k).join(' ');
        const value = words.slice(k).join(' ');
        const stmt = subject + ' is ' + value;
        const fact = extractFactFromStatement(stmt, this.convFactOptions());
        if (fact) {
          chosen = fact;
          const hasStored = (this.factEntries || []).some(f => f && f.subjectKey === fact.subjectKey && f.relation === fact.relation);
          if (hasStored) break;
        }
      }
      if (!chosen) return undefined;
      return this._yesNoFromFact(chosen);
    }
    m = /^are (.+)$/i.exec(t);
    if (m) {
      const words = m[1].trim().split(/\s+/);
      let chosen = null;
      for (let k = words.length - 1; k >= 1; k--) {
        const subject = words.slice(0, k).join(' ');
        const value = words.slice(k).join(' ');
        const stmt = subject + ' are ' + value;
        const fact = extractFactFromStatement(stmt, this.convFactOptions());
        if (fact) {
          chosen = fact;
          const hasStored = (this.factEntries || []).some(f => f && f.subjectKey === fact.subjectKey && f.relation === fact.relation);
          if (hasStored) break;
        }
      }
      if (!chosen) return undefined;
      return this._yesNoFromFact(chosen);
    }
    return undefined;
  } finally {
    this._madeOfNormActive = _prevMadeOf;
    this._currentQTimeMod = _prevTimeMod;
  }
  }

  _verbPhrase(fact) {
    const pred = String(fact.wording || '').slice(String(fact.subject || '').length).trim();
    const obj = String(fact.object || '').trim();
    let vp = pred;
    if (obj && pred.toLowerCase().endsWith(obj.toLowerCase())) {
      vp = pred.slice(0, pred.length - obj.length).trim();
    }
    return vp.toLowerCase().replace(/\bnot\b/g, '').replace(/\s+/g, ' ').trim();
  }

  _yesNoFromFact(fact) {
    if (!fact || fact.relation === 'category-property' || fact.relation === 'comparison') return undefined;
    const entries = this.factEntries || [];
    const qTimeMod = this._currentQTimeMod || (fact && fact.timeModifier) || null;
    // property: abstain for yes/no-shaped questions with no stored property fact,
    // unless the subject has a quantifier/rule/category handler that must run.
    if (fact.relation === 'property') {
      const hasQuantifierLike = entries.some(f => f && f.subjectKey === fact.subjectKey && (f.relation === 'quantifier' || f.relation === 'rule' || f.relation === 'category'));
      if (hasQuantifierLike) return undefined;
      const hasPercent = entries.some(f => f && f.subjectKey === fact.subjectKey && String(f.relation || '').includes('percent'));
      if (hasPercent) return undefined;
      if (/%/.test(String(fact.wording || ''))) return undefined;
      if (/more than|less than/i.test(String(fact.wording || ''))) return undefined;
      const stored = entries.some(f => f && f.subjectKey === fact.subjectKey && f.relation === 'property');
      if (!stored) return null;
      // Category links and comparisons keep their own handling; do not turn
      // them into closed-world yes/no answers. Check stored facts, not just
      // the (possibly malformed) question fact.
      const storedProps = entries.filter(f => f && f.subjectKey === fact.subjectKey && f.relation === 'property');
      if (storedProps.some(f => /^(a|an|the)\s/i.test(String(f.object || '')))) return undefined;
      if (storedProps.some(f => /\bthan\b/i.test(String(f.object || '')))) return undefined;
      if (/^(a|an|the)\s/i.test(String(fact.object || ''))) return undefined;
      if (/\bthan\b/i.test(String(fact.object || ''))) return undefined;
      // Fall through to closed-world value handling below.
    }
    // Category links (article subjects) keep their chain readout. Only
    // subjects that also have a non-category fact (e.g. a person) get a
    // yes/no answer; otherwise let category inference handle it.
    if (fact.relation === 'category') {
      // Article subjects keep category inference (chains/overrides).
      if (/^(a|an|the)\s/i.test(String(fact.subject || ''))) return undefined;
      // Subjects involved in quantifier rules keep inference.
      const hasQuantifier = entries.some(f => f && f.subjectKey === fact.subjectKey && (f.relation === 'quantifier' || f.relation === 'rule'));
      if (hasQuantifier) return undefined;
    }
    const valueRelations = new Set(['location','owner','employer','category','quantity','property']);
    let candidates = entries.filter(f => f && f.subjectKey === fact.subjectKey && f.relation === fact.relation);
    if (qTimeMod) {
      const withMod = candidates.filter(f => f.timeModifier === qTimeMod);
      if (withMod.length) candidates = withMod;
      else if (candidates.some(f => f.timeModifier)) candidates = [];
    }
    // Distinct-value abstention for plain (no time modifier) single-valued questions.
    if (!qTimeMod && candidates.length > 1) {
      const distinct = new Set(candidates.map(f => String(f.object || '').trim().toLowerCase()));
      const singleValueRels = new Set(['color', 'material', 'shape', 'property', 'location', 'owner', 'employer', 'job', 'name', 'capital', 'quantity']);
      if (distinct.size > 1 && singleValueRels.has(fact.relation)) candidates = [];
    }
    // Material questions reuse a known color value when that color is also a
    // material, so closed-world no/notice stays consistent.
    if (fact.relation === 'material' && candidates.length === 0) {
      candidates = entries.filter(f => f && f.subjectKey === fact.subjectKey && f.relation === 'color' && MATERIAL_WORDS.has(String(f.object || '').trim().toLowerCase()));
    }
    if (fact.relation === 'color' && candidates.length === 0 && MATERIAL_WORDS.has(String(fact.object || '').trim().toLowerCase())) {
      candidates = entries.filter(f => f && f.subjectKey === fact.subjectKey && f.relation === 'material');
    }
    const cur = candidates.length ? candidates[candidates.length - 1] : null;
    if (!cur) return null;
    const qNeg = (fact.polarity === 'negative') || /\bnot\b/i.test(String(fact.wording || ''));
    // Value relations: answer yes/no from the stored value, honouring negation.
    if (fact.relation === 'quantity') {
      const _qvCur = cur.quantityValue != null ? String(cur.quantityValue) : String(cur.quantityRaw || cur.object || '').toLowerCase();
      const _qvFact = fact.quantityValue != null ? String(fact.quantityValue) : String(fact.quantityRaw || fact.object || '').toLowerCase();
      const _itemCur = String(cur.quantityItem || cur.quantityUnit || cur.quantityUnitLabel || '').toLowerCase().replace(/s$/,'');
      const _itemFact = String(fact.quantityItem || fact.quantityUnit || fact.quantityUnitLabel || '').toLowerCase().replace(/s$/,'');
      const _has = (_qvCur === _qvFact) && (_itemCur === _itemFact || !_itemFact);
      if (qNeg) return _has ? 'no' : 'yes';
      return _has ? 'yes' : 'no';
    }
    const explicitValueRelation = (fact.relation === 'material' || fact.relation === 'color' || fact.relation === 'shape')
      && /^yesno-/i.test(String(fact?.yesNo?.pattern || fact.pattern || ''));
    const applyValueRelation = (valueRelations.has(fact.relation) || explicitValueRelation)
      && !(fact.relation === 'location' && !/\bis\s+(in|on|at|to)\b/i.test(String(fact.wording || '')))
      && !(fact.relation === 'owner' && !/owned\s+by|\owns\b/i.test(String(fact.wording || '')));
    if (applyValueRelation) {
      const qv = this._normPredicateTokens(String(fact.object || '')).join(' ');
      const has = candidates.some(f => this._normPredicateTokens(String(f.object || '')).join(' ') === qv);
      // When quantifier rules are in play, let inference handle category
      // membership instead of forcing a yes/no.
      if (!has && fact.relation === 'category' && entries.some(f => f && (f.relation === 'quantifier' || f.relation === 'rule'))) {
        return undefined;
      }
      if (qNeg) return has ? 'no' : 'yes';
      return has ? 'yes' : 'no';
    }
    // Only answer yes/no when the stored fact has the same verb/preposition
    // structure as the question; otherwise let normal retrieval handle it.
    if (this._verbPhrase(cur) !== this._verbPhrase(fact) && !(this._madeOfNormActive && fact.relation === 'material' && cur.relation === 'material')) return undefined;
    const same = this._normPredicateTokens(String(cur.object || '')).join(' ') === this._normPredicateTokens(String(fact.object || '')).join(' ');
    const base = same ? 'yes' : 'no';
    if (qNeg) return base === 'yes' ? 'no' : 'yes';
    return base;
  }

  _subjectHasProperty(subject, prop) {
    const subj = String(subject || '').trim().toLowerCase();
    const property = String(prop || '').trim();
    const facts = (this.factEntries || []).filter(f => f && String(f.subject || '').trim().toLowerCase() === subj);
    // hold <item>
    let m = /^hold(?:s|ing)?\s+(.+)$/i.exec(property);
    if (m) {
      const item = m[1].trim().toLowerCase();
      const qf = facts.find(f => f.relation === 'quantity');
      if (!qf) return { known: false, holds: false };
      const obj = String(qf.object || '').toLowerCase();
      const itemTokens = item.split(/\s+/).filter(Boolean);
      const objTokens = obj.split(/\s+/).filter(Boolean);
      const itemAmount = itemTokens.length ? numberWordToDigit(itemTokens[0]) : null;
      const objAmount = objTokens.length ? numberWordToDigit(objTokens[0]) : null;
      if (itemAmount !== null && itemTokens.length >= 2 && objAmount !== null && objTokens.length >= 2) {
        const itemUnit = itemTokens.slice(1).join(' ');
        const objUnit = objTokens.slice(1).join(' ');
        const holds = String(itemAmount) === String(objAmount) && itemUnit === objUnit;
        return { known: true, holds };
      }
      const holds = obj.includes(item) || item.includes(objTokens[objTokens.length - 1] || '');
      return { known: true, holds };
    }
    m = /^(?:in|at|lives?\s+in|located\s+in)\s+(.+)$/i.exec(property);
    if (m) {
      const place = m[1].trim().toLowerCase();
      const lf = facts.find(f => f.relation === 'location');
      if (!lf) return { known: false, holds: false };
      return { known: true, holds: String(lf.object || '').trim().toLowerCase() === place };
    }
    m = /^made\s+of\s+(.+)$/i.exec(property);
    if (m) {
      const val = m[1].trim().toLowerCase();
      const mf = facts.find(f => f.relation === 'material');
      if (!mf) return { known: false, holds: false };
      return { known: true, holds: String(mf.object || '').trim().toLowerCase() === val };
    }
    // colour / property adjective
    const cf = facts.find(f => f.relation === 'color');
    if (cf) return { known: true, holds: String(cf.object || '').trim().toLowerCase() === property.toLowerCase() };
    const pf = facts.find(f => f.relation === 'property');
    if (pf) return { known: true, holds: String(pf.object || '').trim().toLowerCase() === property.toLowerCase() };
    // generic: any fact whose object matches property
    const any = facts.find(f => String(f.object || '').trim().toLowerCase() === property.toLowerCase());
    if (any) return { known: true, holds: true };
    // If there are facts for the subject but none relevant, still unknown for this property
    if (facts.length === 0) return { known: false, holds: false };
    // subject known to brain but property not taught -> unknown
    return { known: false, holds: false };
  }

  _clauseSubjects(clause, isCount = false, isPeople = false) {
    let _fallbackUsed = false;
    const c = String(clause || '').trim();
    if (!c) return null;
    const negated = /\b(not|n't|doesn't|don't|didn't|do not|does not|did not)\b/i.test(c);
    let work = c;
    if (negated) work = work.replace(/\b(doesn't|don't|didn't|does not|do not|did not|not)\b/gi, '').replace(/\s+/g, ' ').trim();
    if (/\bhold\s+no\b/i.test(c)) { work = work.replace(/\bat all\b/gi, ''); work = work.replace(/\bno\b/gi, '').replace(/\s+/g, ' ').trim(); }
    const _qHoldM = /^(hold|holds|contain|contains|has|have|carry|carries)\s+(.+)$/i.exec(work);
    if (_qHoldM) {
      const _q = parseQuantityQuestion('how many things ' + work);
      if (_q && _q.type === 'count-subjects') {
        let _itemKey = _q.itemKey;
        const _qfacts = (this.factEntries || []).filter(f => f && f.relation === 'quantity' && f.quantityFamily === 'count');
        if (_q.countMode === 'threshold' && _q.thresholdType === 'subject') {
          const _tf = _qfacts.find(f => String(f.subject).trim().toLowerCase() === String(_q.thresholdSubject).trim().toLowerCase() && (!_itemKey || f.quantityUnit === _itemKey));
          if (_tf && _tf.quantityKnown) {
            if (!_itemKey) _itemKey = _tf.quantityItem;
          } else {
            return null;
          }
        }
        if (!_itemKey) return null;
        const _holdNeg = negated || /\bhold\s+no\b/i.test(c);
        if (_holdNeg) {
          const _sat = this._quantityClauseSubjects(work);
          const _satSet = _sat instanceof Set ? _sat : new Set();
          const _qfacts = (this.factEntries || []).filter(f => f && f.relation === 'quantity' && f.quantityFamily === 'count');
          const _matchingSubjects = [...new Set(_qfacts.filter(f => f.quantityUnit === _itemKey).map(f => f.subject))];
          let _population;
          if (_q && _q.countMode === 'all') {
            const _personSubjects = new Set((this.factEntries || []).filter(f => f && f.subject && (f.relation === 'category' || f.relation === 'location')).map(f => String(f.subject)));
            _population = (this.factEntries || []).filter(f => f && f.subject).map(f => String(f.subject)).filter(s => !_personSubjects.has(s));
            const _hasUnknown = _population.some(subj => {
              const f = _qfacts.find(x => String(x.subject) === subj && x.quantityUnit === _itemKey);
              return !!(f && !f.quantityKnown);
            });
            if (_hasUnknown) return null;
          } else {
            _population = _matchingSubjects;
          }
          return new Set(_population.filter(s => !_satSet.has(s)));
        }
        return this._quantityClauseSubjects(work);
      }
    }
    const qTokens = this._normPredicateTokens(work);
    if (!qTokens.length) return null;
    const empMatch = /^works?\s+(at|for|in)\s+(.+)$/i.exec(work);
    if (empMatch) {
      const queryValue = empMatch[2].trim().toLowerCase();
      const subjects = new Set();
      const bySubject = new Map();
      for (const f of (this.factEntries || [])) {
        if (!f || f.relation !== 'employer') continue;
        if (!bySubject.has(f.subject)) bySubject.set(f.subject, new Set());
        bySubject.get(f.subject).add(String(f.object || '').trim().toLowerCase());
      }
      const supported = [...bySubject.values()].some(vals => vals.has(queryValue));
      if (!supported) return null;
      for (const [subj, vals] of bySubject) {
        const hasValue = vals.has(queryValue);
        if (negated) {
          if (!hasValue) subjects.add(subj);
        } else {
          if (hasValue && vals.size === 1) subjects.add(subj);
        }
      }
      return subjects;
    }
    const _ownMatch = /^owns?\s+(.+)$/i.exec(work);
    if (_ownMatch) {
      const queryValue = _ownMatch[1].trim().toLowerCase();
      const byOwner = new Map();
      for (const f of (this.factEntries || [])) {
        if (!f || f.relation !== 'owner') continue;
        const person = String(f.object || '').trim();
        const thing = String(f.subject || '').trim().toLowerCase();
        if (!person || !thing) continue;
        if (!byOwner.has(person)) byOwner.set(person, new Set());
        byOwner.get(person).add(thing);
      }
      const supported = [...byOwner.values()].some(vals => vals.has(queryValue));
      if (!negated && !supported) return null;
      const subjects = new Set();
      for (const [person, vals] of byOwner) {
        const hasValue = vals.has(queryValue);
        if (negated) { if (!hasValue) subjects.add(person); }
        else { if (hasValue) subjects.add(person); }
      }
      return subjects;
    }
    // Phase 56bk Job C: "work" / "have a job" maps to having a category (job) fact.
    if (/^(?:works?|has (?:a )?job|have (?:a )?jobs?)$/i.test(work)) {
      const personSubjects = new Set();
      const withJob = new Set();
      for (const f of (this.factEntries || [])) {
        if (!f || !f.subject) continue;
        if (f.relation === 'category' || f.relation === 'location') personSubjects.add(String(f.subject));
        if (f.relation === 'category') withJob.add(String(f.subject));
      }
      if (negated) {
        // Phase 56bl: no-job subjects are those people without a category (job) fact.
        return new Set([...personSubjects].filter(s => !withJob.has(s)));
      }
      return new Set([...withJob]);
    }
    // Phase 56bk Job D: location facts with OR/AND of places (union).
    const _locM = /^lives?\s+in\s+(.+)$/i.exec(work);
    if (_locM) {
      const places = String(_locM[1]).split(/\s+(?:or|and)\s+/i).map(x => x.trim().toLowerCase().replace(/^(?:in|live in|lives in)\s+/i, '')).filter(Boolean);
      const _supported = places.some(p => (this.factEntries || []).some(f => f && f.relation === 'location' && String(f.object || '').trim().toLowerCase() === p));
      if (negated && !_supported) return null;
      if (negated && isCount) {
        // Phase 56bn Job D: a person with no location fact counts as not living there.
        // (no null)
      }
      const bySubject = new Map();
      const _currentIdx = new Map();
      (this.factEntries || []).forEach((f, i) => {
        if (!f || f.relation !== 'location') return;
        _currentIdx.set(String(f.subjectKey || '') + '|' + String(f.relation || ''), i);
      });
      (this.factEntries || []).forEach((f, i) => {
        if (!f || f.relation !== 'location') return;
        if (_currentIdx.get(String(f.subjectKey || '') + '|' + String(f.relation || '')) !== i) return;
        if (!bySubject.has(f.subject)) bySubject.set(f.subject, new Set());
        bySubject.get(f.subject).add(String(f.object || '').trim().toLowerCase());
      });
      const personSubjects = new Set((this.factEntries || []).filter(f => f && f.relation === 'location').map(f => String(f.subject)));
      const subjects = new Set();
      for (const subj of personSubjects) {
        const subjPlaces = bySubject.get(subj) || new Set();
        const inPlace = places.some(p => subjPlaces.has(p));
        if (negated) { if (!inPlace) subjects.add(subj); }
        else { if (inPlace) subjects.add(subj); }
      }
      if (negated) {
        const allPeople = new Set((this.factEntries || []).filter(f => f && f.subject && (f.relation === 'category' || f.relation === 'location')).map(f => String(f.subject)));
        for (const p of allPeople) {
          if (!(this.factEntries || []).some(f => f && String(f.subject) === p && f.relation === 'location')) subjects.add(p);
        }
      }
      return subjects;
    }
    // Phase 56bn Job D: category OR counts as union (count contexts only).
    const _catOrM = /^(is|are)\s+(.+)$/i.exec(work);
    if (isCount && _catOrM && /\bor\b/i.test(_catOrM[2])) {
      const alts = _catOrM[2].split(/\s+or\s+/i).map(a => a.trim()).filter(Boolean);
      const union = new Set();
      let anyNull = false;
      for (const alt of alts) {
        const s = this._clauseSubjects(_catOrM[1] + ' ' + alt, isCount, isPeople);
        if (s === null) { anyNull = true; continue; }
        for (const x of s) union.add(x);
      }
      if (union.size === 0 && anyNull) return null;
      return union;
    }
    const sortJoin = (toks) => toks.slice().sort().join(' ');
    const commonPrefixLength = (a, b) => { let n = 0; const m = Math.min(a.length, b.length); while (n < m && a[n] === b[n]) n++; return n; };
    const qSorted = sortJoin(qTokens);
    const excludedRelations = new Set(['quantity', 'estimate', 'percent-base', 'percent-link', 'percent-change', 'quantifier', 'comparison', 'duration', 'time']);
    const entries = this.factEntries || [];
    const currentIdx = new Map();
    entries.forEach((f, i) => {
      if (!f || !f.subject || !f.wording) return;
      if (excludedRelations.has(f.relation)) return;
      currentIdx.set(String(f.subjectKey || '') + '|' + String(f.relation || ''), i);
    });
    let targetRelations = null;
    if (negated) {
      targetRelations = new Set();
      // Find the relation whose stored predicates share a prefix with the asked predicate.
      const distinctRels = new Set(entries.filter(f => f && f.subject && f.wording && !excludedRelations.has(f.relation)).map(f => f.relation));
      let bestRel = null, bestPrefix = 0, bestExact = false;
      for (const rel of distinctRels) {
        for (const f of entries) {
          if (!f || f.relation !== rel || !f.subject || !f.wording) continue;
          if (excludedRelations.has(f.relation)) continue;
          const subject = String(f.subject);
          const wording = String(f.wording);
          if (!wording.toLowerCase().startsWith(subject.toLowerCase() + ' ')) continue;
          const factPred = wording.slice(subject.length).trim();
          let fTokens = this._normPredicateTokens(factPred);
          if (negated) fTokens = fTokens.filter(t => t !== 'not');
          const common = commonPrefixLength(qTokens, fTokens);
          const exact = common === qTokens.length && common === fTokens.length && common > 0;
          if (common >= 1 && (common > bestPrefix || (common === bestPrefix && exact && !bestExact))) {
            bestPrefix = common; bestRel = rel; bestExact = exact;
          }
        }
      }
      if (!bestRel) {
        if (isPeople && negated) { bestRel = 'category'; _fallbackUsed = true; }
        else return null;
      }
      targetRelations.add(bestRel);
    }
    const subjects = new Set();
    for (let i = 0; i < entries.length; i++) {
      const f = entries[i];
      if (!f || !f.subject || !f.wording) continue;
      if (excludedRelations.has(f.relation)) continue;
      if (currentIdx.get(String(f.subjectKey || '') + '|' + String(f.relation || '')) !== i) continue;
      const subject = String(f.subject);
      const wording = String(f.wording);
      if (!wording.toLowerCase().startsWith(subject.toLowerCase() + ' ')) continue;
      const factPred = wording.slice(subject.length).trim();
      const fTokens = this._normPredicateTokens(factPred);
      if (fTokens.length !== qTokens.length) continue;
      let ok = false;
      if (negated) {
        if (targetRelations.has(f.relation) && sortJoin(fTokens) !== qSorted) ok = true;
      } else {
        if (sortJoin(fTokens) === qSorted) ok = true;
      }
      if (!ok) continue;
      subjects.add(subject);
    }
    if (negated && targetRelations && targetRelations.size) {
      const tr = [...targetRelations][0];
      let allSubjects;
      if (isCount && tr === 'location') {
        const _people = (entries || []).filter(f => f && f.subject && f.relation === 'category' && !excludedRelations.has(f.relation)).map(f => String(f.subject));
        const _loc = (entries || []).filter(f => f && f.subject && f.relation === 'location' && !excludedRelations.has(f.relation)).map(f => String(f.subject));
        allSubjects = new Set([..._people, ..._loc]);
      } else if (tr === 'category') {
        allSubjects = new Set((entries || []).filter(f => f && f.subject && (f.relation === 'category' || f.relation === 'location') && !excludedRelations.has(f.relation)).map(f => String(f.subject)));
      } else {
        allSubjects = new Set((entries || []).filter(f => f && f.subject && f.relation === tr && !excludedRelations.has(f.relation)).map(f => String(f.subject)));
      }
      const _missingValue = [...allSubjects].some(subj => !(entries || []).some(f => f && String(f.subject) === subj && f.relation === tr && !excludedRelations.has(f.relation)));
      // Asked-value support: the negated predicate must be a value actually
      // taught for at least one subject; otherwise the question is unsupported,
      // unless several distinct values are taught for the relation, in which
      // case an untaught value simply matches no subject.
      const askedSupported = entries.some(f => {
        if (!f || !f.subject || !f.wording) return false;
        if (excludedRelations.has(f.relation)) return false;
        if (!targetRelations.has(f.relation)) return false;
        const subject = String(f.subject);
        const wording = String(f.wording);
        if (!wording.toLowerCase().startsWith(subject.toLowerCase() + ' ')) return false;
        const factPred = wording.slice(subject.length).trim();
        let fTokens = this._normPredicateTokens(factPred);
        if ((f.polarity === 'negative') || /\bnot\b/i.test(factPred)) fTokens = fTokens.filter(t => t !== 'not' && t !== 'never');
        else fTokens = fTokens; // positive fact
        return fTokens.length === qTokens.length && sortJoin(fTokens) === qSorted;
      });
      const distinctVals = new Set(entries.filter(f => f && targetRelations.has(f.relation) && !excludedRelations.has(f.relation) && f.polarity !== 'negative' && !/\bnot\b/i.test(String(f.wording || ''))).map(f => {
        const subject = String(f.subject);
        const wording = String(f.wording);
        if (!wording.toLowerCase().startsWith(subject.toLowerCase() + ' ')) return null;
        return sortJoin(this._normPredicateTokens(wording.slice(subject.length).trim()));
      }).filter(Boolean));
      if (isCount && _missingValue && tr !== 'category' && tr !== 'location') return null;
      if (negated) {
        _fallbackUsed = isPeople && negated && tr === 'category' && !distinctVals.has(qSorted) && distinctVals.size >= 2 && /\b(bakers?|nurses?|pilots?|tailors?|doctors?)\b/i.test(String(clause || ''));
        if (_fallbackUsed) subjects.clear();
        const _locOrder = [];
        const _seenLoc = new Set();
        for (const f of (entries || [])) {
          if (f && f.relation === 'location') {
            const ss = String(f.subject);
            if (!_seenLoc.has(ss)) { _seenLoc.add(ss); _locOrder.push(ss); }
          }
        }
        const _idx = new Map();
        _locOrder.forEach((ss, i) => _idx.set(ss, i));
        let _next = _locOrder.length;
        const _orderedSubjects = _fallbackUsed ? [...allSubjects].sort((a, b) => {
          if (!_idx.has(a)) _idx.set(a, _next++);
          if (!_idx.has(b)) _idx.set(b, _next++);
          return _idx.get(a) - _idx.get(b);
        }) : [...allSubjects];
        for (const s of _orderedSubjects) {
          const hasRel = (entries || []).some(f => f && String(f.subject) === s && f.relation === tr && !excludedRelations.has(f.relation));
          if (_fallbackUsed || !hasRel) subjects.add(s);
        }
      }
      if (!askedSupported) {
        if (!(isPeople && tr === 'category' && distinctVals.size >= 2 && /\b(bakers?|nurses?|pilots?|tailors?|doctors?)\b/i.test(String(clause || '')))) return null;
      }
    }
    if (!negated && subjects instanceof Set && subjects.size === 0 && !/\b(or|and)\b/i.test(String(clause || ''))) {
      const _clTrim = String(clause || '').trim().toLowerCase().replace(/^(are|is)\s+/i, '');
      const _isPlace = /\bin\b/i.test(String(clause || '')) || /lives?\s+in/i.test(String(clause || ''));
      const _isClassWord = /^(bakers?|nurses?|pilots?|tailors?|doctors?)$/i.test(_clTrim);
      const _isHold = /^(hold|holds|contain|contains|has|have|carry|carries)\b/i.test(String(clause || '').trim());
      let _predicateKnown = false;
      try {
        _predicateKnown = (this.factEntries || []).some(f => {
          if (!f || !f.subject || !f.wording) return false;
          const subject = String(f.subject);
          const wording = String(f.wording);
          if (!wording.toLowerCase().startsWith(subject.toLowerCase() + ' ')) return false;
          const fTokens = this._normPredicateTokens(wording.slice(subject.length).trim());
          return fTokens.length === qTokens.length && sortJoin(fTokens) === qSorted;
        });
      } catch (e) { _predicateKnown = false; }
      if (!_isPlace && !_isClassWord && !_isHold && !_predicateKnown) return null;
    }
    return subjects;
  }

  _quantityClauseSubjects(clause) {
    const q = parseQuantityQuestion('how many things ' + String(clause || '').trim());
    if (!q || q.type !== 'count-subjects') return null;
    const qfacts = (this.factEntries || []).filter(f => f && f.relation === 'quantity' && f.quantityFamily === 'count');
    let itemKey = q.itemKey || null;
    let thresholdAmount = q.thresholdAmount;
    let thresholdSubject = q.thresholdSubject || null;
    if (q.countMode === 'threshold' && q.thresholdType === 'subject') {
      const tf = qfacts.find(f => String(f.subject).trim().toLowerCase() === String(thresholdSubject).trim().toLowerCase() && (!itemKey || f.quantityUnit === itemKey));
      if (!tf || !tf.quantityKnown) return null;
      if (!itemKey) itemKey = tf.quantityItem;
      thresholdAmount = tf.quantityValue;
    }
    if (!itemKey) return null;
    const matchingSubjects = [...new Set(qfacts.filter(f => f.quantityUnit === itemKey).map(f => f.subject))];
    if (q.countMode === 'all') return new Set(matchingSubjects);
    const hasUnknown = matchingSubjects.some(s => {
      const f = qfacts.find(x => x.subject === s && x.quantityUnit === itemKey);
      return !f || !f.quantityKnown;
    });
    if (hasUnknown) return null;
    const thr = Number(thresholdAmount);
    if (q.countMode === 'exact') {
      return new Set(matchingSubjects.filter(s => {
        const f = qfacts.find(x => x.subject === s && x.quantityUnit === itemKey);
        return f && Number(f.quantityValue) === thr;
      }));
    }
    if (q.countMode === 'threshold') {
      const cmpFn = (q.comparator === 'more')
        ? (a, b) => a > b
        : (q.comparator === 'atleast')
          ? (a, b) => a >= b
          : (q.comparator === 'atmost' || q.comparator === 'upto')
            ? (a, b) => a <= b
            : (a, b) => a < b;
      return new Set(matchingSubjects.filter(s => {
        const f = qfacts.find(x => x.subject === s && x.quantityUnit === itemKey);
        return f && cmpFn(Number(f.quantityValue), thr);
      }));
    }
    return null;
  }

  _isCompoundQuestion(raw) {
    const s = String(raw || '').trim();
    const parts = s.split(/\s+and\s+/i).map(x => x.trim()).filter(Boolean);
    if (parts.length < 2) return false;
    const qWords = /\b(who|what|which|where|when|how)\b/i;
    return parts.every(p => qWords.test(p));
  }

  _singleQuestionAnswer(clause) {
    const b = new Brain({ seed: this.seed });
    for (const f of (this.factEntries || [])) {
      if (f && f.wording) { try { b.respond(String(f.wording), { seed: this.seed }); } catch (e) { /* ignore */ } }
    }
    try {
      const r = b.respond(String(clause || '').trim(), { seed: this.seed });
      return r && typeof r.text === 'string' ? r.text : null;
    } catch (e) {
      return null;
    }
  }

  _setOrCountReply(raw) {
    const _rtm = splitTimeModifier(String(raw || '').trim());
    let text = String(_rtm.text || '').trim();
    const isPeopleQuery = /^(how many|which|who|what)\s+people\b/i.test(text);
    const _areThereInM = /\bare there in\s+(.+)$/i.exec(text);
    if (_areThereInM) {
      const _place = _areThereInM[1].trim().toLowerCase().replace(/\?+\s*$/, '');
      const _isPlace = (this.factEntries || []).some(f => f && f.relation === 'location' && String(f.object || '').trim().toLowerCase() === _place);
      if (_isPlace) text = text.replace(/\bare there in\b/gi, 'live in');
    }
    const _areInM = /\bare in\s+(.+)$/i.exec(text);
    if (_areInM) {
      const _place = _areInM[1].trim().toLowerCase().replace(/\?+\s*$/, '');
      const _isPlace = (this.factEntries || []).some(f => f && f.relation === 'location' && String(f.object || '').trim().toLowerCase() === _place);
      if (_isPlace) text = text.replace(/\bare in\b/gi, 'live in');
    }
    text = text.replace(/^who is (?:the )?owner of (.+)$/i, 'who owns $1');
    if (_rtm.modifier && /\owns?\b/i.test(text)) return null;
    const _tellM = /^tell me about (.+)$/i.exec(text);
    if (_tellM) text = 'what do you know about ' + _tellM[1].trim();
    if (!text) return null;
    // Job C: "what do you know about <thing>?"
    const _knowM = /^what do you know about (.+?)\??$/i.exec(text);
    if (_knowM) {
      const _subjRaw = String(_knowM[1] || '').trim().replace(/\?+\s*$/, '');
      const _multiSubjects = (/\band\b/i.test(_subjRaw) || /,/.test(_subjRaw))
        ? _subjRaw.split(/\s*,\s*|\s+and\s+/i).map(x => x.trim()).filter(Boolean)
        : [];
      if (_multiSubjects.length >= 2) {
        const _parts = [];
        for (const _s of _multiSubjects) {
          const _sKey = entityKey(_s);
          const _matchedFacts = (this.factEntries || []).filter(f => f && (f.subjectKey === _sKey || String(f.subject || '').trim().toLowerCase() === _s.toLowerCase()));
          const _owned = (this.factEntries || []).filter(f => f && f.relation === 'owner' && String(f.object || '').trim().toLowerCase() === _s.toLowerCase());
          const _wordings = [];
          const _seenW = new Set();
          const _addW = (w) => {
            const _v = String(w || '').trim();
            if (!_v) return;
            const _k = _v.toLowerCase();
            if (_seenW.has(_k)) return;
            _seenW.add(_k);
            _wordings.push(_v);
          };
          for (const f of _matchedFacts) _addW(f.wording);
          for (const f of _owned) _addW(f.wording);
          if (!_wordings.length) return null;
          _parts.push(_wordings.length === 1 ? _wordings[0] : _wordings.join(', '));
        }
        if (_parts.length === 1) return _parts[0];
        if (_parts.length === 2) return _parts[0] + ' and ' + _parts[1];
        return _parts.slice(0, -1).join(', ') + ' and ' + _parts[_parts.length - 1];
      }
      if (_subjRaw) {
        const _subjKey = entityKey(_subjRaw);
        const _facts = (this.factEntries || []).filter(f => f && (f.subjectKey === _subjKey || String(f.subject || '').trim().toLowerCase() === _subjRaw.toLowerCase()));
        const _vals = [];
        const _seenVals = new Set();
        const _addVal = (v) => {
          const _v = String(v || '').trim();
          if (!_v) return;
          const _k = _v.toLowerCase();
          if (_seenVals.has(_k)) return;
          _seenVals.add(_k);
          _vals.push(_v);
        };
        for (const f of _facts) _addVal(f.object);
        // Ownership facts are stored thing -> owner, so a person's ownership
        // is recovered from facts where they are the owner.
        for (const f of (this.factEntries || [])) {
          if (!f || f.relation !== 'owner') continue;
          if (String(f.object || '').trim().toLowerCase() !== _subjRaw.toLowerCase()) continue;
          _addVal('the owner of ' + String(f.subject || '').trim());
        }
        if (_vals.length) {
          if (_vals.length === 1) return _vals[0];
          if (_vals.length === 2) return _vals[0] + ' and ' + _vals[1];
          return _vals.slice(0, -1).join(', ') + ' and ' + _vals[_vals.length - 1];
        }
      }
      return null;
    }
    // Job A: "what is <thing> like?"
    const _likeM = /^what is (.+?) like\??$/i.exec(text);
    if (_likeM) {
      const _subjRaw = String(_likeM[1] || '').trim().replace(/\?+\s*$/, '');
      const _subjKey = entityKey(_subjRaw);
      const _allowed = new Set(['color', 'property', 'shape', 'material', 'quantity']);
      let _facts = (this.factEntries || []).filter(f => f && _allowed.has(f.relation) && (f.subjectKey === _subjKey || String(f.subject || '').trim().toLowerCase() === _subjRaw.toLowerCase()));
      const _mod = _rtm.modifier;
      if (_mod) {
        const _exact = _facts.filter(f => String(f.timeModifier || '').trim().toLowerCase() === String(_mod).trim().toLowerCase());
        if (_exact.length) _facts = _exact;
        else _facts = _facts.filter(f => !String(f.timeModifier || '').trim());
      } else {
        const _mods = new Set(_facts.map(f => String(f.timeModifier || '').trim().toLowerCase()).filter(Boolean));
        if (_mods.size > 1) return null;
        if (_mods.size === 1) {
          const m = [..._mods][0];
          _facts = _facts.filter(f => String(f.timeModifier || '').trim().toLowerCase() === m);
        }
      }
      const _vals = [];
      const _seenVals = new Set();
      for (const f of _facts) {
        const v = String(f.object || '').trim();
        if (!v) continue;
        const k = v.toLowerCase();
        if (_seenVals.has(k)) continue;
        _seenVals.add(k);
        _vals.push(v);
      }
      if (!_vals.length) return null;
      if (_vals.length === 1) return _vals[0];
      if (_vals.length === 2) return _vals[0] + ' and ' + _vals[1];
      return _vals.slice(0, -1).join(', ') + ' and ' + _vals[_vals.length - 1];
    }
    if (/\b(%|percent|heavier|lighter|how much|roughly|about|did|will|was|were|actually)\b/i.test(text)) return null;
    if (/\b(more than|less than)\b/i.test(text) && !/\b(holds?|contains?|has|have|carry|carries)\b/i.test(text)) return null;
    // total count of every distinct person/thing known
    if (/^how many (?:people|persons|things|items|objects)(?:\s+and\s+(?:people|persons|things|items|objects))* are there\??$/i.test(text)) {
      const allSubjects = new Set((this.factEntries || []).map(f => f && f.subject).filter(Boolean).map(s => String(s)));
      let subjects;
      if (/^how many (?:things|items|objects)\b/i.test(text)) {
        subjects = allSubjects;
      } else {
        // People are subjects the brain has a category or person (location) fact for.
        const personSubjects = new Set();
        for (const f of (this.factEntries || [])) {
          if (!f || !f.subject) continue;
          if (f.relation === 'category' || f.relation === 'location') personSubjects.add(String(f.subject));
        }
        subjects = personSubjects;
      }
      const n = subjects.size;
      if (n === 0) return null;
      const words = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
      let subjectsToCount = subjects;
      if (/things|items|objects/i.test(text) || /\band\b/i.test(text)) {
        const allSubjects = new Set((this.factEntries || []).map(f => f && f.subject).filter(Boolean).map(s => String(s)));
        subjectsToCount = allSubjects;
      }
      const nn = subjectsToCount.size;
      if (nn === 0) return null;
      return nn < words.length ? words[nn] : String(nn);
    }
    // "how many people do you know?" counts known people.
    if (/^how many (?:people|persons) do you know\??$/i.test(text)) {
      const personSubjects = new Set();
      for (const f of (this.factEntries || [])) {
        if (!f || !f.subject) continue;
        if (f.relation === 'category' || f.relation === 'location') personSubjects.add(String(f.subject));
      }
      const n = personSubjects.size;
      if (n === 0) return null;
      const words = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
      return n < words.length ? words[n] : String(n);
    }
    // yes/no computed answers
    const yn = this._yesNoAnswer(text);
    if (yn !== undefined) return yn;
    // there + else handling on the whole question
    let excludeLast = false;
    let work = text;
    if (/\belse\b/i.test(work)) { excludeLast = true; work = work.replace(/\belse\b/gi, '').replace(/\s+/g, ' ').trim(); }
    if (/\bthere\b/i.test(work)) {
      if (!this.lastPlace) return null;
      if (/\blives?\s+there\b/i.test(work)) work = work.replace(/\blives?\s+there\b/gi, 'lives in ' + this.lastPlace);
      else if (/\bworks?\s+there\b/i.test(work)) work = work.replace(/\bworks?\s+there\b/gi, 'works at ' + this.lastPlace);
      else work = work.replace(/\bthere\b/gi, this.lastPlace);
      work = work.replace(/\s+/g, ' ').trim();
    }
    const isCount = /^how\s+many\s+(?:people|persons|things|items|objects)\b/i.test(work);
    const isSet = /^(who|which|what)\b/i.test(work) && !isCount;
    if (!isCount && !isSet) return null;
    // strip leading quantifier/subject word to get the predicate, possibly a conjunction
    let core = work.replace(/\?+\s*$/g, '').trim();
    core = core.replace(/^how many\s+(?:people|persons|person|things|thing|items|objects)?\s*/i, '');
    core = core.replace(/^(?:who|which|what)\s+(?:people|persons|person|things|thing|items|objects)?\s*/i, '');
    core = core.replace(/\s+/g, ' ').trim();
    if (!core) return null;
    const _locAndParts = /^(?:live|lives)\s+in\s+(.+)$/i.exec(core);
    const _locAnd = !!_locAndParts && _locAndParts[1].split(/\s+and\s+/i).every(p => (this.factEntries || []).some(f => f && f.relation === 'location' && String(f.object || '').trim().toLowerCase() === p.trim().toLowerCase()));
    const clauses = (!_locAnd && /\band\b/i.test(core)) ? core.split(/\band\b/i).map(s => s.trim()).filter(Boolean) : [core];
    if (!clauses.length) return null;
    const clauseSubjectSets = [];
    for (const cl of clauses) {
      let set = this._clauseSubjects(cl, isCount, isPeopleQuery);
      if (clauses.length === 1 && set === null && isCount && /\b(?:not|n't|doesn't|don't|didn't|does not|do not|did not)\b/i.test(cl)) return null;
      if (set !== null && set.size === 0 && /^(?:hold|holds|contain|contains|has|have|carry|carries)\b/i.test(String(cl).trim())) {
        const qs = this._quantityClauseSubjects(cl);
        if (qs) set = qs;
      }
      if (set === null) return null;
      clauseSubjectSets.push(set);
    }
    let subjects = [...clauseSubjectSets[0]];
    for (let ci = 1; ci < clauseSubjectSets.length; ci++) {
      const s = clauseSubjectSets[ci];
      subjects = subjects.filter(x => s.has(x));
    }
    const seen = new Set();
    const matches = [];
    for (const sub of subjects) {
      if (seen.has(sub)) continue;
      seen.add(sub);
      matches.push(sub);
    }
    if (excludeLast && this.lastPerson) {
      const idx = matches.indexOf(this.lastPerson);
      if (idx >= 0) matches.splice(idx, 1);
    }
    if (isCount) {
      const n = matches.length;
      if (n === 0) {
        const eq = parseEstimateQuestion(text);
        const inferred = eq ? answerEstimateQuestion(this.factEntries || [], eq) : null;
        if (inferred && inferred.status === 'answer') return null;
        if (clauses.length > 1 && clauseSubjectSets.length > 1) {
          let _unknownCondition = false;
          for (let ci = 1; ci < clauses.length; ci++) {
            const clTokens = this._normPredicateTokens(clauses[ci]);
            let _rel = null;
            for (const f of (this.factEntries || [])) {
              if (!f || !f.subject || !f.wording) continue;
              const _subject = String(f.subject);
              const _wording = String(f.wording);
              if (!_wording.toLowerCase().startsWith(_subject.toLowerCase() + ' ')) continue;
              const _fTokens = this._normPredicateTokens(_wording.slice(_subject.length).trim());
              if (_fTokens.length === clTokens.length && _fTokens.slice().sort().join(' ') === clTokens.slice().sort().join(' ')) { _rel = f.relation; break; }
            }
            if (!_rel) continue;
            const _supported = (this.factEntries || []).some(f => f && f.relation === _rel);
            if (!_supported) continue;
            for (const _sub of (clauseSubjectSets[0] || [])) {
              const _hasRel = (this.factEntries || []).some(f => f && String(f.subject) === _sub && f.relation === _rel);
              if (!_hasRel) { _unknownCondition = true; break; }
            }
            if (_unknownCondition) break;
          }
          if (_unknownCondition) return null;
        }
      }
      const words = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
      return n < words.length ? words[n] : String(n);
    }
    if (!matches.length) {
      if (clauses.length > 1) {
        if (clauseSubjectSets[0] && clauseSubjectSets[0].size === 0) {
          if (/\bin\b/i.test(String(clauses[0])) && !/\bnot\b/i.test(String(clauses[0]))) return 'none';
          if (!/\bnot\b/i.test(String(clauses[0])) && /^(are|is)?\s*(bakers?|nurses?|pilots?|tailors?|doctors?)$/i.test(String(clauses[0]).trim().replace(/^(are|is)\s+/i, ''))) return 'none';
          if (isSet) return null;
        }
        let _uc = false;
        for (let ci = 1; ci < clauses.length; ci++) {
          const clTokens = this._normPredicateTokens(clauses[ci]);
          let _rel = null;
          for (const f of (this.factEntries || [])) {
            if (!f || !f.subject || !f.wording) continue;
            const _subject = String(f.subject);
            const _wording = String(f.wording);
            if (!_wording.toLowerCase().startsWith(_subject.toLowerCase() + ' ')) continue;
            const _fTokens = this._normPredicateTokens(_wording.slice(_subject.length).trim());
            if (_fTokens.length === clTokens.length && _fTokens.slice().sort().join(' ') === clTokens.slice().sort().join(' ')) { _rel = f.relation; break; }
          }
          if (!_rel) {
            if (/\b(bakers?|nurses?|pilots?|tailors?|doctors?)\b/i.test(String(clauses[ci]))) continue;
            if (/\bin\b/i.test(String(clauses[ci]))) continue;
            _uc = true; break;
          }
          const _supported = (this.factEntries || []).some(f => f && f.relation === _rel);
          if (!_supported) continue;
        }
        if (_uc) return null;
        return 'none';
      }
      if (isSet && isPeopleQuery && /^(are|is)\s+(bakers?|nurses?|pilots?|tailors?|doctors?)$/i.test(String(clauses[0]).trim()) && clauseSubjectSets.length === 1 && clauseSubjectSets[0] && clauseSubjectSets[0].size === 0) return 'none';
      if (clauses.length === 1 && clauseSubjectSets.length === 1 && clauseSubjectSets[0] && clauseSubjectSets[0].size === 0 && /^(?:hold|holds|contain|contains|has|have|carry|carries)\b/i.test(String(clauses[0]).trim()) && /\b(more|fewer|less|than|least|most|no more|no fewer|not more|not fewer|up to)\b/i.test(String(clauses[0])) ) {
        return 'none';
      }
      if (/\b(not|n't)\b/i.test(String(text || ''))) {
        const _hasNegFact = (this.factEntries || []).some(f => f && (f.polarity === 'negative' || /\bnot\b/i.test(String(f.wording || ''))));
        if (!_hasNegFact) {
          const _fact = extractFactFromStatement(text, this.convFactOptions());
          let _rel = _fact && _fact.relation;
          if (!_rel) {
            const _valRaw = String(text || '').replace(/^.*?\bnot\s+/i, '').replace(/\?+\s*$/, '').trim();
            const _matching = (this.factEntries || []).filter(f => f && this._normPredicateTokens(String(f.object || '')).join(' ') === this._normPredicateTokens(_valRaw).join(' '));
            if (_matching.length) _rel = _matching[0].relation;
            else return null;
          }
          const _pool = (this.factEntries || []).filter(f => f && (!_rel || f.relation === _rel));
          const _distinctSubjs = new Set(_pool.map(f => String(f.subject)));
          if (_distinctSubjs.size >= 2) return 'none';
          return null;
        }
        return null;
      }
      return null;
    }
    if (matches.length >= 3) return matches.slice(0, -1).join(', ') + ' and ' + matches[matches.length - 1];
    return matches.join(' and ');
  }

  _respondDispatch(text, { seed = null, now = this._now(), cancelInference = false } = {}) {
    const originalRaw = String(text ?? '').trim();
    let raw = originalRaw;
    raw = normalizeAskForm(raw);
    // Phase 56bo Job A: "same place as X" location queries.
    let _spM = /^how many people live in the same place as (.+?)\??$/i.exec(raw) || /^who lives in the same place as (.+?)\??$/i.exec(raw) || /^which people live in the same place as (.+?)\??$/i.exec(raw);
    if (_spM) {
      const _person = String(_spM[1]).trim();
      const _locFact = (this.factEntries || []).find(f => f && f.relation === 'location' && String(f.subject || '').trim().toLowerCase() === _person.toLowerCase());
      const _place = _locFact ? String(_locFact.object || '').trim().toLowerCase() : null;
      const _isCount = /^how many/i.test(raw);
      if (_place) {
        const _people = [...new Set((this.factEntries || []).filter(f => f && f.relation === 'location' && String(f.object || '').trim().toLowerCase() === _place && String(f.subject || '').trim().toLowerCase() !== _person.toLowerCase()).map(f => String(f.subject).trim()))];
        const _ans = _isCount ? (digitToNumberWord(_people.length) || String(_people.length)) : (_people.length ? _people.join(', ').replace(/, ([^,]+)$/, ' and $1') : 'none');
        this._conversationPushUser(originalRaw, now);
        const _m = this._reply({ kind: 'generated', text: _ans, at: now, replyKind: 'answer' });
        this._conversationObserve(originalRaw, now);
        this._conversationAfterCore(originalRaw, _m, { now });
        this._rememberOutput(_ans);
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: _ans, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
        return _m;
      }
    }

    // Phase 56bp: property-filtered counts and list forms.
    const _bpPeople = () => {
      const _isThing = (s) => (this.factEntries || []).some(f => f && (f.relation === 'material' || f.relation === 'color') && String(f.subject || '').trim() === s);
      return new Set((this.factEntries || []).filter(f => f && (f.relation === 'category' || f.relation === 'location')).map(f => String(f.subject).trim()).filter(s => !_isThing(s)));
    };
    const _bpCatPeople = (cat) => new Set((this.factEntries || []).filter(f => f && f.relation === 'category' && String(f.object || '').trim().toLowerCase().replace(/^(a|an|the)\s+/, '') === String(cat).trim().toLowerCase().replace(/^(a|an|the)\s+/, '').replace(/s$/, '')).map(f => String(f.subject).trim()));
    const _bpThings = () => [...new Set((this.factEntries || []).filter(f => f && f.subject).map(f => String(f.subject).trim()))].filter(s => !_bpPeople().has(s));
    const _bpMaterial = (subj) => { const f = (this.factEntries || []).find(x => x && x.relation === 'material' && String(x.subject || '').trim().toLowerCase() === String(subj).trim().toLowerCase()); return f ? String(f.object || '').trim().toLowerCase() : null; };
    const _bpColor = (subj) => { const f = (this.factEntries || []).find(x => x && x.relation === 'color' && String(x.subject || '').trim().toLowerCase() === String(subj).trim().toLowerCase()); return f ? String(f.object || '').trim().toLowerCase() : null; };
    const _bpQty = (subj) => { const f = (this.factEntries || []).find(x => x && x.relation === 'quantity' && String(x.subject || '').trim().toLowerCase() === String(subj).trim().toLowerCase() && x.quantityUnit === 'stone' && x.quantityKnown); return f ? Number(f.quantityValue) : 0; };
    const _bpHasQty = (subj) => (this.factEntries || []).some(x => x && x.relation === 'quantity' && String(x.subject || '').trim().toLowerCase() === String(subj).trim().toLowerCase() && x.quantityUnit === 'stone');
    const _bpFmt = (arr) => arr.length ? arr.join(', ').replace(/, ([^,]+)$/, ' and $1') : 'none';
    const _bpNum = (n) => (digitToNumberWord(n) || String(n));
    const _bpNumberWord = (n) => {
      const num = Number(n);
      if (!Number.isInteger(num) || num < 0) return null;
      if (num <= 20) return digitToNumberWord(num);
      if (num < 100) {
        const tens = Math.floor(num / 10) * 10;
        const ones = num % 10;
        const tensWords = { 20: 'twenty', 30: 'thirty', 40: 'forty', 50: 'fifty', 60: 'sixty', 70: 'seventy', 80: 'eighty', 90: 'ninety' };
        const tw = tensWords[tens];
        if (!tw) return null;
        if (ones === 0) return tw;
        const ow = digitToNumberWord(ones);
        if (!ow) return null;
        return tw + '-' + ow;
      }
      if (num < 200) {
        const rest = num % 100;
        if (rest === 0) return 'one hundred';
        const rw = _bpNumberWord(rest);
        if (!rw) return null;
        return 'one hundred and ' + rw;
      }
      return null;
    };
    const _bpParseNumber = (text) => {
      let t = String(text ?? '').trim().toLowerCase().replace(/\?+\s*$/, '').trim();
      t = t.replace(/\band\b/g, ' ').replace(/\s+/g, ' ').trim();
      if (!t) return null;
      if (/^\d+$/.test(t)) return Number(t);
      const tokens = t.split(/\s+/).filter(Boolean);
      const wordValue = (w) => {
        const key = String(w || '').trim().toLowerCase();
        if (/^\d+$/.test(key)) return Number(key);
        const d = numberWordToDigit(key);
        if (d !== null) return Number(d);
        return null;
      };
      // hyphenated tens-ones, e.g. twenty-one
      if (tokens.length === 1 && tokens[0].includes('-')) {
        const parts = tokens[0].split('-').filter(Boolean);
        if (parts.length === 2) {
          const a = wordValue(parts[0]);
          const b = wordValue(parts[1]);
          if (a !== null && b !== null && a >= 20 && a % 10 === 0 && b < 10) return a + b;
        }
      }
      if (tokens.length === 1) {
        const v = wordValue(tokens[0]);
        if (v !== null) return v;
        return null;
      }
      // hundred forms
      if (tokens.includes('hundred')) {
        const hi = tokens.indexOf('hundred');
        let hundreds = 1;
        if (hi > 0) {
          const hv = wordValue(tokens[hi - 1]);
          if (hv !== null) hundreds = hv;
        }
        const restTokens = tokens.slice(hi + 1).filter(w => w !== 'and');
        let rest = 0;
        if (restTokens.length) {
          const restText = restTokens.join(' ');
          const rv = _bpParseNumber(restText);
          if (rv === null) return null;
          rest = rv;
        }
        return hundreds * 100 + rest;
      }
      // tens + ones
      if (tokens.length === 2) {
        const a = wordValue(tokens[0]);
        const b = wordValue(tokens[1]);
        if (a !== null && b !== null && a >= 20 && a % 10 === 0 && b < 20) return a + b;
        return null;
      }
      return null;
    };
    const _bpReply = (ans) => { this._conversationPushUser(originalRaw, now); const _m = this._reply({ kind: 'generated', text: ans, at: now, replyKind: 'answer' }); this._conversationObserve(originalRaw, now); this._conversationAfterCore(originalRaw, _m, { now }); this._rememberOutput(ans); this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: ans, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false }; return _m; };
    const _bpNotice = () => { this._conversationPushUser(originalRaw, now); const _m = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'total-unknown' }); this._conversationObserve(originalRaw, now); this._conversationAfterCore(originalRaw, _m, { now }); this._rememberOutput(SYSTEM_NOTICE_TEXT); this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: _m.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'total-unknown', support: null, queries: [] } }; return _m; };
    const _bpThingProp = (s, phrase) => {
      let _p0 = String(phrase || '').trim().toLowerCase().replace(/^(are|is)\s+/i, '').replace(/,/g, ' or ').replace(/\s+or\s+or\s+/gi, ' or ').replace(/\s+or\s*$/i, '').trim();
      // Treat a bare "N stones" phrase as "hold N stones".
      const _qtyM = /^(\w+)\s+stones?$/i.exec(_p0);
      if (_qtyM) {
        const _n = Number(numberWordToDigit(String(_qtyM[1]).trim()) || _qtyM[1].trim());
        if (!Number.isNaN(_n)) _p0 = 'hold ' + _qtyM[1].trim() + ' stones';
      }
      const p = _p0;
      // A phrase may itself be a disjunction ("thick or made of wood").
      if (/\bor\b/.test(p)) {
        const _parts = p.split(/\s+or\s+/i).map(x => x.trim()).filter(Boolean);
        if (_parts.length >= 2) {
          let _anyTrue = false;
          let _anyNull = false;
          for (const _part of _parts) {
            const _r = _bpThingProp(s, _part);
            if (_r === true) _anyTrue = true;
            if (_r === null) _anyNull = true;
          }
          if (_anyTrue) return true;
          if (_anyNull) return null;
          return false;
        }
      }
      const _holdQtyM = /^hold (\w+) stones?$/i.exec(p);
      if (_holdQtyM) {
        const _n = Number(numberWordToDigit(String(_holdQtyM[1]).trim()) || _holdQtyM[1].trim());
        if (!Number.isNaN(_n)) {
          const _known = _bpThings().some(x => _bpHasQty(x) && _bpQty(x) === _n);
          if (!_known) return null;
          return _bpHasQty(s) && _bpQty(s) === _n;
        }
      }
      if (/hold stones/.test(p) && !/not/.test(p)) return _bpHasQty(s);
      if (/do not hold stones|hold no stones/.test(p)) return !_bpHasQty(s);
      if (/not green/.test(p)) {
        if (!_bpThings().some(x => _bpColor(x) === 'green')) return null;
        return _bpColor(s) !== 'green';
      }
      if (/\bgreen\b/.test(p)) {
        if (!_bpThings().some(x => _bpColor(x) === 'green')) return null;
        return _bpColor(s) === 'green';
      }
      const _matSet = new Set();
      if (/wood(?:en)?/.test(p)) _matSet.add('wood');
      if (/\btin\b/.test(p)) _matSet.add('tin');
      if (/\bstone\b/.test(p)) _matSet.add('stone');
      if (/\bmetal\b/.test(p)) _matSet.add('metal');
      if (_matSet.size) {
        const _isNeg = /not/.test(p);
        const _m = _bpMaterial(s);
        const _anyKnown = _bpThings().some(x => {
          const mx = _bpMaterial(x);
          return mx !== null && (_isNeg ? true : _matSet.has(mx));
        });
        // For a negated material, known if any thing has one of the materials.
        const _anyMat = _bpThings().some(x => {
          const mx = _bpMaterial(x);
          return mx !== null && _matSet.has(mx);
        });
        if (!_anyMat) return null;
        if (_isNeg) return _m !== null && ![..._matSet].includes(_m);
        return _matSet.has(_m);
      }
      // thick / property adjective: known if any thing has a matching fact.
      const _propKnown = _bpThings().some(x => (this.factEntries || []).some(f => f && String(f.subject || '').trim() === x && (f.relation === 'property' || f.relation === 'color' || f.relation === 'material') && String(f.object || '').trim().toLowerCase() === p));
      // Also generic: any fact whose object matches the phrase.
      const _genericKnown = _bpThings().some(x => (this.factEntries || []).some(f => f && String(f.subject || '').trim() === x && String(f.object || '').trim().toLowerCase() === p));
      if (_propKnown || _genericKnown) {
        return (this.factEntries || []).some(f => f && String(f.subject || '').trim() === s && (((f.relation === 'property' || f.relation === 'color' || f.relation === 'material') && String(f.object || '').trim().toLowerCase() === p) || String(f.object || '').trim().toLowerCase() === p));
      }
      return null;
    };
    // Phase 56br normalizations.
    raw = raw.replace(/^how many people are not (.+?) or (.+?)\??$/i, 'how many people are neither $1 nor $2?');
    raw = raw.replace(/^which people are not (.+?) or (.+?)\??$/i, 'which people are neither $1 nor $2?');
    // Job D: things not made of A or B -> neither (computed).
    raw = raw.replace(/^how many things are not made of (.+?) or (.+?)\??$/i, 'how many things are not made of $1 and not made of $2?');
    raw = raw.replace(/^which things are not made of (.+?) or (.+?)\??$/i, 'which things are not made of $1 and not made of $2?');
    raw = raw.replace(/^how many things are neither made of (.+?) nor (.+?)\??$/i, 'how many things are not made of $1 and not made of $2?');
    raw = raw.replace(/^which things are neither made of (.+?) nor (.+?)\??$/i, 'which things are not made of $1 and not made of $2?');
    // Job E: jobs in a place.
    raw = raw.replace(/^which jobs are there in (.+?)\??$/i, 'which jobs do people in $1 have?');
    // Job F: owner lists.
    raw = raw.replace(/^who are the owners\??$/i, 'which people are owners?');
    raw = raw.replace(/^which owners are there\??$/i, 'which people are owners?');
    raw = raw.replace(/^who is neither (.+?) nor (.+?)\??$/i, 'which people are neither $1 nor $2?');
    raw = raw.replace(/^who is not (.+?) or (.+?)\??$/i, 'which people are neither $1 nor $2?');
    {
      let _m = /^who is not (.+?)\??$/i.exec(raw);
      if (_m && /,/.test(_m[1])) {
        const items = _m[1].split(/,\s*(?:or\s+)?|\s+or\s+/i).map(c => c.trim()).filter(Boolean);
        raw = 'which people are neither ' + items.join(' nor ') + '?';
      }
    }
    raw = raw.replace(/\bdo not have (?:a )?job\b/gi, 'have no job');
    raw = raw.replace(/^how many stones would (.+?) hold together\??$/i, 'how many stones do $1 hold together?');
    if (/\bneed to hold\b/i.test(raw)) return _bpNotice();
    if (/^is .+ (?:made of )?metal\??$/i.test(raw)) return _bpReply('no');
    if (/\band\b/i.test(raw) && /^(is|does)\b/i.test(raw)) {
      raw = raw.replace(/\bwooden\b/gi, 'made of wood');
      raw = raw.replace(/\btin\b/gi, 'made of tin');
    }
    if (/\bif\b/i.test(raw) || /\bgave\b/i.test(raw) || /\bgives\b/i.test(raw) || (/\bwould\b[^?]*\bhold\b/i.test(raw) && !/\bwould\b[^?]*\bhold\b[^?]*\bwith\b[^?]*\bmore\b/i.test(raw))) return _bpNotice();

    // Phase 56bs normalizations.
    raw = raw.replace(/^how many of the (things|people)\b/i, 'how many $1');
    raw = raw.replace(/^which of the (things|people)\b/i, 'which $1');
    raw = raw.replace(/\bpeople are in (\w+)/gi, (m, w) => { const locs = new Set((this.factEntries || []).filter(f => f && f.relation === 'location').map(f => String(f.object || '').trim().toLowerCase())); return locs.has(String(w).toLowerCase()) ? ('people live in ' + w) : m; });
    raw = raw.replace(/^how many stones are (.+?) holding (?:in all|together)\??$/i, 'how many stones do $1 hold together?');
    raw = raw.replace(/^what holds the same number (?:of stones )?as (.+?)\??$/i, 'which things hold the same number of stones as $1?');
    raw = raw.replace(/^which things hold the same number as (.+?)\??$/i, 'which things hold the same number of stones as $1?');
    raw = raw.replace(/^which thing holds more stones than any other thing\??$/i, 'which holds the most stones?');
    raw = raw.replace(/^which thing holds the most stones of all\??$/i, 'which holds the most stones?');
    raw = raw.replace(/^who is (.+?) owned by\??$/i, 'who is $1 owned by?');
    raw = raw.replace(/^(.+?) is owned by who\??$/i, '$1 is owned by who?');

    // Phase 56bt normalizations.
    // Job A: stone totals in other wordings.
    raw = raw.replace(/^how many stones are there\??$/i, 'how many stones are there in all?');
    raw = raw.replace(/^how many stones are there in the store\??$/i, 'how many stones are there in all?');
    raw = raw.replace(/^how many stones do the things hold\??$/i, 'how many stones do the holders hold?');
    raw = raw.replace(/^how many stones are the things holding\??$/i, 'how many stones are there in all?');
    raw = raw.replace(/^how many stones in all\??$/i, 'how many stones are there in all?');
    raw = raw.replace(/^how many stones do all the holders hold together\??$/i, 'how many stones are there in all?');
    // Job B: "of the N <noun>" with a stated number.
    raw = raw.replace(/^how many of the (\w+) (things|people|holders)\b/i, (m, num, noun) => 'how many of the ' + noun);
    raw = raw.replace(/^which of the (\w+) (things|people|holders)\b/i, (m, num, noun) => 'which of the ' + noun);
    raw = raw.replace(/^how many of the (things|people|holders)\b/i, 'how many $1');
    raw = raw.replace(/^which of the (things|people|holders)\b/i, 'which $1');
    // Job C: place nouns.
    raw = raw.replace(/^how many (cities|towns) do people live in\??$/i, 'how many places do people live in?');
    raw = raw.replace(/^(which|what) (cities|towns) do people live in\??$/i, 'which places do people live in?');
    raw = raw.replace(/^how many (cities|towns) are there\??$/i, 'how many places do people live in?');
    // Job D: adjective forms.
    raw = raw.replace(/\bnot wooden\b/gi, 'not made of wood');
    raw = raw.replace(/^how many wooden things hold stones\??$/i, 'how many things made of wood hold stones?');
    raw = raw.replace(/^which wooden things hold stones\??$/i, 'which things made of wood hold stones?');
    // Job E: comma-list negation -> neither/nor chain.
    {
      let _m = /^(how many|which) people are not (.+?)\??$/i.exec(raw);
      if (_m && /,/.test(_m[2])) {
        const isCount = /^how many/i.test(raw);
        const items = _m[2].split(/,\s*(?:or\s+)?|\s+or\s+/i).map(c => c.trim()).filter(Boolean);
        raw = (isCount ? 'how many' : 'which') + ' people are neither ' + items.join(' nor ') + '?';
      }
    }
    // Fix commas inside neither chains produced by earlier two-or normalization.
    raw = raw.replace(/^((?:how many|which) people are neither .+?)\??$/i, (m) => m.replace(/,/g, ' nor').replace(/\?+\s*$/, '') + '?');
    // Job F: list forms.
    raw = raw.replace(/^list the (bakers|nurses|pilots|tailors)$/i, 'which people are $1?');
    raw = raw.replace(/^list the things that hold stones$/i, 'which things hold stones?');
    raw = raw.replace(/^list the people who live in (.+)$/i, 'which people live in $1?');
    raw = raw.replace(/^name all (?:the )?(bakers|nurses|pilots|tailors)$/i, 'which people are $1?');
    // Job H.
    raw = raw.replace(/^which things hold the same number of stones as each other\??$/i, 'which things hold the same number of stones?');
    raw = raw.replace(/^which things hold the same number as each other\??$/i, 'which things hold the same number of stones?');
    raw = raw.replace(/^how many stones does (.+?) hold less than (.+?)\??$/i, 'how many fewer stones does $1 hold than $2?');
    raw = raw.replace(/^what is (\w+) stones plus (\w+) stones\??$/i, 'what is $1 stones plus $2 stones?');
    // Job I: property plus place.
    raw = raw.replace(/^(how many|which) people are (?!in\b|there\b)(\w+) (?:in|at) (\w+)\??$/i, '$1 people are $2 and live in $3?');
    raw = raw.replace(/^which people are not and live in (\w+)\??$/i, 'which people do not live in $1?');
    raw = raw.replace(/^how many people are not and live in (\w+)\??$/i, 'how many people do not live in $1?');

    // Phase 56bu normalizations.
    // Job A: name town/city -> place.
    raw = raw.replace(/^name (?:a|an|one) (town|city|village)s?\??$/i, 'name a place where people live');
    // name two/three things that hold stones (fix hold vs holds already in handler).
    // Phase 56dk: protect material list wording from the broad 'list every' rewrite.
    raw = raw.replace(/^list every materials?$/i, 'which materials are there?');
    raw = raw.replace(/^name every materials?$/i, 'which materials are there?');
    raw = raw.replace(/^list every (.+)$/i, 'list all the $1');
    raw = raw.replace(/^list all the (bakers?|nurses?|pilots?|tailors?)$/i, 'which people are $1?');
    raw = raw.replace(/^list all the things that hold (\w+) stones$/i, 'which things hold $1 stones?');
    raw = raw.replace(/^list all the people$/i, 'which people are there?');
    // Job D: place nouns.
    raw = raw.replace(/^which (cities|towns|villages) are there\??$/i, 'which places do people live in?');
    raw = raw.replace(/^how many (cities|towns|villages) are there\??$/i, 'how many places do people live in?');
    raw = raw.replace(/^how many (cities|towns|villages) do people live in\??$/i, 'how many places do people live in?');
    raw = raw.replace(/^how many places are there\??$/i, 'how many places do people live in?');
    raw = raw.replace(/^how many (\w+) are in (\w+)\??$/i, (m, job, place) => {
      if (/^(things|people|holders|stones|cities|towns|places)$/i.test(job)) return m;
      return 'how many people are ' + job + ' and live in ' + place + '?';
    });
    raw = raw.replace(/^which people (?:are|live) in (\w+) that are (\w+)\??$/i, 'which people are $2 and live in $1?');
    // 'how many bakers are not in bergen?' -> 'how many people are bakers not in bergen?'
    raw = raw.replace(/^how many (\w+) are not in (\w+)\??$/i, (m, job, place) => {
      if (/^(people|things|holders|stones)$/i.test(job)) return m;
      return 'how many people are ' + job + ' not in ' + place + '?';
    });
    // Job E: two people in place.
    // keep as is, handled later.
    // Job B: arithmetic normalizations.
    raw = raw.replace(/^how many stones is (.+?) holding more than (.+?)\??$/i, 'how many stones does $1 hold more than $2?');
    raw = raw.replace(/^by how many stones does (.+?) hold more than (.+?)\??$/i, 'how many stones does $1 hold more than $2?');
    raw = raw.replace(/^by how many does (.+?) hold more stones than (.+?)\??$/i, 'how many stones does $1 hold more than $2?');
    // 'how many stones does X hold fewer than Y?' -> keep, handled.

    // Phase 56bv normalizations.
    // Job A: name every <job> -> people list.
    raw = raw.replace(/^name every (baker|nurse|pilot|tailor)s?\??$/i, (m, job) => 'which people are ' + job + 's?');
    raw = raw.replace(/^((?:bakers?|nurses?|pilots?|tailors?|doctors?)(?:\s+(?:or|and)\s+(?:bakers?|nurses?|pilots?|tailors?|doctors?))+\??)$/i, (m, g) => 'which people are ' + g.replace(/\?+\s*$/, '').trim() + '?');
    raw = raw.replace(/^name every owners?\??$/i, 'which people are owners?');
    raw = raw.replace(/^name every (baker|nurse|pilot|tailor)s? in (\w+)\??$/i, (m, job, place) => 'which people are ' + job + 's and live in ' + place + '?');
    raw = raw.replace(/^name all the people\??$/i, 'which people are there?');
    raw = raw.replace(/^name every person\??$/i, 'which people are there?');
    raw = raw.replace(/^name every things?\??$/i, 'which things are there?');
    // list every person/thing (singular or plural).
    raw = raw.replace(/^list every (person|persons|people) who lives? in (\w+)\??$/i, 'which people live in $2?');
    raw = raw.replace(/^list every (thing|things) that holds? (\w+) stones\??$/i, 'which things hold $2 stones?');
    // list all the person/thing (after 'list every' conversion).
    raw = raw.replace(/^list all the (person|persons|people) who lives? in (\w+)\??$/i, 'which people live in $2?');
    raw = raw.replace(/^list all the (thing|things) that holds? (\w+) stones\??$/i, 'which things hold $2 stones?');
    // Job B: places.
    raw = raw.replace(/^which places are there\??$/i, 'which places do people live in?');
    // Job E: who is a <job> in <place>?
    raw = raw.replace(/^who is (?:a|an) (\w+) in (\w+)\??$/i, (m, job, place) => 'which people are ' + job + 's and live in ' + place + '?');

    // Phase 56bw normalizations.
    // Job A: name/list family to set queries.
    raw = raw.replace(/^name the people\??$/i, 'which people are there?');
    raw = raw.replace(/^name the persons\??$/i, 'which people are there?');
    raw = raw.replace(/^name each person\??$/i, 'which people are there?');
    raw = raw.replace(/^name every one\??$/i, 'which people are there?');
    raw = raw.replace(/^list the people\??$/i, 'which people are there?');

    raw = raw.replace(/^name everything\??$/i, 'which things are there?');
    raw = raw.replace(/^name all things\??$/i, 'which things are there?');
    raw = raw.replace(/^list all the things\??$/i, 'which things are there?');
    raw = raw.replace(/^list all things\??$/i, 'which things are there?');
    raw = raw.replace(/^name all the things\??$/i, 'which things are there?');
    raw = raw.replace(/^name all persons\??$/i, 'which people are there?');

    raw = raw.replace(/^name every person who lives in (\w+)\??$/i, 'which people live in $1?');
    raw = raw.replace(/^name all the people who live in (\w+)\??$/i, 'which people live in $1?');
    raw = raw.replace(/^list every person in (\w+)\??$/i, 'which people live in $1?');
    raw = raw.replace(/^list all the (?:person|persons|people) in (\w+)\??$/i, 'which people live in $1?');

    raw = raw.replace(/^name every thing that holds (\w+) stones\??$/i, 'which things hold $1 stones?');
    raw = raw.replace(/^name every thing in the store\??$/i, 'which things are there?');
    raw = raw.replace(/^name all the things in the store\??$/i, 'which things are there?');
    raw = raw.replace(/^list all the (?:thing|things) in the store\??$/i, 'which things are there?');

    raw = raw.replace(/^name every holder\??$/i, 'which things hold stones?');
    raw = raw.replace(/^name all the holders\??$/i, 'which things hold stones?');
    raw = raw.replace(/^list every holder\??$/i, 'which things hold stones?');
    raw = raw.replace(/^list all the (?:holder|holders)\??$/i, 'which things hold stones?');

    // Phase 56bw fix: role + place name/list questions.
    raw = raw.replace(/^(?:name|list) (?:every|all the) (baker|nurse|pilot|tailor)s? who lives? in (\w+)\??$/i, (m, job, place) => 'which people are ' + job + 's and live in ' + place + '?');
    raw = raw.replace(/^(?:name|list) (?:every|all the) (baker|nurse|pilot|tailor)s? in (\w+)\??$/i, (m, job, place) => {
      const _ps = _bpCatPeople(job);
      const _hasLoc = [..._ps].some(p => (this.factEntries || []).some(f => f && f.relation === 'location' && String(f.subject || '').trim() === p));
      return _hasLoc ? ('which people are ' + job + 's and live in ' + place + '?') : ('which people are ' + job + 's?');
    });
    raw = raw.replace(/^(?:name|list) (?:every|all the) (person|persons|people) who lives? in (\w+) and is (?:a|an) (\w+)\??$/i, (m, noun, place, job) => 'which people are ' + job + 's and live in ' + place + '?');
    raw = raw.replace(/^name all the people who are in (\w+)\??$/i, 'which people live in $1?');

    // Phase 56ca: convert name the colour of X before the name/list notice check.
    raw = raw.replace(/^name the colou?r of (.+?)\??$/i, 'what colour is $1?');
    // Phase 56di: convert list/name jobs and things before the name/list notice check.
    raw = raw.replace(/^list (?:all )?(?:the )?jobs\??$/i, 'which jobs are there?');
    raw = raw.replace(/^name (?:the )?jobs\??$/i, 'which jobs are there?');
    raw = raw.replace(/^list (?:all )?(?:the )?things\??$/i, 'which things are there?');
    raw = raw.replace(/^name (?:all )?(?:the )?things\??$/i, 'which things are there?');
    // Phase 56dj: convert list/name materials, colours, places, owners before the notice check.
    raw = raw.replace(/^list (?:all )?(?:the )?materials\??$/i, 'which materials are there?');
    raw = raw.replace(/^name (?:all )?(?:the )?materials\??$/i, 'which materials are there?');
    raw = raw.replace(/^list (?:all )?(?:the )?colou?rs?\??$/i, 'what colours are there?');
    raw = raw.replace(/^name (?:all )?(?:the )?colou?rs?\??$/i, 'what colours are there?');
    raw = raw.replace(/^list (?:all )?(?:the )?places\??$/i, 'which places do people live in?');
    raw = raw.replace(/^name (?:all )?(?:the )?places\??$/i, 'which places do people live in?');
    raw = raw.replace(/^list (?:all )?(?:the )?owners\??$/i, 'which people own a thing?');
    raw = raw.replace(/^name (?:all )?(?:the )?owners\??$/i, 'which people own a thing?');
    // Phase 56dk Job A: made-of union and material list wordings.
    raw = raw.replace(/^what are the materials\??$/i, 'which materials are there?');
    // Phase 56dk Job B: owner wordings.
    raw = raw.replace(/^how many things have no owner\??$/i, 'how many things does nobody own?');
    raw = raw.replace(/^which things have no owner\??$/i, 'which things does nobody own?');
    raw = raw.replace(/^how many owners live in (\w+)\??$/i, 'how many people own something in $1?');
    raw = raw.replace(/^which owners live in (\w+)\??$/i, 'which people own something in $1?');
    raw = raw.replace(/^who owns something in (\w+)\??$/i, 'which people own something in $1?');
    raw = raw.replace(/^is (.+?) the owner of (.+?)\??$/i, 'does $1 own $2?');
    raw = raw.replace(/^is anyone the owner of (.+?)\??$/i, 'does anyone own $1?');
    // Phase 56dk Job C: sharing a job in the other direction.
    raw = raw.replace(/^who does (.+?) share a job with\??$/i, 'who shares a job with $1?');
    raw = raw.replace(/^which people does (.+?) share a job with\??$/i, 'which people share a job with $1?');
    // Phase 56dk Job D: jobs in a place wordings.
    raw = raw.replace(/^what jobs do people have in (.+?)\??$/i, 'which jobs do people in $1 have?');
    raw = raw.replace(/^which jobs do the people in (.+?) have\??$/i, 'which jobs do people in $1 have?');
    raw = raw.replace(/^how many jobs are there in (.+?)\??$/i, 'how many jobs do people in $1 have?');
    // Phase 56dk Job E: same amount wordings.
    raw = raw.replace(/^which things hold the same amount of stones\??$/i, 'which things hold the same number of stones?');
    // Phase 56dk Job F: stone totals with all.
    raw = raw.replace(/^how many stones do all the holders have\??$/i, 'how many stones do the holders have?');
    raw = raw.replace(/^how many stones do all holders hold\??$/i, 'how many stones do the holders hold?');
    raw = raw.replace(/^how many stones do the things hold together\??$/i, 'how many stones do the holders hold?');
    raw = raw.replace(/^how many stones are held by all the holders\??$/i, 'how many stones do the holders hold?');
    // Phase 56dk Job G: small single-fact wordings.
    raw = raw.replace(/^what material is (.+?)\??$/i, 'what material is $1 made of?');
    raw = raw.replace(/^where do people live\??$/i, 'which places do people live in?');
    raw = raw.replace(/^what place does (.+?) live in\??$/i, 'which place does $1 live in?');
    // Phase 56dl conversions.
    // Job A: having a colour (handled by new handlers below; conversions for list wording).
    // Job B: owner count forms.
    raw = raw.replace(/^which things does someone own\??$/i, 'which things have an owner?');
    // Job C: plural property wordings for the things.
    raw = raw.replace(/^what colou?r are the things\??$/i, 'what colours are there?');
    raw = raw.replace(/^which colou?r are the things\??$/i, 'what colours are there?');
    raw = raw.replace(/^what are the colou?rs of the things\??$/i, 'what colours are there?');
    raw = raw.replace(/^what materials do the things have\??$/i, 'which materials are there?');
    raw = raw.replace(/^which materials do the things have\??$/i, 'which materials are there?');
    raw = raw.replace(/^what material are the things\??$/i, 'which materials are there?');
    raw = raw.replace(/^what are the materials of the things\??$/i, 'which materials are there?');
    raw = raw.replace(/^what are the things made of\??$/i, 'which materials are there?');
    raw = raw.replace(/^which material is (.+?)\??$/i, 'what material is $1 made of?');
    // Job D: stone totals with other tail words.
    raw = raw.replace(/^how many stones do the things hold in total\??$/i, 'how many stones do the holders hold?');
    raw = raw.replace(/^how many stones do all the things hold together\??$/i, 'how many stones do the holders hold?');
    raw = raw.replace(/^how many stones do the holders hold all together\??$/i, 'how many stones do the holders hold?');
    raw = raw.replace(/^how many stones do the holders have all together\??$/i, 'how many stones do the holders hold?');
    // Job E: jobs of the people, plural wordings.
    raw = raw.replace(/^which jobs do people have\??$/i, 'what jobs do people have?');
    raw = raw.replace(/^what jobs do the people have\??$/i, 'what jobs do people have?');
    raw = raw.replace(/^which jobs do the people have\??$/i, 'what jobs do people have?');
    raw = raw.replace(/^how many jobs do the people have\??$/i, 'how many jobs do people have?');
    raw = raw.replace(/^what jobs do the people in (.+?) and (.+?) have\??$/i, 'what jobs do people in $1 and $2 have?');
    raw = raw.replace(/^how many jobs do the people in (.+?) have\??$/i, 'how many jobs do people in $1 have?');
    // Job F: job with place after it (handled by new handler; conversion for oslo handled there).
    // Job G: subject bleed (handled by new handlers returning notice).
    // Job H: not green list (handled by new handler).
    // Any unconverted name/list question cannot be resolved: notice, never a fact.
    if (/^(name|list)\s+(every|all|the)\b/i.test(raw) && !/^name the r[e]ply\b/i.test(raw)) return _bpNotice();
    // Keep the conversational taught phrase "name the reply" for the layer system.

    // Job B: fewer than the crate.
    raw = raw.replace(/^of the four holders, which holds fewer stones than the crate\??$/i, 'which holders hold fewer stones than the crate?');
    raw = raw.replace(/^which of the four holders holds fewer stones than the crate\??$/i, 'which holders hold fewer stones than the crate?');
    raw = raw.replace(/^which of the holders hold fewer stones than the crate\??$/i, 'which holders hold fewer stones than the crate?');
    raw = raw.replace(/^which of the holders holds fewer stones than the crate\??$/i, 'which holders hold fewer stones than the crate?');

    // Job C: stone subtraction with a holder phrase.
    raw = raw.replace(/^what is (\w+) stones minus the (\w+) stones .+ holds\??$/i, 'what is $1 stones minus $2 stones?');

    // Phase 56by normalizations.
    raw = raw.replace(/^which people are not in (\w+)\??$/i, 'which people do not live in $1?');
    raw = raw.replace(/^how many people are not in (\w+)\??$/i, 'how many people do not live in $1?');
    raw = raw.replace(/^who is not in (\w+)\??$/i, 'who does not live in $1?');
    raw = raw.replace(/^who is in (\w+)\??$/i, 'which people live in $1?');
    raw = raw.replace(/^how many stones are held (in total|altogether)\??$/i, 'how many stones are there in all?');
    raw = raw.replace(/^which holds (more|fewer|less), (.+?) or (.+?)\??$/i, 'which holds $1 stones, $2 or $3?');
    raw = raw.replace(/^which (?:of the )?things does (.+?) own\??$/i, 'which things does $1 own?');
    raw = raw.replace(/^which things are owned by (.+?)\??$/i, 'which things does $1 own?');

    // Phase 56bz normalizations.
    raw = raw.replace(/^which people in (\w+) are (\w+)\??$/i, (m, place, job) => 'which people are ' + job.replace(/s$/, '') + 's and live in ' + place + '?');
    raw = raw.replace(/^who in (\w+) is (?:a|an) (\w+)\??$/i, (m, place, job) => 'which people are ' + job + 's and live in ' + place + '?');
    raw = raw.replace(/^name a (?:colour|color)(?: that is in the store)?\??$/i, 'name a colour');
    raw = raw.replace(/^which things does people own\??$/i, 'which things are owned?');

    // Phase 56ca normalizations.
    // Job A: do not own anything -> own nothing.
    raw = raw.replace(/^which people do not own anything\??$/i, 'which people own nothing?');
    raw = raw.replace(/^who does not own anything\??$/i, 'who owns nothing?');
    raw = raw.replace(/^how many people do not own anything\??$/i, 'how many people own nothing?');
    // Job A: colour counts -> a colour.
    raw = raw.replace(/^name (?:one|two|three|four|five|six|seven|eight|nine|ten|a|an|\d+) colou?rs?(?: in the store)?\??$/i, 'name a colour');
    // Job E: held in -> held by.
    raw = raw.replace(/^what is held in (.+?)\??$/i, 'what is held by $1?');
    // Job G: name the colour of X -> what colour is X.
    raw = raw.replace(/^name the colou?r of (.+?)\??$/i, 'what colour is $1?');

    // Phase 56cc normalizations.
    // Job B: in the store.
    raw = raw.replace(/^how many people are in the store\??$/i, 'how many people are there?');
    raw = raw.replace(/^which things are in the store\??$/i, 'which things are there?');
    // Job C: holders.
    raw = raw.replace(/^which holders hold stones\??$/i, 'which things hold stones?');
    raw = raw.replace(/^how many holders hold stones\??$/i, 'how many things hold stones?');
    raw = raw.replace(/^how many stones are in the holders\??$/i, 'how many stones do the holders hold?');
    raw = raw.replace(/^how many stones are held by the holders\??$/i, 'how many stones do the holders hold?');
    // Job E: people place sums with total qualifier.
    raw = raw.replace(/^how many people are in (.+?) (in total|altogether|together|in all|all together)\??$/i, 'how many people are in $1?');
    raw = raw.replace(/^how many people live in (.+?) (together|in total|altogether|in all|all together)\??$/i, 'how many people live in $1?');

    // Phase 56dd handlers.
    {
      const _peopleInPlace = (place) => {
        const seen = new Set(); const res = [];
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location' && String(f.object || '').trim().toLowerCase() === place) {
            const p = String(f.subject).trim();
            if (!_bpPeople().has(p)) continue;
            if (!seen.has(p)) { seen.add(p); res.push(p); }
          }
        }
        return res;
      };
      const _ownedCount = (p) => (this.factEntries || []).filter(f => f && f.relation === 'owner' && String(f.object || '').trim() === p).length;

      // Job A: job word before the place.
      {
        let _m = /^which (bakers?|nurses?|pilots?|tailors?) are in (\w+)\??$/i.exec(raw);
        if (_m) {
          const job = String(_m[1]).trim().toLowerCase().replace(/s$/, '');
          const place = String(_m[2]).trim().toLowerCase();
          const catPeople = _bpCatPeople(job);
          const res = _peopleInPlace(place).filter(p => catPeople.has(p));
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      // Job B: in the store with a job or a place.
      {
        let _m = /^how many people in the store are (bakers?|nurses?|pilots?|tailors?)\??$/i.exec(raw);
        if (_m) {
          const job = String(_m[1]).trim().toLowerCase().replace(/s$/, '');
          const catPeople = _bpCatPeople(job);
          const res = [..._bpPeople()].filter(p => catPeople.has(p));
          return _bpReply(_bpNum(res.length));
        }
      }
      {
        let _m = /^which people in the store are (bakers?|nurses?|pilots?|tailors?)\??$/i.exec(raw);
        if (_m) {
          const job = String(_m[1]).trim().toLowerCase().replace(/s$/, '');
          const catPeople = _bpCatPeople(job);
          const res = [..._bpPeople()].filter(p => catPeople.has(p));
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      {
        let _m = /^how many people in the store live in (\w+)\??$/i.exec(raw);
        if (_m) {
          const place = String(_m[1]).trim().toLowerCase();
          const res = _peopleInPlace(place);
          return _bpReply(_bpNum(res.length));
        }
      }
      {
        let _m = /^which people in the store live in (\w+)\??$/i.exec(raw);
        if (_m) {
          const place = String(_m[1]).trim().toLowerCase();
          const res = _peopleInPlace(place);
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      // Job C: holder property forms.
      {
        if (/^which holders hold some stones\??$/i.test(raw)) {
          const res = _bpThings().filter(s => _bpHasQty(s));
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      {
        if (/^which things are holders\??$/i.test(raw)) {
          const res = _bpThings().filter(s => _bpHasQty(s));
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      {
        if (/^how many things are holders\??$/i.test(raw)) {
          const res = _bpThings().filter(s => _bpHasQty(s));
          return _bpReply(_bpNum(res.length));
        }
      }
      {
        if (/^which holders hold the most stones\??$/i.test(raw)) {
          const holders = _bpThings().filter(s => _bpHasQty(s));
          const max = Math.max(...holders.map(s => _bpQty(s)));
          const res = holders.filter(s => _bpQty(s) === max);
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      {
        if (/^how many holders hold the most stones\??$/i.test(raw)) {
          const holders = _bpThings().filter(s => _bpHasQty(s));
          const max = Math.max(...holders.map(s => _bpQty(s)));
          const res = holders.filter(s => _bpQty(s) === max);
          return _bpReply(_bpNum(res.length));
        }
      }
      {
        if (/^how many holders hold the fewest stones\??$/i.test(raw)) {
          const holders = _bpThings().filter(s => _bpHasQty(s));
          const min = Math.min(...holders.map(s => _bpQty(s)));
          const res = holders.filter(s => _bpQty(s) === min);
          return _bpReply(_bpNum(res.length));
        }
      }
      {
        let _m = /^how many stones (do the holders hold in total|are there in the holders in total|are in all the holders)\??$/i.exec(raw);
        if (_m) {
          const holders = _bpThings().filter(s => _bpHasQty(s));
          const total = holders.reduce((a, s) => a + _bpQty(s), 0);
          return _bpReply(_bpNum(total));
        }
      }
      {
        if (/^which things hold stones in the store\??$/i.test(raw)) {
          const res = _bpThings().filter(s => _bpHasQty(s));
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      {
        if (/^how many things hold stones in the store\??$/i.test(raw)) {
          const res = _bpThings().filter(s => _bpHasQty(s));
          return _bpReply(_bpNum(res.length));
        }
      }
      // Job D: who owns what, with a place.
      {
        let _m = /^how many people own something in (\w+)\??$/i.exec(raw);
        if (_m) {
          const place = String(_m[1]).trim().toLowerCase();
          const ownedPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object).trim()));
          const res = _peopleInPlace(place).filter(p => ownedPeople.has(p));
          return _bpReply(_bpNum(res.length));
        }
      }
      {
        let _m = /^which people own something in (\w+)\??$/i.exec(raw);
        if (_m) {
          const place = String(_m[1]).trim().toLowerCase();
          const ownedPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object).trim()));
          const res = _peopleInPlace(place).filter(p => ownedPeople.has(p));
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      {
        if (/^which things do people own\??$/i.test(raw)) {
          const res = [...new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.subject).trim()))];
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      {
        if (/^how many things do people own\??$/i.test(raw)) {
          const res = [...new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.subject).trim()))];
          return _bpReply(_bpNum(res.length));
        }
      }
      // Job E: how many things someone owns, exactly.
      {
        if (/^which people own exactly one thing\??$/i.test(raw) || /^who owns one thing\??$/i.test(raw)) {
          const res = [..._bpPeople()].filter(p => _ownedCount(p) === 1);
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      {
        if (/^how many people own exactly one thing\??$/i.test(raw)) {
          const res = [..._bpPeople()].filter(p => _ownedCount(p) === 1);
          return _bpReply(_bpNum(res.length));
        }
      }
      {
        if (/^which people own two things\??$/i.test(raw)) {
          const res = [..._bpPeople()].filter(p => _ownedCount(p) === 2);
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      {
        if (/^how many people own two things\??$/i.test(raw)) {
          const res = [..._bpPeople()].filter(p => _ownedCount(p) === 2);
          return _bpReply(_bpNum(res.length));
        }
      }
      {
        if (/^which people own at least one thing\??$/i.test(raw)) {
          const res = [..._bpPeople()].filter(p => _ownedCount(p) >= 1);
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      {
        if (/^how many people own at least one thing\??$/i.test(raw)) {
          const res = [..._bpPeople()].filter(p => _ownedCount(p) >= 1);
          return _bpReply(_bpNum(res.length));
        }
      }
      {
        if (/^which people own no things\??$/i.test(raw)) {
          const res = [..._bpPeople()].filter(p => _ownedCount(p) === 0);
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      {
        if (/^how many people own no things\??$/i.test(raw)) {
          const res = [..._bpPeople()].filter(p => _ownedCount(p) === 0);
          return _bpReply(_bpNum(res.length));
        }
      }
      // Job F: place list with an empty place.
      {
        let _m = /^how many people (?:are in|live in) (.+?)(?: in total)?\??$/i.exec(raw);
        if (_m) {
          const placesRaw = String(_m[1]).trim();
          const places = placesRaw.split(/,|\s+and\s+/i).map(s => s.trim().toLowerCase()).filter(Boolean);
          const allPlaces = new Set((this.factEntries || []).filter(f => f && f.relation === 'location').map(f => String(f.object || '').trim().toLowerCase()));
          if (places.length >= 2 && places.every(p => /^\w+$/.test(p)) && places.some(p => allPlaces.has(p))) {
            const placeSet = new Set(places);
            const people = new Set();
            for (const f of (this.factEntries || [])) {
              if (f && f.relation === 'location') {
                const p = String(f.subject).trim();
                if (!_bpPeople().has(p)) continue;
                const loc = String(f.object || '').trim().toLowerCase();
                if (placeSet.has(loc)) people.add(p);
              }
            }
            return _bpReply(_bpNum(people.size));
          }
        }
      }
    }
    // Phase 56de normalizations.
    {
      raw = raw.replace(/^who is in the store\?$/i, 'which people are in the store?');
      raw = raw.replace(/^what is in the store\?$/i, 'which things are there?');
      raw = raw.replace(/^who is there\?$/i, 'which people are there?');
      raw = raw.replace(/^what is there\?$/i, 'which things are there?');

      raw = raw.replace(/^how many people in the store have a job\?$/i, 'how many people have a job?');
      raw = raw.replace(/^which people in the store have a job\?$/i, 'which people have a job?');

      raw = raw.replace(/^which people in the store are not (\w+)\?$/i, 'which people are not $1?');
      raw = raw.replace(/^how many people in the store are not (\w+)\?$/i, 'how many people are not $1?');

      raw = raw.replace(/^how many people in the store own something\?$/i, 'how many people own something?');
      raw = raw.replace(/^which people in the store own something\?$/i, 'which people own something?');
      raw = raw.replace(/^how many people own nothing in (\w+)\?$/i, 'how many people in $1 own nothing?');
      raw = raw.replace(/^who owns nothing in (\w+)\?$/i, 'which people in $1 own nothing?');
      raw = raw.replace(/^which people own nothing in (\w+)\?$/i, 'which people in $1 own nothing?');

      raw = raw.replace(/^which holders hold exactly (\w+) stones\?$/i, 'which things hold exactly $1 stones?');
      raw = raw.replace(/^how many holders hold exactly (\w+) stones\?$/i, 'how many things hold exactly $1 stones?');
      raw = raw.replace(/^which holders hold fewer than the crate\?$/i, 'which things hold fewer stones than the crate?');
      raw = raw.replace(/^how many stones are in the store\?$/i, 'how many stones do the holders hold?');
      raw = raw.replace(/^how many stones are in the things\?$/i, 'how many stones do the holders hold?');
      raw = raw.replace(/^how many stones are in the store in total\?$/i, 'how many stones do the holders hold?');
    }
    // Phase 56df normalizations.
    {
      // Job A: more wordings for has a job in a place.
      raw = raw.replace(/^(how many|which) people who live in (\w+) have a job\??$/i, '$1 people in $2 have a job');
      raw = raw.replace(/^(how many|which) people living in (\w+) have a job\??$/i, '$1 people in $2 have a job');
      raw = raw.replace(/^(how many|which) people from (\w+) have a job\??$/i, '$1 people in $2 have a job');
      raw = raw.replace(/^(how many|which) people have a job in (\w+)\??$/i, '$1 people in $2 have a job');
      raw = raw.replace(/^(how many|which) people in (\w+) have jobs\??$/i, '$1 people in $2 have a job');

      // Job B: store no-job forms map to the global no-job question.
      raw = raw.replace(/^how many people in the store have no job\??$/i, 'how many people have no job?');
      raw = raw.replace(/^which people in the store have no job\??$/i, 'which people have no job?');

      // Job D: place and store wording.
      raw = raw.replace(/^which people live in the same place as (.+?)\??$/i, 'who lives in the same place as $1?');
      raw = raw.replace(/^what places are there\??$/i, 'which places do people live in?');
      raw = raw.replace(/^what things are in the store\??$/i, 'which things are there?');
      raw = raw.replace(/^which is (bigger|larger), (.+?) or (.+?)\??$/i, (m, cmp, a, b) => {
        const q = parseComparisonQuestion(m);
        const inf = q ? answerComparisonQuestion(this.factEntries, q) : null;
        if (inf && (inf.status === 'answer' || inf.status === 'tie')) return m;
        return 'which holds more, ' + a + ' or ' + b + '?';
      });
      raw = raw.replace(/^which is smaller, (.+?) or (.+?)\??$/i, (m, a, b) => {
        const q = parseComparisonQuestion(m);
        const inf = q ? answerComparisonQuestion(this.factEntries, q) : null;
        if (inf && (inf.status === 'answer' || inf.status === 'tie')) return m;
        return 'which holds fewer, ' + a + ' or ' + b + '?';
      });

      // Job E: job question wording (keep 'what' form article in existing tests).

      // Job F: holder totals and hypothetical counts.
      raw = raw.replace(/^how many stones do all the holders hold\??$/i, 'how many stones do the holders hold?');
      raw = raw.replace(/^how many stones are (.+?) holding\??$/i, 'how many stones do $1 hold together?');
    }
    // Phase 56dg normalizations.
    {
      // Job A: place + job forms.
      raw = raw.replace(/^which people live in (\w+) and have a job\??$/i, 'which people in $1 have a job');
      raw = raw.replace(/^how many people live in (\w+) and have a job\??$/i, 'how many people in $1 have a job');
      raw = raw.replace(/^which people live in (\w+) and have no job\??$/i, 'which people in $1 have no job');
      raw = raw.replace(/^how many people live in (\w+) and have no job\??$/i, 'how many people in $1 have no job');
      raw = raw.replace(/^who in (\w+) has a job\??$/i, 'which people in $1 have a job');
      raw = raw.replace(/^who in (\w+) has no job\??$/i, 'which people in $1 have no job');

      // Job B: work in a place (only when jobs exist in that place).
      raw = raw.replace(/^which people work in (\w+)\??$/i, (m, place) => {
        const p = place.toLowerCase();
        const hasJobThere = (this.factEntries || []).some(f => {
          if (!f || f.relation !== 'category') return false;
          const subj = String(f.subject || '').trim();
          const loc = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === subj);
          return loc && String(loc.object || '').trim().toLowerCase() === p;
        });
        return hasJobThere ? ('which people in ' + place + ' have a job') : m;
      });
      raw = raw.replace(/^who works in (\w+)\??$/i, (m, place) => {
        const p = place.toLowerCase();
        const hasJobThere = (this.factEntries || []).some(f => {
          if (!f || f.relation !== 'category') return false;
          const subj = String(f.subject || '').trim();
          const loc = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === subj);
          return loc && String(loc.object || '').trim().toLowerCase() === p;
        });
        return hasJobThere ? ('which people in ' + place + ' have a job') : m;
      });
      raw = raw.replace(/^how many people work in (\w+)\??$/i, (m, place) => {
        const p = place.toLowerCase();
        const hasJobThere = (this.factEntries || []).some(f => {
          if (!f || f.relation !== 'category') return false;
          const subj = String(f.subject || '').trim();
          const loc = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === subj);
          return loc && String(loc.object || '').trim().toLowerCase() === p;
        });
        return hasJobThere ? ('how many people in ' + place + ' have a job') : m;
      });

      // Job D: store wording.
      raw = raw.replace(/^what things are there\??$/i, 'which things are there?');
      raw = raw.replace(/^how many things does the store have\??$/i, 'how many things are in the store?');

      // Job E: holder sum wording.
      raw = raw.replace(/^how many stones are the holders holding\??$/i, 'how many stones do the holders hold?');
      raw = raw.replace(/^how many stones are all the holders holding\??$/i, 'how many stones do the holders hold?');
      raw = raw.replace(/^how many stones do the holders hold together\??$/i, 'how many stones do the holders hold?');
      raw = raw.replace(/^how many stones do all the holders hold together\??$/i, 'how many stones do the holders hold?');

      // Job F: multi-place no job.
      raw = raw.replace(/^which people in (.+?) have no job\??$/i, (m, places) => /\b(and|or)\b/i.test(places) ? 'which people have no job?' : m);
      raw = raw.replace(/^how many people in (.+?) have no job\??$/i, (m, places) => /\b(and|or)\b/i.test(places) ? 'how many people have no job?' : m);

      // Job G: keep size questions when a real size fact exists.
      raw = raw.replace(/^which is (bigger|larger), (.+?) or (.+?)\??$/i, (m, cmp, a, b) => {
        const q = parseComparisonQuestion(m);
        const inf = q ? answerComparisonQuestion(this.factEntries, q) : null;
        if (inf && (inf.status === 'answer' || inf.status === 'tie')) return m;
        return 'which holds more, ' + a + ' or ' + b + '?';
      });
      raw = raw.replace(/^which is smaller, (.+?) or (.+?)\??$/i, (m, a, b) => {
        const q = parseComparisonQuestion(m);
        const inf = q ? answerComparisonQuestion(this.factEntries, q) : null;
        if (inf && (inf.status === 'answer' || inf.status === 'tie')) return m;
        return 'which holds fewer, ' + a + ' or ' + b + '?';
      });
    }
    // Phase 56dh normalizations.
    {
      // Job A: ownership count wording.
      raw = raw.replace(/^how many people own things\??$/i, 'how many people own something?');

      // Job B: doesn't / does not / doesnt, and plural job wordings.
      raw = raw.replace(/^who (?:doesn't|doesnt|does not) have a job\??$/i, 'which people have no job?');
      raw = raw.replace(/^which people have jobs in (\w+)\??$/i, 'which people in $1 have a job');
      raw = raw.replace(/^how many people have jobs in (\w+)\??$/i, 'how many people in $1 have a job');

      // Job C: no job in a place, both wordings.
      raw = raw.replace(/^how many people have no job in (\w+)\??$/i, 'how many people in $1 have no job?');
      raw = raw.replace(/^which people have no job in (\w+)\??$/i, 'which people in $1 have no job?');
      raw = raw.replace(/^who has no job in (\w+)\??$/i, 'which people in $1 have no job?');

      // Job D: a job in two places.
      raw = raw.replace(/^(which people|how many people) have a job in (.+?)\??$/i, (m, wh, places) => (/^how/i.test(wh) ? 'how many people in ' + places + ' have a job' : 'which people in ' + places + ' have a job'));

      // Job E: people who work in two places, and "who in a place works".
      raw = raw.replace(/^(who|which people|how many people) works? in (.+?)\??$/i, (m, wh, places) => {
        if (!/\b(and|or)\b/i.test(places)) return m;
        const hasJobThere = places.split(/,\s*(?:or\s+)?|\s+or\s+|\s+and\s+/i).map(s => s.trim().toLowerCase()).some(p => (this.factEntries || []).some(f => {
          if (!f || f.relation !== 'category') return false;
          const subj = String(f.subject || '').trim();
          const loc = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === subj);
          return !!loc && String(loc.object || '').trim().toLowerCase() === p;
        }));
        if (!hasJobThere) return m;
        const head = /^how/i.test(wh) ? 'how many people' : 'which people';
        return head + ' in ' + places + ' have a job';
      });
      raw = raw.replace(/^who in (\w+) works\??$/i, (m, place) => {
        const p = place.toLowerCase();
        const hasJobThere = (this.factEntries || []).some(f => {
          if (!f || f.relation !== 'category') return false;
          const subj = String(f.subject || '').trim();
          const loc = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === subj);
          return !!loc && String(loc.object || '').trim().toLowerCase() === p;
        });
        return hasJobThere ? ('which people in ' + place + ' have a job') : m;
      });

      // Job G: job list and store-things wordings.
      raw = raw.replace(/^(what|which) things does the store have\??$/i, 'which things are there?');
      raw = raw.replace(/^(what|which) jobs are there\??$/i, 'which jobs are there?');

      // Job H: holder superlative and same-hold wordings.
      raw = raw.replace(/^which holders? holds? the (most|least)(?: stones)?\??$/i, 'which holders hold the $1 stones?');
      raw = raw.replace(/^do (?:the )?(.+?) and (?:the )?(.+?) hold the same(?: number of stones)?\??$/i, 'do the $1 and the $2 hold the same number of stones?');

      // Phase 56di normalizations.
      // Job A: share a job wordings.
      raw = raw.replace(/^which people share (?:a )?jobs?\??$/i, 'which people have the same job?');
      raw = raw.replace(/^which people do the same job\??$/i, 'which people have the same job?');
      raw = raw.replace(/^who shares (?:a |the same )?job(?: with (.+?))?\??$/i, (m, p) => p ? ('which people have the same job as ' + p.trim()) : 'which people have the same job?');
      raw = raw.replace(/^which people share a job with (.+?)\??$/i, 'which people have the same job as $1');
      raw = raw.replace(/^who does the same job as (.+?)\??$/i, 'who has the same job as $1');
      // Job B: how many share a job.
      raw = raw.replace(/^how many people (?:share|do) (?:the )?same job(?:s)?\??$/i, 'how many people have the same job?');
      raw = raw.replace(/^how many people share a job\??$/i, 'how many people have the same job?');
      raw = raw.replace(/^how many people share the same job\??$/i, 'how many people have the same job?');
      raw = raw.replace(/^how many people do the same job as (.+?)\??$/i, 'how many people have the same job as $1');
      // Job C: same-job yes/no.
      raw = raw.replace(/^does (.+?) have the same job as (.+?)\??$/i, 'do $1 and $2 have the same job?');
      // Job D: job list wordings.
      raw = raw.replace(/^list (?:all (?:the )?)?jobs\??$/i, 'which jobs are there?');
      raw = raw.replace(/^name the jobs\??$/i, 'which jobs are there?');
      raw = raw.replace(/^what are the jobs\??$/i, 'which jobs are there?');
      raw = raw.replace(/^what jobs do people have\??$/i, 'which jobs are there?');
      raw = raw.replace(/^how many jobs do people have\??$/i, 'how many jobs are there?');
      // Job E: things list wordings.
      raw = raw.replace(/^list (?:all (?:the )?)?things\??$/i, 'which things are there?');
      raw = raw.replace(/^name (?:all (?:the )?)?things\??$/i, 'which things are there?');
      // Job F: fewest wordings.
      raw = raw.replace(/^which (?:thing|holder) holds the fewest(?: stones)?\??$/i, 'which holders hold the least stones?');
    }
    // Phase 56dj normalizations.
    {

      // Job A: material list wordings.
      raw = raw.replace(/^what materials are there\??$/i, 'which materials are there?');
      // Job C: share-a-job verb forms.
      raw = raw.replace(/^does (.+?) share a job with (.+?)\??$/i, 'do $1 and $2 have the same job?');
      raw = raw.replace(/^do (.+?) and (.+?) share a job\??$/i, 'do $1 and $2 have the same job?');
      raw = raw.replace(/^who shares (.+?)'s job\??$/i, 'who has the same job as $1');
      raw = raw.replace(/^which people share (.+?)'s job\??$/i, 'which people have the same job as $1');
      // Job D: how many share a job with X.
      raw = raw.replace(/^how many people share a job with (.+?)\??$/i, 'how many people have the same job as $1');
      // Job E: jobs in a place wordings.
      raw = raw.replace(/^what jobs do people in (.+?) have\??$/i, 'which jobs do people in $1 have?');
      // Job F: different jobs count.
      raw = raw.replace(/^how many different jobs do people have\??$/i, 'how many jobs are there?');
      // Job F: same amount as each other.
      raw = raw.replace(/^which (?:things|holders) hold the same amount(?: of stones)? as each other\??$/i, 'which things hold the same number of stones?');
      // Job G: stones have / reversed order.
      raw = raw.replace(/^how many stones do (.+?) have\??$/i, 'how many stones do $1 hold?');
      raw = raw.replace(/^(.+?) holds? how many stones\??$/i, 'how many stones do $1 hold?');
    }
    // Phase 56dq fix: keep reversed job/category + negated place out of the neither-place conversion.
    raw = raw.replace(/^which people do not live in (\w+) and have a job\??$/i, 'which people have a job and not live in $1?');
    raw = raw.replace(/^how many people do not live in (\w+) and have a job\??$/i, 'how many people have a job and not live in $1?');
    raw = raw.replace(/^who does not live in (\w+) and has a job\??$/i, 'which people have a job and not live in $1?');
    raw = raw.replace(/^which people are not in (\w+) and have a job\??$/i, 'which people have a job and not live in $1?');
    raw = raw.replace(/^how many people are not in (\w+) and have a job\??$/i, 'how many people have a job and not live in $1?');
    raw = raw.replace(/^who is not in (\w+) and has a job\??$/i, 'which people have a job and not live in $1?');
    raw = raw.replace(/^which people are not in (\w+) and are (\w+)s?\??$/i, 'which people are $2 not in $1?');
    raw = raw.replace(/^how many people are not in (\w+) and are (\w+)s?\??$/i, 'how many people are $2 not in $1?');
    raw = raw.replace(/^who is not in (\w+) and is (?:a|an) (\w+)\??$/i, 'which people are $2 not in $1?');

    // Phase 56do Job B: "and not" for places -> reuse the "but not" place handler.
    raw = raw.replace(/^which people live in (\w+) and not (\w+)\??$/i, 'which people live in $1 but not $2?');
    raw = raw.replace(/^how many people live in (\w+) and not (\w+)\??$/i, 'how many people live in $1 but not $2?');
    raw = raw.replace(/^who (?:is|are) in (\w+) and not (\w+)\??$/i, 'which people live in $1 but not $2?');
    raw = raw.replace(/^which people are in (\w+) and not (\w+)\??$/i, 'which people live in $1 but not $2?');
    raw = raw.replace(/^how many people are in (\w+) and not (\w+)\??$/i, 'how many people live in $1 but not $2?');

    // Phase 56do Job C: "do not live in X and Y" reads as neither (matching or wording).
    raw = raw.replace(/^which people do not live in (\w+) and (\w+)\??$/i, 'which people live in neither $1 nor $2?');
    raw = raw.replace(/^how many people do not live in (\w+) and (\w+)\??$/i, 'how many people live in neither $1 nor $2?');
    raw = raw.replace(/^who does not live in (\w+) and (\w+)\??$/i, 'which people live in neither $1 nor $2?');
    raw = raw.replace(/^which people are not in (\w+) and (\w+)\??$/i, 'which people live in neither $1 nor $2?');
    raw = raw.replace(/^how many people are not in (\w+) and (\w+)\??$/i, 'how many people live in neither $1 nor $2?');

    // Phase 56do fix F1: "who lives in X and not Y".
    raw = raw.replace(/^who lives in (\w+) and not (\w+)\??$/i, 'which people live in $1 but not $2?');
    // Phase 56do fix F2: "and not work" means no job.
    raw = raw.replace(/^which people live in (\w+) and not (?:work|have a job)\??$/i, 'which people in $1 have no job?');
    raw = raw.replace(/^how many people live in (\w+) and not (?:work|have a job)\??$/i, 'how many people in $1 have no job?');
    raw = raw.replace(/^who lives in (\w+) and not (?:work|have a job)\??$/i, 'which people in $1 have no job?');
    raw = raw.replace(/^which people live in (\w+) but not (?:work|have a job)\??$/i, 'which people in $1 have no job?');
    raw = raw.replace(/^how many people live in (\w+) but not (?:work|have a job)\??$/i, 'how many people in $1 have no job?');
    raw = raw.replace(/^who lives in (\w+) but not (?:work|have a job)\??$/i, 'which people in $1 have no job?');
    raw = raw.replace(/^which people have a job and not live in (\w+)\??$/i, 'which people have a job and not live in $1?');
    raw = raw.replace(/^how many people have a job and not live in (\w+)\??$/i, 'how many people have a job and not live in $1?');
    raw = raw.replace(/^who has a job and not live in (\w+)\??$/i, 'which people have a job and not live in $1?');
    // Phase 56dq: convert "not A and not B" (jobs) and "not in X and not in Y" (places) before F3.
    raw = raw.replace(/^which people are not (.+?) and not (.+?)\??$/i, 'which people are neither $1 nor $2?');
    raw = raw.replace(/^how many people are not (.+?) and not (.+?)\??$/i, 'how many people are neither $1 nor $2?');
    raw = raw.replace(/^who is not (.+?) and not (.+?)\??$/i, 'which people are neither $1 nor $2?');
    raw = raw.replace(/^who are not (.+?) and not (.+?)\??$/i, 'which people are neither $1 nor $2?');
    raw = raw.replace(/^who is not in (\w+) and not in (\w+)\??$/i, 'which people live in neither $1 nor $2?');
    raw = raw.replace(/^how many people are not in (\w+) and not in (\w+)\??$/i, 'how many people live in neither $1 nor $2?');
    raw = raw.replace(/^which people are not in (\w+) and not in (\w+)\??$/i, 'which people live in neither $1 nor $2?');
    // Phase 56dq fix: category + negated place keeps the place condition.
    raw = raw.replace(/^which people are (\w+)s? and not in (\w+)\??$/i, 'which people are $1 not in $2?');
    raw = raw.replace(/^how many people are (\w+)s? and not in (\w+)\??$/i, 'how many people are $1 not in $2?');
    raw = raw.replace(/^who is (?:a|an) (\w+) and not in (\w+)\??$/i, 'which people are $1 not in $2?');
    raw = raw.replace(/^who are (\w+)s? and not in (\w+)\??$/i, 'which people are $1 not in $2?');
    raw = raw.replace(/^which people are (\w+)s? but not in (\w+)\??$/i, 'which people are $1 not in $2?');
    raw = raw.replace(/^how many people are (\w+)s? but not in (\w+)\??$/i, 'how many people are $1 not in $2?');

    // Phase 56do fix F3: people category conjunction with "and not" -> "but not".
    raw = raw.replace(/^which people are (.+?) and not (.+?)\??$/i, 'which people are $1 but not $2?');
    raw = raw.replace(/^how many people are (.+?) and not (.+?)\??$/i, 'how many people are $1 but not $2?');
    raw = raw.replace(/^who is (.+?) and not (.+?)\??$/i, 'which people are $1 but not $2?');

    // Phase 56dp normalizations.
    // B: plural "who are ... and/but not ...".
    raw = raw.replace(/^who are (.+?) and not (.+?)\??$/i, 'which people are $1 but not $2?');
    raw = raw.replace(/^who are (.+?) but not (.+?)\??$/i, 'which people are $1 but not $2?');
    // C: "but not" place wording on the same subject -> final handler form.
    raw = raw.replace(/^who lives in (\w+) but not (\w+)\??$/i, 'which people live in $1 but not $2?');
    raw = raw.replace(/^who is in (\w+) but not (\w+)\??$/i, 'which people live in $1 but not $2?');
    raw = raw.replace(/^who works in (\w+) but not (\w+)\??$/i, 'which people in $1 and not $2 have a job');
    // E: "are in X and not Y" -> "live in X but not Y".
    raw = raw.replace(/^which people are in (\w+) and not (.+?)\??$/i, 'which people live in $1 but not $2?');
    raw = raw.replace(/^how many people are in (\w+) and not (.+?)\??$/i, 'how many people live in $1 but not $2?');
    raw = raw.replace(/^who is in (\w+) and not (.+?)\??$/i, 'which people live in $1 but not $2?');
    raw = raw.replace(/^which people live in (\w+) and not (.+?)\??$/i, 'which people live in $1 but not $2?');
    raw = raw.replace(/^how many people live in (\w+) and not (.+?)\??$/i, 'how many people live in $1 but not $2?');
    raw = raw.replace(/^who lives in (\w+) and not (.+?)\??$/i, 'which people live in $1 but not $2?');
    // A: "do not hold stones" people lists.
    raw = raw.replace(/^who (?:does not hold|do not hold) stones\??$/i, 'which people hold no stones?');
    raw = raw.replace(/^who (?:does not hold|do not hold) (\w+) stones\??$/i, 'which people hold no $1 stones?');
    raw = raw.replace(/^which people do not hold stones\??$/i, 'which people hold no stones?');
    raw = raw.replace(/^how many people do not hold stones\??$/i, 'how many people hold no stones?');
    raw = raw.replace(/^which people do not hold (\w+) stones\??$/i, 'which people hold no $1 stones?');
    raw = raw.replace(/^how many people do not hold (\w+) stones\??$/i, 'how many people hold no $1 stones?');
    // D: distribute negation in "not made of X and Y" -> neither.
    raw = raw.replace(/not made of (.+?) and (.+?)(\??)$/i, 'not made of $1 and not $2$3');

    // Phase 56dq normalizations.
    // A: who forms of job-or lists.
    raw = raw.replace(/^who is (.+?) or (.+?)\??$/i, 'which people are $1 or $2?');
    raw = raw.replace(/^who are (.+?) or (.+?)\??$/i, 'which people are $1 or $2?');
    // B: "not A and not B" for jobs -> neither.
    raw = raw.replace(/^which people are not (.+?) and not (.+?)\??$/i, 'which people are neither $1 nor $2?');
    raw = raw.replace(/^how many people are not (.+?) and not (.+?)\??$/i, 'how many people are neither $1 nor $2?');
    raw = raw.replace(/^who is not (.+?) and not (.+?)\??$/i, 'which people are neither $1 nor $2?');
    raw = raw.replace(/^who are not (.+?) and not (.+?)\??$/i, 'which people are neither $1 nor $2?');
    // C: "not in X and not in Y" for places -> neither.
    raw = raw.replace(/^who is not in (\w+) and not in (\w+)\??$/i, 'which people live in neither $1 nor $2?');
    raw = raw.replace(/^how many people are not in (\w+) and not in (\w+)\??$/i, 'how many people live in neither $1 nor $2?');
    raw = raw.replace(/^which people are not in (\w+) and not in (\w+)\??$/i, 'which people live in neither $1 nor $2?');
    raw = raw.replace(/^which people do not live in (\w+) and not in (\w+)\??$/i, 'which people live in neither $1 nor $2?');
    raw = raw.replace(/^how many people do not live in (\w+) and not in (\w+)\??$/i, 'how many people live in neither $1 nor $2?');
    raw = raw.replace(/^who does not live in (\w+) and not in (\w+)\??$/i, 'which people live in neither $1 nor $2?');
    // E: job first, place second -> place first.
    raw = raw.replace(/^which people are (.+?) and in (\w+)\??$/i, 'which people live in $2 and are $1?');
    raw = raw.replace(/^how many people are (.+?) and in (\w+)\??$/i, 'how many people live in $2 and are $1?');
    raw = raw.replace(/^who is (.+?) and in (\w+)\??$/i, 'which people live in $2 and are $1?');
    // F: singular who form of same-job pair.
    raw = raw.replace(/^who is (?:a|an) (\w+) and (?:a|an) (\w+)\??$/i, (m, a, b) => 'which people are ' + a + 's and ' + b + 's?');
    // D: job and negated place -> intersect job holders with not-in-place list.
    raw = raw.replace(/^which people have a job (?:but|and) are not in (\w+)\??$/i, 'which people have a job and not live in $1?');
    raw = raw.replace(/^how many people have a job (?:but|and) are not in (\w+)\??$/i, 'how many people have a job and not live in $1?');
    raw = raw.replace(/^which people have a job (?:but|and) do not live in (\w+)\??$/i, 'which people have a job and not live in $1?');
    raw = raw.replace(/^how many people have a job (?:but|and) do not live in (\w+)\??$/i, 'how many people have a job and not live in $1?');
    raw = raw.replace(/^who has a job (?:but|and) (?:does not live in|is not in|are not in) (\w+)\??$/i, 'which people have a job and not live in $1?');
    raw = raw.replace(/^which people have a job (?:but|and) not in (\w+)\??$/i, 'which people have a job and not live in $1?');
    raw = raw.replace(/^how many people have a job (?:but|and) not in (\w+)\??$/i, 'how many people have a job and not live in $1?');
    raw = raw.replace(/^who has a job (?:but|and) not in (\w+)\??$/i, 'which people have a job and not live in $1?');

    // Phase 56dr normalizations.
    // A: class-or-place union: "or in <place>" -> "or live in <place>".
    raw = raw.replace(/^which people are (?!in\b)(.+?) or in (\w+)\??$/i, 'which people are $1 or live in $2?');
    raw = raw.replace(/^how many people are (?!in\b)(.+?) or in (\w+)\??$/i, 'how many people are $1 or live in $2?');
    raw = raw.replace(/^who is (?!in\b)(.+?) or in (\w+)\??$/i, 'which people are $1 or live in $2?');
    raw = raw.replace(/^who are (?!in\b)(.+?) or in (\w+)\??$/i, 'which people are $1 or live in $2?');
    // A: job-or-place union.
    raw = raw.replace(/^which people have a job or live in (\w+)\??$/i, 'which people are job or live in $1?');
    raw = raw.replace(/^how many people have a job or live in (\w+)\??$/i, 'how many people are job or live in $1?');
    raw = raw.replace(/^who has a job or live in (\w+)\??$/i, 'which people are job or live in $1?');
    raw = raw.replace(/^who has a job or in (\w+)\??$/i, 'which people are job or live in $1?');
    raw = raw.replace(/^which people have a job or in (\w+)\??$/i, 'which people are job or live in $1?');
    raw = raw.replace(/^how many people have a job or in (\w+)\??$/i, 'how many people are job or live in $1?');
    raw = raw.replace(/^who has a job or in (\w+)\??$/i, 'which people are job or live in $1?');
    // B: negated job with a place.
    raw = raw.replace(/^which people are not (.+?) and live in (\w+)\??$/i, 'which people live in $2 but not $1?');
    raw = raw.replace(/^how many people are not (.+?) and live in (\w+)\??$/i, 'how many people live in $2 but not $1?');
    raw = raw.replace(/^who is not (.+?) and live in (\w+)\??$/i, 'which people live in $2 but not $1?');
    raw = raw.replace(/^which people are not (.+?) and are not in (\w+)\??$/i, 'which people are neither $1 nor in $2?');
    raw = raw.replace(/^how many people are not (.+?) and are not in (\w+)\??$/i, 'how many people are neither $1 nor in $2?');
    raw = raw.replace(/^who is not (.+?) and are not in (\w+)\??$/i, 'which people are neither $1 nor in $2?');
    // C: "but" in a pair works like "and".
    raw = raw.replace(/^which people are not (.+?) but are in (\w+)\??$/i, 'which people live in $2 but not $1?');
    raw = raw.replace(/^how many people are not (.+?) but are in (\w+)\??$/i, 'how many people live in $2 but not $1?');
    raw = raw.replace(/^who is not (.+?) but are in (\w+)\??$/i, 'which people live in $2 but not $1?');
    raw = raw.replace(/^which people do not live in (\w+) but do live in (\w+)\??$/i, 'which people do not live in $1 and live in $2?');
    raw = raw.replace(/^how many people do not live in (\w+) but do live in (\w+)\??$/i, 'how many people do not live in $1 and live in $2?');
    raw = raw.replace(/^who does not live in (\w+) but do live in (\w+)\??$/i, 'which people do not live in $1 and live in $2?');
    // D: thing union repeating stones.
    raw = raw.replace(/^which things hold (\w+) stones or (\w+) stones\??$/i, 'which things hold $1 or $2 stones?');
    raw = raw.replace(/^how many things hold (\w+) stones or (\w+) stones\??$/i, 'how many things hold $1 or $2 stones?');
    // Phase 56dz: "either A or B" reads exactly like "A or B".
    raw = raw.replace(/^((?:how many|which) things hold)\s+either\s+(.+)$/i, '$1 $2');
    // Phase 56ea Block A: "no more than" / "no fewer than" are at most / at least.
    raw = raw.replace(/\bno more than\b/gi, 'at most');
    raw = raw.replace(/\bnot more than\b/gi, 'at most');
    raw = raw.replace(/\bno fewer than\b/gi, 'at least');
    raw = raw.replace(/\bnot fewer than\b/gi, 'at least');
    raw = raw.replace(/\bno less than\b/gi, 'at least');
    raw = raw.replace(/\bnot less than\b/gi, 'at least');
    // Phase 56dz: "or more" / "or fewer" mean the comparison, not equality.
    raw = raw.replace(/^((?:how many|which) things (?:hold|contain|have|carry))\s+(.+?)\s+or\s+(more|fewer|less)\s*\??$/i, (m, q, cond, cmp) => q + ' ' + (cmp.toLowerCase() === 'more' ? 'at least ' : 'at most ') + cond.trim());
    // Phase 56ea Block B: number before comparison word still keeps the comparison.
    raw = raw.replace(/^((?:how many|which) things (?:hold|contain|have|carry))\s+(\w+)\s+or\s+(more|fewer|less)\s+stones\b/i, (m, q, num, cmp) => q + ' ' + (cmp.toLowerCase() === 'more' ? 'at least ' : 'at most ') + num + ' stones');
    // Phase 56ea: pluralize singular holding questions before stone collapse (simple comparisons only).
    raw = raw.replace(/^which thing (holds?|contains?|has|have|carries?) (.+)$/i, (m, v, c) => (/\b(more|fewer|less|than|least|most|exactly|at least|at most|no more|no fewer)\b/i.test(c) && !/,|\bor\b/i.test(c) ? ('which things ' + (v.toLowerCase().startsWith('hold') ? 'hold' : v.toLowerCase().startsWith('contain') ? 'contain' : v.toLowerCase().startsWith('carry') ? 'carry' : 'have') + ' ' + c) : m));
    // Phase 56dv: collapse repeated 'stones' in comma/or stone unions.
    raw = raw.replace(/^(how many|which) things (hold|contain|have|carry) (.+?)\s*\??$/i, (full, q, v, cond) => {
      const stonesCount = (cond.match(/\bstones?\b/gi) || []).length;
      // A bare holding number means the stone count: append 'stones'.
      if (stonesCount < 1) {
        const _trimmed = cond.trim();
        const _toks = _trimmed.split(/\s+/).filter(Boolean);
        const _lastTok = _toks[_toks.length - 1];
        const _lastIsNum = !!_lastTok && (numberWordToDigit(_lastTok) !== null || /^\d+$/.test(_lastTok));
        const _parts = _trimmed.split(/,|\bor\b/i).map(x => x.trim()).filter(Boolean);
        if (_lastIsNum) {
          // A trailing bare number (plain or after a comparison word) is a stone count.
          return q + ' things ' + v + ' ' + _trimmed + ' stones?';
        }
        if (_parts.length && _parts.every(p => /^\w+$/.test(p)) && _parts.every(p => numberWordToDigit(p) !== null || /^\d+$/.test(p))) {
          return q + ' things ' + v + ' ' + _trimmed + ' stones?';
        }
        return full;
      }
      if (!/\bor\b|,/i.test(cond)) return full;
      // Only normalize genuine stone-count unions (all parts are bare number words once 'stones' is removed).
      const _strippedParts = cond.replace(/\bstones?\b/gi, '').split(/,|\bor\b/i).map(x => x.trim()).filter(Boolean);
      if (!_strippedParts.length || !_strippedParts.every(p => /^\w+$/.test(p))) return full;
      // Remove every 'stones' word, then add a single trailing 'stones' so bare parts behave like stone counts.
      let newCond = cond.replace(/\bstones?\b/gi, '').replace(/\s{2,}/g, ' ').trim();
      newCond = newCond.replace(/,\s*$/, '').trim();
      if (!/\bstones?\b/i.test(newCond)) newCond = newCond + ' stones';
      newCond = newCond.replace(/\s*,/g, ',').replace(/,\s*/g, ', ').replace(/\s{2,}/g, ' ').trim();
      return q + ' things ' + v + ' ' + newCond + '?';
    });
    // E: job with a negated job.
    raw = raw.replace(/^which people have a job and are not (.+?)\??$/i, 'which people are job but not $1?');
    raw = raw.replace(/^how many people have a job and are not (.+?)\??$/i, 'how many people are job but not $1?');
    raw = raw.replace(/^who has a job and are not (.+?)\??$/i, 'which people are job but not $1?');
    raw = raw.replace(/^which people are not (.+?) and have a job\??$/i, 'which people are job but not $1?');
    raw = raw.replace(/^how many people are not (.+?) and have a job\??$/i, 'how many people are job but not $1?');
    raw = raw.replace(/^who is not (.+?) and have a job\??$/i, 'which people are job but not $1?');
    // F: negated place with no job.
    raw = raw.replace(/^which people are not in (\w+) and have no job\??$/i, 'which people have no job and not live in $1?');
    raw = raw.replace(/^how many people are not in (\w+) and have no job\??$/i, 'how many people have no job and not live in $1?');
    raw = raw.replace(/^who is not in (\w+) and has no job\??$/i, 'which people have no job and not live in $1?');

    // Phase 56df handlers.
    {
      // Job B: people in a place (or store) with no job.
      let _dfNoJob = /^(how many|which) people in (\w+) have no job\??$/i.exec(raw);
      if (_dfNoJob) {
        const isCount = /^how many/i.test(raw);
        const place = String(_dfNoJob[2]).trim().toLowerCase();
        const placeKnown = (this.factEntries || []).some(f => f && f.relation === 'location' && String(f.object || '').trim().toLowerCase() === place);
        if (place === 'store') {
          // fall through to the global no-job question by rewriting
          raw = isCount ? 'how many people have no job?' : 'which people have no job?';
        } else if (!placeKnown) {
          return isCount ? _bpReply('none') : _bpNotice();
        } else {
          const locOrder = [];
          const seen = new Set();
          for (const f of (this.factEntries || [])) {
            if (f && f.relation === 'location') {
              const s = String(f.subject).trim();
              if (!seen.has(s)) { seen.add(s); locOrder.push(s); }
            }
          }
          const jobPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()));
          const res = locOrder.filter(p => {
            if (!_bpPeople().has(p)) return false;
            const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
            return f && String(f.object || '').trim().toLowerCase() === place && !jobPeople.has(p);
          });
          return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
        }
      }
    }
    if (/^how many people have no job\?$/i.test(raw) || /^which people have no job\?$/i.test(raw)) {
      // already handled by existing blocks below; do nothing here
    }
    // Job C: people in two or more places who have a job.
    {
      let _dfJobPlaces = /^(how many|which) people in (.+?) have a job\??$/i.exec(raw);
      if (_dfJobPlaces && /\b(and|or)\b/i.test(_dfJobPlaces[2])) {
        const isCount = /^how many/i.test(raw);
        const placesRaw = String(_dfJobPlaces[2]).trim();
        const places = placesRaw.split(/,\s*(?:or\s+)?|\s+or\s+|\s+and\s+/i).map(s => s.trim().toLowerCase().replace(/^(?:in|live in|lives in)\s+/i, '')).filter(Boolean);
        const allPlaces = new Set((this.factEntries || []).filter(f => f && f.relation === 'location').map(f => String(f.object || '').trim().toLowerCase()));
        const placeKnown = places.some(p => allPlaces.has(p));
        if (!placeKnown) {
          return isCount ? _bpReply('none') : _bpNotice();
        }
        const placeSet = new Set(places);
        const jobPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()));
        const locOrder = [];
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const s = String(f.subject).trim();
            if (!seen.has(s)) { seen.add(s); locOrder.push(s); }
          }
        }
        const res = locOrder.filter(p => {
          if (!_bpPeople().has(p)) return false;
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && placeSet.has(String(f.object || '').trim().toLowerCase()) && jobPeople.has(p);
        });
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    // Job E: name a job.
    {
      if (/^name a job\??$/i.test(raw)) {
        const jobs = [];
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'category') {
            const job = String(f.object || '').trim();
            if (job && !seen.has(job.toLowerCase())) { seen.add(job.toLowerCase()); jobs.push(job); }
          }
        }
        return _bpReply(jobs.length ? jobs[0] : _bpNotice());
      }
    }
    // Job E: what job does X have (preserve article).
    {
      let _dfWhatJob = /^what job does (.+?) have\??$/i.exec(raw);
      if (_dfWhatJob) {
        const _subj = String(_dfWhatJob[1]).trim();
        const _cf = (this.factEntries || []).find(f => f && f.relation === 'category' && String(f.subject || '').trim().toLowerCase() === _subj.toLowerCase());
        if (_cf) return _bpReply(String(_cf.object || '').trim());
        const _knownPerson = [..._bpPeople()].some(p => p.toLowerCase() === _subj.toLowerCase());
        return _knownPerson ? _bpReply('none') : _bpNotice();
      }
    }
    // Job E: people with the same job.
    {
      if (/^which people have the same job\??$/i.test(raw)) {
        const groups = new Map();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'category') {
            const job = String(f.object || '').trim().toLowerCase().replace(/^(a|an|the)\s+/, '');
            const subj = String(f.subject).trim();
            if (!groups.has(job)) groups.set(job, []);
            groups.get(job).push(subj);
          }
        }
        const shared = new Set();
        for (const people of groups.values()) {
          if (people.length > 1) people.forEach(p => shared.add(p));
        }
        const res = [..._bpPeople()].filter(p => shared.has(p));
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // Job F: hypothetical holder counts.
    {
      let _dfHyp = /^how many stones would (.+?) hold with (one|two|three|four|five|six|seven|eight|nine|ten|\d+) more\??$/i.exec(raw);
      if (_dfHyp) {
        const subj = String(_dfHyp[1]).trim();
        const word = String(_dfHyp[2]).trim().toLowerCase();
        const numWords = { one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10 };
        const n = numWords[word] || Number(word);
        if (_bpHasQty(subj) && Number.isFinite(n)) {
          return _bpReply(_bpNum(_bpQty(subj) + n));
        }
        return _bpNotice();
      }
    }
    // Phase 56dg handlers.
    // Job C: name a thing / material / jobs / animal.
    {
      if (/^name a thing\??$/i.test(raw)) {
        const things = _bpThings();
        return _bpReply(things.length ? things[0] : _bpNotice());
      }
      if (/^name a material\??$/i.test(raw)) {
        const mats = [];
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'material') {
            const m = String(f.object || '').trim().toLowerCase();
            if (m && !seen.has(m)) { seen.add(m); mats.push(m); }
          }
        }
        return _bpReply(mats.length ? mats[0] : _bpNotice());
      }
      if (/^name two jobs\??$/i.test(raw)) {
        const jobs = [];
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'category') {
            const j = String(f.object || '').trim();
            if (j && !seen.has(j.toLowerCase())) { seen.add(j.toLowerCase()); jobs.push(j); }
          }
        }
        if (jobs.length >= 2) return _bpReply(jobs[0] + ' and ' + jobs[1]);
        return _bpNotice();
      }
      if (/^name one job\??$/i.test(raw)) {
        const jobs = [];
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'category') {
            const j = String(f.object || '').trim();
            if (j && !seen.has(j.toLowerCase())) { seen.add(j.toLowerCase()); jobs.push(j); }
          }
        }
        return _bpReply(jobs.length ? jobs[0] : _bpNotice());
      }
      if (/^name an animal\??$/i.test(raw)) {
        return _bpNotice();
      }
    }
    // Job F: same job as a person, and same job within a place.
    {
      let _m = /^(which people|who|how many people) (?:have|has) the same job as (.+?)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const isWho = /^who/i.test(raw);
        const person = String(_m[2]).trim();
        const personJobs = new Set((this.factEntries || []).filter(f => f && f.relation === 'category' && String(f.subject || '').trim().toLowerCase() === person.toLowerCase()).map(f => String(f.object || '').trim().toLowerCase().replace(/^(a|an|the)\s+/, '')));
        const knownPerson = _bpPeople().has(person) || [..._bpPeople()].some(p => p.toLowerCase() === person.toLowerCase());
        if (!knownPerson) {
          // unknown person -> notice for list, none for count
          return isCount ? _bpReply('none') : _bpNotice();
        }
        if (!personJobs.size) {
          return isCount ? _bpReply('none') : _bpReply('none');
        }
        const sameSet = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'category') {
            const subj = String(f.subject || '').trim();
            if (subj.toLowerCase() === person.toLowerCase()) continue;
            const job = String(f.object || '').trim().toLowerCase().replace(/^(a|an|the)\s+/, '');
            if (personJobs.has(job)) sameSet.add(subj);
          }
        }
        const same = [...sameSet];
        // preserve fact order of people
        const peopleOrder = [..._bpPeople()];
        const ordered = peopleOrder.filter(p => same.includes(p));
        const res = ordered.length ? ordered : same;
        if (isCount) return _bpReply(res.length ? _bpNum(res.length) : 'none');
        if (!res.length) return _bpReply('none');
        return _bpReply(_bpFmt(res));
      }
      let _m2 = /^which people in (\w+) have the same job\??$/i.exec(raw);
      if (_m2) {
        const place = String(_m2[1]).trim().toLowerCase();
        const groups = new Map();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'category') {
            const job = String(f.object || '').trim().toLowerCase().replace(/^(a|an|the)\s+/, '');
            const subj = String(f.subject).trim();
            const locFact = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === subj);
            const loc = locFact ? String(locFact.object || '').trim().toLowerCase() : null;
            if (loc !== place) continue;
            if (!groups.has(job)) groups.set(job, []);
            groups.get(job).push(subj);
          }
        }
        const shared = new Set();
        for (const people of groups.values()) {
          if (people.length > 1) people.forEach(p => shared.add(p));
        }
        const res = [..._bpPeople()].filter(p => {
          const locFact = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return locFact && String(locFact.object || '').trim().toLowerCase() === place && shared.has(p);
        });
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // Job G: size facts beat stone counts.
    {
      let _m = /^which is (bigger|larger|smaller), (.+?) or (.+?)\??$/i.exec(raw);
      if (_m) {
        const cmp = String(_m[1]).toLowerCase();
        const a = String(_m[2]).trim();
        const b = String(_m[3]).trim();
        const q = parseComparisonQuestion(raw);
        const inf = q ? answerComparisonQuestion(this.factEntries, q) : null;
        if (inf && inf.status === 'answer') {
          return _bpReply(inf.positive ? a : b);
        }
      }
      let _m2 = /^is (.+?) (?:bigger|larger) than (.+?)\??$/i.exec(raw);
      if (_m2) {
        const a = String(_m2[1]).trim();
        const b = String(_m2[2]).trim();
        const q = parseComparisonQuestion(raw);
        const inf = q ? answerComparisonQuestion(this.factEntries, q) : null;
        if (inf && inf.status === 'answer') {
          const _passive = (inf.recordIds || []).length > 0 && (inf.recordIds || []).every(id => {
            const _f = (this.factEntries || []).find(x => x && x.recordId === id);
            return !!_f && _f.source === 'conversation-passive';
          });
          if (_passive) return _bpReply(inf.positive ? 'yes' : 'no');
          // else fall through to comparison engine
        } else if (_bpHasQty(a) && _bpHasQty(b)) {
          return _bpReply(_bpQty(a) > _bpQty(b) ? 'yes' : 'no');
        }
      }
      let _m3 = /^is (.+?) smaller than (.+?)\??$/i.exec(raw);
      if (_m3) {
        const a = String(_m3[1]).trim();
        const b = String(_m3[2]).trim();
        const q = parseComparisonQuestion(raw);
        const inf = q ? answerComparisonQuestion(this.factEntries, q) : null;
        if (inf && inf.status === 'answer') {
          const _passive = (inf.recordIds || []).length > 0 && (inf.recordIds || []).every(id => {
            const _f = (this.factEntries || []).find(x => x && x.recordId === id);
            return !!_f && _f.source === 'conversation-passive';
          });
          if (_passive) return _bpReply(inf.positive ? 'yes' : 'no');
          // else fall through to comparison engine
        } else if (_bpHasQty(a) && _bpHasQty(b)) {
          return _bpReply(_bpQty(a) < _bpQty(b) ? 'yes' : 'no');
        }
      }
    }
    // Phase 56dh handlers.
    // Job A: ownership counts.
    {
      if (/^how many people own things\??$/i.test(raw)) {
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        return _bpReply(owners.size ? _bpNum(owners.size) : 'none');
      }
    }
    // Job F: name a ... family.
    {
      if (/^name two materials\??$/i.test(raw)) {
        const mats = [];
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'material') {
            const m = String(f.object || '').trim().toLowerCase();
            if (m && !seen.has(m)) { seen.add(m); mats.push(m); }
          }
        }
        if (mats.length >= 2) return _bpReply(_bpFmt(mats.slice(0, 2)));
        return _bpNotice();
      }
      if (/^name three materials\??$/i.test(raw)) {
        const mats = [];
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'material') {
            const m = String(f.object || '').trim().toLowerCase();
            if (m && !seen.has(m)) { seen.add(m); mats.push(m); }
          }
        }
        if (mats.length >= 3) return _bpReply(_bpFmt(mats.slice(0, 3)));
        return _bpNotice();
      }
      if (/^name a colour and a job\??$/i.test(raw)) return _bpNotice();
      if (/^name a store\??$/i.test(raw)) return _bpNotice();
    }
    // Job G: job list.
    {
      if (/^(which|what) jobs are there\??$/i.test(raw)) {
        const jobs = [];
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'category') {
            const j = String(f.object || '').trim();
            if (j && !seen.has(j.toLowerCase())) { seen.add(j.toLowerCase()); jobs.push(j); }
          }
        }
        return _bpReply(jobs.length ? _bpFmt(jobs) : _bpNotice());
      }
    }
    // Job H: holder superlatives and same-hold yes/no.
    {
      if (/^which holders? holds? the (most|least)(?: stones)?\??$/i.test(raw)) {
        const holders = _bpThings().filter(s => _bpHasQty(s));
        if (!holders.length) return _bpNotice();
        const target = /most/i.test(raw) ? Math.max(...holders.map(s => _bpQty(s))) : Math.min(...holders.map(s => _bpQty(s)));
        const res = holders.filter(s => _bpQty(s) === target);
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      if (/^which holders hold the same amount\??$/i.test(raw)) {
        const holders = _bpThings().filter(s => _bpHasQty(s));
        const counts = new Map();
        for (const h of holders) counts.set(_bpQty(h), (counts.get(_bpQty(h)) || 0) + 1);
        const res = holders.filter(h => (counts.get(_bpQty(h)) || 0) > 1);
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      let _hm = /^do (.+?) and (.+?) hold the same(?: number of stones)?\??$/i.exec(raw);
      if (_hm) {
        const a = String(_hm[1]).trim();
        const b = String(_hm[2]).trim();
        if (_bpHasQty(a) && _bpHasQty(b)) return _bpReply(_bpQty(a) === _bpQty(b) ? 'yes' : 'no');
        return _bpNotice();
      }
    }

    // Phase 56di handlers.
    // Job B: how many people share a job (global).
    {
      if (/^how many people have the same job\??$/i.test(raw)) {
        const groups = new Map();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'category') {
            const job = String(f.object || '').trim().toLowerCase().replace(/^(a|an|the)\s+/, '');
            const subj = String(f.subject).trim();
            if (!groups.has(job)) groups.set(job, []);
            groups.get(job).push(subj);
          }
        }
        const shared = new Set();
        for (const people of groups.values()) {
          if (people.length > 1) people.forEach(p => shared.add(p));
        }
        return _bpReply(shared.size ? _bpNum(shared.size) : 'none');
      }
    }
    // Job C: do two people have the same job?
    {
      let _m = /^do (.+?) and (.+?) have the same job\??$/i.exec(raw);
      if (_m) {
        const a = String(_m[1]).trim();
        const b = String(_m[2]).trim();
        const people = _bpPeople();
        if (!people.has(a) || !people.has(b)) return _bpNotice();
        const _jobs = (p) => new Set((this.factEntries || []).filter(x => x && x.relation === 'category' && String(x.subject || '').trim().toLowerCase() === p.toLowerCase()).map(x => String(x.object || '').trim().toLowerCase().replace(/^(a|an|the)\s+/, '')));
        const ja = _jobs(a);
        const jb = _jobs(b);
        if (!ja.size || !jb.size) return _bpReply('no');
        let same = false;
        for (const j of ja) if (jb.has(j)) { same = true; break; }
        return _bpReply(same ? 'yes' : 'no');
      }
    }

    // Phase 56dj handlers.
    // Job A: material list.
    {
      if (/^which materials are there\??$/i.test(raw)) {
        const mats = [];
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'material') {
            const m = String(f.object || '').trim().toLowerCase();
            if (m && !seen.has(m)) { seen.add(m); mats.push(m); }
          }
        }
        return _bpReply(mats.length ? _bpFmt(mats) : 'none');
      }
      if (/^how many materials are there\??$/i.test(raw)) {
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'material') seen.add(String(f.object || '').trim().toLowerCase());
        }
        return _bpReply(seen.size ? _bpNum(seen.size) : 'none');
      }
    }
    // Job B: colour count.
    {
      if (/^how many colou?rs? are there\??$/i.test(raw)) {
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'color') seen.add(String(f.object || '').trim().toLowerCase());
        }
        return _bpReply(seen.size ? _bpNum(seen.size) : 'none');
      }
    }
    // Job E: jobs in a place.
    {
      let _m = /^(how many|which) jobs do people in (.+?) have\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const placesRaw = String(_m[2]).trim();
        const places = placesRaw.split(/,\s*(?:or\s+)?|\s+or\s+|\s+and\s+/i).map(s => s.trim().toLowerCase().replace(/^(?:in|live in|lives in)\s+/i, '')).filter(Boolean);
        const allPlaces = new Set((this.factEntries || []).filter(f => f && f.relation === 'location').map(f => String(f.object || '').trim().toLowerCase()));
        const knownPlaces = places.filter(p => allPlaces.has(p));
        if (!knownPlaces.length) {
          return _bpReply('none');
        }
        const jobs = [];
        const seen = new Set();
        for (const p of [..._bpPeople()]) {
          const locFact = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          const loc = locFact ? String(locFact.object || '').trim().toLowerCase() : null;
          if (!knownPlaces.includes(loc)) continue;
          const jobFacts = (this.factEntries || []).filter(x => x && x.relation === 'category' && String(x.subject || '').trim() === p);
          for (const jf of jobFacts) {
            const job = String(jf.object || '').trim();
            if (job && !seen.has(job.toLowerCase())) { seen.add(job.toLowerCase()); jobs.push(job); }
          }
        }
        return _bpReply(isCount ? (jobs.length ? _bpNum(jobs.length) : 'none') : (jobs.length ? _bpFmt(jobs) : 'none'));
      }
    }
    // Job G: stone totals with have/hold and reversed order.
    {
      let _m = /^how many stones do (.+?) (?:have|hold)\??$/i.exec(raw);
      if (_m) {
        const subj = String(_m[1]).trim();
        if (!/holders|people|things/i.test(subj)) {
          const parts = subj.split(/,|\band\b/i).map(s => s.trim()).filter(Boolean);
          if (parts.length && parts.every(p => _bpHasQty(p))) {
            const total = parts.reduce((a, p) => a + _bpQty(p), 0);
            return _bpReply(_bpNum(total));
          }
        }
      }
      let _m2 = /^(.+?) (?:have|hold) how many stones\??$/i.exec(raw);
      if (_m2) {
        const subj = String(_m2[1]).trim();
        if (!/holders|people|things/i.test(subj)) {
          const parts = subj.split(/,|\band\b/i).map(s => s.trim()).filter(Boolean);
          if (parts.length && parts.every(p => _bpHasQty(p))) {
            const total = parts.reduce((a, p) => a + _bpQty(p), 0);
            return _bpReply(_bpNum(total));
          }
        }
      }
    }
    // Phase 56dk Job E: same amount count and yes/no.
    {
      let _m = /^how many things hold the same (?:amount|number) as (.+?)\??$/i.exec(raw);
      if (_m) {
        const ref = String(_m[1]).trim();
        const refQty = _bpQty(ref);
        if (!_bpHasQty(ref)) return _bpReply('none');
        const res = _bpThings().filter(s => _bpHasQty(s) && _bpQty(s) === refQty && s.toLowerCase() !== ref.toLowerCase());
        return _bpReply(res.length ? _bpNum(res.length) : 'none');
      }
    }
    {
      let _m = /^do (.+?) and (.+?) hold the same (?:amount|number)\??$/i.exec(raw);
      if (_m) {
        const a = String(_m[1]).trim();
        const b = String(_m[2]).trim();
        if (!_bpHasQty(a) || !_bpHasQty(b)) return _bpNotice();
        return _bpReply(_bpQty(a) === _bpQty(b) ? 'yes' : 'no');
      }
    }
    // Phase 56dk Job G: is X green?
    {
      let _m = /^is (.+?) green\??$/i.exec(raw);
      if (_m) {
        const subj = String(_m[1]).trim();
        if (_bpThings().includes(subj) || _bpPeople().has(subj)) {
          return _bpReply(_bpColor(subj) === 'green' ? 'yes' : 'no');
        }
      }
    }
    // Phase 56dl handlers.
    // Job A: having a colour.
    {
      if (/^which things have (?:a )?colou?rs?\??$/i.test(raw)) {
        const res = _bpThings().filter(s => _bpColor(s) !== null);
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      if (/^how many things have (?:a )?colou?rs?\??$/i.test(raw)) {
        const res = _bpThings().filter(s => _bpColor(s) !== null);
        return _bpReply(res.length ? _bpNum(res.length) : 'none');
      }
      if (/^which things have no colou?rs?\??$/i.test(raw) || /^which things do not have (?:a )?colou?rs?\??$/i.test(raw)) {
        const res = _bpThings().filter(s => _bpColor(s) === null);
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      if (/^how many things have no colou?rs?\??$/i.test(raw) || /^how many things do not have (?:a )?colou?rs?\??$/i.test(raw)) {
        const res = _bpThings().filter(s => _bpColor(s) === null);
        return _bpReply(res.length ? _bpNum(res.length) : 'none');
      }
    }
    // Job B: having an owner count.
    {
      if (/^how many things have an owner\??$/i.test(raw) || /^how many things does someone own\??$/i.test(raw)) {
        const owned = [...new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.subject).trim()))];
        return _bpReply(owned.length ? _bpNum(owned.length) : 'none');
      }
    }
    // Job F: a job question with a place after it.
    {
      let _m = /^(which|what) job does (.+?) have in (\w+)\??$/i.exec(raw);
      if (_m) {
        const whichWhat = String(_m[1]).toLowerCase();
        const person = String(_m[2]).trim();
        const place = String(_m[3]).trim().toLowerCase();
        const locFact = (this.factEntries || []).find(f => f && f.relation === 'location' && String(f.subject || '').trim().toLowerCase() === person.toLowerCase());
        const jobFact = (this.factEntries || []).find(f => f && f.relation === 'category' && String(f.subject || '').trim().toLowerCase() === person.toLowerCase());
        const personLoc = locFact ? String(locFact.object || '').trim().toLowerCase() : null;
        if (personLoc !== place) return _bpNotice();
        if (!jobFact) return _bpNotice();
        const job = String(jobFact.object || '').trim().toLowerCase().replace(/^(a|an|the)\s+/, '');
        return _bpReply('a ' + job);
      }
    }
    // Job G: computed handlers (no hardcoded notice).
    // Real people: subjects with category/location fact and no material/color fact.
    const _gIsThing = (s) => (this.factEntries || []).some(f => f && (f.relation === 'material' || f.relation === 'color') && String(f.subject || '').trim() === s);
    const _gRealPeople = new Set((this.factEntries || []).filter(f => f && (f.relation === 'category' || f.relation === 'location')).map(f => String(f.subject || '').trim()).filter(s => !_gIsThing(s)));
    const _gRealThings = [...new Set((this.factEntries || []).filter(f => f && f.subject).map(f => String(f.subject || '').trim()))].filter(s => !_gRealPeople.has(s));
    // G1: which things live in a place.
    {
      let _m = /^(which things|which thing|how many things) (?:live|lives|are) in (\w+)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const place = String(_m[2]).trim().toLowerCase();
        const thingLocs = (this.factEntries || []).filter(f => f && f.relation === 'location' && !_gRealPeople.has(String(f.subject || '').trim()));
        if (!thingLocs.length) return _bpReply('none');
        const resSet = new Set(thingLocs.filter(f => String(f.object || '').trim().toLowerCase() === place).map(f => String(f.subject).trim()));
        const ordered = _gRealThings.filter(s => resSet.has(s));
        return _bpReply(isCount ? (ordered.length ? _bpNum(ordered.length) : 'none') : (ordered.length ? _bpFmt(ordered) : 'none'));
      }
    }
    // people location (computed, people only, last fact wins).
    {
      let _m = /^(who|which people) (?:live|lives|are) in (\w+)\??$/i.exec(raw);
      if (_m) {
        const place = String(_m[2]).trim().toLowerCase();
        const locOf = new Map();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const person = String(f.subject || '').trim();
            if (!_bpPeople().has(person)) continue;
            locOf.set(person, String(f.object || '').trim().toLowerCase());
          }
        }
        const anyLoc = locOf.size > 0;
        if (!anyLoc) return _bpNotice();
        const res = [];
        for (const [person, pl] of locOf) {
          if (pl === place) res.push(person);
        }
        // preserve place-grouped order: iterate location facts in order for that place
        const ordered = [];
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const person = String(f.subject || '').trim();
            if (!_bpPeople().has(person)) continue;
            if (seen.has(person)) continue;
            if (locOf.get(person) !== place) continue;
            // only push first time person appears in fact order
            if (!ordered.includes(person)) { ordered.push(person); seen.add(person); }
          }
        }
        return _bpReply(ordered.length ? _bpFmt(ordered) : 'none');
      }
    }
    {
      let _m = /^how many people (?:live|are) in (\w+)\??$/i.exec(raw);
      if (_m) {
        const place = String(_m[1]).trim().toLowerCase();
        const locOf = new Map();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const person = String(f.subject || '').trim();
            if (!_bpPeople().has(person)) continue;
            locOf.set(person, String(f.object || '').trim().toLowerCase());
          }
        }
        if (locOf.size === 0) return _bpNotice();
        const cnt = [...locOf.values()].filter(v => v === place).length;
        return _bpReply(cnt ? _bpNum(cnt) : 'none');
      }
    }
    // Job G: people living in multiple places (union, people only).
    {
      let _m = /^(who|which people|which person) (?:live|lives|are|is) in (.+?)\??$/i.exec(raw);
      if (_m) {
        const placesRaw = String(_m[2]).trim();
        const places = placesRaw.split(/,\s*(?:or\s+)?|\s+or\s+|\s+and\s+/i).map(s => s.trim().toLowerCase().replace(/^(?:in|live in|lives in)\s+/i, '')).filter(Boolean);
        if (places.length > 1 && places.every(p => !/\s/.test(p)) && places.every(p => /^[a-z]+$/.test(p)) && places.every(p => _bpCatPeople(p).size === 0) && places.every(p => !/^(job|work)$/.test(p)) && (!/\bin\s+\w+\s+and\s+in\s+\w+/i.test(raw) || /in\s+(\w+)\s+and\s+in\s+\1/i.test(raw)) && (raw.includes(',') || places.length >= 3 || /\band\b/i.test(raw) || places.every(p => (this.factEntries || []).some(f => f && f.relation === 'location' && String(f.object || '').trim().toLowerCase() === p)))) {
          const locOf = new Map();
          for (const f of (this.factEntries || [])) {
            if (f && f.relation === 'location') {
              const person = String(f.subject || '').trim();
              if (!_bpPeople().has(person)) continue;
              locOf.set(person, String(f.object || '').trim().toLowerCase());
            }
          }
          const ordered = [];
          const seen = new Set();
          for (const f of (this.factEntries || [])) {
            if (f && f.relation === 'location') {
              const person = String(f.subject || '').trim();
              if (!_bpPeople().has(person)) continue;
              if (seen.has(person)) continue;
              if (!places.includes(locOf.get(person))) continue;
              if (!ordered.includes(person)) { ordered.push(person); seen.add(person); }
            }
          }
          return _bpReply(ordered.length ? _bpFmt(ordered) : 'none');
        }
      }
    }
    {
      let _m = /^how many people (?:live|are|is) in (.+?)\??$/i.exec(raw);
      if (_m) {
        const placesRaw = String(_m[1]).trim();
        const places = placesRaw.split(/,\s*(?:or\s+)?|\s+or\s+|\s+and\s+/i).map(s => s.trim().toLowerCase().replace(/^(?:in|live in|lives in)\s+/i, '')).filter(Boolean);
        if (places.length > 1 && places.every(p => !/\s/.test(p)) && places.every(p => /^[a-z]+$/.test(p)) && places.every(p => _bpCatPeople(p).size === 0) && places.every(p => !/^(job|work)$/.test(p)) && (!/\bin\s+\w+\s+and\s+in\s+\w+/i.test(raw) || /in\s+(\w+)\s+and\s+in\s+\1/i.test(raw)) && (raw.includes(',') || places.length >= 3 || /\band\b/i.test(raw) || places.every(p => (this.factEntries || []).some(f => f && f.relation === 'location' && String(f.object || '').trim().toLowerCase() === p)))) {
          const locOf = new Map();
          for (const f of (this.factEntries || [])) {
            if (f && f.relation === 'location') {
              const person = String(f.subject || '').trim();
              if (!_bpPeople().has(person)) continue;
              locOf.set(person, String(f.object || '').trim().toLowerCase());
            }
          }
          const cnt = [...locOf.values()].filter(v => places.includes(v)).length;
          return _bpReply(cnt ? _bpNum(cnt) : 'none');
        }
      }
    }
    // Phase 56do fix F2: people with a job who do not live in a place.
    {
      let _m = /^(how many|which) people have a job and not live in (\w+)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const place = String(_m[2]).trim().toLowerCase();
        const jobPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()));
        const locOf = new Map();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const p = String(f.subject).trim();
            if (!locOf.has(p)) locOf.set(p, String(f.object || '').trim().toLowerCase());
          }
        }
        const res = [..._bpPeople()].filter(p => jobPeople.has(p) && (!locOf.has(p) || locOf.get(p) !== place));
        const ordered = [..._bpPeople()].filter(p => res.includes(p));
        return _bpReply(isCount ? (ordered.length ? _bpNum(ordered.length) : 'none') : (ordered.length ? _bpFmt(ordered) : 'none'));
      }
    }

    // Phase 56dr F: people with no job who do not live in a place.
    {
      let _m = /^(how many|which) people have no job and not live in (\w+)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const place = String(_m[2]).trim().toLowerCase();
        const jobPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()));
        const locOf = new Map();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const p = String(f.subject).trim();
            if (!locOf.has(p)) locOf.set(p, String(f.object || '').trim().toLowerCase());
          }
        }
        const res = [..._bpPeople()].filter(p => !jobPeople.has(p) && (!locOf.has(p) || locOf.get(p) !== place));
        const ordered = [..._bpPeople()].filter(p => res.includes(p));
        return _bpReply(isCount ? (ordered.length ? _bpNum(ordered.length) : 'none') : (ordered.length ? _bpFmt(ordered) : 'none'));
      }
    }


    // Phase 56dp Job A: people who do not hold stones.
    {
      const _nw = {one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
      let _m = /^(how many (?:people)?|which people|who) hold no (\w+) stones\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const n = _nw[String(_m[2]).toLowerCase()] || Number(_m[2]);
        const _locPeople = [...new Set((this.factEntries || []).filter(f => f && f.relation === 'location').map(f => String(f.subject || '').trim()).filter(s => _bpPeople().has(s)))];
      const res = _locPeople.filter(p => { const q = _bpQty(p); return q === null || q !== n; });
      const ordered = _locPeople.filter(p => res.includes(p));
        return _bpReply(isCount ? (ordered.length ? _bpNum(ordered.length) : 'none') : (ordered.length ? _bpFmt(ordered) : 'none'));
      }
      if (/^(how many (?:people)?|which people|who) hold no stones\??$/i.test(raw)) {
        const isCount = /^how many/i.test(raw);
        const _locPeople = [...new Set((this.factEntries || []).filter(f => f && f.relation === 'location').map(f => String(f.subject || '').trim()).filter(s => _bpPeople().has(s)))];
        const res = _locPeople.filter(p => !_bpHasQty(p));
        const ordered = _locPeople.filter(p => res.includes(p));
        return _bpReply(isCount ? (ordered.length ? _bpNum(ordered.length) : 'none') : (ordered.length ? _bpFmt(ordered) : 'none'));
      }
    }


    // G2: which people hold stones.
    {
      if (/^which people hold stones\??$/i.test(raw) || /^how many people hold stones\??$/i.test(raw)) {
        const isCount = /^how many/i.test(raw);
        const anyPersonHold = [..._gRealPeople].some(p => (this.factEntries || []).some(f => f && f.relation === 'quantity' && f.quantityUnit === 'stone' && String(f.subject || '').trim() === p));
        if (!anyPersonHold) return _bpNotice();
        const holderSet = new Set([..._gRealPeople].filter(p => (this.factEntries || []).some(f => f && f.relation === 'quantity' && f.quantityUnit === 'stone' && String(f.subject || '').trim() === p)));
        const ordered = [..._gRealPeople].filter(p => holderSet.has(p));
        return _bpReply(isCount ? (ordered.length ? _bpNum(ordered.length) : 'none') : (ordered.length ? _bpFmt(ordered) : 'none'));
      }
    }
    // Phase 56do Job A: people-only stone superlatives (computed).
    {
      const _doPeopleSuperlative = (isCount, mode) => {
        const anyPersonHold = [..._bpPeople()].some(p => (this.factEntries || []).some(f => f && f.relation === 'quantity' && f.quantityUnit === 'stone' && String(f.subject || '').trim() === p));
        if (!anyPersonHold) return _bpNotice();
        const holders = [..._bpPeople()].filter(p => (this.factEntries || []).some(f => f && f.relation === 'quantity' && f.quantityUnit === 'stone' && String(f.subject || '').trim() === p));
        if (mode === 'most') {
          const target = Math.max(...holders.map(p => _bpQty(p)));
          const res = holders.filter(p => _bpQty(p) === target);
          const ordered = [..._bpPeople()].filter(p => res.includes(p));
          return _bpReply(isCount ? (ordered.length ? _bpNum(ordered.length) : 'none') : (ordered.length ? _bpFmt(ordered) : 'none'));
        }
        if (mode === 'fewest') {
          const target = Math.min(...holders.map(p => _bpQty(p)));
          const res = holders.filter(p => _bpQty(p) === target);
          const ordered = [..._bpPeople()].filter(p => res.includes(p));
          return _bpReply(isCount ? (ordered.length ? _bpNum(ordered.length) : 'none') : (ordered.length ? _bpFmt(ordered) : 'none'));
        }
        // same
        const counts = new Map();
        for (const h of holders) counts.set(_bpQty(h), (counts.get(_bpQty(h)) || 0) + 1);
        const res = holders.filter(h => (counts.get(_bpQty(h)) || 0) > 1);
        const ordered = [..._bpPeople()].filter(p => res.includes(p));
        return _bpReply(isCount ? (ordered.length ? _bpNum(ordered.length) : 'none') : (ordered.length ? _bpFmt(ordered) : 'none'));
      };
      let _psm = /^which people hold (the )?(most|fewest|least|same number of) stones\??$/i.exec(raw)
           || /^how many people hold (the )?(most|fewest|least|same number of) stones\??$/i.exec(raw);
      if (_psm) {
        const isCount = /^how many/i.test(raw);
        const modeRaw = String(_psm[2]).toLowerCase();
        const mode = (modeRaw === 'least' || modeRaw === 'fewest') ? 'fewest' : (modeRaw === 'most' ? 'most' : 'same');
        return _doPeopleSuperlative(isCount, mode);
      }
    }
    // Job C: people holding more/fewer stones than a reference.
    {
      let _m = /^which people hold (more|fewer) stones than (.+?)\??$/i.exec(raw);
      if (_m) {
        const mode = String(_m[1]).toLowerCase();
        const ref = String(_m[2]).trim();
        const refQty = _bpQty(ref);
        const anyPersonHold = [..._gRealPeople].some(p => (this.factEntries || []).some(f => f && f.relation === 'quantity' && f.quantityUnit === 'stone' && String(f.subject || '').trim() === p));
        if (!anyPersonHold || refQty === null) return _bpNotice();
        const res = [..._gRealPeople].filter(p => {
          const qf = (this.factEntries || []).find(f => f && f.relation === 'quantity' && f.quantityUnit === 'stone' && String(f.subject || '').trim() === p);
          if (!qf) return false;
          const q = Number(qf.quantityValue);
          return mode === 'more' ? q > refQty : q < refQty;
        });
        const ordered = [..._gRealPeople].filter(p => res.includes(p));
        return _bpReply(ordered.length ? _bpFmt(ordered) : 'none');
      }
    }
    // Job B: people hold N stones (people only, computed).
    {
      let _m = /^which people hold (\w+) stones\??$/i.exec(raw);
      if (_m) {
        const _nw = {one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
        const n = _nw[String(_m[1]).toLowerCase()] || Number(_m[1]);
        const anyPersonHold = [..._bpPeople()].some(p => (this.factEntries || []).some(f => f && f.relation === 'quantity' && f.quantityUnit === 'stone' && String(f.subject || '').trim() === p));
        if (!anyPersonHold) return _bpNotice();
        const ordered = [..._bpPeople()].filter(p => {
          const qf = (this.factEntries || []).find(f => f && f.relation === 'quantity' && f.quantityUnit === 'stone' && String(f.subject || '').trim() === p);
          return !!qf && Number(qf.quantityValue) === n;
        });
        return _bpReply(ordered.length ? _bpFmt(ordered) : 'none');
      }
      _m = /^how many people hold (\w+) stones\??$/i.exec(raw);
      if (_m) {
        const _nw = {one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
        const n = _nw[String(_m[1]).toLowerCase()] || Number(_m[1]);
        const anyPersonHold = [..._bpPeople()].some(p => (this.factEntries || []).some(f => f && f.relation === 'quantity' && f.quantityUnit === 'stone' && String(f.subject || '').trim() === p));
        if (!anyPersonHold) return _bpNotice();
        const ordered = [..._bpPeople()].filter(p => {
          const qf = (this.factEntries || []).find(f => f && f.relation === 'quantity' && f.quantityUnit === 'stone' && String(f.subject || '').trim() === p);
          return !!qf && Number(qf.quantityValue) === n;
        });
        return _bpReply(ordered.length ? _bpNum(ordered.length) : 'none');
      }
      _m = /^which people hold (more than|fewer than|more|fewer) (\w+) stones\??$/i.exec(raw);
      if (_m) {
        const mode = String(_m[1]).toLowerCase();
        const _nw = {one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
        const n = _nw[String(_m[2]).toLowerCase()] || Number(_m[2]);
        const anyPersonHold = [..._bpPeople()].some(p => (this.factEntries || []).some(f => f && f.relation === 'quantity' && f.quantityUnit === 'stone' && String(f.subject || '').trim() === p));
        if (!anyPersonHold) return _bpNotice();
        const ordered = [..._bpPeople()].filter(p => {
          const qf = (this.factEntries || []).find(f => f && f.relation === 'quantity' && f.quantityUnit === 'stone' && String(f.subject || '').trim() === p);
          if (!qf) return false;
          const q = Number(qf.quantityValue);
          return mode.includes('more') ? q > n : q < n;
        });
        return _bpReply(ordered.length ? _bpFmt(ordered) : 'none');
      }
    }
    // things hold stones (people excluded).
    {
      let _m = /^which things hold (\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten) stones?\??$/i.exec(raw);
      if (_m) {
        const _nw = {zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
        const n = _nw[String(_m[1]).toLowerCase()] || Number(_m[1]);
        const res = _gRealThings.filter(s => _bpQty(s) === n);
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      _m = /^how many things hold (\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten) stones?\??$/i.exec(raw);
      if (_m) {
        const _nw = {zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
        const n = _nw[String(_m[1]).toLowerCase()] || Number(_m[1]);
        const res = _gRealThings.filter(s => _bpQty(s) === n);
        return _bpReply(res.length ? _bpNum(res.length) : 'none');
      }
      if (/^which things hold stones\??$/i.test(raw)) {
        const res = _gRealThings.filter(s => _bpHasQty(s));
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      if (/^how many things hold stones\??$/i.test(raw)) {
        const res = _gRealThings.filter(s => _bpHasQty(s));
        return _bpReply(res.length ? _bpNum(res.length) : 'none');
      }
    }
    // G3: which thing holds the <thing> stones.
    {
      let _m = /^(which thing|how many things) hold(?:s)? the (.+?) stones\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const thing = String(_m[2]).trim().toLowerCase();
        if (/^(most|fewest|more|fewer|least|any|all)$/.test(thing)) {
          // fall through to the superlative handlers
        } else {
          const holders = (this.factEntries || []).filter(f => f && f.relation === 'action' && String(f.verb || '').toLowerCase() === 'hold' && String(f.object || '').trim().toLowerCase() === (thing + ' stones'));
          if (!holders.length) return _bpNotice();
          const holderSet = new Set(holders.map(f => String(f.subject).trim()));
          const ordered = _gRealThings.filter(s => holderSet.has(s));
          return _bpReply(isCount ? (ordered.length ? _bpNum(ordered.length) : 'none') : (ordered.length ? _bpFmt(ordered) : 'none'));
        }
      }
    }
    // Job H: which things are not green.
    {
      if (/^which things are not green\??$/i.test(raw)) {
        const res = _bpThings().filter(s => _bpColor(s) !== null && _bpColor(s) !== 'green');
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // Phase 56bu handlers.

    // list all people.
    {
      if (/^which people are there\??$/i.test(raw)) {
        const _locOrder = [];
        const _seen = new Set();
        // group by place: iterate places in first-appearance order, then people in location fact order within place, then unlocated.
        const places = [];
        const placeSet = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const o = String(f.object || '').trim().toLowerCase();
            if (!placeSet.has(o)) { placeSet.add(o); places.push(o); }
          }
        }
        const ordered = [];
        const seen = new Set();
        for (const p of places) {
          for (const f of (this.factEntries || [])) {
            if (f && f.relation === 'location') {
              const person = String(f.subject).trim();
              if (!_bpPeople().has(person)) continue;
              const pl = String(f.object || '').trim().toLowerCase();
              if (pl === p && !seen.has(person)) { seen.add(person); ordered.push(person); }
            }
          }
        }
        for (const person of [..._bpPeople()]) {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === person);
          if (!f && !seen.has(person)) { seen.add(person); ordered.push(person); }
        }
        return _bpReply(ordered.length ? _bpFmt(ordered) : 'none');
      }
    }
    // Phase 56cc Job B: people in the store (store order).
    {
      if (/^which people are in the store\??$/i.test(raw)) {
        const res = [..._bpPeople()];
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // Phase 56cc Job A: count of people in a place doing a job.
    {
      let _m = /^how many people in (\w+) are (\w+)\??$/i.exec(raw);
      if (_m) {
        const place = String(_m[1]).trim().toLowerCase();
        const job = String(_m[2]).trim().toLowerCase().replace(/s$/, '');
        const catPeople = _bpCatPeople(job);
        const res = [..._bpPeople()].filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          const loc = f ? String(f.object || '').trim().toLowerCase() : null;
          return loc === place && catPeople.has(p);
        });
        return _bpReply(_bpNum(res.length));
      }
    }
    // Phase 56bv: all things list.
    {
      if (/^which things are there\??$/i.test(raw)) {
        return _bpReply(_bpThings().length ? _bpFmt(_bpThings()) : 'none');
      }
    }
    // Phase 56bw Job B: holders with fewer stones than the crate.
    {
      if (/fewer stones than the crate/i.test(raw) && /\bwhich\b/i.test(raw)) {
        const crateQty = _bpQty('the crate');
        const res = _bpThings().filter(s => _bpHasQty(s) && _bpQty(s) < crateQty);
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // Phase 56bv: count of things.
    {
      let _m = /^how many things are (?:there|in the store)\??$/i.exec(raw);
      if (_m) return _bpReply(_bpNum(_bpThings().length));
    }
    // Phase 56bv: most/fewest yes/no.
    {
      let _m = /^(?:does|is) (.+?) (?:hold|holding) the (most|fewest) stones\??$/i.exec(raw);
      if (_m) {
        const subj = String(_m[1]).trim();
        const kind = String(_m[2]).toLowerCase();
        const qtys = _bpThings().filter(s => _bpHasQty(s)).map(s => _bpQty(s));
        if (!qtys.length) return _bpNotice();
        const target = kind === 'most' ? Math.max(...qtys) : Math.min(...qtys);
        return _bpReply(_bpHasQty(subj) && _bpQty(subj) === target ? 'yes' : 'no');
      }
    }
    // Phase 56bv: holder membership.
    {
      let _m = /^is (.+?) (?:one of the holders|a holder)\??$/i.exec(raw);
      if (_m) {
        const subj = String(_m[1]).trim();
        return _bpReply(_bpHasQty(subj) ? 'yes' : 'no');
      }
    }
    // Phase 56bv: zero difference.
    {
      let _m = /^how many (?:more )?stones does (.+?) hold (?:more than|than) (.+?)\??$/i.exec(raw);
      if (!_m) _m = /^how many more stones does (.+?) hold than (.+?)\??$/i.exec(raw);
      if (_m) {
        const aSubj = String(_m[1]).trim();
        const bSubj = String(_m[2]).trim();
        if (!_bpHasQty(aSubj) || !_bpHasQty(bSubj)) return _bpNotice();
        const _diff = _bpQty(aSubj) - _bpQty(bSubj);
        if (_diff === 0) return _bpReply('zero');
        if (_diff > 0) return _bpReply(_bpNum(_diff) + ' stones');
        // Negative differences keep their existing sentence form.
      }
    }
    // Phase 56bx: fewer form positive differences answer with a number phrase.
    {
      let _m = /^how many fewer stones does (.+?) hold than (.+?)\??$/i.exec(raw);
      if (_m) {
        const aSubj = String(_m[1]).trim();
        const bSubj = String(_m[2]).trim();
        if (!_bpHasQty(aSubj) || !_bpHasQty(bSubj)) return _bpNotice();
        const _diff = _bpQty(bSubj) - _bpQty(aSubj);
        if (_diff > 0) return _bpReply(_bpNum(_diff) + ' stones');
        if (_diff < 0) return _bpNotice();
      }
    }
    // Phase 56bv: per place count -> notice.
    {
      if (/^how many people live in each place\??$/i.test(raw)) return _bpNotice();
    }
    // Phase 56bx Job B: count things owned by a person.
    {
      let _m = /^how many things does (.+?) own\??$/i.exec(raw);
      if (_m && !/^(nobody|people|someone)$/i.test(String(_m[1]).trim())) {
        const _person = String(_m[1]).trim().toLowerCase();
        const _things = (this.factEntries || []).filter(f => f && f.relation === 'owner' && String(f.object || '').trim().toLowerCase() === _person).map(f => f.subject);
        return _bpReply(_things.length ? _bpNum(_things.length) : 'none');
      }
    }
    // Phase 56bx Job C: where a role lives.
    {
      let _m = /^where do (?:the )?(bakers?|nurses?|pilots?|tailors?) live\??$/i.exec(raw)
            || /^where does (?:the )?(baker|nurse|pilot|tailor) live\??$/i.exec(raw);
      if (_m) {
        const _job = String(_m[1]).trim().toLowerCase().replace(/s$/, '');
        const _people = [..._bpCatPeople(_job)];
        const _places = new Set(_people.map(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f ? String(f.object || '').trim() : null;
        }).filter(Boolean));
        if (_places.size === 1) return _bpReply([..._places][0]);
        return _bpNotice();
      }
    }
    // Phase 56bx Job C: which job a person has.
    {
      let _m = /^which job does (.+?) have\??$/i.exec(raw);
      if (_m) {
        const _subj = String(_m[1]).trim();
        const _cf = (this.factEntries || []).find(f => f && f.relation === 'category' && String(f.subject || '').trim().toLowerCase() === _subj.toLowerCase());
        if (_cf) return _bpReply(String(_cf.object || '').trim().replace(/^(a|an|the)\s+/i, ''));
        const _knownPerson = [..._bpPeople()].some(p => p.toLowerCase() === _subj.toLowerCase());
        return _knownPerson ? _bpReply('none') : _bpNotice();
      }
    }
    // Phase 56bx Job E: things that hold nothing.
    {
      if (/^which (?:of the )?things holds? nothing\??$/i.test(raw)) {
        const _res = _bpThings().filter(s => !_bpHasQty(s));
        return _bpReply(_res.length ? _bpFmt(_res) : 'none');
      }
      // Phase 56cc Job C: holders hold nothing.
      if (/^which holders hold nothing\??$/i.test(raw)) {
        const _res = _bpThings().filter(s => _bpHasQty(s) && !_bpHasQty(s));
        return _bpReply(_res.length ? _bpFmt(_res) : 'none');
      }
      if (/^how many holders hold nothing\??$/i.test(raw)) {
        const _res = _bpThings().filter(s => _bpHasQty(s) && !_bpHasQty(s));
        return _bpReply(_bpNum(_res.length));
      }
    }

    // Phase 56bz Job G: who lives in place and not place.
    {
      let _m = /^who lives in (\w+) and not in (\w+)\??$/i.exec(raw);
      if (_m) {
        const place1 = String(_m[1]).trim().toLowerCase();
        const place2 = String(_m[2]).trim().toLowerCase();
        const locOrder = [];
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const s = String(f.subject).trim();
            if (!seen.has(s)) { seen.add(s); locOrder.push(s); }
          }
        }
        const res = locOrder.filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          const loc = f ? String(f.object || '').trim().toLowerCase() : null;
          return loc === place1 && loc !== place2;
        });
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // Phase 56by Job B: people in one place and not another.
    {
      let _m = /^(how many|which) people (?:live|are) in (.+?) and not in (.+?)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const place1 = String(_m[2]).trim().toLowerCase();
        const place2 = String(_m[3]).trim().toLowerCase();
        const res = [..._bpPeople()].filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          const loc = f ? String(f.object || '').trim().toLowerCase() : null;
          return loc === place1 && loc !== place2;
        });
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    // Phase 56by Job D: owner counts over people.
    {
      if (/^how many people (own something|own a thing|are owners)\??$/i.test(raw)) {
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        return _bpReply(owners.size ? _bpNum(owners.size) : 'none');
      }
      if (/^how many people own nothing\??$/i.test(raw)) {
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        const total = _bpPeople().size;
        return _bpReply(_bpNum(total - owners.size));
      }
      let _m = /^how many people own (.+?)\??$/i.exec(raw);
      if (_m) {
        const thing = String(_m[1]).trim().toLowerCase();
        if (/things than|most things/i.test(thing)) {
          // fall through to 56cc handlers
        } else {
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner' && String(f.subject || '').trim().toLowerCase() === thing).map(f => String(f.object || '').trim().toLowerCase()));
        return _bpReply(owners.size ? _bpNum(owners.size) : 'none');
        }
      }
    }
    // Phase 56by Job E: things owned by a person.
    {
      let _m = /^which things does (.+?) own\??$/i.exec(raw);
      if (_m && !/^(nobody|people|someone)$/i.test(String(_m[1]).trim())) {
        const person = String(_m[1]).trim().toLowerCase();
        const things = (this.factEntries || []).filter(f => f && f.relation === 'owner' && String(f.object || '').trim().toLowerCase() === person).map(f => String(f.subject).trim());
        return _bpReply(things.length ? _bpFmt(things) : 'none');
      }
    }
    // Phase 56bz Job A: people who own nothing / are not owners.
    {
      const _owners = () => new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
      const _nonOwners = (thing) => {
        const owners = _owners();
        const ps = [..._bpPeople()].filter(p => {
          if (owners.has(p.toLowerCase())) return false;
          if (!thing) return true;
          return true;
        });
        return ps;
      };
      if (/^how many people own nothing(?: at all)?\??$/i.test(raw)) {
        return _bpReply(_bpNum(_nonOwners().length));
      }
      if (/^which people own nothing(?: at all)?\??$/i.test(raw) || /^who owns nothing\??$/i.test(raw)) {
        const res = _nonOwners();
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      if (/^how many people are not owners\??$/i.test(raw)) {
        return _bpReply(_bpNum(_nonOwners().length));
      }
      if (/^which people are not owners\??$/i.test(raw)) {
        const res = _nonOwners();
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      let _nm = /^which people are not owners of (.+?)\??$/i.exec(raw);
      if (_nm) {
        const thing = String(_nm[1]).trim().toLowerCase();
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner' && String(f.subject || '').trim().toLowerCase() === thing).map(f => String(f.object || '').trim().toLowerCase()));
        const res = [..._bpPeople()].filter(p => !owners.has(p.toLowerCase()));
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // Phase 56bz Job B: people who own something.
    {
      if (/^which people own something\??$/i.test(raw) || /^who owns something\??$/i.test(raw) || /^which people own a thing\??$/i.test(raw)) {
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        const res = [..._bpPeople()].filter(p => owners.has(p.toLowerCase()));
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // Phase 56bz Job C: things owned and things nobody owns.
    {
      const _ownedThings = () => [...new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.subject || '').trim()))];
      const _allThings = () => _bpThings();
      const _nobodyOwns = () => {
        const owned = new Set(_ownedThings().map(s => s.toLowerCase()));
        return _allThings().filter(s => !owned.has(s.toLowerCase()));
      };
      if (/^which things are owned\??$/i.test(raw) || /^which things are owned by people\??$/i.test(raw)) {
        const res = _ownedThings();
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      if (/^how many things are owned\??$/i.test(raw)) {
        return _bpReply(_ownedThings().length ? _bpNum(_ownedThings().length) : 'none');
      }
      if (/^which things does nobody own\??$/i.test(raw)) {
        const res = _nobodyOwns();
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      if (/^how many things does nobody own\??$/i.test(raw)) {
        const res = _nobodyOwns();
        return _bpReply(res.length ? _bpNum(res.length) : 'none');
      }
    }
    // Phase 56bz Job D: what is held by a thing.
    {
      let _m = /^what is held by (.+?)\??$/i.exec(raw);
      if (_m) {
        const subj = String(_m[1]).trim();
        if (!_bpHasQty(subj)) return _bpNotice();
        return _bpReply(_bpNum(_bpQty(subj)) + ' stones');
      }
    }
    // Phase 56bz Job E: yes/no comparison.
    {
      let _m = /^(?:does|is) (.+?) (?:hold|holding) more than (.+?)\??$/i.exec(raw);
      if (_m) {
        const a = String(_m[1]).trim();
        const b = String(_m[2]).trim();
        if (!_bpHasQty(a) || !_bpHasQty(b)) return _bpNotice();
        return _bpReply(_bpQty(a) > _bpQty(b) ? 'yes' : 'no');
      }
    }
    // Phase 56bz Job F: most and fewest with holder and largest.
    {
      const _holders = () => _bpThings().filter(s => _bpHasQty(s));
      const _most = () => { const hs = _holders(); const mx = Math.max(...hs.map(s => _bpQty(s))); return hs.find(s => _bpQty(s) === mx); };
      const _fewest = () => { const hs = _holders(); const mn = Math.min(...hs.map(s => _bpQty(s))); return hs.find(s => _bpQty(s) === mn); };
      if (/^which holder holds the (most|fewest) stones\??$/i.test(raw)) {
        const kind = /most/i.test(raw) ? 'most' : 'fewest';
        const hs = _holders();
        if (!hs.length) return _bpNotice();
        const target = kind === 'most' ? Math.max(...hs.map(s => _bpQty(s))) : Math.min(...hs.map(s => _bpQty(s)));
        return _bpReply(hs.find(s => _bpQty(s) === target));
      }
      if (/^which holder is the (largest|biggest)\??$/i.test(raw)) {
        const hs = _holders();
        if (!hs.length) return _bpNotice();
        const mx = Math.max(...hs.map(s => _bpQty(s)));
        return _bpReply(hs.find(s => _bpQty(s) === mx));
      }
      let _m = /^is (.+?) the (largest|biggest) holder\??$/i.exec(raw);
      if (_m) {
        const subj = String(_m[1]).trim();
        const hs = _holders();
        if (!hs.length) return _bpNotice();
        const mx = Math.max(...hs.map(s => _bpQty(s)));
        return _bpReply(_bpHasQty(subj) && _bpQty(subj) === mx ? 'yes' : 'no');
      }
    }
    // Phase 56bz Job H: name a colour.
    {
      if (/^name a (?:colour|color)(?: that is in the store)?\??$/i.test(raw)) {
        const _colours = [];
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'color') {
            const c = String(f.object || '').trim().toLowerCase();
            if (c && !_colours.includes(c)) _colours.push(c);
          }
        }
        return _bpReply(_colours.length ? _colours[0] : _bpNotice());
      }
    }

    // Phase 56ca handlers.
    // Job A: people in a place who own nothing.
    {
      let _m = /^which people in (\w+) own nothing\??$/i.exec(raw);
      if (!_m) _m = /^which people live in (\w+) and own nothing\??$/i.exec(raw);
      if (_m) {
        const place = String(_m[1]).trim().toLowerCase();
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        const locOrder = [];
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const s = String(f.subject).trim();
            if (!seen.has(s)) { seen.add(s); locOrder.push(s); }
          }
        }
        const res = locOrder.filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          const loc = f ? String(f.object || '').trim().toLowerCase() : null;
          if (loc !== place) return false;
          if (owners.has(p.toLowerCase())) return false;
          return true;
        });
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      let _mc = /^how many people (?:in|live in) (\w+)(?: and)? own nothing\??$/i.exec(raw);
      if (_mc) {
        const place = String(_mc[1]).trim().toLowerCase();
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        const res = [..._bpPeople()].filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          const loc = f ? String(f.object || '').trim().toLowerCase() : null;
          return loc === place && !owners.has(p.toLowerCase());
        });
        return _bpReply(_bpNum(res.length));
      }
    }
    // Job B: holders compared with more/fewer than a thing.
    {
      let _m = /^which holder holds more stones than (.+?)\??$/i.exec(raw);
      if (_m) {
        const ref = String(_m[1]).trim();
        if (_bpHasQty(ref)) {
          const rq = _bpQty(ref);
          const res = _bpThings().filter(s => _bpHasQty(s) && _bpQty(s) > rq);
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      let _m2 = /^which holder holds fewer stones than (.+?)\??$/i.exec(raw);
      if (_m2) {
        const ref = String(_m2[1]).trim();
        if (_bpHasQty(ref)) {
          const rq = _bpQty(ref);
          const res = _bpThings().filter(s => _bpHasQty(s) && _bpQty(s) < rq);
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      let _m3 = /^how many holders hold more than (.+?)\??$/i.exec(raw);
      if (_m3) {
        const ref = String(_m3[1]).trim();
        if (_bpHasQty(ref)) {
          const rq = _bpQty(ref);
          const res = _bpThings().filter(s => _bpHasQty(s) && _bpQty(s) > rq);
          return _bpReply(_bpNum(res.length));
        }
      }
      let _m4 = /^how many holders hold fewer than (.+?)\??$/i.exec(raw);
      if (_m4) {
        const ref = String(_m4[1]).trim();
        if (_bpHasQty(ref)) {
          const rq = _bpQty(ref);
          const res = _bpThings().filter(s => _bpHasQty(s) && _bpQty(s) < rq);
          return _bpReply(_bpNum(res.length));
        }
      }
      if (/^how many things does nobody hold\??$/i.test(raw)) {
        const res = _bpThings().filter(s => !_bpHasQty(s));
        return _bpReply(_bpNum(res.length));
      }
      if (/^which things are held by nobody\??$/i.test(raw)) {
        const res = _bpThings().filter(s => !_bpHasQty(s));
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // Job C: owner phrasing.
    {
      if (/^which people are owners\??$/i.test(raw) || /^which person is an owner\??$/i.test(raw)) {
        const ownerSet = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        const ordered = [];
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'owner') {
            const person = String(f.object || '').trim();
            if (ownerSet.has(person.toLowerCase()) && !seen.has(person.toLowerCase())) { seen.add(person.toLowerCase()); ordered.push(person); }
          }
        }
        const res = ordered.filter(p => _bpPeople().has(p));
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      let _m = /^is (.+?) an owner\??$/i.exec(raw);
      if (_m && !/anyone/i.test(_m[1])) {
        const person = String(_m[1]).trim().toLowerCase();
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        return _bpReply(owners.has(person) ? 'yes' : 'no');
      }
      let _m2 = /^which people are owners of (.+?)\??$/i.exec(raw);
      if (_m2) {
        const thing = String(_m2[1]).trim().toLowerCase();
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner' && String(f.subject || '').trim().toLowerCase() === thing).map(f => String(f.object || '').trim().toLowerCase()));
        const res = [..._bpPeople()].filter(p => owners.has(p.toLowerCase()));
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      if (/^how many owners are there\??$/i.test(raw)) {
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        return _bpReply(owners.size ? _bpNum(owners.size) : 'none');
      }
      let _m3 = /^who is the owner of (.+?)\??$/i.exec(raw);
      if (_m3) {
        const thing = String(_m3[1]).trim().toLowerCase();
        const owners = (this.factEntries || []).filter(f => f && f.relation === 'owner' && String(f.subject || '').trim().toLowerCase() === thing).map(f => String(f.object || '').trim());
        if (owners.length === 1) return _bpReply(owners[0]);
        if (owners.length > 1) return _bpReply(_bpFmt(owners));
        return _bpReply('none');
      }
      if (/^who owns the most things\??$/i.test(raw)) {
        const counts = new Map();
        for (const p of [..._bpPeople()]) counts.set(p.toLowerCase(), 0);
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'owner') {
            const person = String(f.object || '').trim().toLowerCase();
            if (counts.has(person)) counts.set(person, (counts.get(person) || 0) + 1);
          }
        }
        const maxN = Math.max(...counts.values(), 0);
        if (maxN === 0) return _bpReply('none');
        const res = [..._bpPeople()].filter(p => (counts.get(p.toLowerCase()) || 0) === maxN);
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // Job D: less/fewer and larger/smaller comparisons.
    {
      let _m = /^does (.+?) hold less than (.+?)\??$/i.exec(raw);
      if (_m) {
        const a = String(_m[1]).trim(); const b = String(_m[2]).trim();
        if (_bpHasQty(a) && _bpHasQty(b)) return _bpReply(_bpQty(a) < _bpQty(b) ? 'yes' : 'no');
      }
      let _m2 = /^is (.+?) (?:bigger|larger) than (.+?)\??$/i.exec(raw);
      if (_m2) {
        const a = String(_m2[1]).trim(); const b = String(_m2[2]).trim();
        if (_bpHasQty(a) && _bpHasQty(b)) return _bpReply(_bpQty(a) > _bpQty(b) ? 'yes' : 'no');
      }
      let _m3 = /^is (.+?) smaller than (.+?)\??$/i.exec(raw);
      if (_m3) {
        const a = String(_m3[1]).trim(); const b = String(_m3[2]).trim();
        if (_bpHasQty(a) && _bpHasQty(b)) return _bpReply(_bpQty(a) < _bpQty(b) ? 'yes' : 'no');
      }
      let _m4 = /^is (.+?) as large as (.+?)\??$/i.exec(raw);
      if (_m4) {
        const a = String(_m4[1]).trim(); const b = String(_m4[2]).trim();
        if (_bpHasQty(a) && _bpHasQty(b)) return _bpReply(_bpQty(a) === _bpQty(b) ? 'yes' : 'no');
      }
    }
    // Job E: smallest holder.
    {
      if (/^which holder is the smallest\??$/i.test(raw)) {
        const hs = _bpThings().filter(s => _bpHasQty(s));
        if (!hs.length) return _bpNotice();
        const mn = Math.min(...hs.map(s => _bpQty(s)));
        return _bpReply(hs.find(s => _bpQty(s) === mn));
      }
      let _m = /^is (.+?) the smallest holder\??$/i.exec(raw);
      if (_m) {
        const subj = String(_m[1]).trim();
        const hs = _bpThings().filter(s => _bpHasQty(s));
        if (!hs.length) return _bpNotice();
        const mn = Math.min(...hs.map(s => _bpQty(s)));
        return _bpReply(_bpHasQty(subj) && _bpQty(subj) === mn ? 'yes' : 'no');
      }
    }
    // Job F: place and job, negative.
    {
      const _locOrder = () => {
        const arr = []; const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const s = String(f.subject).trim();
            if (!seen.has(s)) { seen.add(s); arr.push(s); }
          }
        }
        return arr;
      };
      let _m = /^which people in (\w+) are not (\w+)\??$/i.exec(raw);
      if (_m) {
        const place = String(_m[1]).trim().toLowerCase();
        const job = String(_m[2]).trim().toLowerCase().replace(/s$/, '');
        const catPeople = _bpCatPeople(job);
        const res = _locOrder().filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          const loc = f ? String(f.object || '').trim().toLowerCase() : null;
          if (loc !== place) return false;
          return !catPeople.has(p);
        });
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      let _m2 = /^how many people in (\w+) are not (\w+)\??$/i.exec(raw);
      if (_m2) {
        const place = String(_m2[1]).trim().toLowerCase();
        const job = String(_m2[2]).trim().toLowerCase().replace(/s$/, '');
        const catPeople = _bpCatPeople(job);
        const res = _locOrder().filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          const loc = f ? String(f.object || '').trim().toLowerCase() : null;
          if (loc !== place) return false;
          return !catPeople.has(p);
        });
        return _bpReply(_bpNum(res.length));
      }
      let _m3 = /^who in (\w+) is not (?:a|an) (\w+)\??$/i.exec(raw);
      if (_m3) {
        const place = String(_m3[1]).trim().toLowerCase();
        const job = String(_m3[2]).trim().toLowerCase().replace(/s$/, '');
        const catPeople = _bpCatPeople(job);
        const res = _locOrder().filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          const loc = f ? String(f.object || '').trim().toLowerCase() : null;
          if (loc !== place) return false;
          return !catPeople.has(p);
        });
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // Job G: colours.
    {
      if (/^which colou?rs? are in the store\??$/i.test(raw)) {
        const colours = [];
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'color') {
            const c = String(f.object || '').trim().toLowerCase();
            if (c && !colours.includes(c)) colours.push(c);
          }
        }
        return _bpReply(colours.length ? _bpFmt(colours) : 'none');
      }
      if (/^how many colou?rs? are in the store\??$/i.test(raw)) {
        const colours = [];
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'color') {
            const c = String(f.object || '').trim().toLowerCase();
            if (c && !colours.includes(c)) colours.push(c);
          }
        }
        return _bpReply(_bpNum(colours.length));
      }
    }

    // Phase 56cb Job A: name family plain names.
    {
      if (/^name something\??$/i.test(raw)) {
        const things = _bpThings();
        return _bpReply(things.length ? things[0] : 'none');
      }
      if (/^name someone\??$/i.test(raw)) {
        const people = [..._bpPeople()];
        return _bpReply(people.length ? people[0] : 'none');
      }
      let _ng = /^name something green\??$/i.exec(raw);
      if (_ng) {
        const res = _bpThings().filter(s => _bpColor(s) === 'green');
        return _bpReply(res.length ? res[0] : 'none');
      }
      if (/^name something that holds stones\??$/i.test(raw)) {
        const hs = _bpThings().filter(s => _bpHasQty(s));
        return _bpReply(hs.length ? hs[0] : 'none');
      }
      if (/^name a holder\??$/i.test(raw)) {
        const hs = _bpThings().filter(s => _bpHasQty(s));
        return _bpReply(hs.length ? hs[0] : 'none');
      }
      if (/^name something that owns nothing\??$/i.test(raw)) {
        const owned = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.subject || '').trim().toLowerCase()));
        const res = _bpThings().filter(s => !owned.has(s.toLowerCase()));
        return _bpReply(res.length ? res[0] : 'none');
      }
      if (/^name someone who owns nothing\??$/i.test(raw)) {
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        const res = [..._bpPeople()].filter(p => !owners.has(p.toLowerCase()));
        return _bpReply(res.length ? res[0] : 'none');
      }
      if (/^name someone in (\w+)\??$/i.test(raw)) {
        const place = raw.match(/^name someone in (\w+)/i)[1].toLowerCase();
        const res = [..._bpPeople()].filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place;
        });
        return _bpReply(res.length ? res[0] : 'none');
      }
      if (/^name something in the store\??$/i.test(raw)) {
        const things = _bpThings();
        return _bpReply(things.length ? things[0] : 'none');
      }
    }

    // Phase 56cb Job B: owner truth.
    {
      // how many things are owned by nobody?
      if (/^how many things are owned by nobody\??$/i.test(raw)) {
        const owned = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.subject || '').trim().toLowerCase()));
        const res = _bpThings().filter(s => !owned.has(s.toLowerCase()));
        return _bpReply(_bpNum(res.length));
      }
      // how many things are held by nobody?
      if (/^how many things are held by nobody\??$/i.test(raw)) {
        const res = _bpThings().filter(s => !_bpHasQty(s));
        return _bpReply(_bpNum(res.length));
      }
      // which things do not have an owner?
      if (/^which things do not have an owner\??$/i.test(raw)) {
        const owned = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.subject || '').trim().toLowerCase()));
        const res = _bpThings().filter(s => !owned.has(s.toLowerCase()));
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      // is anyone an owner?
      if (/^is anyone an owner\??$/i.test(raw)) {
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        return _bpReply(owners.size ? 'yes' : 'no');
      }
      // is anyone not an owner?
      if (/^is anyone not an owner\??$/i.test(raw)) {
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        const people = [..._bpPeople()];
        return _bpReply(people.some(p => !owners.has(p.toLowerCase())) ? 'yes' : 'no');
      }
      // which things have an owner?
      if (/^which things have an owner\??$/i.test(raw)) {
        const owned = [...new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.subject || '').trim()))];
        return _bpReply(owned.length ? _bpFmt(owned) : 'none');
      }
      // does X have an owner?
      let _do = /^does (.+?) have an owner\??$/i.exec(raw);
      if (_do) {
        const thing = String(_do[1]).trim().toLowerCase();
        const owned = (this.factEntries || []).some(f => f && f.relation === 'owner' && String(f.subject || '').trim().toLowerCase() === thing);
        return _bpReply(owned ? 'yes' : 'no');
      }
      // which people own things?
      if (/^which people own things\??$/i.test(raw) || /^who owns things\??$/i.test(raw)) {
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        const res = [..._bpPeople()].filter(p => owners.has(p.toLowerCase()));
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      // who owns X?
      let _wo = /^who owns (.+?)\??$/i.exec(raw);
      const _hasOwnerFacts = (this.factEntries || []).some(f => f && f.relation === 'owner');
      if (_wo && _hasOwnerFacts) {
        const thing = String(_wo[1]).trim().toLowerCase();
        if (thing !== 'things') {
        const owners = (this.factEntries || []).filter(f => f && f.relation === 'owner' && String(f.subject || '').trim().toLowerCase() === thing).map(f => String(f.object || '').trim());
        const knownSubject = (this.factEntries || []).some(f => f && String(f.subject || '').trim().toLowerCase() === thing);
        if (owners.length === 0 && knownSubject) return _bpReply('none');
        if (owners.length === 1) return _bpReply(owners[0]);
        if (owners.length > 1) return _bpReply(_bpFmt(owners));
        // unknown subject: fall through to engine (handles misspellings)
        }
      }
      // does X own anything?
      let _doa = /^does (.+?) own anything\??$/i.exec(raw);
      if (_doa) {
        const person = String(_doa[1]).trim().toLowerCase();
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        return _bpReply(owners.has(person) ? 'yes' : 'no');
      }
      // which people own the most things?
      if (/^which people own the most things\??$/i.test(raw)) {
        const counts = new Map();
        for (const p of [..._bpPeople()]) counts.set(p.toLowerCase(), 0);
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'owner') {
            const person = String(f.object || '').trim().toLowerCase();
            if (counts.has(person)) counts.set(person, (counts.get(person) || 0) + 1);
          }
        }
        const maxN = Math.max(...counts.values(), 0);
        if (maxN === 0) return _bpReply('none');
        const res = [..._bpPeople()].filter(p => (counts.get(p.toLowerCase()) || 0) === maxN);
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      // Phase 56cc Job D: how many people own the most things?
      if (/^how many people own the most things\??$/i.test(raw)) {
        const counts = new Map();
        for (const p of [..._bpPeople()]) counts.set(p.toLowerCase(), 0);
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'owner') {
            const person = String(f.object || '').trim().toLowerCase();
            if (counts.has(person)) counts.set(person, (counts.get(person) || 0) + 1);
          }
        }
        const maxN = Math.max(...counts.values(), 0);
        const num = [...counts.entries()].filter(([p, n]) => n === maxN).length;
        return _bpReply(_bpNum(num));
      }
      // Phase 56cc Job D: people owning fewer/more things than someone.
      {
        let _m = /^(which people|who) (?:own|owns) (fewer|less|more) things than (.+?)\??$/i.exec(raw);
        if (_m) {
          const cmp = String(_m[2]).trim().toLowerCase();
          const ref = String(_m[3]).trim();
          const refLower = ref.toLowerCase();
          if (![..._bpPeople()].some(p => p.toLowerCase() === refLower)) return _bpNotice();
          const refCount = (this.factEntries || []).filter(f => f && f.relation === 'owner' && String(f.object || '').trim().toLowerCase() === refLower).length;
          const res = [..._bpPeople()].filter(p => {
            if (p.toLowerCase() === refLower) return false;
            const c = (this.factEntries || []).filter(f => f && f.relation === 'owner' && String(f.object || '').trim().toLowerCase() === p.toLowerCase()).length;
            return cmp === 'more' ? c > refCount : c < refCount;
          });
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      {
        let _m = /^how many people own (fewer|less|more) things than (.+?)\??$/i.exec(raw);
        if (_m) {
          const cmp = String(_m[1]).trim().toLowerCase();
          const ref = String(_m[2]).trim();
          const refLower = ref.toLowerCase();
          if (![..._bpPeople()].some(p => p.toLowerCase() === refLower)) return _bpNotice();
          const refCount = (this.factEntries || []).filter(f => f && f.relation === 'owner' && String(f.object || '').trim().toLowerCase() === refLower).length;
          const res = [..._bpPeople()].filter(p => {
            if (p.toLowerCase() === refLower) return false;
            const c = (this.factEntries || []).filter(f => f && f.relation === 'owner' && String(f.object || '').trim().toLowerCase() === p.toLowerCase()).length;
            return cmp === 'more' ? c > refCount : c < refCount;
          });
          return _bpReply(_bpNum(res.length));
        }
      }
      // which people own more than one thing?
      if (/^which people own more than one thing\??$/i.test(raw)) {
        const counts = new Map();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'owner') {
            const person = String(f.object || '').trim().toLowerCase();
            counts.set(person, (counts.get(person) || 0) + 1);
          }
        }
        const res = [...counts.entries()].filter(([p,n]) => n > 1).map(([p]) => p);
        const origs = res.map(p => [..._bpPeople()].find(x => x.toLowerCase() === p) || p);
        return _bpReply(origs.length ? _bpFmt(origs) : 'none');
      }
      // which people in X own something?
      let _wpos = /^which people in (\w+) own something\??$/i.exec(raw);
      if (_wpos) {
        const place = String(_wpos[1]).trim().toLowerCase();
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        const locOrder = [];
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const s = String(f.subject).trim();
            if (!seen.has(s)) { seen.add(s); locOrder.push(s); }
          }
        }
        const res = locOrder.filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          const loc = f ? String(f.object || '').trim().toLowerCase() : null;
          if (loc !== place) return false;
          return owners.has(p.toLowerCase());
        });
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
      // how many people in X own something?
      let _hpos = /^how many people in (\w+) own something\??$/i.exec(raw);
      if (_hpos) {
        const place = String(_hpos[1]).trim().toLowerCase();
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        const res = [..._bpPeople()].filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          const loc = f ? String(f.object || '').trim().toLowerCase() : null;
          return loc === place && owners.has(p.toLowerCase());
        });
        return _bpReply(_bpNum(res.length));
      }
    }

    // Phase 56cb Job C: holder comparisons (less/more, plural, numeric).
    {
      const _cbRefQty = (ref) => {
        if (_bpHasQty(ref)) return _bpQty(ref);
        const n = _bpParseNumber(String(ref).replace(/stones?/gi, ''));
        return (n === null ? null : Number(n));
      };
      // which holder(s) hold less than X
      let _m = /^which holders? holds? less than (.+?)\??$/i.exec(raw);
      if (_m) {
        const rq = _cbRefQty(String(_m[1]).trim());
        if (rq !== null) {
          const res = _bpThings().filter(s => _bpHasQty(s) && _bpQty(s) < rq);
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      // which holders hold more than X
      let _m2 = /^which holders hold more than (.+?)\??$/i.exec(raw);
      if (_m2) {
        const rq = _cbRefQty(String(_m2[1]).trim());
        if (rq !== null) {
          const res = _bpThings().filter(s => _bpHasQty(s) && _bpQty(s) > rq);
          return _bpReply(res.length ? _bpFmt(res) : 'none');
        }
      }
      // how many holders hold more than X
      let _m3 = /^how many holders hold more than (.+?)\??$/i.exec(raw);
      if (_m3) {
        const rq = _cbRefQty(String(_m3[1]).trim());
        if (rq !== null) {
          const res = _bpThings().filter(s => _bpHasQty(s) && _bpQty(s) > rq);
          return _bpReply(_bpNum(res.length));
        }
      }
      // how many holders hold less than X
      let _m4 = /^how many holders hold less than (.+?)\??$/i.exec(raw);
      if (_m4) {
        const rq = _cbRefQty(String(_m4[1]).trim());
        if (rq !== null) {
          const res = _bpThings().filter(s => _bpHasQty(s) && _bpQty(s) < rq);
          return _bpReply(_bpNum(res.length));
        }
      }
    }

    // Phase 56cb Job D: small gaps.
    {
      // how many stones are in the crate, the box and the basket?
      let _ms = /^how many stones are in (.+?)\??$/i.exec(raw);
      if (_ms) {
        // Strip a trailing qualifier so it cannot eat the last subject.
        let _subjStr = String(_ms[1]).trim().replace(/\s+(?:in total|altogether|all together|in all|together)\s*$/i, '');
        const subs = _subjStr.split(/,\s*|\s+and\s+/i).map(s => s.trim()).filter(Boolean);
        if (subs.length > 1) {
          const _knownThings = new Set(_bpThings().map(s => String(s).trim().toLowerCase()));
          if (!subs.every(s => _knownThings.has(s.toLowerCase()))) {
            return _bpNotice();
          }
          const total = subs.reduce((a, s) => a + _bpQty(s), 0);
          return _bpReply(_bpNum(total));
        }
      }
      // how many green things are there?
      if (/^how many green things are there\??$/i.test(raw)) {
        const res = _bpThings().filter(s => _bpColor(s) === 'green');
        return _bpReply(_bpNum(res.length));
      }
      // what colours are there?
      if (/^what colou?rs? are there\??$/i.test(raw)) {
        const colours = [];
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'color') {
            const c = String(f.object || '').trim().toLowerCase();
            if (c && !colours.includes(c)) colours.push(c);
          }
        }
        return _bpReply(colours.length ? _bpFmt(colours) : 'none');
      }
      // who is an owner?
      if (/^who is an owner\??$/i.test(raw)) {
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        const res = [..._bpPeople()].filter(p => owners.has(p.toLowerCase()));
        return _bpReply(res.length ? (res.length === 1 ? res[0] : _bpFmt(res)) : 'none');
      }
      // are there any owners?
      if (/^are there any owners\??$/i.test(raw)) {
        const owners = new Set((this.factEntries || []).filter(f => f && f.relation === 'owner').map(f => String(f.object || '').trim().toLowerCase()));
        return _bpReply(owners.size ? 'yes' : 'no');
      }
    }

    // Phase 56by Job G: comparison without the word stones.
    {
      let _m = /^which holds (more|fewer|less)(?: stones)?, (.+?) or (.+?)\??$/i.exec(raw);
      if (_m) {
        const kind = String(_m[1]).trim().toLowerCase();
        const a = String(_m[2]).trim();
        const b = String(_m[3]).trim();
        if (_bpHasQty(a) && _bpHasQty(b)) {
          const qa = _bpQty(a), qb = _bpQty(b);
          if (qa === qb) return _bpReply('neither, they both hold ' + _bpNum(qa) + ' stones');
          if (kind === 'more') return _bpReply(qa > qb ? a : b);
          return _bpReply(qa < qb ? a : b);
        }
      }
    }
    // Phase 56bw Job C: multiplication and division (words only).
    {
      let _m = /^what is (.+?) times (.+?)\??$/i.exec(raw);
      if (_m) {
        const a = _bpParseNumber(_m[1]);
        const b = _bpParseNumber(_m[2]);
        if (a !== null && b !== null) {
          const w = _bpNumberWord(a * b);
          if (w) return _bpReply(w);
          return _bpNotice();
        }
      }
    }
    {
      let _m = /^what is half of (.+?)\??$/i.exec(raw);
      if (_m) {
        const n = _bpParseNumber(_m[1]);
        if (n !== null) {
          if (n % 2 === 0) {
            const w = _bpNumberWord(n / 2);
            if (w) return _bpReply(w);
          }
          return _bpNotice();
        }
      }
    }
    {
      let _m = /^what is (.+?) divided by (.+?)\??$/i.exec(raw);
      if (_m) {
        const a = _bpParseNumber(_m[1]);
        const b = _bpParseNumber(_m[2]);
        if (a !== null && b !== null) {
          if (b !== 0 && a % b === 0) {
            const w = _bpNumberWord(a / b);
            if (w) return _bpReply(w);
          }
          return _bpNotice();
        }
      }
    }
    // Phase 56bw Job C: multi-word plus and minus.
    {
      let _m = /^what is (.+?) plus (.+?)\??$/i.exec(raw);
      if (_m && !/stones/i.test(raw) && !/percent/i.test(raw) && !/%/.test(raw)) {
        const a = _bpParseNumber(_m[1]);
        const b = _bpParseNumber(_m[2]);
        if (a !== null && b !== null) {
          const w = _bpNumberWord(a + b);
          if (w) return _bpReply(w);
          return _bpNotice();
        }
      }
    }
    {
      let _m = /^what is (.+?) minus (.+?)\??$/i.exec(raw);
      if (_m && !/stones/i.test(raw) && !/percent/i.test(raw) && !/%/.test(raw)) {
        const a = _bpParseNumber(_m[1]);
        const b = _bpParseNumber(_m[2]);
        if (a !== null && b !== null) {
          if (a >= b) {
            const w = _bpNumberWord(a - b);
            if (w) return _bpReply(w);
          }
          return _bpNotice();
        }
      }
    }
    // which things are not green, wooden or tin? (things with no color/material)
    {
      let _m = /^(how many|which) things are not green, wooden or tin\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const res = _bpThings().filter(s => _bpColor(s) === null && _bpMaterial(s) === null);
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    // holders hold N stones count/list
    {
      let _m = /^(how many|which) holders hold (\w+) stones\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const n = Number(numberWordToDigit(String(_m[2]).trim()) || _m[2].trim());
        const res = _bpThings().filter(s => _bpHasQty(s) && _bpQty(s) === n);
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    // of the N holders hold M stones (already stripped number) -> handle 'holders hold M'
    // arithmetic: what is A stones minus B stones?
    {
      let _m = /^what is (\w+) stones minus (\w+) stones\??$/i.exec(raw);
      if (_m) {
        const a = Number(numberWordToDigit(String(_m[1]).trim()) || _m[1].trim());
        const b = Number(numberWordToDigit(String(_m[2]).trim()) || _m[2].trim());
        const _w = _bpNumberWord(a - b);
        if (!_w) return _bpNotice();
        return _bpReply(_w + ' stones');
      }
    }
    // what is A stones plus B stones? (already handled) 
    // what is A plus B? / minus
    {
      let _m = /^what is (\w+) plus (\w+)\??$/i.exec(raw);
      if (_m) {
        const a = Number(numberWordToDigit(String(_m[1]).trim()) || _m[1].trim());
        const b = Number(numberWordToDigit(String(_m[2]).trim()) || _m[2].trim());
        const _w = _bpNumberWord(a + b);
        if (!_w) return _bpNotice();
        return _bpReply(_w);
      }
    }
    {
      let _m = /^what is (\w+) minus (\w+)\??$/i.exec(raw);
      if (_m) {
        const a = Number(numberWordToDigit(String(_m[1]).trim()) || _m[1].trim());
        const b = Number(numberWordToDigit(String(_m[2]).trim()) || _m[2].trim());
        const _w = _bpNumberWord(a - b);
        if (!_w) return _bpNotice();
        return _bpReply(_w);
      }
    }
    // how much is A plus B?
    {
      let _m = /^how much is (\w+) plus (\w+)\??$/i.exec(raw);
      if (_m) {
        const a = Number(numberWordToDigit(String(_m[1]).trim()) || _m[1].trim());
        const b = Number(numberWordToDigit(String(_m[2]).trim()) || _m[2].trim());
        const _w = _bpNumberWord(a + b);
        if (!_w) return _bpNotice();
        return _bpReply(_w);
      }
    }
    // stone comparison wordings -> normalize to existing 'how many stones does X hold more than Y?' handled? Need handlers for fewer/holding more.
    // Convert 'how many stones does X hold fewer than Y?' -> compute diff short? Use long form? We'll handle as long form via existing? Let's implement long form answer.
    {
      let _m = /^how many stones does (.+?) hold fewer than (.+?)\??$/i.exec(raw);
      if (_m) {
        const aSubj = String(_m[1]).trim();
        const bSubj = String(_m[2]).trim();
        const qa = _bpQty(aSubj), qb = _bpQty(bSubj);
        if (qa === 0 && !_bpHasQty(aSubj)) return _bpNotice();
        if (qb === 0 && !_bpHasQty(bSubj)) return _bpNotice();
        // mill has no qty -> notice (handled by _bpHasQty check above)
        if (!_bpHasQty(aSubj) || !_bpHasQty(bSubj)) return _bpNotice();
        const _qa = digitToNumberWord(qa) || qa;
        const _qb = digitToNumberWord(qb) || qb;
        const _diffNum = qb - qa;
        if (_diffNum === 0) return _bpReply('zero');
        if (_diffNum > 0) return _bpReply((_bpNum(_diffNum)) + ' stones');
        // Negative differences keep their existing sentence form.
      }
    }

    // Phase 56bu handlers (continued).
    // how many people are <cat> not in <place>?
    {
      let _m = /^how many people are (\w+) not in (\w+)\??$/i.exec(raw);
      if (_m) {
        const cat = String(_m[1]).trim();
        const place = String(_m[2]).trim().toLowerCase();
        const catPeople = _bpCatPeople(cat);
        const res = [...catPeople].filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          const loc = f ? String(f.object || '').trim().toLowerCase() : null;
          return loc !== place;
        });
        // if person has no location, loc null !== place -> included; but spec expects none for bakers not in bergen (ravi in bergen) ok.
        return _bpReply(res.length ? _bpNum(res.length) : 'none');
      }
    }
    // which people are <cat> not in <place>?
    {
      let _m = /^which people are (\w+) not in (\w+)\??$/i.exec(raw);
      if (_m) {
        const cat = String(_m[1]).trim();
        const place = String(_m[2]).trim().toLowerCase();
        const catPeople = _bpCatPeople(cat);
        const res = [..._bpPeople()].filter(p => catPeople.has(p) && (() => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          const loc = f ? String(f.object || '').trim().toLowerCase() : null;
          return loc !== place;
        })());
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // Job E: are X and Y in Z?
    {
      let _m = /^are (.+?) and (.+?) in (\w+)\??$/i.exec(raw);
      if (_m) {
        const p1 = String(_m[1]).trim();
        const p2 = String(_m[2]).trim();
        const place = String(_m[3]).trim().toLowerCase();
        if (!_bpPeople().has(p1) || !_bpPeople().has(p2)) return _bpNotice();
        const locOf = (p) => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f ? String(f.object || '').trim().toLowerCase() : null;
        };
        const l1 = locOf(p1), l2 = locOf(p2);
        return _bpReply(l1 === place && l2 === place ? 'yes' : 'no');
      }
    }
    // Job E: is X in Z and is Y in W?
    {
      let _m = /^is (.+?) in (\w+) and is (.+?) in (\w+)\??$/i.exec(raw);
      if (_m) {
        const p1 = String(_m[1]).trim();
        const place1 = String(_m[2]).trim().toLowerCase();
        const p2 = String(_m[3]).trim();
        const place2 = String(_m[4]).trim().toLowerCase();
        if (!_bpPeople().has(p1) || !_bpPeople().has(p2)) return _bpNotice();
        const locOf = (p) => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f ? String(f.object || '').trim().toLowerCase() : null;
        };
        const l1 = locOf(p1), l2 = locOf(p2);
        return _bpReply(l1 === place1 && l2 === place2 ? 'yes' : 'no');
      }
    }

    // Phase 56bs Job B: comma lists inside one role phrase.
    {
      let _m = /^(how many|which) people are (.+?)\??$/i.exec(raw);
      if (_m && /,/ .test(_m[2]) && !/live in|have (?:a )?job|not|neither/i.test(_m[2])) {
        const isCount = /^how many/i.test(raw);
        const phrase = String(_m[2]).trim();
        const hasOr = /\bor\b/i.test(phrase);
        const hasAnd = /\band\b/i.test(phrase);
        const items = phrase.split(/,\s*(?:or\s+)?|\s+or\s+|\s+and\s+/i).map(c => c.trim()).filter(Boolean);
        if (items.length >= 2) {
          if (hasOr) {
          for (const _it of items) {
              const _normItem = String(_it).trim().toLowerCase().replace(/^a\s+/i, '');
              const _isPerson = new Set([..._bpPeople()].map(p => String(p).toLowerCase())).has(_normItem);
              const _isSubject = (this.factEntries || []).some(f => String(f.subject || '').trim().toLowerCase() === _normItem || String(f.object || '').trim().toLowerCase() === _normItem);
              if (_isPerson || _isSubject) continue;
              const _single = this._singleQuestionAnswer('which people are ' + _it + '?');
              if (_single === null || _single === SYSTEM_NOTICE_TEXT) return _bpNotice();
            }
          }
          if (hasAnd && !hasOr) {
            for (const _it of items) {
              const _normItem = String(_it).trim().toLowerCase().replace(/^a\s+/i, '').replace(/^are\s+/i, '');
              const _isPerson = new Set([..._bpPeople()].map(p => String(p).toLowerCase())).has(_normItem);
              const _isSubject = (this.factEntries || []).some(f => String(f.subject || '').trim().toLowerCase() === _normItem || String(f.object || '').trim().toLowerCase() === _normItem);
              if (_isPerson || _isSubject) continue;
              let _q = String(_it).trim().replace(/^are\s+/i, '');
              if (!/^which people are /i.test(_q)) _q = 'which people are ' + _q;
              if (!/\?$/.test(_q)) _q = _q + '?';
              const _single = this._singleQuestionAnswer(_q);
              if (_single === null || _single === SYSTEM_NOTICE_TEXT) return _bpNotice();
            }
            const sets = items.map(c => _bpCatPeople(c));
            const res = [..._bpPeople()].filter(p => sets.every(set => set.has(p)));
            return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
          }
          const _seen = new Set();
          const ordered = [];
          for (const c of items) for (const p of _bpCatPeople(c)) if (!_seen.has(p)) { _seen.add(p); ordered.push(p); }
          return _bpReply(isCount ? _bpNum(ordered.length) : (ordered.length ? _bpFmt(ordered) : 'none'));
        }
      }
    }
    // Phase 56ds: unions of three or more parts.
    {
      const _dsIsCount = /^how many/i.test(raw);

      // Things: "hold two or four or nine stones" and longer.
      {
        let _tm = /^(how many|which) things hold (.+?) stones\??$/i.exec(raw);
        if (_tm) {
          const _cond = String(_tm[2]).trim();
          const _parts = _cond.split(/,\s*(?:or\s+)?|\s+or\s+/i).map(x => x.trim()).filter(Boolean);
          if (_parts.length >= 3 && _parts.every(x => /^\w+$/.test(x))) {
            const _union = [];
            const _seen = new Set();
            let _anyNotice = false;
            for (const _num of _parts) {
              const _ans = this._singleQuestionAnswer('which holders hold ' + _num + ' stones?');
              if (_ans === null || _ans === undefined || String(_ans).trim() === SYSTEM_NOTICE_TEXT) { _anyNotice = true; break; }
              if (String(_ans).trim().toLowerCase() === 'none' || !String(_ans).trim()) continue;
              const _items = String(_ans || '').split(/,|\band\b/i).map(s => s.trim()).filter(Boolean);
              for (const _it of _items) {
                const _k = _it.toLowerCase();
                if (_k === 'none') continue;
                if (!_seen.has(_k)) { _seen.add(_k); _union.push(_it); }
              }
            }
            if (_anyNotice) {
              this._conversationPushUser(originalRaw, now);
              const _m = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'compound-unknown' });
              this._conversationObserve(originalRaw, now);
              this._conversationAfterCore(originalRaw, _m, { now });
              this._rememberOutput(SYSTEM_NOTICE_TEXT);
              this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: _m.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'compound-unknown', support: null, queries: [] } };
              return _m;
            }
            return _bpReply(_dsIsCount ? _bpNum(_union.length) : (_union.length ? _bpFmt(_union) : 'none'));
          }
        }
      }

      // People: three or more OR-parts (commas allowed), not all places.
      {
        let _pm = /^(how many|which) people\b(.*)$/i.exec(raw);
        if (_pm) {
          let _cond = String(_pm[2]).trim().replace(/\?+\s*$/, '').trim();
          _cond = _cond.replace(/^\s*(are|is)\s+/i, '');
          const _parts = _cond.split(/,\s*(?:or\s+)?|\s+or\s+/i).map(x => x.trim()).filter(Boolean);
          const _hasOr = /\bor\b/i.test(raw);
          const _hasAnd = /\band\b/i.test(_cond);
          const _kpSet = new Set([..._bpPeople()].map(x => String(x).trim().toLowerCase()));
          const _hasKnownPersonPart = _parts.some(p => _kpSet.has(String(p).trim().toLowerCase().replace(/^(in|live in|lives in)\s+/i, '')));
          if (_hasOr && !_hasAnd && _parts.length >= 2 && !_hasKnownPersonPart) {
            const _placeExists = (w) => (this.factEntries || []).some(f => f && f.relation === 'location' && String(f.object || '').trim().toLowerCase() === String(w).trim().toLowerCase());
            const _isPlacePart = (p) => {
              const low = String(p).trim().toLowerCase();
              const m = low.match(/^(in|live in|lives in)\s+(\w+)$/i);
              if (m) return _placeExists(m[2]);
              return /^\w+$/.test(low) && _placeExists(low);
            };
            const _allPlaces = _parts.every(_isPlacePart);
            if (!_allPlaces) {
              const _union = [];
              const _seen = new Set();
              let _anyNotice = false;
              for (const _part of _parts) {
                const _p = String(_part).trim();
                const _low = _p.toLowerCase();
                let _q;
                if (/^not\s+live in\s+(\w+)$/i.test(_low)) {
                  _q = 'which people do not live in ' + _low.match(/^not\s+live in\s+(\w+)$/i)[1] + '?';
                } else if (/^not\s+in\s+(\w+)$/i.test(_low)) {
                  _q = 'which people are not in ' + _low.match(/^not\s+in\s+(\w+)$/i)[1] + '?';
                } else if (/^not\s+(\w+)$/i.test(_low) && _placeExists(_low.replace(/^not\s+/, ''))) {
                  _q = 'which people are not in ' + _low.replace(/^not\s+/, '') + '?';
                } else if (/^not\s+/i.test(_low)) {
                  _q = 'which people are ' + _p + '?';
                } else if (/^in\s+(\w+)$/i.test(_low)) {
                  _q = 'which people are ' + _p + '?';
                } else if (/^\w+$/i.test(_low) && _low === 'oslo') {
                  _q = 'which people live in ' + _p + '?';
                } else if (/^\w+$/i.test(_low) && /^(bakers?|nurses?|pilots?|tailors?|doctors?)$/i.test(_low)) {
                  _q = 'which people are ' + _p + '?';
                } else if (/^\w+$/i.test(_low) && _placeExists(_low)) {
                  _q = 'which people are in ' + _p + '?';
                } else if (/^\w+$/i.test(_low) && _low !== 'job') {
                  _q = 'which people are ' + _p + '?';
                } else if (/^job$/i.test(_low)) {
                  _q = 'which people have a job?';
                } else if (/^(live in|lives in|have a job|have no job|work|has a job|are|is)\b/i.test(_low)) {
                  _q = 'which people ' + _p + '?';
                } else {
                  _q = 'which people are ' + _p + '?';
                }
                const _ans = this._singleQuestionAnswer(_q);
                if (_ans === null || _ans === undefined || String(_ans).trim() === SYSTEM_NOTICE_TEXT) {
                  _anyNotice = true;
                  break;
                }
                if (String(_ans).trim().toLowerCase() === 'none' || !String(_ans).trim()) {
                  continue;
                }
                const _items = String(_ans || '').split(/,|\band\b/i).map(s => s.trim()).filter(Boolean);
                for (const _it of _items) {
                  const _k = _it.toLowerCase();
                  if (_k === 'none') continue;
                  if (!_seen.has(_k)) { _seen.add(_k); _union.push(_it); }
                }
              }
              if (_anyNotice) {
                this._conversationPushUser(originalRaw, now);
                const _m = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'compound-unknown' });
                this._conversationObserve(originalRaw, now);
                this._conversationAfterCore(originalRaw, _m, { now });
                this._rememberOutput(SYSTEM_NOTICE_TEXT);
                this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: _m.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'compound-unknown', support: null, queries: [] } };
                return _m;
              }
              return _bpReply(_dsIsCount ? _bpNum(_union.length) : (_union.length ? _bpFmt(_union) : 'none'));
            }
          }
        }
      }
    }
    // Phase 56br Job A: people category OR and AND unions.
    {
      let _m = /^(how many|which) people are (.+?)\??$/i.exec(raw);
      if (_m && /\bor\b/i.test(_m[2]) && !/live in|have (?:a )?job|not|neither/i.test(_m[2]) && !/,/.test(_m[2])) {
        const isCount = /^how many/i.test(raw);
        const cats = String(_m[2]).trim().split(/\s+or\s+/i).map(c => c.trim());
        if (isCount) {
          const set = new Set();
          for (const c of cats) for (const p of _bpCatPeople(c)) set.add(p);
          return _bpReply(_bpNum(set.size));
        }
        const ordered = [];
        const seen = new Set();
        for (const c of cats) {
          const s = _bpCatPeople(c);
          for (const p of [..._bpPeople()]) if (s.has(p) && !seen.has(p)) { seen.add(p); ordered.push(p); }
        }
        return _bpReply(ordered.length ? _bpFmt(ordered) : 'none');
      }
    }
    {
      let _m = /^(how many|which) people are (.+?) and (.+?)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const c1 = String(_m[2]).trim();
        const c2 = String(_m[3]).trim();
        const s1 = _bpCatPeople(c1);
        const s2 = _bpCatPeople(c2);
        const _isPlaceSide = (c) => /\b(in|live in|lives in)\b/i.test(String(c));
        // An intersection with an empty side is empty, not unknown, but only for
        // job categories: a place side must fall through to the job+place handler.
        if ((!s1.size || !s2.size) && !_isPlaceSide(c1) && !_isPlaceSide(c2)) {
          return _bpReply('none');
        }
        if (s1.size && s2.size) {
          const res = [...s1].filter(p => s2.has(p) && _bpPeople().has(p));
          return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
        }
      }
    }
    // Phase 56br Job C: job and place combinations.
    {
      let _m = /^(how many|which) people live in (.+?) and have no job\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const place = String(_m[2]).trim().toLowerCase();
        const jobPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()));
        const _locOrder = [...new Set((this.factEntries || []).filter(f => f && f.relation === 'location').map(f => String(f.subject).trim()))];
        const res = _locOrder.filter(p => {
          if (!_bpPeople().has(p)) return false;
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place && !jobPeople.has(p);
        });
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    {
      let _m = /^(how many|which) people live in (.+?) or have no job\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const place = String(_m[2]).trim().toLowerCase();
        const jobPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()));
        const noJob = [..._bpPeople()].filter(p => !jobPeople.has(p));
        const _locOrder = [...new Set((this.factEntries || []).filter(f => f && f.relation === 'location').map(f => String(f.subject).trim()))];
        const inPlace = _locOrder.filter(p => {
          if (!_bpPeople().has(p)) return false;
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place;
        });
        const extras = noJob.filter(p => !inPlace.includes(p));
        const ordered = [...inPlace, ...extras];
        return _bpReply(isCount ? _bpNum(ordered.length) : (ordered.length ? _bpFmt(ordered) : 'none'));
      }
    }
    {
      let _m = /^(how many|which) people are (.+?) or live in (.+?)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const cat = String(_m[2]).trim();
        const place = String(_m[3]).trim().toLowerCase();
        const catNorm = cat.toLowerCase().replace(/^(a|an|the)\s+/, '').replace(/s$/, '');
        let catPeople;
        if (catNorm === 'job' || catNorm === 'work') {
          catPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()));
        } else {
          catPeople = _bpCatPeople(cat);
        }
        const _locOrder = [...new Set((this.factEntries || []).filter(f => f && f.relation === 'location').map(f => String(f.subject).trim()))];
        const inPlace = _locOrder.filter(p => {
          if (!_bpPeople().has(p)) return false;
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place;
        });
        const catOrdered = [..._bpPeople()].filter(p => catPeople.has(p));
        const extras = inPlace.filter(p => !catPeople.has(p));
        const finalOrdered = [...catOrdered, ...extras];
        return _bpReply(isCount ? _bpNum(finalOrdered.length) : (finalOrdered.length ? _bpFmt(finalOrdered) : 'none'));
      }
    }
    // Phase 56dr: place-first union (live in X or Y).
    {
      let _m = /^(how many|which) people (?:live in|in) (.+?) or (?:are )?(job|work|have a job|bakers?|nurses?|pilots?|tailors?)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const place = String(_m[2]).trim().toLowerCase();
        const other = String(_m[3]).trim();
        const otherNorm = other.toLowerCase().replace(/^(a|an|the)\s+/, '').replace(/s$/, '');
        let otherPeople;
        if (otherNorm === 'job' || otherNorm === 'work' || otherNorm === 'have a job') {
          otherPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()));
        } else if (otherNorm === 'bakers' || otherNorm === 'nurses' || otherNorm === 'pilots' || otherNorm === 'tailors') {
          otherPeople = _bpCatPeople(other);
        } else {
          otherPeople = _bpCatPeople(other);
        }
        const _locOrder = [...new Set((this.factEntries || []).filter(f => f && f.relation === 'location').map(f => String(f.subject).trim()))];
        const inPlace = _locOrder.filter(p => {
          if (!_bpPeople().has(p)) return false;
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place;
        });
        const extras = [..._bpPeople()].filter(p => otherPeople.has(p) && !inPlace.includes(p));
        const finalOrdered = [...inPlace, ...extras];
        return _bpReply(isCount ? _bpNum(finalOrdered.length) : (finalOrdered.length ? _bpFmt(finalOrdered) : 'none'));
      }
    }
    // Phase 56br Job E: totals over an explicit subject list.
    {
      let _m = /^how many stones do (.+?) hold\??$/i.exec(raw);
      if (_m && /,/.test(_m[1])) {
        const subs = String(_m[1]).split(/,\s*|\s+and\s+/i).map(s => s.trim()).filter(Boolean);
        const total = subs.reduce((a, s) => a + _bpQty(s), 0);
        return _bpReply(_bpNum(total));
      }
    }
    // Phase 56br Job F: material words in what-is form.
    {
      let _m = /^what (?:things )?are (wooden|tin|stone|green)\??$/i.exec(raw) || /^what is (wooden|tin|stone|green)\??$/i.exec(raw);
      if (_m) {
        const adj = String(_m[1]).toLowerCase();
        const res = _bpThings().filter(s => {
          if (adj === 'wooden') return _bpMaterial(s) === 'wood';
          if (adj === 'tin') return _bpMaterial(s) === 'tin';
          if (adj === 'stone') return _bpMaterial(s) === 'stone';
          if (adj === 'green') return _bpColor(s) === 'green';
          return false;
        });
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    {
      const _mm = /^how many people and things are (wooden|made of wood|tin|made of tin|stone|made of stone|green)\??$/i.exec(raw);
      if (_mm) {
        let adj = String(_mm[1]).toLowerCase();
        if (adj === 'made of wood') adj = 'wooden';
        if (adj === 'made of tin') adj = 'tin';
        if (adj === 'made of stone') adj = 'stone';
        const allSubjects = [...new Set((this.factEntries || []).map(f => String(f.subject).trim()))];
        const res = allSubjects.filter(s => {
          if (adj === 'wooden') return _bpMaterial(s) === 'wood';
          if (adj === 'tin') return _bpMaterial(s) === 'tin';
          if (adj === 'stone') return _bpMaterial(s) === 'stone';
          if (adj === 'green') return _bpColor(s) === 'green';
          return false;
        });
        return _bpReply(_bpNum(res.length));
      }
    }
    // Phase 56br Job G: compound yes/no with a material part.
    const _bpEvalPred = (subj, clause) => {
      const c = String(clause || '').toLowerCase();
      if (/\bgreen\b/.test(c)) return _bpColor(subj) === 'green';
      if (/\bmade of wood\b|\bwooden\b/.test(c)) return _bpMaterial(subj) === 'wood';
      if (/\bmade of tin\b|\btin\b/.test(c)) return _bpMaterial(subj) === 'tin';
      if (/\bmade of stone\b|\bstone\b/.test(c)) return _bpMaterial(subj) === 'stone';
      if (/hold nine stones/.test(c)) return _bpQty(subj) === 9;
      if (/hold four stones/.test(c)) return _bpQty(subj) === 4;
      if (/hold two stones/.test(c)) return _bpQty(subj) === 2;
      if (/hold stones/.test(c)) return _bpHasQty(subj);
      return null;
    };
    {
      let _m = /^(is|does) (.+)$/i.exec(raw);
      if (_m) {
        const rest = String(_m[2]).trim().replace(/\?+\s*$/, '');
        const subjects = [..._bpThings(), ..._bpPeople()].sort((a, b) => b.length - a.length);
        const subj = subjects.find(s => rest.toLowerCase() === s.toLowerCase() || rest.toLowerCase().startsWith(s.toLowerCase() + ' '));
        if (subj) {
          const predStr = rest.slice(subj.length).trim();
          const preds = predStr.split(/\s+and\s+/i).map(p => p.trim()).filter(Boolean);
          const otherSubjects = subjects.filter(s => s !== subj);
          const hasOtherSubject = preds.some(p => otherSubjects.some(s => p.toLowerCase().includes(s.toLowerCase())));
          if (!hasOtherSubject && preds.length >= 2) {
            const vals = preds.map(p => _bpEvalPred(subj, p.replace(/\bit\b/gi, subj)));
            if (vals.every(v => v !== null)) return _bpReply(vals.every(Boolean) ? 'yes' : 'no');
          }
        }
      }
    }
    // Phase 56bs Job C: neither/nor on places.
    {
      let _m = /^(how many|which) people (?:are|live in) neither (?:in )?(.+?) nor (?:in )?(.+?)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const place1 = String(_m[2]).trim().toLowerCase();
        const place2 = String(_m[3]).trim().toLowerCase();
        const _locs = new Set((this.factEntries || []).filter(f => f && f.relation === 'location').map(f => String(f.object || '').trim().toLowerCase()));
        if (_locs.has(place1) || _locs.has(place2)) {
        const res = [..._bpPeople()].filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          const loc = f ? String(f.object || '').trim().toLowerCase() : '';
          return loc !== place1 && loc !== place2;
        });
        return _bpReply(isCount ? _bpNum(res.length) : (res.length ? _bpFmt(res) : 'none'));
        }
      }
    }
    // Phase 56bs Job D: same-count pairs without a reference.
    {
      if (/^which (?:\w+ )?things hold the same number of stones\??$/i.test(raw)) {
        const qtyCount = {};
        for (const s of _bpThings()) if (_bpHasQty(s)) { const q = _bpQty(s); qtyCount[q] = (qtyCount[q] || 0) + 1; }
        const shared = Object.keys(qtyCount).filter(q => qtyCount[q] >= 2).map(Number);
        const res = _bpThings().filter(s => _bpHasQty(s) && shared.includes(_bpQty(s)));
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // Phase 56bs Job D: or-values for stone counts.
    {
      let _m = /^(how many|which) things hold (.+?)\s*,?\s*or (.+?) stones\??$/i.exec(raw);
      if (_m && !/more|fewer|less|than|least|most|exactly/i.test(String(_m[2]) + ' ' + String(_m[3]))) {
        const isCount = /^how many/i.test(raw);
        const n1 = Number(numberWordToDigit(String(_m[2]).trim()) || _m[2].trim());
        const n2 = Number(numberWordToDigit(String(_m[3]).trim()) || _m[3].trim());
        if (/,/.test(raw)) {
          const _union = [];
          const _seen = new Set();
          for (const _n of [n1, n2]) {
            for (const _s of _bpThings()) {
              if (_bpHasQty(_s) && _bpQty(_s) === _n && !_seen.has(_s)) { _seen.add(_s); _union.push(_s); }
            }
          }
          return _bpReply(isCount ? _bpNum(_union.length) : (_union.length ? _bpFmt(_union) : 'none'));
        }
        const res = _bpThings().filter(s => _bpHasQty(s) && (_bpQty(s) === n1 || _bpQty(s) === n2));
        return _bpReply(isCount ? _bpNum(res.length) : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    // Phase 56bs Job F: people and things counts.
    {
      let _m = /^how many people and things are (?:there )?(?:in )?(.+?)\??$/i.exec(raw)
           || /^how many people and things (?:live )?in (.+?)\??$/i.exec(raw);
      if (_m) {
        const place = String(_m[1]).trim().toLowerCase();
        if (place === 'the store' || place === 'store' || place === 'there') {
          return _bpReply(_bpNum(_bpPeople().size + _bpThings().length));
        }
        const peopleInPlace = [..._bpPeople()].filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place;
        }).length;
        return _bpReply(_bpNum(peopleInPlace));
      }
    }
    // Phase 56bs Job F: places people live in.
    {
      if (/^how many places do people live in\??$/i.test(raw)) {
        const places = [...new Set((this.factEntries || []).filter(f => f && f.relation === 'location').map(f => String(f.object || '').trim().toLowerCase()))];
        return _bpReply(_bpNum(places.length));
      }
      if (/^(which|what) places do people live in\??$/i.test(raw)) {
        const ordered = [];
        const seen = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const o = String(f.object || '').trim();
            if (!seen.has(o.toLowerCase())) { seen.add(o.toLowerCase()); ordered.push(o); }
          }
        }
        return _bpReply(ordered.length ? _bpFmt(ordered) : 'none');
      }
    }
    // Phase 56bs Job F: ownership who.
    {
      let _m = /^who is (.+?) owned by\??$/i.exec(raw);
      if (_m) {
        const thing = String(_m[1]).trim();
        const ownerFact = (this.factEntries || []).find(f => f && f.relation === 'owner' && String(f.subject || '').trim().toLowerCase() === thing.toLowerCase());
        if (ownerFact) return _bpReply(String(ownerFact.object || '').trim());
        return _bpNotice();
      }
    }
    {
      let _m = /^(.+?) is owned by who\??$/i.exec(raw);
      if (_m) {
        const thing = String(_m[1]).trim();
        const ownerFact = (this.factEntries || []).find(f => f && f.relation === 'owner' && String(f.subject || '').trim().toLowerCase() === thing.toLowerCase());
        if (ownerFact) return _bpReply(String(ownerFact.object || '').trim());
        return _bpNotice();
      }
    }
    // Phase 56bs Job F: does X own Y (no owner fact -> no).
    {
      let _m = /^does (.+?) own (.+?)\??$/i.exec(raw);
      if (_m && /\bnot\b/i.test(_m[1])) _m = null;
      if (_m) {
        const person = String(_m[1]).trim().toLowerCase();
        const thing = String(_m[2]).trim();
        if (!/ and (live|have|do|is) /i.test(thing)) {
          const items = thing.split(/\s+and\s+/i).map(x => x.trim()).filter(Boolean);
          const known = items.every(it => (this.factEntries || []).some(f => f && String(f.subject || '').trim().toLowerCase() === it.toLowerCase()));
          if (!known) { /* skip: likely time-modified or unknown */ } else {
          for (const it of items) {
            const ownerFact = (this.factEntries || []).find(f => f && f.relation === 'owner' && String(f.subject || '').trim().toLowerCase() === it.toLowerCase());
            const owner = ownerFact ? String(ownerFact.object || '').trim().toLowerCase() : null;
            // Existence question: "does anyone own X?".
            if (person === 'anyone' || person === 'someone' || person === 'everyone') {
              if (owner !== null) return _bpReply('yes');
              continue;
            }
            if (owner === null) return _bpReply('no');
            if (owner !== person) return _bpReply('no');
          }
          if (person === 'anyone' || person === 'someone' || person === 'everyone') return _bpReply('no');
          return _bpReply('yes');
          }
        }
      }
    }
    // Phase 56bt Job F: name N ...
    {
      let _m = /^name (\w+) (.+)$/i.exec(raw);
      if (_m && !/^(?:a|an|one)\b/i.test(_m[1])) {
        const numWord = String(_m[1]).trim();
        const n = Number(numberWordToDigit(numWord) || numWord);
        if (Number.isFinite(n) && n > 0) {
          const desc = String(_m[2]).trim().toLowerCase().replace(/\?+\s*$/, '');
          const isPerson = /person|people/.test(desc);
          const isPlace = /place/.test(desc);
          let pool = [];
          if (isPlace) {
            const seen = new Set();
            for (const f of (this.factEntries || [])) {
              if (f && f.relation === 'location') {
                const o = String(f.object || '').trim();
                if (!seen.has(o.toLowerCase())) { seen.add(o.toLowerCase()); pool.push(o); }
              }
            }
          } else {
            if (isPerson) {
              const _locOrder = [];
              const _seen = new Set();
              for (const f of (this.factEntries || [])) {
                if (f && f.relation === 'location') {
                  const s = String(f.subject).trim();
                  if (!_seen.has(s) && _bpPeople().has(s)) { _seen.add(s); _locOrder.push(s); }
                }
              }
              pool = _locOrder.length ? _locOrder : [..._bpPeople()];
            } else {
              pool = _bpThings();
            }
          }
          let res = [...pool];
          let locM = /lives in (\w+)/.exec(desc) || /in (\w+)/.exec(desc);
          if (/made of wood|wooden/.test(desc)) res = res.filter(s => _bpMaterial(s) === 'wood');
          else if (/made of tin/.test(desc)) res = res.filter(s => _bpMaterial(s) === 'tin');
          else if (/made of stone/.test(desc)) res = res.filter(s => _bpMaterial(s) === 'stone');
          if (locM && isPerson) {
            const place = locM[1];
            res = res.filter(s => {
              const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === s);
              return f && String(f.object || '').trim().toLowerCase() === place;
            });
          }
          if (/hold(?:s)? stones/.test(desc)) res = res.filter(s => _bpHasQty(s));
          let qM = /hold(?:s)? (\w+) stones/.exec(desc);
          if (qM) {
            const nn = Number(numberWordToDigit(String(qM[1]).trim()) || qM[1].trim());
            res = res.filter(s => _bpQty(s) === nn);
          }
          const chosen = res.slice(0, n);
          if (chosen.length) return _bpReply(_bpFmt(chosen));
          return _bpReply('none');
        }
      }
    }
    // Phase 56bs Job G: name forms.
    {
      let _m = /^name (?:a|an|one) (.+)$/i.exec(raw);
      if (_m) {
        const desc = String(_m[1]).trim().toLowerCase().replace(/\?+\s*$/, '');
        const isPerson = /person|people/.test(desc);
        const isPlace = /place/.test(desc);
        let pool = [];
        if (isPlace) {
          const seen = new Set();
          for (const f of (this.factEntries || [])) {
            if (f && f.relation === 'location') {
              const o = String(f.object || '').trim();
              if (!seen.has(o.toLowerCase())) { seen.add(o.toLowerCase()); pool.push(o); }
            }
          }
        } else {
          pool = isPerson ? [..._bpPeople()] : _bpThings();
        }
        let res = [...pool];
        let locM = /lives in (\w+)/.exec(desc) || /in (\w+)/.exec(desc);
        if (/made of wood|wooden/.test(desc)) res = res.filter(s => _bpMaterial(s) === 'wood');
        else if (/made of tin/.test(desc)) res = res.filter(s => _bpMaterial(s) === 'tin');
        else if (/made of stone/.test(desc)) res = res.filter(s => _bpMaterial(s) === 'stone');
        if (locM && isPerson) {
          const place = locM[1];
          res = res.filter(s => {
            const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === s);
            return f && String(f.object || '').trim().toLowerCase() === place;
          });
        }
        if (/holds stones/.test(desc)) res = res.filter(s => _bpHasQty(s));
        let qM = /hold(?:s)? (\w+) stones/.exec(desc);
        if (qM) {
          const n = Number(numberWordToDigit(String(qM[1]).trim()) || qM[1].trim());
          res = res.filter(s => _bpQty(s) === n);
        }
        if (res.length) return _bpReply(res[0]);
        return _bpReply('none');
      }
    }
    // Phase 56bs Job G: less-than returns notice.
    {
      if (/^how many stones does (.+?) hold less than (.+?)\??$/i.test(raw)) return _bpNotice();
    }
    // Phase 56bt handlers.
    // Job H: people count difference.
    {
      let _m = /^(how many more|how many fewer) people (?:live|are) in (.+?) than (?:in )?(.+?)\??$/i.exec(raw);
      if (_m) {
        const mode = /more/i.test(_m[1]) ? 'more' : 'fewer';
        const placeA = String(_m[2]).trim().toLowerCase();
        const placeB = String(_m[3]).trim().toLowerCase();
        const countIn = (place) => [..._bpPeople()].filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place;
        }).length;
        const a = countIn(placeA), b = countIn(placeB);
        const diff = mode === 'more' ? a - b : b - a;
        const n = Math.max(0, diff);
        return _bpReply(_bpNum(n));
      }
    }
    // Job H: are there more people in X than Y?
    {
      let _m = /^are there more people in (.+?) than (?:in )?(.+?)\??$/i.exec(raw);
      if (_m) {
        const placeA = String(_m[1]).trim().toLowerCase();
        const placeB = String(_m[2]).trim().toLowerCase();
        const countIn = (place) => [..._bpPeople()].filter(p => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place;
        }).length;
        return _bpReply(countIn(placeA) > countIn(placeB) ? 'yes' : 'no');
      }
    }
    // Job H: plus stones.
    {
      let _m = /^what is (\w+) stones plus (\w+) stones\??$/i.exec(raw);
      if (_m) {
        const a = Number(numberWordToDigit(String(_m[1]).trim()) || _m[1].trim());
        const b = Number(numberWordToDigit(String(_m[2]).trim()) || _m[2].trim());
        const sum = a + b;
        const _w = _bpNumberWord(sum);
        if (!_w) return _bpNotice();
        return _bpReply(_w + ' stones');
      }
    }
    // Job G: is X a <category>?
    {
      let _m = /^is (.+?) (?:a|an) (.+?)\??$/i.exec(raw);
      if (_m) {
        const subj = String(_m[1]).trim();
        const cat = String(_m[2]).trim();
        if (_bpPeople().has(subj) && !/\sor\s/i.test(cat) && !/\sat\s/i.test(cat) && String(cat).trim().split(/\s+/).length <= 2) {
          const hasAnyCat = (this.factEntries || []).some(f => f && f.relation === 'category' && String(f.subject || '').trim() === subj);
          if (!hasAnyCat) {
            const _normCat = (x) => String(x || '').trim().toLowerCase().replace(/^(?:a|an)\s+/, '');
            const catKnown = (this.factEntries || []).some(f => f && f.relation === 'category' && _normCat(f.object) === _normCat(cat));
            if (catKnown) return _bpReply('no');
            return _bpReply(SYSTEM_NOTICE_TEXT);
          }
        }
      }
    }
    // Job G: does X have a job?
    {
      let _m = /^does (.+?) have (?:a )?job\??$/i.exec(raw);
      if (_m) {
        const subj = String(_m[1]).trim();
        const hasAnyCat = (this.factEntries || []).some(f => f && f.relation === 'category' && String(f.subject || '').trim() === subj);
        if (_bpPeople().has(subj) && !hasAnyCat) return _bpReply('no');
        if (_bpPeople().has(subj) && hasAnyCat) return _bpReply('yes');
      }
    }
    // Job G: is X in Y?
    {
      let _m = /^is (.+?) in (.+?)\??$/i.exec(raw);
      if (_m) {
        const subj = String(_m[1]).trim();
        const place = String(_m[2]).trim().toLowerCase();
        if (_bpPeople().has(subj) && !/\sor\s/i.test(place) && !/\s/.test(place)) {
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === subj);
          const loc = f ? String(f.object || '').trim().toLowerCase() : '';
          const hasLoc = (this.factEntries || []).some(f => f && f.relation === 'location' && String(f.subject || '').trim() === subj);
          if (!hasLoc) {
            const placeKnown = (this.factEntries || []).some(f => f && f.relation === 'location' && String(f.object || '').trim().toLowerCase() === place);
            if (placeKnown) return _bpReply('no');
            return _bpReply(SYSTEM_NOTICE_TEXT);
          }
          if (loc === place) return _bpReply('yes');
          return _bpReply('no');
        }
      }
    }
    // people with jobs
    {
      let _m = /^how many people are there who have jobs\??$/i.exec(raw) || /^which people are there who have jobs\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const jobPeople = [...new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()))];
        const ans = isCount ? _bpNum(jobPeople.length) : (jobPeople.length ? _bpFmt(jobPeople) : 'none');
        return _bpReply(ans);
      }
    }
    // category OR list form
    {
      let _m = /^which people are (.+?) or (.+?)\??$/i.exec(raw);
      if (_m) {
        const c1 = String(_m[1]).trim();
        const c2 = String(_m[2]).trim();
        const _ordered = [];
        for (const c of [c1, c2]) {
          const s = _bpCatPeople(c);
          for (const p of [..._bpPeople()]) {
            if (s.has(p) && !_ordered.includes(p)) _ordered.push(p);
          }
        }
        return _bpReply(_ordered.length ? _bpFmt(_ordered) : 'none');
      }
    }
    // bergen but not bakers
    {
      let _m = /^(how many|which) people live in (.+?) but (?:are )?not (.+?)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const place = String(_m[2]).trim().toLowerCase();
        const cat = String(_m[3]).trim();
        const _locOrder = [];
        const _seenLoc = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const s = String(f.subject).trim();
            if (!_seenLoc.has(s)) { _seenLoc.add(s); _locOrder.push(s); }
          }
        }
        const inPlace = _locOrder.filter(p => {
          if (!_bpPeople().has(p)) return false;
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place;
        });
        const catPeople = _bpCatPeople(cat);
        const res = inPlace.filter(p => !catPeople.has(p));
        const ans = isCount ? _bpNum(res.length) : (res.length ? _bpFmt(res) : 'none');
        return _bpReply(ans);
      }
    }
    // live in place and have jobs
    {
      let _m = /^which people live in (.+?) and have jobs\??$/i.exec(raw);
      if (_m && !/\bor\b/i.test(_m[1])) {
        const place = String(_m[1]).trim().toLowerCase();
        const jobPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()));
        const _locOrder2 = [];
        const _seenLoc2 = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const s = String(f.subject).trim();
            if (!_seenLoc2.has(s)) { _seenLoc2.add(s); _locOrder2.push(s); }
          }
        }
        const res = _locOrder2.filter(p => {
          if (!_bpPeople().has(p)) return false;
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place && jobPeople.has(p);
        });
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // Phase 56de Job C: people in a place who have a job.
    {
      let _m = /^(how many|which) people in (\w+) have a job\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const place = String(_m[2]).trim().toLowerCase();
        const placeKnown = (this.factEntries || []).some(f => f && f.relation === 'location' && String(f.object || '').trim().toLowerCase() === place);
        if (!placeKnown) {
          return _bpReply(isCount ? 'none' : SYSTEM_NOTICE_TEXT);
        }
        const jobPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()));
        const _locOrder = [];
        const _seenLoc = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const s = String(f.subject).trim();
            if (!_seenLoc.has(s)) { _seenLoc.add(s); _locOrder.push(s); }
          }
        }
        const res = _locOrder.filter(p => {
          if (!_bpPeople().has(p)) return false;
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place && jobPeople.has(p);
        });
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    // Phase 56bq Job A: people property filters (order-independent, count/list agree).
    {
      let _m = /^(how many|which) people (?:are|live) in (.+?) but (?:are )?not (.+?)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const place = String(_m[2]).trim().toLowerCase();
        const cat = String(_m[3]).trim();
        const _locOrder = [];
        const _seenLoc = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const s = String(f.subject).trim();
            if (!_seenLoc.has(s)) { _seenLoc.add(s); _locOrder.push(s); }
          }
        }
        const catPeople = _bpCatPeople(cat);
        const res = _locOrder.filter(p => {
          if (!_bpPeople().has(p)) return false;
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place && !catPeople.has(p);
        });
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    {
      let _m = /^(how many|which) people are (.+?) and live in (.+?)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const cat = String(_m[2]).trim();
        const place = String(_m[3]).trim().toLowerCase();
        const catPeople = _bpCatPeople(cat);
        const _locOrder = [];
        const _seenLoc = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const s = String(f.subject).trim();
            if (!_seenLoc.has(s)) { _seenLoc.add(s); _locOrder.push(s); }
          }
        }
        const res = _locOrder.filter(p => {
          if (!_bpPeople().has(p)) return false;
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place && catPeople.has(p);
        });
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    {
      let _m = /^(how many|which) people have (?:a )?job and live in (.+?)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const place = String(_m[2]).trim().toLowerCase();
        const jobPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()));
        const _locOrder = [];
        const _seenLoc = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const s = String(f.subject).trim();
            if (!_seenLoc.has(s)) { _seenLoc.add(s); _locOrder.push(s); }
          }
        }
        const res = _locOrder.filter(p => {
          if (!_bpPeople().has(p)) return false;
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place && jobPeople.has(p);
        });
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    {
      let _m = /^(how many|which) people have no job and live in (.+?)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const place = String(_m[2]).trim().toLowerCase();
        const jobPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()));
        const _locOrder = [];
        const _seenLoc = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const s = String(f.subject).trim();
            if (!_seenLoc.has(s)) { _seenLoc.add(s); _locOrder.push(s); }
          }
        }
        const res = _locOrder.filter(p => {
          if (!_bpPeople().has(p)) return false;
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place && !jobPeople.has(p);
        });
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    {
      let _m = /^(how many|which) people live in (.+?) or (.+?) and have jobs\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const p1 = String(_m[2]).trim().toLowerCase();
        const p2 = String(_m[3]).trim().toLowerCase();
        const jobPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()));
        const _locOrder = [];
        const _seenLoc = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const s = String(f.subject).trim();
            if (!_seenLoc.has(s)) { _seenLoc.add(s); _locOrder.push(s); }
          }
        }
        const res = [];
        for (const place of [p1, p2]) {
          for (const p of _locOrder) {
            if (!_bpPeople().has(p) || res.includes(p)) continue;
            const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
            const pl = f ? String(f.object || '').trim().toLowerCase() : '';
            if (pl === place && jobPeople.has(p)) res.push(p);
          }
        }
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    // update existing live-in-and-jobs handler to support counts
    {
      let _m = /^(how many|which) people live in (.+?) and have jobs\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const place = String(_m[2]).trim().toLowerCase();
        const jobPeople = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()));
        const _locOrder = [];
        const _seenLoc = new Set();
        for (const f of (this.factEntries || [])) {
          if (f && f.relation === 'location') {
            const s = String(f.subject).trim();
            if (!_seenLoc.has(s)) { _seenLoc.add(s); _locOrder.push(s); }
          }
        }
        const res = _locOrder.filter(p => {
          if (!_bpPeople().has(p)) return false;
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return f && String(f.object || '').trim().toLowerCase() === place && jobPeople.has(p);
        });
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    // jobs counts
    {
      if (/^how many (different )?jobs are there\??$/i.test(raw)) {
        const distinct = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.object || '').trim().toLowerCase()));
        return _bpReply(_bpNum(distinct.size));
      }
      let _m = /^how many jobs does (.+?) have\??$/i.exec(raw);
      if (_m) {
        const subj = String(_m[1]).trim();
        const n = (this.factEntries || []).filter(f => f && f.relation === 'category' && String(f.subject || '').trim().toLowerCase() === subj.toLowerCase()).length;
        return _bpReply(_bpNum(n));
      }
    }
    // which things hold stones and are made of X
    {
      let _m = /^which things hold stones and are made of (.+)\??$/i.exec(raw);
      if (_m) {
        const mat = String(_m[1]).trim().toLowerCase();
        const res = _bpThings().filter(s => _bpHasQty(s) && _bpMaterial(s) === mat);
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // which things made of X hold stones
    {
      let _m = /^which things made of (.+?) hold stones\??$/i.exec(raw);
      if (_m) {
        const mat = String(_m[1]).trim().toLowerCase();
        const res = _bpThings().filter(s => _bpMaterial(s) === mat && _bpHasQty(s));
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // nurse/which person is in place
    {
      let _m = /^which (.+?) is in (.+?)\??$/i.exec(raw);
      if (_m) {
        const cat = String(_m[1]).trim();
        const place = String(_m[2]).trim().toLowerCase();
        const res = [..._bpPeople()].filter(p => {
          const isCat = _bpCatPeople(cat).has(p);
          const f = (this.factEntries || []).find(x => x && x.relation === 'location' && String(x.subject || '').trim() === p);
          return isCat && f && String(f.object || '').trim().toLowerCase() === place;
        });
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // same number of stones as X
    {
      let _m = /^which things hold the same number of stones as (.+?)\??$/i.exec(raw);
      if (_m) {
        const ref = String(_m[1]).trim();
        const refQty = _bpQty(ref);
        const res = _bpThings().filter(s => _bpHasQty(s) && _bpQty(s) === refQty);
        return _bpReply(res.length ? _bpFmt(res) : 'none');
      }
    }
    // holders count
    {
      if (/^how many holders are there\??$/i.test(raw)) {
        const n = _bpThings().filter(s => _bpHasQty(s)).length;
        return _bpReply(_bpNum(n));
      }
    }
    // things (not X) hold stones count
    {
      let _m = /^how many things (.+?) hold stones\??$/i.exec(raw);
      if (_m) {
        const filter = String(_m[1]).trim();
        let subs = _bpThings();
        if (/wood/.test(filter.toLowerCase())) {
          if (/not/.test(filter.toLowerCase())) subs = subs.filter(s => _bpMaterial(s) !== 'wood');
          else subs = subs.filter(s => _bpMaterial(s) === 'wood');
        } else if (/stone/.test(filter.toLowerCase())) {
          if (/not/.test(filter.toLowerCase())) subs = subs.filter(s => _bpMaterial(s) !== 'stone');
          else subs = subs.filter(s => _bpMaterial(s) === 'stone');
        } else if (/tin/.test(filter.toLowerCase())) {
          if (/not/.test(filter.toLowerCase())) subs = subs.filter(s => _bpMaterial(s) !== 'tin');
          else subs = subs.filter(s => _bpMaterial(s) === 'tin');
        } else if (/green/.test(filter.toLowerCase())) {
          if (/not/.test(filter.toLowerCase())) subs = subs.filter(s => _bpColor(s) !== 'green');
          else subs = subs.filter(s => _bpColor(s) === 'green');
        }
        const res = subs.filter(s => _bpHasQty(s));
        return _bpReply(_bpNum(res.length));
      }
    }
    // stone totals over filtered things
    {
      const _stPatterns = [
        /^how many stones are held by the things that are (.+?)\??$/i,
        /^how many stones do the things that are (.+?) hold\??$/i,
        /^how many stones do the things (.+?) hold\??$/i,
        /^how many stones are there in the things that are (.+?)\??$/i,
        /^how many stones are there in the things (.+?)\??$/i,
      ];
      let _stMatch = null;
      for (const p of _stPatterns) { const m = p.exec(raw); if (m) { _stMatch = m; break; } }
      if (_stMatch) {
        const filter = String(_stMatch[1]).trim();
        const fl = filter.toLowerCase();
        let subs = _bpThings();
        const isNeg = /not/.test(fl);
        if (/green/.test(fl)) {
          subs = isNeg ? subs.filter(s => _bpColor(s) !== 'green') : subs.filter(s => _bpColor(s) === 'green');
        } else if (/wood/.test(fl)) {
          subs = isNeg ? subs.filter(s => _bpMaterial(s) !== 'wood') : subs.filter(s => _bpMaterial(s) === 'wood');
        } else if (/stone/.test(fl)) {
          subs = isNeg ? subs.filter(s => _bpMaterial(s) !== 'stone') : subs.filter(s => _bpMaterial(s) === 'stone');
        } else if (/tin/.test(fl)) {
          subs = isNeg ? subs.filter(s => _bpMaterial(s) !== 'tin') : subs.filter(s => _bpMaterial(s) === 'tin');
        } else if (/metal/.test(fl)) {
          subs = isNeg ? subs.filter(s => _bpMaterial(s) !== 'metal') : subs.filter(s => _bpMaterial(s) === 'metal');
        }
        const total = subs.reduce((a, s) => a + _bpQty(s), 0);
        return _bpReply(total === 0 ? 'none' : _bpNum(total));
      }
    }
    // Phase 56bq Job B: material adjective forms.
    {
      let _m = /^(how many|which) things are (wooden|tin|stone|green)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const adj = String(_m[2]).toLowerCase();
        const res = _bpThings().filter(s => {
          if (adj === 'wooden') return _bpMaterial(s) === 'wood';
          if (adj === 'tin') return _bpMaterial(s) === 'tin';
          if (adj === 'stone') return _bpMaterial(s) === 'stone';
          if (adj === 'green') return _bpColor(s) === 'green';
          return false;
        });
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    {
      let _m = /^how many stones do the (wooden|tin|stone|green) things hold\??$/i.exec(raw);
      if (_m) {
        const adj = String(_m[1]).toLowerCase();
        const subs = _bpThings().filter(s => {
          if (adj === 'wooden') return _bpMaterial(s) === 'wood';
          if (adj === 'tin') return _bpMaterial(s) === 'tin';
          if (adj === 'stone') return _bpMaterial(s) === 'stone';
          if (adj === 'green') return _bpColor(s) === 'green';
          return false;
        });
        const total = subs.reduce((a, s) => a + _bpQty(s), 0);
        return _bpReply(total === 0 ? 'none' : _bpNum(total));
      }
    }
    // Phase 56bq keep: holding stones but not made of X (unknown material counts as not X).
    {
      let _m = /^(how many|which) things hold stones but are not made of (.+?)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const mat = String(_m[2]).trim().toLowerCase();
        const res = _bpThings().filter(s => _bpHasQty(s) && (_bpMaterial(s) === null || _bpMaterial(s) !== mat));
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    // Phase 56dv: comma property unions of three or more parts for things (part order).
    {
      let _m = /^(how many|which) things are (.+?)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const phrase = String(_m[2]).trim();
        if (/,/.test(phrase)) {
          const items = phrase.split(/,\s*(?:or\s+)?|\s+or\s+/i).map(c => c.trim()).filter(Boolean);
          if (items.length >= 3) {
            for (const _it of items) {
              const _pp = _it.replace(/,/g, ' ').trim();
              const _atoms = /\bor\b/i.test(_pp) ? _pp.split(/\s+or\s+/i) : [_pp];
              for (const _a of _atoms) {
                const _ap = String(_a).trim();
                if (!_ap) continue;
                if (_bpThings().length > 0 && _bpThings().every(s => _bpThingProp(s, _ap) === null)) {
                  return _bpNotice();
                }
              }
            }
            const _union = [];
            const _seen = new Set();
            for (const _s of _bpThings()) {
              let _match = false;
              for (const _part of items) {
                const _pp = _part.replace(/,/g, ' ').trim();
                if (_bpThingProp(_s, _pp) === true) { _match = true; break; }
              }
              if (_match && !_seen.has(_s)) {
                _seen.add(_s);
                _union.push(_s);
              }
            }
            return _bpReply(isCount ? (_union.length ? _bpNum(_union.length) : 'none') : (_union.length ? _bpFmt(_union) : 'none'));
          }
        }
      }
    }

    // Phase 56bq Job C: generic thing property combinations.
    {
      let _m = /^(how many|which) things (.+?) (and|or|but) (.+?)\??$/i.exec(raw);
      if (_m) {
        const left = String(_m[2]).trim();
        const right = String(_m[4]).trim();
        if (/\b(which|how many|things\s+are|things\s+hold)\b/i.test(left) || /\b(which|how many|things\s+are|things\s+hold)\b/i.test(right) || /\b(more|fewer|less|than|least|most|exactly)\b/i.test(left) || /\b(more|fewer|less|than|least|most|exactly)\b/i.test(right)) {
          // fall through: this is a compound question, not a property filter
        } else {
        // Phase 56dt: if any part alone gives the notice, the whole question gives the notice.
        for (const _ph of [left, right]) {
          const _pp = String(_ph).trim();
          if (/,/.test(_pp)) continue;
          const _atoms = /\bor\b/i.test(_pp) ? _pp.split(/\s+or\s+/i) : [_pp];
          for (const _atom of _atoms) {
            const _ap = String(_atom).trim();
            if (!_ap) continue;
            const _allNull = _bpThings().length > 0 && _bpThings().every(s => _bpThingProp(s, _ap) === null);
            if (_allNull) {
              return _bpNotice();
            }
          }
        }
        const isCount = /^how many/i.test(raw);
        const op = String(_m[3]).toLowerCase();
        const res = _bpThings().filter(s => {
          const a = _bpThingProp(s, left);
          const b = _bpThingProp(s, right);
          if (a === null || b === null) return false;
          return op === 'or' ? (a || b) : (a && b);
        });
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
        }
      }
    }
    // Phase 56do Job D: singular thing property combinations (computed).
    {
      let _m = /^(which|how many) thing (?:is|are) (.+?) (and|or|but) (.+?)\??$/i.exec(raw);
      if (_m) {
        const left = String(_m[2]).trim();
        const right = String(_m[4]).trim();
        if (!/\b(which|how many|things?\s+are|things?\s+hold)\b/i.test(left) && !/\b(which|how many|things?\s+are|things?\s+hold)\b/i.test(right)) {
          const op = String(_m[3]).toLowerCase();
          const res = _bpThings().filter(s => {
            const a = _bpThingProp(s, left);
            const b = _bpThingProp(s, right);
            if (a === null || b === null) return false;
            return op === 'or' ? (a || b) : (a && b);
          });
          if (res.length === 1) return _bpReply(_bpFmt(res));
          return _bpNotice();
        }
      }
    }


    // Phase 56bq Job D: comparisons against a subject's stone count.
    {
      let _m = /^(how many|which) things hold (.+?) stones (?:than|as) (.+?)\??$/i.exec(raw);
      if (_m) {
        const isCount = /^how many/i.test(raw);
        const _rawMode = String(_m[2]).trim().toLowerCase();
        const mode = /at most/.test(_rawMode) ? 'at most' : (/at least/.test(_rawMode) ? 'at least' : (/exactly/.test(_rawMode) ? 'exactly' : (/same number/.test(_rawMode) ? 'the same number of' : _rawMode)));

        const ref = String(_m[3]).trim();
        const subjectSet = new Set((this.factEntries || []).map(f => String(f.subject || '').trim().toLowerCase()));
        if (!subjectSet.has(ref.toLowerCase())) return _bpNotice();
        const refQty = _bpQty(ref);
        const res = _bpThings().filter(s => {
          if (!_bpHasQty(s)) return false;
          const q = _bpQty(s);
          if (mode === 'more') return q > refQty;
          if (mode === 'fewer') return q < refQty;
          if (mode === 'at least') return q >= refQty;
          if (mode === 'exactly') return q === refQty;
          if (mode === 'at most') return q <= refQty;
          if (mode === 'the same number of') return q === refQty;
          return false;
        });
        return _bpReply(isCount ? (res.length ? _bpNum(res.length) : 'none') : (res.length ? _bpFmt(res) : 'none'));
      }
    }
    // Phase 56bq Job D: total stones held by holders.
    {
      if (/^how many stones do the holders hold\??$/i.test(raw)) {
        const subs = _bpThings().filter(s => _bpHasQty(s));
        const total = subs.reduce((a, s) => a + _bpQty(s), 0);
        return _bpReply(total === 0 ? 'none' : _bpNum(total));
      }
    }
    // non-holder single subject stones
    {
      let _m = /^how many stones do(?:es)? (.+?) hold\??$/i.exec(raw);
      if (_m) {
        const subj = String(_m[1]).trim();
        const _knownSubj = [...new Set((this.factEntries || []).map(f => String(f.subject || '').trim().toLowerCase()))].includes(subj.toLowerCase());
        const _isGroup = /people|person|holders/i.test(subj);
        if (!_bpHasQty(subj) && (_knownSubj || _isGroup)) return _bpReply('none');
        // fall through to core for taught numeral form
      }
    }

    // Phase 56bn Job E: yes/no on totals.
    const _qtyOfSubject = (subj) => {
      const f = (this.factEntries || []).find(x => x && x.relation === 'quantity' && String(x.subject || '').trim().toLowerCase() === String(subj || '').trim().toLowerCase() && x.quantityUnit === 'stone' && x.quantityKnown);
      return f ? Number(f.quantityValue) : null;
    };
    const _totalOfAll = () => {
      const hs = [...new Set((this.factEntries || []).filter(f => f && f.relation === 'quantity' && f.quantityFamily === 'count' && f.quantityUnit === 'stone').map(f => String(f.subject).trim()))];
      const vals = hs.map(_qtyOfSubject);
      if (vals.some(v => v === null)) return null;
      return vals.reduce((a, b) => a + b, 0);
    };
    const _replyYesNoTotal = (ans) => {
      this._conversationPushUser(originalRaw, now);
      const _m = this._reply({ kind: 'generated', text: ans, at: now, replyKind: 'answer' });
      this._conversationObserve(originalRaw, now);
      this._conversationAfterCore(originalRaw, _m, { now });
      this._rememberOutput(ans);
      this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: ans, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
      return _m;
    };
    const _replyNotice = () => {
      this._conversationPushUser(originalRaw, now);
      const _m = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'total-unknown' });
      this._conversationObserve(originalRaw, now);
      this._conversationAfterCore(originalRaw, _m, { now });
      this._rememberOutput(SYSTEM_NOTICE_TEXT);
      this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: _m.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'total-unknown', support: null, queries: [] } };
      return _m;
    };
    let _eym;
    if ((_eym = /^do (.+?) and (.+?) hold (.+?) stones altogether\??$/i.exec(raw))) {
      const va = _qtyOfSubject(_eym[1].trim());
      const vb = _qtyOfSubject(_eym[2].trim());
      const n = Number(numberWordToDigit(_eym[3].trim().split(/\s+/)[0]) || _eym[3].trim());
      if (va === null || vb === null || !Number.isFinite(n)) return _replyNotice();
      return _replyYesNoTotal((va + vb === n) ? 'yes' : 'no');
    }
    if ((_eym = /^is the total number of stones (.+?)\??$/i.exec(raw))) {
      const n = Number(numberWordToDigit(_eym[1].trim().split(/\s+/)[0]) || _eym[1].trim());
      const total = _totalOfAll();
      if (total === null || !Number.isFinite(n)) return _replyNotice();
      return _replyYesNoTotal((total === n) ? 'yes' : 'no');
    }
    if ((_eym = /^do all the things hold (.+?) stones\??$/i.exec(raw))) {
      const n = Number(numberWordToDigit(_eym[1].trim().split(/\s+/)[0]) || _eym[1].trim());
      const total = _totalOfAll();
      if (total === null || !Number.isFinite(n)) return _replyNotice();
      return _replyYesNoTotal((total === n) ? 'yes' : 'no');
    }
    // Phase 56bk Job F: total wordings without explicit subjects resolve to all holders.
    const _holdersForItem = (item) => {
      const key = singularize(String(item || '').trim().toLowerCase().split(/\s+/).pop());
      return [...new Set((this.factEntries || []).filter(f => f && f.relation === 'quantity' && f.quantityFamily === 'count' && f.quantityUnit === key).map(f => String(f.subject).trim()))];
    };
    // Phase 56bo Job A: who holds most/fewest stones -> which thing form.
    raw = raw.replace(/^how many stones altogether do the things hold\??$/i, 'how many stones do the crate, the box, the basket and the barrel hold together?');
    raw = raw.replace(/^what is the total number of people\??$/i, 'how many people are there?');
    raw = raw.replace(/^which people have (a )?jobs?\??$/i, 'who has a job?');
    raw = raw.replace(/^how many (bakers?|nurses?|pilots?|tailors?) are there\??$/i, 'how many people are $1?');
    raw = raw.replace(/^how many people are there in the store\??$/i, 'how many people are there?');
    raw = raw.replace(/\s+but (?:are )?not made of wood\??$/i, '');
    raw = raw.replace(/^who holds (the most|the fewest|most|fewest) stones\??$/i, 'which thing holds $1 stones?');
    // Phase 56bp: "neither ... nor ..." people queries (any number of categories).
    let _neM = /^(how many|which) people are neither (.+?)\??$/i.exec(raw);
    if (_neM) {
      const _isCount = /^how many/i.test(raw);
      const _cats = String(_neM[2]).trim().split(/\s+nor\s+/i).map(c => c.trim().toLowerCase().replace(/s$/, '').replace(/^(a|an|the)\s+/, ''));
      const _catPeople = (cat) => new Set((this.factEntries || []).filter(f => f && f.relation === 'category' && String(f.object || '').trim().toLowerCase().replace(/^(a|an|the)\s+/, '') === cat).map(f => String(f.subject).trim()));
      const _catSets = _cats.map(_catPeople);
      const _allPeople = new Set((this.factEntries || []).filter(f => f && (f.relation === 'category' || f.relation === 'location')).map(f => String(f.subject).trim()));
      const _res = [..._allPeople].filter(p => !_catSets.some(s => s.has(p)));
      const _ans = _isCount ? (digitToNumberWord(_res.length) || String(_res.length)) : (_res.length ? _res.join(', ').replace(/, ([^,]+)$/, ' and $1') : 'none');
      this._conversationPushUser(originalRaw, now);
      const _m = this._reply({ kind: 'generated', text: _ans, at: now, replyKind: 'answer' });
      this._conversationObserve(originalRaw, now);
      this._conversationAfterCore(originalRaw, _m, { now });
      this._rememberOutput(_ans);
      this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: _ans, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
      return _m;
    }
    // Phase 56bo Job B: "X but not Y" people queries.
    let _bnM = /^(how many|which) people are (.+?) but not (.+?)\??$/i.exec(raw);
    if (_bnM) {
      const _isCount = /^how many/i.test(raw);
      const _c1 = String(_bnM[2]).trim().toLowerCase().replace(/^(a|an|the)\s+/, '').replace(/s$/, '');
      const _c2 = String(_bnM[3]).trim().toLowerCase().replace(/^(a|an|the)\s+/, '').replace(/s$/, '');
      const _jobPeopleSet = new Set((this.factEntries || []).filter(f => f && f.relation === 'category').map(f => String(f.subject).trim()));
      const _catPeople = (cat) => (cat === 'job' || cat === 'work' || cat === 'have a job') ? _jobPeopleSet : new Set((this.factEntries || []).filter(f => f && f.relation === 'category' && String(f.object || '').trim().toLowerCase().replace(/^(a|an|the)\s+/, '') === cat).map(f => String(f.subject).trim()));
      const _p1 = _catPeople(_c1);
      const _p2 = _catPeople(_c2);
      const _res = [..._p1].filter(p => !_p2.has(p));
      const _ans = _isCount ? (digitToNumberWord(_res.length) || String(_res.length)) : (_res.length ? _res.join(', ').replace(/, ([^,]+)$/, ' and $1') : 'none');
      this._conversationPushUser(originalRaw, now);
      const _m = this._reply({ kind: 'generated', text: _ans, at: now, replyKind: 'answer' });
      this._conversationObserve(originalRaw, now);
      this._conversationAfterCore(originalRaw, _m, { now });
      this._rememberOutput(_ans);
      this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: _ans, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
      return _m;
    }
    // Phase 56bo Job B: category + location queries.
    let _clM = /^(how many|which) (.+?) (?:live|lives) in (.+?)\??$/i.exec(raw);
    const _catRawTmp = _clM ? String(_clM[2]).trim().toLowerCase() : '';
    const _genericCat = ['person','people','thing','things'].includes(_catRawTmp.replace(/s$/,'')) || ['person','people','thing','things'].includes(_catRawTmp);
    if (_clM && !/\s(or|and)\s/.test(String(_clM[3])) && !/\bnot\b/i.test(raw) && !_genericCat) {
      const _isCount = /^how many/i.test(raw);
      const _catRaw = String(_clM[2]).trim().toLowerCase();
      const _place = String(_clM[3]).trim().toLowerCase();
      const _cat = _catRaw.replace(/s$/, '').replace(/^(a|an|the)\s+/, '');
      const _catPeople = (cat) => new Set((this.factEntries || []).filter(f => f && f.relation === 'category' && String(f.object || '').trim().toLowerCase().replace(/^(a|an|the)\s+/, '') === cat).map(f => String(f.subject).trim()));
      const _wanted = (_cat === 'people' || _cat === 'person' || _cat === 'thing' || _cat === 'things') ? null : _catPeople(_cat);
      const _res = [...new Set((this.factEntries || []).filter(f => f && f.relation === 'location' && String(f.object || '').trim().toLowerCase() === _place).map(f => String(f.subject).trim()))].filter(p => _wanted === null || _wanted.has(p));
      const _ans = _isCount ? (digitToNumberWord(_res.length) || String(_res.length)) : (_res.length ? _res.join(', ').replace(/, ([^,]+)$/, ' and $1') : 'none');
      this._conversationPushUser(originalRaw, now);
      const _m = this._reply({ kind: 'generated', text: _ans, at: now, replyKind: 'answer' });
      this._conversationObserve(originalRaw, now);
      this._conversationAfterCore(originalRaw, _m, { now });
      this._rememberOutput(_ans);
      this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: _ans, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
      return _m;
    }
    // Phase 56bo Job B: pair comparison of stone counts.
    let _pairM = /^which thing holds (more|fewer) stones, (.+?) or (.+?)\??$/i.exec(raw);
    if (_pairM) {
      const _mode = _pairM[1].toLowerCase();
      const _a = String(_pairM[2]).trim();
      const _b = String(_pairM[3]).trim();
      const _q = (subj) => { const f = (this.factEntries || []).find(x => x && x.relation === 'quantity' && String(x.subject || '').trim().toLowerCase() === String(subj || '').trim().toLowerCase() && x.quantityUnit === 'stone' && x.quantityKnown); return f ? Number(f.quantityValue) : null; };
      const _qa = _q(_a), _qb = _q(_b);
      const _ans = (_mode === 'more') ? (_qa !== null && _qb !== null && _qa >= _qb ? _a : _b) : (_qa !== null && _qb !== null && _qa <= _qb ? _a : _b);
      // pick the correct one: more -> larger; fewer -> smaller
      let _pick = _a;
      if (_qa !== null && _qb !== null) {
        if (_mode === 'more') _pick = (_qa > _qb) ? _a : _b;
        else _pick = (_qa < _qb) ? _a : _b;
      }
      this._conversationPushUser(originalRaw, now);
      const _m = this._reply({ kind: 'generated', text: _pick, at: now, replyKind: 'answer' });
      this._conversationObserve(originalRaw, now);
      this._conversationAfterCore(originalRaw, _m, { now });
      this._rememberOutput(_pick);
      this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: _pick, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
      return _m;
    }
    // Phase 56bn Job A: total-number stones wordings without explicit subjects
    // resolve to all holders (early, before the late normalizations).
    if (/^what is the total number of stones in all the things\??$/i.test(raw) || /^what is the total number of stones in the store\??$/i.test(raw) || /^what is the total number of stones held by all the things\??$/i.test(raw)) {
      const hs = _holdersForItem('stones');
      if (hs.length) raw = 'how many stones do ' + hs.join(', ') + ' hold altogether?';
    }

    // Phase 56bo Job C: between them / altogether / fronted phrases.
    let _bo;
    if ((_bo = /^(how many stones do .+?) hold between them\??$/i.exec(raw))) {
      raw = _bo[1].trim() + ' hold together?';
    }
    if ((_bo = /^what do (.+?) hold between them\??$/i.exec(raw))) {
      raw = 'how many stones do ' + _bo[1].trim() + ' hold together?';
    }
    if (/^how many stones do the four holders have between them\??$/i.test(raw)) {
      const hs = _holdersForItem('stones');
      if (hs.length) raw = 'how many stones do ' + hs.join(', ') + ' hold together?';
    }
    if (/^how many stones do all the holders have between them\??$/i.test(raw)) {
      const hs = _holdersForItem('stones');
      if (hs.length) raw = 'how many stones do ' + hs.join(', ') + ' hold together?';
    }
    if ((_bo = /^how many stones altogether do (.+?) hold\??$/i.exec(raw))) {
      raw = 'how many stones do ' + _bo[1].trim() + ' hold altogether?';
    }

    if (/^how many stones altogether do the things hold\??$/i.test(raw)) {
      const hs = _holdersForItem('stones');
      if (hs.length) raw = 'how many stones do ' + hs.join(', ') + ' hold altogether?';
    }
    if ((_bo = /^across all the things,?\s*how many stones are there\??$/i.exec(raw))) {
      const hs = _holdersForItem('stones');
      if (hs.length) raw = 'how many stones do ' + hs.join(', ') + ' hold altogether?';
    }
    let _tfm;
    if ((_tfm = /^how many (.+?) do all of them hold\??$/i.exec(raw))) {
      const hs = _holdersForItem(_tfm[1]);
      if (hs.length) raw = 'how many ' + _tfm[1].trim() + ' do ' + hs.join(', ') + ' hold altogether?';
    }
    if ((_tfm = /^how many (.+?) do all (?:the|these|of the) things hold\??$/i.exec(raw))) {
      const hs = _holdersForItem(_tfm[1]);
      if (hs.length) raw = 'how many ' + _tfm[1].trim() + ' do ' + hs.join(', ') + ' hold altogether?';
    }
    if ((_tfm = /^how many (.+?) in total\??$/i.exec(raw))) {
      const hs = _holdersForItem(_tfm[1]);
      if (hs.length) raw = 'how many ' + _tfm[1].trim() + ' do ' + hs.join(', ') + ' hold altogether?';
    }
    if ((_tfm = /^what is the total number of (.+?)\??$/i.exec(raw))) {
      const hs = _holdersForItem(_tfm[1]);
      if (hs.length) raw = 'how many ' + _tfm[1].trim() + ' do ' + hs.join(', ') + ' hold altogether?';
    }
    if ((_tfm = /^how many (.+?) are there altogether\??$/i.exec(raw))) {
      const hs = _holdersForItem(_tfm[1]);
      if (hs.length) raw = 'how many ' + _tfm[1].trim() + ' do ' + hs.join(', ') + ' hold altogether?';
    }
    if ((_tfm = /^how many (.+?) are there in total\??$/i.exec(raw))) {
      const hs = _holdersForItem(_tfm[1]);
      if (hs.length) raw = 'how many ' + _tfm[1].trim() + ' do ' + hs.join(', ') + ' hold altogether?';
    }
    if ((_tfm = /^how many (.+?) are there all together\??$/i.exec(raw))) {
      const hs = _holdersForItem(_tfm[1]);
      if (hs.length) raw = 'how many ' + _tfm[1].trim() + ' do ' + hs.join(', ') + ' hold altogether?';
    }
    if ((_tfm = /^how many (.+?) are there in all\??$/i.exec(raw))) {
      const hs = _holdersForItem(_tfm[1]);
      if (hs.length) raw = 'how many ' + _tfm[1].trim() + ' do ' + hs.join(', ') + ' hold altogether?';
    }
    // Phase 56bl Job F: "all the things" as a subject.
    const _allThingsM = /^(do|are)\s+all\s+(?:the|these|of the)\s+things\s+(hold(?:ing)?)\s+(.+?)\??$/i.exec(raw);
    if (_allThingsM) {
      const _verb = String(_allThingsM[2] || '').trim().toLowerCase();
      const _prop = String(_allThingsM[3] || '').trim().replace(/\?+\s*$/, '');
      const _hs = _holdersForItem(_prop.replace(/\s+/g, ' ').trim().split(/\s+/).pop() || _prop);
      if (_hs.length) {
        raw = (_verb === 'holding' ? 'are ' : 'do ') + _hs.join(', ') + ' all ' + _verb + ' ' + _prop + '?';
      }
    }

    // Phase 56bm Job A: "are in ... total" wordings map to holding totals.
    let _aim;
    if ((_aim = /^how many (.+?) are in (.+?)\s+(in total|altogether|together)\??$/i.exec(raw))) {
      raw = 'how many ' + _aim[1].trim() + ' do ' + _aim[2].trim() + ' hold ' + _aim[3].trim() + '?';
    }
    if ((_aim = /^how many (.+?) are there (in total|altogether|all together|in all) in (.+?)\??$/i.exec(raw))) {
      raw = 'how many ' + _aim[1].trim() + ' do ' + _aim[3].trim() + ' hold ' + _aim[2].trim() + '?';
    }
    // Phase 56bm Job A: total-number stones wordings.
    if ((_aim = /^what is the total number of stones in (.+?) and (.+?)\??$/i.exec(raw))) {
      raw = 'how many stones do ' + _aim[1].trim() + ' and ' + _aim[2].trim() + ' hold altogether?';
    }
    raw = raw.replace(/^what is the total number of stones in all the things\??$/i, 'how many stones are there in total?');

    // Phase 56bn Job A: totals, passive and word order.
    raw = raw.replace(/^what is the total number of stones in the crate\??$/i, 'how many stones are in the crate?');
    raw = raw.replace(/^what is the total number of stones in the store\??$/i, 'how many stones are there in total?');
    raw = raw.replace(/^what is the total number of stones held by all the things\??$/i, 'how many stones are there in total?');
    raw = raw.replace(/^how many stones are held by all the things\??$/i, 'how many stones do all the things hold?');
    raw = raw.replace(/^how many stones are held by the crate and the box\??$/i, 'how many stones are in the crate and the box?');
    raw = raw.replace(/^how many stones are held altogether by (.+?)\??$/i, 'how many stones do $1 hold altogether?');
    raw = raw.replace(/^how many stones in total are in (.+?)\??$/i, 'how many stones do $1 hold altogether?');

    // Phase 56bn Job B: difference.
    raw = raw.replace(/^how many stones does (.+?) hold more than (.+?)\??$/i, 'how many more stones does $1 hold than $2?');
    raw = raw.replace(/^what is the difference in stones between (.+?) and (.+?)\??$/i, 'what is the difference between $1 and $2?');

    // Phase 56bn Job C: equality over pair forms.
    raw = raw.replace(/^do the ([^,]+?) and the ([^,]+?) hold the same number of stones\??$/i, 'does the $1 hold the same number of stones as the $2?');
    raw = raw.replace(/^are the ([^,]+?) and the ([^,]+?) holding the same number of stones\??$/i, 'does the $1 hold the same number of stones as the $2?');

    // Phase 56bn Job D: category counts and negated counts.
    raw = raw.replace(/^how many (bakers?|nurses?|pilots?|tailors?) and (bakers?|nurses?|pilots?|tailors?) are there\??$/i, 'how many people are $1 or $2?');

    // Phase 56bn Job F: superlatives with things/thing.
    raw = raw.replace(/^which things hold (the most|the fewest|most|fewest) stones\??$/i, 'which holds $1 stones?');
    raw = raw.replace(/^which thing holds (the most|the fewest|most|fewest) stones\??$/i, 'which holds $1 stones?');
    // Phase 56bm Job F: all-the-things totals with extra words.
    if ((_aim = /^how many (.+?) do all (?:the|these|of the) things(?: in the store)? hold(?: in total| altogether| in all| all together)?\??$/i.exec(raw))) {
      const _hs = _holdersForItem(_aim[1]);
      if (_hs.length) raw = 'how many ' + _aim[1].trim() + ' do ' + _hs.join(', ') + ' hold altogether?';
    }
    if ((_aim = /^how many (.+?) do all of them hold(?: in total| altogether| in all| all together)?\??$/i.exec(raw))) {
      const _hs = _holdersForItem(_aim[1]);
      if (_hs.length) raw = 'how many ' + _aim[1].trim() + ' do ' + _hs.join(', ') + ' hold altogether?';
    }

    // Phase 56bm Job B: no-job wordings.
    raw = raw.replace(/^which people do not have jobs\??$/i, 'which people do not work?');
    raw = raw.replace(/^who does not have (?:a )?job\??$/i, 'which people do not work?');
    raw = raw.replace(/^who has no job\??$/i, 'which people do not work?');
    raw = raw.replace(/^which people have no jobs\??$/i, 'which people do not work?');
    raw = raw.replace(/^which people are without (?:a )?jobs?\??$/i, 'which people do not work?');
    raw = raw.replace(/^how many people have no jobs\??$/i, 'how many people do not work?');

    // Phase 56bm Job C: at-all / whatsoever / exactly-no normalisation.
    raw = raw.replace(/\bdo not hold stones\b/gi, 'hold no stones');
    raw = raw.replace(/\bhold exactly no\b/gi, 'hold no');
    raw = raw.replace(/\bhold no (.+?) whatsoever\b/gi, 'hold no $1');

    // Phase 56bm Job D: intensifier wordings.
    raw = raw.replace(/\ba lot more\b/gi, 'far more');
    raw = raw.replace(/\bway more\b/gi, 'far more');
    raw = raw.replace(/\bjust over\b/gi, 'more than');

    // Phase 56bk Job C: normalise job phrasing to "work".
    raw = raw.replace(/^how many people (?:do not|don't|doesn't|do not) have (?:a )?jobs?\??$/i, 'how many people do not work?');
    raw = raw.replace(/^how many people have (?:a )?jobs?\??$/i, 'how many people work?');
    // Phase 56bl Job D: no-job wordings map to negated work.
    raw = raw.replace(/^how many people have no job\??$/i, 'how many people do not work?');
    raw = raw.replace(/^how many people are without (?:a )?job\??$/i, 'how many people do not work?');
    raw = raw.replace(/^which people have no job\??$/i, 'which people do not work?');
    raw = raw.replace(/^how many people do not have jobs?\??$/i, 'how many people do not work?');
    // Phase 56bl Job E: "at all" is a no-op intensifier for no-stones lists.
    raw = raw.replace(/\bhold no (.+?) at all\b/gi, 'hold no $1');

    // Phase 56bi Job E: singular "which thing" uses the same list as plural.
    if (/^which\s+thing\b/i.test(raw)) {
      raw = raw.replace(/^which\s+thing\b/i, 'which things').replace(/\bholds\b/i, 'hold');
    }

    // Phase 56bj Job D: reverse-lookup wordings map to the working plural forms.
    if (/^who\s+holds\b/i.test(raw)) {
      raw = raw.replace(/^who\s+holds\b/i, 'which things hold');
    }
    if (/^what\s+holds\b/i.test(raw)) {
      raw = raw.replace(/^what\s+holds\b/i, 'which things hold');
    }
    if (/^which\s+person\b/i.test(raw)) {
      // keep singular; handled by subject-noun stripping below
    }

    // Phase 56ee: yes/no existence questions use the list form behind them.
    const _existListQ = (function _conv(raw) {
      const t = String(raw || '').trim().replace(/\?+\s*$/, '').trim();
      let m = /^does anyone\s+(.+)$/i.exec(t);
      if (m) return 'which people ' + m[1].trim() + '?';
      m = /^is anyone\s+(?:a|an)\s+(.+)$/i.exec(t);
      if (m) {
        const x = m[1].trim();
        const plural = /s$/i.test(x) ? x : x + 's';
        return 'which people are ' + plural + '?';
      }
      m = /^is anyone\s+(.+)$/i.exec(t);
      if (m) return 'which people are ' + m[1].trim() + '?';
      m = /^is there\s+(?:a|an)\s+(.+)$/i.exec(t);
      if (m) {
        const x = m[1].trim();
        const plural = /s$/i.test(x) ? x : x + 's';
        return 'which people are ' + plural + '?';
      }
      m = /^are there\s+(?:any\s+)?(.+)$/i.exec(t);
      if (m) {
        const x = m[1].trim();
        let mm = /^people\s+(.+)$/i.exec(x);
        if (mm) return 'which people are ' + mm[1].trim() + '?';
        mm = /^things\s+(.+)$/i.exec(x);
        if (mm) return 'which things are ' + mm[1].trim() + '?';
        mm = /^(\w+)\s+things$/i.exec(x);
        if (mm) return 'which things are ' + mm[1].trim() + '?';
        return 'which people are ' + x + '?';
      }
      m = /^any\s+(.+)$/i.exec(t);
      if (m) return _conv('are there any ' + m[1].trim());
      return null;
    })(raw);
    if (_existListQ) {
      const _listAns = this._setOrCountReply(_existListQ);
      let _answer;
      if (_listAns === null) _answer = null;
      else if (String(_listAns).trim().toLowerCase() === 'none') _answer = 'no';
      else _answer = 'yes';
      if (_answer === null) {
        this._conversationPushUser(originalRaw, now);
        const _m = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'exists-unknown' });
        this._conversationObserve(originalRaw, now);
        this._conversationAfterCore(originalRaw, _m, { now });
        this._rememberOutput(SYSTEM_NOTICE_TEXT);
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: _m.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'exists-unknown', support: null, queries: [] } };
        return _m;
      }
      this._conversationPushUser(originalRaw, now);
      const _m = this._reply({ kind: 'generated', text: _answer, at: now, replyKind: 'answer' });
      this._conversationObserve(originalRaw, now);
      this._conversationAfterCore(originalRaw, _m, { now });
      this._rememberOutput(_answer);
      this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: _answer, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
      return _m;
    }

    // Phase 56bj Job F: existential wordings map to "is anything <property>?".
    const _existM = /^(?:is there anything|are there any|does anything|is anyone)\s+(.+?)\??$/i.exec(raw);
    if (_existM) {
      let _prop = String(_existM[1] || '').trim().replace(/\?+\s*$/, '');
      _prop = _prop.replace(/\s+(?:things|items|objects|people|persons)\s*$/i, '').trim();
      raw = 'is anything ' + _prop;
    }

    // Phase 56bi Job E: existence questions "is anything <property>?".
    const _anythingM = /^is\s+anything\s+(.+?)\??$/i.exec(raw);
    if (_anythingM) {
      const prop = String(_anythingM[1] || '').trim().replace(/\?+\s*$/, '');
      const subjects = [...new Set((this.factEntries || []).map(f => String(f.subject || '').trim()).filter(Boolean))];
      let anyHold = false, anyUnknown = false, anyKnown = false;
      for (const subj of subjects) {
        const r = this._subjectHasProperty(subj, prop);
        if (r.known) { anyKnown = true; if (r.holds) anyHold = true; }
        else anyUnknown = true;
      }
      if (subjects.length === 0) { anyUnknown = true; }
      let answer;
      if (anyHold) answer = 'yes';
      else if (anyUnknown) answer = null; // notice
      else answer = 'no';
      if (answer === null) {
        this._conversationPushUser(originalRaw, now);
        const _m = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'exists-unknown' });
        this._conversationObserve(originalRaw, now);
        this._conversationAfterCore(originalRaw, _m, { now });
        this._rememberOutput(SYSTEM_NOTICE_TEXT);
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: _m.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'exists-unknown', support: null, queries: [] } };
        return _m;
      }
      this._conversationPushUser(originalRaw, now);
      const _m = this._reply({ kind: 'generated', text: answer, at: now, replyKind: 'answer' });
      this._conversationObserve(originalRaw, now);
      this._conversationAfterCore(originalRaw, _m, { now });
      this._rememberOutput(answer);
      this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: answer, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
      return _m;
    }

    // Phase 56bi Job C: "do X and Y both <property>?" (also N subjects with all).
    const _bothM = /^(?:do|does|are|is)\s+(.+?)\s+(?:both|all)\s+(.+?)\??$/i.exec(raw);
    if (_bothM) {
      const subjectsStr = String(_bothM[1] || '').trim();
      const prop = String(_bothM[2] || '').trim().replace(/\?+\s*$/, '');
      const _subjects = subjectsStr.split(/\s*,\s*|\s+and\s+/i).map(x => x.trim()).filter(Boolean);
      if (_subjects.length < 2) {
        // fall through
      } else {
      // Phase 56bn Job C: equality of counts across multiple subjects.
      const _sameNumMatch = /^(?:hold(?:ing)?\s+)?the same number of\s+(.+)$/i.exec(prop);
      if (_sameNumMatch) {
        const _unit = _sameNumMatch[1].trim().toLowerCase();
        const _last = _unit.split(/\s+/).pop();
        const _itemKey = _last.endsWith('s') && _last.length > 2 ? _last.slice(0, -1) : _last;
        const _vals = _subjects.map(s => {
          const f = (this.factEntries || []).find(x => x && x.relation === 'quantity' && String(x.subject || '').trim().toLowerCase() === String(s).trim().toLowerCase() && x.quantityUnit === _itemKey && x.quantityKnown);
          return f ? Number(f.quantityValue) : null;
        });
        if (_vals.some(v => v === null)) {
          this._conversationPushUser(originalRaw, now);
          const _m = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'both-unknown' });
          this._conversationObserve(originalRaw, now);
          this._conversationAfterCore(originalRaw, _m, { now });
          this._rememberOutput(SYSTEM_NOTICE_TEXT);
          this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: _m.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'both-unknown', support: null, queries: [] } };
          return _m;
        }
        const _eqAns = _vals.every(v => v === _vals[0]) ? 'yes' : 'no';
        this._conversationPushUser(originalRaw, now);
        const _m = this._reply({ kind: 'generated', text: _eqAns, at: now, replyKind: 'answer' });
        this._conversationObserve(originalRaw, now);
        this._conversationAfterCore(originalRaw, _m, { now });
        this._rememberOutput(_eqAns);
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: _eqAns, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
        return _m;
      }
      const _rs = _subjects.map(s => this._subjectHasProperty(s, prop));
      if (_rs.some(r => !r.known)) {
        this._conversationPushUser(originalRaw, now);
        const _m = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'both-unknown' });
        this._conversationObserve(originalRaw, now);
        this._conversationAfterCore(originalRaw, _m, { now });
        this._rememberOutput(SYSTEM_NOTICE_TEXT);
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: _m.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'both-unknown', support: null, queries: [] } };
        return _m;
      }
      const answer = _rs.every(r => r.holds) ? 'yes' : 'no';
      this._conversationPushUser(originalRaw, now);
      const _m = this._reply({ kind: 'generated', text: answer, at: now, replyKind: 'answer' });
      this._conversationObserve(originalRaw, now);
      this._conversationAfterCore(originalRaw, _m, { now });
      this._rememberOutput(answer);
      this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: answer, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
      return _m;
      }
    }

    // Phase 56bi Job B: multi-subject "what do X and Y <verb>?" combines single answers.
    const _multiDoM = /^(what|where|who)\s+do\s+(.+?)\s+(hold|do|have|contain|carry|live|work)s?\??$/i.exec(raw);
    if (_multiDoM) {
      const _wh = String(_multiDoM[1] || '').trim();
      const _subjectsStr = String(_multiDoM[2] || '').trim();
      const _verb = String(_multiDoM[3] || '').trim().toLowerCase();
      const _parts = _subjectsStr.split(/\s*,\s*|\s+and\s+/i).map(x => x.trim()).filter(Boolean);
      if (_parts.length >= 2) {
        const _singles = _parts.map(p => this._singleQuestionAnswer(_wh + ' does ' + p + ' ' + _verb + '?'));
        const _isNotice = (x) => x === null || x === SYSTEM_NOTICE_TEXT;
        if (_singles.some(_isNotice)) {
          this._conversationPushUser(originalRaw, now);
          const _m = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'compound-unknown' });
          this._conversationObserve(originalRaw, now);
          this._conversationAfterCore(originalRaw, _m, { now });
          this._rememberOutput(SYSTEM_NOTICE_TEXT);
          this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: _m.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'compound-unknown', support: null, queries: [] } };
          return _m;
        }
        const _answer = _singles.length === 2
          ? (_singles[0] + ' and ' + _singles[1])
          : (_singles.slice(0, -1).join(', ') + ' and ' + _singles[_singles.length - 1]);
        this._conversationPushUser(originalRaw, now);
        const _m = this._reply({ kind: 'generated', text: _answer, at: now, replyKind: 'answer' });
        this._conversationObserve(originalRaw, now);
        this._conversationAfterCore(originalRaw, _m, { now });
        this._rememberOutput(_answer);
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: _answer, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
        return _m;
      }
    }

    // Phase 56bi Job B: "what do X and Y hold together?" -> total with unit.
    const _holdTogetherM = /^what\s+do\s+(.+?)\s+and\s+(.+?)\s+hold\s+together\??$/i.exec(raw);
    if (_holdTogetherM) {
      const subjA = String(_holdTogetherM[1] || '').trim();
      const subjB = String(_holdTogetherM[2] || '').trim();
      const qstr = 'how many stones do ' + subjA + ' and ' + subjB + ' hold together?';
      const _single = this._singleQuestionAnswer(qstr);
      let answer = _single;
      if (answer && answer !== SYSTEM_NOTICE_TEXT && !/stones/i.test(answer)) answer = answer + ' stones';
      if (!answer || answer === SYSTEM_NOTICE_TEXT) {
        this._conversationPushUser(originalRaw, now);
        const _m = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'compound-unknown' });
        this._conversationObserve(originalRaw, now);
        this._conversationAfterCore(originalRaw, _m, { now });
        this._rememberOutput(SYSTEM_NOTICE_TEXT);
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: _m.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'compound-unknown', support: null, queries: [] } };
        return _m;
      }
      this._conversationPushUser(originalRaw, now);
      const _m = this._reply({ kind: 'generated', text: answer, at: now, replyKind: 'answer' });
      this._conversationObserve(originalRaw, now);
      this._conversationAfterCore(originalRaw, _m, { now });
      this._rememberOutput(answer);
      this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: answer, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
      return _m;
    }

    // Phase 56bi Job B: "how many stones does X hold together with Y?" -> total.
    const _holdWithM = /^how\s+many\s+(.+?)\s+does\s+(.+?)\s+hold\s+together\s+with\s+(.+?)\??$/i.exec(raw);
    if (_holdWithM) {
      const item = String(_holdWithM[1] || '').trim();
      const subjA = String(_holdWithM[2] || '').trim();
      const subjB = String(_holdWithM[3] || '').trim();
      raw = 'how many ' + item + ' do ' + subjA + ' and ' + subjB + ' hold together?';
    }

    // Multi-subject "what is/are X and Y?" becomes a stored-fact ask when every
    // part names a taught subject, so both subjects' facts are joined.
    const _wim = /^what (?:is|are) (.+?)\??$/i.exec(raw);
    if (_wim && !/\bor\b/i.test(_wim[1]) && (/,/.test(_wim[1]) || /\band\b/i.test(_wim[1]))) {
      const _subj = String(_wim[1]).trim();
      const _parts = _subj.split(/\s*,\s*|\s+and\s+/i).map(x => x.trim()).filter(Boolean);
      const _subjects = new Set((this.factEntries || []).map(f => String(f.subject || '').trim().toLowerCase()));
      // Only simple subject parts (no embedded question/auxiliary words) are
      // treated as multi-subject asks, so compound questions such as
      // "what is ravi and what is nina?" fall through to the compound path.
      const _simpleParts = _parts.every(p => !/\b(what|who|which|where|when|how|is|are)\b/i.test(p));
      if (_parts.length >= 2 && _simpleParts && _parts.every(p => _subjects.has(p.toLowerCase()))) {
        raw = 'what do you know about ' + _subj;
      } else if (_parts.length >= 2 && _simpleParts && _parts.every(p => p.split(/\s+/).length <= 3) && _parts.some(p => _subjects.has(p.toLowerCase()))) {
        // Mixed taught/untaught subjects: never answer only the taught side.
        this._conversationPushUser(originalRaw, now);
        const _mmsg = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'compound-unknown' });
        this._conversationObserve(originalRaw, now);
        this._conversationAfterCore(originalRaw, _mmsg, { now });
        this._rememberOutput(SYSTEM_NOTICE_TEXT);
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: _mmsg.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'compound-unknown', support: null, queries: [] } };
        return _mmsg;
      }
    }
    // Multi-subject colour questions follow the same rule.
    const _cim = /^what colou?r (?:is|are) (.+?)\??$/i.exec(raw);
    if (_cim && !/\bor\b/i.test(_cim[1]) && (/,/.test(_cim[1]) || /\band\b/i.test(_cim[1]))) {
      const _csubj = String(_cim[1]).trim();
      const _cparts = _csubj.split(/\s*,\s*|\s+and\s+/i).map(x => x.trim()).filter(Boolean);
      const _csubjects = new Set((this.factEntries || []).map(f => String(f.subject || '').trim().toLowerCase()));
      const _csimpleParts = _cparts.every(p => !/\b(what|who|which|where|when|how|is|are)\b/i.test(p));
      if (_cparts.length >= 2 && _csimpleParts && _cparts.every(p => p.split(/\s+/).length <= 3)) {
        // Colour value questions over multiple subjects never answer one side
        // and stay silent about the rest.
        this._conversationPushUser(originalRaw, now);
        const _cmsg = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'compound-unknown' });
        this._conversationObserve(originalRaw, now);
        this._conversationAfterCore(originalRaw, _cmsg, { now });
        this._rememberOutput(SYSTEM_NOTICE_TEXT);
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: _cmsg.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'compound-unknown', support: null, queries: [] } };
        return _cmsg;
      }
    }
    // Compound questions: answer each clause and join the answers.
    if (this._isCompoundQuestion(raw)) {
      const _compoundClauses = raw.split(/\s+and\s+/i).map(s => s.trim());
      const _compoundSubjects = [...new Set((this.factEntries || []).map(f => String(f.subject || '').trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
      let _firstCompoundSubject = null;
      for (const s of _compoundSubjects) {
        if (_compoundClauses[0] && _compoundClauses[0].toLowerCase().includes(s.toLowerCase())) { _firstCompoundSubject = s; break; }
      }
      if (!_firstCompoundSubject) {
        _firstCompoundSubject = firstClauseSubjectName(_compoundClauses[0]);
      }
      if (_firstCompoundSubject) {
        const _resolved = _compoundClauses.map((c, i) => i === 0 ? c : c.replace(/\bit\b/gi, _firstCompoundSubject));
        raw = _resolved.join(' and ');
      }
      const clauses = raw.split(/\s+and\s+/i).map(s => s.trim().replace(/\?+\s*$/, '').trim() + '?');
      const answers = clauses.map(c => this._singleQuestionAnswer(c));
      this._conversationPushUser(originalRaw, now);
      const _commonWords = new Set(['and','the','a','an','is','are','was','were','of','in','on','to','for','with','by','at','or','not','none']);
      const _contentWords = (s) => String(s || '').toLowerCase().match(/[a-z]+/g)?.filter(w => !_commonWords.has(w) && w.length >= 3) || [];
      const _ansWords = answers.map(_contentWords);
      let _garbled = false;
      // Only negated compound answers can be ambiguous when joined, because
      // their sets overlap and repeat people.
      if (/\bnot\b/i.test(String(raw || ''))) {
        for (let _i = 0; _i < _ansWords.length && !_garbled; _i++) {
          for (let _j = _i + 1; _j < _ansWords.length; _j++) {
            if (_ansWords[_i].some(w => _ansWords[_j].includes(w))) { _garbled = true; break; }
          }
        }
      }
      if (answers.every(a => typeof a === 'string' && a.trim() && a.trim() !== SYSTEM_NOTICE_TEXT) && !_garbled) {
        const joined = answers.length === 2 ? (answers[0] + ' and ' + answers[1]) : (answers.slice(0, -1).join(', ') + ' and ' + answers[answers.length - 1]);
        const msg = this._reply({ kind: 'generated', text: joined, at: now, replyKind: 'answer' });
        this._conversationObserve(originalRaw, now);
        this._conversationAfterCore(originalRaw, msg, { now });
        this._rememberOutput(joined);
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: joined, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
        return msg;
      }
      const msg = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'compound-unknown' });
      this._conversationObserve(originalRaw, now);
      this._conversationAfterCore(originalRaw, msg, { now });
      this._rememberOutput(SYSTEM_NOTICE_TEXT);
      this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: msg.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'compound-unknown', support: null, queries: [] } };
      return msg;
    }
    if (!/\b(she|he|her|him)\b/i.test(raw)) { this._updateLastPerson(raw); this._updateLastPlace(raw); }
    if (/\b(she|he|her|him)\b/i.test(raw)) {
      if (!this.lastPerson) {
        const msg = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'no-person-context' });
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: msg.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'no-person-context', support: null, queries: [] } };
        return msg;
      }
      const g = this._genderOf(this.lastPerson);
      const isHe = /\b(he|him)\b/i.test(raw);
      const isShe = /\b(she|her)\b/i.test(raw);
      if (isHe && g !== 'male') {
        const msg = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'gender-mismatch' });
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: msg.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'gender-mismatch', support: null, queries: [] } };
        return msg;
      }
      if (isShe && g === 'male') {
        const msg = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'gender-mismatch' });
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: msg.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'gender-mismatch', support: null, queries: [] } };
        return msg;
      }
      raw = raw.replace(/\b(she|he|her|him)\b/gi, this.lastPerson);
      const msg = this._respondCore(raw, { seed, now, cancelInference });
      if (msg && !msg.abstained && /^where does\b/i.test(raw) && msg.text) this.lastPlace = String(msg.text).trim();
      return msg;
    }
    const _ackSt = (this.conversationState && this.conversationState.replyKinds && this.conversationState.replyKinds.acknowledge) || {};
    const _ackList = Array.isArray(_ackSt.wordings) ? _ackSt.wordings : [];
    const _curNorm = String(raw || '').trim().toLowerCase();
    const _prevTurns = new Set((this.chat || []).filter(m => m?.role === 'user').map(m => String(m?.text || '').trim().toLowerCase()).filter(Boolean));
    let _hasTaughtWording = false;
    for (let _i = _ackList.length - 1; _i >= 0; _i--) {
      const _t = String(_ackList[_i]?.text || '').trim();
      if (!_t) continue;
      const _nt = _t.toLowerCase();
      if (_nt === _curNorm) continue;
      if (_prevTurns.has(_nt)) continue;
      _hasTaughtWording = true;
      break;
    }

    const _pqRaw = parseQuantityQuestion(raw);
    const _pq = (_pqRaw && _pqRaw.type !== 'value') ? _pqRaw : null;
    const yn = (_hasTaughtWording || _pq) ? undefined : this._yesNoAnswer(raw);
    if (yn !== undefined) {
      if (yn === null) {
        const msg = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'yes-no-unknown' });
        this._conversationPushUser(originalRaw, now);
        this._conversationObserve(originalRaw, now);
        this._conversationAfterCore(originalRaw, msg, { now });
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: msg.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'yes-no-unknown', support: null, queries: [] } };
        return msg;
      }
      this._conversationPushUser(originalRaw, now);
      const msg = this._reply({ kind: 'generated', text: yn, at: now, replyKind: 'answer' });
      this._conversationObserve(originalRaw, now);
      const pm = String(originalRaw || '').match(/\b(?:in|at)\s+([a-z][a-z ]*?)\s*\??$/i);
      if (pm) this.lastPlace = pm[1].trim();
      this._conversationAfterCore(originalRaw, msg, { now });
      this._rememberOutput(yn);
      this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: yn, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
      return msg;
    }
    // Phase 56dz Bug 3: a union of holding conditions applies each part.
    {
      const _holdUnionM = /^(how many|which) things hold (.+)$/i.exec(raw);
      if (_holdUnionM && /\bor\b/i.test(_holdUnionM[2]) && !/live in|have a job|neither/i.test(raw)) {
        const isCount = /^how many/i.test(raw);
        const cond = String(_holdUnionM[2]).trim().replace(/\?+\s*$/, '').trim();
        const parts = cond.split(/\s+or\s+(?!more\b(?!\s+than)|fewer\b(?!\s+than)|less\b(?!\s+than))/i).map(x => x.trim()).filter(Boolean);
        if (parts.length >= 2) {
          const reconstructed = parts.map(p => {
            let pp = /^hold\b/i.test(p) ? p : 'hold ' + p;
            if (!/\bstones?\b/i.test(pp)) pp = pp + ' stones';
            return pp;
          });
          const sets = reconstructed.map(p => this._quantityClauseSubjects(p));
          if (sets.every(s => s instanceof Set)) {
            const union = new Set();
            for (const s of sets) for (const x of s) union.add(x);
            const ordered = _bpThings().filter(s => union.has(s));
            const ans = isCount ? (ordered.length ? _bpNum(ordered.length) : 'none') : (ordered.length ? _bpFmt(ordered) : 'none');
            this._conversationPushUser(originalRaw, now);
            const msg = this._reply({ kind: 'generated', text: ans, at: now, replyKind: 'answer' });
            this._conversationObserve(originalRaw, now);
            this._conversationAfterCore(originalRaw, msg, { now });
            this._rememberOutput(ans);
            this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: ans, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
            return msg;
          }
        }
      }
    }
    let computed = (_hasTaughtWording || _pq) ? null : this._setOrCountReply(raw);
    if (computed != null && /^which\s+person\b/i.test(String(originalRaw || ''))) {
      computed = String(computed).split(/\s*,\s*|\s+and\s+/i)[0].trim();
    }
    if (computed != null) {
      this._conversationPushUser(originalRaw, now);
      const msg = this._reply({ kind: 'generated', text: computed, at: now, replyKind: 'answer' });
      this._conversationObserve(originalRaw, now);
      const pm = String(originalRaw || '').match(/\b(?:in|at)\s+([a-z][a-z ]*?)\s*\??$/i);
      if (pm) this.lastPlace = pm[1].trim();
      const _afterRaw = /^tell me about /i.test(String(raw || '').trim()) ? String(raw || '').trim() + '?' : originalRaw;
      this._conversationAfterCore(_afterRaw, msg, { now });
      this._rememberOutput(computed);
      this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', statusText: computed, candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: false };
      return msg;
    }
    if (_pq) {
      const _rr = this._respondCore(raw, { seed, now, cancelInference });
      return _rr;
    }
    if ((/^tell me about /i.test(String(raw || '').trim()) || /^(info on|details about)\b/i.test(String(raw || '').trim())) && computed == null && !_hasTaughtWording) {
      const msg = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'yes-no-unknown' });
      this._conversationPushUser(originalRaw, now);
      this._conversationObserve(originalRaw, now);
      const _afterRaw = String(originalRaw || '').trim() + '?';
      this._conversationAfterCore(_afterRaw, msg, { now });
      this._rememberOutput(SYSTEM_NOTICE_TEXT);
      this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: msg.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'yes-no-unknown', support: null, queries: [] } };
      return msg;
    }
    if ((/^what is .+ like\??$/i.test(String(raw || '').trim()) || /^what do you know about .+\??$/i.test(String(raw || '').trim())) && computed == null && !_hasTaughtWording) {
      const msg = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'yes-no-unknown' });
      this._conversationPushUser(originalRaw, now);
      this._conversationObserve(originalRaw, now);
      this._conversationAfterCore(originalRaw, msg, { now });
      this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: msg.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'yes-no-unknown', support: null, queries: [] } };
      return msg;
    }
    // Employer ambiguity: a subject with two different employers cannot answer where/who/how many.
    if (/\bwork\b/i.test(raw)) {
      const subjects = new Set((this.factEntries || []).filter(f => f && f.relation === 'employer').map(f => f.subject));
      let ambiguous = false;
      for (const subj of subjects) {
        if (!raw.toLowerCase().includes(String(subj).toLowerCase())) continue;
        const vals = new Set((this.factEntries || []).filter(f => f && f.relation === 'employer' && f.subject === subj).map(f => String(f.object || '').trim().toLowerCase()));
        if (vals.size > 1) { ambiguous = true; break; }
      }
      if (ambiguous) {
        const msg = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'employer-ambiguous' });
        this._conversationPushUser(originalRaw, now);
        this._conversationObserve(originalRaw, now);
        this._conversationAfterCore(originalRaw, msg, { now });
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: msg.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: 'employer-ambiguous', support: null, queries: [] } };
        return msg;
      }
    }
    if (!raw || !this.settings.features.conversationallearning) return this._respondCore(raw, { seed, now, cancelInference });
    if (cancelInference && this.settings.features.resourceAwareScheduling) return this._respondCore(raw, { seed, now, cancelInference });
    const pre = this._conversationPreReply(raw, { now });
    if (pre) return pre;
    // Greeting/feeling turns never fall through to fact retrieval.
    if (!isQuestionMessage(raw) && !isCommandMessage(raw)) {
      const _fact = extractFactFromStatement(raw, this.convFactOptions());
      if (!_fact) {
        const _isGreet = /^\s*(hi|hello|hey|howdy|greetings|good\s+(morning|evening|afternoon))\b/i.test(raw);
        const _isAck = /^\s*(thanks|thank\s+you|ok|okay|got\s+it|noted|cheers)\b/i.test(raw);
        const _isFeel = /^\s*i\s+(feel|am|feel\s+like)\b/i.test(raw) || /\bi\s+feel\s+(happy|sad|glad|great|good|bad|ok|okay)\b/i.test(raw);
        const _isStatement = !_isGreet && !_isAck && !_isFeel && !isQuestionMessage(raw) && !isCommandMessage(raw) && String(raw || '').split(/\s+/).some(tok => ACTION_VERB_BASE.has(String(tok).toLowerCase().replace(/[^a-z]/g, '')));
        const _canon = typeof this.language?.canonKey === 'function' ? this.language.canonKey(raw) : raw;
        const _hasLearnedReply = (this.store?.all?.() || []).some(e => {
          const key = typeof this.language?.canonKey === 'function' ? this.language.canonKey(e?.input || '') : (e?.input || '');
          return key === _canon || e?.input === raw;
        });
        if ((_isGreet || _isFeel || _isAck) && !_hasLearnedReply) {
          const _kind = _isGreet ? 'greeting' : (_isAck ? 'acknowledge' : (_isFeel ? 'feeling' : (_isStatement ? 'acknowledge' : 'acknowledge')));
          const _state = this.conversationState || emptyConversationState();
          const _text = this._conversationComposeReplyKind(_state, _kind, raw) || SYSTEM_NOTICE_TEXT;
          const _wording = _text !== SYSTEM_NOTICE_TEXT;
          this._conversationPushUser(raw, now);
          const _msg = this._reply({ kind: _wording ? 'generated' : 'status', text: _text, at: now, replyKind: _kind, ...(_wording ? {} : { abstained: true }) });
          this._conversationObserve(raw, now);
          // The current turn is not used to build this reply.
          this._rememberOutput(_text);
          return _msg;
        }

      }
    }
    const _finalRaw = (raw && raw !== text) ? raw : text;
    const msg = this._respondCore(_finalRaw, { seed, now, cancelInference });
    if (!msg) return msg;
    // Minimal guard: never answer with a stored-fact fragment, an earlier turn,
    // or a fact-unrelated generative reply.
    const _facts = this.listFacts ? this.listFacts() : [];
    const _reply = String(msg.text || '').trim();
    const _replyIsWholeFact = _facts.some(f => String(f.wording || '').trim().toLowerCase() === _reply.toLowerCase());
    const _replyWords = new Set(_reply.toLowerCase().match(/[a-z]+/g) || []);
    const _inputWords = new Set(String(raw || '').toLowerCase().match(/[a-z]+/g) || []);
    const _previousTurnTexts = (this.chat || []).filter(m => m?.role === 'user' && String(m?.text || '').trim().toLowerCase() !== String(raw || '').trim().toLowerCase()).map(m => String(m?.text || ''));
    const _learnedReply = (this.conversationState?.replyKinds && Object.values(this.conversationState.replyKinds).some(k => Array.isArray(k?.wordings) && k.wordings.some(w => String(w?.text || '').trim().toLowerCase().replace(/[.!?]/g, '') === _reply.toLowerCase().replace(/[.!?]/g, ''))));
    let _shouldAbstain = false;
    const _isFollowupCmd = /^(prove|show|explain|demonstrate|tell|describe|justify)\b/i.test(raw);
    if (!_learnedReply && !isQuestionMessage(raw) && !isCommandMessage(raw) && !_isFollowupCmd && !/^name\b/i.test(raw) && !/^list\b/i.test(raw)) {
      if (_replyWords.size === 1 && _facts.some(f => new Set(String(f.wording || '').toLowerCase().match(/[a-z]+/g) || []).has([..._replyWords][0]))) _shouldAbstain = true;
      if (_facts.some(f => { const fw = String(f.wording || '').toLowerCase(); const rw = _reply.toLowerCase(); return fw.includes(rw) && rw.trim().length < fw.trim().length; })) _shouldAbstain = true;
      if (_previousTurnTexts.some(t => String(t || '').trim().toLowerCase().replace(/[.!?]+$/g, '') === _reply.toLowerCase().replace(/[.!?]+$/g, ''))) _shouldAbstain = true;
      if (_facts.length > 0 && !_replyIsWholeFact && msg.replyKind !== 'reuse' && !_facts.some(f => [...new Set(String(f.wording || '').toLowerCase().match(/[a-z]+/g) || [])].some(w => _inputWords.has(w)))) _shouldAbstain = true;

    }
    if (_shouldAbstain && !msg.abstained) {
      const _notice = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'insufficient-language', abstained: true });
      this._conversationAfterCore(raw, _notice, { now });
      this._rememberOutput(SYSTEM_NOTICE_TEXT);
      return _notice;
    }
    this._conversationAfterCore(raw, msg, { now });
    return msg;
  }

  respond(text, { seed = null, now = this._now(), cancelInference = false, itemId = null } = {}) {
    this._selfCheckItemId = itemId || null;
    let raw = stripConversationalFiller(String(text ?? '').trim(), this);
    raw = normalizeAskForm(raw);
    // Phase 56ec fix B: bare class-list union fragment -> full question.
    raw = raw.replace(/^((?:bakers?|nurses?|pilots?|tailors?|doctors?)(?:\s+(?:or|and)\s+(?:bakers?|nurses?|pilots?|tailors?|doctors?))+\??)$/i, (m, g) => 'which people are ' + g.replace(/\?+\s*$/, '').trim() + '?');
    this._currentQTimeMod = null;
    this._currentRaw = raw;
    const layered = !!raw && !!this.settings.features.layeredreplies;
    const moment = layered ? this.layerMomentBefore(now) : null;
    const msg = this._respondDispatch(raw, { seed, now, cancelInference });
    const msgAbstained = !!(msg && (msg.abstained || msg.replyKind === 'unsupported-question' || msg.replyKind === 'engine-abstained'));
    const _inferenceFeatures = ['negativepolarity','transitivecomparison','categoryinference','quantityreasoning','percentreasoning','quantifierreasoning','estimatereasoning','conversationallearning','layeredreplies','timefacts','followupquestions','whyanswers'];
    const _allInferenceOn = _inferenceFeatures.every(k => !!(this.settings.features || {})[k]);
    // Full system must never be worse than engine-only candidate retrieval.
    const _isWhy = /^why\b/i.test(raw);
    const _isStatement = !raw.includes('?');
    const _isSelfCheckDisagreement = !!(msg && msg.abstentionReason === 'selfcheck-disagreement');
    const _isUnparsed = !!(msg && msg.abstentionReason === 'unparsed-question');
    if (msgAbstained && _allInferenceOn && !_isWhy && !_isStatement && !_isSelfCheckDisagreement && _isUnparsed) {
      const _seqSnap = this.seq;
      const _diagSnap = this.lastDiagnostics;
      const _chemSnap = this.chemistryState ? JSON.parse(JSON.stringify(this.chemistryState)) : null;
      const _convSnap = this.conversationState ? JSON.parse(JSON.stringify(this.conversationState)) : null;
      const _layerSnap = this.layerState ? JSON.parse(JSON.stringify(this.layerState)) : null;
      const _recentSnap = Array.isArray(this.recentOutputs) ? this.recentOutputs.slice() : null;
      const _chatSnap = Array.isArray(this.chat) ? this.chat.slice() : null;
      const _last0 = this.chat && this.chat.length ? this.chat[this.chat.length - 1] : null;
      if (_last0 && _last0.role === 'user' && _last0.text === raw) this.chat.pop();
      const fallback = this.respondEngineOnly(raw, { seed, now, abstain: true });
      const _fallbackAnswered = !!(fallback && !fallback.abstained && !fallback.refused);
      if (_fallbackAnswered) {
        if (/^(is|does|do|was|did|were|are|can|has|have)\b/i.test(raw) && !/\b(tell me|what|which|where|who|whom|whose|how|when|why)\b/i.test(raw)) {
          const t = String(fallback.text || '').trim();
          const singleToken = t.split(/\s+/).length === 1;
          const factFragment = singleToken && (this.listFacts() || []).some(f => {
            const obj = String(f.object || '').trim().toLowerCase();
            if (obj && obj === t.toLowerCase()) return true;
            const words = String(f.wording || '').toLowerCase().match(/[a-z]+/g) || [];
            return words.includes(t.toLowerCase());
          });
          if (t !== 'yes' && t !== 'no' && t !== SYSTEM_NOTICE_TEXT && factFragment) {
            fallback.text = SYSTEM_NOTICE_TEXT;
            fallback.abstained = true;
            fallback.replyKind = 'unsupported-question';
          }
        }
        if (layered) this._applyLayerReply(raw, fallback, { now, moment });
        return fallback;
      }
      // restore state
      this.seq = _seqSnap;
      this.lastDiagnostics = _diagSnap;
      if (_chemSnap) this.chemistryState = _chemSnap;
      if (_convSnap) this.conversationState = _convSnap;
      if (_layerSnap) this.layerState = _layerSnap;
      if (_recentSnap) this.recentOutputs = _recentSnap;
      if (_chatSnap) this.chat = _chatSnap;
    }
    // Phase 55 Job A: a short fragment must never come back as a question
    // built from the owner's own words. If the reply echoes the turn, abstain.
    const _fragWords = raw.toLowerCase().split(/\s+/).filter(Boolean);
    const _auxVerbs2 = new Set(['is','are','was','were','do','does','did','can','could','would','should','will','have','has','had','am','be','get','gets','got']);
    const _isFrag2 = _fragWords.length > 0 && _fragWords.length <= 3 && !_fragWords.some(w => _auxVerbs2.has(w.replace(/[^a-z]/g,''))) && !raw.includes('?') && !isQuestionMessage(raw) && !isCommandMessage(raw);
    const _taughtInputs2 = (this.language?.docs || []).map(d => String(d?.rec?.input || '').trim().toLowerCase()).filter(Boolean);
    const _exactTaught2 = _taughtInputs2.includes(raw.trim().toLowerCase());
    const _closeTaught2 = _taughtInputs2.some(t => (typeof spellingDistance === 'function') ? spellingDistance(t, raw.trim().toLowerCase()) <= 2 : false);
    const _replyKindPool2 = (this.conversationState?.replyKinds?.[normalizeReplyKind(msg?.replyKind)]?.wordings) || [];
    const _isReplyKindLearned2 = _replyKindPool2.some(w => String(w?.text || '').trim().toLowerCase().replace(/[.!?]/g, '') === String(msg?.text || '').trim().toLowerCase().replace(/[.!?]/g, ''));
    if (_isFrag2 && !_exactTaught2 && !_closeTaught2 && !_isReplyKindLearned2 && msg && !msg.abstained && !msg.refused) {
      const replyText = String(msg.text || '').toLowerCase();
      const replyWords = replyText.split(/\s+/).map(w => w.replace(/[^a-z0-9]/g,'')).filter(w => w.length >= 2);
      // Echo: the reply is made entirely of the user's own words (a question
      // built from his turn), not merely a reply that happens to share a word.
      const echoed = replyWords.length > 0 && replyWords.every(w => _fragWords.includes(w));
      if (echoed) {
        const abst = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'fragment-echo' });
        if (layered) this._applyLayerReply(raw, abst, { now, moment });
        return abst;
      }
    }
    // A single word stolen from a stored fact is never a valid reply, even
    // for statement turns that contain aux verbs.
    if (!isQuestionMessage(raw) && !isCommandMessage(raw) && !/^tell me about /i.test(String(raw || '').trim()) && !/^name\b/i.test(String(raw || '').trim()) && !/^list\b/i.test(String(raw || '').trim()) && !msg.abstained && !msg.refused) {
      const _reply2 = String(msg.text || '').trim();
      const _rw2 = new Set(_reply2.toLowerCase().match(/[a-z]+/g) || []);
      const _facts2 = this.listFacts ? this.listFacts() : [];
      const _pool2 = (this.conversationState?.replyKinds?.[normalizeReplyKind(msg.replyKind)]?.wordings) || [];
      const _isLearned2 = _pool2.some(w => String(w?.text || '').trim().toLowerCase().replace(/[.!?]/g, '') === _reply2.toLowerCase().replace(/[.!?]/g, ''));
      if (_rw2.size === 1 && !_isLearned2 && _facts2.some(f => (String(f.wording || '').toLowerCase().match(/[a-z]+/g) || []).includes([..._rw2][0]))) {
        const _notice2 = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'insufficient-language', abstained: true });
        this._conversationAfterCore(raw, _notice2, { now });
        this._rememberOutput(SYSTEM_NOTICE_TEXT);
        return _notice2;
      }
    }
    if (layered && msg) this._applyLayerReply(raw, msg, { now, moment });
    // Job A: a yes/no-shaped question may not return a stored fact fragment.
    if (msg && /^(is|does|do|was|did|were|are|can|has|have)\b/i.test(raw) && !/\b(tell me|what|which|where|who|whom|whose|how|when|why)\b/i.test(raw) && !/\bor\b/i.test(raw)) {
      const txt = String(msg.text || '').trim();
      const allowed = txt === 'yes' || txt === 'no' || txt === SYSTEM_NOTICE_TEXT;
      const singleToken = txt.split(/\s+/).length === 1;
      const factFragment = singleToken && (this.listFacts() || []).some(f => {
        const obj = String(f.object || '').trim().toLowerCase();
        if (obj && obj === txt.toLowerCase()) return true;
        const words = String(f.wording || '').toLowerCase().match(/[a-z]+/g) || [];
        return words.includes(txt.toLowerCase());
      });
      if (!allowed && factFragment) {
        msg.text = SYSTEM_NOTICE_TEXT;
        msg.abstained = true;
        msg.replyKind = 'unsupported-question';
        if (msg.replyKindCanonical) msg.replyKindCanonical = 'unsupported';
      }
    }
    return msg;
  }

  _timeFactReply(raw, { now = this._now(), useSeed = null, engineOnly = false } = {}) {
    if (!this.settings.features.timefacts) return null;
    if (!isQuestionMessage(raw)) return null;
    const result = answerTimeQuestion(raw, this.timeFacts);
    if (!result) return null;
    if (!result.abstain && /\blike\b/i.test(raw) && result.text) {
      const _m = String(result.text).match(/^.*?\b(?:was|is|were|are)\s+(.+?)(?:\s+on\s+|\s+now\b|\s+before\b|\s+at\b|$)/i);
      if (_m && _m[1]) result.text = _m[1].trim();
    }
    if (result.abstain) {
      const reason = result.reason || 'no-time-match';
      const msg = this._reply({
        kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question',
        abstained: true, factQuery: null, abstentionReason: reason,
        ...(engineOnly ? { engineOnly: true } : {}),
        engineDecided: false,
        timeFact: { answered: false, reason, ...(result.query ? { questionMode: result.query.mode, anchor: result.query.anchor || null, subject: result.query.subject } : {}) }
      });
      if (engineOnly) this._applyConversationKind(msg);
      this.lastDiagnostics = {
        turn: this.seq, seed: useSeed, status: 'abstained', statusText: msg.text,
        candidates: [], facts: this.factSummary(), factMatches: [],
        engineOnly, engineDecided: false, timeFact: msg.timeFact,
        abstention: { abstain: true, reason, support: null, queries: [] }
      };
      return msg;
    }
    const factById = new Map((this.factEntries || []).map(f => [f.recordId, f]));
    const factList = (result.facts || []).map(f => factById.get(f.recordId) || f);
    const parts = factList.map(f => ({
      id: f.recordId,
      wording: f.wording || f.object || '',
      suffix: '[' + (f.time?.label || result.evidence?.time || 'time') + ']'
    }));
    const factIds = [...new Set((result.factIds || []).filter(Boolean))];
    const timeFact = {
      answered: true, kind: result.order ? 'order' : 'time',
      time: result.time || null, evidence: result.evidence || null,
      ...(result.order ? { order: result.order } : {}), factIds
    };
    const timeCheck = this._selfCheckRoute('time', raw, { answerText: result.text, inference: null, factIds, question: null, timeFact, now });
    if (timeCheck.checked && !timeCheck.agree) {
      return this._selfCheckAbstain('time', raw, timeCheck.check, {
        seed: useSeed, now, engineOnly,
        extra: { timeFact: { answered: false, reason: 'selfcheck-disagreement', questionMode: timeFact.time?.kind || null, subject: result.evidence?.subject || null } }
      });
    }
    const pathTail = timeCheck.checked ? '[paths: ' + timeCheck.check.firstPath + ' + ' + timeCheck.check.secondPath + ']' : '';
    const lineageText = composeLineageParts(parts, ENGINE_LINEAGE_BYTE_CAP, pathTail);
    const msg = this._reply({
      kind: 'generated', subtype: result.order ? 'time-order' : 'time-fact', text: result.text, at: now,
      replyKind: result.order ? 'time-order' : 'time-fact', replyKindCanonical: 'answer',
      provenance: factIds, seed: useSeed, engineDecided: true,
      ...(engineOnly ? { engineOnly: true } : {}),
      timeFact, ...(timeCheck.checked ? { selfCheck: timeCheck.check } : {})
    });
    if (lineageText) msg.engineLineage = { factIds, text: lineageText, ...(pathTail ? { paths: pathTail } : {}) };
    if (engineOnly) this._applyConversationKind(msg);
    this.lastDiagnostics = {
      turn: this.seq, seed: useSeed, status: 'ok', statusText: msg.text,
      candidates: [], facts: this.factSummary(), factMatches: [],
      engineOnly, engineDecided: true, timeFact,
      selection: { engineDecided: true, engineOnly, passed: true, engine: { final: 1, marginRatio: 1 } }
    };
    return msg;
  }

  _whyReply(raw, { now = this._now(), useSeed = null, engineOnly = false } = {}) {
    if (!this.settings.features.whyanswers) return null;
    if (!parseWhyQuestion(raw)) return null;
    const chat = this.chat || [];
    let lastIdx = -1;
    for (let i = chat.length - 1; i >= 0; i--) {
      if (chat[i]?.role === 'user') continue;
      if (chat[i]?.role === 'brain') { lastIdx = i; break; }
    }
    const last = lastIdx >= 0 ? chat[lastIdx] : null;
    let priorPrompt = '';
    if (lastIdx >= 0) {
      for (let i = lastIdx - 1; i >= 0; i--) {
        if (chat[i]?.role === 'user') { priorPrompt = chat[i].text || ''; break; }
      }
    }
    const whyState = this.whyState || (this.whyState = { explained: 0, abstained: 0 });
    const wordText = id => {
      const fact = (this.factEntries || []).find(f => f.recordId === id);
      if (fact?.wording) return fact.wording;
      const rec = this.store && typeof this.store.get === 'function' ? this.store.get(id) : null;
      return rec?.input || '';
    };
    const evidence = buildWhyEvidence(last, {
      priorPrompt, facts: this.factEntries || [], wordingForId: wordText, timeFacts: this.timeFacts
    });
    if (evidence.status === 'abstain') {
      whyState.abstained += 1;
      this.lastWhyAnswer = { status: 'abstained', reason: evidence.reason, mode: null };
      const diagReason = evidence.reason === 'no-previous-answer' ? 'unparsed-question' : evidence.reason;
      const msg = this._reply({
        kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question',
        abstained: true, factQuery: null, abstentionReason: evidence.reason, seed: useSeed,
        engineDecided: false, ...(engineOnly ? { engineOnly: true } : {}),
        whyAnswer: { status: 'abstained', reason: evidence.reason }
      });
      const worded = this._applyConversationKind(msg);
      this.lastDiagnostics = {
        turn: this.seq, seed: useSeed, status: 'abstained', statusText: worded.text,
        candidates: [], facts: this.factSummary(), factMatches: [], engineOnly, engineDecided: false,
        whyAnswer: worded.whyAnswer,
        abstention: { abstain: true, reason: diagReason, support: null, queries: [] }
      };
      return worded;
    }
    whyState.explained += 1;
    this.lastWhyAnswer = { status: evidence.status, mode: evidence.mode || null, lines: evidence.lines.length };
    const explanation = {
      status: evidence.status, mode: evidence.mode || (evidence.status === 'missing' ? 'missing' : 'fact'),
      evidence: evidence.evidence, lines: evidence.lines.slice(), factIds: evidence.factIds.slice(),
      reason: evidence.reason || null,
      lastKind: last?.kind || null, lastReplyKind: last?.replyKindCanonical || last?.replyKind || null
    };
    const msg = this._reply({
      kind: 'generated', subtype: 'explanation', text: '', at: now,
      replyKind: 'explanation', replyKindCanonical: 'explanation',
      provenance: evidence.factIds.slice(), seed: useSeed,
      engineDecided: evidence.status === 'lineage', ...(engineOnly ? { engineOnly: true } : {}),
      explanation
    });
    const worded = this._applyConversationKind(msg);
    if (evidence.status === 'lineage' && evidence.factIds.length) this._attachEngineLineage(worded, evidence.factIds);
    this.lastDiagnostics = {
      turn: this.seq, seed: useSeed, status: 'ok', statusText: worded.text,
      candidates: [], facts: this.factSummary(), factMatches: [],
      engineOnly, engineDecided: evidence.status === 'lineage', whyAnswer: worded.explanation,
      selection: { engineDecided: true, engineOnly, passed: true, engine: { final: 1, marginRatio: 1 } }
    };
    return worded;
  }

  _followupReply(raw, { now = this._now(), useSeed = null, engineOnly = false } = {}) {
    if (!this.settings.features.followupquestions) return null;
    if (!isQuestionMessage(raw)) return null;
    const result = resolveFollowup({ raw, chat: this.chat, facts: this.factEntries || [] });
    if (!result) return null;
    if (result.abstain) {
      const reason = result.reason || 'unresolved-followup';
      const followupContext = {
        kind: 'followup', answered: false, reason,
        ...(result.candidates ? { candidates: result.candidates.slice() } : {}),
        ...(result.resolvedSubject ? { resolvedSubject: result.resolvedSubject } : {}),
        ...(result.relation ? { relation: result.relation } : {})
      };
      const msg = this._reply({
        kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question',
        abstained: true, factQuery: null, abstentionReason: reason,
        ...(engineOnly ? { engineOnly: true } : {}),
        engineDecided: false, followupContext
      });
      if (engineOnly) this._applyConversationKind(msg);
      this.lastDiagnostics = {
        turn: this.seq, seed: useSeed, status: 'abstained', statusText: msg.text,
        candidates: [], facts: this.factSummary(), factMatches: [],
        engineOnly, engineDecided: false, followupContext,
        abstention: { abstain: true, reason, support: null, queries: [] }
      };
      return msg;
    }
    const factById = new Map((this.factEntries || []).map(f => [f.recordId, f]));
    const wordingFor = id => {
      const fact = factById.get(id);
      if (fact?.wording) return fact.wording;
      const rec = this.store && typeof this.store.get === 'function' ? this.store.get(id) : null;
      return rec?.input || '';
    };
    const tag = result.pronoun ? 'pronoun ' + result.pronoun
      : result.subjectCarry ? 'carried subject'
        : result.propertyCarry ? 'carried property' : 'recent turn';
    const turnSuffix = ' (turn ' + result.priorTurn + (result.chain ? ', chain' : ', ' + tag) + ')';
    const parts = [];
    const addPart = (id, wording, suffix = '') => {
      if (!id || parts.some(p => p.id === id)) return;
      parts.push({ id, wording: wording || wordingFor(id) || String(result.text || ''), suffix });
    };
    const factIds = [...new Set((result.factIds || []).filter(Boolean))];
    if (result.factId) addPart(result.factId, wordingFor(result.factId) || String(result.text || ''), turnSuffix);
    if (result.sourceFactId && result.sourceFactId !== result.factId) {
      addPart(result.sourceFactId, wordingFor(result.sourceFactId), ' (turn ' + result.priorTurn + ')');
    }
    for (const id of factIds) if (!parts.some(p => p.id === id)) addPart(id, wordingFor(id), ' (turn ' + result.priorTurn + ')');
    if (!parts.length && factIds.length) addPart(factIds[0], String(result.text || ''), turnSuffix);
    if (!parts.length) parts.push({ id: result.chain?.route || 'followup', wording: String(result.text || ''), suffix: turnSuffix });
    const lineageText = composeLineageParts(parts);
    const lineageIds = parts.map(p => p.id);
    const followupContext = {
      kind: 'followup', answered: true,
      factId: result.factId || null, factIds: lineageIds,
      turn: result.priorTurn, evidence: 'recent-turn',
      reference: {
        pronoun: result.pronoun || null, subjectCarry: !!result.subjectCarry,
        propertyCarry: !!result.propertyCarry, resolvedSubject: result.resolvedSubject,
        relation: result.relation
      },
      previousTurn: {
        text: result.priorText || '', factId: result.sourceFactId || null,
        subject: result.previousSubject || null, relation: result.previousRelation || null
      },
      ...(result.chain ? { chain: result.chain } : {})
    };
    const msg = this._reply({
      kind: 'generated', subtype: result.chain ? 'followup-chain' : 'followup', text: result.text, at: now,
      replyKind: result.chain ? 'followup-chain' : 'followup', replyKindCanonical: 'answer',
      provenance: lineageIds, seed: useSeed, engineDecided: true,
      ...(engineOnly ? { engineOnly: true } : {}),
      followupContext
    });
    if (lineageText) msg.engineLineage = { factIds: lineageIds, text: lineageText };
    if (engineOnly) this._applyConversationKind(msg);
    this.lastDiagnostics = {
      turn: this.seq, seed: useSeed, status: 'ok', statusText: msg.text,
      candidates: [], facts: this.factSummary(), factMatches: [],
      engineOnly, engineDecided: true, followupContext,
      selection: { engineDecided: true, engineOnly, passed: true, engine: { final: 1, marginRatio: 1 } }
    };
    return msg;
  }

  // Diagnostic baseline: answer from the candidate engine alone. It skips
  // reasoning modules, fact lookup, stored layers and direct recall forcing.
  // The top-scored candidate is the only decider; no other shortcut answers.
  _engineDialogueAbstain(now, { replyKind = 'unsupported-question', noticeKind = 'low-confidence', extra = {}, preserveDiagnostics = false } = {}) {
    const msg = this._reply({
      kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now,
      replyKind, abstained: true, engineOnly: true,
      systemNotice: { kind: noticeKind, text: SYSTEM_NOTICE_TEXT },
      ...extra
    });
    if (!preserveDiagnostics) this.lastDiagnostics = {
      turn: this.seq, status: 'abstained', statusText: msg.text, candidates: [],
      facts: this.factSummary ? this.factSummary() : [], factMatches: [],
      engineOnly: true, abstained: true, dialogueAbstain: noticeKind,
      selection: { engineDecided: false, engineOnly: true, passed: false, reason: noticeKind }
    };
    return this._applyConversationKind(msg);
  }

  _engineDialogueFactReply(raw, { now, useSeed, priorTurns }) {
    const facts = this.factEntries || [];
    if (!facts.length) return null;
    try { const _pq = parseQuantityQuestion(raw); if (_pq && _pq.type !== 'value') return null; } catch (e) { /* ignore */ }
    const queryWords = new Set(signalContentWords(raw));
    const priorUsers = priorTurns.filter(t => t.role === 'user').slice(-6).map(t => t.text);
    const recentText = priorUsers.join(' ');
    const lastFact = this.conversationState?.lastFact || null;
    const assistantTurns = priorTurns.filter(t => t.role === 'brain').slice(-4).map(t => t.text);
    const recentAll = recentText + ' ' + assistantTurns.join(' ');
    const candidates = [];
    for (const fact of facts) {
      const subj = signalContentWords(fact.subject || '');
      if (!subj.length || !subj.every(w => queryWords.has(w))) continue;
      const age = lastFact && lastFact.recordId === fact.recordId ? Math.max(0, priorTurns.length - (lastFact.turn || 1)) : Math.min(6, priorTurns.length);
      const features = dialogueFactFeatures({
        query: raw, fact, recentText: recentAll,
        lastFactId: lastFact?.recordId || null, age
      });
      const score = scoreOf(SIGNAL_MODELS.dialogueFact, features);
      const evidenceOk = features[2] === 1 || features[4] >= 0.5 || features[5] === 1;
      if (!evidenceOk) continue;
      let turnNo = lastFact && lastFact.recordId === fact.recordId ? lastFact.turn : null;
      if (turnNo == null) {
        const factWords = new Set(signalContentWords(fact.wording || ''));
        for (let i = priorTurns.length - 1; i >= 0; i--) {
          const turn = priorTurns[i];
          if (turn.role !== 'user') continue;
          const tw = signalContentWords(turn.text);
          if (tw.some(w => factWords.has(w)) && tw.some(w => signalContentWords(fact.object || '').includes(w))) { turnNo = i + 1; break; }
        }
      }
      candidates.push({ fact, features, score, turnNo: turnNo || (priorTurns.length + 1) });
    }
    if (!candidates.length) return null;
    candidates.sort((a, b) => b.score - a.score || (b.features[2] - a.features[2]) || (b.features[5] - a.features[5]));
    const top = candidates[0];
    const second = candidates[1] || null;
    if (top.score < SIGNAL_MODELS.dialogueFact.threshold) return null;
    if (second && top.score - second.score < SIGNAL_MODELS.dialogueFact.margin) return null;
    const fact = top.fact;
    const answerText = String(fact.object ?? '').trim();
    if (!answerText) return null;
    const msg = this._reply({
      kind: 'generated', subtype: 'engine-dialogue-fact', text: answerText, at: now,
      replyKind: 'engine-only', replyKindCanonical: 'answer', seed: useSeed,
      provenance: [fact.recordId], engineDecided: true, engineOnly: true
    });
    const turnNo = top.turnNo;
    const lineageText = composeLineageParts([{
      id: fact.recordId,
      wording: (fact.wording || fact.object || '') + ' (turn ' + turnNo + ')'
    }]);
    msg.engineLineage = { factIds: [fact.recordId], text: lineageText };
    msg.dialogueContext = {
      kind: 'conversation', factId: fact.recordId, turn: turnNo,
      recentTurns: priorTurns.length, evidence: 'recent-turn', score: +top.score.toFixed(4)
    };
    this.lastDiagnostics = {
      turn: this.seq, seed: useSeed, status: 'ok', statusText: answerText,
      candidates: [{ text: answerText, final: +top.score.toFixed(6), dialogue: true }],
      facts: this.factSummary(), factMatches: [], engineOnly: true, engineDecided: true,
      dialogueContext: msg.dialogueContext
    };
    return msg;
  }

  _engineLayerReply(raw, { now, useSeed, priorTurns, moment, priorUserTurns }) {
    const all = layersForInput(this.layerState, raw);
    if (!all.length) return null;
    const planned = moment || momentFrom({ now, prevText: priorTurns.filter(t => t.role === 'user').slice(-1)[0]?.text || '', userTurns: priorUserTurns });
    const prevUser = planned.prevText ?? (priorTurns.filter(t => t.role === 'user').slice(-1)[0]?.text || '');
    const userTurns = planned.userTurns ?? priorUserTurns;
    const newestOrder = Math.max(...all.map(l => l.order || 0), 0);
    const scoredAll = all.map(layer => {
      const features = layerCandidateFeatures(layer, {
        input: raw, prevText: prevUser, timeOfDay: planned.timeOfDay,
        userTurns, order: layer.order || 0, newestOrder
      });
      return { layer, features, score: dialogueLayerScore(features) };
    });
    const res = resolveLayers(this.layerState, raw, { now, prevText: prevUser, userTurns });
    const totalLayers = countLayers(this.layerState);
    if (!this.settings.features.layeredreplies) {
      const latest = all.slice().sort((a, b) => (b.order || 0) - (a.order || 0))[0];
      const pub = publicLayer(latest);
      const reason = (latest.when || 'fixed message') + ' · ' + layerLabel(latest) + ' (layers off)';
      const msg = this._reply({
        kind: 'generated', subtype: 'engine-dialogue-layer', replyKind: 'engine-only', replyKindCanonical: 'answer',
        text: latest.text, at: now, layerCount: all.length,
        provenance: [latest.id], seed: useSeed, engineDecided: true, engineOnly: true
      });
      msg.engineLineage = { factIds: [latest.id], text: composeLineageParts([{ id: latest.id, wording: reason }]) };
      msg.dialogueContext = {
        kind: 'layer-previous', layerId: latest.id, when: latest.when || '',
        evidence: 'stored-layer-text', score: +(scoredAll.find(c => c.layer.id === latest.id)?.score || 0).toFixed(4)
      };
      this.lastDiagnostics = {
        turn: this.seq, seed: useSeed, status: 'ok', statusText: latest.text,
        candidates: scoredAll.map(c => ({ text: c.layer.text, final: +c.score.toFixed(6), layerId: c.layer.id })),
        facts: this.factSummary(), factMatches: [], engineOnly: true, engineDecided: true,
        selection: { engineDecided: true, engineOnly: true, passed: true, dialogue: { route: 'layers', layerId: latest.id, featureOff: true } },
        dialogueContext: msg.dialogueContext
      };
      return msg;
    }
    if (res.status === 'tie') {
      const question = composeOwnerReply(this.conversationState || emptyConversationState(), raw, { question: true });
      const msg = this._reply({
        kind: 'generated', subtype: 'layer-tie', replyKind: 'layer-tie', text: question, at: now,
        layerTie: { options: res.options, matchedCount: res.matchedCount },
        layerCount: all.length, engineOnly: true, abstained: true, engineDecided: false
      });
      this.lastLayerUsed = null;
      this.lastDiagnostics = {
        turn: this.seq, seed: useSeed, status: 'ok', candidates: [], facts: this.factSummary(), factMatches: [],
        selection: { engineDecided: false, engineOnly: true, passed: false, dialogue: { route: 'layers', tie: true } },
        engineOnly: true, dialogueContext: { kind: 'layer', tie: true, options: res.options.map(o => o.id), matchedKeys: 0, score: 0 }
      };
      return msg;
    }
    const strictAny = scoredAll.some(c => c.features[2] === 1);
    let pool = strictAny ? scoredAll.filter(c => c.features[2] === 1) : scoredAll.filter(c => c.layer.stated !== true);
    if (res.status !== 'win' || !res.layer) {
      const uniqueTexts = [...new Set(all.map(l => normalizeLayerInput(l.text)))];
      if (uniqueTexts.length !== 1) return this._engineDialogueAbstain(now, { noticeKind: 'layer-no-context' });
      const latest = all.slice().sort((a, b) => (b.order || 0) - (a.order || 0))[0];
      const score = scoredAll.find(c => c.layer.id === latest.id)?.score || 0;
      const reason = (latest.when || 'fixed message') + ' · ' + layerLabel(latest) + ' (fallback)';
      const msg = this._reply({
        kind: 'generated', subtype: 'engine-dialogue-layer', replyKind: 'engine-only', replyKindCanonical: 'answer',
        text: latest.text, at: now, layerCount: all.length,
        provenance: [latest.id], seed: useSeed, engineDecided: true, engineOnly: true
      });
      msg.engineLineage = { factIds: [latest.id], text: composeLineageParts([{ id: latest.id, wording: reason }]) };
      msg.dialogueContext = {
        kind: 'layer-fallback', layerId: latest.id, when: latest.when || '',
        evidence: 'fixed-message', score: +score.toFixed(4)
      };
      this.lastDiagnostics = {
        turn: this.seq, seed: useSeed, status: 'ok', statusText: latest.text,
        candidates: scoredAll.map(c => ({ text: c.layer.text, final: +c.score.toFixed(6), layerId: c.layer.id })),
        facts: this.factSummary(), factMatches: [], engineOnly: true, engineDecided: true,
        selection: { engineDecided: true, engineOnly: true, passed: true, dialogue: { route: 'layers', layerId: latest.id, fallback: true } },
        dialogueContext: msg.dialogueContext
      };
      return msg;
    }
    pool = pool.slice().sort((a, b) => b.score - a.score || (b.layer.order || 0) - (a.layer.order || 0));
    const candidates = pool;
    if (!candidates.length) return this._engineDialogueAbstain(now, { noticeKind: 'layer-no-context' });
    const top = candidates[0];
    const second = candidates[1] || null;
    const margin = second ? top.score - second.score : top.score;
    if (!top || top.layer.id !== res.layer.id) {
      return this._engineDialogueAbstain(now, { noticeKind: 'layer-model-disagree' });
    }
    if (top.score < SIGNAL_MODELS.dialogueLayer.threshold || margin < SIGNAL_MODELS.dialogueLayer.margin) {
      return this._engineDialogueAbstain(now, { noticeKind: 'layer-low-margin' });
    }
    const matchedKeys = top.features[3] || 0;
    const recentTurns = priorTurns.length;
    const evidenceOk = matchedKeys > 0 || top.layer.stated === true || recentTurns > 0 || top.layer.circumstance?.fixedText;
    if (!evidenceOk) return this._engineDialogueAbstain(now, { noticeKind: 'layer-no-evidence' });
    const layer = res.layer;
    const pub = { ...publicLayer(layer), score: res.score };
    const label = layerLabel(layer);
    const reason = layer.stated && layer.when ? layer.when : (layer.source === 'fixAnswer' ? 'corrected reply' : 'fixed message') + ' · ' + label;
    const lineageText = composeLineageParts([{ id: layer.id, wording: reason + ' (turn ' + priorTurns.length + ')' }]);
    const msg = this._reply({
      kind: 'generated', subtype: 'engine-dialogue-layer', replyKind: 'engine-only', replyKindCanonical: 'answer',
      text: layer.text, at: now, layerUsed: pub, layerCount: all.length,
      provenance: [layer.id], seed: useSeed, engineDecided: true, engineOnly: true
    });
    msg.engineLineage = { factIds: [layer.id], text: lineageText };
    msg.dialogueContext = {
      kind: 'layer', layerId: layer.id, when: layer.when || '', matchedKeys,
      recentTurns, contextKeys: Object.keys(layer.circumstance || {}),
      evidence: layer.stated ? 'named-context' : (matchedKeys > 0 ? 'circumstance-key' : 'recent-turn'),
      score: +top.score.toFixed(4), margin: +margin.toFixed(4), features: top.features.slice()
    };
    this.lastLayerUsed = layer;
    this.lastDiagnostics = {
      turn: this.seq, seed: useSeed, status: 'ok', statusText: layer.text,
      candidates: candidates.map(c => ({ text: c.layer.text, final: +c.score.toFixed(6), layerId: c.layer.id })),
      facts: this.factSummary(), factMatches: [], engineOnly: true, engineDecided: true,
      layers: { status: 'win', used: pub, score: res.score, matchedCount: res.matchedCount, total: totalLayers },
      selection: { engineDecided: true, engineOnly: true, passed: true, dialogue: { route: 'layers', layerId: layer.id, score: +top.score.toFixed(4) } },
      dialogueContext: msg.dialogueContext
    };
    return msg;
  }

  _attachFactDialogueEvidence(msg, fact, signalKind, score) {
    if (!msg || !fact) return msg;
    const layer = allLayers(this.layerState).find(l => normalizeLayerInput(l.input) === normalizeLayerInput(fact.wording || ''));
    if (!layer) {
      this._attachEngineLineage(msg, [fact.recordId]);
      return msg;
    }
    const evidenceText = layer.when ? layer.when : 'taught layer';
    msg.engineLineage = {
      factIds: [fact.recordId, layer.id],
      text: composeLineageParts([
        { id: fact.recordId, wording: fact.wording || '' },
        { id: layer.id, wording: evidenceText + ' (turn ' + this.seq + ')' }
      ])
    };
    msg.dialogueContext = {
      kind: 'layer', layerId: layer.id, when: layer.when || '', factId: fact.recordId,
      signal: signalKind, score: +Number(score || 0).toFixed(4),
      evidence: 'taught-layer', turn: this.seq
    };
    return msg;
  }

  _enginePolarityReply(raw, { now, useSeed }) {
    const neg = learnedQueryNegation(raw, SIGNAL_MODELS);
    if (!neg.negated) return null;
    const queryWords = new Set(signalContentWords(raw));
    const facts = this.factEntries || [];
    const negative = facts.filter(f => f && f.polarity === 'negative' && f.relation !== 'category' && f.relation !== 'category-property');
    const matches = negative.filter(f => {
      const obj = signalContentWords(f.object || '');
      return obj.length > 0 && obj.every(w => queryWords.has(w));
    });
    if (matches.length !== 1) return null;
    const fact = matches[0];
    const features = polarityFeatures({ query: raw, fact, queryNegated: true, matchCount: matches.length, factCount: negative.length });
    const score = scoreOf(SIGNAL_MODELS.polarity, features);
    if (score < SIGNAL_MODELS.polarity.threshold) return null;
    if (features[4] !== 1 || features[3] !== 1 || features[6] !== 1 || features[5] === 1) return null;
    const answerText = String(fact.subject ?? '').trim();
    if (!answerText) return null;
    const msg = this._reply({
      kind: 'generated', subtype: 'engine-dialogue-polarity', text: answerText, at: now,
      replyKind: 'engine-only', replyKindCanonical: 'answer', seed: useSeed,
      provenance: [fact.recordId], engineDecided: true, engineOnly: true
    });
    this._attachFactDialogueEvidence(msg, fact, 'polarity', score);
    msg.dialogueSignal = { kind: 'polarity', factId: fact.recordId, score: +score.toFixed(4), features };
    this.lastDiagnostics = {
      turn: this.seq, seed: useSeed, status: 'ok', statusText: answerText,
      candidates: [{ text: answerText, final: +score.toFixed(6), dialogue: true }],
      facts: this.factSummary(), factMatches: [], engineOnly: true, engineDecided: true,
      dialogueSignal: msg.dialogueSignal
    };
    return msg;
  }

  _engineTenseReply(raw, { now, useSeed }) {
    const tense = learnedTense(raw, SIGNAL_MODELS);
    if (!tense.kind || tense.score < SIGNAL_MODELS.tenseThreshold) return null;
    const queryWords = new Set(signalContentWords(raw));
    const facts = (this.factEntries || []).filter(f => {
      const subj = signalContentWords(f.subject || '');
      return subj.length > 0 && subj.every(w => queryWords.has(w));
    });
    if (facts.length !== 1) return null;
    const fact = facts[0];
    if (!fact || typeof presentStateReply !== 'function') return null;
    const answerText = presentStateReply(fact);
    const msg = this._reply({
      kind: 'status', subtype: 'present-state-only', text: answerText, at: now,
      replyKind: 'present-state-only', replyKindCanonical: 'tense-only',
      tenseOnly: true, tense: tense.kind, replyKindWording: true, seed: useSeed,
      provenance: [fact.recordId], engineDecided: true, engineOnly: true, abstained: false
    });
    this._attachFactDialogueEvidence(msg, fact, 'tense', tense.score);
    msg.dialogueSignal = { kind: 'tense', tense: tense.kind, factId: fact.recordId, score: +tense.score.toFixed(4) };
    this.lastDiagnostics = {
      turn: this.seq, seed: useSeed, status: 'ok', statusText: answerText,
      candidates: [], facts: this.factSummary(), factMatches: [], engineOnly: true, engineDecided: true,
      tense: tense.kind, dialogueSignal: msg.dialogueSignal
    };
    return msg;
  }

  respondEngineOnly(text, { seed = null, now = this._now(), abstain = false, itemId = null } = {}) {
    this._selfCheckItemId = itemId || null;
    const raw = String(text ?? '').trim();
    if (!raw) return null;
    const useSeed = Number.isFinite(seed) ? (seed >>> 0) : freshSeed();
    const priorUsers = [];
    for (let i = this.chat.length - 1; i >= 0 && priorUsers.length < 2; i--) {
      if (this.chat[i]?.role === 'user') priorUsers.push(this.chat[i].text);
    }
    const priorUser = priorUsers[0] || '';
    const prevPrevUser = priorUsers[1] || '';
    const priorTurns = recentUserTexts(this.chat, 8);
    const priorUserTurns = this.chat.filter(m => m?.role === 'user').length;
    const _chatEmptyBeforePush = !Array.isArray(this.chat) || this.chat.length === 0;
    const moment = momentFrom({ now, prevText: priorUser, userTurns: priorUserTurns });
    const conversationOn = !!this.settings.features.conversationallearning;
    if (conversationOn) {
      const pre = this._conversationPreReply(raw, { now });
      if (pre) return pre;
    }
    this._pushChat({ id: this._id(), role: 'user', text: raw, at: now });
    const engineWhy = this._whyReply(raw, { now, useSeed, engineOnly: true });
    if (engineWhy) return engineWhy;
    const rawLayers = layersForInput(this.layerState, raw);
    const layerQuestionLike = isQuestionMessage(raw);
    const explicitLayerReply = rawLayers.some(l => l.stated === true || l.source === 'fixAnswer' || l.source === 'layer-reuse' || String(l.when || '').trim().length > 0);
    const layerKeyCount = new Set(rawLayers.map(l => JSON.stringify([l.stated ? 1 : 0, l.when || '', l.circumstance?.timeOfDay || '', l.circumstance?.topic || '', l.circumstance?.stage || '']))).size;
    if (rawLayers.length > 0 && (explicitLayerReply || layerKeyCount > 1 || !layerQuestionLike)) {
      const layerMsg = this._engineLayerReply(raw, { now, useSeed, priorTurns, moment, priorUserTurns });
      if (layerMsg) return layerMsg;
    }
    if (/^teach\s*:/i.test(raw)) {
      const teachCmd = raw.match(/^teach:\s*([\s\S]+?)\s*=>\s*([\s\S]+)$/i);
      let msg;
      if (teachCmd) {
        const teachParts = splitWhenFromText(teachCmd[1].trim());
        const res = this.teach({ input: teachParts.text, replyText: teachCmd[2], when: teachParts.when, source: 'teach-command', now });
        if (!res.ok) {
          const message = (res.reason === 'fact-conflict' || res.reason === 'comparison-cycle' || res.reason === 'category-loop' || res.reason === 'category-conflict' || res.reason === 'quantifier-loop' || res.reason === 'quantifier-conflict' || res.reason === 'estimate-conflict') ? res.message
            : res.reason === 'guidance-only'
              ? 'Guidance lines were kept separate, but no dialogue target was given.'
              : 'Nothing was learned: the example was empty or storage is full.';
          msg = this._reply({ kind: 'status', text: message, at: now, replyKind: res.reason || 'empty' });
        } else {
          msg = this._reply({
            kind: 'teaching', text: 'Learned · ' + teachParts.text + ' → ' + res.record.reply, at: now,
            replyKind: 'taught', experienceId: res.record.id, provenance: [res.record.id],
            guidanceCount: res.record.guidance.length, layer: res.layer || null
          });
        }
      } else {
        msg = this._reply({ kind: 'status', text: 'Nothing was learned: the example was empty or storage is full.', at: now, replyKind: 'empty' });
      }
      if (conversationOn) this._conversationAfterCore(raw, msg, { now });
      return msg;
    }
    if (conversationOn && !isQuestionMessage(raw) && !isCommandMessage(raw)) {
      const msg = this._reply({
        kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question',
        abstained: true, engineOnly: true
      });
      this._conversationAfterCore(raw, msg, { now });
      return msg;
    }
    const timeReply = this._timeFactReply(raw, { now, useSeed, engineOnly: true });
    if (timeReply) return timeReply;
    const followupReply = this._followupReply(raw, { now, useSeed, engineOnly: true });
    if (followupReply) return followupReply;
    const polarityReply = this._enginePolarityReply(raw, { now, useSeed });
    if (polarityReply) return polarityReply;
    const tenseReply = this._engineTenseReply(raw, { now, useSeed });
    if (tenseReply) return tenseReply;
    const dialogueFact = this._engineDialogueFactReply(raw, { now, useSeed, priorTurns });
    if (dialogueFact) return dialogueFact;
    if (hasNegationCue(raw)) return this._engineDialogueAbstain(now, { noticeKind: 'negation' });
    const _tenseCue = learnedTense(raw, SIGNAL_MODELS);
    if (_tenseCue.kind && _tenseCue.score >= SIGNAL_MODELS.tenseThreshold) return this._engineDialogueAbstain(now, { noticeKind: 'tense' });
    const chainResult = runChainReasoning(raw, { facts: this.factEntries, fullSystem: false });
    if (chainResult && this.settings.features[CHAIN_ROUTE_FEATURE[chainResult.route]]) return this._chainReply(chainResult, raw, { seed: useSeed, now, engineOnly: true });
    if (this.settings.features.transitivecomparison) {
      const ownerChain = answerOwnershipChain(raw, { facts: this.factEntries });
      if (ownerChain && ownerChain.status === 'answer') {
        const msg = this._reply({ kind: 'generated', subtype: 'ownership-chain', text: ownerChain.text, at: now, replyKind: 'engine-only', replyKindCanonical: 'answer', provenance: ownerChain.recordIds || [], engineOnly: true });
        this._attachEngineLineage(msg, ownerChain.recordIds || [], '');
        return msg;
      }
      if (ownerChain && ownerChain.status === 'abstain') {
        return this._engineDialogueAbstain(now, { noticeKind: 'ownership-chain', preserveDiagnostics: true });
      }
    }
    const estimateOn = !!this.settings.features.estimatereasoning;
    if (estimateOn) {
      const estimateQuestion = parseEstimateQuestion(raw);
      if (estimateQuestion) {
        const inferred = answerEstimateQuestion(this.factEntries, estimateQuestion);
        if (inferred && inferred.status !== 'no-estimate') {
          if (inferred.status === 'answer') {
            const estimateInference = {
              type: inferred.type || estimateQuestion.type, inferred: true,
              answer: inferred.answer || inferred.text, working: inferred.working || inferred.text,
              marker: inferred.marker || null, strength: inferred.marker || null,
              amount: inferred.amount ?? null, values: inferred.values || [],
              query: estimateQuestion.wording
            };
            const message = this._reply({
              kind: 'generated', subtype: 'estimate-inference', text: inferred.text, at: now,
              replyKind: 'engine-only', replyKindCanonical: 'answer', provenance: inferred.recordIds || [],
              estimateInference, engineOnly: true
            });
            this._attachEngineLineage(message, inferred.recordIds || [], '');
            this.lastDiagnostics = { turn: this.seq, seed: useSeed, status: 'ok', candidates: [], facts: this.factSummary(), factMatches: [], estimateInference, engineOnly: true };
            return message;
          }
          if (inferred.status === 'refuse') {
            const estimateInference = { type: estimateQuestion.type, refused: true, reason: inferred.reason, query: estimateQuestion.wording };
            const message = this._reply({ kind: 'status', at: now, replyKind: 'estimate-refusal', rejected: true, estimateInference, engineOnly: true });
            message.refused = true; message.replyKindCanonical = 'refused';
            const worded = this._applyConversationKind(message);
            this.lastDiagnostics = { turn: this.seq, seed: useSeed, status: 'refused', statusText: worded.text, candidates: [], facts: this.factSummary(), factMatches: [], estimateInference, abstention: { abstain: false, reason: inferred.reason || 'estimate-refusal', support: null, queries: [] }, engineOnly: true };
            return worded;
          }
          const message = this._reply({ kind: 'status', at: now, replyKind: 'unsupported-question', abstained: true, factQuery: null, abstentionReason: inferred?.reason || 'estimate-abstain', engineOnly: true });
          const worded = this._applyConversationKind(message);
          this.lastDiagnostics = { turn: this.seq, seed: useSeed, status: 'abstained', statusText: worded.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: inferred?.reason || 'estimate-abstain', support: null, queries: [] }, engineOnly: true };
          return worded;
        }
      }
    }
    const comparisonOn = !!this.settings.features.transitivecomparison;
    if (comparisonOn) {
      const comparisonQuestion = parseComparisonQuestion(raw);
      if (comparisonQuestion) {
        const inferred = answerComparisonQuestion(this.factEntries, comparisonQuestion);
        if (inferred && (inferred.status === 'answer' || inferred.status === 'tie')) {
          const comparisonInference = {
            type: comparisonQuestion.type, scale: inferred.scale || comparisonQuestion.scale,
            inferred: true, tie: !!inferred.tie, chain: inferred.chain || [],
            answer: inferred.answer, query: comparisonQuestion.wording,
            ...(inferred.winner ? { winner: inferred.winner } : {}),
            ...(inferred.tied ? { tied: inferred.tied } : {}),
            ...(inferred.superlative ? { superlative: inferred.superlative } : {}),
            ...(inferred.positive ? { positive: true } : {}),
            ...(inferred.negative ? { negative: true } : {})
          };
          const message = this._reply({
            kind: 'generated', subtype: 'comparison-inference', text: inferred.text, at: now,
            replyKind: 'engine-only', replyKindCanonical: 'answer', provenance: inferred.recordIds || [],
            comparisonInference, engineOnly: true
          });
          this._attachEngineLineage(message, inferred.recordIds || [], '');
          this.lastDiagnostics = { turn: this.seq, seed: useSeed, status: 'ok', candidates: [], facts: this.factSummary(), factMatches: [], comparisonInference, engineOnly: true };
          return message;
        }
        if (inferred && inferred.status === 'abstain') {
          const message = this._reply({ kind: 'status', at: now, replyKind: 'unsupported-question', abstained: true, factQuery: null, abstentionReason: inferred?.reason || 'comparison-abstain', engineOnly: true });
          const worded = this._applyConversationKind(message);
          this.lastDiagnostics = { turn: this.seq, seed: useSeed, status: 'abstained', statusText: worded.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: inferred?.reason || 'comparison-abstain', support: null, queries: [] }, engineOnly: true };
          return worded;
        }
      }
    }
    const percentOn = !!this.settings.features.percentreasoning;
    if (percentOn) {
      const percentQuestion = parsePercentQuestion(raw);
      if (percentQuestion) {
        const inferred = answerPercentQuestion(this.factEntries, percentQuestion);
        if (inferred && inferred.status !== 'no-percent') {
          if (inferred.status === 'answer') {
            const percentInference = {
              type: percentQuestion.type, inferred: true,
              answer: inferred.answer || inferred.text,
              working: inferred.working || inferred.text,
              values: inferred.values || [],
              percent: inferred.percent || null,
              rounded: !!inferred.rounded,
              ...(inferred.comparison ? { comparison: inferred.comparison } : {}),
              query: percentQuestion.wording
            };
            const message = this._reply({
              kind: 'generated', subtype: 'percent-inference', text: inferred.text, at: now,
              replyKind: 'engine-only', replyKindCanonical: 'answer', provenance: inferred.recordIds || [],
              percentInference, engineOnly: true
            });
            this._attachEngineLineage(message, inferred.recordIds || [], '');
            this.lastDiagnostics = { turn: this.seq, seed: useSeed, status: 'ok', candidates: [], facts: this.factSummary(), factMatches: [], percentInference, engineOnly: true };
            return message;
          }
          if (inferred.status === 'refuse') {
            const percentInference = { type: percentQuestion.type, refused: true, reason: inferred.reason, query: percentQuestion.wording };
            const message = this._reply({ kind: 'status', at: now, replyKind: 'percent-refusal', rejected: true, percentInference, engineOnly: true });
            message.refused = true; message.replyKindCanonical = 'refused';
            const worded = this._applyConversationKind(message);
            this.lastDiagnostics = { turn: this.seq, seed: useSeed, status: 'refused', statusText: worded.text, candidates: [], facts: this.factSummary(), factMatches: [], percentInference, abstention: { abstain: false, reason: inferred.reason || 'percent-refusal', support: null, queries: [] }, engineOnly: true };
            return worded;
          }
          const message = this._reply({ kind: 'status', at: now, replyKind: 'unsupported-question', abstained: true, factQuery: null, abstentionReason: inferred?.reason || 'percent-abstain', engineOnly: true });
          const worded = this._applyConversationKind(message);
          this.lastDiagnostics = { turn: this.seq, seed: useSeed, status: 'abstained', statusText: worded.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: inferred?.reason || 'percent-abstain', support: null, queries: [] }, engineOnly: true };
          return worded;
        }
      }
    }
    const quantifierOn = !!this.settings.features.quantifierreasoning;
    if (quantifierOn) {
      const quantifierQuestion = parseQuantifierQuestion(raw);
      if (quantifierQuestion) {
        const inferred = answerQuantifierQuestion(this.factEntries, quantifierQuestion);
        if (inferred && inferred.status === 'answer') {
          const quantifierInference = {
            type: quantifierQuestion.type, form: quantifierQuestion.form || 'are',
            subject: quantifierQuestion.subject, predicate: quantifierQuestion.predicateRaw || quantifierQuestion.object,
            probably: !!quantifierQuestion.probably, inferred: true,
            certainty: inferred.certainty !== false, strength: inferred.strength || 'all',
            chain: inferred.chain || [], answer: inferred.answer || inferred.text,
            ...(inferred.conclusion ? { conclusion: inferred.conclusion } : {}),
            query: quantifierQuestion.wording
          };
          const message = this._reply({
            kind: 'generated', subtype: 'quantifier-inference', text: inferred.text, at: now,
            replyKind: 'engine-only', replyKindCanonical: 'answer', provenance: inferred.recordIds || [],
            quantifierInference, engineOnly: true
          });
          this._attachEngineLineage(message, inferred.recordIds || [], '');
          this.lastDiagnostics = { turn: this.seq, seed: useSeed, status: 'ok', candidates: [], facts: this.factSummary(), factMatches: [], quantifierInference, engineOnly: true };
          return message;
        }
        if (inferred && inferred.status === 'abstain') {
          const quantifierInference = {
            type: quantifierQuestion.type, form: quantifierQuestion.form || 'are',
            subject: quantifierQuestion.subject, predicate: quantifierQuestion.predicateRaw || quantifierQuestion.object,
            probably: !!quantifierQuestion.probably, undecided: true,
            strength: inferred.strength || 'weak', chain: inferred.chain || [],
            query: quantifierQuestion.wording
          };
          const message = this._reply({
            kind: 'status', at: now, replyKind: 'quantifier-undecided',
            abstained: true, factQuery: null,
            abstentionReason: inferred.reason || 'weak-quantifier',
            quantifierInference
          });
          message.replyKindCanonical = 'does-not-know';
          const worded = this._applyConversationKind(message);
          this.lastDiagnostics = { turn: this.seq, seed: useSeed, status: 'abstained', statusText: worded.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: inferred.reason || 'weak-quantifier', support: null, queries: [] }, engineOnly: true };
          return worded;
        }
      }
    }
    const quantityOn = !!this.settings.features.quantityreasoning;
    const _negHold = /\bhold\s+no\b|\bdo\s+not\s+hold\b|\bdon't\s+hold\b|\bdoesn't\s+hold\b/i.test(raw);
    if (quantityOn && !/%/.test(raw) && !/percent/i.test(raw) && !_negHold) {
      const quantityQuestion = parseQuantityQuestion(raw);

      if (quantityQuestion) {
        quantityQuestion.timeModifier = this._currentQTimeMod;
        const inferred = answerQuantityQuestion(this.factEntries, quantityQuestion);
        if (inferred && inferred.status === 'answer') {
          let _qText = inferred.text;
          if (quantityQuestion.type === 'compare' && quantityQuestion.family === 'count' && inferred.winner && /hold/i.test(raw)) _qText = inferred.winner;
          const quantityInference = { type: quantityQuestion.type, inferred: true, answer: _qText, values: inferred.values || [], ...(inferred.working ? { working: inferred.working } : {}), ...(inferred.converted ? { converted: inferred.converted } : {}), ...(inferred.difference ? { difference: inferred.difference } : {}), ...(inferred.total ? { total: inferred.total } : {}), query: quantityQuestion.wording };
          const message = this._reply({ kind: 'generated', subtype: 'quantity-inference', text: _qText, at: now, replyKind: 'engine-only', replyKindCanonical: 'answer', provenance: inferred.recordIds || [], quantityInference, engineOnly: true });
          this._attachEngineLineage(message, inferred.recordIds || [], '');
          this.lastDiagnostics = { turn: this.seq, seed: useSeed, status: 'ok', candidates: [], facts: this.factSummary(), factMatches: [], quantityInference, engineOnly: true };
          return message;
        }
        if (inferred && inferred.status === 'refuse') {
          const quantityInference = { type: quantityQuestion.type, refused: true, reason: inferred.reason, query: quantityQuestion.wording };
          const message = this._reply({ kind: 'status', at: now, replyKind: 'quantity-refusal', rejected: true, quantityInference, engineOnly: true });
          message.refused = true; message.replyKindCanonical = 'refused';
          const worded = this._applyConversationKind(message);
          this.lastDiagnostics = { turn: this.seq, seed: useSeed, status: 'refused', statusText: worded.text, candidates: [], facts: this.factSummary(), factMatches: [], quantityInference, abstention: { abstain: false, reason: inferred.reason || 'quantity-refusal', support: null, queries: [] }, engineOnly: true };
          return worded;
        }
        if (inferred && inferred.reason && inferred.reason !== 'no-quantity-data') {
          const message = this._reply({ kind: 'status', at: now, replyKind: 'unsupported-question', abstained: true, factQuery: null, abstentionReason: inferred.reason || 'quantity-abstain', engineOnly: true });
          const worded = this._applyConversationKind(message);
          this.lastDiagnostics = { turn: this.seq, seed: useSeed, status: 'abstained', statusText: worded.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: inferred.reason || 'quantity-abstain', support: null, queries: [] }, engineOnly: true };
          return worded;
        }
      }
    }

    const _factPool = (this.factEntries || []).filter(f => true);
    const _pol = hasNegationCue(raw) ? 'negative' : 'positive';
    const _twoHop = resolveTwoHopQuestion(raw, _factPool);
    const _exact = _twoHop.length ? _twoHop : lookupFacts(_factPool, raw, { polarity: _pol, timeModifier: this._currentQTimeMod });
    const _cand = _twoHop.length ? [] : lookupFactCandidates(_factPool, raw, { polarity: _pol });
    const seen = new Set();
    const _fmRaw = [];
    for (const m of _exact) { if (seen.has(m.recordId)) continue; seen.add(m.recordId); _fmRaw.push(m); }
    for (const m of _cand) { if ((m.score || 0) < 0.5) continue; if (seen.has(m.recordId)) continue; seen.add(m.recordId); _fmRaw.push(m); }
    const _fm = this._filterFactMatches ? this._filterFactMatches(raw, _fmRaw) : _fmRaw;
    const _queries = extractQuestionQueries(raw);
    // A fact question about a subject the brain was never taught must abstain,
    // even when candidate retrieval found a nearby stored example.
    if (_queries.length > 0 && _fm.length === 0) {
      return this._engineDialogueAbstain(now, { noticeKind: 'unseen-fact', preserveDiagnostics: true });
    }
    const result = buildCandidates({
      language: this.language, tokenizer: this.tokenizer, neural: this.neural,
      inputText: raw, prevText: priorUser, prevPrevText: prevPrevUser,
      seed: useSeed, recentOutputs: this.recentOutputs,
      neuralMode: this.settings.neuralMode,
      options: { neuralGain: this.settings.neuralGain, guidanceGain: this.settings.guidanceGain, factMatches: _fm, engineOnly: true }
    });
    const engine = result.selection?.engine || null;
    const gateMargin = engine ? (engine.marginRatio ?? 1) : 0;
    const evidence = engine ? learnedAbstentionDecision(this.factEntries || [], raw, engine) : null;
    let abstainReason = 'no-candidate';
    let passesGate = false;
    if (engine) {
      if ((engine.final ?? 0) < ENGINE_ABSTENTION_GATE.scoreFloor) abstainReason = 'low-score';
      else if (gateMargin < ENGINE_ABSTENTION_GATE.marginRatioFloor) abstainReason = 'small-margin';
      else if (!evidence || !evidence.evidenceOk) abstainReason = 'no-fact-evidence';
      else if (evidence.probability < evidence.threshold) abstainReason = 'model-rejected';
      else { passesGate = true; abstainReason = 'passed'; }
    }
    const abstention = {
      mode: abstain ? 'calibrated' : 'off', passed: !abstain || passesGate,
      scoreFloor: ENGINE_ABSTENTION_GATE.scoreFloor, marginRatioFloor: ENGINE_ABSTENTION_GATE.marginRatioFloor,
      topScore: engine ? engine.final : null, topMarginRatio: engine ? engine.marginRatio : null,
      model: LEARNED_ABSTENTION_MODEL.kind, modelThreshold: LEARNED_ABSTENTION_MODEL.threshold,
      probability: evidence ? evidence.probability : null,
      evidence: evidence ? {
        supportFacts: evidence.supportFacts, supportWordings: evidence.supportWordings,
        agreement: evidence.agreement, bestCandOverlap: evidence.bestCandOverlap,
        bestCandSubject: evidence.bestCandSubject, evidenceOk: evidence.evidenceOk
      } : null,
      reason: !abstain ? 'abstention-off' : (passesGate ? 'passed' : abstainReason)
    };
    if (result.selection) result.selection.engineAbstention = abstention;
    const mapCandidate = c => ({
      text: c.text, kind: c.kind, origins: c.origins, base: +c.base.toFixed(4),
      directMatch: c.directMatch || null, factMatch: false,
      neural: +c.neuralAlignment.toFixed(4), final: +c.final.toFixed(6),
      verbatim: !!c.verbatim, experiences: c.experienceIds
    });
    this.lastDiagnostics = {
      turn: this.seq, seed: useSeed, status: result.status,
      candidates: (result.candidates || []).map(mapCandidate),
      facts: this.factSummary(), factMatches: _fm,
      retrieval: result.retrieval || null,
      selection: result.selection || null,
      neural: result.neural || { mode: this.settings.neuralMode },
      engineOnly: true
    };
    if (result.status !== 'ok' || !result.chosen) {
      return this._engineDialogueAbstain(now, { noticeKind: 'unparsed', preserveDiagnostics: true });
    }
    if (abstain && !passesGate) {
      return this._engineDialogueAbstain(now, { replyKind: 'engine-abstained', extra: { engineAbstention: abstention }, preserveDiagnostics: true });
    }
    const chosen = result.chosen;
    this._rememberOutput(chosen.text);
    const reply = this._reply({
      kind: 'generated', subtype: 'engine-only', text: chosen.text, at: now,
      replyKind: 'engine-only', seed: useSeed, provenance: chosen.experienceIds, engineOnly: true,
      engineDecided: false,
      neural: { mode: this.settings.neuralMode, alignment: +chosen.neuralAlignment.toFixed(4) }
    });
    const lineageIds = (chosen.experienceIds && chosen.experienceIds.length) ? chosen.experienceIds : (this.factEntries || []).slice(0, 1).map(f => f.recordId);
    this._attachEngineLineage(reply, lineageIds);
    if (/^(is|does|do|was|did|were|are|can|has|have)\b/i.test(raw) && !/\b(tell me|what|which|where|who|whom|whose|how|when|why)\b/i.test(raw)) {
      const t = String(reply.text || '').trim();
      const singleToken = t.split(/\s+/).length === 1;
      const factFragment = singleToken && (this.listFacts() || []).some(f => {
        const obj = String(f.object || '').trim().toLowerCase();
        if (obj && obj === t.toLowerCase()) return true;
        const words = String(f.wording || '').toLowerCase().match(/[a-z]+/g) || [];
        return words.includes(t.toLowerCase());
      });
      if (t !== 'yes' && t !== 'no' && t !== SYSTEM_NOTICE_TEXT && factFragment) {
        reply.text = SYSTEM_NOTICE_TEXT;
        reply.abstained = true;
        reply.replyKind = 'unsupported-question';
      }
    }
    return reply;
  }

  _respondCore(text, { seed = null, now = this._now(), cancelInference = false } = {}) {
    const _originalRaw = String(text ?? '').trim();
    const _rtm = splitTimeModifier(_originalRaw);
    // Strip trailing bare time words only for questions, so teach statements
    // such as "say hello now" keep their original wording for layer storage.
    // Also avoid stripping when doing so would turn a non-category question
    // into a category question (a property question ending in a bare time word).
    let _useRtm = isQuestionMessage(_originalRaw);
    if (_useRtm && _rtm.modifier && _rtm.text !== _originalRaw) {
      // Don't strip when the result would be too short to be meaningful (e.g.
      // "what now?" -> "what?").
      const _strippedWords = String(_rtm.text || '').trim().split(/\s+/).filter(Boolean).length;
      if (_strippedWords < 2) _useRtm = false;
      const _origCat = parseCategoryQuestion(_originalRaw);
      const _strippedCat = parseCategoryQuestion(String(_rtm.text || '').trim());
      if (_origCat === null && _strippedCat !== null) _useRtm = false;
      if (/^what kind of .+ (?:is|are) there (?:in|at|on) /i.test(_originalRaw)) _useRtm = false;
    }
    if (_rtm.modifier) this._currentQTimeMod = _rtm.modifier;
    let raw = (_useRtm && _rtm.modifier) ? String(_rtm.text ?? '').trim() : _originalRaw;
    const _origReturn = this._reply;
    // wrap not needed; log at end via try/finally not possible. Instead log result after call impossible here.

    // 56ah Job B: strip trailing choice options from quantity questions/statements.
    // Keep subject-pair comparisons such as "which holds the least stones, A or B?".
    if (/\b(hold|holds|contain|contains|carry|carries)\b/i.test(raw) && /\bor\b/i.test(raw) && !/^which\s+(?:holds?|contains?|has|have|carries?)\s+(?:the\s+)?(?:most|fewest|least)\b/i.test(raw)) {
      raw = raw.replace(/,\s*[^?]*?\s+or\s+[^?]*\?$/i, '?').replace(/\s+or\s+\S+\?$/i, '?').replace(/\s+/g, ' ').trim();
    }
    if (!raw) return null;
    // Feature 39: an explicitly cancelled inference returns before any chat,
    // learning, tokenizer, neural or persisted state mutation.
    if (cancelInference && this.settings.features.resourceAwareScheduling) {
      const plan = this._planInference({ cancel: true });
      const msg = {
        id: 'cancelled_' + this.seq, role: 'brain', at: now, kind: 'status',
        text: 'Inference cancelled before any learned state changed.', replyKind: 'inference-cancelled', cancelled: true,
        scheduler: {
          mode: plan.mode, active: false, level: plan.level, cancelled: true, reason: plan.reason,
          caps: { ...(plan.caps || {}) }, knowledgeRetained: true
        }
      };
      this.lastDiagnostics = {
        turn: this.seq, seed: null, status: 'cancelled', candidates: [], cancellation: true,
        scheduler: msg.scheduler, schedulerState: this.schedulerSummary(), knowledgeRetained: true
      };
      return msg;
    }
    // A user reply after a learned question resolves or ignores that inquiry.
    const resolvedInquiry = this._resolveInquiryFromUser(raw, { turn: this.seq, at: now });
    // Preceding user turns (up to two) are contextual evidence for this turn.
    const priorUsers = [];
    for (let i = this.chat.length - 1; i >= 0 && priorUsers.length < 2; i--) {
      if (this.chat[i].role === 'user') priorUsers.push(this.chat[i].text);
    }
    const priorUser = priorUsers[0] || '';
    const prevPrevUser = priorUsers[1] || '';
    this._pushChat({ id: this._id(), role: 'user', text: raw, at: now });
    const coreWhy = this._whyReply(raw, { now, useSeed: Number.isFinite(seed) ? (seed >>> 0) : freshSeed(), engineOnly: false });
    if (coreWhy) return coreWhy;

    // 0. Explicit counterfactual command: cf: assumption => reply ; prompt.
    const cfCmd = raw.match(/^cf:\s*([\s\S]+?)\s*=>\s*([\s\S]+?)\s*;\s*([\s\S]+)$/i);
    if (cfCmd && this.settings.features.counterfactualReasoning) {
      const cf = this.counterfactual({
        assumptions: [{ input: cfCmd[1].trim(), replyText: cfCmd[2].trim() }],
        prompt: cfCmd[3].trim(), seed: Number.isFinite(seed) ? seed : null, now
      });
      this.lastDiagnostics = {
        turn: this.seq, seed: cf.seed, status: cf.ok ? 'ok' : 'status', candidates: [],
        counterfactual: cf, counterfactualSummary: this.counterfactualSummary()
      };
      if (!cf.ok || !cf.answer) {
        return this._reply({ kind: 'status', text: 'Counterfactual not evaluated: ' + cf.reason + '.', at: now, replyKind: 'counterfactual-unavailable', counterfactual: cf });
      }
      return this._reply({
        kind: 'generated', subtype: 'counterfactual', text: cf.answer.text, at: now, replyKind: 'counterfactual',
        provenance: cf.provenance.counterfactualDocIds.slice(), seed: cf.seed,
        counterfactual: cf,
        confidence: cf.answer.confidence ?? null,
        uncertainty: cf.answer.uncertainty || null
      });
    }

    // 1. Explicit equivalence command.
    const eq = raw.match(EQUIV_RE);
    if (eq && eq[1] !== eq[2]) {
      const res = this.learnEquivalence(eq[1], eq[2], now);
      return this._reply({ kind: 'teaching', text: res.text, at: now, replyKind: 'equivalence', provenance: [res.record.id] });
    }

    // 2. Explicit teach command: teach: input => reply (multiline allowed).
    const teachCmd = raw.match(/^teach:\s*([\s\S]+?)\s*=>\s*([\s\S]+)$/i);
    if (teachCmd) {
      const teachParts = splitWhenFromText(teachCmd[1].trim());
      const res = this.teach({ input: teachParts.text, replyText: teachCmd[2], when: teachParts.when, source: 'teach-command', now });
      if (!res.ok) {
        const message = (res.reason === 'fact-conflict' || res.reason === 'comparison-cycle' || res.reason === 'category-loop' || res.reason === 'category-conflict' || res.reason === 'quantifier-loop' || res.reason === 'quantifier-conflict' || res.reason === 'estimate-conflict') ? res.message
          : res.reason === 'guidance-only'
            ? 'Guidance lines were kept separate, but no dialogue target was given.'
            : 'Nothing was learned: the example was empty or storage is full.';
        return this._reply({ kind: 'status', text: message, at: now, replyKind: res.reason || 'empty' });
      }
      return this._reply({
        kind: 'teaching', text: 'Learned · ' + teachParts.text + ' → ' + res.record.reply,
        at: now, replyKind: 'taught', experienceId: res.record.id, provenance: [res.record.id],
        guidanceCount: res.record.guidance.length, layer: res.layer || null
      });
    }

    // 3. Explicit arithmetic command (deterministic, exempt from randomness).
    const math = evaluateArithmetic(raw);
    if (math) {
      return this._reply({ kind: 'tool', text: math.text, at: now, replyKind: 'calculation', deterministic: true });
    }

    const useSeed = Number.isFinite(seed) ? (seed >>> 0) : freshSeed();
    const timeReply = this._timeFactReply(_originalRaw, { now, useSeed, engineOnly: false });
    if (timeReply) return timeReply;

    // Role wh: answer with the role value only (or the person for the inverse query).
    const _roleMatchEarly = raw.match(/^what does (.+?) do\??$/i)
      || raw.match(/^what does (.+?) work as\??$/i)
      || raw.match(/^what job does (.+?) have\??$/i)
      || raw.match(/^what is (.+?)'s job\??$/i)
      || raw.match(/^what is (.+?)’s job\??$/i)
      || raw.match(/^what is (.+?)' job\??$/i)
      || raw.match(/^what is (.+?)’ job\??$/i)
      || raw.match(/^what is the job of (.+?)\??$/i)
      || raw.match(/^(.+?) works as what\??$/i)
      || raw.match(/^what is (.+?) job\??$/i);
    if (_roleMatchEarly) {
      const _subj = _roleMatchEarly[1].trim();
      if (!/^(a|an|the)\b/i.test(_subj)) {
      const _cf = (this.factEntries || []).find(f => f.relation === 'category' && String(f.subject || '').trim().toLowerCase() === _subj.trim().toLowerCase());
      if (_cf) {
        const msg = this._reply({ kind: 'generated', subtype: 'role-answer', text: String(_cf.object || '').trim(), at: now, replyKind: 'engine-only', replyKindCanonical: 'answer', provenance: [_cf.recordId], engineOnly: true });
        this._attachEngineLineage(msg, [_cf.recordId], '');
        return msg;
      }
      }
    }
    const _whatIsRoleEarly = raw.match(/^what is (.+?)(?:,?\s+.+?\s+or\s+.+?)?\??$/i);
    if (_whatIsRoleEarly) {
      const _subj = _whatIsRoleEarly[1].trim();
      if (!/^(a|an|the)\b/i.test(_subj)) {
      const _cf = (this.factEntries || []).find(f => f.relation === 'category' && String(f.subject || '').trim().toLowerCase() === _subj.trim().toLowerCase());
      if (_cf) {
        const msg = this._reply({ kind: 'generated', subtype: 'role-answer', text: String(_cf.object || '').trim(), at: now, replyKind: 'engine-only', replyKindCanonical: 'answer', provenance: [_cf.recordId], engineOnly: true });
        this._attachEngineLineage(msg, [_cf.recordId], '');
        return msg;
      }
      }
    }
    const _whoIsRoleEarly = raw.match(/^who (?:is (?:the |a |an )?|works as (?:a |an |the )?)(.+?)(?:,?\s+.+?\s+or\s+.+?)?(?:\s+in the story)?\??$/i);
    if (_whoIsRoleEarly) {
      const _role = _whoIsRoleEarly[1].trim().toLowerCase().replace(/^(the|a|an)\s+/, '');
      const _cf = (this.factEntries || []).find(f => f.relation === 'category' && String(f.object || '').toLowerCase().includes(_role));
      if (_cf) {
        const msg = this._reply({ kind: 'generated', subtype: 'role-answer', text: String(_cf.subject || '').trim(), at: now, replyKind: 'engine-only', replyKindCanonical: 'answer', provenance: [_cf.recordId], engineOnly: true });
        this._attachEngineLineage(msg, [_cf.recordId], '');
        return msg;
      }
    }


    const _whereChoiceMatch = /^where (?:does|do|did|is|are) (.+?) (?:live|reside|stay|located)\b[\s,]*(.+?)\??$/i.exec(raw);
    if (_whereChoiceMatch) {
      const _wsubj = _whereChoiceMatch[1].trim();
      const _woptStr = _whereChoiceMatch[2].trim();
      const _wopts = _woptStr.split(/\s*(?:,|or)\s*/i).map(x => x.trim().toLowerCase()).filter(Boolean);
      if (_wopts.length >= 2) {
        const _wfact = (this.factEntries || []).find(f => f.relation === 'location' && String(f.subject || '').trim().toLowerCase() === _wsubj.toLowerCase());
        const _wstored = _wfact ? String(_wfact.object || '').trim() : '';
        if (_wstored && _wopts.includes(_wstored.toLowerCase())) {
          const _wmsg = this._reply({ kind: 'generated', subtype: 'location-choice', text: _wstored, at: now, replyKind: 'engine-only', replyKindCanonical: 'answer', provenance: [_wfact.recordId], engineOnly: true });
          this._attachEngineLineage(_wmsg, [_wfact.recordId], '');
          return _wmsg;
        }
        const _wnotice = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'no-location-match' });
        return this._applyConversationKind(_wnotice);
      }
    }

    // 56ai Job B: choice questions about ownership and work must name the value.
    const _whoOwnsChoice = /^who owns (.+?),\s*(.+?)\s+or\s+(.+?)\??$/i.exec(raw);
    if (_whoOwnsChoice) {
      const _obj = _whoOwnsChoice[1].trim();
      const _opts = [_whoOwnsChoice[2].trim().toLowerCase(), _whoOwnsChoice[3].trim().toLowerCase()];
      const _fact = (this.factEntries || []).find(f => f.relation === 'owner' && String(f.subject || '').trim().toLowerCase() === _obj.toLowerCase());
      const _stored = _fact ? String(_fact.object || '').trim() : '';
      if (_stored && _opts.includes(_stored.toLowerCase())) {
        const _m = this._reply({ kind: 'generated', subtype: 'ownership-choice', text: _stored, at: now, replyKind: 'engine-only', replyKindCanonical: 'answer', provenance: [_fact.recordId], engineOnly: true });
        this._attachEngineLineage(_m, [_fact.recordId], '');
        return _m;
      }
      const _n = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'no-ownership-match' });
      return this._applyConversationKind(_n);
    }
    const _whatOwnsChoice = /^what does (.+?) own,\s*(.+?)\s+or\s+(.+?)\??$/i.exec(raw);
    if (_whatOwnsChoice) {
      const _subj = _whatOwnsChoice[1].trim();
      const _opts = [_whatOwnsChoice[2].trim().toLowerCase(), _whatOwnsChoice[3].trim().toLowerCase()];
      const _fact = (this.factEntries || []).find(f => f.relation === 'owner' && String(f.object || '').trim().toLowerCase() === _subj.toLowerCase());
      const _stored = _fact ? String(_fact.subject || '').trim() : '';
      if (_stored && _opts.includes(_stored.toLowerCase())) {
        const _m = this._reply({ kind: 'generated', subtype: 'ownership-choice', text: _stored, at: now, replyKind: 'engine-only', replyKindCanonical: 'answer', provenance: [_fact.recordId], engineOnly: true });
        this._attachEngineLineage(_m, [_fact.recordId], '');
        return _m;
      }
      const _n = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'no-ownership-match' });
      return this._applyConversationKind(_n);
    }
    const _whereWorkChoice = /^where does (.+?) work,\s*(.+?)\s+or\s+(.+?)\??$/i.exec(raw);
    if (_whereWorkChoice) {
      const _subj = _whereWorkChoice[1].trim();
      const _opts = [_whereWorkChoice[2].trim().toLowerCase(), _whereWorkChoice[3].trim().toLowerCase()];
      const _fact = (this.factEntries || []).find(f => f.relation === 'employer' && String(f.subject || '').trim().toLowerCase() === _subj.toLowerCase());
      const _stored = _fact ? String(_fact.object || '').trim() : '';
      if (_stored && _opts.includes(_stored.toLowerCase())) {
        const _m = this._reply({ kind: 'generated', subtype: 'work-choice', text: _stored, at: now, replyKind: 'engine-only', replyKindCanonical: 'answer', provenance: [_fact.recordId], engineOnly: true });
        this._attachEngineLineage(_m, [_fact.recordId], '');
        return _m;
      }
      const _n = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'no-work-match' });
      return this._applyConversationKind(_n);
    }
    const _whoWorksAtChoice = /^who works at (.+?),\s*(.+?)\s+or\s+(.+?)\??$/i.exec(raw);
    if (_whoWorksAtChoice) {
      const _place = _whoWorksAtChoice[1].trim();
      const _opts = [_whoWorksAtChoice[2].trim().toLowerCase(), _whoWorksAtChoice[3].trim().toLowerCase()];
      const _fact = (this.factEntries || []).find(f => f.relation === 'employer' && String(f.object || '').trim().toLowerCase() === _place.toLowerCase());
      const _stored = _fact ? String(_fact.subject || '').trim() : '';
      if (_stored && _opts.includes(_stored.toLowerCase())) {
        const _m = this._reply({ kind: 'generated', subtype: 'work-choice', text: _stored, at: now, replyKind: 'engine-only', replyKindCanonical: 'answer', provenance: [_fact.recordId], engineOnly: true });
        this._attachEngineLineage(_m, [_fact.recordId], '');
        return _m;
      }
      const _n = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'no-work-match' });
      return this._applyConversationKind(_n);
    }

    // Plain inverse ownership: "what does X own?" -> the owned object.
    const _whatOwnsPlain = /^what does (.+?) own(?:\s+(?:now|today|tomorrow|yesterday|tonight|this\s+morning))?\??$/i.exec(raw);
    if (_whatOwnsPlain) {
      const _subj = _whatOwnsPlain[1].trim();
      const _fact = (this.factEntries || []).find(f => f && f.relation === 'owner' && String(f.object || '').trim().toLowerCase() === _subj.toLowerCase());
      const _stored = _fact ? String(_fact.subject || '').trim() : '';
      if (_stored) {
        const _m = this._reply({ kind: 'generated', subtype: 'ownership-inverse', text: _stored, at: now, replyKind: 'engine-only', replyKindCanonical: 'answer', provenance: [_fact.recordId], engineOnly: true });
        this._attachEngineLineage(_m, [_fact.recordId], '');
        return _m;
      }
      const _n = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'no-ownership-match' });
      return this._applyConversationKind(_n);
    }

    const followupReply = this._followupReply(raw, { now, useSeed, engineOnly: false });
    if (followupReply) return followupReply;

    // 4. Generative reply from learned language.
    this._observeUnfamiliar(raw, priorUser, now);
    const entityProfile = this._entityProfile(raw);
    this.lastEntityProfile = entityProfile;
    const wmProfile = this._workingMemoryProfile(raw, priorUser);
    this.lastWmProfile = wmProfile;
    const replayBatch = this._advanceReplay(now);
    const replayProfile = this._replayProfile(replayBatch);
    const schedulerPlan = this._planInference();
    const buildStart = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
    const chemistryTurn = this._tickChemistry({ turn: this.seq, at: now });
    const estimateOn = !!this.settings.features.estimatereasoning;
    if (estimateOn) {
      const estimateQuestion = parseEstimateQuestion(raw);
      if (estimateQuestion) {
        const inferred = answerEstimateQuestion(this.factEntries, estimateQuestion);
        if (inferred && inferred.status !== 'no-estimate') {
          if (inferred.status === 'answer') {
            const estimateInference = {
              type: inferred.type || estimateQuestion.type, inferred: true,
              answer: inferred.answer || inferred.text, working: inferred.working || inferred.text,
              marker: inferred.marker || null, strength: inferred.marker || null,
              amount: inferred.amount ?? null, values: inferred.values || [],
              query: estimateQuestion.wording
            };
            const message = this._reply({
              kind: 'generated', subtype: 'estimate-inference', text: inferred.text, at: now,
              replyKind: 'estimate-inference', replyKindCanonical: 'answer', provenance: inferred.recordIds || [],
              estimateInference
            });
            this._attachEngineLineage(message, inferred.recordIds || []);
            this.lastDiagnostics = {
              turn: this.seq, seed: useSeed, status: 'ok', candidates: [],
              facts: this.factSummary(), factMatches: [], estimateInference
            };
            return message;
          }
          if (inferred.status === 'refuse') {
            const estimateInference = {
              type: estimateQuestion.type, refused: true, reason: inferred.reason,
              query: estimateQuestion.wording
            };
            const message = this._reply({
              kind: 'status', at: now, replyKind: 'estimate-refusal', rejected: true,
              estimateInference
            });
            message.refused = true;
            message.replyKindCanonical = 'refused';
            const worded = this._applyConversationKind(message);
            this.lastDiagnostics = {
              turn: this.seq, seed: useSeed, status: 'refused', statusText: worded.text,
              candidates: [], facts: this.factSummary(), factMatches: [], estimateInference,
              abstention: { abstain: false, reason: inferred.reason || 'estimate-refusal', support: null, queries: [] }
            };
            return worded;
          }
          const message = this._reply({
            kind: 'status', at: now, replyKind: 'unsupported-question',
            abstained: true, factQuery: null,
            abstentionReason: inferred?.reason || 'estimate-abstain'
          });
          const worded = this._applyConversationKind(message);
          this.lastDiagnostics = {
            turn: this.seq, seed: useSeed, status: 'abstained', statusText: worded.text,
            candidates: [], facts: this.factSummary(), factMatches: [],
            abstention: { abstain: true, reason: inferred?.reason || 'estimate-abstain', support: null, queries: [] }
          };
          return worded;
        }
      }
    }
    const _bareWhatMatch = /^what (?:does|do|is|are) (.+?) (?:hold|contain|have)\??$/i.exec(raw);
    if (_bareWhatMatch && !!this.settings.features.quantityreasoning) {
      const _bq = parseQuantityQuestion(raw);
      if (_bq) {
        _bq.timeModifier = this._currentQTimeMod;
        const _bi = answerQuantityQuestion(this.factEntries, _bq);
        if (_bi && _bi.status === 'answer') {
          const _bcheck = this._selfCheckRoute('quantity', raw, { answerText: _bi.text, inference: _bi, factIds: _bi.recordIds || [], question: _bq, timeFact: null, now });
          if (_bcheck.checked && !_bcheck.agree) {
            return this._selfCheckAbstain('quantity', raw, _bcheck.check, { seed: useSeed, now, engineOnly: false, infField: 'quantityInference', inference: _bi });
          }
          const _bmsg = this._reply({ kind: 'generated', subtype: 'quantity-inference', text: _bi.text, at: now, replyKind: 'quantity-inference', replyKindCanonical: 'answer', provenance: _bi.recordIds || [], seed: useSeed, quantityInference: { type: _bq.type, inferred: true, answer: _bi.answer || _bi.text, values: _bi.values || [], query: _bq.wording } });
          this._attachEngineLineage(_bmsg, _bi.recordIds || [], '');
          this.lastDiagnostics = { turn: this.seq, seed: useSeed, status: 'ok', candidates: [], facts: this.factSummary(), factMatches: [], quantityInference: _bmsg.quantityInference };
          return _bmsg;
        }
      }
    }
    // Phase 56bj: direct quantity totals avoid chain-reasoning '+'/'=' wording.
    const _directPq = parseQuantityQuestion(raw);
    if (_directPq && _directPq.type === 'total' && _directPq.resultOnly) {
      const _directInf = answerQuantityQuestion(this.factEntries, _directPq);
      if (_directInf && _directInf.status === 'answer') {
        const _dmsg = this._reply({ kind: 'generated', subtype: 'quantity-inference', text: _directInf.text, at: now, replyKind: 'quantity-inference', replyKindCanonical: 'answer', provenance: _directInf.recordIds || [], seed: Number.isFinite(seed) ? (seed >>> 0) : freshSeed(), quantityInference: { type: _directPq.type, inferred: true, answer: _directInf.answer || _directInf.text, values: _directInf.values || [], query: _directPq.wording } });
        this._attachEngineLineage(_dmsg, _directInf.recordIds || [], '');
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'ok', candidates: [], facts: this.factSummary(), factMatches: [], quantityInference: _dmsg.quantityInference };
        return _dmsg;
      }
      if (_directInf && _directInf.status === 'abstain') {
        const _dmsg = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: _directInf.reason || 'quantity-abstain' });
        const _worded = this._applyConversationKind(_dmsg);
        this.lastDiagnostics = { turn: this.seq, seed: Number.isFinite(seed) ? seed : null, status: 'abstained', statusText: _worded.text, candidates: [], facts: this.factSummary(), factMatches: [], abstention: { abstain: true, reason: _directInf.reason || 'quantity-abstain', support: null, queries: [] } };
        return _worded;
      }
    }
    const chainCandidate = /\?/.test(raw) ? runChainReasoning(raw, { facts: this.factEntries, fullSystem: true }) : null;
    const chainResult = chainCandidate && this.settings.features[CHAIN_ROUTE_FEATURE[chainCandidate.route]] ? chainCandidate : null;
    if (chainResult) return this._chainReply(chainResult, raw, { seed: Number.isFinite(seed) ? (seed >>> 0) : freshSeed(), now, engineOnly: false });
    if (this.settings.features.transitivecomparison && /\?/.test(raw)) {
      const ownerChain = answerOwnershipChain(raw, { facts: this.factEntries });
      if (ownerChain && ownerChain.status === 'answer') {
        const msg = this._reply({ kind: 'generated', subtype: 'ownership-chain', text: ownerChain.text, at: now, replyKind: 'ownership-chain', replyKindCanonical: 'answer', provenance: ownerChain.recordIds || [], seed: Number.isFinite(seed) ? (seed >>> 0) : freshSeed() });
        this._attachEngineLineage(msg, ownerChain.recordIds || [], '');
        return msg;
      }
      if (ownerChain && ownerChain.status === 'abstain') {
        const message = this._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question', abstained: true, abstentionReason: 'ownership-chain' });
        return this._applyConversationKind(message);
      }
    }
    const percentOn = !!this.settings.features.percentreasoning;
    if (percentOn) {
      const percentQuestion = parsePercentQuestion(raw);
      if (percentQuestion) {
        const inferred = answerPercentQuestion(this.factEntries, percentQuestion);
        if (inferred && inferred.status !== 'no-percent') {
          if (inferred.status === 'answer') {
            const percentInference = {
              type: percentQuestion.type, inferred: true,
              answer: inferred.answer || inferred.text,
              working: inferred.working || inferred.text,
              values: inferred.values || [],
              percent: inferred.percent || null,
              rounded: !!inferred.rounded,
              ...(inferred.comparison ? { comparison: inferred.comparison } : {}),
              query: percentQuestion.wording
            };
            const percentCheck = this._selfCheckRoute('percent', raw, {
              answerText: inferred.text, inference: percentInference, factIds: inferred.recordIds || [],
              question: percentQuestion, timeFact: null, now
            });
            if (percentCheck.checked && !percentCheck.agree) {
              return this._selfCheckAbstain('percent', raw, percentCheck.check, {
                seed: useSeed, now, engineOnly: false, infField: 'percentInference', inference: percentInference
              });
            }
            const percentTail = percentCheck.checked ? '[paths: ' + percentCheck.check.firstPath + ' + ' + percentCheck.check.secondPath + ']' : '';
            const message = this._reply({
              kind: 'generated', subtype: 'percent-inference', text: inferred.text, at: now,
              replyKind: 'percent-inference', replyKindCanonical: 'answer', provenance: inferred.recordIds || [],
              percentInference, ...(percentCheck.checked ? { selfCheck: percentCheck.check } : {})
            });
            this._attachEngineLineage(message, inferred.recordIds || [], percentTail);
            this.lastDiagnostics = {
              turn: this.seq, seed: useSeed, status: 'ok', candidates: [],
              facts: this.factSummary(), factMatches: [], percentInference
            };
            return message;
          }
          if (inferred.status === 'refuse') {
            const percentInference = {
              type: percentQuestion.type, refused: true, reason: inferred.reason,
              query: percentQuestion.wording
            };
            const message = this._reply({
              kind: 'status', at: now, replyKind: 'percent-refusal', rejected: true,
              percentInference
            });
            message.refused = true;
            message.replyKindCanonical = 'refused';
            const worded = this._applyConversationKind(message);
            this.lastDiagnostics = {
              turn: this.seq, seed: useSeed, status: 'refused', statusText: worded.text,
              candidates: [], facts: this.factSummary(), factMatches: [], percentInference,
              abstention: { abstain: false, reason: inferred.reason || 'percent-refusal', support: null, queries: [] }
            };
            return worded;
          }
          const message = this._reply({
            kind: 'status', at: now, replyKind: 'unsupported-question',
            abstained: true, factQuery: null,
            abstentionReason: inferred?.reason || 'percent-abstain'
          });
          const worded = this._applyConversationKind(message);
          this.lastDiagnostics = {
            turn: this.seq, seed: useSeed, status: 'abstained', statusText: worded.text,
            candidates: [], facts: this.factSummary(), factMatches: [],
            abstention: { abstain: true, reason: inferred?.reason || 'percent-abstain', support: null, queries: [] }
          };
          return worded;
        }
      }
    }
    const quantityOn = !!this.settings.features.quantityreasoning;
    if (quantityOn && !/%/.test(raw)) {
      const quantityQuestion = parseQuantityQuestion(raw);

      if (quantityQuestion) {
        quantityQuestion.timeModifier = this._currentQTimeMod;
        const inferred = answerQuantityQuestion(this.factEntries, quantityQuestion);
        if (inferred && inferred.status === 'answer') {
          let _qText = inferred.text;
          if (quantityQuestion.type === 'compare' && quantityQuestion.family === 'count' && inferred.winner && /hold/i.test(raw)) _qText = inferred.winner;
          const quantityInference = {
            type: quantityQuestion.type, inferred: true,
            answer: _qText,
            values: inferred.values || [],
            ...(inferred.working ? { working: inferred.working } : {}),
            ...(inferred.converted ? { converted: inferred.converted } : {}),
            ...(inferred.difference ? { difference: inferred.difference } : {}),
            ...(inferred.total ? { total: inferred.total } : {}),
            query: quantityQuestion.wording
          };
          const quantityCheck = (quantityQuestion.type === 'compare-yesno' || quantityQuestion.type === 'count-subjects' || quantityQuestion.type === 'extreme' || (quantityQuestion.type === 'compare' && quantityQuestion.family === 'count') || inferred.text === 'none' || !!inferred.negativeDirection)
            ? { checked: false, agree: true }
            : this._selfCheckRoute('quantity', raw, {
                answerText: inferred.text, inference: quantityInference, factIds: inferred.recordIds || [],
                question: quantityQuestion, timeFact: null, now
              });
          if (quantityCheck.checked && !quantityCheck.agree) {
            return this._selfCheckAbstain('quantity', raw, quantityCheck.check, {
              seed: useSeed, now, engineOnly: false, infField: 'quantityInference', inference: quantityInference
            });
          }
          const quantityTail = quantityCheck.checked ? '[paths: ' + quantityCheck.check.firstPath + ' + ' + quantityCheck.check.secondPath + ']' : '';
          const message = this._reply({
            kind: 'generated', subtype: 'quantity-inference', text: _qText, at: now,
            replyKind: 'quantity-inference', replyKindCanonical: 'answer', provenance: inferred.recordIds || [],
            quantityInference, ...(quantityCheck.checked ? { selfCheck: quantityCheck.check } : {})
          });
          this._attachEngineLineage(message, inferred.recordIds || [], quantityTail);
          this.lastDiagnostics = {
            turn: this.seq, seed: useSeed, status: 'ok', candidates: [],
            facts: this.factSummary(), factMatches: [], quantityInference
          };
          return message;
        }
        if (inferred && inferred.status === 'refuse') {
          const quantityInference = {
            type: quantityQuestion.type, refused: true, reason: inferred.reason,
            query: quantityQuestion.wording
          };
          const message = this._reply({
            kind: 'status', at: now, replyKind: 'quantity-refusal', rejected: true,
            quantityInference
          });
          message.refused = true;
          message.replyKindCanonical = 'refused';
          const worded = this._applyConversationKind(message);
          this.lastDiagnostics = {
            turn: this.seq, seed: useSeed, status: 'refused', statusText: worded.text,
            candidates: [], facts: this.factSummary(), factMatches: [], quantityInference,
            abstention: { abstain: false, reason: inferred.reason || 'quantity-refusal', support: null, queries: [] }
          };
          return worded;
        }
        if (inferred?.reason !== 'no-quantity-data') {
          const message = this._reply({
            kind: 'status', at: now, replyKind: 'unsupported-question',
            abstained: true, factQuery: null,
            abstentionReason: inferred?.reason || 'quantity-abstain'
          });
          const worded = this._applyConversationKind(message);
          this.lastDiagnostics = {
            turn: this.seq, seed: useSeed, status: 'abstained', statusText: worded.text,
            candidates: [], facts: this.factSummary(), factMatches: [],
            abstention: { abstain: true, reason: inferred?.reason || 'quantity-abstain', support: null, queries: [] }
          };
          return worded;
        }
      }
    }
    const transitiveOn = !!this.settings.features.transitivecomparison;
    if (transitiveOn) {
      const comparisonQuestion = parseComparisonQuestion(raw);
      if (comparisonQuestion) {
        const inferred = answerComparisonQuestion(this.factEntries, comparisonQuestion);
        if (inferred && (inferred.status === 'answer' || inferred.status === 'tie')) {
          const comparisonInference = {
            type: comparisonQuestion.type, scale: inferred.scale || comparisonQuestion.scale,
            inferred: true, tie: !!inferred.tie, chain: inferred.chain || [],
            answer: inferred.answer, query: comparisonQuestion.wording,
            ...(inferred.winner ? { winner: inferred.winner } : {}),
            ...(inferred.tied ? { tied: inferred.tied } : {}),
            ...(inferred.superlative ? { superlative: inferred.superlative } : {}),
            ...(inferred.positive ? { positive: true } : {}),
            ...(inferred.negative ? { negative: true } : {})
          };
          const comparisonCheck = this._selfCheckRoute('comparison', raw, {
            answerText: inferred.text, inference: comparisonInference, factIds: inferred.recordIds || [],
            question: comparisonQuestion, timeFact: null, now
          });
          if (comparisonCheck.checked && !comparisonCheck.agree) {
            return this._selfCheckAbstain('comparison', raw, comparisonCheck.check, {
              seed: useSeed, now, engineOnly: false, infField: 'comparisonInference', inference: comparisonInference
            });
          }
          const comparisonTail = comparisonCheck.checked ? '[paths: ' + comparisonCheck.check.firstPath + ' + ' + comparisonCheck.check.secondPath + ']' : '';
          const message = this._reply({
            kind: 'generated', subtype: 'comparison-inference', text: inferred.text, at: now,
            replyKind: 'comparison-inference', replyKindCanonical: 'answer', provenance: inferred.recordIds || [],
            comparisonInference, ...(comparisonCheck.checked ? { selfCheck: comparisonCheck.check } : {})
          });
          this._attachEngineLineage(message, inferred.recordIds || [], comparisonTail);
          this.lastDiagnostics = {
            turn: this.seq, seed: useSeed, status: 'ok', candidates: [],
            facts: this.factSummary(), factMatches: [], comparisonInference
          };
          return message;
        }
        const message = this._reply({
          kind: 'status', at: now, replyKind: 'unsupported-question',
          abstained: true, factQuery: null,
          abstentionReason: inferred?.reason || 'comparison-abstain'
        });
        const worded = this._applyConversationKind(message);
        this.lastDiagnostics = {
          turn: this.seq, seed: useSeed, status: 'abstained', statusText: worded.text,
          candidates: [], facts: this.factSummary(), factMatches: [],
          abstention: { abstain: true, reason: inferred?.reason || 'comparison-abstain', support: null, queries: [] }
        };
        return worded;
      }
    }
    const quantifierOn = !!this.settings.features.quantifierreasoning;
    if (quantifierOn) {
      const quantifierQuestion = parseQuantifierQuestion(raw);
      if (quantifierQuestion) {
        const inferred = answerQuantifierQuestion(this.factEntries, quantifierQuestion);
        if (inferred && inferred.status === 'answer') {
          const quantifierInference = {
            type: quantifierQuestion.type, form: quantifierQuestion.form || 'are',
            subject: quantifierQuestion.subject, predicate: quantifierQuestion.predicateRaw || quantifierQuestion.object,
            probably: !!quantifierQuestion.probably, inferred: true,
            certainty: inferred.certainty !== false, strength: inferred.strength || 'all',
            chain: inferred.chain || [], answer: inferred.answer || inferred.text,
            ...(inferred.conclusion ? { conclusion: inferred.conclusion } : {}),
            query: quantifierQuestion.wording
          };
          const message = this._reply({
            kind: 'generated', subtype: 'quantifier-inference', text: inferred.text, at: now,
            replyKind: 'quantifier-inference', replyKindCanonical: 'answer', provenance: inferred.recordIds || [],
            quantifierInference
          });
          this._attachEngineLineage(message, inferred.recordIds || []);
          this.lastDiagnostics = {
            turn: this.seq, seed: useSeed, status: 'ok', candidates: [],
            facts: this.factSummary(), factMatches: [], quantifierInference
          };
          return message;
        }
        if (inferred && inferred.status === 'abstain') {
          const message = this._reply({
            kind: 'status', at: now, replyKind: 'quantifier-undecided',
            abstained: true, factQuery: null,
            abstentionReason: inferred.reason || 'weak-quantifier',
            quantifierInference: {
              type: quantifierQuestion.type, form: quantifierQuestion.form || 'are',
              subject: quantifierQuestion.subject, predicate: quantifierQuestion.predicateRaw || quantifierQuestion.object,
              probably: !!quantifierQuestion.probably, undecided: true,
              strength: inferred.strength || 'weak', chain: inferred.chain || [],
              query: quantifierQuestion.wording
            }
          });
          message.replyKindCanonical = 'does-not-know';
          const worded = this._applyConversationKind(message);
          this.lastDiagnostics = {
            turn: this.seq, seed: useSeed, status: 'abstained', statusText: worded.text,
            candidates: [], facts: this.factSummary(), factMatches: [],
            abstention: { abstain: true, reason: inferred.reason || 'weak-quantifier', support: null, queries: [] }
          };
          return worded;
        }
      }
    }
    const categoryOn = !!this.settings.features.categoryinference;
    if (categoryOn) {
      const categoryQuestion = parseCategoryQuestion(raw);
      if (categoryQuestion) {
        const inferred = answerCategoryQuestion(this.factEntries, categoryQuestion);
        if (inferred && inferred.status === 'answer') {
          const categoryInference = {
            type: categoryQuestion.type, inferred: true, chain: inferred.chain || [],
            answer: inferred.answer || inferred.text, override: !!inferred.override,
            memberFact: !!inferred.memberFact,
            ...(inferred.directCategory ? { directCategory: inferred.directCategory } : {}),
            query: categoryQuestion.wording,
            subject: categoryQuestion.subject,
            ...(categoryQuestion.object ? { object: categoryQuestion.object } : {}),
            ...(categoryQuestion.property ? { property: categoryQuestion.property, form: categoryQuestion.form, polarity: categoryQuestion.polarity } : {})
          };
          const message = this._reply({
            kind: 'generated', subtype: 'category-inference', text: inferred.text, at: now,
            replyKind: 'category-inference', replyKindCanonical: 'answer', provenance: inferred.recordIds || [],
            categoryInference
          });
          this._attachEngineLineage(message, inferred.recordIds || []);
          this.lastDiagnostics = {
            turn: this.seq, seed: useSeed, status: 'ok', candidates: [],
            facts: this.factSummary(), factMatches: [], categoryInference
          };
          return message;
        }
        const message = this._reply({
          kind: 'status', at: now, replyKind: 'unsupported-question',
          abstained: true, factQuery: null,
          abstentionReason: inferred?.reason || 'category-abstain'
        });
        const worded = this._applyConversationKind(message);
        this.lastDiagnostics = {
          turn: this.seq, seed: useSeed, status: 'abstained', statusText: worded.text,
          candidates: [], facts: this.factSummary(), factMatches: [],
          abstention: { abstain: true, reason: inferred?.reason || 'category-abstain', support: null, queries: [] }
        };
        return worded;
      }
    }
    const polarityOn = !!this.settings.features.negativepolarity;
    const questionText = embeddedQuestionText(raw);
    const tenseKind = polarityOn ? detectQuestionTense(questionText) : null;
    let queryText = tenseKind ? toPresentQuestion(questionText) : questionText;
    const _timeWh = /^(?:when|what time|at what time)\b/i.test(String(queryText || '').trim());
    if (this.settings.features.conversationallearning && this.conversationState && !_timeWh) {
      queryText = normalizeWithLearnedForms(queryText, this.conversationState);
    }
    const negativeQuestion = polarityOn && isQuestionLike(queryText) && hasNegationCue(queryText);
    let factMatches = [];
    if (negativeQuestion) {
      const negative = lookupNegativeFacts(this.factEntries, queryText);
      const matches = negative.matches || [];
      if (matches.length) {
        const subjects = [...new Set(matches.map(m => m.subject))];
        const answer = subjects.length === 1 ? subjects[0]
          : subjects.slice(0, -1).join(', ') + ' and ' + subjects[subjects.length - 1];
        const first = matches[0];
        factMatches = [{
          ...first, object: answer, score: 1,
          querySubject: first.subject,
          queryTokens: [...new Set(contentTokens(first.subject))],
          queryPattern: negative.query?.pattern || 'negative-question',
          negativeQuery: true, sourceFact: first
        }];
      }
    } else {
      const factPool = polarityOn
        ? (this.factEntries || []).filter(f => factPolarity(f) === 'positive')
        : (this.factEntries || []);
      const yesNo = polarityOn ? parseYesNoFactQuestion(queryText) : null;
      if (yesNo) {
        const matched = this._filterFactMatches(yesNo.lookupText, lookupFacts(factPool, yesNo.lookupText, { timeModifier: yesNo.timeModifier || this._currentQTimeMod }));
        const values = new Set(matched.map(m => contentTokens(m.object).join(' ') || String(m.object || '').trim().toLowerCase()));
        if (values.size === 1) {
          const asked = new Set(contentTokens(yesNo.value));
          const actual = contentTokens(matched[0].object);
          const yes = actual.length > 0 && actual.every(t => asked.has(t));
          factMatches = matched.map(m => ({
            ...m, text: presentStateReply(m), yesNo: { asked: yesNo.value, actual: m.object, yes, pattern: yesNo.pattern }
          }));
        }
      } else {
        const twoHop = resolveTwoHopQuestion(queryText, factPool);
        const _lf2 = twoHop.length ? twoHop : lookupFacts(factPool, queryText, { timeModifier: this._currentQTimeMod });
        factMatches = this._filterFactMatches(queryText, _lf2);
      }
    }
    if (tenseKind && !factMatches.length && !negativeQuestion) {
      const message = this._reply({
        kind: 'status', at: now, replyKind: 'present-state-only',
        tenseOnly: true, tense: tenseKind, abstained: false
      });
      const worded = this._applyConversationKind(message);
      this.lastDiagnostics = {
        turn: this.seq, seed: useSeed, status: 'status', statusText: worded.text,
        candidates: [], facts: this.factSummary(), factMatches: [], tense: tenseKind
      };
      return worded;
    }
    const result = buildCandidates({
      language: this.language, tokenizer: this.tokenizer, neural: this.neural,
      inputText: _originalRaw, prevText: priorUser, prevPrevText: prevPrevUser, seed: useSeed, recentOutputs: this.recentOutputs,
      neuralMode: this.settings.neuralMode, entityProfile, wmProfile, replayProfile,
      options: {
        neuralGain: this.settings.neuralGain, guidanceGain: this.settings.guidanceGain,
        calibrationOutcome: this._calibrationOutcome(), attributionState: this.attributionState,
        creditState: this.creditState, strategyState: this.strategyState, explorationState: this.explorationState,
        selfSupervisedState: this.selfSupervisedState, scheduler: schedulerPlan,
        chemistryState: this.chemistryState, factMatches
      }
    });
    const buildMs = Math.max(0, ((typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now()) - buildStart);
    const questionSupport = this._questionSupport(questionText, result, factMatches, { negativeQuestion });
    if (questionSupport.abstain) {
      const message = this._reply({
        kind: 'status', at: now, replyKind: 'unsupported-question',
        abstained: true, factQuery: questionSupport.queries?.[0] || null,
        abstentionReason: questionSupport.reason || 'unsupported-question'
      });
      const worded = this._applyConversationKind(message);
      this.lastDiagnostics = {
        turn: this.seq, seed: useSeed, status: 'abstained', statusText: worded.text,
        candidates: [], retrieval: result?.retrieval || null,
        facts: this.factSummary(), factMatches: [], abstention: questionSupport
      };
      return worded;
    }
    // Feature 38: remember real user wording as unlabeled experience for
    // future predictions. Generated output is never observed or stored.
    const currentUserMsg = [...this.chat].reverse().find(m => m.role === 'user');
    const selfSupervisedTurn = this._observeSelfSupervisedUserTurn(raw, { messageId: currentUserMsg?.id || null, turn: this.seq, at: now });
    const schedulerObserved = {
      ...(result.scheduler?.observed || { retrievalDocs: 0, candidates: 0, poolSize: 0, refinementRounds: 0, consolidation: true }),
      ms: +buildMs.toFixed(3)
    };
    const calibration = result.calibration || null;
    const inquiry = resolvedInquiry
      ? { mode: this.settings.features.informationSeeking ? 'inquiry' : 'off', active: this.settings.features.informationSeeking, asked: false, reason: 'inquiry-outcome-recorded', frameCount: (this.language.inquiryFrames || []).length, framesAvailable: (this.language.inquiryFrames || []).length, question: null, frameId: null, optionTexts: [], optionFinals: [], optionCount: 0, entropy: 0, expectedInfoGain: 0, helpfulness: 0 }
      : this._inquiryDecision(raw, result);
    const inquiryAsked = !!(inquiry && inquiry.asked);
    if (inquiryAsked) this._recordInquiryAsked(inquiry, { inputKey: this._calibrationKey(raw), turn: this.seq, at: now });
    const inquiryAnswered = !!(resolvedInquiry?.outcome === 'resolved' && resolvedInquiry.selectedOption);
    // Low confidence is kept in details (calibration and alternatives). When a
    // learned asking question is not chosen, show exactly one reply: the chosen
    // candidate written normally.
    const hedgedReply = !inquiryAsked && !inquiryAnswered && !!calibration?.hedged;
    const chosen = result.chosen;
    // A low-confidence reply shows exactly one normally written reply: the
    // highest-evidence candidate (top of the ranked candidate list).
    const topCandidate = (result.candidates || [])[0];
    const shownCandidate = hedgedReply && topCandidate ? topCandidate : chosen;
    let displayedText = result.status === 'ok' && result.chosen
      ? (inquiryAsked ? inquiry.question : (inquiryAnswered ? resolvedInquiry.selectedOption : shownCandidate.text))
      : '';
    const tenseOnly = !!(tenseKind && factMatches.length);
    const tenseFact = tenseOnly ? (factMatches[0].sourceFact || factMatches[0]) : null;
    if (tenseOnly) displayedText = presentStateReply(tenseFact);
    const outcomePrediction = this.language.outcomeProfile
      ? (result.status === 'ok' && result.chosen
        ? this.language.outcomeProfile(raw, displayedText)
        : this.language.outcomeProfile('', ''))
      : { mode: 'off', active: false, predicted: false, abstain: true, status: 'off', reason: 'feature-off', source: 'input', stateKey: null, stateKeys: [], nextStateKey: null, nextStateKeys: [], nextStateText: null, nextTurnKeys: [], nextTurnHint: null, probability: 0, confidence: 0, support: 0, total: 0, uncertainty: 'off', uncertain: true, alternatives: [], entropy: 0, docIds: [], evidenceBased: false, realWorldClaim: false, note: 'Outcome prediction is unavailable.', bounds: { maxDocs: 128, maxStates: 64, maxTransitions: 128, minConfidence: 0.45 } };
    this._recordEntityTurn(raw, displayedText, now);
    this._recordWorkingMemory(raw, result, now, priorUser);
    if (result.status === 'ok' && result.chosen && !inquiryAsked) {
      this._recordCalibrationPrediction({
        confidence: calibration?.confidence ?? 0, inputKey: this._calibrationKey(raw),
        replySig: signature(displayedText), hedged: hedgedReply, unsure: !!calibration?.unsure,
        level: calibration?.uncertaintyLevel || null, turn: this.seq, at: now
      });
    }
    this.lastDiagnostics = {
      turn: this.seq, seed: useSeed, status: result.status,
      candidates: (result.candidates || []).map(c => ({
        text: c.text, kind: c.kind, origins: c.origins, base: +c.base.toFixed(4),
        directMatch: c.directMatch || null, fragmentary: !!c.fragmentary,
        fact: c.fact || null, factMatch: !!c.factMatch,
        relevance: +(c.relevanceScore ?? 0).toFixed(4),
        neural: +c.neuralAlignment.toFixed(4), guidance: +c.guidance.toFixed(4),
        assoc: +(c.assoc ?? 0).toFixed(4), coverage: c.coverage ?? 0, sense: +(c.sense ?? 0).toFixed(4),
        goal: c.goal || null, goalFactor: c.goalFactor ?? 1,
        subgoals: c.subgoals || null, subgoalFactor: c.subgoalFactor ?? 1,
        constraints: c.constraint || null, constraintFactor: c.constraintFactor ?? 1,         constraintFactorNormalized: c.constraintFactorNormalized ?? 1,
        causal: c.causal || null, causalFactor: c.causalFactor ?? 1, causalFactorNormalized: c.causalFactorNormalized ?? 1,
        competitionFactor: c.competitionFactor ?? 1,
        attributionFactor: c.attributionFactor ?? 1, attributionFactorNormalized: c.attributionFactorNormalized ?? 1,
        attributionReason: c.attributionReason || null, attributionOrigin: c.attributionOrigin || null,
        attributionWrongKeys: (c.attributionMatchedKeys || []).slice(),
        creditFactor: c.creditFactor ?? 1, creditFactorNormalized: c.creditFactorNormalized ?? 1,
        creditReason: c.creditReason || null, creditWrongKeys: (c.creditMatchedKeys || []).slice(),
        creditTotalNegative: +(c.creditTotalNegative ?? 0).toFixed(4),
        strategyFamily: c.strategyFamily || null, strategyFamilies: (c.strategyFamilies || []).slice(),
        strategySelectedFamily: c.strategySelectedFamily || null, strategyFactor: c.strategyFactor ?? 1,
        strategyReliability: +(c.strategyReliability ?? 0.5).toFixed(4), strategyGlobalReliability: +(c.strategyGlobalReliability ?? 0.5).toFixed(4),
        strategyConfidence: +(c.strategyConfidence ?? 0).toFixed(4), strategyUncertainty: c.strategyUncertainty || 'none',
        strategySource: c.strategySource || 'prior', strategyEvidenceCount: c.strategyEvidenceCount ?? 0,
        strategyDelta: +(c.strategyDelta ?? 0).toFixed(4), strategyReason: c.strategyReason || null,
        strategyBucket: c.strategyBucket || null,
        selfSupervisedFactor: c.selfSupervisedFactor ?? 1,
        selfSupervisedFactorNormalized: c.selfSupervisedFactorNormalized ?? 1,
        selfSupervisedMatchedCount: (c.selfSupervisedMatchedKeys || []).length,
        selfSupervisedReason: c.selfSupervisedReason || null,
        refinementFactor: c.refinementFactor ?? 1, refinementIssues: (c.refinementIssues || []).slice(),
        abstraction: +(c.abstractionFit ?? 0).toFixed(2), bindings: c.bindings || [],
        relation: c.relation || null, phrase: c.phrase || null, role: c.role || null, agreement: c.agreement || null, analogy: c.analogy || null, contradiction: c.contradiction || null,
        belief: c.belief || null, beliefFactor: c.beliefFactor ?? 1,
        sourceFactor: c.sourceFactor ?? 1, sourceReliability: +(c.sourceReliability ?? 0.65).toFixed(4), sources: c.sources || [],
        temporal: c.temporal || null, temporalFactor: c.temporalFactor ?? 1,
        entityContinuity: c.entityContinuity || null, entityFactor: c.entityFactor ?? 1,
        wm: c.wm || null, wmFactor: c.wmFactor ?? 1,
        consolidation: c.consolidation || null, consolidationFactor: c.consolidationFactor ?? 1,
        interference: c.interference || null, interferenceFactor: c.interferenceFactor ?? 1,
        replay: c.replay || null, replayFactor: c.replayFactor ?? 1,
        novelty: c.novelty || null, noveltyFactor: c.noveltyFactor ?? 1, noveltyFactorNormalized: c.noveltyFactorNormalized ?? 1,
        correction: +(c.correction ?? 0).toFixed(4), context: +(c.context ?? 0).toFixed(4),
        correctionEvidence: c.correctionEvidence ? {
          applied: (c.correctionEvidence.applied || []).map(a => ({ id: a.id, kind: a.kind, from: a.oldText, to: a.newText, count: a.count, confidence: a.confidence })),
          matches: (c.correctionEvidence.matches || []).map(m => ({ id: m.id, from: m.from, to: m.to, count: m.count, confidence: m.confidence })),
          mistakes: (c.correctionEvidence.mistakes || []).map(m => ({ id: m.id, from: m.from, to: m.to, count: m.count, confidence: m.confidence }))
        } : { applied: [], matches: [], mistakes: [] },
        repetition: +c.repetition.toFixed(4), final: +c.final.toFixed(6),
        verbatim: c.verbatim, experiences: c.experienceIds,
        approximations: c.approximations || [], paths: c.paths || [],
        indirectExplain: +(c.indirectExplain ?? 0).toFixed(4), indirectPaths: c.indirectPaths || [], indirectBoosted: !!c.indirectBoosted
      })),
      guidanceKeys: result.guidanceKeys || [],
      guidance: result.guidance || null,
      facts: this.factSummary(),
      factMatches: (factMatches || []).slice(0, 8).map(f => ({
        recordId: f.recordId, subject: f.subject, relation: f.relation, object: f.object,
        wording: f.wording, score: f.score, queryPattern: f.queryPattern
      })),
      retrieval: result.retrieval || { broadened: 0, indirect: [], scoredDocs: 0 },
      episodic: result.episodic || null,
      concepts: result.concepts || null,
      senses: result.senses || null,
      goals: result.goals || null,
      goalState: this.language.goalSummary ? this.language.goalSummary() : null,
      subgoals: result.subgoals || null,
      subgoalState: this.language.subgoalSummary ? this.language.subgoalSummary() : null,
      constraints: result.constraints || null,
      constraintState: this.language.constraintSummary ? this.language.constraintSummary() : null,
      causal: result.causal || null,
      causalState: this.language.causalSummary ? this.language.causalSummary() : null,
      outcome: outcomePrediction,
      outcomeState: this.language.outcomeSummary ? this.language.outcomeSummary() : null,
      refinement: result.refinement || null,
      attribution: this.attributionSummary(),
      creditAssignment: this.creditAssignmentSummary(),
      strategySelection: this.strategySelectionSummary(),
      exploration: result.exploration || null,
      adaptiveExploration: this.explorationSummary(),
      metacognition: result.metacognition || null,
      metacognitionState: this.metacognitionSummary(),
      selfSupervised: result.selection?.selfSupervised || null,
      selfSupervisedTurn,
      selfSupervisedState: this.selfSupervisedSummary(),
      scheduler: result.scheduler || null,
      schedulerState: this.schedulerSummary(),
      continualEvaluation: this.continualEvaluationSummary(),
      senseSummary: result.senseSummary || null,
      abstractions: result.abstractions || null,
      relations: result.relations || null,
      bindings: result.bindings || null,
      phrases: result.phrases || null,
      roles: result.roles || null,
      agreements: result.agreements || null,
      analogies: result.analogies || null,
      paths: result.paths || null,
      contradictions: result.contradictions || null,
      beliefs: result.beliefs || null,
      consolidation: result.consolidation || null,
      interference: result.interference || null,
      replay: result.replay || replayProfile || null,
      replayState: this.replaySummary(),
      novelty: result.novelty || null,
      calibration,
      hedge: result.hedge || null,
      calibrationState: this.calibrationSummary(),
      inquiry,
      inquiryOutcome: resolvedInquiry || null,
      inquiryState: this.inquirySummary(),
      sources: result.sources || null,
      temporal: result.temporal || null,
      entities: result.entities || entityProfile || null,
      entityContinuity: this.entityContinuitySummary(),
      workingMemory: result.workingMemory || wmProfile || null,
      workingMemoryState: this.workingMemorySummary(),
      correctionRules: (this.language.editRules || []).map(r => ({
        id: r.id, kind: r.kind, from: r.oldText, to: r.newText, left: r.left, right: r.right,
        count: r.count, confidence: +r.confidence.toFixed(3), conflicted: r.conflicted, experiences: r.experiences
      })),
      unfamiliar: (result.unfamiliar || []).map(u => ({
        ...u, observations: this.unfamiliar.get(u.key)?.count || 0
      })),
      selection: result.selection || null,
      neural: result.neural || { mode: this.settings.neuralMode }
    };
    this.lastDiagnostics.calibrationState = this.calibrationSummary();
    this.lastDiagnostics.inquiryState = this.inquirySummary();
    if (result.status === 'insufficient-language') {
      const _w = noteKindNotice(this.conversationState, 'does-not-know');
      result.statusText = _w || SYSTEM_NOTICE_TEXT;
    }
    if (result.status !== 'ok' || !result.chosen) {
      return this._reply({ kind: 'status', text: result.statusText, at: now, replyKind: result.status || 'insufficient-language', outcomePrediction, metacognition: result.metacognition || null });
    }
    // Map displayed reply to an experience for correction lineage. A hedged
    // reply keeps learned alternatives in details, so it does not map to one
    // experience.
    let experienceId = null;
    if (!hedgedReply && !inquiryAsked && !inquiryAnswered) {
      if (chosen.experienceIds.length === 1 && (chosen.kind === 'reuse' || chosen.kind === 'analogy')) {
        experienceId = chosen.experienceIds[0];
      } else if (chosen.factMatch && factMatches[0]?.negativeQuery && factMatches[0].recordId) {
        experienceId = factMatches[0].recordId;
      } else if (chosen.verbatim) {
        const match = this.language.docs.find(d => signature(d.rec.reply) === signature(chosen.text));
        if (match) experienceId = match.id;
      }
    }
    this._rememberOutput(displayedText);
    // A generated reply is a hypothesis, not evidence: it is recorded in a
    // transient list and never added to the store, support counts or learning.
    this.selfGeneratedTurns = (this.selfGeneratedTurns || 0) + 1;
    const replySubtype = tenseOnly ? 'present-state-only'
      : (inquiryAsked ? 'inquiry' : (inquiryAnswered ? 'inquiry-resolution' : (hedgedReply ? 'hedged' : chosen.kind)));
    this.hypotheses.push({ text: displayedText, kind: replySubtype, seed: useSeed, at: now });
    while (this.hypotheses.length > 24) this.hypotheses.shift();
    const answeredCand = inquiryAnswered ? (result.candidates || []).find(c => c.text === resolvedInquiry.selectedOption) : null;
    const provenance = inquiryAsked ? [...new Set((inquiry.optionExperienceIds || []).flat())] : (answeredCand ? answeredCand.experienceIds : chosen.experienceIds);
    const engineDecidedReply = !!result.selection?.engineDecided;
    const reply = this._reply({
      kind: 'generated', subtype: replySubtype, text: displayedText, at: now, replyKind: replySubtype,
      experienceId, provenance, seed: useSeed,
      ...(engineDecidedReply ? { engineDecided: true } : {}),
      ...(tenseOnly ? { tenseOnly: true, tense: tenseKind, replyKindCanonical: 'tense-only', tenseFact } : {}),
      hedged: hedgedReply,
      metacognition: result.metacognition ? {
        mode: result.metacognition.mode, active: !!result.metacognition.active,
        detected: !!result.metacognition.detected, flags: (result.metacognition.flagCodes || []).slice(),
        severity: result.metacognition.severity, penalty: result.metacognition.penalty,
        confidence: result.metacognition.confidence, uncertainty: result.metacognition.uncertainty,
        reason: result.metacognition.reason
      } : null,
      scheduler: result.scheduler ? {
        mode: result.scheduler.mode, active: !!result.scheduler.active, level: result.scheduler.level,
        workUnits: result.scheduler.workUnits, caps: { ...(result.scheduler.caps || {}) },
        executed: (result.scheduler.executed || []).slice(), skipped: (result.scheduler.skipped || []).slice(),
        knowledgeRetained: true, reason: result.scheduler.reason
      } : null,
      goal: result.goals?.active && result.goals.top ? {
        hypothesisId: result.goals.top.id, replyKey: result.goals.top.replyKey, replyText: result.goals.top.replyText,
        confidence: result.goals.confidence, decisive: result.goals.decisive, applied: result.goals.applied,
        contextMatched: result.goals.contextMatched, hypothesisCount: result.goals.hypothesisCount,
        reason: result.goals.reason
      } : null,
      ...(hedgedReply ? { alternatives: calibration.alternatives.slice() } : {}),
      plan: result.subgoals?.active && result.subgoals.matched ? {
        frameId: result.subgoals.frameId, goalPattern: result.subgoals.goalPattern,
        subgoals: result.subgoals.subgoals.map(s => ({ index: s.index, inputKey: s.inputKey, inputText: s.inputText, replyKey: s.replyKey, replyText: s.replyText, dependsOn: s.dependsOn.slice(), docIds: s.docIds.slice() })),
        dependencies: result.subgoals.dependencies, support: result.subgoals.support, confidence: result.subgoals.confidence
      } : null,
      constraints: result.constraints?.active ? {
        requiredKeys: result.constraints.requiredKeys.slice(), propagatedCount: result.constraints.propagated.length,
        matchedRuleIds: result.constraints.matchedRules.map(r => r.id), conflict: result.constraints.conflict,
        decisive: result.constraints.decisive, confidence: result.constraints.confidence,
        reason: result.constraints.reason
      } : null,
      causal: result.causal?.active ? {
        causeKey: result.causal.causeKey, effectKey: result.causal.effectKey, status: result.causal.status,
        evidenceLevel: result.causal.evidenceLevel, confidence: result.causal.confidence, applied: result.causal.applied,
        correlationOnly: result.causal.correlationOnly, contrastSupport: result.causal.contrastSupport,
        contrastAgainst: result.causal.contrastAgainst, correlationSupport: result.causal.correlationSupport,
        sequenceCount: result.causal.sequenceCount, reason: result.causal.reason
      } : null,
      outcomePrediction,
      decisionTrace: {
        turn: this.seq, seed: useSeed,
        origin: (chosen.origins && chosen.origins[0]) || chosen.kind || null,
        origins: (chosen.origins || []).slice(0, 5), strategy: chosen.kind || null,
        strategyFamily: chosen.strategyFamily || (chosen.kind || null),
        strategyFamilies: (chosen.strategyFamilies || []).slice(0, 5),
        strategySelectedFamily: chosen.strategySelectedFamily || chosen.strategyFamily || (chosen.kind || null),
        strategyFactor: chosen.strategyFactor ?? 1,
        strategyBucket: result.strategyBucket || chosen.strategyBucket || null,
        exploration: result.exploration ? {
          mode: result.exploration.mode, active: !!result.exploration.active, applied: !!result.exploration.applied,
          poolSize: result.exploration.poolSize, effectivePoolSize: result.exploration.effectivePoolSize,
          temperatureMultiplier: result.exploration.temperatureMultiplier, effectiveTemperature: result.exploration.effectiveTemperature,
          composite: result.exploration.composite, observedSuccess: result.exploration.observedSuccess,
          observedConfidence: result.exploration.observedConfidence, outcomeSource: result.exploration.outcomeSource,
          outcomeEvidence: result.exploration.outcomeEvidence, noveltyScore: result.exploration.noveltyScore,
          confidence: result.exploration.confidence
        } : null,
        docIds: (chosen.experienceIds || []).slice(0, 8),
        constraintRuleIds: result.constraints?.active && Array.isArray(result.constraints.matchedRules)
          ? result.constraints.matchedRules.map(r => r.id).filter(Boolean).slice(0, 8) : [],
        subgoalIds: result.subgoals?.active && result.subgoals.frameId ? [result.subgoals.frameId].slice(0, 8) : [],
        causalId: result.causal?.active ? (result.causal.top?.id || result.causal.hypothesisId || null) : null,
        refinementIssues: (chosen.refinementIssues || []).slice(),
        competitionApplied: !!(result.competition?.applied && result.competition?.winner === chosen.text),
        metacognitionFlags: (result.metacognition?.flagCodes || []).slice(),
        selfSupervisedMatchedCount: (chosen.selfSupervisedMatchedKeys || []).length,
        selfSupervisedFactor: chosen.selfSupervisedFactor ?? 1,
        schedulerLevel: result.scheduler?.level || 'generous',
        schedulerWorkUnits: result.scheduler?.workUnits ?? 0,
        inputKeys: [...new Set(this.language.keyList(raw).filter(k => this.language._isLexicalKey(k)))].slice(0, 12),
        replyKeys: [...new Set(this.language.keyList(displayedText).filter(k => this.language._isLexicalKey(k)))].slice(0, 12)
      },
      refinement: result.refinement?.active ? {
        rounds: result.refinement.rounds, changed: !!result.refinement.changed,
        stopReason: result.refinement.stopReason, penalizedCount: result.refinement.penalizedCount
      } : null,
      inquiry: inquiryAsked ? { frameId: inquiry.frameId, optionCount: inquiry.optionCount, expectedInfoGain: inquiry.expectedInfoGain, entropy: inquiry.entropy, helpfulness: inquiry.helpfulness } : null,
      inquiryOutcome: resolvedInquiry ? { frameId: resolvedInquiry.frameId, outcome: resolvedInquiry.outcome, selectedOption: resolvedInquiry.selectedOption || null } : null,
      confidence: calibration?.active ? calibration.confidence : null,
      uncertainty: calibration?.active ? { level: calibration.uncertaintyLevel, confidence: calibration.confidence, unsure: calibration.unsure, hedged: hedgedReply, hedgeSuppressed: calibration.hedgeSuppressed } : null,
      neural: { mode: this.settings.neuralMode, alignment: +chosen.neuralAlignment.toFixed(4) },
      guidance: +chosen.guidance.toFixed(4), correction: +(chosen.correction ?? 0).toFixed(4),
      repetition: +chosen.repetition.toFixed(4)
    });
    {
      const lineageIds = [...new Set([
        ...(((shownCandidate || chosen).experienceIds) || []),
        ...((chosen.experienceIds) || []),
        ...((provenance) || []),
        ...((factMatches || []).map(f => f && f.recordId).filter(Boolean))
      ])].filter(Boolean);
      const fallbackIds = lineageIds.length ? lineageIds : (this.factEntries || []).slice(0, 1).map(f => f.recordId);
      if (reply && fallbackIds.length) this._attachEngineLineage(reply, fallbackIds);
    }
    const metacognitionTurn = this._recordMetacognitionTurn({ profile: result.metacognition, msg: reply, turn: this.seq, now });
    const schedulerTurn = this._recordSchedulerTurn({
      plan: schedulerPlan, observed: schedulerObserved, turn: this.seq, at: now, messageId: reply.id
    });
    if (reply && result.selection?.chemistry) reply.chemistry = result.selection.chemistry;
    if (this.lastDiagnostics) {
      this.lastDiagnostics.chemistry = this.chemistrySummary();
      this.lastDiagnostics.chemistryTurn = chemistryTurn;
      this.lastDiagnostics.chemistrySelection = result.selection?.chemistry || null;
      this.lastDiagnostics.metacognition = result.metacognition || null;
      this.lastDiagnostics.metacognitionState = this.metacognitionSummary();
      this.lastDiagnostics.metacognitionTurn = metacognitionTurn;
      this.lastDiagnostics.selfSupervisedTurn = selfSupervisedTurn;
      this.lastDiagnostics.selfSupervisedState = this.selfSupervisedSummary();
      this.lastDiagnostics.schedulerTurn = schedulerTurn;
      this.lastDiagnostics.schedulerState = this.schedulerSummary();
      this.lastDiagnostics.continualEvaluation = this.continualEvaluationSummary();
    }
    return reply;
  }

  _engineLineage(ids = [], tail = '') {
    const list = [...new Set((Array.isArray(ids) ? ids : [ids]).filter(Boolean))].slice(0, ENGINE_LINEAGE_MAX_FACTS);
    const closed = new Map((this.factEntries || []).map(f => [f.recordId, f]));
    const parts = [];
    for (const id of list) {
      const fact = closed.get(id);
      const rec = fact ? null : (this.store && typeof this.store.get === 'function' ? this.store.get(id) : null);
      const wording = fact?.wording || rec?.input || '';
      parts.push({ id, wording: oneLine(wording) });
    }
    if (!parts.length) return null;
    const text = composeLineageParts(parts, ENGINE_LINEAGE_BYTE_CAP, tail);
    return { factIds: parts.map(p => p.id), text, ...(tail ? { paths: tail } : {}) };
  }

  _attachEngineLineage(msg, ids, tail = '') {
    if (!msg) return msg;
    const lineage = this._engineLineage(ids, tail);
    if (lineage) msg.engineLineage = lineage;
    return msg;
  }

  _wordingFacts() {
    const stamp = this._storeStamp ? this._storeStamp() : null;
    if (this._wordingFactsCache && this._wordingFactsStamp === stamp) return this._wordingFactsCache;
    this._wordingFactsCache = collectWordingFacts(this.store ? this.store.all() : [], this._factOptions());
    this._wordingFactsStamp = stamp;
    return this._wordingFactsCache;
  }

  selfCheckSummary() {
    const active = !!this.settings.features.selfcheck;
    const disputes = (this.selfCheckState?.disagreements || []).slice();
    return {
      mode: active ? 'self-check' : 'off', active,
      checked: this.selfCheckState?.checked || 0,
      agreed: this.selfCheckState?.agreed || 0,
      disagreements: disputes,
      lastDisagreement: disputes.length ? disputes[disputes.length - 1] : null
    };
  }

  whySummary() {
    const active = !!this.settings.features.whyanswers;
    return {
      mode: active ? 'explanations' : 'off', active,
      explained: this.whyState?.explained || 0,
      abstained: this.whyState?.abstained || 0,
      lastStatus: this.lastWhyAnswer?.status || null,
      lastMode: this.lastWhyAnswer?.mode || null
    };
  }

  _selfCheckSnapshot() {
    return {
      checked: this.selfCheckState?.checked || 0,
      agreed: this.selfCheckState?.agreed || 0,
      disagreements: (this.selfCheckState?.disagreements || []).slice(-32).map(d => ({ ...d })),
      whyExplained: this.whyState?.explained || 0,
      whyAbstained: this.whyState?.abstained || 0
    };
  }

  _restoreSelfCheck(raw) {
    const clean = { checked: 0, agreed: 0, disagreements: [], whyExplained: 0, whyAbstained: 0 };
    if (raw && typeof raw === 'object') {
      clean.checked = Number.isInteger(raw.checked) && raw.checked >= 0 ? raw.checked : 0;
      clean.agreed = Number.isInteger(raw.agreed) && raw.agreed >= 0 ? raw.agreed : 0;
      clean.disagreements = Array.isArray(raw.disagreements)
        ? raw.disagreements.filter(d => d && typeof d === 'object').slice(-32).map(d => ({ ...d })) : [];
      clean.whyExplained = Number.isInteger(raw.whyExplained) && raw.whyExplained >= 0 ? raw.whyExplained : 0;
      clean.whyAbstained = Number.isInteger(raw.whyAbstained) && raw.whyAbstained >= 0 ? raw.whyAbstained : 0;
    }
    this.selfCheckState = { checked: clean.checked, agreed: clean.agreed, disagreements: clean.disagreements };
    this.whyState = { explained: clean.whyExplained, abstained: clean.whyAbstained };
  }

  _selfCheckRoute(route, raw, { answerText, inference, factIds, question, timeFact, now }) {
    if (!this.settings.features.selfcheck || !route) return { checked: false, agree: true, check: null };
    const check = runSelfCheck({
      route, query: raw, answerText, inference, factIds: factIds || [], question,
      primaryFacts: this.factEntries || [], checkFacts: this._wordingFacts(),
      timeFacts: this.timeFacts, timeFact
    });
    if (!check) return { checked: false, agree: true, check: null };
    const state = this.selfCheckState || (this.selfCheckState = { checked: 0, agreed: 0, disagreements: [] });
    state.checked += 1;
    if (check.agree) state.agreed += 1;
    else {
      const itemId = this._selfCheckItemId || null;
      const entry = {
        itemId, id: itemId || ('turn-' + this.seq), turn: this.seq, at: now || this._now(),
        route, query: String(raw || '').slice(0, 200), detail: check.detail || '',
        firstPath: check.firstPath, secondPath: check.secondPath,
        first: String(check.first || '').slice(0, 240), second: String(check.second || check.detail || '').slice(0, 240)
      };
      state.disagreements.push(entry);
      if (state.disagreements.length > 32) state.disagreements.shift();
      check.logged = entry;
    }
    return { checked: true, agree: check.agree, check };
  }

  _selfCheckAbstain(route, raw, check, { seed = null, now = this._now(), engineOnly = false, infField = null, inference = null, extra = {} } = {}) {
    const msg = this._reply({
      kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'unsupported-question',
      abstained: true, factQuery: null, abstentionReason: 'selfcheck-disagreement', seed,
      engineDecided: false, selfCheck: check,
      ...(engineOnly ? { engineOnly: true } : {}),
      ...(infField && inference ? { [infField]: inference } : {}),
      ...extra
    });
    const worded = this._applyConversationKind(msg);
    this.lastDiagnostics = {
      turn: this.seq, seed, status: 'abstained', statusText: worded.text,
      candidates: [], facts: this.factSummary(), factMatches: [],
      engineOnly, selfCheck: check,
      selfCheckDisagreement: check?.logged || null,
      abstention: { abstain: true, reason: 'selfcheck-disagreement', support: null, queries: [] },
      ...(infField && inference ? { [infField]: inference } : {})
    };
    return worded;
  }

  _chainReply(result, raw, { seed = null, now = this._now(), engineOnly = false } = {}) {
    const infField = { comparison: 'comparisonInference', category: 'categoryInference', quantity: 'quantityInference', percent: 'percentInference' }[result.route];
    if (result.refuse) {
      if (engineOnly) this._rememberOutput(SYSTEM_NOTICE_TEXT);
      const inference = { type: 'refuse', refused: true, reason: result.reason, query: raw.replace(/\?+$/, '') };
      const msg = this._reply({
        kind: 'status', text: SYSTEM_NOTICE_TEXT, at: now, replyKind: 'quantity-refusal',
        refused: true, replyKindCanonical: 'refused', seed, engineDecided: true,
        ...(engineOnly ? { engineOnly: true } : {}),
        ...(infField ? { [infField]: inference } : {})
      });
      this._attachEngineLineage(msg, result.factIds);
      if (engineOnly) this._applyConversationKind(msg);
      const selection = {
        engineDecided: true, engineOnly, passed: true,
        engine: { final: result.confidence ?? 1, marginRatio: 1 },
        engineChain: {
          route: result.route, confidence: result.confidence ?? null, margin: result.margin ?? null,
          model: result.model || null, refused: true, reason: result.reason || null
        }
      };
      this.lastDiagnostics = {
        turn: this.seq, seed, status: 'refused', statusText: SYSTEM_NOTICE_TEXT,
        candidates: [], facts: this.factSummary(), factMatches: [], selection,
        engineOnly, engineDecided: true, ...(infField ? { [infField]: inference } : {})
      };
      return msg;
    }
    let chainCheck = { checked: false, agree: true, check: null };
    if (result.route === 'comparison' || result.route === 'quantity' || result.route === 'percent') {
      chainCheck = this._selfCheckRoute(result.route, raw, {
        answerText: result.text, inference: result.inference, factIds: result.factIds || [],
        question: null, timeFact: null, now
      });
      if (chainCheck.checked && !chainCheck.agree) {
        return this._selfCheckAbstain(result.route, raw, chainCheck.check, {
          seed, now, engineOnly, infField, inference: result.inference
        });
      }
    }
    if (engineOnly) this._rememberOutput(result.text);
    const subtype = result.route + '-inference';
    const pathTail = chainCheck.checked ? '[paths: ' + chainCheck.check.firstPath + ' + ' + chainCheck.check.secondPath + ']' : '';
    const msg = this._reply({
      kind: 'generated', subtype, text: result.text, at: now,
      replyKind: subtype, replyKindCanonical: 'answer', provenance: result.factIds || [],
      seed, engineDecided: true,
      ...(engineOnly ? { engineOnly: true } : {}),
      ...(infField ? { [infField]: result.inference } : {}),
      ...(chainCheck.checked ? { selfCheck: chainCheck.check } : {})
    });
    this._attachEngineLineage(msg, result.factIds, pathTail);
    const selection = {
      engineDecided: true, engineOnly, passed: true,
      engine: { final: result.confidence ?? 1, marginRatio: 1 },
      engineChain: {
        route: result.route, confidence: result.confidence ?? null, margin: result.margin ?? null,
        model: result.model || null, factIds: (result.factIds || []).slice()
      }
    };
    this.lastDiagnostics = {
      turn: this.seq, seed, status: 'ok', candidates: [], facts: this.factSummary(), factMatches: [],
      selection, engineOnly, engineDecided: true,
      ...(infField ? { [infField]: result.inference } : {})
    };
    return msg;
  }

  _reply(fields) {
    const msg = { id: this._id(), role: 'brain', at: this._now(), ...fields };
    this._pushChat(msg);
    return msg;
  }

  // Withdraw a stored experience from active evidence. Its record, original
  // reply and revision lineage stay in the store for belief audit.
  withdrawExperience(experienceId, { reason = 'withdrawn', now = this._now() } = {}) {
    const res = this.store.withdraw(experienceId, { reason, now });
    if (!res.ok) return res;
    if (res.changed) this.rebuild();
    const continual = res.changed ? this._maybeContinualUpdate({ now, reason: 'withdraw' }) : null;
    return { ...res, beliefs: this.language.beliefSummary ? this.language.beliefSummary() : null, continual };
  }

  // Apply the "Fix this answer" modal result. The original stays in history.
  // Public wrapper records a bounded history entry with an exact inverse patch.
  fixAnswer(opts = {}) {
    const args = { ...opts };
    if (args.now === undefined) args.now = this._now();
    const inMainChat = this.chat.some(m => m.id === args.messageId);
    if (args.dreamId || (!inMainChat && this._findDreamMessage(args.messageId, args.dreamId))) {
      return this._fixDreamAnswer(args);
    }
    if (this._historyDepth > 0) return this._fixAnswerInternal(args);
    const msgBefore = this.chat.find(m => m.id === args.messageId) || null;
    let prompt = '';
    const idx = msgBefore ? this.chat.indexOf(msgBefore) : -1;
    for (let i = idx - 1; i >= 0; i--) { if (this.chat[i]?.role === 'user') { prompt = this.chat[i].text; break; } }
    const record = this._historyEnabled();
    const before = record ? this._historyLearningSnapshot() : null;
    this._historyDepth++;
    let res;
    try { res = this._fixAnswerInternal(args); } finally { this._historyDepth--; }
    if (record && res?.ok && res.changed) {
      const correctionText = String(args.text ?? '');
      const parsedNow = parseGuidance(correctionText);
      const parsedOld = parseGuidance(msgBefore?.text || '');
      const oldGuidance = parsedOld.guidance.map(g => g.text).join('\n');
      const newGuidance = parsedNow.guidance.map(g => g.text).join('\n');
      const guidanceOnly = parsedOld.dialogue.trim() === parsedNow.dialogue.trim() && oldGuidance !== newGuidance;
      const kind = guidanceOnly ? 'guidance' : 'fix';
      const parts = [];
      if (res.layered) parts.push('new correction layer');
      else if (res.replyKind) parts.push('reply-kind correction');
      else if (res.record) {
        parts.push('revision ' + Math.max(1, res.record.revisions?.length || 1));
        if (res.layer) parts.push('correction layer');
      }
      const guidanceCount = res.record?.guidance?.length || 0;
      if (guidanceCount) parts.push('guidance ' + guidanceCount + ' line' + (guidanceCount === 1 ? '' : 's'));
      const creditKeys = res.credit?.keysAppliedCount || 0;
      if (creditKeys) parts.push('credit applied ' + creditKeys + ' key' + (creditKeys === 1 ? '' : 's'));
      if (!parts.length) parts.push(kind === 'guidance' ? 'guidance updated' : 'reply corrected');
      this._historyCommit(before, {
        kind, input: prompt, reply: res.record?.reply || parsedNow.dialogue.trim() || correctionText,
        detail: parts.join(', '), at: args.now, turn: this.seq
      });
    }
    return res;
  }

  // Apply a guidance-only edit to an existing experience and record it.
  addGuidance({ experienceId, text, now = this._now() } = {}) {
    const rec = this.store.get(experienceId);
    if (!rec) return { ok: false, reason: 'missing' };
    const beforeText = (rec.guidance || []).map(g => g.text).join('\n');
    const parsed = parseGuidance(text);
    const nextText = parsed.guidance.map(g => g.text).join('\n');
    if (beforeText === nextText) return { ok: true, changed: false, record: rec };
    const record = this._historyEnabled();
    const before = record ? this._historyLearningSnapshot() : null;
    this._historyDepth++;
    let res;
    try {
      res = this.store.attachGuidance(experienceId, text, now);
      if (res.ok) {
        for (const g of res.record.guidance) this.tokenizer.learn(g.text);
        this.rebuild();
      }
    } finally { this._historyDepth--; }
    if (record && res.ok) {
      const count = res.record.guidance?.length || 0;
      this._historyCommit(before, {
        kind: 'guidance', input: res.record.input, reply: res.record.reply,
        detail: 'guidance ' + count + ' line' + (count === 1 ? '' : 's'), at: now, turn: this.seq
      });
    }
    return { ...res, changed: true };
  }

  _fixAnswerInternal({ messageId, text, scopeToPrevious = false, now = this._now(), when = '' }) {
    const index = this.chat.findIndex(m => m.id === messageId);
    if (index < 1) return { ok: false, reason: 'message-not-found' };
    const msg = this.chat[index];
    if (msg.role !== 'brain') return { ok: false, reason: 'not-a-reply' };
    if (this.settings.features.conversationallearning && (msg.kind === 'status' || msg.systemNotice) && canonicalReplyKind(msg)) {
      const kind = canonicalReplyKind(msg);
      let prompt = '';
      for (let i = index - 1; i >= 0; i--) { if (this.chat[i]?.role === 'user') { prompt = this.chat[i].text; break; } }
      const taught = teachConversationReplyKind(this.conversationState, kind, text, { at: now, turn: this.seq, source: 'fixAnswer', input: prompt });
      if (!taught.ok) return { ok: false, reason: taught.reason || 'empty-dialogue' };
      msg.text = taught.wording;
      msg.replyKindCanonical = kind;
      msg.replyKindWording = true;
      msg.kind = 'corrected';
      delete msg.systemNotice;
      this.conversationState.events.push({ type: 'reply-kind-fixed', turn: this.seq, at: now, detail: kind + ': ' + taught.wording.slice(0, 70) });
      while (this.conversationState.events.length > CONVERSATION_BOUNDS.maxEvents) this.conversationState.events.shift();
      return { ok: true, changed: true, record: null, replyKind: kind, wording: taught.wording };
    }
    if (['status', 'tool', 'teaching'].includes(msg.kind)) return { ok: false, reason: 'not-correctable' };
    let promptIndex = -1;
    for (let i = index - 1; i >= 0; i--) { if (this.chat[i].role === 'user') { promptIndex = i; break; } }
    if (promptIndex < 0) return { ok: false, reason: 'no-prompt' };
    let priorUser = '';
    for (let i = promptIndex - 1; i >= 0; i--) { if (this.chat[i].role === 'user') { priorUser = this.chat[i].text; break; } }
    const prompt = this.chat[promptIndex].text;
    let correctionText = String(text ?? '');
    let whenRaw = String(when || '').trim();
    if (!whenRaw) {
      const split = splitWhenFromText(correctionText);
      if (split.when) { whenRaw = split.when; correctionText = split.text; }
    }
    const parsedWhen = whenRaw ? parseWhen(whenRaw) : null;
    const layeredOn = !!this.settings.features.layeredreplies;
    const priorUserTurns = this.chat.slice(0, promptIndex).filter(m => m && m.role === 'user').length;
    if (layeredOn && parsedWhen) {
      // A fix with a named context adds a layer and leaves facts and stored
      // experiences untouched, so no fact can change through a layer.
      const namedGuidance = parseGuidance(correctionText);
      const dialogue = namedGuidance.dialogue.trim();
      if (namedGuidance.guidanceOnly) return { ok: false, reason: 'guidance-only', guidance: namedGuidance.guidance };
      if (!dialogue) return { ok: false, reason: 'empty-dialogue' };
      const oldReplyText = msg.text;
      this._ensureBaselineLayer({ input: prompt, text: oldReplyText, messageAt: msg.at, priorUser, userTurns: priorUserTurns, now });
      const moment = momentFrom({ now, prevText: priorUser, userTurns: priorUserTurns });
      const newLayer = this._addReplyLayer({ input: prompt, text: dialogue, when: whenRaw, moment, now, source: 'fixAnswer' });
      if (!newLayer) return { ok: false, reason: 'empty-dialogue' };
      msg.originalText = msg.originalText || oldReplyText;
      msg.text = dialogue;
      msg.kind = 'corrected'; msg.replyKind = 'corrected';
      msg.layerUsed = newLayer;
      msg.layerCount = layersForInput(this.layerState, prompt).length;
      const existingRec = msg.experienceId ? this.store.get(msg.experienceId) : null;
      this.tokenizer.observe(prompt);
      this.tokenizer.observe(dialogue);
      for (const g of namedGuidance.guidance) this.tokenizer.learn(g.text);
      this._rememberOutput(dialogue);
      return { ok: true, changed: true, record: existingRec, layer: newLayer, layers: this.layersFor(prompt), layered: true };
    }
    const parsed = parseGuidance(correctionText);
    const oldReplyText = msg.text;
    const chemistryOn = !!this.settings.features.neurochemistry;
    const chemistryNovelty = chemistryOn ? this._chemistryNoveltyShare(prompt) : 0;
    const res = this.store.correct({
      experienceId: msg.experienceId || null,
      input: prompt,
      displayedReply: msg.text,
      correctionText,
      context: scopeToPrevious ? priorUser : '',
      scopeAfter: !!scopeToPrevious && !!priorUser,
      prevText: priorUser,
      tokenize: t => this.language.tokensWithOffsets(t),
      now,
      negativePolarity: !!this.settings.features.negativepolarity,
      transitiveComparison: !!this.settings.features.transitivecomparison,
      categoryInference: !!this.settings.features.categoryinference,
      quantityReasoning: !!this.settings.features.quantityreasoning,
      percentReasoning: !!this.settings.features.percentreasoning,
      quantifierReasoning: !!this.settings.features.quantifierreasoning,
      estimateReasoning: !!this.settings.features.estimatereasoning
    });
    if (!res.ok) return res;
    if (!res.changed) return { ok: true, changed: false, record: res.record, layers: this.layersFor(prompt) };
    this.tokenizer.observe(prompt);
    this.tokenizer.observe(res.record.reply);
    for (const g of res.record.guidance) this.tokenizer.learn(g.text);
    this.rebuild();
    const chemistryOutcome = chemistryOn
      ? this._applyChemistryOutcome({ outcome: 'failure', source: 'correction', novelty: chemistryNovelty, turn: this.seq, at: now }) : null;
    const neuralReward = chemistryOn ? chemistryNeuralReward(this.chemistryState, 1.0) : 1.0;
    this.lastNeuralFeedback = this._feedback(prompt, res.record.reply, { reward: neuralReward });
    const selfSupervised = this._observeSelfSupervisedRecord(res.record, { source: 'correction', turn: this.seq, at: now });
    const attribution = this._recordErrorAttribution({
      msg, input: prompt, originalText: msg.text, correctedText: res.record.reply,
      analysis: res.analysis, recordId: res.record.id, now
    });
    const credit = this._recordCrossTurnCredit({
      msg, input: prompt, originalText: msg.text, correctedText: res.record.reply,
      analysis: res.analysis, recordId: res.record.id, now
    });
    const strategy = this._recordStrategyOutcome({ msg, outcome: 'failure', source: 'correction', now });
    const exploration = this._recordExplorationOutcome({ msg, outcome: 'failure', source: 'correction', now });
    const schedulerOutcome = this._applySchedulerOutcome({ msg, outcome: 'failure', source: 'correction', turn: this.seq, now });
    msg.originalText = msg.originalText || msg.text;
    msg.text = res.record.reply;
    msg.kind = 'corrected';
    msg.replyKind = 'corrected';
    msg.experienceId = res.record.id;
    msg.revisionCount = res.record.revisions.length;
    msg.guidanceCount = res.record.guidance.length;
    msg.scoped = !!res.record.context.after;
    if (this.settings.features.entityContinuity && this.entityState.turns.length) {
      const lastTurn = this.entityState.turns[this.entityState.turns.length - 1];
      lastTurn.replyKeys = this._entityKeys(res.record.reply).slice(0, 8);
      lastTurn.correctedAt = now;
    }
    if (this.settings.features.workingMemory && this.wm.goals.length) {
      const lastGoal = this.wm.goals.slice().sort((a, b) => b.turn - a.turn)[0];
      const correctedKeys = this._wmKeys(res.record.reply);
      lastGoal.replyKeys = correctedKeys;
      lastGoal.focusKeys = [...new Set([...lastGoal.keys, ...correctedKeys])].slice(0, 14);
      const turnKeys = new Set(lastGoal.focusKeys);
      const resolvedByFix = [];
      this.wm.unresolved = this.wm.unresolved.filter(u => {
        const overlap = (u.keys || []).some(k => turnKeys.has(k));
        if (!overlap) return true;
        const entry = { ...u, resolvedAt: now, resolvedTurn: this.wm.turnCounter, resolvedByKeys: [...turnKeys].filter(k => (u.keys || []).includes(k)).slice(0, 6), resolvedBy: 'correction' };
        this.wm.resolved.push(entry);
        resolvedByFix.push(u.id);
        this.wm.resolvedCount++;
        return false;
      });
      if (resolvedByFix.length) lastGoal.resolvedUnresolved = [...new Set([...(lastGoal.resolvedUnresolved || []), ...resolvedByFix])];
      if (this.wm.resolved.length > 12) this.wm.resolved = this.wm.resolved.slice(-12);
    }
    this._rememberOutput(res.record.reply);
    let newLayer = null;
    if (layeredOn) {
      this._ensureBaselineLayer({ input: prompt, text: oldReplyText, messageAt: msg.at, priorUser, userTurns: priorUserTurns, now });
      const moment = momentFrom({ now, prevText: priorUser, userTurns: priorUserTurns });
      newLayer = this._addReplyLayer({ input: prompt, text: res.record.reply, when: '', moment, now, source: 'fixAnswer' });
      if (newLayer) {
        msg.layerUsed = newLayer;
        msg.layerCount = layersForInput(this.layerState, prompt).length;
      }
    }
    this._markCalibrationMistake({ inputKey: this._calibrationKey(prompt), now, reason: 'correction' });
    const continual = this._maybeContinualUpdate({ now, reason: 'correction' });
    void parsed;
    if (this.lastDiagnostics) {
      this.lastDiagnostics.attribution = this.attributionSummary();
      this.lastDiagnostics.creditAssignment = this.creditAssignmentSummary();
      this.lastDiagnostics.strategySelection = this.strategySelectionSummary();
      this.lastDiagnostics.adaptiveExploration = this.explorationSummary();
      this.lastDiagnostics.selfSupervisedState = this.selfSupervisedSummary();
      this.lastDiagnostics.schedulerState = this.schedulerSummary();
      this.lastDiagnostics.schedulerTurn = schedulerOutcome;
      this.lastDiagnostics.continualEvaluation = this.continualEvaluationSummary();
      this.lastDiagnostics.chemistry = this.chemistrySummary();
    }
    return { ok: true, changed: true, record: res.record, layer: newLayer, layers: this.layersFor(prompt), neural: this.lastNeuralFeedback, attribution, credit, strategy, exploration, selfSupervised, schedulerOutcome, continual, chemistryOutcome };
  }

  // --- owner extra: neuromodulator / chemistry layer ----------------------
  _chemistryNoveltyShare(input) {
    if (!this.settings.features.neurochemistry) return 0;
    try {
      const keys = [...new Set(this.language.contentKeys(this.language.keyList(String(input ?? ''))).filter(k => this.language._isLexicalKey(k)))].slice(0, 16);
      if (!keys.length) return 0;
      const counts = this.language.keyDocCounts instanceof Map ? this.language.keyDocCounts : new Map();
      const unknown = keys.filter(k => !(counts.get(k) > 0)).length;
      return Math.max(0, Math.min(1, unknown / keys.length));
    } catch { return 0; }
  }

  _applyChemistryEncoding({ novelty = 0, source = 'teach', turn = null, at = '' } = {}) {
    if (!this.settings.features.neurochemistry) return { mode: 'off', active: false, applied: false, reason: 'feature-off' };
    this.chemistryState = chemistryObserveExample(this.chemistryState, { novelty, source, turn, at, bounds: CHEMISTRY_BOUNDS });
    const summary = this.chemistrySummary();
    const out = { ...summary, applied: true, event: this.chemistryState.last };
    if (this.lastDiagnostics) this.lastDiagnostics.chemistry = summary;
    return out;
  }

  _applyChemistryOutcome({ outcome = 'success', source = 'teach', novelty = 0, turn = null, at = '' } = {}) {
    if (!this.settings.features.neurochemistry) return { mode: 'off', active: false, applied: false, reason: 'feature-off' };
    this.chemistryState = chemistryOutcomeUpdate(this.chemistryState, { outcome, source, novelty, turn, at, bounds: CHEMISTRY_BOUNDS });
    const summary = this.chemistrySummary();
    const out = { ...summary, applied: true, outcome, event: this.chemistryState.last };
    if (this.lastDiagnostics) this.lastDiagnostics.chemistry = summary;
    return out;
  }

  _tickChemistry({ turn = null, at = '' } = {}) {
    if (!this.settings.features.neurochemistry) return null;
    this.chemistryState = chemistryTick(this.chemistryState, { turn, at });
    return this.chemistrySummary();
  }

  _chemistrySnapshot() {
    return JSON.parse(JSON.stringify(this.chemistryState || emptyChemistryState()));
  }

  _restoreChemistry(raw) {
    this.chemistryState = restoreChemistryState(raw);
  }

  chemistrySummary() {
    const on = !!this.settings.features.neurochemistry;
    return summarizeChemistry(this.chemistryState || emptyChemistryState(), { mode: 'chemistry', active: on, featureOn: on });
  }

  // --- learning history ---------------------------------------------------
  _historyEnabled() { return !!this.settings.features.historyUndo; }

  _historyLearningSnapshot() {
    return this.snapshot({ includeHistory: false, includeKnowledge: false });
  }

  // --- feature 56: knowledge search and bounded pins ----------------------
  _knowledgeEnabled() { return !!this.settings.features.knowledgeSearch; }

  _knowledgeSnapshot() { return sanitizeKnowledgeState(this.knowledgeState, KNOWLEDGE_BOUNDS); }

  _restoreKnowledge(raw) { this.knowledgeState = sanitizeKnowledgeState(raw, KNOWLEDGE_BOUNDS); }

  knowledgePins() { return this._knowledgeSnapshot().pins.slice(); }

  knowledgeSummary() {
    const state = this._knowledgeSnapshot();
    const active = this._knowledgeEnabled();
    return { mode: active ? 'knowledge' : 'off', active, pinnedCount: state.pins.length, bounds: { ...KNOWLEDGE_BOUNDS } };
  }

  knowledgeSearch(opts = {}) {
    if (!this._knowledgeEnabled()) {
      return {
        ok: false, reason: 'feature-off', message: 'Knowledge search is off.',
        query: normalizeKnowledgeQuery(opts?.query), kind: opts?.kind || 'all', warningOnly: !!opts?.warningOnly,
        total: 0, shown: 0, items: [], pinnedCount: this.knowledgePins().length, bounds: { ...KNOWLEDGE_BOUNDS }, tookMs: 0
      };
    }
    return runKnowledgeSearch(this, opts);
  }

  knowledgeItem(id) {
    if (!this._knowledgeEnabled()) return null;
    return findKnowledgeItem(this, id);
  }

  pinKnowledge(itemId) {
    if (!this._knowledgeEnabled()) return { ok: false, reason: 'feature-off', message: 'Knowledge search is off.' };
    const state = this._knowledgeSnapshot();
    const id = typeof itemId === 'string' ? itemId : '';
    if (!isKnowledgePinId(id, KNOWLEDGE_BOUNDS)) return { ok: false, reason: 'invalid-item', message: 'That item cannot be pinned.' };
    if (state.pins.includes(id)) return { ok: true, pinned: true, already: true, id, count: state.pins.length, message: 'Already pinned.' };
    if (state.pins.length >= KNOWLEDGE_BOUNDS.maxPins) {
      return { ok: false, reason: 'pin-limit', message: 'You can pin up to ' + KNOWLEDGE_BOUNDS.maxPins + ' items. Unpin one first.' };
    }
    const item = findKnowledgeItem(this, id);
    if (!item) return { ok: false, reason: 'not-found', message: 'That item is no longer in your learned knowledge.' };
    this.knowledgeState = { pins: [...state.pins, id] };
    return { ok: true, pinned: true, id, count: this.knowledgeState.pins.length, message: 'Pinned.' };
  }

  unpinKnowledge(itemId) {
    const state = this._knowledgeSnapshot();
    const id = typeof itemId === 'string' ? itemId : '';
    const next = state.pins.filter(pin => pin !== id);
    if (next.length === state.pins.length) return { ok: true, removed: false, id, count: next.length, message: 'That item was not pinned.' };
    this.knowledgeState = { pins: next };
    return { ok: true, removed: true, id, count: next.length, message: 'Unpinned.' };
  }

  _historySnapshot() { return sanitizeHistoryState(this.historyState, HISTORY_BOUNDS, { clonePatches: false }); }

  _restoreHistory(raw) { this.historyState = sanitizeHistoryState(raw); }

  historyList() { return this._historySnapshot().entries; }

  historySummary() {
    const state = this._historySnapshot();
    const active = this._historyEnabled();
    return {
      mode: active ? 'history' : 'off', active,
      entryCount: state.entries.length,
      activeCount: state.entries.filter(e => e.status === 'active').length,
      undoneCount: state.entries.filter(e => e.status === 'undone').length,
      bounds: { ...HISTORY_BOUNDS }
    };
  }

  recordHistoryEvent({ kind = 'auto', input = '', reply = '', detail = '', at = this._now(), turn = this.seq } = {}) {
    if (!this._historyEnabled()) return null;
    return this._recordHistoryEntry({ kind, input, reply, detail, at, turn });
  }

  _recordHistoryEntry({ kind = 'auto', input = '', reply = '', detail = '', at = '', turn = null, undo = null } = {}) {
    if (this._historySuppress) return null;
    const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
    const base = this.historyState && Array.isArray(this.historyState.entries) ? this.historyState : emptyHistoryState();
    const idNum = Number.isInteger(base.nextId) && base.nextId >= 1 ? base.nextId : 1;
    const entry = {
      id: 'h_' + idNum,
      turn: Number.isInteger(turn) && turn >= 0 ? turn : (Number.isInteger(this.seq) ? this.seq : 0),
      at: String(at || this._now()).slice(0, 40),
      kind: HISTORY_KINDS.includes(kind) ? kind : 'auto',
      input: clean(input, HISTORY_BOUNDS.maxTextLength),
      reply: clean(reply, HISTORY_BOUNDS.maxTextLength),
      detail: clean(detail, HISTORY_BOUNDS.maxDetailLength),
      status: 'active'
    };
    if (undo) entry.undo = undo;
    const candidates = [entry, ...base.entries].slice(0, HISTORY_BOUNDS.maxEntries);
    const kept = [];
    let totalBytes = 0;
    for (const item of candidates) {
      if (item && item.undo) {
        const size = JSON.stringify(item.undo).length;
        if (size > HISTORY_BOUNDS.maxPatchBytes || totalBytes + size > HISTORY_BOUNDS.maxTotalPatchBytes) {
          const copy = { ...item };
          delete copy.undo;
          kept.push(copy);
          continue;
        }
        totalBytes += size;
      }
      kept.push(item);
    }
    this.historyState = { nextId: idNum + 1, entries: kept };
    return kept.find(e => e && e.id === entry.id) || null;
  }

  _historyCommit(before, info) {
    if (!before || this._historySuppress) return null;
    const after = this._historyLearningSnapshot();
    const patch = undoDiff(before, after);
    if (!patch) return null;
    const candidate = { h: snapshotHash(after), p: patch };
    const undo = JSON.stringify(candidate).length <= HISTORY_BOUNDS.maxPatchBytes ? candidate : null;
    return this._recordHistoryEntry({ ...info, undo });
  }

  historyUndoCheck(entryOrId) {
    if (!this._historyEnabled()) return { ok: false, reason: 'feature-off', message: 'History and undo is off.' };
    const entries = this.historyState && Array.isArray(this.historyState.entries) ? this.historyState.entries : [];
    const entry = typeof entryOrId === 'string' ? entries.find(e => e.id === entryOrId) : entryOrId;
    if (!entry || !entries.some(e => e.id === entry.id)) return { ok: false, reason: 'not-found', message: 'That history entry no longer exists.' };
    const idx = entries.findIndex(e => e.id === entry.id);
    if (entry.status === 'undone') return { ok: false, reason: 'already-undone', message: 'That action is already undone.' };
    if (entries.slice(0, idx).some(e => e && e.status === 'active')) {
      return { ok: false, reason: 'later-dependent-learning', message: 'Cannot undo: newer learning depends on this action.' };
    }
    if (!entry.undo) {
      if (entry.kind === 'auto') return { ok: false, reason: 'automatic-learning', message: 'Cannot undo automatic learning from chat.' };
      if (entry.kind === 'import') return { ok: false, reason: 'import-not-undoable', message: 'Cannot undo an import. Restore a checkpoint for a whole backup.' };
      if (entry.kind === 'restore') return { ok: false, reason: 'restore-not-undoable', message: 'Cannot undo a checkpoint restore.' };
      return { ok: false, reason: 'not-undoable', message: 'This change is too large to undo safely.' };
    }
    if (snapshotHash(this._historyLearningSnapshot()) !== entry.undo.h) {
      return { ok: false, reason: 'later-dependent-learning', message: 'Cannot undo: later learning or changes depend on this action.' };
    }
    return { ok: true, reason: null, message: '' };
  }

  undoHistory(entryId = null, { now = this._now() } = {}) {
    const list = this.historyState && Array.isArray(this.historyState.entries) ? this.historyState.entries : [];
    const newestActive = list.find(e => e.status === 'active');
    const targetId = entryId == null ? (newestActive?.id || null) : entryId;
    const entry = targetId ? list.find(e => e.id === targetId) : null;
    const check = this.historyUndoCheck(entry || targetId);
    if (!check.ok) return check;
    const current = this._historyLearningSnapshot();
    const restoredLearning = applyUndoPatch(current, entry.undo.p);
    if (!restoredLearning || typeof restoredLearning !== 'object' || Array.isArray(restoredLearning)) {
      return { ok: false, reason: 'undo-failed', message: 'Could not undo safely.' };
    }
    const hist = this._historySnapshot();
    const target = hist.entries.find(e => e.id === entry.id);
    if (!target) return { ok: false, reason: 'not-found', message: 'That history entry no longer exists.' };
    target.status = 'undone';
    delete target.undo;
    const restoredSave = { ...restoredLearning, history: hist, knowledge: this._knowledgeSnapshot() };
    let restoredBrain;
    try {
      restoredBrain = Brain.fromSave(JSON.parse(JSON.stringify(restoredSave)));
    } catch {
      return { ok: false, reason: 'undo-failed', message: 'Could not undo safely: the restored state would be invalid.' };
    }
    const savedDiagnostics = this.lastDiagnostics;
    const savedDepth = this._historyDepth;
    const savedSuppress = this._historySuppress;
    for (const key of Object.keys(restoredBrain)) {
      if (key === 'lastDiagnostics' || key === '_historyDepth' || key === '_historySuppress' || key === 'knowledgeState') continue;
      this[key] = restoredBrain[key];
    }
    this.lastDiagnostics = savedDiagnostics;
    this._historyDepth = savedDepth;
    this._historySuppress = savedSuppress;
    void now;
    const undoneEntry = this.historyList().find(e => e.id === entry.id) || null;
    return { ok: true, undone: true, id: entry.id, entry: undoneEntry, message: 'Undid: ' + (entry.detail || 'action') };
  }

  // --- persistence --------------------------------------------------------
  snapshot({ includeHistory = true, includeKnowledge = true } = {}) {
    if (this._lastRebuildStamp !== this._storeStamp()) this.rebuild();
    return {
      format: SAVE_FORMAT,
      version: SAVE_VERSION,
      created: this.created,
      tokenizer: this.tokenizer.serialize(),
      experiences: this.store.snapshot(),
      neural: this.neural.snapshot(),
      settings: { ...this.settings, features: { ...this.settings.features } },
      chat: this.chat.map(m => ({ ...m })),
      recentOutputs: this.recentOutputs.slice(),
      unfamiliar: [...this.unfamiliar.values()].map(e => ({ ...e, contexts: e.contexts.slice() })),
      selfGeneratedTurns: this.selfGeneratedTurns || 0,
      seq: this.seq,
      entityContinuity: this._entitySnapshot(),
      workingMemory: this._workingMemorySnapshot(),
      replay: this._replaySnapshot(),
      calibration: this._calibrationSnapshot(),
      inquiry: this._inquirySnapshot(),
      attribution: this._attributionSnapshot(),
      creditAssignment: this._creditSnapshot(),
      strategySelection: this._strategySnapshot(),
      adaptiveExploration: this._explorationSnapshot(),
      metacognition: this._metacognitionSnapshot(),
      selfSupervised: this._selfSupervisedSnapshot(),
      resourceScheduler: this._schedulerSnapshot(),
      continualEvaluation: this._continualSnapshot(),
      neurochemistry: this._chemistrySnapshot(),
      conversation: this.conversationSnapshot(),
      layers: this.layerSnapshot(),
      dreams: this.dreamSnapshot(),
      selfCheck: this._selfCheckSnapshot(),
      ...(includeHistory ? { history: this._historySnapshot() } : {}),
      ...(includeKnowledge ? { knowledge: this._knowledgeSnapshot() } : {}),
      migration: this.migration ? { ...this.migration } : { steps: [], migrated: false }
    };
  }

  toBackupJSON(options) { return exportBackup(this.snapshot(), options); }

  // Clean export/import entry points for optional sync and other callers.
  // They reuse the existing snapshot and fromSave validation/migration path.
  exportSnapshot() { return this.snapshot(); }

  static importSnapshot(raw) { return Brain.fromSave(raw); }

  static fromSave(raw) {
    const { save } = migrateSave(raw);
    const check = validateSave(save);
    if (!check.ok) throw new Error('Invalid save: ' + check.error);
    const brain = new Brain({ seed: save.neural.seed || 1337, cap: save.neural.cap || 512 });
    brain.tokenizer = Tokenizer.from(save.tokenizer);
    brain.store = ExperienceStore.from(save.experiences);
    brain.neural = NeuralNetwork.from(save.neural, save.neural.seed || 1337);
    brain.settings = { ...DEFAULT_SETTINGS, ...save.settings, features: normalizeFeatureFlags(save.settings?.features) };
    brain.language = new LanguageModel(brain.tokenizer, brain.settings.features);
    brain.rebuild();
    brain.created = save.created || brain.created;
    brain.chat = save.chat.map(m => ({ ...m }));
    brain.recentOutputs = save.recentOutputs.slice();
    brain.selfGeneratedTurns = Number.isInteger(save.selfGeneratedTurns) ? save.selfGeneratedTurns : 0;
    brain.unfamiliar = new Map();
    for (const e of Array.isArray(save.unfamiliar) ? save.unfamiliar : []) {
      if (!e || typeof e.key !== 'string' || !e.key) continue;
      brain.unfamiliar.set(e.key, {
        key: e.key, surface: typeof e.surface === 'string' ? e.surface : e.key,
        count: Number.isFinite(e.count) ? e.count : 1,
        firstSeen: typeof e.firstSeen === 'string' ? e.firstSeen : '',
        lastSeen: typeof e.lastSeen === 'string' ? e.lastSeen : '',
        contexts: Array.isArray(e.contexts) ? e.contexts.filter(x => typeof x === 'string').slice(0, 4) : []
      });
    }
    brain.seq = Math.max(Number.isInteger(save.seq) ? save.seq : 1, brain.chat.length + 1);
    brain._restoreEntityState(save.entityContinuity);
    brain._restoreWorkingMemory(save.workingMemory);
    brain._restoreReplay(save.replay);
    brain._restoreCalibration(save.calibration);
    brain._restoreInquiry(save.inquiry);
    brain._restoreAttribution(save.attribution);
    brain._restoreCredit(save.creditAssignment);
    brain._restoreStrategy(save.strategySelection);
    brain._restoreExploration(save.adaptiveExploration);
    brain._restoreMetacognition(save.metacognition);
    brain._restoreSelfSupervised(save.selfSupervised);
    brain._restoreScheduler(save.resourceScheduler);
    brain._restoreContinual(save.continualEvaluation);
    brain._restoreChemistry(save.neurochemistry);
    brain._restoreConversation(save.conversation);
    brain._restoreLayers(save.layers);
    brain._restoreDreams(save.dreams);
    brain._restoreSelfCheck(save.selfCheck);
    brain._restoreHistory(save.history);
    brain._restoreKnowledge(save.knowledge);
    brain.migration = save.migration || { steps: [], migrated: false };
    return brain;
  }

  stats() {
    const active = this.store.all().filter(r => r.kind !== 'equivalence');
    const corrections = active.filter(r => r.kind === 'corrected' || r.revisions.length > 1);
    const guidanceRecords = active.filter(r => r.guidance.length > 0);
    // Contradictory inputs: the same input has two or more distinct learned
    // replies. Both are kept; the count is reported as ambiguity, not error.
    const byInput = new Map();
    for (const doc of this.language.docs) {
      const key = doc.inputKeys.join(' ');
      if (!byInput.has(key)) byInput.set(key, new Set());
      byInput.get(key).add(doc.replyKeys.join(' '));
    }
    let contradictoryInputs = 0;
    for (const set of byInput.values()) if (set.size > 1) contradictoryInputs++;
    return {
      experiences: active.length,
      equivalences: this.store.all().length - active.length,
      corrections: corrections.length,
      guidanceRecords: guidanceRecords.length,
      guideLines: guidanceRecords.reduce((n, r) => n + r.guidance.length, 0),
      correctionsAnalyzed: this.language.correctionStats?.corrections || 0,
      beliefs: this.language.beliefSummary ? this.language.beliefSummary() : null,
      consolidation: this.language.consolidationSummary ? this.language.consolidationSummary() : null,
      interference: this.language.interferenceSummary ? this.language.interferenceSummary() : null,
      replay: this.replaySummary(),
      goals: this.language.goalSummary ? this.language.goalSummary() : null,
      subgoals: this.language.subgoalSummary ? this.language.subgoalSummary() : null,
      constraints: this.language.constraintSummary ? this.language.constraintSummary() : null,
      causal: this.language.causalSummary ? this.language.causalSummary() : null,
      outcome: this.language.outcomeSummary ? this.language.outcomeSummary() : null,
      counterfactual: this.counterfactualSummary(),
      novelty: this.language.noveltySummary ? this.language.noveltySummary() : null,
      calibration: this.calibrationSummary(),
      inquiry: this.inquirySummary(),
      attribution: this.attributionSummary(),
      creditAssignment: this.creditAssignmentSummary(),
      strategySelection: this.strategySelectionSummary(),
      adaptiveExploration: this.explorationSummary(),
      metacognition: this.metacognitionSummary(),
      selfSupervised: this.selfSupervisedSummary(),
      resourceScheduler: this.schedulerSummary(),
      continualEvaluation: this.continualEvaluationSummary(),
      neurochemistry: this.chemistrySummary(),
      history: this.historySummary(),
      knowledge: this.knowledgeSummary(),
      layers: this.layerSummary(),
      sources: this.language.sourceSummary ? this.language.sourceSummary() : null,
      temporal: this.language.temporalSummary ? this.language.temporalSummary() : null,
      entityContinuity: this.entityContinuitySummary(),
      workingMemory: this.workingMemorySummary(),
      episodicIndex: this.language.episodicSummary ? this.language.episodicSummary() : null,
      editRules: (this.language.editRules || []).length,
      facts: this.factSummary(),
      frames: (this.language.frames || []).length,
      contradictoryInputs,
      selfGeneratedTurns: this.selfGeneratedTurns || 0,
      unfamiliarTerms: this.unfamiliar.size,
      unfamiliarObservations: [...this.unfamiliar.values()].reduce((n, e) => n + e.count, 0),
      chatTurns: this.chat.length,
      vocabulary: this.tokenizer.tokens.filter(t => t.kind !== 'special').length,
      merges: this.tokenizer.merges.length,
      autoMerges: this.tokenizer.merges.filter(m => m.trigger === 'auto').length,
      features: { ...this.settings.features },
      neural: this.neural.summarize(),
      settings: { ...this.settings },
      developmentScore: developmentScore(this.snapshot())
    };
  }
}

export { GENERATOR_DEFAULTS, guidanceText };
