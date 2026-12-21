# Intelligence Features 01–40 — Status and Contract Evidence

The attached spec is saved verbatim at `docs/specs/02_ProtoNeuronz_40_Intelligence_Features_Revised.txt`
(commit `c9daaaf`). Features 01–06 were re-checked against its exact wording; mismatches and
evidence gaps fixed in that pass are recorded below. Features 07–30 were built from the same
spec, one at a time, each with the full contract: data contract, baseline/ablation, invented
held-out fixtures, negative controls, provenance, persistence round trip, honest limits, and wiring
into the real learning and reply path. Features 37–40 follow the same contract in Phase 10:
metacognitive failure detection, incremental self-supervised learning, resource-aware inference
scheduling, and continual evaluation plus rollback. Production `src/` contains no fixture strings or
answer tables (`tests/anti-hardcoding.test.mjs`, 3/3 pass).

Phase 22 adds the 47th flag `layeredreplies` (row 46 in Language honesty, default on,
live readout `on · N layers`) and the separate 25-case `layers` eval section. Evidence:
`tests/layers.test.mjs`, `docs/eval.phase22.json` (layers 25/25, 0 wrong) and
`docs/features.phase22.json`. Older phase snapshots and the other 46 flags are unchanged.

Phase 41 adds the 55th runtime flag `historyUndo` (row 55 in Self-learning and
control, default on, live readout `on · N entries` or `off · N entries`).
`src/history.js` keeps a bounded newest-first ring buffer of the last 10 learning
actions (teach, fix, guidance, feature toggles, imports, restores and observable
automatic chat learning) with capped text (80 characters input and reply, 120
detail) and one compact inverse JSON patch per undoable entry (max 65,536 bytes
each, 131,072 bytes total; oldest undo patches are dropped first). `validateSave`
validates `history` with the same `HISTORY_BOUNDS` that the producer and restorer
use; old saves without `history` still load. Undo works only on the newest active
entry, after `snapshotHash` confirms the current learning state matches the stored
after-state; it applies the inverse patch, restores through `Brain.fromSave`, marks
the entry undone, deletes its patch and refuses plainly (`later-dependent-learning`,
`automatic-learning`, `import-not-undoable`, `restore-not-undoable`, `feature-off`)
without changing state. The History panel is in the header and learning menu next
to Features and Lab, uses plain rows with icon Undo, a Confirm undo step and 40px
touch targets; phone 390 has no overflow. Tests in
`tests/features-41-history-undo.test.mjs` (6) cover exact teach and fix undo,
later-learning refusal, cap/round-trip/bounds/sanitizer, auto/guidance/feature/
import/restore entries and mixed fuzz with undo; screenshots are
`docs/audit-screenshots/65-history-*.png`.

Phase 42 adds the 56th runtime flag `knowledgeSearch` (row 56 in Self-learning and
control, default on, live readout `on · N pinned` or `off · N pinned`). The
Knowledge panel sits in the header and learning menu beside History, Features
and Lab. It searches visible learned text only: taught pairs, fixed replies with
their layers, facts with lineage, comparison and category chains, chat turns and
learned or category words. Filters cover taught, fixed, fact, chain,
conversation and word, plus a warning/conflict filter for corrections, withdrawn
items, conflicting replies or facts, unsure replies and unfamiliar words. Opening
an item shows its full learned wording, what it was built from, layers, a plain
why explanation and its Phase 41 history entries. Up to 8 items can be pinned;
pins sort matching results to the top, unpin in one tap, survive save, reload,
export/import and undo, and never change answers. `src/knowledge.js` defines
`KNOWLEDGE_BOUNDS` (8 pins, 120-character pin ids, 80-character query, 40 results,
120-character preview, capped item text) and shares the pin bounds across the
producer (`pinKnowledge`), validator (`validateKnowledgeState`, called by
`validateSave`) and restorer (`Brain.fromSave`), with `sanitizeKnowledgeState`
clamping dirty state. The panel builds nothing on open or during normal replies;
the first search runs after the 140 ms typing debounce, and the handled query is
capped. Tests in `tests/features-42-knowledge-search.test.mjs` (6) cover search,
filters and warnings, pin round trip and bounds, unchanged answers, lazy UI
wiring and mixed fuzz with pins and searches; screenshots are
`docs/audit-screenshots/66-knowledge-*.png`.

Phase 43 adds the 57th runtime flag `readableBrainFile` (row 57 in Self-learning
and control, default on, live readout `on · readable file` or `off · old blob`).
`src/brainfile.js` exports a plain indented `.pnz.json` file with a fixed key
order: `format`, `schema`, `app`, `appVersion`, `exportedAt`, `counts`, then
readable lists for taught pairs, fixed replies, facts, categories, quantities,
comparisons, chains, layers with circumstance, words, pins and conversation,
and one `exactState` section at the end. Only `exportedAt` changes between two
exports of an unchanged brain, so exports are byte-identical. Owner text is
stored as typed. `exactState` keeps the answer-relevant state and leaves out
`continualEvaluation` checkpoints and `migration` bookkeeping; answer-relevant
language and knowledge caches rebuild on import, and answers, eval output,
pins and history stay identical. `BRAIN_FILE_BOUNDS` caps the file at 2 MB and
bounds every list and text field. Import validates before changing anything,
shows a summary and before/after counts and size, then offers Merge (keeps
existing wording on direct clashes and lists them) or Replace (needs a second
confirmation). With the flag off, Export brain returns the exact old backup
blob. A real 98-taught-pair brain exports to 825,906 bytes (about 807 KB).
Plain English guide: `docs/BRAIN_FILE.md`. Tests in
`tests/features-43-brain-file.test.mjs` (8) cover round trip, byte identity,
readable kinds, merge and clash, replace confirmation, refusals, fuzzing and UI
wiring; screenshots are `docs/audit-screenshots/67-brain-file-*.png`.

Machine-readable numbers: `docs/features.phase15.json` (produced by
`node scripts/features-study.mjs docs/features.phase15.json`) is the current phase 15 behavioural
pass output; the status table ablation values below use it. Phase 15 closes fact-matching and
grammar generalization gaps (`docs/MODEL.md`, `docs/EVAL.md`, `docs/eval.phase15.json`): over three
fact splits, wording-held-out paraphrases 120/120 (100.0%) vs majority 9/120 (7.5%) and echo 0/120;
reordered 56/60 (93.3%); misspelling 49/60 (81.7%); unsupported held-out 108/108 abstained with 0
wrong; exact taught 252/252. Features 27, 31,
32, 35, 36 and the chemistry ablation use non-exact reordered probes so exact-taught priority does
not mask their isolated feature effect. Stress snapshot `docs/stress.phase15.json` (13/13).
Phase 21 snapshots `docs/features.phase21.json` and `docs/eval.phase21.json` add the 46th flag
`conversationallearning` (row 45 in Language honesty, default on, live readout `on · N chat turns`)
and the separate `conversational` evaluation section (30 cases: 8 facts from chat, 6 clarify-once,
6 corrections winning, 4 teach-line boost, 6 reply-kind wording; 30/30, 0 wrong). Scripted
conversation evidence records the before/after language numbers in `docs/MODEL.md` and
`tests/conversational.test.mjs`. The other 45 flags and their evidence are unchanged.
Phase 18 snapshot `docs/features.phase18.json` keeps the same 41 feature-study entries and stress
curve (13/13); `docs/eval.phase18.json` adds the separate safe-comparison reasoning section
(37/37 correct, 0 wrong, both cycles refused, stored facts unchanged). Phase 19 snapshots
`docs/features.phase19.json` and `docs/eval.phase19.json` add the separate safe-category section
(36/36 correct, 0 wrong, all 3 traps refused, stored facts unchanged). Phase 20 snapshots
`docs/features.phase20.json` and `docs/eval.phase20.json` add the separate safe-quantities section
(52/52 correct, 0 wrong, 8 expected abstentions, all 16 trap rows correct, 8 mixed-family refusals,
stored facts unchanged).
Earlier snapshots remain: `docs/features.phase14.json`, `docs/eval.phase14.json`,
`docs/stress.phase14.json`, `docs/features.phase13.json`, `docs/eval.phase13.json`,
`docs/stress.phase13.json`, `docs/features.phase12.json`, `docs/stress.phase12.json`,
`docs/features.phase11.json`, `docs/stress.phase11.json`, `docs/features.chemistry.json` (full 01–40 study plus the owner-extra
chemistry entry; produced by `node scripts/features-study.mjs docs/features.chemistry.json`),
`docs/stress.chemistry.json` (13/13), `docs/features.phase10.json`, `docs/stress.phase10.json`,
`docs/features.phase9.json`,
`docs/stress.phase9.json`, `docs/features.phase8.json`, `docs/stress.phase8.json`,
`docs/features.phase7.json`, `docs/stress.phase7.json`, `docs/features.phase6.json`,
`docs/stress.phase6.json`, `docs/features.phase5.json`, `docs/stress.phase5.json`,
`docs/features.phase4.json`, `docs/stress.phase4.json`, `docs/after.phase4.json`.
Features 19–24 followed the same contract after Phase 6; features 25–30 followed it after Phase 7;
features 31–36 followed it after Phase 8; features 37–40 follow it after Phase 9.

## Status table

| # | Feature | Status | Where it changes behaviour | Tests | Ablation (on vs off) | Limits |
|---|---|---|---|---|---|---|
| 01 | Incremental subword induction | Delivered, integrated | `Tokenizer.observe` auto merges; subword prefix similarity in `lexicalSimilarity`; fuzzy-template eligibility; `pieces`/`subwordCoverage` diagnostics; merge evidence `frequency`, `compressionGain`, `contexts`, `contextDiversity`, `wordTypes`, prefix/suffix/interior counts; interpretation guard records `rejectedMerges` and `subwordReport()` | `tests/features-01-subword.test.mjs` (6) | Held-out similarity 0.7322 vs 0.6154; expected candidate rate 1.00 vs 0.00; negative-control candidate 0; chosen rate 0/0 (short fragments win selection on both) | Greedy pair merges, no morphology or segmentation-quality metric; guard rejects suffix-only/suffix-dominant fragments even when frequent; still loses selection to shorter fragments |
| 02 | Distributional concept representations | Delivered, integrated | Lazy PPMI weights in `ensureConcepts`; vectors/paths/diagnostics use PPMI on, raw counts off | `tests/features-02-concepts.test.mjs` (6) | Partner share 0.6392 vs 0.5000; shared hub weight 0.4055 vs 1.0000; held-out partner top-1 retrieval 4/4 both; frequent unrelated `zell` (8 docs) has cosine 0 with `kavo` and is never its neighbour | PPMI is corpus-size/hub sensitive; bag of neighbours, not semantic vectors; direct reply effect is indirect through vectors/paths |
| 03 | Dynamic sense separation | Delivered, integrated | `ensureSenses` context clustering per input key; `senseProfile`/`senseScoreForProfile`; generator sense factor/confidence/diagnostics | `tests/features-03-senses.test.mjs` (7) | Context-directed pick 16/16 vs 8/16 (0.50); unseen-context overlap pick 16/16 with both senses retained; unrelated-context and tied-context active 0 | Greedy cosine clustering (threshold 0.5, <=4 senses, 180 keys); needs repeated occurrences; bag-of-words prototypes; tie/ambiguous contexts stay inactive |
| 04 | Concept abstraction | Delivered, integrated | `ensureAbstractions` clusters concept rows; `abstractionFit` feeds templates/frames/relations/role checks plus a relation distinctiveness gate; provenance includes `memberLinks` and `exceptions`; summary/diagnostics expose them | `tests/features-04-abstraction.test.mjs` (6) | Held-out slot transfer 16/16 (1.00) vs 8/16 (0.50); unseen-key fit 0/class null; exception probe keeps `ren` in class (`fit 1`) with `solos/claps` retained, no transfer to `luma`; 9 member links | Greedy clustering (threshold 0.45, <=12 members, 32 classes, top 120 keys); needs co-occurrence; unseen keys neutral; distinctiveness gate can reject weak class-fit candidates |
| 05 | Typed relationship induction | Delivered, integrated | `ensureRelations` groups substitution maps + reply skeletons; closed typed anchors (`subject`/`predicate`), open object slot; `matchRelations`/`applyRelation` add relation candidates | `tests/features-05-relations.test.mjs` (5) | Held-out object filler 8/8 vs 0/8; five negative prompts including explicit reversed edge `ren hands kavo` all 0 matches/candidates; dynamic support 4->5 | Needs >=2 examples with same shape/mapping/skeleton; unique substitutions only (repeated references are feature 06); bounded 16 anchor keys/24 relations/40 records; role labels heuristic; overlaps feature 08 on two-predicate skeletons, ablation disables `latentRoles` to isolate 05 |
| 06 | Compositional concept binding | Delivered, integrated | Frames bind input positions to all reply positions; repeated input variables must bind consistently; `matchFrames`/`applyFrame`; binding boost/confidence/diagnostics | `tests/features-06-binding.test.mjs` (6) | Novel filler 8/8 + repeated input 0/8 (8/16, 0.50) vs 0/16; swapped-role bestow test 16/16 vs 0/16; inconsistent binding 0 matches/candidates | Fixed content anchor required; no recursive/crossing bindings, pronouns or coreference; inconsistent inputs fall back to weaker splices |
| 07 | Hierarchical phrase discovery | Delivered, integrated | Repeated 2–3 token units on input+reply sides become `phrases` with hierarchy, support, doc ids, followers; `segmentPhrases` reversible; `phraseFrames` expand `<PHRASE>` slots in `matchPhraseFrames`; 1.8x phrase factor and diagnostics | `tests/features-07-phrases.test.mjs` (5) | Held-out + new-position chosen and phrase-frame candidate 12/12 (1.00) vs 0/12 (0.00); 3 negative prompts all 0 candidates/active; 9 phrases, 4 frames, `the gold key` follower `glints` support 4 | Support floor `max(2, min(4, ceil(docs*0.4)))`; closed-fragment pruning; phrases only from repeated corpus evidence; bounded 24 frames/followers; grammar limited to observed phrase-slot layouts |
| 08 | Latent grammatical roles | Delivered, integrated | Groups by input/reply length + identity mapping; repeated low-cardinality non-mapped roles become closed anchors, wide roles open, mapped positions mapped arguments; role-conflict and class-conflict guards; `matchLatentRoles`/`latentRoleSummary` | `tests/features-08-roles.test.mjs` (5) | Invented open-role prompt chosen and latent-role candidate 8/8 vs 0/8; 5 negative controls (unknown closed role, swaps, same-key double role, wrong length) all 0; frame support 4, docs exp_1..exp_4, novel positions [0,2] | Needs fully mapped positions and at least one non-mapped role; groups of 2+; closed/open threshold `keys > max(2, sqrt(support))`; all-mapped groups skipped; cannot invent unseen structure or handle crossing dependencies |
| 09 | Agreement and dependency induction | Delivered, integrated | Groups by input/output length + mapping; literal vs varying reply positions; deterministic cue co-variation (purity 1) stored as `valueByCue`; mapped slot + free intervening filler (min gap, longer allowed) + cue-at-end; 1.2x agreement factor | `tests/features-09-agreement.test.mjs` (5) | Held-out unseen object and longer filler: chosen and agreement candidate 12/12 vs 0/12; 4 negative controls (unknown cue, missing cue, swapped positions, no filler) all 0; frame support 4, cue pos 7 `borta->warm` / `zel->cool`, filler length 4, purity 1 | Needs >=2 examples with deterministic cue/value table; one cue per detected dependency; filler must be non-empty; bounded 24 frames; value table only as rich as observed contrasts; multiple simultaneous cues not yet independent |
| 10 | Analogical mapping | Delivered, integrated | Mapping-shape clusters (`inputLen|replyLen|pairs`); source schema (>=2 docs) supplies per-position openness; smaller/single-doc target clusters inherit openness + target literals; explicit alignments + uncertainty (`high` single target, `moderate` cluster); 1.12x analogy boost with literal anchors | `tests/features-10-analogy.test.mjs` (5) | Two target domains chosen and analogy candidate 12/12 vs 0/12; 4 mix/mismatch negative controls 0 candidates; schema support 4, mapping `2>0,3>2,4>3,5>4`, target support 1 uncertainty high; second target example lowers uncertainty and grows cluster | Only from a stronger source schema to a smaller/single-example target cluster; requires >=1 literal target anchor; target cluster size must be `< source.support`; uncertainty stays `high` for one target; no structure mapping beyond positional shape |
| 11 | Multi-hop evidence aggregation | Delivered, integrated | `aggregatePaths` enumerates simple paths (maxHops 3, fanout 4, maxNodes 48, <=6 paths/key) with bounded edge doc provenance; noisy-OR weights discount repeated docs; duplicate provenance gets novelty 0/effective 0; cycles prevented; generator uses aggregated paths when on and a distinctiveness gate lets indirect evidence win when it explains the input better | `tests/features-11-multihop.test.mjs` (5) | Indirect reuse retrieval and chosen rate 8/8 on vs 0/8 off; negative duplicate/shared-provenance paths flagged with novelty 0; cycle/depth checks pass | Indirect evidence can still lose to direct candidates when both explain the input equally; maxHops 3, fanout 4, 6 paths/key; shared-doc sources only partially independent (`sharedDocDiscount` 0.712 in fixture); relationship graph is bag-of-co-occurrence, not typed semantics |
| 12 | Contradiction detection | Delivered, integrated | Groups by normalized input keys; variants by normalized reply keys; normalized context scopes (global `''`); genuine conflicts with >=2 variants per scope; `minorityShare < 0.2` resolved else unresolved; disjoint scopes become contextual exceptions; balancing/boosting factors and conflict/uncertainty flags in selection | `tests/features-12-contradictions.test.mjs` (5) | Unresolved 2 amber vs 1 cobalt: cobalt chosen 11/12 (0.9167) on vs 1/12 (0.0833) off; amber 1/12 on vs 11/12 off; resolved 6 amber vs 1 cobalt: amber 8/8 and minority retained 8/8; contextual dawn/dusk picks amber/cobalt | Scope matching is lexical `contextSimilarity >= 0.34`; only exact normalized input groups; resolved threshold 20% minority is a heuristic; balancing caps at 1.8x; false conflict possible when context words overlap by accident; does not model negation or logical inference |
| 13 | Belief revision | Delivered, integrated | Withdrawn records keep audit fields (`withdrawn`, `withdrawnAt`, `withdrawnReason`) and stop teaching/winning; belief claims track `active`/`superseded`/`retracted`, confidence, support, events, history and dependent hypotheses; generator discounts stale claims (`beliefStalePenalty=0.65` -> factor 0.35) and adjusts revised active confidence (`beliefConfidenceGain=0.25`, fixture factor 1.1225) | `tests/features-13-belief-revision.test.mjs` (7) | Corrected claim: active/stale factor 1.1225/0.35 on vs 1/1 off; chosen current reply 8/8 both (other routes already favor it); withdrawn stale factor 0.35 on vs 1 off and retracted reply 0/6 chosen on; contested equal support stays both active | Penalties are soft, not logical contradiction; withdrawn reply can still be constructed by other routes; belief is exact normalized input/reply key based; correction cannot invent a replacement |
| 14 | Source reliability learning | Delivered, integrated | Per-source history from record provenance: confirmations and errors (corrected revisions + withdrawals); Laplace estimate `(confirmations+1)/(confirmations+errors+2)`; conservative factors only discount below-neutral sources (`neutral=0.65`, floor 0.55, clean stays 1); stored and composed citations attributed by reply key/provenance | `tests/features-14-source-reliability.test.mjs` (7) | Held-out lumo claim: reliable bell chosen 15/16 (0.9375) on vs 5/16 (0.3125) off; clean factor 1 vs noisy 0.8; clean reliability 0.8333 (4 confirmations, 0 errors), noisy 0.4 (1/2); label-swap follows history not name; equal sources stay 1 | Smoothed history estimate, not ground truth; mixed/composed citations average and are approximate; source labels are arbitrary strings; tiny samples keep uncertainty; a source with no observed error is never inflated |
| 15 | Temporal knowledge | Delivered, integrated | ISO-like query dates parsed from prompt text (`parseTemporalQuery`); half-open validity intervals built from revisions/withdrawals per record; `recallAt`, `temporalClaims`, `temporalCandidate`; generator injects recalled states and applies factor 1.5 valid / 0.25 stale; short same-session gaps neutral | `tests/features-15-temporal-knowledge.test.mjs` (7) | Current + historical prompts: 24/24 (1.00) on vs 12/24 (0.50) off; current 12/12 and historical 12/12 on, 7/12 current and 5/12 historical off; current factor 1.5, stale 0.25, historical recall 1.5; pre-history recall 0 | Timestamps only from supplied metadata; explicit ISO dates only (no tense or word-cue parsing); observations <60s apart stay same session unless queried explicitly; invalid dates fail closed; no timezone inference |
| 16 | Entity continuity | Delivered, integrated | Bounded recent-turn entity state (last 4 turns, <=12 entities, decay 0.65); distributional `contextRelation` profile; resolved referent requires top candidate >=1.5x second and gap >=0.12; explicit/absent/ambiguous cases stay unboosted; generator factor `1 + entityGain*confidence`; fixAnswer updates turn reply keys without guidance leak | `tests/features-16-entity-continuity.test.mjs` (8) | Cue `luma` after `telo`: telo chosen 10/10 (1.00) on vs 5/10 (0.50) off (vora 5/10 off); entity factor 1.2906; ambiguous `vora telo` stays unresolved with factor 1 | Recency-bounded, no pronoun/semantic coreference; resolution needs learned distributional relations and a heuristic distinctiveness margin; ambiguity distinguished from missing relation |
| 17 | Working memory | Delivered, integrated | Bounded goals (6, decay 0.65, minWeight 0.2, max age 4 turns), entities (12), unresolved items (6), resolved history (12); older-goal focus keys boosted `1 + 0.8*min(1, overlapWeight)`; recent-context overlap blocks stale activation; unresolved conflicts persist across distractors and resolve on decisive overlaps or correction; snapshot/validation restore | `tests/features-17-working-memory.test.mjs` (8) | Cue `lantern` after distractor: retained-reply chosen 8/8 (1.00) on vs 0/8 off (other reply 8/8 off); amber factor 1.8, decayed weight 0.65; recent-context blocked; unresolved survives distractors and resolves | Decay/capacity/gain heuristics; goals are recent inputs, not semantic plans; conflict records are generic input-overlap ambiguities; bounded so old context is evicted |
| 18 | Episodic memory indexing | Delivered, integrated | `LanguageModel` maintains postings for `in:`, `reply:`, `ctx:`, `bg:`, `bgctx:`, `concept:`, `src:`, `guide:`, `shape:`, `scope:`, `support:` tags; incremental append on teach, rebuild on corrections/withdrawals, lazy concept refresh only for dirty docs; generator retrieves indexed candidates before relevance scoring (linear scan when off); diagnostics expose mode, candidate/evaluated/skipped counts, reduction and postings | `tests/features-18-episodic-indexing.test.mjs` (8) | Matched choices and scored docs 6/6 on vs off; evaluated docs 2 vs 82 (reduction 0.9756); recall 1.0 for novel wording `tara glorp`, typo `carris`, context query and unseen query; phase6 median retrieval 0.3591 ms linear vs 0.0756 ms indexed (4.75x on 82-doc fixture); incremental teach adds 1 update, withdrawal removes postings | Candidate generation only: relevance scoring unchanged, so wrong/missing learned structure is still wrong; bigrams preserve typos but are not semantic embeddings; concept postings refresh lazily and can lag/scoped to touched docs until query; upfront posting memory grows with corpus (~5.4 postings/doc in fixture); latency varies by corpus and shared keys |
| 19 | Semantic consolidation | Delivered, integrated | `LanguageModel._buildConsolidations` derives repeated cross-episode input-key→reply-key associations (support >= 2, identity key skipped, bounded 400) with Laplace confidence `(support+1)/(total+2)`, doc ids, purity, exception doc ids and profile; `consolidationCandidate` boosts matching replies by `1 + 0.5*score`, normalized by the weakest candidate factor so a shared boost cannot shift global temperature; summary/diagnostics | `tests/features-19-semantic-consolidation.test.mjs` (8) | Shared-reply fixture: shared reply chosen 10/10 both (ceiling), consolidated factor 1.2167 on vs 1 off; rare exception remains a candidate 10/10 and still wins its own structural query (6/6); three-doc luma→glows support 3, purity 1, confidence 0.8; contradiction fixture support 2 with 1 exception keeps exception doc id; 7 entries, 400 cap | Lexical key associations only, no semantic relation labels; support >= 2 and identity excluded; rare exceptions are not consolidated; bounded 400 entries; choice saturates on small fixture, so evidence is score factor plus exception/negative-control behaviour |
| 20 | Interference management | Delivered, integrated | `LanguageModel._buildInterference` groups active docs by lexical input+context, selects earliest reply variant as representative prior anchor, computes support ratio, `rawRisk = max(0,(new-old)/(new+old))`, adaptation fade 1 until new support > 3x old then 0.25, `factor = 1 + 0.8*risk*fade` for the anchor reply; summary/diagnostics with doc ids; candidate other reply neutral | `tests/features-20-interference-management.test.mjs` (8) | With `contradictionDetection` off: old amber reply chosen 19/20 (0.95) on vs 0/20 off; new cobalt chosen 20/20 off; unrelated milo 12/12; 6x new evidence fades protection to 0.25, risk 0.1786, adapts to cobalt 12/12; anchor factor 1.2666, newer factor 1; summary round trip | Contradiction feature disabled in ablation to isolate balancing; grouping is lexical exact input key + context; earliest variant is an arbitrary representative anchor; risk/fade constants are heuristics; protects one prior anchor, not all old capabilities |
| 21 | Spaced internal replay | Delivered, integrated | Brain-owned persisted replay schedule (maxEntries 64, maxPerTurn 2, maxReps 4, baseInterval 4, maxInterval 16, gain 0.25, decay 0.75); entries staggered, due turns processed before reply, priority reasons underrepresented/corrected/conflict/informative, strength decays; generator boosts only candidates whose lexical reply key matches replayed doc reply key by `1 + gain*strength`; summary/diagnostics/batch; store never mutated | `tests/features-21-spaced-replay.test.mjs` (8) | Rival fixture after 3 warm-up turns: replayed north ridge chosen 20/20 on vs 1/20 (0.05) off; rival replay factor 1; replay factor 1.125, reps 1, boost 0.125; schedule intervals grow 4→8, ≤2 replays/turn, ≤4 reps; support unchanged 1; round trip state equal | Schedule, priority weights and interval growth are heuristics over doc ids, not a neural generative rehearsal; only same reply-key candidates benefit; transient boost and bounded 64 entries; no store count changes |
| 22 | Novelty detection | Delivered, integrated | `_buildNoveltyStats` tracks lexical key doc frequency and unordered key-pair co-occurrence; `noveltyProfile` returns known/rare-known/paraphrase/novel/empty with score, familiarity, unknown/rare keys, unseen pairs and reason; generator discounts blind verbatim reuse only when coverage >= best non-verbatim coverage and not grounded sense/fuzzy-template reuse, novel discount requires >=25% unknown content keys, temporal dates stripped; factors normalized by largest; lowers selection confidence by 0.35*score and raises exploration | `tests/features-22-novelty-detection.test.mjs` (9) | Novel `milo glorp`: stored verbatim replies 0/20 (chosen rate 0) and variety 7 on vs 19/20 stored and variety 3 off; stored candidate novelty factor 0.64 vs off 1; known input matches off selection and factors 1; paraphrase score 0.45 factor 0.9291; summary 7 docs, 16 keys (10 known, 6 rare), 36 pairs; temporal-dated baseline matches plain query and typo-grounded reuse stays neutral | Purely distributional frequency/pair statistics, not semantic novelty or understanding; profile bounded 16 keys; score and 25% share are heuristics; singular unknown in short query can mark novel; discounts/replay interplay resolved by coverage and grounded-reuse exemptions; never bans a candidate |
| 23 | Calibrated uncertainty | Delivered, integrated | Calibration combines weighted evidence strength `support/(support+2)`, consistency `margin/0.35`, outcome (source reliability, corrections, belief status + persisted correction/confirmation bias ±0.15), construction bonus (≤0.18 for learned fuzzy-template/template/relation/latent-role/temporal origins and applied learned goals), novelty penalty `0.35*score` and conflict penalty `0.25*uncertainty`; confidence capped 0.95, threshold 0.35. Low confidence reports `unsure:true` and keeps learned alternatives in calibration details (`subtype:'hedged'`, `hedged:true`, `alternatives`); the reply text is one normally written best-evidence candidate, never two answers joined by ` / `; a learned asking question may be asked instead; conflicts balancing bypass hedge; `uncertainty` status is on every reply; calibration predictions/outcomes persisted | `tests/features-23-calibrated-uncertainty.test.mjs` (10) | One-row novel `zumi glorp`: confidence 0.0301, hedged candidate `zumi glows warm` (on) with alternatives in details vs raw `glows warm`, confidence null (off); two-candidate owner-style fixture returns exactly one candidate and no ` / ` join; strong fixture confidence 0.8158 unhedged; known one-row 0.5026 moderate unhedged; novelty penalty 0.28; regression typo fixture constructionBonus 0.06, confidence clears threshold, expected wording ≥4/6, weak novel bonus 0; correction outcome bias -0.0375; conflict confidence drops; withdrawal falls and hedges; persistence round trip | Confidence is a heuristic evidence calibration, not a guaranteed error probability; uncertainty is visible only in details; conflict balancing path suppresses hedging; structural construction bonus can clear threshold for grounded learned structure while `uncertainty` stays honest; tiny fixtures and outcome bias persistence can drift; no semantic correctness guarantee |
| 24 | Information-seeking behavior | Delivered, integrated | `_buildInquiries` learns inquiry frames only from taught replies containing `?` that embed >=2 distinct learned non-question answer variants from docs sharing an input key; replaces variants with `{option1}`/`{option2}` and topic input keywords with `{input}`; `inquiryCandidate` computes binary entropy, expected info gain `entropy*(1-confidence)`, checks minEntropy 0.35, minInfoGain 0.25, maxAskConfidence 0.58, helpfulness `(resolved+1)/(resolved+ignored+2) >= 0.4`, and stops if ignored>0 with resolved=0; Brain persists outcomes/pending, asks only with competing learned options, resolves next user choice by option-key overlap, returns selected learned reply, else records ignored | `tests/features-24-information-seeking.test.mjs` (8) | Held-out milo ambiguity: asks learned `Did you mean milo walks south or milo runs north?` 8/8 on vs 0/8 off; resolved by `north` -> `milo runs north` with outcome resolved and helpfulness 0.6667; ignored unrelated turn -> helpfulness 0.3333, next milo reason `asking-not-helpful`, no re-ask; learned frame `inquiry_ffb137f1` from lumo example, option docs/replies provenance; round trip restores pending/resolved; malformed inquiry rejected; kavo/lumo clue controls do not ask | Questions appear only when a clarification template was taught with two embedded learned options; new topic wording requires current learned candidates; learned question replies are returned directly; no general question generation or open-ended dialogue; bounded 16 frames/options/question length; resolution is lexical option-key overlap; ignored unrelated turn is treated as not helpful (no explicit decline detection) |

| 25 | Goal inference from evidence | Delivered, integrated | `_buildGoalHypotheses` derives bounded hypotheses from learned input→reply objectives plus observed context overlap, corrections and confirmations; `goalProfile` selects only decisive, context- or outcome-supported hypotheses (temporal historical queries keep priority); generator applies normalized candidate factor with `goalGain` 0.3; Brain emits reply `goal`, diagnostics and summary | `tests/features-25-goal-inference.test.mjs` (8) | Held-out context prompts: on 11/12 (0.9167) vs off 8/12 (0.6667), goal applied 12/12 on vs 0 off; context tie without prior stays uncertain (`competing-goals-uncertain`, factor 1); corrected objective resolves `noro beta` with `outcome-supported-goal`; held-out phrasing `kavo signal now` resolves learned goal | Goals are learned reply-objective patterns only, not semantic planning; support floors, overlap thresholds and gain are heuristics; bounded 256 hypotheses/32 docs per hypothesis; no Brain-owned state; temporal historical queries override |
| 26 | Subgoal decomposition | Delivered, integrated | `_buildSubgoalFrames` induces decomposition frames from composite replies containing complete component replies, reusing slot patterns across >=2 composites; fills held-out subgoals, dependencies from shared reply/input keys; generator `subgoalGain` 0.4 normalized factor, reply `plan`, diagnostics/summary | `tests/features-26-subgoal-decomposition.test.mjs` (8) | Held-out `sora lights lantern`: plan/candidate 6/6 (1.0) on vs 0/6 off, chosen reply 6/6 both because direct composite reply exists; frame support 2 with components exp_1/3 and exp_2/4; dependency fixture yields independent empty deps; single example frame 0; unrelated prompt no plan/factor 1 | Requires a reusable slot pattern across >=2 composites and complete component replies; lexical shared-key dependencies only; bounded 64 frames/8 subgoals; direct replies can win without the plan |
| 27 | Constraint propagation | Delivered, integrated | `_buildConstraints` mines repeated input-pair requirements (support >=2, confidence >=0.8, two-key antecedent coverage >=0.5, echo keys skipped) and reply implications; forward-chains requirements up to depth 4; conflicts are reported not enforced; normalized candidate factors with `constraintGain` 0.6; diagnostics/reply constraints | `tests/features-27-constraint-propagation.test.mjs` (11) | Held-out non-exact reordered probe `takes red path tova` (exact prompt now uses direct-taught priority): good reply 20/20 (1.0) on vs 1/20 (0.05) off; factors good 1.39 / bad 0.8635 on vs 1/1 off; mined 9 rules/8 implications, sample rule support 4/5 confidence 0.8; weak/split examples 0 rules; unrelated prompt inactive; synthetic chain propagates `q -> z` | Rules are lexical pair/implication heuristics from repeated observations, not logic; conflicts reduce neutrality rather than being enforced; bounded 512 rules/implications, maxDepth 4, maxRequired 12 |
| 28 | Counterfactual reasoning | Delivered, integrated | Explicit `Brain.counterfactual({assumptions,prompt,seed,now})` and `cf: assumption => reply ; prompt` command (detected before equivalence): clones snapshot, replaces matching active records (withdraws only in clone), teaches temporary assumption, clears clone chat/recentOutputs, compares baseline vs counterfactual through real `respond`; returns provenance/isolation/changed/persistentUnchanged/caveat; summary stats only; no persistent learning | `tests/features-28-counterfactual-reasoning.test.mjs` (8) | Explicit cf turns and hypothetical answers 8/8 (1.0) on vs 0/8 off; baseline reply unchanged after evaluation; replaced `exp_1`, temporary `exp_6`; `persistentUnchanged` true; natural wording and malformed cf stay normal generation; feature-off API returns `feature-off` and leaves store untouched | Explicit API or exact cf syntax only; no nested counterfactuals or natural-language detection; bounded 4 assumptions/200 chars; hypothetical answers carry normal learned uncertainty and are never learned; isolated snapshot clone only |
| 29 | Causal hypothesis learning | Delivered, integrated | `_buildCausalHypotheses` derives hypotheses from reply/input correlation, ordered sequence window (32 docs, top 64 keys) and minimal input contrast pairs (same lexical length, one varying position); statuses `possible-cause` (`contrast-supported`, confidence <=0.9), `correlation`/`weakened-correlation` (<=0.35), `observed-sequence` (<=0.4); generator `causalGain` 0.35 normalized factor only for contrast-supported `possible-cause` with correlationSupport >=3; diagnostics/summary/reply causal | `tests/features-29-causal-hypothesis-learning.test.mjs` (9) | Held-out `tova warms luma with wick at dusk`: glows 20/20 (1.0) on vs 8/20 (0.40) off (dims 12/20); `wick->glows` confidence 0.84, corr support 3, contrast support 1/against 0, seq 3; correlation-only not asserted (factor 1, reason `correlation-only-not-asserted`); sequence-only possible-cause 0; single example 0 hypotheses; thin contrast support (<3) reported but not applied regression keeps guidance choice change | Statistical evidence only, not real causality; minimal contrasts are lexical and can be confounded; confidence caps and support gate are heuristics; bounded 128 hypotheses/512 docs; no Brain-owned state |
| 30 | Outcome prediction | Delivered, integrated | `_buildOutcomes` derives reply-delta state signatures and observed document-order transitions (window 128, <=64 states, <=128 transitions); `outcomeProfile` predicts top learned successor with support, Laplace-style confidence, entropy, uncertainty, alternatives and shared next-turn cue keys; `outcomeEvaluate` scores held-out state sequences against global frequency and previous-state recency baselines with errors; `outcomeSummary`; Brain attaches `outcomePrediction` to real replies, diagnostics/stats; abstains without evidence and sets `realWorldClaim:false` | `tests/features-30-outcome-prediction.test.mjs` (8) | Held-out cyclic sequences: model accuracy 1.0 (5/5, 0 errors) on vs 0 off; frequency baseline 0.2 (1/5, 4 errors), recency 0.0 (0/5, 5 errors); broken sequence reports predicted cobalt vs truth amber error; held-out actor `sora` predicts amber->silver with next-turn key `pauses`, confidence 0.64 moderate; single observation confidence 0.4444 high uncertainty; unknown state abstains (`no-evidence`); feature-off mode off | Predictions are learned transition counts over document order only, not real-world outcomes; state signatures are reply delta keys (lexical); next-turn output is shared learned cue keys, not a full sentence; Laplace-style confidence and minConfidence 0.45 are heuristics; abstains when no transition exists; no candidate reweighting |
| 31 | Internal candidate competition | Delivered, integrated | `runCandidateCompetition` compares the strongest candidates pairwise on generic learned evidence dimensions (constraint, support, association, guidance, etc.); Condorcet consensus winner can replace scalar top only inside bounded gain (0.12) with >=2 independent evidence dimensions; normalized competition factor + diagnostics/provenance; neutral for single/tied/conflicted/wide-margin pools | `tests/features-31-candidate-competition.test.mjs` (8) | Isolated fixture (refinement off): cobalt shine 8/8 on vs amber glow 8/8 off; winner cobalt votes 3 vs top amber 1, marginRatio 1.072, factor 1.12, evidence `['constraint','support','association']`, provenance doc ids; wide-margin regression refuses override; negative controls neutral | Pairwise votes use heuristic evidence dimensions, not semantic debate; only overrides within narrow margin and with independent dimensions; bounded to pool entrants and provenance ids; zero text authored |
| 32 | Iterative response refinement | Delivered, integrated | `assessRefinementCandidate` flags structural, unsupported-claim, stale-belief/temporal, incomplete-subgoal, context/entity-mismatch and constraint-violation issues from computation trace; bounded loop max 3 rounds, penalty 0.18 per issue, factor floor 0.45; historical valid claims exempt; normalized refinement factor, trace and diagnostics; real reply carries refinement summary | `tests/features-32-iterative-refinement.test.mjs` (8) | Held-out misleading-guidance fixture: cobalt shine 8/8 on vs amber glow bright 8/8 off; provisional amber flagged `constraint-violation`, factor 0.82, rounds 2, stop `refined-output-consistent`, 1 penalized; consistent/null outputs neutral; trace/bounds round trip | Checks are bounded structural/key-coverage heuristics, not semantic proof; loops stop on first consistent pool or max 3; cannot repair wording, only re-ranks candidates; provenance ids are hashes |
| 33 | Error attribution | Delivered, integrated | `fixAnswer` analyzes real correction spans plus generated `decisionTrace`; localizes removed keys (penalty 0.18/key, floor 0.55) or falls back to traced origin; historical valid claims exempt; candidate normalized attribution factor; bounded persisted state (24 events/64 keys/16 origins) with provenance; diagnostics redaction; only real corrections write state | `tests/features-33-error-attribution.test.mjs` (8) | Real correction `high`->`low`: held-out clean `piko bright noon` chosen 7/8 (0.875) on vs 4/8 (0.50) off (off picks wrong high 4/8); wrong key factor 0.82 on vs 1 off; origin fallback factor 0.9 targets only reuse origin; 7/8 vs baseline etc.; no-change/no-analysis/no-trace paths safe | Attribution is lexical span subtraction plus trace context, not semantic blame; one correction localizes only changed keys; origin fallback is coarse; bounded state; merged candidates may retain alternate routes |
| 34 | Credit assignment across turns | Delivered, integrated | `selectiveCreditAssignments`/`applyCreditAssignments` weigh real chat decisions by overlap 0.55 + continuity 0.30 + recency 0.15 with threshold 0.35, decay 4, credit = weight*confidence, bounded amount; delayed `fixAnswer` credits target directly and associated earlier decisions, leaves distractors uncredited; normalized candidate `creditFactor`; persisted bounded state (8 decisions/assignments per event, 8 keys per assignment, 16 listed keys per event, 64 keys, 16 events); tests compare selective vs explicit indiscriminate baseline | `tests/features-34-credit-assignment.test.mjs` (8) | Delayed correction after two distractors: target direct weight 1; related earlier decision weight 0.7053/amount 0.4974, distractor weights 0.091/0.0552 uncredited; selective keys 6 vs indiscriminate baseline 6 distractor keys negative 1; related candidate factor 0.627 normalized 0.737 (off 1), direct wrong key 0.85; distractors factor 1; chosen related rate 1 both (saturated fixture), penalty candidate rate 1 vs 0 | Lexical overlap/continuity/recency/support heuristic and recency decay approximate credit, not true causal credit; only last 8 decisions considered; bounded keys/events; saturated choice fixture means factor evidence is primary; historical claims exempt |
| 35 | Learned strategy selection | Delivered, integrated | Generic strategy families map existing candidate origins/kinds (reuse, composition, structural analogy, generative chain, correction edit, temporal recall, other); generic circumstance buckets from computation-trace labels (novelty, coverage, guidance, context, plan, constraint, temporal, entity); real `fixAnswer` corrections record failures and real matching `teach` confirmations record successes (weighted, provenance, no raw text); Beta prior + bucket/global smoothing gives bounded candidate factor 0.70–1.30; merged candidates use best supported family; persisted bounded state (32 contexts/12 families/24 events); diagnostics redaction | `tests/features-35-learned-strategy-selection.test.mjs` (8) | Real corrections across 3 invented training families then held-out 4th disjoint task family, fixed seeds 1-12: learned policy picks safer alternative 11/12 (0.9167) vs fixed feature-off policy 7/12 (0.5833); reuse guided candidate factor 0.7 on vs 1 off; selected family composition; policy factor .7..1.3; real confirmation boosts family 1.1667; negative controls neutral | Generic families/buckets are coarse, not task semantics; evidence sparse and shrunk toward global/prior, so small samples stay uncertain; merged candidates avoid penalty via any clean route; only corrections/confirmations write state; factor gain and bounds are heuristics |
| 36 | Adaptive exploration | Delivered, integrated | `adaptiveExploration` adjusts candidate selection pool target (bounds 3–8) and temperature multiplier (0.55–1.75) from novelty score/status, heuristic evidence confidence, and Beta-smoothed recent observed outcomes (window 12, events 24); real `fixAnswer` failures and matching `teach` confirmations write persisted bounded outcome provenance; effective pool is min(target, candidates available), seeded selection stays deterministic; diagnostics/redaction; no raw text stored | `tests/features-36-adaptive-exploration.test.mjs` (8) | Fixed seeds familiar vs novel: familiar effective pool 5 / target pool 6 / multiplier 0.9298 / temp 0.0700; unfamiliar effective pool 3 / target pool 8 / multiplier 1.4333 / temp 0.5852 vs off familiar pool 5 / temp 0.0700 and unfamiliar pool 3 / target pool 6 / multiplier 1 / temp 0.4083; real failure outcomePressure +0.1111 raises profile, real confirmation -0.1111 lowers it; off mode pool 6/multiplier 1; fixed seeds reproduce choices/diagnostics; recent window 12 of 24 events | Novelty counts are distributional and treat singleton unknowns as novel; confidence is heuristic; observed outcomes need real corrections/confirmations and adapt only recent window; larger pool/hotter temperature is exploration budget, not a claim of better answers; available candidate count may be below target; bounds/gain constants are heuristics |
| 37 | Metacognitive failure detection | Delivered, integrated | `src/metacognition.js` profiles each real reply for unsupported inference, unresolved contradiction, repeated search states and inadequate learned vocabulary; bounded flags with evidence, penalty max 0.24, severity/uncertainty; penalty lowers confidence before temperature; state bounded 24 events with no dialogue text; unknown ratio and repeated-emitted-state thresholds; diagnostics and redaction | `tests/features-37-metacognitive-failure-detection.test.mjs` (8) | Three real failure probes: unknown `zenn vark quor` flagged inadequate vocabulary, third repeated `kavo waits` state flagged repeated-search-states, conflicting `kora hums` flagged unresolved-contradiction: flag rate 1.00 on vs 0 off; 3/3 supported prompts stayed clean both; unknown confidence lower on, penalty 0.06; off neutral penalty 0/mode off | Four flags are simple statistical/diagnostic signals, not understanding; group counters descriptive; penalty small (0.06 per flag, cap 0.24), so flags do not force a different answer; repeated search needs third identical emitted state; unknown vocabulary is a ratio heuristic; no canned explanation text is generated |
| 38 | Incremental self-supervised learning | Delivered, integrated | `src/selfsupervised.js` learns adjacent lexical key predictions from labeled rows, guidance keys and real user turns only; generated replies are refused as evidence; bounded 128 relations/32 observations; candidate reply-key factor 0.85–1.25 from predicted transitions, normalized by strongest candidate; state/summary diagnostics and redaction | `tests/features-38-self-supervised-learning.test.mjs` (8) | Balanced invented cobalt/amber carriers with four real unlabeled user turns `nemi wick cobalt shine`: held-out `tova carries wick` cobalt-family chosen 7/8 (0.875) on vs 4/8 (0.50) off; prediction top `cobalt` (count 6) on, abstains off; cobalt factor 1.199 normalized 1 vs amber factor 1.0765 normalized 0.8978 on, both 1 off; generated-reply pair counts unchanged; real correction adds `rests>quiet` | Predictions are adjacent lexical-key transition counts, not semantic or long-range inference; evidence comes only from labeled rows, guidance keys and real user turns; factor gain/bounds and 128-relation cap are heuristics; small balanced fixture is demonstration only; prediction can overfit recent user wording |
| 39 | Resource-aware inference scheduling | Delivered, integrated | `src/scheduler.js` plans bounded turn work among retrieval, exploration, refinement and consolidation by budget level (`constrained` 4, `balanced` 8, `generous` 12 work units; clamp 4–24) and measured real correction/confirmation stage utility; caps max docs, pool, refinement rounds and consolidation; default generous preserves old behaviour; `Brain.respond(..., {cancelInference:true})` returns a status before any mutation; bounded 24 events, diagnostics/redaction, no knowledge deletion | `tests/features-39-resource-aware-scheduling.test.mjs` (8) | Ten-doc fixture `tova carries wick`: constrained on retrieves 4/10 docs (0.40) vs feature-off 10/10 (1.00); work units 4 vs 12, caps maxDocs 4/pool 3/rounds 0/no consolidation vs null/8/3/true, skipped refinement and consolidation; constrained refinement rounds 0 vs generous 2; store snapshot and vocabulary unchanged; cancel returns status with snapshot unchanged; real correction/confirmation updates measured stage utility | Only retrieval latency is measured in milliseconds; exploration/refinement/consolidation costs are stage work-unit/Boolean heuristics; outcome utility is turn-level correction/confirmation attribution, not per-stage causal measurement; constraints reduce work and can skip refinement/consolidation, which may reduce answer quality on hard prompts; knowledge is never deleted; generous default largely preserves prior behaviour |
| 40 | Continual evaluation and rollback | Delivered, integrated | `src/continual.js` plus Brain checkpoints of learning payload excluding continual state itself; deterministic held-out probes from caller tasks or stored rows; evaluation compares current vs checkpoint accuracy with tolerance 0.15 and reliable-baseline guard; auto checkpoint every 16 updates and auto evaluation against previous checkpoint at next cycle; rollback restores payload and exact fingerprint while preserving continual history; bounded 3 checkpoints/16 evaluations/6 tasks; diagnostics/redaction | `tests/features-40-continual-evaluation-rollback.test.mjs` (8) | Two explicit held-out tasks: baseline accuracy 1.0/regression false; six harmful overwrites make current 0.5 vs baseline 1.0, delta -0.50, regression true (detection rate 1.00 on vs 0 off); rollback exactRecovery true, unrelated experience preserved, answers restored, fingerprint matches; automatic checkpoint created after 16 updates and next-cycle auto evaluation detects poisoned probe; off returns feature-off and creates none | Held-out probes are exact normalized reply matches on small task sets; regression tolerance and automatic interval are heuristic constants; auto probes are selected deterministically from stored rows and can miss harmful changes outside the probe set; rollback restores internal snapshot state only, not external logs or caller-held references; fingerprint is a stable non-cryptographic hash; continual history preserves rollback/regression records rather than erasing them |

## Spec verification and alignment notes (01–06)

- **01**: Added candidate statistics (frequency, compression gain, distinct neighbor contexts, context
  diversity, word types, prefix/suffix/interior counts), context-aware ranking, the stem-prefix
  interpretation guard that rejects suffix-only and suffix-dominant fragments, and persisted
  `rejectedMerges` with `subwordReport()`. Evidence appears in `docs/features.phase5.json`:
  `autoMerges: 6`, sample merge frequency 7 / gain 7 / contexts 3 / interior 3, candidate sample,
  rejected merges 0 on the main fixture; the test verifies a suffix-dominant fragment is rejected
  with provenance. Limit: this guard also rejects fragments that merely compress well as suffixes
  even if another corpus would treat them as valid; no full segmentation quality metric exists.
- **02**: No representation mismatch found (PPMI + raw baseline already implemented). Exact-wording
  verification gap fixed: added a held-out partner-retrieval test with a frequent unrelated term
  (`zell` in 8 docs, cosine 0 with `kavo`, never a neighbour; partner retrieval 4/4), plus metrics
  in the study. Docs now state the distinction between frequency and similarity explicitly.
- **03**: No clustering mismatch found. Added explicit unseen-context test (`rest near dalen` /
  `we rest near mirn`: matching sense activates with both senses retained, 16/16 study hits;
  unrelated/tied contexts stay inactive). Docs now name unseen contexts explicitly.
- **04**: Implementation gap fixed for "retaining links to supporting examples and exceptions":
  each class now stores bounded `memberLinks` (`key`, `docs`, `docIds`) and `exceptions`
  (member-specific non-majority concept neighbours with doc ids); summary exposes both. Added
  explicit non-entailment/exception test: `ren solos -> ren sings softly and claps` keeps `ren`
  in the singer class (`fit(ren,luma)=1`), records `solos/claps` as exceptions, and does not
  transfer `claps` to `luma` or novel inputs. Class fit only signals membership, never private
  properties. One-seed held-out accuracy regression (15/16 vs phase 4 16/16) is reported above.
- **05**: No induction mismatch found. Exact-wording verification gap fixed: added explicit
  reversed-edge literal negative `ren hands kavo` (with `vemi passes kavo`, `luma passes kavo`,
  unknown predicate, unknown subject) to the negative-control test and study; all have 0 relation
  matches/candidates. Documented the overlap with feature 08 latent roles on the same two-predicate
  skeleton: the 05 ablation disables `latentRoles` so it isolates 05's contribution; both features
  are independently tested on their own fixtures with the other enabled.
- **06**: No binding mismatch found. Added swapped-role/novel-combination test: two repeated-reply
  variable frames (`kavo/milo bestows ren/tavi`); novel `zuki bestows nora` vs swapped
  `nora bestows zuki` produce distinct correct replies (`zuki crowns nora and nora thanks zuki` vs
  `nora crowns zuki and zuki thanks nora`) 16/16 on vs 0/16 off, with two multi-position bindings
  in diagnostics. Confirms role order is preserved, not averaged as an unordered bag.

## Per-feature details for 07–12

### 07 Hierarchical phrase discovery
Data contract: `phrases` (id, text, keys, support, docIds, level, parent, children, followers) from
repeated 2–3 token n-grams recurring on both input and reply sides; `phraseFrames` (pattern with
literal/phrase/free slots, anchors, reply layout, support, docIds); reversible `segmentPhrases`
keeps original spacing. Baseline: `phraseDiscovery: false` (token templates/reuse only). Fixture:
8 invented colored-gate/bell/key rows; held-out `sora hears the blue bell and the gold key` ->
`the blue bell rings and the gold key glints` and new position `sora carries the red gate` ->
`the red gate creaks`. On chosen/candidate 12/12 vs 0/12. Negative controls: copper key, wrong
connector, silver key give 0 phrase candidates/active. Provenance: 9 phrases, 4 frames,
`the gold key` support 4, 2 children, follower `glints` support 4/share 1, segmentation reversible.
Persistence summary equal across round trip and feature-off reload; dynamic four new examples learn
`the warm stone` at support 4. Limits: support floor, closed-fragment pruning, bounded 24 frames,
observed slot grammar only.

### 08 Latent grammatical roles
Data contract: `roleFrames` grouped by input length, reply length, mapping signature and reply
skeleton; non-mapped positions are roles: low-cardinality keys `<= max(2, sqrt(support))` are
closed anchors, wider roles open, mapped positions mapped arguments; class-conflict and role-conflict
guards. Baseline: `latentRoles: false`. Fixture: 4 invented `kavo/milo/sora/pico rilds/bants
ren/tavi/luma/nora` -> `<object> polishes the glim`; held-out `zuki rilds vemi` ->
`vemi polishes the glim`. On chosen/candidate 8/8 vs 0/8; frame support 4, docs exp_1..4, novel
positions [0,2]. Negative controls: unknown closed role, swapped roles, known object in subject
role, same key in two roles, wrong length -> 0. Provenance roles/open positions/doc ids and summary
persist; dynamic new example raises support 4->5. Limits: needs fully mapped position and at least
one non-mapped anchor/role; all-mapped groups skipped (prevents generic positional spill-over);
bounded 24 frames; no crossing dependencies or unseen structure.

### 09 Agreement and dependency induction
Data contract: `agreementFrames` grouped by input/output length, mapping and reply literal
positions; varying reply positions become literal values, a cue input position with deterministic
co-variation (purity 1) stores `valueByCue` with per-cue provenance; mapped slot plus free
intervening filler (min gap observed, longer allowed), cue-at-end; bound max gap/frames. Baseline:
`agreementInduction: false`. Fixture: 4 invented `brings ... lantern` rows with cues `borta`/`zel`
-> `warm`/`cool`; held-out unseen object `sora brings vemi with the tall lantern zel` ->
`vemi shines cool` and longer free filler `sora brings luma near the long bright lantern borta`
-> `luma shines warm`. On chosen/candidate 12/12 vs 0/12; frame support 4, doc ids exp_1..4, cue
position 7, distance 5, filler length 4, purity 1. Negative controls: unseen cue, missing cue,
swapped cue/object positions, no filler -> 0. Persistence equal; dynamic new contrast extends
`valueByCue`; diagnostics expose frame/cue/value/filler. Limits: deterministic cue-value table
needed, one cue per dependency, filler required, bounded 24 frames, multiple simultaneous cues not
yet independent.

### 10 Analogical mapping
Data contract: `analogySchemas` cluster docs by shape `inputLen|replyLen|identity mapping pairs`
and reply skeleton; source clusters >=2 docs expose per-position openness (closed when constant);
`analogies` map a stronger schema (`source.support`) onto a smaller/single-doc target cluster
(`targetSupport < sourceSupport`) using target literals at closed positions and in non-mapped reply
positions, with explicit input/reply alignments and uncertainty (`high` single-example target,
`moderate` small cluster). Baseline: `analogyMapping: false`. Fixture: 4 invented bring/raise rows
+ single warm-stone and silver-orb targets; held-out `nora passes kori the warm stone` ->
`kori guards the warm stone` and `tavi carries miri the silver orb` -> `miri polishes the silver
orb`. On chosen/candidate 12/12 vs 0/12; schema support 4, mapping pairs `2>0,3>2,4>3,5>4`, target
support 1 uncertainty high, alignments replace `brings->passes`, `bright->warm`, `cup->stone`,
`raises->guards`; second target example lowers uncertainty and grows the target cluster. Negative
controls: source/target word mixes, missing literal, wrong carrier verb -> 0 candidates/active.
Limits: stronger-source-to-weaker-target only, requires >=1 literal target anchor, no structural
recursion, positional shape only, uncertainty remains high for single target.

### 11 Multi-hop evidence aggregation
Data contract: `aggregatePaths` over bounded concept edges with first-32-doc provenance per edge;
enumerates simple paths up to maxHops 3, fanout 4, maxNodes 48, <=6 paths/key; each path carries
hop, docIds, independent flag, novelty and effective weight; noisy-OR combines independent paths,
shared-provenance discount applies, duplicate provenance gets novelty 0/effective 0, cycles are
prevented by visited-node lists. Generator uses aggregated paths when on, old single-best
`indirectPaths` when off; diagnostics `multiHopSummary` mode `aggregated` vs `single-best`.
Baseline: `multiHopAggregation: false`. Fixture: 8 invented zefs/zenns/bants/taks chain rows;
prompt `kavo pim`: indirect reuse candidate `loron glints softly` retrieved 8/8 on vs 0/8 off
with relevance >0 and provenance doc ids, `loron` independentGroups 2, weight 0.1159 > bestSingle
0.0957, shared-doc discount 0.712. Duplicate-proof test confirms one observation cannot inflate
confidence; cycles/depth tests pass. Persistence equal, feature-off reload returns `single-best`.
Limits: chosen rate 0/8 in both modes — indirect evidence retrieves the candidate but selection
still prefers direct candidates; bounded 3 hops/4 fanout/6 paths; graph is co-occurrence, not typed
semantics; shared upstream docs are only partially independent.

### 12 Contradiction detection
Data contract: `contradictions` grouped by normalized input keys; variants by normalized reply
keys; scopes by normalized context keys (global `''`); a scope with >=2 variants is a genuine
conflict; minority share `minSupport/total < 0.2` resolves it, otherwise unresolved with
uncertainty `2*minorityShare`; variant pairs in disjoint scopes become contextual exceptions.
Unresolved conflicts balance minority candidates by `min(1.8, sqrt(maxSupport/minSupport))` while
majority gets `0.85+0.35*ratio`; resolved favors majority `0.85+0.35*ratio` and downweights minority;
contextual profile uses `contextSimilarity >= 0.34`, boosts matching variant `1+0.4*match` and
downweights other-scope variant `0.55`. Generator flags `selection.conflicted`/`ambiguous`,
reports variants in pool, keeps both claims in candidate lists. Baseline:
`contradictionDetection: false`. Fixture invented amber-light/cobalt-bell claims: unresolved 2 amber
vs 1 cobalt gives cobalt 11/12 and amber 1/12 on vs amber 11/12 and cobalt 1/12 off; resolved 6 vs 1
gives amber 8/8 and retains cobalt candidate 8/8; contextual first-dawn/last-dusk picks amber after
dawn and cobalt after dusk with scope `last dusk`/`first dawn`; same scope stays genuine conflict;
matching claims and unrelated inputs are not conflicts. Provenance includes group/variant/scope
doc ids and uncertainty; round trip summary equal, toggle-off persists, new evidence reopens a
resolved conflict when minority share rises to 0.25. Limits: lexical context similarity threshold
0.34, exact normalized input matching, 20% resolution threshold and 1.8x balance cap are heuristics;
no negation/logical inference; accidental context overlap can produce false exceptions.

## Per-feature details for 13–18

### 13 Belief revision
Data contract: experience records can be withdrawn with `withdrawn`, `withdrawnAt`,
`withdrawnReason`; records stay in the store for audit and their revisions remain. Belief claims
are derived per normalized input/reply pair with status `active`, `superseded` or `retracted`,
confidence, support, event history and dependent active hypotheses. Baseline:
`beliefRevision: false`. Fixture: invented repeated `pax glows warm` claims plus a correction to
`pax dims cool`; on stale factor 0.35 and active revised factor 1.1225, off both 1. Negative
controls: unknown claims return null, equal-support contested claims stay both active with equal
confidence, missing withdrawal fails cleanly. Provenance lists active/superseded/retracted counts,
revision events and dependent links; summary is deep-equal after round trip and toggle-off reload;
withdrawn evidence keeps its revision audit and unrelated claims stay untouched. Limits: soft
score penalties, not truth maintenance; a retracted reply can still appear through other routes;
depends on exact normalized keys and cannot invent replacement knowledge.

### 14 Source reliability learning
Data contract: provenance origin strings identify sources; confirmations and errors come from
teaching and revision lineage/corrections/withdrawals, producing Laplace reliability with explicit
uncertainty, cited experience ids, confidence and factor. Baseline: `sourceReliability: false`.
Fixture: invented `oracle` source with four clean confirmations and `rumor` with one confirmation,
one corrected claim and one withdrawal; clean reliability 0.8333/factor 1, noisy reliability
0.4/factor 0.8; held-out lumo claim bell 15/16 on vs 5/16 off; swapping source names follows history.
Negative controls: equal fresh sources both factor 1, unknown reply factor 1, clean source not
inflated. Provenance includes reliability, errors, corrected and withdrawn experiences; summary
round-trips and toggle-off reload persists. Limits: smoothed estimates are not truth; composed
citations average sources approximately; label strings carry no intrinsic trust.

### 15 Temporal knowledge
Data contract: ISO-like date/time tokens are parsed from queries and stripped from content;
half-open validity intervals come from revision timestamps and withdrawal times per record, with
`recallAt(time)`, `temporalClaims`, `temporalCandidate` and `temporalSummary`. Baseline:
`temporalKnowledge: false`. Fixture: invented `kora hums at dawn` observations days apart;
current and historical prompts 24/24 on vs 12/24 off; valid factor 1.5 and stale 0.25; correction
keeps earlier state queryable; withdrawal reopens the earlier state. Negative controls: pre-history
query recalls nothing, invalid dates fail closed, unrelated claims and fresh single observations
stay neutral, tied same-time observations stay tied; sub-60-second edits stay neutral. Provenance:
interval history, record/revision ids, active flags; summary deep-equals after round trip and off
reload returns no recall. Limits: only supplied timestamps, no tense or word-cue parsing, short gaps
remain same-session, invalid timestamps excluded.

### 16 Entity continuity
Data contract: `entityState` keeps last 4 user turns (keys and reply keys), <=12 entities with
weight/mentions/lastTurn, decay 0.65; profile uses learned distributional `contextRelation` to
resolve a cue to a prior entity; resolution requires top >=1.5x second and confidence gap >=0.12;
generator factor `1 + entityGain*confidence`; fixAnswer updates the stored turn from corrected
dialogue without guidance leakage. Baseline: `entityContinuity: false`. Fixture: invented
vora/telo/luma lessons; after `telo`, cue `luma` picks `luma greets telo` 10/10 on vs 3/10 off
(vora 5/10 off); factor 1.2906 on, 1 off. Negative controls: ambiguous `vora telo` stays unresolved,
missing relation and explicit current entity stay unboosted, no prior entities neutral. Provenance:
turn/entity summary, referent doc ids and source turns; round trip and toggle persistence equal.
Limits: recency window, no pronouns or semantic coreference, requires learned co-occurrence
relations and a heuristic margin.

### 17 Working memory
Data contract: `wm` keeps bounded goals (<=6, max age 4 turns, decay 0.65, minWeight 0.2),
entities (<=12), unresolved items (<=6) and resolved history (<=12); older goals matching the
current input boost overlapping focus keys by `1 + 0.8*min(1, overlapWeight)`; immediate prior
context blocks stale activation (`recent-context-explains-input`); unresolved conflicts persist
across distractors and resolve on decisive overlap or correction. Baseline: `workingMemory: false`.
Fixture: invented lantern/river/beacon goals; cue `lantern` after distractor picks retained reply
8/8 on vs 0/8 off (other reply 8/8 off), factor 1.8. Negative controls: recent context blocked,
unrelated turns no focus, capacities enforced, decayed weight 0.65; correction resolves ambiguity
without guidance keys. Provenance includes goals/entities/unresolved/resolved summary; round trip
and toggle-off reload persist. Limits: decay and capacity heuristics; goals are recent inputs, not
semantic plans; conflict notion is generic overlap.

### 18 Episodic memory indexing
Data contract: postings map tags (`in:`, `reply:`, `ctx:`, `bg:`, `bgctx:`, `concept:`, `src:`,
`guide:`, `shape:`, `scope:`, `support:`) to experience ids with tag categories, provenance,
updates and concept dirty state; `episodicDocs` returns a candidate superset, `episodicQuery`
reports counts/reduction, and `episodesForTag` exposes provenance queries. Incremental teach adds
one update without rebuild; corrections/withdrawals rebuild; concept neighbour postings build
lazily only for dirty docs. Baseline: `episodicIndexing: false` linear scan. Fixture: invented
tara archive episodes plus 80 distinct filler docs; matched choices/scored docs 6/6 with linear
baseline, evaluated docs 2 vs 82, reduction 0.9756, recall 1.0 for novel `tara glorp`, typo
`carris`, context-scoped query and unseen `quorvax zemi`; phase6 median 0.3591 ms vs 0.0756 ms
(4.75x on that fixture). Negative controls: unseen query retrieves 0 candidates, withdrawn episode
removes from all tags, empty brain returns 0, guidance stays separate from dialogue postings.
Provenance: posting/tag counts, source labels, last query counts; summary round-trips and toggle
persists. Limits: candidate generation only, scoring unchanged; bigram fuzzy matching is not
semantic; concept postings are approximate/lazy; posting memory is upfront cost; timing depends
on corpus size and shared keys.

## Per-feature details for 19–24

### 19 Semantic consolidation
Data contract: `_buildConsolidations` derives repeated cross-episode input-key→reply-key
associations over lexical keys from active docs, with support >= 2, identity key skipped, bounded
400 entries; each entry stores inputKey, replyKey, support, totalDocs, purity, Laplace confidence
`(support+1)/(total+2)`, docIds, exceptionsCount and exceptionDocIds; `consolidationSummary`
exposes profile/entries and `consolidationCandidate` feeds the generator. Baseline:
`semanticConsolidation: false` (all factors 1). Fixture: invented holds/luma rows with three
episodes sharing `luma glows warm`, a rare-exception key and three rest-cool rows. On vs off: shared
reply chosen 10/10 both (ceiling), consolidated factor 1.2167 vs 1, exception candidate available
10/10, exception still wins its own structural query 6/6; three-doc association support 3, purity
1, confidence 0.8; contradiction fixture support 2 with one exception keeps `exp_3` as exception.
Negative controls: missing evidence neutral (`no-consolidated-links`), one episode gives 0 entries,
identity keys skipped, unrelated rare reply keeps its own query. Provenance: entry/key counts, doc
ids, purity, confidence, exception ids; summary round-trips; corrections/withdrawals rebuild state.
Limits: lexical associations only, no semantic relation labels; small fixture saturates choice so
score factor and exception/negative controls carry the evidence; bounded 400 entries.

### 20 Interference management
Data contract: `_buildInterference` groups active docs by lexical input+context, picks the earliest
reply variant as representative prior anchor, computes support ratio, `rawRisk =
max(0,(new-old)/(new+old))`, adaptation fade 1 until new support > 3x old support then 0.25, and a
bounded anchor factor `1 + 0.8*risk*fade`; summary lists groups, prior/new doc ids, support, risk,
fade and new replies; candidate diagnostics expose reason/factor. Baseline:
`interferenceManagement: false`. Fixture: invented amber/cobalt conflict with
`contradictionDetection` off to isolate feature 20. On vs off: amber retained 19/20 (0.95) on vs
0/20 off; cobalt wins 20/20 off; unrelated milo 12/12; 6x new evidence fades protection to 0.25,
risk 0.1786 and adapts to cobalt 12/12; newer reply factor 1; anchor factor 1.2666. Negative
controls: unrelated input neutral (`no-interference`), non-anchor reply factor 1, strong new
evidence fades protection. Provenance: group/anchor counts, representative doc id, prior/new reply
keys, support and risk; summary round-trips. Limits: earliest variant is a heuristic anchor;
lexical grouping; only one prior anchor per group protected, not all old capabilities; conflict
detection must stay off in the ablation to avoid confounding.

### 21 Spaced internal replay
Data contract: Brain owns a bounded, persisted replay schedule (maxEntries 64, maxPerTurn 2,
maxReps 4, baseInterval 4, maxInterval 16, gain 0.25, decay 0.75); entries hold docId, replyKey,
nextTurn, interval, reps, strength, priority, reasons, lastReason and lastTurn.
`_replayProfile(batch)` selects due entries staggered per turn with priority reasons
(underrepresented, corrected, conflict, informative); `replaySummary` exposes schedule/bounds.
Generator boosts only candidates whose lexical reply key matches a replayed doc reply key and
whose provenance includes the doc id by `1 + gain*strength`; the experience store and support
counts are never mutated. Baseline: `spacedReplay: false`. Fixture: invented tavi route north/
south rival plus neutral milo filler for 3 warm-up turns; on the 4th turn replayed north ridge is
chosen 20/20 on vs 1/20 (0.05) off; replay factor 1.125, reps 1, boost 0.125, rival factor 1,
support unchanged 1; schedule intervals grow 4→8, ≤2 replays/turn, ≤4 reps. Negative controls:
unfilled rival neutral, unrelated doc support unchanged, bounds capped. Provenance: total replays,
entries, scheduled and processed details, per-turn cap; state round-trips exactly (pending replays
survive save/load). Limits: scheduling/priority/interval growth are heuristics, not generative
rehearsal; only same-reply-key candidates benefit; transient and bounded to 64 entries.

### 22 Novelty detection
Data contract: `_buildNoveltyStats` builds lexical key document frequencies and unordered
key-pair co-occurrence counts from active docs; `noveltyProfile` (bounded 16 content keys) returns
status known/rare-known/paraphrase/novel/empty, score, familiarity, key profiles, unknown/rare
keys, unseen pairs and reason; `noveltySummary` exposes counts. Generator discounts blind verbatim
reuse only when candidate coverage >= best non-verbatim coverage, exempts contextual sense
(`sense > 0`) and typo-tolerant `fuzzy-template` reuse, and requires unknown content-key share
>= 25% for the novel discount; temporal date annotations are stripped before profiling and
factors are normalized by the largest factor; selection confidence drops by `0.35*score`.
Baseline: `noveltyDetection: false`. Fixture: invented luma/milo/sora/pico rows; query `milo
glorp` status novel score 0.8; stored verbatim chosen 0/20 (chosenRate 0, variety 7) on vs 19/20
(0.95, variety 3) off; stored candidate novelty factor 0.64 vs 1. Negative controls: known input
selection same and factors 1, paraphrase status score 0.45 with factor 0.9291 and 0 unknown keys,
empty profile empty, never bans a stored reply, typo-grounded reuse stays neutral and outranks an
unrelated name, dated baseline matches plain query. Provenance: 7 docs, 16 keys (10 known, 6 rare),
36 pairs, sample key counts, summary round-trips. Limits: distributional frequency/pair statistics
only, not semantic novelty; 25%/coverage exemptions are heuristics; a single unknown word in a
short query marks novel; bounded key list; never establishes understanding.

### 23 Calibrated uncertainty
Data contract: calibration combines evidence strength `supportSum/(supportSum+2)`, consistency
`distinctMargin/0.35`, outcome from source reliability/corrections/belief plus persisted feedback
bias (bounded ±0.15), construction bonus (≤0.18 for learned fuzzy-template/template/relation/
latent-role/temporal origins and applied learned goals), novelty penalty `0.35*score` and conflict penalty
`0.25*uncertainty`; confidence is capped at 0.95 and threshold is 0.35. Every reply carries
`confidence` and `uncertainty {level, confidence, unsure, hedged, hedgeSuppressed}`. When unsure
and at least two distinct candidates exist, the reply is `subtype:'hedged'`, `hedged:true`, text is
the single best-evidence candidate written normally, and the learned alternatives stay only in
calibration/details (no canned disclaimer words, never two answers in one bubble); a learned
asking question may be asked instead; conflict balancing bypasses hedging; predictions/outcomes
persist. Baseline: `calibratedUncertainty: false` (raw candidate, confidence/uncertainty null).
Fixture: strong repeated kavo signal, one-row known `zumi waits` and novel `zumi glorp`. Novel
confidence 0.0301 hedged `zumi glows warm` (alternatives in details) on vs raw `glows warm`,
confidence null off; strong 0.8158 unhedged; known 0.5026 moderate unhedged;
novelty penalty 0.28; regression typo fixture constructionBonus 0.06, confidence clears threshold,
expected learned wording ≥4/6, weak novel bonus 0; correction outcome bias -0.0375; conflict
confidence drops; withdrawal lowers confidence and hedges. Negative controls: all hedge words
come from learned candidates, strong/known unhedged, capped ≤0.95. Provenance: mode, threshold,
reason, components, evidenceIds, supportSum; calibration summary survives round trip/toggle-off;
malformed calibration state rejected. Limits: heuristic calibration, not a guaranteed error
probability; uncertainty stays in details only; conflict path suppresses hedge; structural bonus can clear
threshold while status remains honest; tiny fixtures and persisted bias can drift.

### 24 Information-seeking behavior
Data contract: `_buildInquiries` learns inquiry frames only from taught replies containing `?`
that embed >=2 distinct learned non-question answer variants from docs sharing an input key;
variants are replaced by `{option1}`, `{option2}`, topic input keys by `{input}`; frames hold id,
template, example doc/question, option doc ids/replies, input keys, createdFrom and bounds
(maxFrames 16). `inquiryCandidate` computes binary entropy, expected info gain
`entropy*(1-confidence)`, helpfulness `(resolved+1)/(resolved+ignored+2)` and checks
minEntropy 0.35, minInfoGain 0.25, maxAskConfidence 0.58, helpfulness >= 0.4, and stop condition
ignored>0 with resolved=0. Brain persists inquiry state (outcomes, pending, lastOutcome,
lastDecision, totals), asks only with competing learned options and a usable frame, and on the
next user turn resolves pending by option-key overlap (returning the selected learned reply as
`inquiry-resolution`) or records ignored. Message/diagnostics expose inquiry and outcome with
redaction. Baseline: `informationSeeking: false`. Fixture: invented lumo clarification frame and
held-out milo ambiguity. On vs off: milo asks `Did you mean milo walks south or milo runs
north?` 8/8 on vs 0/8 off; resolving with `north` returns `milo runs north`, outcome resolved,
helpfulness 0.6667; ignoring with an unrelated turn gives helpfulness 0.3333 and subsequent milo
reason `asking-not-helpful` with no re-ask; learned frame `inquiry_ffb137f1` from lumo example
(option docs exp_1/exp_2, option replies lumo bright/lumo dim); round trip restores pending/
resolved; malformed inquiry rejected; kavo path and learned lumo clue controls do not ask.
Negative controls: no frame -> no ask, single competing option -> no ask, high confidence -> no
ask, low entropy -> no ask, one-variant clarification creates no frame, no pending inquiry
fabrication, offered options are real learned candidates, outcomes/entries bounded. Provenance:
frame id/template/example/option provenance, message inquiry/outcome, summary counts; state
round-trips and toggle-off persists. Limits: asks only after a clarification template is taught
with two embedded learned options; questions are frame fills from current learned candidates, not
general language generation; learned question replies return directly; resolution is lexical
option overlap; an unrelated next turn counts as ignored (no explicit decline intent detection).

## Per-feature details for 25–30

### 25 Goal inference from evidence

Data contract: derived only from active learned documents. For each input signature the language model
builds default objective hypotheses from the learned reply pattern, plus context-associated
objectives from preceding observed turns (`contextKey`/chat previous turn), corrected-doc evidence
from revisions and confirmation support. `goalSummary()` exposes ids, input/reply keys, support,
context keys, corrected docs, base score, bounds `{maxHypotheses:256, goalGain:0.3}` and mode;
`goalProfile(keys, {contextKeys})` returns active/decisive/applied/reason/confidence/uncertainty and
top hypotheses; `goalCandidate(keys, replyText, profile)` returns factor/reason. The generator
normalizes goal factors by the maximum active goal factor before applying the gain, so shared
factors do not shift temperature. Brain exposes reply `goal`, diagnostics `goals`/`goalState`, stats
`goals`; all text-bearing goal fields are removed in diagnostics redaction. Provenance: hypothesis
ids, doc ids, context keys, corrected doc ids. Persistence: derived from store/docs/chat, no Brain
owner state; snapshot round trip reproduces summary/profile. Limits: objectives are learned reply
patterns only; lexical context overlap; no semantic goal planner; temporal historical date queries
retain temporal priority (`temporal-historical-query`).

### 26 Subgoal decomposition

Data contract: `_buildSubgoalFrames` mines composite examples whose reply contains complete learned
component replies from at least two experiences and whose input skeleton repeats a reusable slot
pattern across >=2 composites; frames store pattern keys, slot position, support, composite doc
ids, components (skeleton, reply key, doc ids), and dependency edges derived from shared learned
reply/input keys; bounded `{maxFrames:64, maxSubgoals:8, subgoalGain:0.4}`. `subgoalSummary`,
`subgoalProfile(keys)` and `subgoalCandidate(keys, replyText, profile)` feed the generator and the
real reply `plan` (goal pattern, subgoals, dependencies, support/confidence, fixed anchors) plus
diagnostics `subgoals`/`subgoalState`. Provenance: frame/component doc ids; tests verify novel actor
`sora` fills learned components and dependency order while independent fixture yields empty deps.
Persistence: derived only, round trip identical. Limits: requires repeated composites and complete
component replies; dependencies are lexical key sharing, not causal planning; direct composite
replies may be selected without needing the plan.

### 27 Constraint propagation

Data contract: `_buildConstraints` mines specific input-key pair antecedents from repeated docs
(support >=2, confidence >=0.8, two-key antecedent coverage >=0.5 of learned input keys, echoed
input keys skipped as consequents) and reply-key implications; rules/implications carry ids, support,
total, confidence and doc ids, bounded `{maxRules:512, maxImplications:512, maxDepth:4,
maxRequired:12, constraintGain:0.6}`. `constraintProfile(keys)` forward-chains requirements to
depth 4 with provenance steps and reports conflicts rather than enforcing them;
`constraintCandidate` returns compatible/violated, required/missing keys and bounded factor;
generator normalizes constraint factors by the maximum so shared factor cannot alter seeded
selection. Brain exposes reply `constraints`, diagnostics/summary/stats and redaction. Persistence:
derived only. Limits: lexical statistical rules, not a logic engine; agreement/conflict rules tested
with regression cases where conflicting directly matched requirements become neutral; constraints
never ban candidates.

### 28 Counterfactual reasoning

Data contract: explicit `Brain.counterfactual({assumptions:[{input,replyText}],prompt,seed,now})`
and `respond` command `cf: assumption => reply ; prompt`; bounds `{maxAssumptions:4,
maxTextLength:200}`. The implementation clones the snapshot, replaces matching active records
(withdrawing them only in the clone), teaches temporary assumptions in the clone, clears clone
chat/recentOutputs, runs baseline and counterfactual through the real `respond` path, and returns
`mode`, `active`, `ok`, `reason`, `changed`, `persistentUnchanged`, `assumptions` with replaced and
temporary doc ids, provenance, isolation (`strategy:'snapshot-clone'`, replaced/temporary/temp store
counts), `baseline`, `answer`, bounds and caveat. `counterfactualSummary()` reports mode, invocation,
isolation, `persisted:false`, bounds; stats and diagnostics expose it and redact all hypothetical
and answer text. Persistence: no counterfactual state is stored; original store/chat/hypotheses
fingerprint is unchanged. Negative controls: missing prompt, no assumptions, >4 assumptions, empty
assumption, >200 chars, feature off, malformed/natural wording fall back safely; nested
counterfactuals are not supported. Limits: explicit syntax/API only; answers carry normal learned
uncertainty; hypothetical assumption is never learned; evaluation is isolated snapshot clone.

### 29 Causal hypothesis learning

Data contract: `_buildCausalHypotheses` uses active docs bounded `{maxHypotheses:128, maxDocs:512,
sequenceWindow:32, causalGain:0.35}`. It separates evidence: correlation from input-key/reply-key
co-occurrence; ordered sequence from later-document reply keys after an earlier input key inside the
bounded suffix window; minimal input contrast pairs with equal lexical length differing in one
position. Hypotheses carry id, cause/effect keys, status (`possible-cause`,
`weakened-correlation`, `correlation`, `observed-sequence`), evidenceLevel, confidence caps
(possible-cause <=0.9; correlation/weakened <=0.35; sequence <=0.4), correlation support/total/ratio,
contrast support/against pair ids, sequence count, doc ids and evidence tags. `causalProfile(keys)`
matching query keys returns applied only for contrast-supported `possible-cause` with
`correlationSupport >= 3`; thin contrast support is reported (`contrast-supported-below-selection-
support`) but factor 1. `causalCandidate` returns factor/reason (matching effect >1, other effect
between 0.7 and 1). Generator normalizes causal factors by max and applies gain 0.35. Brain reply
`causal`, diagnostics/summary/stats, redaction. Persistence: derived only; round trip summary/profile
identical. Negative controls: correlation-only factor 1, sequence-only possible-cause 0, single
example hypotheses 0, unrelated prompt inactive. Limitations: statistical contrast/correlation
hypotheses, never real causality claims; lexical minimal pairs can be confounded; support >=3 gate
is a heuristic tuned with guidance regression.

### 30 Outcome prediction

Data contract: `_buildOutcomes` builds state signatures from each active doc's reply delta keys
(reply lexical keys not echoed from input; fallback reply keys), then learns ordered transitions
over the last 128 active docs, bounded `{maxDocs:128, maxStates:64, maxTransitions:128,
minConfidence:0.45}`. Transitions store count, lastSeen, doc id pairs, next-input key sets and shared
next-turn keys; summary lists states/transitions, provenance, bounds, baseline and notes.
`outcomeProfile(inputText, replyText)` derives state from reply delta (or latest learned input doc),
`outcomeProfileForKey` resolves direct state; `outcomeEvaluate(heldOut)` accepts state sequences or
pairs and reports top-1 accuracy/errors/abstentions for the model plus overall-frequency and
previous-state recency baselines; `outcomeSummary()`/Brain `outcome` expose counts. Predictions
include state keys/text, next state, shared next-turn keys/hint, probability, Laplace-style
confidence, support, total, entropy, alternatives, uncertainty (`high/moderate/low/unknown`,
`uncertain`), provenance doc ids, `evidenceBased:true`, `realWorldClaim:false` and a note. Without a
learned transition it returns `status:'no-evidence'`, `abstain:true`, `predicted:false`,
`nextStateKey:null`, confidence 0; single observed transitions are `weak-transition` with high
uncertainty. Brain attaches `outcomePrediction` to generated and status replies, diagnostics
`outcome`/`outcomeState`, stats and redacts state/turn text while keeping counts/confidence/
provenance sizes. Persistence: derived from docs/order; round trip summary/profile equal; feature
off returns mode off. Negative controls: unknown state abstains, single transition weak/high
uncertainty, held-out broken cycle reports concrete error, all `realWorldClaim:false`. Limitations:
document-order correlations, lexical reply-delta signatures, no real-world predictions, not full
sentence generation of next turn (only learned shared cue keys), heuristic confidence and bounds.

## Global contract checks

- **Derived state / persistence**: all 30 features are derived lazily from `ExperienceStore` +
  `Tokenizer` and rebuilt after corrections/confirmations/equivalences. `SAVE_VERSION` remains `4`;
  feature flags live in `settings.features` (`FEATURE_KEYS` includes 25–30), are normalized on
  save/migration, and survive snapshot -> `Brain.fromSave` -> toggle-off reload. Optional persisted
  conversation state `entityContinuity`, `workingMemory`, `replay`, `calibration` and `inquiry` is
  validated on save load; features 25–30 add no persisted Brain-owned state (28 is temporary only,
  30 is rebuilt from document order, and 25–27/29 are derived). Every feature test checks
  summary/state equality after a round trip; `persistence` blocks in
  `docs/features.phase8.json` confirm it for all 30 (feature 23 records and restores calibration
  predictions after a reply). Diagnostics redaction strips all new text-bearing state
  (belief/dependent ids, source labels, temporal history, entity/WM keys and prompts, index tags,
  consolidation/interference/replay/novelty ids, calibration alternatives, inquiry templates,
  option text, question/selected-option/example texts, goal/subgoal/constraint ids and context
  keys, causal hypothesis keys/doc ids, counterfactual assumptions/answers/provenance text,
  outcome state keys/turn hints/doc ids) while keeping counts, hashes/ids, confidence, modes and
  isolation flags.
- **Real learning and response path**: no feature is an isolated demo. Every one is invoked during
  `teach`/`respond` and changes candidates, scores, selection confidence, retrieval, diagnostics,
  plans or predictions. Flags are in `src/features.js` (`FEATURE_KEYS`), all default on, toggleable
  via `Brain.setFeature(name, bool)`. Features 25–27/29 change candidate scores; 26/25 return plans/
  goals; 28 answers explicit counterfactual turns; 30 attaches real reply predictions without
  reweighting selection.
- **No hard-coding**: production `src/` has no invented fixture strings, answer tables or
  keyword/intent maps; fixtures live only in `tests/` and `scripts/features-study.mjs`.
  `tests/anti-hardcoding.test.mjs` passes 3/3.
- **Cross-feature regressions fixed with tests**: tokenizer alignment changes were kept compatible
  with older fixtures; latent roles had over-broad all-mapped and class-conflicting matches pruned
  (avoiding generic `the welcome holds neo` and wrong-class leftovers); analogical frames now skip
  all-open patterns and equal/larger target clusters, and use a smaller score boost so they do not
  hijack old templates or guidance exploration; pushed duplicate candidates merge correction
  evidence but not feature metadata that would change selection confidence; agreement base boost
  reduced and relation push order kept so template guidance choice-change tests and abstraction
  tests stay green. Phase 8 regressions: feature 27 constraints skip echoed input consequents and
  require 2-key antecedent coverage >=0.5, normalize factors by max so temporal-baseline counts
  stay equal, and report conflicting directly matched requirements without changing neutral
  factors in agreement cases; feature 29 applies a causal factor only with >=3 correlation
  support, so thin contrast evidence stays reported without erasing guidance paired-choice change
  or stress paired-choice variation (explicit regression test); feature 28 clears clone chat/
  recentOutputs and never persists assumptions; feature 30 never reweights candidates so reply
  selection is unchanged when outcome prediction is toggled.
- **Stress**: phase8 learning curve `0.6583 -> 0.875 -> 0.9583 -> 1.00 -> 1.00` (candidates
  `0.9167 -> 1.00` from 50 docs onward, final group A/B 1.00/1.00, 0 status turns); break
  attempts 13/13 pass. Full `docs/stress.phase8.json` matches `tests/stress.test.mjs`.
- **Tests**: Phase 8 final check: `npm test` passed 309/309; targeted feature suites 01–30 all pass
  alone; anti-hardcoding 3/3. Phase 8 added 52 focused tests across features 25–30 (8/8/11/8/9/8)
  including regressions for conflicting constraints, temporal-baseline preservation, guidance
  paired-choice preservation, clone isolation and outcome abstention/bounds.

## Per-feature details for 37–40

### 37 Metacognitive failure detection
Data contract: `metacognitiveFailureProfile` receives candidate/pool provenance, contradiction
profile, input keys, unfamiliar keys, duplicate routes and recent repeated states; returns mode,
flags with code/evidence, `flagCodes`, penalty (0.06 per flag capped at 0.24), severity and
uncertainty. Flags cover unsupported inference (no support docs or no reliable candidate),
unresolved contradiction, repeated search states (third identical emitted state) and inadequate
learned vocabulary (unknown key ratio >= 0.50). State events are bounded to 24 and store no
dialogue text; totals/flag counts persist; diagnostics redact texts. Baseline:
`metacognitiveFailureDetection: false` returns neutral mode/penalty 0. Fixture: four invented
carriers plus unknown `zenn vark quor`, repeated `kavo waits`, conflicting `kora hums`; flag rate
1.00 on vs 0 off, supported clean rate 3/3 both; unknown confidence lower on with penalty 0.06 and
slightly higher temperature; penalty bounded; contradiction reply stays one of the learned replies
without canned explanation words. Negative controls: supported candidate, resolved conflict, no
candidate labelled, off mode. Limits: diagnostic signals, not truth or semantic understanding;
small soft penalty; repeats need third identical state; vocabulary threshold is a ratio heuristic;
flags do not force a different answer or author an explanation.

### 38 Incremental self-supervised learning
Data contract: `observeSelfSupervised(state, { keys, source, recordId, selfGenerated, turn, at })`
learns adjacent transitions between lowercase lexical keys from taught/guidance/correction records
and real user turns (source action-weight), refuses self-generated output as evidence, tracks
counts/source provenance and caps 128 relations/32 observations;
`selfSupervisedPredict(state,{fromKeys})` returns ranked next keys, support/confidence/uncertainty
and abstains without evidence; `candidateSelfSupervisedFactor` scores reply keys against predicted
keys, gain 0.25, bounds 0.85–1.25, normalized by the strongest candidate. Baseline:
`selfSupervisedLearning: false` leaves relations empty, prediction abstains and factors are 1.
Fixture: balanced cobalt/amber carriers, four real user turns `nemi wick cobalt shine`, held-out
`tova carries wick` seeds 1–8: cobalt-family chosen 7/8 (0.875) on vs 4/8 (0.50) off; prediction
top key `cobalt` on vs none off; cobalt factor 1.25 normalized 1.25 vs amber below 1 on and both 1
off; generated-reply pair counts unchanged; real correction adds `rests>quiet` with correction
source; guidance keys observed but raw guidance never dialogue. Limits: adjacent lexical transitions
only, no semantic or long-range inference; generated replies excluded; tiny fixture demonstrates
mechanism only; factor bounds/gain and relation cap are heuristics; recent user turns can pull
prediction toward their wording.

### 39 Resource-aware inference scheduling
Data contract: exported `planInference` is pure and returns mode, level, work units, stage
allocations, caps (`maxDocs`, `poolCap`, `refinementMaxRounds`, `consolidation`), executed/skipped
stages, per-stage utility and `knowledgeRetained`; levels constrained/balanced/generous map to
4/8/12 units with clamp 4–24, pool cap 3–8, refinement rounds <=3; measured utility combines
Beta-smoothed real correction/confirmation outcomes with mean retrieval ms discount. Brain owns
bounded 24-event persisted scheduler state, records actual stage observations and outcomes,
redacts diagnostics, and returns a cancelled status before any mutation when
`respond(prompt,{cancelInference:true})` is called. Baseline: feature off uses neutral full budget
and no measured utility; default generous preserves all prior stages. Fixture: ten invented
carriers/cobalt rows, query `tova carries wick`: constrained retrieves 4/10 docs (0.40) vs off
10/10 (1.00), work units 4 vs 12, skips refinement/consolidation (rounds 0 vs generous 2), store
snapshot/vocabulary unchanged; explicit refinement fixture shows rounds 0 constrained vs 2 generous
with changed/penalized 1; real correction marks failure and confirmation marks success updating
measured utility; cancellation leaves snapshot, chat, tokenizer, neural and scheduler state
unchanged. Limits: only retrieval timing is measured in milliseconds; other stage costs and
outcome utilities are heuristics; skipped stages may reduce answer quality on hard prompts; no
knowledge deletion; cancellation is cooperative at turn boundaries.

### 40 Continual evaluation and rollback
Data contract: `Brain.createCheckpoint({label,tasks,now,auto})`, `listCheckpoints`,
`evaluateLearning({checkpointId,tasks,seeds,now,auto})` and `rollbackToCheckpoint(id,{now})`;
checkpoint stores a learning snapshot payload (continual state excluded), deterministic held-out
tasks (explicit or `selectEvaluationTasks` from active stored rows), summary counts, stable
fingerprint and bounded task text. Evaluation scores current vs checkpoint accuracy on identical
tasks/seeds, marks regression only when baseline is reliable and delta < -0.15 with fewer passed;
state keeps <=3 checkpoints, <=16 evaluations, <=6 tasks, auto interval 16. Automatic updates
evaluate the previous checkpoint then create a new auto checkpoint at each 16-update cycle. Rollback
restores the payload, compares fingerprints for exact recovery, preserves continual history
(rollback/regression/auto counts) and reports unrelated-preservation through exact fingerprint
agreement. Baseline: `continualEvaluation: false` returns feature-off and creates no auto
checkpoints. Fixture: two invented held-out tasks baseline accuracy 1.0/no regression; six harmful
effects reduce current to 0.5, delta -0.50, regression true (detection rate 1.00 on vs 0 off);
rollback exact, fingerprint matches checkpoint, unrelated row and answers restored; automatic
checkpoint after 16 updates and later auto evaluation detects poisoned probe; negative controls
unreliable baseline, no checkpoint, empty probes, malformed tasks, trimmed history and validation.
Limits: exact normalized reply match on small task sets; tolerance/interval/caps are heuristics;
auto probes can miss changes outside probe set; rollback restores internal snapshot state only
(not external logs or caller-held objects); fingerprint is a stable non-cryptographic hash;
continual history intentionally preserves rollback/regression events.

## Owner extra — Neuromodulator / chemistry layer

The final catalog flag, `neurochemistry` (default on), adds a bounded brain-chemistry proxy beyond
features 01–40 and the negative-polarity flag above. Sources are in `docs/CHEMISTRY_RESEARCH.md` (14 real papers with DOIs); design,
wiring, parameter table, controls and limits are in `docs/CHEMISTRY.md`. Module: `src/chemistry.js`.
Real-path wiring: `Brain.teach` (novelty encoding + duplicate confirmation outcome +
chemistry-modulated neural reward), `Brain.fixAnswer` (failure outcome with NE reset + ACh boost +
chemistry-modulated reward), `Brain.respond`/`src/generator.js` (per-reply decay tick, bounded
serotonin support + ACh coverage candidate factors normalized by the maximum, and chemistry
temperature multiplier), persistence validation (`Neurochemistry state is invalid`), diagnostics
with text-redacting whitelist, and `stats().neurochemistry`.
Ablation (`extra-neuromodulator-chemistry` in `scripts/features-study.mjs`, 32 seeds): invented
four-carrier `cobalt shine` support with repeated confirmations versus one guided `amber glow` row
with conflicting guidance; supported-choice rate **0.9688 on vs 0.1563 off** (31/32 vs 5/32).
Controls: off gives identity factors/temperature and zero state updates; neutral on matches off
choices; no confirmations manufactures no support preference; equal-support candidates get equal
factors; bounded/NaN/long-run checks pass (6,000 mixed updates/tick + 6,000 ticks settle to
baseline). Limits: bounded proxy, hand-set constants, invented fixture, repeated duplicate teaches
used as confirmations, coarse coverage gate, no continuous time, support counts stored examples
not truth, no biological/clinical claim. `tests/chemistry.test.mjs` has 8 tests; full `npm test`
is 492 tests. See `docs/AUDIT.md` for the Phase 11 release audit and the
current hard-to-spot failure audit, with the honest status table.

## Negative polarity and simple tense (flag 41, default on)

`negativepolarity` is its own row in the **Language honesty** group of the
Features panel. Its live readout shows `on` or `off` and the number of stored
negative facts. When on, `src/facts.js` strips a negation cue (`not`, `never`,
`n't` contractions) before parsing a plain statement, keeps the plain value,
and marks the fact `polarity: 'negative'`. Positive lookup uses only positive
facts. `Brain.teach` refuses a new fact that has the same subject key, relation
and value as a stored fact with the opposite polarity. The refusal uses plain
words, names the existing fact, stores nothing, and leaves the original fact
unchanged. The existing correction path (`fixAnswer` or a corrected taught
record) can change the fact and keeps its revision history.

Negative questions are routed only to `lookupNegativeFacts`, which matches
stored negative facts and answers with the subject. Supported shapes include
`what is not red?`, `which object is not a tool?`, `which object isn't silver?`
and `what is not made of glass?`. A negative question with no matching negative
fact abstains with the normal plain abstention text. A positive question never
answers from a stored negative fact.

Simple past and future markers in questions (`was`, `were`, `did`, `will`,
`used to` as a habit marker, not the passive `is used to make`) are rewritten
to a present-state question for fact lookup. The reply says
`I only know the current state: <present fact>.`, and carries
`replyKind: 'present-state-only'` plus `tenseOnly: true`. These questions do not
abstain and are not counted as plain present answers. The feature-off path
skips all four behaviours and keeps the earlier code path.

Fixtures live only in `tests/polarity.test.mjs` and the separate `polarity`
section of `data/eval-corpus.json`; no fixture question appears in `src/`.
Tests: 8 new polarity/tense tests plus one eval corpus test.

What is **not** modelled: event times (a fact has no start/end/history), any
inference across time (past causes, future predictions or state changes),
general logical negation (quantifiers, double negation, De Morgan rules,
nested clauses), and arbitrary tense prose beyond the listed simple markers and
question shapes. The separate temporal-knowledge feature reads explicit dates
only and does not add event times to the fact schema.

## Transitive comparison (flag 42, default on)

`transitivecomparison` is in the new **Reasoning** group of the Features panel
alongside `categoryinference` (44 runtime flags including chemistry). Its live
readout is `on · N chains ready` or `off · 0 chains ready`, where N counts
ordered comparable pairs reachable from stored same-scale comparison facts. A
four-item ordered chain shows `6 chains ready`.

When on, `src/comparisons.js` parses plain statements such as
`the box is bigger than the jar` and stores them as comparison facts with a
subject, direction (`more` or `less`), object, one scale and the comparative
word. Opposite words share one scale (`bigger`/`smaller` on `size`,
`heavier`/`lighter` on `mass`, `taller`/`shorter` on `height` with `shorter`
also usable on `length`, `older`/`younger` on `age`, `faster`/`slower` on
`speed`, and similar). Numeric quantities are never stored.

Binary questions such as `is the box bigger than the coin?` search directed
`more` edges on one scale only. A forward path answers `Yes, the box is bigger
than the coin.` and a reverse path answers `No, ... is not ...`. Superlative
questions such as `which is the biggest of the box, the jar and the coin?`
answer `The biggest is the box.` when one candidate dominates all the others through taught edges; with an exact top tie they answer
`It is a tie between <one item> and <another item>.`; with incomparable,
cross-scale or untaught candidates they
abstain with normal abstention text. Every non-abstaining reply has a second
line with the shortest chain used, for example
`the box is bigger than the jar, and the jar is bigger than the coin`.

A comparison that would close a cycle is refused at teaching time with a
plain message such as `That conflicts with what I know. The box is bigger than
the jar, so the jar is bigger than the box.` The stored facts stay unchanged.
Self comparisons are refused as well. With the flag off, comparison statements
use the older property path and every comparison inference, cycle refusal and
readout count is skipped, so earlier behaviour is restored exactly.

Fixtures live only in `tests/inference.test.mjs` and the separate `reasoning`
section of `data/eval-corpus.json`; no fixture question text appears in `src/`.
Tests: 8 new inference tests plus one eval corpus test.

What is **not** modelled: numbers or arithmetic, inference over time, any
relation family other than same-scale order comparisons, combining comparison
facts with other relations, learned scale vocabulary, or comparisons across
different scales. Superlative questions need all listed candidates to be
connected by taught same-scale facts.

## Category inference (flag 43, default on)

`categoryinference` is the second row in the **Reasoning** group of the
Features panel. Its live readout is `on · N category links` or
`off · 0 category links`, where N counts stored member-to-category links.

When on, `src/categories.js` parses plain "is a" statements (`a robin is a
bird`, `a robin is a kind of bird`, `a bird is an animal`, `a whale is a
mammal`) as category links from member to category. Each link stores the
subject label, object label and normalized keys. A loop such as `a robin is a
bird` plus `a bird is a robin` (or a self link) is refused at teaching time
with a plain message and stores nothing. Two unrelated taught categories for
the same member (`a robin is a bird` and `a robin is a fish`) are refused at
teaching time. The stored facts stay unchanged after both refusals.

`is a` questions follow the links and show the chain, for example
`Yes, a robin is an animal.` with second line
`a robin is a bird, and a bird is an animal`. `what is a robin?` lists the
direct category and the chain:
`A robin is a bird.` then `Direct category: a bird. Chain: a robin is a bird, and a bird is an animal`.
A member with no path to the asked category, an unknown member, or a question
that needs an unmodelled rule (`all ...`, `most ...`) abstains with the normal
plain abstention text.

Category properties are parsed from `birds can fly`, `a bird has feathers`,
`birds cannot swim` and member statements such as `the penguin cannot fly`.
A property question (`can a robin fly?`, `does a robin have feathers?`) uses
the nearest category along the clear chain that has that property and shows the
links plus the property fact, for example
`Yes, a robin can fly.` with
`a robin is a bird, and birds can fly`. A member's own property wins when it
differs from its category property, and the reply says
`No, a penguin cannot fly.` then
`The penguin has its own fact: the penguin cannot fly.` A positive category
property is never used to answer a negative question and a negative category
property is never used to answer a positive question; the reverse also
abstains. With the flag off, category statements use the older property path
and all category inference, readout and refusal checks are skipped.

Fixtures live only in `tests/categories.test.mjs` and the separate `category`
section of `data/eval-corpus.json`; no fixture question text appears in `src/`.
Tests: 8 new category tests plus one eval corpus test.

What is **not** modelled: general rules with `all`, `every` or `most`, numeric
or fuzzy membership, multi-property chaining beyond the single chain shown,
inference over time, inference across other relations, or guessing for unknown
members and untaught properties. Category and property patterns are a fixed
list, not learned.

## Quantity reasoning (flag 44, default on)

`quantityreasoning` is the third row in the **Reasoning** group of the Features
panel. It parses taught statements with a written number and a unit, for
example `the box weighs 5 kg`, `the plank is 2 m long`, `the jar holds 3 litres`,
`the bag has 12 apples` and `the bottle weighs 750 g`. Each fact stores the
subject, the written value, the unit, the family (`mass`, `length`, `volume` or
`count`) and whether the amount is known. The live readout shows
`on · N quantities` (or `off · 0 quantities`).

Value questions answer with the stored value and unit, for example
`The box weighs 5 kg.`, `The plank is 2 m long.`, `The jar holds 3 litres.` and
`The bag has 12 apples.` Same-family comparison questions answer in either
order, for example `The box is heavier than the jar: 5 kg is more than 2 kg.`
Same-family differences and totals show their working in one short line, for
example `The difference is 3 kg: 5 kg - 2 kg = 3 kg.` and
`The total is 7 kg: 5 kg + 2 kg = 7 kg.` A `how many more` question answers only
when both quantities are taught.

Conversions are exact and stay inside one family: kg to g (1000), m to cm (100),
m to km (1 km is 1000 m) and litres to ml (1000). A converted answer shows both
units, for example `5 kg is 5000 g.` and `2 m is 200 cm.` Mixed-family
questions refuse plainly instead of converting, for example
`I cannot convert mass to volume.`, `I cannot compare mass with volume.` or
`I cannot add mass and volume.` Count items never mix with mass, volume or
another item noun. An unparseable amount (`a few`, `many`, `several`) is stored
as an unknown quantity with no value, and questions about it abstain with the
normal plain abstention text. Untaught subjects and unsupported questions also
abstain. With the flag off, all quantity parsing, readout and answer paths are
skipped, so earlier behaviour is restored exactly.

Fixtures live only in `tests/quantities.test.mjs` and the separate `quantities`
section of `data/eval-corpus.json`; no fixture question text appears in `src/`.
Tests: 8 new quantity tests plus one eval corpus test.

What is **not** modelled: any unit family other than mass, length, volume and
count; any factor other than the listed ones; estimation, rounding,
multiplication, percentages, averaging or unit mixing; arbitrary number words;
and general arithmetic outside the facts support. Quantity and question
patterns are a fixed list, not learned.

## Honest limitations and what remains weak

- All held-out fixtures are small invented vocabularies. They show the mechanisms change behaviour
  on controlled tests, not general language understanding or open-domain intelligence.
- Features remain statistical, greedy and bounded: cosine clustering, PPMI neighbour vectors, exact
  tokens, positional skeletons and n-grams; no parser, morphology, semantic role labelling,
  coreference or paraphrase robustness beyond fuzzy token similarity. Negation and simple tense
  are now handled only by the narrow `negativepolarity` fact-layer rules described above. Multi-fact inference is
  limited to safe same-scale comparison chains under `transitivecomparison`, safe category links with nearest-category
  properties under `categoryinference` and four-family quantities under `quantityreasoning`; there are no general rules
  with `all` or `most`, no numbers outside taught quantity facts, no multi-property chaining beyond the shown chain,
  no estimation, percentages, multiplication or averaging, no inference over time and no inference across other relations.
- Thresholds (support floors, 0.5/0.45 cosine, 0.34 context similarity, 0.2 conflict resolution,
  gains, caps) were tuned on invented fixtures; they are documented heuristics, not subject
  knowledge, and larger corpora will need calibration.
- Feature 04 is back to 16/16 held-out transfer via the relation distinctiveness gate; feature 11
  indirect evidence now wins 8/8 vs 0/8 off when it explains the input better. Feature 05's simple
  predicate skeleton overlaps feature 08 latent roles, so its ablation disables `latentRoles` to
  isolate its contribution.
- Features 13–18 use bounded heuristics: soft belief penalties, smoothed source estimates, explicit
  timestamp metadata only, recency-bounded entity/WM windows and approximate posting indexes;
  none performs logical inference or semantic parsing. Feature 18 timing is one small fixture, not
  a general performance guarantee; posting memory is an upfront cost.
- Features 19–24 use bounded heuristics: consolidation is lexical co-occurrence over repeated
  episodes; interference protects the earliest variant anchor and fades after a 3x support ratio;
  replay is a scheduled transient boost, not generative rehearsal; novelty is distributional
  counts (function words count as content keys and single unknowns in short prompts look novel)
  and relies on grounded-reuse exemptions; calibration confidence is heuristic, hedges use a
  literal ` / ` join, conflicts bypass hedging, and construction bonuses can keep grounded replies
  unhedged while `uncertainty` reports the confidence honestly; information seeking needs a taught
  clarification frame with two embedded learned options, limits resolution to lexical option
  overlap, treats an unrelated next turn as ignored, and does not generate arbitrary questions.
  Small invented fixtures saturate some choice rates (e.g. consolidation 10/10 on both sides), so
  score factors, controls and negative cases are reported alongside choice counts.
- Features 25–30 use bounded heuristics: goals are learned reply-objective patterns plus lexical
  context/correction evidence; subgoals need repeated composites with complete components and reuse
  slot patterns; constraints are statistical input-pair/reply-implication rules with forward
  chaining, not logic; counterfactuals require explicit API/cf syntax (no nested or natural-language
  detection) and are snapshot-isolated; causal hypotheses distinguish correlation/sequence/contrast
  evidence but are not real causal claims and thin support is gated; outcome predictions use
  document-order reply-delta states, shared learned cue keys and heuristic Laplace-style confidence,
  and explicitly abstain without learned transitions or make real-world claims. Small invented
  fixtures saturate some choice rates (e.g. feature 26 chosen 6/6 on both sides while candidate/plan
  coverage is 6/6 vs 0/6), so factors, candidates, plans and controls are reported alongside choices.
- Features 31–36 use bounded heuristics: competition compares heuristic evidence dimensions with a
  narrow override window; refinement checks structural/key issues in at most 3 rounds; attribution
  uses changed spans plus decision-trace context; credit uses lexical overlap/continuity/recency and
  leaves unrelated distractors uncredited; strategy selection uses coarse generic origin families and
  computation-trace buckets with Beta smoothing; adaptive exploration uses distributional novelty,
  heuristic confidence and recent real outcome counts. Small fixtures can saturate choice rates
  (e.g. features 34 chosen related reply 1.0 on both sides while factor candidate rate is 1 vs 0;
  feature 36 policy application rate 1 vs 0 while profile budgets differ), so factors, profiles,
  provenance and negative controls are the primary evidence. Feature 36 can change seeded choices
  under fixed seeds; legacy feature tests that need the exact old fixed pool/temperature isolate
  `adaptiveExploration` off in their fixtures. None of 31–36 makes semantic or real-world causal
  claims.
- Features 37–40 use bounded heuristics: metacognition flags simple evidence/vocabulary/repeat/
  conflict signals with a small confidence penalty and no authored explanation; self-supervised
  learning counts adjacent lexical transitions only from labeled rows, guidance keys and real user
  turns; the scheduler measures retrieval latency but treats other stage costs and turn-level
  correction/confirmation outcomes as heuristics, and constrained budgets can skip refinement or
  consolidation; continual evaluation uses small probe sets and exact normalized matches with
  heuristic tolerance/interval, and rollback restores only internal snapshot state. Legacy fixtures
  that need exact old scoring isolate `selfSupervisedLearning` (and related new features) off.
  None of 37–40 makes semantic, real-world outcome, or causal claims.
- Feature performance cost grew with the added derived structures; no full latency/memory matrix
  across all 40 features plus chemistry exists yet. The browser UI was not changed or re-inspected
  in this phase; diagnostics fields are available to UI/helpers (and redacted by default).
- The owner-extra chemistry layer uses hand-set bounded constants and an invented conflicting-
  guidance fixture; its 0.9688 vs 0.1563 choice-rate gap shows the gates act on the real selection
  path, not general learning gains. Details and honest weak points are in `docs/CHEMISTRY.md`.
- Repository `https://github.com/cinnamongold/ProtoNeurex` is PUBLIC (visibility set and verified
  on 2026-12-19 after a clean secret scan of tree and history); default branch
  `freebuff/ae209b63ba3ba8ecbb39ef78`, branch and tags pushed. Upstream `cinnamongold/protoneuronz`
  was not touched.

## Feature 45: Conversational learning (phase 21)

`conversationallearning` is the 46th flag (row 45, Language honesty group), default on, with its
own Features panel row and live readout `on · N chat turns` (or `off · N chat turns`). It keeps a
bounded persisted `conversation` state: owner words, observed plural/verb forms, statement and
question patterns, tone/style and reply-kind wording. Plain owner statements become passive
candidate facts with provenance weight 1; explicit `teach:` lines still work with weight 3 and
confirming a passive fact raises support; corrections override the old fact with weight 5, mark
the new record `corrected`, withdraw the old record with lineage kept, and block later passive or
teach-line reversions. Unclear input asks one clarifying question and stores nothing until a clear
answer. Reply kinds `answer`, `does-not-know`, `conflicts`, `refused`, `clarified`, `tense-only` and
`unparsed` each keep wording independently; honesty kinds without wording show the in-message
system notice `The system doesn't know how to respond. Double-tap to teach it` and double-tap/fix
teaches that kind. Reply text comes from learned facts, learned chains, owner phrasing or taught
kind wording; no fixed reply sentence frames remain in `src/` and `tests/no-fixed-replies.test.mjs`
guards this. The flag off restores the old path exactly. Evidence: `tests/conversational.test.mjs`
(8 tests), `tests/no-fixed-replies.test.mjs` (2 tests), conversational eval 30/30 with 0 wrong,
no fixture strings in `src/`. Honest limits: morphology and pattern learning are bounded
observations of owner text; style mimicry is not semantic knowledge; untrained honesty kinds show
the notice until the owner teaches wording for that kind.

## Feature 58: Dream topics (phase 44)

`dreamTopics` is flag 58 in Self-learning and control, default on, with a live
readout `on · N dreams` or `off · N dreams`. The plus menu has a Dream up a
topic action with a sparkles icon. One tap makes a fresh dream and opens its own
thread dialog; the main chat log is not touched.

A topic is assembled only from learned material: word items, taught pairs and
their words, facts (subject, property and value), categories, quantities,
comparisons, layers and recent conversation turns. The generator takes an
owner-taught sentence shape (fixed function words from the owner's sentence
with content slots) and fills the slots with two or three unrelated learned
pieces. It never authors a sentence frame, topic list or phrase in `src/`, and
no dream wording literals exist there. Every topic ends as a question and every
word in it must appear in the learned vocabulary, so a dream is never a claim
about an untaught fact.

When the brain has no learned word or no usable sentence shape, the message
shows `SYSTEM_NOTICE_TEXT` inside the dream thread and a double-tap opens the
existing teach dialog. Teaching a wording there stores the preferred dream
sentence shape for later dreams.

Each dream has a short title from its content words, a topic, source pieces and
its own bounded message thread. Replies use the normal `Brain.respond` path
with the dream messages as context, so learning, answers and abstention follow
the same rules. User and brain messages carry dream marks and a Dream badge in
the dialog, and the thread shows the learned pieces it came from. The thread
can be continued, a new dream can be requested at any time, and deleting one
dream needs a second confirm in the dialog or in Knowledge. Knowledge lists
dreams under kind Dream and can open or delete one with a confirm.

Bounds are shared by producer, validator and restorer: at most 12 dreams, 150
messages per thread (the main chat bound) and 600 dream messages in total.
Over-limit dreams are refused cleanly. Dreams survive save, reload, backup
export and the readable brain file, which has a top-level `dreams` section and
a `dreams` count in the import summary. With the flag off the action is hidden
and existing dreams stay readable and manageable.

Evidence: `tests/features-44-dream-topic.test.mjs` (8 tests), full suite
655/655. Offline eval and engine-alone eval JSON are identical to Phase 43
ignoring `generatedAt`; probes are 91/91 and stress is 13/13 on the unchanged
0.6417 to 1.0 curve. On the 390x844 phone profile with 4x CPU throttle a dream
generated in 25.5 ms and the whole tap-to-open path took 280.4 ms. Main-chat
reply medians with the same five prompts were 289.5 ms before dreams and 295.6
ms after, with identical answers in the fixed-seed identity test. Preview and
live checks with cache disabled passed at 1280x800 and 390x844 with no page
errors and no horizontal overflow. Screenshots are
`docs/audit-screenshots/68-dream-topic-*.png`. Plain English guide:
`docs/BRAIN_FILE.md`.

Limits: a dream topic can be grammatically odd because the code contains no
grammar rules or authored frames; it can repeat a fill word when a shape has
more slots than chosen pieces; the generator samples bounded material at dream
time and does not reason about meaning; the wording taught through the notice
is a preferred sentence shape, not a guarantee that every future topic reads
well.
