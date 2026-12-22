// Shared defaults and small pure helpers for the intelligence features
// (01-06). All feature state is derived from the experience store and
// tokenizer; these flags only choose which derived paths are active.

export const FEATURE_KEYS = Object.freeze([
  'subwordInduction',
  'distributionalConcepts',
  'senseSeparation',
  'conceptAbstraction',
  'typedRelations',
  'compositionalBinding',
  'phraseDiscovery',
  'latentRoles',
  'agreementInduction',
  'analogyMapping',
  'multiHopAggregation',
  'contradictionDetection',
  'beliefRevision',
  'sourceReliability',
  'temporalKnowledge',
  'entityContinuity',
  'workingMemory',
  'episodicIndexing',
  'semanticConsolidation',
  'interferenceManagement',
  'spacedReplay',
  'noveltyDetection',
  'calibratedUncertainty',
  'informationSeeking',
  'goalInference',
  'subgoalDecomposition',
  'constraintPropagation',
  'counterfactualReasoning',
  'causalHypothesisLearning',
  'outcomePrediction',
  'candidateCompetition',
  'iterativeRefinement',
  'errorAttribution',
  'crossTurnCredit',
  'strategySelection',
  'adaptiveExploration',
  'metacognitiveFailureDetection',
  'selfSupervisedLearning',
  'resourceAwareScheduling',
  'continualEvaluation',
  'negativepolarity',
  'transitivecomparison',
  'categoryinference',
  'quantityreasoning',
  'percentreasoning',
  'quantifierreasoning',
  'estimatereasoning',
  'conversationallearning',
  'layeredreplies',
  'timefacts',
  'followupquestions',
  'whyanswers',
  'selfcheck',
  'neurochemistry',
  'historyUndo',
  'knowledgeSearch',
  'readableBrainFile',
  'dreamTopics',
  'dreamsInSeparateMenu'
]);

export const FEATURE_DEFAULTS = Object.freeze({
  subwordInduction: true,
  distributionalConcepts: true,
  senseSeparation: true,
  conceptAbstraction: true,
  typedRelations: true,
  compositionalBinding: true,
  phraseDiscovery: true,
  latentRoles: true,
  agreementInduction: true,
  analogyMapping: true,
  multiHopAggregation: true,
  contradictionDetection: true,
  beliefRevision: true,
  sourceReliability: true,
  temporalKnowledge: true,
  entityContinuity: true,
  workingMemory: true,
  episodicIndexing: true,
  semanticConsolidation: true,
  interferenceManagement: true,
  spacedReplay: true,
  noveltyDetection: true,
  calibratedUncertainty: true,
  informationSeeking: true,
  goalInference: true,
  subgoalDecomposition: true,
  constraintPropagation: true,
  counterfactualReasoning: true,
  causalHypothesisLearning: true,
  outcomePrediction: true,
  candidateCompetition: true,
  iterativeRefinement: true,
  errorAttribution: true,
  crossTurnCredit: true,
  strategySelection: true,
  adaptiveExploration: true,
  metacognitiveFailureDetection: true,
  selfSupervisedLearning: true,
  resourceAwareScheduling: true,
  continualEvaluation: true,
  negativepolarity: true,
  transitivecomparison: true,
  categoryinference: true,
  quantityreasoning: true,
  percentreasoning: true,
  quantifierreasoning: true,
  estimatereasoning: true,
  conversationallearning: true,
  layeredreplies: true,
  timefacts: true,
  followupquestions: true,
  whyanswers: true,
  selfcheck: true,
  neurochemistry: true,
  historyUndo: true,
  knowledgeSearch: true,
  readableBrainFile: true,
  dreamTopics: true,
  dreamsInSeparateMenu: false
});

export function normalizeFeatureFlags(raw) {
  const out = { ...FEATURE_DEFAULTS };
  if (raw && typeof raw === 'object') {
    for (const k of FEATURE_KEYS) if (typeof raw[k] === 'boolean') out[k] = raw[k];
  }
  return out;
}

export function sparseCosine(a, b) {
  if (!a || !b || !a.size || !b.size) return 0;
  let dot = 0, na = 0, nb = 0;
  for (const [k, v] of a) {
    na += v * v;
    if (b.has(k)) dot += v * b.get(k);
  }
  for (const v of b.values()) nb += v * v;
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

export function topEntries(map, limit = 5) {
  if (!map) return [];
  const list = map instanceof Map ? [...map] : Object.entries(map);
  return list.sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, limit);
}

// Structural temporal query parser: recognizes an ISO-like date/time anywhere
// in a prompt, extracts it as a query timestamp, and strips it from the
// content text. No word is treated as a tense cue; without an explicit date
// the query stays a current-state query. Invalid dates are left untouched.
export function parseTemporalQuery(raw) {
  const str = String(raw ?? '');
  const m = str.match(/\b(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?)\b/);
  if (!m) return { text: str, queryTime: null, queryText: null };
  const iso = m[1].includes(' ') ? m[1].replace(' ', 'T') : m[1];
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return { text: str, queryTime: null, queryText: null };
  const base = str.replace(m[0], ' ').replace(/\s+/g, ' ').trim();
  if (!base) return { text: str, queryTime: null, queryText: null };
  return { text: base, queryTime: ms, queryText: m[1] };
}
