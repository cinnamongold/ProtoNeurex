// Single source of truth for the owner-facing Features panel.
// FEATURE_KEYS in features.js defines the runtime flags; every flag must have
// exactly one catalog entry here, in one of the nine theme groups.

export const FEATURE_GROUPS = Object.freeze([
  {
    id: 'representation-senses',
    title: 'Representation and senses',
    items: [
      { key: 'subwordInduction', number: '01', name: 'Subword induction', description: 'Learns common letter groups as reusable word pieces and uses them to compare words.' },
      { key: 'distributionalConcepts', number: '02', name: 'Distributional concepts', description: 'Builds concept weights from which words appear in similar contexts, using PPMI when on.' },
      { key: 'senseSeparation', number: '03', name: 'Sense separation', description: 'Keeps separate senses of the same word and picks the sense that fits recent context.' },
      { key: 'conceptAbstraction', number: '04', name: 'Concept abstraction', description: 'Groups related concepts into broader classes and uses those classes to match new wording.' }
    ]
  },
  {
    id: 'relations-composition',
    title: 'Relations and composition',
    items: [
      { key: 'typedRelations', number: '05', name: 'Typed relations', description: 'Learns typed links between concepts from repeated sentence shapes and uses them as evidence.' },
      { key: 'compositionalBinding', number: '06', name: 'Compositional binding', description: 'Binds repeated references in a phrase to different roles so a reply can be composed from them.' },
      { key: 'phraseDiscovery', number: '07', name: 'Phrase discovery', description: 'Finds repeated word phrases and slot frames in taught examples and reuses them in replies.' },
      { key: 'latentRoles', number: '08', name: 'Latent roles', description: 'Learns positions that act as roles in repeated phrases, even when the role word changes.' },
      { key: 'agreementInduction', number: '09', name: 'Agreement induction', description: 'Learns which nearby filler words depend on which cue words and uses that agreement in replies.' },
      { key: 'analogyMapping', number: '10', name: 'Analogical mapping', description: 'Transfers a learned relation pattern from one pair of words to another pair with a shared anchor.' }
    ]
  },
  {
    id: 'evidence-belief',
    title: 'Evidence and belief',
    items: [
      { key: 'multiHopAggregation', number: '11', name: 'Multi-hop evidence', description: 'Follows linked evidence across up to three steps to score a reply.' },
      { key: 'contradictionDetection', number: '12', name: 'Contradiction detection', description: 'Flags taught inputs that have conflicting replies and marks the conflict in scoring.' },
      { key: 'beliefRevision', number: '13', name: 'Belief revision', description: 'When a reply is corrected, keeps the old reply but lowers its score and tracks the revision.' },
      { key: 'sourceReliability', number: '14', name: 'Source reliability', description: 'Tracks which teaching sources led to corrections and adjusts how much each source is trusted.' },
      { key: 'temporalKnowledge', number: '15', name: 'Temporal knowledge', description: 'Indexes explicit dates in taught text and answers questions about an earlier point in time.' }
    ]
  },
  {
    id: 'memory',
    title: 'Memory',
    items: [
      { key: 'entityContinuity', number: '16', name: 'Entity continuity', description: 'Tracks recent entities and keeps the current subject active across nearby turns.' },
      { key: 'workingMemory', number: '17', name: 'Working memory', description: 'Keeps recent goals, entities and unresolved points in mind for a few turns and decays old ones.' },
      { key: 'episodicIndexing', number: '18', name: 'Episodic indexing', description: 'Builds a key posting index so candidate replies can be found without scanning every taught record.' },
      { key: 'semanticConsolidation', number: '19', name: 'Semantic consolidation', description: 'Adds shared-concept links between learned entries so related entries support each other in scoring.' },
      { key: 'interferenceManagement', number: '20', name: 'Interference management', description: 'Spots competing taught entries that share context and protects the earlier established reply.' },
      { key: 'spacedReplay', number: '21', name: 'Spaced replay', description: 'Schedules small internal replays of weaker or corrected examples and boosts their reply key briefly.' }
    ]
  },
  {
    id: 'uncertainty-goals',
    title: 'Uncertainty and goals',
    items: [
      { key: 'noveltyDetection', number: '22', name: 'Novelty detection', description: 'Marks prompts that contain many unseen words as novel and adjusts the choice and temperature.' },
      { key: 'calibratedUncertainty', number: '23', name: 'Calibrated uncertainty', description: 'Estimates confidence for a reply and shows the best candidate normally while keeping alternatives in details when evidence is weak.' },
      { key: 'informationSeeking', number: '24', name: 'Information seeking', description: 'Asks a learned clarification question when two plausible replies remain and tracks the answer.' },
      { key: 'goalInference', number: '25', name: 'Goal inference', description: 'Infers the likely reply objective from learned patterns and softly boosts candidates that fit it.' },
      { key: 'subgoalDecomposition', number: '26', name: 'Subgoal decomposition', description: 'Finds learned ways to break a request into ordered subgoals and checks that candidates cover them.' },
      { key: 'constraintPropagation', number: '27', name: 'Constraint propagation', description: 'Learns lexical rules and implications and propagates them to check candidate constraints or conflicts.' },
      { key: 'counterfactualReasoning', number: '28', name: 'Counterfactual reasoning', description: 'Handles explicit counterfactual requests by building a temporary copy of the brain and testing a change.' },
      { key: 'causalHypothesisLearning', number: '29', name: 'Causal hypothesis learning', description: 'Learns statistical causal hypotheses from contrasting examples and uses them to adjust close candidates.' },
      { key: 'outcomePrediction', number: '30', name: 'Outcome prediction', description: 'Predicts likely outcomes from earlier transition patterns and abstains when the evidence is too thin.' }
    ]
  },
  {
    id: 'self-learning-control',
    title: 'Self-learning and control',
    items: [
      { key: 'candidateCompetition', number: '31', name: 'Candidate competition', description: 'Runs several simple evidence voters over close candidates and combines their scores.' },
      { key: 'iterativeRefinement', number: '32', name: 'Iterative refinement', description: 'Re-ranks generated candidates with structural key checks before choosing a reply.' },
      { key: 'errorAttribution', number: '33', name: 'Error attribution', description: 'When a reply is corrected, finds the words that were probably wrong and records where the error came from.' },
      { key: 'crossTurnCredit', number: '34', name: 'Cross-turn credit', description: 'Assigns credit or blame to recent decisions and keys when a later turn gets a correction or confirmation.' },
      { key: 'strategySelection', number: '35', name: 'Strategy selection', description: 'Learns which reply strategy works best for each kind of request and selects it with a small data pool.' },
      { key: 'adaptiveExploration', number: '36', name: 'Adaptive exploration', description: 'Changes how many candidates are tried and how random the choice is, based on novelty and recent outcomes.' },
      { key: 'metacognitiveFailureDetection', number: '37', name: 'Metacognitive failure detection', description: 'Runs simple statistical checks to flag likely failures and applies a small score penalty.' },
      { key: 'selfSupervisedLearning', number: '38', name: 'Self-supervised learning', description: 'Learns likely neighbouring word pairs from user turns and taught examples and uses them as soft evidence.' },
      { key: 'resourceAwareScheduling', number: '39', name: 'Resource-aware scheduling', description: 'Plans how much work each inference stage may use under a budget and adjusts later plans from outcomes.' },
      { key: 'continualEvaluation', number: '40', name: 'Continual evaluation', description: 'Makes automatic checkpoints, re-runs small tasks to check for regressions and can roll back a harmful update.' },
      { key: 'historyUndo', number: '55', name: 'History and undo', description: 'Keeps a short list of learning actions and lets you undo the newest safe action.' },
      { key: 'knowledgeSearch', number: '56', name: 'Knowledge search', description: 'Searches learned pairs, facts, chains, words and chat turns, and pins a few items for quick reach.' },
      { key: 'readableBrainFile', number: '57', name: 'Readable brain file', description: 'Exports a small readable .pnz.json file with your taught pairs, facts, words and pins for import, merge or replace.' }
      ,{ key: 'dreamTopics', number: '58', name: 'Dream topics', description: 'Dreams up a playful question from two or three learned pieces, opens its own bounded thread and lists it in Knowledge.' }
      ,{ key: 'dreamsInSeparateMenu', number: '59', name: 'Dreams in a separate menu', description: 'Keeps each dream in its own thread with its own reply box. Off adds dreams to the main chat instead.' }
    ]
  },
  {
    id: 'language-honesty',
    title: 'Language honesty',
    items: [
      { key: 'negativepolarity', number: '41', name: 'Negative polarity and tense', description: 'Stores negative statements as negative, refuses conflicts and says when a question is past or future.' },
      { key: 'conversationallearning', number: '45', name: 'Conversational learning', description: 'Learns words, forms, sentence patterns, tone and reply-kind wording from ordinary owner chat, and picks up candidate facts with one clarifying question when unclear.' },
      { key: 'layeredreplies', number: '46', name: 'Layered replies', description: 'Keeps each taught or fixed reply as a layer with its circumstance, picks the most specific matching layer and asks when two equal layers disagree.' },
      { key: 'timefacts', number: '51', name: 'Facts over time', description: 'Stores stated times and changes beside old values, refuses same-time conflicts and answers only from facts matching the asked time.' },
      { key: 'followupquestions', number: '52', name: 'Follow-up questions', description: 'Resolves what about and pronoun follow-ups from recent turns only when one taught subject matches, and abstains when the reference is unclear.' },
      { key: 'whyanswers', number: '53', name: 'Why explanations', description: 'Explains the last answer from its taught facts, chain hops, time label or turn, in a learned explanation reply kind.' },
      { key: 'selfcheck', number: '54', name: 'Second-path self-check', description: 'Re-derives comparison, quantity, percent and time answers by a second route, names both paths in lineage and abstains on disagreement.' }
    ]
  },
  {
    id: 'reasoning',
    title: 'Reasoning',
    items: [
      { key: 'transitivecomparison', number: '42', name: 'Transitive comparison', description: 'Infers safe comparison chains on one scale and shows the chain it used.' },
      { key: 'categoryinference', number: '43', name: 'Category inference', description: 'Infers safe category links and category properties and shows the chain it used.' },
      { key: 'quantityreasoning', number: '44', name: 'Quantity reasoning', description: 'Handles taught numbers with units, same-family conversion and safe sums or differences.' },
      { key: 'percentreasoning', number: '48', name: 'Percent reasoning', description: 'Works out safe percentages from taught numbers, percent changes and percent-versus-number comparisons.' }
      ,{ key: 'quantifierreasoning', number: '49', name: 'Quantifier rules', description: 'Uses taught all, most, some and no rules, keeps weak words weak and refuses cycles or contradictions.' }
      ,{ key: 'estimatereasoning', number: '50', name: 'Loose numbers and bounds', description: 'Keeps about and bounded numbers loose in answers, carries bounds through arithmetic and refuses contradictory bounds.' }
    ]
  },
  {
    id: 'chemistry',
    title: 'Chemistry',
    items: [
      { key: 'neurochemistry', number: 'Extra', name: 'Neurochemistry', description: 'Adds a bounded neuromodulator layer that changes the learning rate, temperature and neural reward.' }
    ]
  }
]);

export const FEATURE_PANEL_ITEMS = Object.freeze(
  FEATURE_GROUPS.flatMap(group => group.items.map(item => Object.freeze({ ...item, group: group.id, groupTitle: group.title })))
);

const SUMMARY_READOUTS = {
  distributionalConcepts: b => b.language.conceptSummary().mode,
  senseSeparation: b => b.language.senseSummary().mode,
  conceptAbstraction: b => b.language.abstractionSummary().mode,
  typedRelations: b => b.language.relationSummary().mode,
  compositionalBinding: b => b.language.bindingSummary().mode,
  phraseDiscovery: b => b.language.phraseSummary().mode,
  latentRoles: b => b.language.latentRoleSummary().mode,
  agreementInduction: b => b.language.agreementSummary().mode,
  analogyMapping: b => b.language.analogySummary().mode,
  multiHopAggregation: b => b.language.multiHopSummary([]).mode,
  contradictionDetection: b => b.language.contradictionSummary().mode,
  beliefRevision: b => b.language.beliefSummary().mode,
  sourceReliability: b => b.language.sourceSummary().mode,
  temporalKnowledge: b => b.language.temporalSummary().mode,
  entityContinuity: b => b.entityContinuitySummary().mode,
  workingMemory: b => b.workingMemorySummary().mode,
  episodicIndexing: b => b.language.episodicSummary().mode,
  semanticConsolidation: b => b.language.consolidationSummary().mode,
  interferenceManagement: b => b.language.interferenceSummary().mode,
  spacedReplay: b => b.replaySummary().mode,
  noveltyDetection: b => b.language.noveltySummary().mode,
  calibratedUncertainty: b => b.calibrationSummary().mode,
  informationSeeking: b => b.inquirySummary().mode,
  goalInference: b => b.language.goalSummary().mode,
  subgoalDecomposition: b => b.language.subgoalSummary().mode,
  constraintPropagation: b => b.language.constraintSummary().mode,
  counterfactualReasoning: b => b.counterfactualSummary().mode,
  causalHypothesisLearning: b => b.language.causalSummary().mode,
  outcomePrediction: b => b.language.outcomeSummary().mode,
  errorAttribution: b => b.attributionSummary().mode,
  crossTurnCredit: b => b.creditAssignmentSummary().mode,
  strategySelection: b => b.strategySelectionSummary().mode,
  adaptiveExploration: b => b.explorationSummary().mode,
  metacognitiveFailureDetection: b => b.metacognitionSummary().mode,
  selfSupervisedLearning: b => b.selfSupervisedSummary().mode,
  resourceAwareScheduling: b => b.schedulerSummary().mode,
  continualEvaluation: b => b.continualEvaluationSummary().mode
};

// Live hint shown on each row. Most rows read an existing Brain summary mode
// or state value; rows without a meaningful live metric read the flag from
// the Brain itself, so the panel never keeps its own copy.
export function featureReadout(brain, key) {
  if (typeof SUMMARY_READOUTS[key] === 'function') return String(SUMMARY_READOUTS[key](brain));
  if (key === 'subwordInduction') {
    const enabled = !!brain.tokenizer?.auto?.enabled;
    return enabled ? 'auto-merges on' : 'off';
  }
  if (key === 'negativepolarity') {
    const negative = (brain.factEntries || []).filter(f => f.polarity === 'negative').length;
    return (brain.settings.features.negativepolarity ? 'on' : 'off') + ' · ' + negative + ' negative ' + (negative === 1 ? 'fact' : 'facts');
  }
  if (key === 'transitivecomparison') {
    const summary = brain.comparisonSummary ? brain.comparisonSummary() : { chainsReady: 0 };
    return (brain.settings.features.transitivecomparison ? 'on' : 'off') + ' · ' + summary.chainsReady + ' ' +
      (summary.chainsReady === 1 ? 'chain' : 'chains') + ' ready';
  }
  if (key === 'conversationallearning') {
    const summary = brain.conversationSummary ? brain.conversationSummary() : { ownerMessages: 0 };
    const n = summary.ownerMessages || 0;
    return (brain.settings.features.conversationallearning ? 'on' : 'off') + ' · ' + n + ' chat ' + (n === 1 ? 'turn' : 'turns');
  }
  if (key === 'layeredreplies') {
    const summary = brain.layerSummary ? brain.layerSummary() : { totalLayers: 0 };
    const n = summary.totalLayers || 0;
    return (brain.settings.features.layeredreplies ? 'on' : 'off') + ' · ' + n + ' ' + (n === 1 ? 'layer' : 'layers');
  }
  if (key === 'timefacts') {
    const summary = brain.timeFactsSummary ? brain.timeFactsSummary() : { timeFacts: 0 };
    const n = summary.timeFacts || 0;
    return (brain.settings.features.timefacts ? 'on' : 'off') + ' · ' + n + ' time ' + (n === 1 ? 'fact' : 'facts');
  }
  if (key === 'followupquestions') {
    const summary = brain.followUpSummary ? brain.followUpSummary() : { resolved: 0 };
    const n = summary.resolved || 0;
    return (brain.settings.features.followupquestions ? 'on' : 'off') + ' · ' + n + ' follow-up ' + (n === 1 ? 'answer' : 'answers');
  }
  if (key === 'whyanswers') {
    const n = brain.whySummary ? brain.whySummary().explained || 0 : 0;
    return (brain.settings.features.whyanswers ? 'on' : 'off') + ' · ' + n + ' ' + (n === 1 ? 'explanation' : 'explanations');
  }
  if (key === 'selfcheck') {
    const summary = brain.selfCheckSummary ? brain.selfCheckSummary() : { checked: 0, disagreements: [] };
    const n = summary.checked || 0;
    return (brain.settings.features.selfcheck ? 'on' : 'off') + ' · ' + n + ' ' + (n === 1 ? 'check' : 'checks');
  }
  if (key === 'categoryinference') {
    const summary = brain.categorySummary ? brain.categorySummary() : { categoryLinks: 0 };
    return (brain.settings.features.categoryinference ? 'on' : 'off') + ' · ' + summary.categoryLinks + ' category ' +
      (summary.categoryLinks === 1 ? 'link' : 'links');
  }
  if (key === 'quantityreasoning') {
    const summary = brain.quantitySummary ? brain.quantitySummary() : { quantities: 0 };
    return (brain.settings.features.quantityreasoning ? 'on' : 'off') + ' · ' + summary.quantities + ' ' +
      (summary.quantities === 1 ? 'quantity' : 'quantities');
  }
  if (key === 'percentreasoning') {
    const summary = brain.percentSummary ? brain.percentSummary() : { percentFacts: 0 };
    return (brain.settings.features.percentreasoning ? 'on' : 'off') + ' · ' + summary.percentFacts + ' ' +
      (summary.percentFacts === 1 ? 'percent fact' : 'percent facts');
  }
  if (key === 'quantifierreasoning') {
    const summary = brain.quantifierSummary ? brain.quantifierSummary() : { rules: 0 };
    return (brain.settings.features.quantifierreasoning ? 'on' : 'off') + ' · ' + summary.rules + ' ' +
      (summary.rules === 1 ? 'rule' : 'rules');
  }
  if (key === 'estimatereasoning') {
    const summary = brain.estimateSummary ? brain.estimateSummary() : { estimates: 0 };
    return (brain.settings.features.estimatereasoning ? 'on' : 'off') + ' · ' + summary.estimates + ' ' +
      (summary.estimates === 1 ? 'estimate' : 'estimates');
  }
  if (key === 'neurochemistry') {
    const summary = brain.chemistrySummary();
    return summary.mode === 'off' ? 'off' : summary.mode + ' · DA ' + Number(summary.levels.dopamine).toFixed(2);
  }
  if (key === 'historyUndo') {
    const summary = brain.historySummary ? brain.historySummary() : { entryCount: 0 };
    return (brain.settings.features.historyUndo ? 'on' : 'off') + ' · ' + (summary.entryCount || 0) + ' ' + ((summary.entryCount || 0) === 1 ? 'entry' : 'entries');
  }
  if (key === 'knowledgeSearch') {
    const summary = brain.knowledgeSummary ? brain.knowledgeSummary() : { pinnedCount: 0 };
    const count = summary.pinnedCount || 0;
    return (brain.settings.features.knowledgeSearch ? 'on' : 'off') + ' · ' + count + ' pinned';
  }
  if (key === 'readableBrainFile') {
    return brain.settings.features.readableBrainFile ? 'on · readable file' : 'off · old blob';
  }
  if (key === 'dreamTopics') {
    const count = brain.dreamSummary ? brain.dreamSummary().count : 0;
    return (brain.settings.features.dreamTopics !== false ? 'on' : 'off') + ' · ' + count + ' ' + (count === 1 ? 'dream' : 'dreams');
  }
  if (key === 'dreamsInSeparateMenu') {
    return brain.settings.features.dreamsInSeparateMenu ? 'on · separate threads' : 'off · in main chat';
  }
  return brain.settings.features[key] ? 'on' : 'off';
}
