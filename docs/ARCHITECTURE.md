# Architecture: Protoneuronz Next

This is a new build, written from scratch. It uses the same UI spirit as upstream ProtoNeuronz
(dark chat shell, neuron map, memory browser, settings, Advanced Lab), but the learner is organised
around one owner per kind of learned state and shared evidence records. It has no external model,
no API, no CDN asset and no authored dialogue in production code.

Phase 1 delivered the foundations. Phase 2 delivered the Core Overhaul (all 13 spec items); see
[docs/PHASE2_REPORT.md](PHASE2_REPORT.md) for the requirement map, metrics, ablation results and
limits. Phase 3 delivered stress testing and hardening (learning curve, 13 break scenarios,
regressions and weak-spot fixes); see [docs/STRESS_REPORT.md](STRESS_REPORT.md). Phase 4 has
delivered intelligence features 01–06, Phase 5 delivered features 07–12 (hierarchical phrase
discovery, latent grammatical roles, agreement/dependency induction, analogical mapping, multi-hop
evidence aggregation, contradiction detection) plus an exact-wording alignment pass over 01–06, and
Phase 6 delivered features 13–18 (belief revision, source reliability learning, temporal knowledge,
entity continuity, working memory, episodic memory indexing) plus feature 04/11 regression fixes;
Phase 7 delivered features 19–24 (semantic consolidation, interference management, spaced internal
replay, novelty detection, calibrated uncertainty, information-seeking behavior); Phase 8 delivered
features 25–30 (goal inference from evidence, subgoal decomposition, constraint propagation,
counterfactual reasoning, causal hypothesis learning, bounded outcome prediction); Phase 9 delivered
features 31–36 (internal candidate competition, iterative response refinement, error attribution,
credit assignment across turns, learned strategy selection, adaptive exploration); Phase 10
delivered features 37–40 (metacognitive failure detection, incremental self-supervised learning,
resource-aware inference scheduling, continual evaluation and rollback). An owner-extra
neuromodulator/chemistry layer (`src/chemistry.js`, flag `neurochemistry`) sits beside these
features and modifies real selection temperature, candidate support/attention factors and neural
feedback reward. See [docs/FEATURES.md](FEATURES.md) for contracts, ablations, controls and limits,
and [docs/CHEMISTRY.md](CHEMISTRY.md) with [docs/CHEMISTRY_RESEARCH.md](CHEMISTRY_RESEARCH.md) for
the chemistry design and sources. An owner-extra web search adapter (`src/web.js`, flag
`websearch`, runtime-only optional proxy) sits beside these features: all remote URLs and fetch
access in production code live there, facts are learned as literal untrusted data with provenance
into the experience store, and the rest of the brain stays offline. See
[docs/SEARCH.md](SEARCH.md). Phase 4
surfaces/packaging remains planned work; nothing here pretends it is finished.

## 1. Authoritative owners of learned state

| Learned state | Authoritative owner | File | Notes |
|---|---|---|---|
| Vocabulary, stable token ids, characters, words, subword merges, pair counts, word counts/observation counter | `Tokenizer` | `src/tokenizer.js` | IDs are append-only. `decode(encode(text)) === text` for any text whose characters are learnable. New words are added as word tokens; feature 01 induces subword merges automatically during `observe()` from observed character-pair frequencies (bounded word counts/merges, merge provenance `{id,a,b,text,count,trigger,at,frequency,compressionGain,contexts,contextDiversity,wordTypes,prefixTypes,suffixTypes,interiorTypes,score,interpretation}`; a stem-prefix interpretation guard rejects suffix-only/suffix-dominant fragments and persists `rejectedMerges` with `subwordReport()`) and can be toggled with `setAutoSubwords`. Versioned serialization (`version: 3`) with idempotent v1/v2 migration that keeps old IDs. |
| Experiences: taught examples, corrections, original replies, revision lineage, differential correction analyses, contextual scope, guidance records, confirmations/support, provenance, withdrawal audit | `ExperienceStore` | `src/experiences.js` | Single source of truth for user knowledge. Guidance is parsed out before storage. Corrections never delete the original reply; `support` counts confirmations, not edits; each real text change stores an analysis (spans with left/right context) in `corrections[]`, bounded to 32 entries per record. Withdrawn records stay for audit (`withdrawn`, `withdrawnAt`, `withdrawnReason`) and stop teaching/winning. Equivalences are stored as records with `kind: 'equivalence'`. |
| Synaptic weights, neuron state, eligibility traces, dopamine, learned readout weights | `NeuralNetwork` (SNN + readout) | `src/neural.js` | LIF spiking cells (160–768, 12 synapses each), reward-modulated eligibility plasticity, and a learned sparse linear readout `tokenId → weights over neurons`. `learnSequence` runs a prompt-context→reply-token association phase (`learnPromptReply`) before next-token sequence learning, using deterministic negative tokens. Code cells depend only on the stable token id. |
| Settings, chat transcript, recent-output signatures (repetition context), sequence counter, bounded entity-continuity and working-memory conversation state, spaced replay schedule, calibration predictions/outcomes, inquiry outcomes/pending question, attribution/credit/strategy/exploration outcome state, bounded web-search counters/last status (memory-only runtime proxy endpoint/key are deliberately not persisted) | `Brain` | `src/brain.js` | Chat is UI history, not evidence. Recent output signatures are a bounded window used only for the repetition penalty. Entity turns (last 4, <=12 entities), working memory (<=6 goals, 12 entities, 6 unresolved, 12 resolved), replay schedule (<=64 entries, 2 replays/turn, 4 reps), calibration predictions and inquiry state (outcomes, pending, totals) are validated and persisted as optional snapshot fields; guidance never enters dialogue state. Features 25–30 add no persisted Brain-owned state: counterfactual evaluation is a temporary snapshot clone (`persisted:false`) and outcome predictions are rebuilt from derived transitions. Features 33–36 persist bounded outcome/evidence   state (attribution 24 events/64 keys/16 origins; credit 16 events/64 keys/8 decisions; strategy 24 events/32 contexts/12 families; exploration 24 events, recent window 12) with snapshot validation, round trip and redacted diagnostics; no raw dialogue text is stored in these summaries. Features 37, 38 and 39 add bounded Brain-owned state: metacognition (24 keyless events, no dialogue text), self-supervised adjacent-key relations (<=128 relations/32 observations, generated replies refused), and resource scheduler (<=24 events, budget level/max units and stage utility/counters). Feature 40 owns <=3 checkpoints, <=16 evaluations, <=6 held-out tasks and auto interval 16; checkpoint payload excludes continual state itself and rollback restores the payload while preserving continual history. |
| Derived language: n-gram counts, transition table, input↔reply associations, co-occurrence concept vectors (raw counts + lazy PPMI), context-clustered senses, abstract key classes with member links/exceptions, typed relations, positional substitution templates and bound multi-slot frames, phrase hierarchy/frames/followers, latent role frames, agreement frames with cue tables, analogical schemas/frames, provenance-aware multi-hop paths, scoped contradiction groups, belief claims and revision events, source reliability histories, temporal validity intervals, distributional context relations, episodic postings, consolidations, interference anchors, novelty key/pair statistics, inquiry frames, goal hypotheses, subgoal frames, constraint rules/implications, causal hypotheses, outcome state transitions, context associations, guidance evidence profiles, learned rewrite rules, canonical equivalence keys | `LanguageModel` | `src/language.js` | **Derived, never persisted.** Rebuilt from `ExperienceStore` + `Tokenizer` after corrections, deduped confirmations and equivalences. Feature state is lazily derived with dirty flags (`ensureConcepts`, `ensureSenses`, `ensureAbstractions`, `ensureRelations`, `ensurePhrases`, `ensureLatentRoles`, `ensureAgreement`, `ensureAnalogies`, `ensureContradictions`, `ensureEpisodicConceptIndex`; consolidation/interference/novelty/inquiry/goal/subgoal/constraint/causal/outcome stats rebuild through `_refreshStructure`) and toggled by `settings.features` via `src/features.js`; summaries expose provenance and diagnostics. Episodic postings update incrementally on append and rebuild on corrections/withdrawals. `goalCandidate`, `subgoalCandidate`, `constraintCandidate`,
   `causalCandidate`, `outcomeProfile`, strategy and exploration policies feed the generator/Brain
   real reply path (outcome predictions attach without reweighting; features 31–32 re-rank/refine
   candidate pools; features 33–34 attribution/credit factors; 35 strategy factors; 36 adaptive
   pool/temperature before seeded selection; 37 metacognitive profile penalty before temperature;
   38 self-supervised reply-key factor; 39 scheduler caps on retrieval docs, pool size, refinement
   rounds and consolidation before execution). Features 40 checkpoint/evaluation/rollback live in
   `Brain` over the same snapshot payload; `reset()` + full `rebuild()` remains the reference path. |

Transient state: neuron activity vector during one generation, candidate list, diagnostics for the
last turn. None of it is treated as durable evidence.

## 2. Shared evidence, provenance and confidence interfaces

Every learned item carries the same minimal shape:

```js
// Experience record (stored)
{
  id: 'exp_7',                       // stable, append-only
  kind: 'taught' | 'corrected' | 'equivalence',
  input, reply,                      // current dialogue only (guidance removed)
  originalReply,                     // first reply ever stored for this id
  guidance: [{ index, line, text, afterDialogueLine }],
  guidanceSource,                    // joined guidance text for token features
  context: { after },                // optional preceding-context restriction
  revisions: [{ at, reply, guidance, reason }],   // lineage, oldest first
  corrections: [{ at, revisionIndex, analysis }], // differential spans, contexts, magnitude (≤32)
  provenance: { origin, createdAt, updatedAt },
  support, confirmations: [at]
}
```

- **Candidate provenance** (`Brain.lastDiagnostics`, shown in Memory and Advanced Lab):
  `{ text, kind, origins, base, neural, guidance, assoc, coverage, repetition, final, verbatim, experiences[] }`.
  Each score component is the number used in the final product (see `src/generator.js`):
  `final = base × neuralFactor × guidanceFactor × associationFactor × coverageFactor × correctionFactor × contextFactor × senseFactor × repetition × verbatimFactor`,
  with `neuralFactor = 1 + 1.8·neural·neuralGain` (1 when mode is `off`),
  `guidanceFactor = 1 + guidanceGain·guidance`, `associationFactor = 1 + 0.9·assoc`,
  `coverageFactor = 1 + 0.6·max(0, coverage − max(1, bestVerbatimCoverage))`,
  `contextFactor = 1 + 0.22·context`, `senseFactor = 1 + senseGain·sense` (active-sense contrast
  evidence from feature 03), and a bounded correction factor that raises corrected forms in scope
  and lowers mistaken forms without banning them. Base scores for template/frame/relation
  candidates include abstraction class fit (feature 04) and relation gain (feature 05); bound
  multi-reference frames also get a binding factor (feature 06); phrase (07), latent role (08),
  agreement (09), analogy (10) and contradiction (12) factors plus aggregated multi-hop retrieval
  (11) extend the same product; Phase 6 adds belief (13), source reliability (14), temporal (15),
  entity-continuity (16) and working-memory (17) factors, while episodic indexing (18) selects
  candidate documents before scoring (`final` multiplies all factors and diagnostics expose
  `phrases`, `roles`, `agreements`, `analogies`, `paths`, `contradictions`, `beliefs`, `sources`,
  `temporal`, `entities`, `workingMemory`, `episodic`). `assoc` is learned input→reply co-occurrence
  evidence; `coverage` counts distinct input content keys present in the candidate reply, and the
  bonus only applies when a novel candidate covers more than any verbatim stored reply (and more than
  one key). Diagnostics also expose origins, relevance, correction evidence (applied rules, matches,
  mistakes), approximations, concept paths, and selection pool/temperature/confidence/margin/ambiguity.
- **Learning feedback report** (`brain.lastNeuralFeedback`): `{ mode, trained, stimulated, spikes,
  dopamine, synapseDelta, readoutDelta, readoutTokens, readoutError }`. Diagnostics show real counts
  from the actual computation, not narrative text.
- **Neural readout interface**: `stimulateIds(ids)` → `step(n, {plastic})` → `activity()` →
  `readoutScore(tokenId, activity)` (tanh-bounded). `learnSequence(promptIds, replyIds)` trains the
  readout with positive targets and sampled negatives and sends reward into synapses.
- **Ablation contract**: `settings.neuralMode` is one of `on`, `off` (readout unused, no network
  step, no feedback), `frozen` (forward activity only, no weight or readout updates), `shuffled`
  (same training and activity, but token→readout row lookup is permuted with the turn seed so
  learned token associations cannot line up with the prompt). Guidance gain is also a setting.
  Matched-state results are in `docs/PHASE2_REPORT.md` and `docs/ablation.phase2.json`.
- **Confidence**: Phase 1 exposes support, structural pattern support and evidence scores.
  Calibrated uncertainty (Spec 02 §23) is not implemented; no score is presented as a probability of
  correctness.

## 3. Data flow

### Teaching (Teach modal, Seeds sheet, `teach:` command)
1. `parseGuidance(text)` removes `#` lines (leading whitespace allowed) and turns `\#` at the start
   of a line into a literal leading `#` in dialogue. Guidance-only input returns
   `{ ok: false, reason: 'guidance-only' }` and creates no dialogue target.
2. `ExperienceStore.teach()` rejects an empty normalized input with `{ ok: false, reason: 'empty-input' }`,
   then dedupes identical examples by incrementing support and appending a confirmation.
3. `Tokenizer.observe()` learns dialogue characters and words; guidance text is tokenised with
   `Tokenizer.learn()` so guidance features exist, but it never enters dialogue counts.
4. New records call `LanguageModel.appendExperience()` to add evidence, refresh pattern support and
   edit rules; deduped confirmations, corrections and equivalences call `LanguageModel.rebuild()`.
5. `Brain._feedback()` runs the spiking network on content token ids (prompt then reply). Unless
   mode is `off`/`frozen`, `learnSequence` trains prompt→reply readout associations with sampled
   negative tokens and then sequence transitions with reward-modulated plasticity.

### Fix this answer
1. Double-click, double-tap (movement/selection guarded) or Enter on a correctable reply opens
   `#fixDialog` prefilled with the current reply (plus its guidance lines if any).
2. Cancel closes the dialog without calling the brain; state is unchanged.
3. Save calls `Brain.fixAnswer()` → `ExperienceStore.correct()`: keeps `originalReply`, appends a
   revision, updates the displayed text, and runs `analyzeCorrection` on the old→new reply (token and
   character alignment, LCS reorder detection, left/right context anchors, magnitude). The analysis
   is stored in `corrections[]` with its revision index. If the displayed reply came from one stored
   experience, that experience's lineage is extended; otherwise a new `corrected` record keeps the
   displayed reply as its original. Repeating the same correction is a no-op. Optional "Only after
   the previous message" sets `context.after`.
4. `_buildEditRules` groups rewrite evidence across experiences: repeated evidence promotes a
   context anchor to wildcard; narrow evidence stays contextual; contradictory inverse rules are
   flagged and down-weighted; major edits do not become rewrite rules. Tokenizer, derived language
   and neural feedback are updated once for a real change.

### Responding
1. Explicit commands first: `a = b` (equivalence), `teach: q => a`, arithmetic `calc:` / pure
   numeric expressions, and feature 28 `cf: assumption => reply ; prompt` isolated counterfactual
   evaluation. These are deterministic and exempt from exploration/repetition.
2. Otherwise `buildCandidates()` builds: substitution candidates from learned templates (fuzzy matches
   use subword-informed lexical similarity), multi-slot frame candidates (only frames with at least
   one fixed content token; feature 06 binds repeated reply references and repeated input
   variables, rejecting inconsistent bindings), typed relation candidates with open object slots
   (feature 05), phrase-frame candidates with learned phrase units/followers (07), latent-role
   frames with open arguments and closed anchors (08), agreement frames with cue tables and free
   intervening filler (09), analogical frames from stronger source schemas to smaller targets
   (10), scoped contradiction balancing (12), reuse of relevant experiences (11 aggregation changes
   indirect retrieval provenance), spliced/clause-recombined candidates,
   rule-rewritten candidates from `applyEditRules`,
   and transition-sampled chains biased by input associations, one-hop concept neighbors, context
   associations, guidance token bias and the neural readout. Unknown inputs can match templates
   fuzzily (discounted and reported) or fill slots by copying the unknown token; bounded multi-hop
   concept paths with cycle prevention add discounted indirect evidence.    Candidates are scored with
   relevance, structural support, neural alignment, guidance evidence, learned input→reply
   association evidence, composition coverage (novel candidates covering more input concepts than
   any verbatim reply), correction evidence, context similarity, bounded repetition factor and a
   small verbatim preference penalty. Features 25–27/29 add normalized goal, subgoal, constraint and
   causal factors (candidate factors only; outcome prediction does not reweight selection).
   Features 31–32 add bounded pairwise candidate competition and up to three refinement
   passes; features 33–35 add normalized attribution, credit and strategy factors; feature 36
   adjusts the effective candidate pool target (3–8) and temperature multiplier (0.55–1.75)
   from novelty, heuristic confidence and recent real outcomes.
   Contradictory replies are kept and flagged when the top margin
   is small; self-generated replies are recorded as transient hypotheses only and never change
   stores, tokenizer or weights. Replies carry optional goal/plan/constraints/causal/counterfactual
   data and `outcomePrediction`; diagnostics expose redacted summaries.
3. Selection is softmax over the top `poolSize` candidates (base 6; feature 36 adapts a target in
   3..8, bounded by available candidates) with the turn seed (`crypto` seed by default,
   explicit seed for tests/debug). `selectionTemperature` defaults to 0.48; evidence confidence
   (guidance magnitude and neural alignment) lowers the temperature, clamped at ≥ 0.07; feature 36
   applies a bounded temperature multiplier 0.55..1.75. The same seed and state give the same reply.
4. If the brain has no dialogue experience, it returns a `status` message explaining that it has no
   learned language. If learned language exists, it always explores learned vocabulary; it never
   emits authored fallback dialogue.

### Repetition penalty
`repetitionFactor(sig, recent, {maxPenalty: 0.2, penaltyWindow: 8})` returns a multiplier in
`[0.8, 1]`. Penalty decays with distance in the recent-output window and is reduced for answers of
≤2 tokens. It never reaches zero, so a reply is never banned, only discouraged while viable
alternatives exist. Old replies remain candidates (asserted in tests). Signatures keep letters,
numbers, combining marks, emoji/pictographs, ZWJ and VS16 so emoji replies are real signatures.

## 4. Persistence

- Format `PNZNextBrain`, current `version: 4`, stored in browser `localStorage` under
  `pnznext.current` with `pnznext.previous` as the rollback slot (an injectable backend is used in
  tests). IndexedDB is not used.
- `migrateSave(raw)` accepts v1, v2, v3, v4 and upstream `ProtoNeuronzBrain` (schema 1). The upstream
  adapter imports `language.pairs`, `anchors`, `vocab` strings and chat; it reports dropped binary
  state in `migration.dropped`. v1→v2 converts the character tokenizer, creates the experience store
  and a fresh neural network; v2→v3 normalises guidance/revisions, chat ids and tokenizer state;
  v3→v4 normalises `corrections[]`, rebuilds differential analyses from revision lineage, and adds
  `unfamiliar` (bounded observation log, default empty) and `selfGeneratedTurns` (default 0). No
  token id, record id or reply text changes. Migration is pure, idempotent and validated;
  `migrateWithRollback(raw)` returns `rollback()`.
- `developmentScore(save)` = 1000/experience + support + revision + guidance + correction analyses
  + vocabulary/merge + readout tokens + capped spikes + chat length + unfamiliar entries + capped
  self-generated turns. `shouldReplace(existing, incoming)` refuses a lower-scoring save.
  `BrainStorage.save()` checks this guard, then writes `previous` before `current`, and restores
  `current` if a write fails. `load()` falls back to `previous` if `current` is corrupt.
- Optional conversation state `entityContinuity`, `workingMemory`, `replay`, `calibration`,
  `inquiry`, `attribution`, `creditAssignment`, `strategySelection` and `adaptiveExploration` is
  validated on load and persisted inside the v4 snapshot without a version bump; features 25–30
  add no persisted Brain-owned state, while features 33–36 persist bounded outcome/evidence state.
  Backup export is `.pnb` (JSON).
  Diagnostics export is `.pnz`, redacted by default (candidate and chat text,
  consolidation/interference/replay/novelty ids, calibration alternatives, inquiry
  templates/options/questions/selected-option text, belief/dependent ids, source labels, temporal
  history, entity/WM keys and prompts, index tags, goal/subgoal/constraint/causal ids and context
  keys, counterfactual assumptions/answers/provenance text, outcome state keys/turn hints/doc ids
  are removed; counts, confidence, modes and isolation flags remain) unless "Include conversation"
  is checked.

## 5. Anti-hardcoding rule

Production code (`src/`, `index.html`) must not contain:

- authored dialogue, example replies, factual answer tables or topic lists;
- keyword-to-intent maps or hidden grammar fixes;
- example-specific branches, test-specific behavior or canned conversational fallbacks;
- external pretrained models, model APIs, CDNs or network calls.

Allowed: generic algorithms (tokenisation, counting, templates induced from data, bounded search,
statistical scoring, seeded PRNG), explicit command syntax (`calc:`, `teach:`, `a = b`), pure
numerical evaluation, serialization, UI status/error notices. Status notices explain application
state ("No learned language yet…") and are not dialogue.

Guard: `tests/anti-hardcoding.test.mjs` scans production files for fixture text, intent tables and
network/model references, and checks `index.html` is a thin shell.

## 6. Phase plan (remaining work)

### Phase 2 — Core learning and generation overhaul (delivered; see docs/PHASE2_REPORT.md)
Dependency order (all items delivered, with limits recorded in the report):
1. **Differential correction learning**: character/token/phrase alignment of original vs corrected
   reply; extract insertions/deletions/substitutions/reorders with contexts; update structural
   counts and context-conditioned templates; learn only transferable relationships, keep narrow
   exceptions contextual.
2. **Real guidance inference**: learned features from guidance text to response structure,
   relevance and strategy (length, clause structure, concept choice, ordering) with conflict scope;
   expect semantics to stay limited and report it.
3. **Unfamiliar input and progressive inference**: subword/character fallback scoring, multi-hop
   associative search over concepts and experiences with provenance discount, cycle prevention;
   exploratory candidates that are genuinely composed.
4. **Context and grammar induction**: latent positional roles, agreement and ordering patterns from
   evidence, contradiction retention, reinforcement with self-generated material excluded.
5. **Import upstream language behaviours without hard-coded English**: generic learned relational
   extraction where feasible; deterministic command surfaces stay explicit. Upstream's rule solver
   and discourse graph are not ported as hand-written English parsers.
6. **Neural integration study**: matched learned states, seeds, exposure and compute across
   enabled/disabled/frozen/shuffled; measure held-out response quality and transfer, not firing
   counts. Extend readout to phrase transition decisions; never fake contribution.

### Background intelligence systems (Spec 02 features 01–40 plus owner-extra chemistry; separate from the Phase 3 stress pass)
Foundations map to features as follows: tokenizer (01 incremental subword induction — **delivered**),
concepts (02 distributional representations, 03 sense separation, 04 abstraction — **delivered**),
templates/transitions (05 typed relationships, 06 binding, 07 phrases, 08 latent roles, 09 agreement,
10 analogy, 11 multi-hop, 12 contradictions — **delivered**),
corrections/experiences (13 belief revision, 14 source reliability — **delivered**),
experiences/time (15 temporal knowledge, 16 entity continuity, 17 working memory, 18 episodic index
— **delivered**; 19 consolidation, 20 interference, 21 replay, 22 novelty, 23 calibration,
24 information seeking — **delivered**), goal and planning (25 goal inference, 26 subgoal
composition, 27 constraint propagation, 28 counterfactual evaluation — **delivered**),
causal/outcome (29 causal hypothesis learning, 30 bounded outcome prediction — **delivered**),
candidate/refinement/attribution/credit (31–34 **delivered**), strategy/exploration (35–36
**delivered**), metacognition (37–39 — 37 metacognitive failure detection, 38 incremental
self-supervised learning, 39 resource-aware inference scheduling — **delivered**), and
evaluation/rollback (40 continual evaluation and rollback, extends Phase 1 persistence —
**delivered**). Each feature adds: explicit data contract, integration into the real path, ablation
or controlled comparison, invented-content held-out test, persistence round trip, bounds and
failure reporting. Features 01–40 evidence is in `docs/FEATURES.md`, `docs/features.phase10.json`
and `docs/stress.phase10.json`. The owner-extra chemistry layer is owned by `Brain.chemistryState`
with pure helpers in `src/chemistry.js`; evidence is in `docs/CHEMISTRY.md`,
`docs/CHEMISTRY_RESEARCH.md`, `docs/features.chemistry.json` and `docs/stress.chemistry.json`.
The owner-extra web search layer is owned by `src/web.js` (providers, cache, sanitization, bounds)
plus `Brain.webState` and memory-only `Brain.webConfig`; `Brain.lookupWeb` / `_learnWebFacts` /
`respondWithSearch` wire it into the real reply path and `tests/websearch.test.mjs` covers it.
Evidence, endpoint probes, privacy and limits are in `docs/SEARCH.md`.

### Phase 4 — Surfaces, performance and evidence
PWA/offline packaging, optional compact single-file build, mobile device verification, latency and
memory measurements across brain sizes, complete 40-feature metric matrix and audit.

## 7. Known limits (current)

- The matched-state neural ablation shows a causal contribution on a controlled held-out study
  (30 spread seeds: enabled readout hit 0.661 vs off 0.567, frozen 0.067, shuffled 0.328; see
  `docs/STRESS_REPORT.md`). It does not prove general conversational improvement.
- Guidance is statistical evidence about reply shape and vocabulary, not semantic understanding of
  the comment. On the paired-choice benchmark its effect is back to the Phase 1 level (score delta
  2.18, paired choice change 0.50, zero leaks); this is still a small fixture, not proof of
  general guidance understanding.
- Selected novel composition is now chosen on suite A (`compositionChosenNovel: true`), driven by
  coverage of more input concepts than any verbatim reply. Composed splices can be ungrammatical
  and coverage is statistical overlap, not semantic parsing. Confident prompts are steadier
  (`distinctAcross24Seeds: 1`), so seeded variety is lower than Phase 1.
- Learned structures need evidence: templates replace one repeated input token; frames need at least
  two repeated content tokens and at least one fixed content token.
- Transition sampling can produce awkward or ungrammatical replies when the learned data is small.
  The brain shows diagnostics instead of hiding this.
- Upstream natural-language subsystems (discourse graph, logic solver, routines/expressions,
  measurements, research, cognitive tools, fast-learning task, learning sessions, intent classifier,
  RNN decoder) are intentionally not recreated to avoid porting hand-written grammar. Their
  user-facing slots in the UI (memory browser, Advanced Lab, neuron inspector, settings) exist.
- Browser UI interactions (double-tap timing, guidance mirror scrolling, modal behaviour, mobile
  keyboard, new Memory evidence sections) are implemented; see `docs/PHASE2_REPORT.md` for what was
  verified in a real browser in this environment and what was not.
- Features 01–36 limits: greedy/bounded statistical clustering and exact positional skeletons, small
  invented fixtures, no parser/morphology/coreference/negation, heuristic relation role labels,
  possible fragment selection under strong sense gain, soft belief/source/temporal penalties,
  bounded entity/WM windows and approximate posting indexes. Features 25–30 add bounded learned
  goal/subgoal/constraint heuristics, explicit-only snapshot-isolated counterfactuals, statistical
  correlation/sequence/contrast causal hypotheses (never real causality claims) and document-order
  transition predictions with abstention and `realWorldClaim:false`. Features 31–36 add bounded
  heuristic pairwise competition, structural refinement passes, lexical span/trace attribution,
  selective overlap/continuity/recency credit, generic-family strategy selection with Beta
  smoothing and adaptive exploration pool/temperature budgets; none makes semantic or real-world
  causal claims. Features 37–40 add simple diagnostic metacognitive flags with a small soft
  penalty, adjacent-key self-supervised counts only from labeled/guidance/real-user evidence,
  bounded inference scheduling where only retrieval timing is measured in ms and constrained
  budgets may skip refinement/consolidation, and small held-out continual evaluation probes with
  snapshot-only rollback and heuristic tolerance/interval. None makes semantic or real-world
  causal claims. Details and ablation numbers are in `docs/FEATURES.md`; chemistry evidence is in
  `docs/CHEMISTRY.md`; stress snapshot is `docs/stress.chemistry.json` (curve
  0.6417→0.8833→0.9583→1.00→1.00, 13/13 breaks).
- The owner-extra chemistry layer is a bounded proxy grounded in 14 cited sources, not a biological
  or clinical model. All constants are design choices; state is clamped and exponentially relaxed,
  the event log is capped at 24, and it can be switched off with `neurochemistry: false`. Its
  ablation (0.9688 supported-choice rate on vs 0.1563 off over 32 seeds) uses an invented
  conflicting-guidance fixture with repeated duplicate teaches as confirmations, so it shows the
  gates act on the real selection path, not general learning gains.
- The owner-extra web search layer is bounded and best-effort: keyless Wikimedia endpoints rate
  limit repeated calls (observed 429), Open Library is a books-only fallback, query derivation is
  lexical, facts are single-source extracts truncated to fixed sizes, stored facts are capped at
  32 KiB/64, and fetched text is untrusted data (flagged, sanitized, never guidance). No key or
  secret is in the repo/site/localStorage; an optional proxy endpoint/key is memory-only. Details,
  live endpoint observations and weak points are in `docs/SEARCH.md`.
- Full Phase 2 limits and unproven claims are listed in `docs/PHASE2_REPORT.md`; Phase 3 stress
  coverage, fixes and remaining weak spots are listed in `docs/STRESS_REPORT.md`.
