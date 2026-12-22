# Progress

## Changelog rule

Every new piece must add a new entry at the top of `src/changelog.js` before it ships. An entry needs a real date, a short plain title, and one or two short plain lines a non-coder can read. Do not put commit hashes in the visible text. The in-app What's new page and its unread dot read that single file. `tests/changelog.test.mjs` fails if the visible entry list is unsorted, missing a date, or has an empty line.

Phase 1 is accepted. Phase 2 (Core Overhaul, all 13 spec items) is delivered. Phase 3 stress testing
and hardening is delivered. Phase 4 delivered intelligence features 01–06; Phase 5 delivered
features 07–12 (hierarchical phrase discovery, latent grammatical roles, agreement/dependency
induction, analogical mapping, multi-hop evidence aggregation, contradiction detection) and a
exact-wording alignment pass over 01–06. Phase 6 delivered features 13–18 (belief revision, source
reliability learning, temporal knowledge, entity continuity, working memory, episodic memory
indexing) and restored feature 04 to 16/16 plus feature 11 indirect selection. Phase 7 delivered
features 19–24 (semantic consolidation, interference management, spaced internal replay, novelty
detection, calibrated uncertainty, information-seeking behavior) with cross-feature regression
fixes. Phase 8 delivered features 25–30 (goal inference from evidence, subgoal decomposition,
constraint propagation, counterfactual reasoning, causal hypothesis learning, bounded outcome
prediction) with guidance/temporal-baseline regressions fixed. Phase 9 delivered features 31–36
(internal candidate competition, iterative response refinement, error attribution, credit
assignment across turns, learned strategy selection, adaptive exploration) with real-path wiring,
ablations, controls, persistence and redaction. Phase 10 delivered features 37–40 (metacognitive
failure detection, incremental self-supervised learning, resource-aware inference scheduling,
continual evaluation and rollback) with real-path wiring, checkpoints/rollback, cancellation,
ablations, controls, persistence and redaction. See `docs/FEATURES.md` for the
01–40 status table, per-feature contracts, ablations, negative controls, alignment notes and limits.
An owner-extra bounded neuromodulator/chemistry layer (flag `neurochemistry`) is documented in
`docs/CHEMISTRY.md`, grounded in 14 sources in `docs/CHEMISTRY_RESEARCH.md`; evidence is in
`docs/features.chemistry.json` and `docs/stress.chemistry.json`.
See `docs/PHASE2_REPORT.md` for Phase 2 and `docs/STRESS_REPORT.md` for Phase 3.

The attached spec is saved verbatim at
`docs/specs/02_ProtoNeuronz_40_Intelligence_Features_Revised.txt` (commit `c9daaaf`). Features
01–06 were re-read against its exact wording and mismatches fixed; features 07–30 were built from
the spec one by one. Full 01–40 numbers are in `docs/features.phase10.json`; stress snapshot is
`docs/stress.phase10.json`. Earlier snapshots remain in `docs/features.phase9.json`,
`docs/stress.phase9.json`, `docs/features.phase8.json`, `docs/stress.phase8.json`,
`docs/features.phase7.json`, `docs/stress.phase7.json`, `docs/features.phase6.json` and
`docs/stress.phase6.json`.

## GitHub

Checked once on 2026-12-19: `GITHUB_TOKEN` was present (read-only verification via GitHub API
showed auth user `cinnamongold`, id 144080127; no `gh` CLI). The repository
`https://github.com/cinnamongold/ProtoNeurex` was created under the authenticated account and
later made PUBLIC on 2026-12-19 after a clean secret scan of the tree and full history;
unauthenticated API/page/README and the remote head/tree were verified. Default branch is
`freebuff/ae209b63ba3ba8ecbb39ef78`. Upstream `cinnamongold/protoneuronz` was not touched. Token
values stay out of files, logs and replies.

## Milestones

- [x] M0: `.gitignore`, local Phase 1 commit, baseline harness (`scripts/benchmark.mjs`), baseline metrics (`docs/baseline.phase1.json`).
- [x] M1: Differential learning from corrections (item 2). New `src/differential.js`, stored analyses per correction, learned context-scoped rewrite rules, rewritten candidates and correction scoring. Tests in `tests/differential.test.mjs` (7).
- [x] M2: Guidance changes inference (item 4). Learned guidance→input/reply/outcome-feature evidence, idf and reliability weights, per-input profile, conflict/uncertainty, candidate construction bias and scoring. Whitespace tokens removed from associations and Dice overlap. Tests in `tests/guidance-inference.test.mjs` (6).
- [x] M3: Unfamiliar input and progressive inference (item 5). Lexical similarity, fuzzy template matches (discounted, reported), soft Dice, bounded multi-hop concept paths with discount and node budget, unfamiliar-term observation log (no definitions), diagnostics vocabulary redaction. Tests in `tests/unfamiliar.test.mjs` (7).
- [x] M4: Generation engine, context, structure and reinforcement (items 6, 7, 8). Multi-slot frames (fixed tokens required; no all-slot frames), context similarity with learned lexical/concept evidence, two-turn context, context-conditioned reply bias and scoped template gating, contradictory inputs retained and flagged, self-generated replies kept separate from evidence, hypothesis log bounded, generation diagnostics (context, ambiguity, selection, paths). Tests in `tests/structure-context.test.mjs` (9).
- [x] M5: Neural integration and matched-state ablations. Prompt-to-reply readout training (`learnPromptReply`), content-token prompt codes, readout diagnostics, shuffled control that permutes token-readout pairing, study script `scripts/ablation-study.mjs`, results `docs/ablation.phase2.json`, tests `tests/neural-ablation.test.mjs` (4). Ablation (6 held-out prompts × 20 seeds = 120 turns per mode): on hit 0.70 / MRR 1.00 / expected beats competing 1.00; off 0.60 / 1.00 / 0; frozen 0.15 / 0.50 / 0; shuffled 0.575 / 0.729 / 0.458.
- [x] M6: Persistence v4 and v3→v4 migration with rebuilt correction analyses and normalized new fields; `corrections[]` validation; richness score includes new evidence. Performance: cached tokenizer lookup, incremental language append and content-token readout reductions — n=500 total teach 57,145.6→1,221.5 ms, mean respond 200.34→116.09 ms, rebuild 266.22→14.15 ms. Memory UI and diagnostics show correction evidence, rewrite rules, guidance evidence, unfamiliar observations, correction/context candidate scores. Benchmark suites D/E/F/G/H refreshed; final report `docs/PHASE2_REPORT.md`; README and ARCHITECTURE updated. Tests: 88/88 pass.
- [x] Phase 3 stress harness and learning curve fixes (`71b18c3`): `scripts/stress.mjs` with learning-curve and 13 break scenarios; learned association evidence (`associationScore`, `associationGain: 0.9`); evidence-aware selection temperature; empty-input teach rejection (`empty-input`); emoji-safe signatures; guidance conflict threshold raised to consistency < 0.5; spread ablation/stress evaluation seeds; 13/13 break scenarios pass.
- [x] Phase 3 composition bonus and stress regressions (`05da3ad`): coverage bonus for novel candidates that explain more input concepts than any verbatim reply (`compositionGain: 0.6`); selection temperature 0.48; `tests/stress.test.mjs` (8 tests); ablation test uses 30 spread seeds; `docs/after.phase3.json` and `docs/ablation.phase3.json`. `docs/STRESS_REPORT.md` records the curve, break results, weak-spot changes and limits. Tests: 96/96 pass. Phase 2 weak spots: suite C guidance delta 1.78→2.18 and paired choice change 0.40→0.50 (baseline 2.17/0.50); `compositionChosenNovel` false→true; unfamiliar expected chosen 0.17/0.17/0→0.33/1.00/0.67.
- [x] Feature 01 incremental subword induction (`bb455cd`): feature flags in `src/features.js`; automatic pair merges during `observe()`, tokenizer v3 with idempotent v2 migration, subword prefix similarity in lexical matching, subword pieces in unfamiliar diagnostics; `tests/features-01-subword.test.mjs` (5). Held-out candidate rate 1.00 vs 0.00, similarity 0.7322 vs 0.6154, negative control 0.
- [x] Feature 02 distributional concepts (`a37cfcb`): lazy PPMI over raw co-occurrence with raw-count baseline, concept provenance/summaries and diagnostics; `tests/features-02-concepts.test.mjs` (5). Partner share 0.6392 vs 0.5000, hub weight 0.4055 vs 1.0000; round trip and negative control pass.
- [x] Feature 03 dynamic sense separation (`cf23d51`): context-clustered senses per input key with prototypes, docs, reply weights; generator sense factor/confidence and diagnostics; `tests/features-03-senses.test.mjs` (6, including tied-context regression). Context-directed pick 16/16 vs 4/16; dynamic 2→3 senses.
- [x] Feature 04 concept abstraction (`2378a5f`): bounded deterministic clusters over concept rows; `abstractionFit` in template/frame matching and relation typing; `tests/features-04-abstraction.test.mjs` (4). Slot transfer 16/16 vs 8/16; unseen key neutral.
- [x] Feature 05 typed relationship induction (`9a99e24`): typed anchors (subject/predicate) and open object slot with reply positions, support and provenance; `tests/features-05-relations.test.mjs` (5). Held-out filler 8/8 vs 0/8; four negative controls reject; dynamic support update.
- [x] Feature 06 compositional binding (`fa2cf27`): bound variables fill repeated reply positions; repeated input variables must bind consistently; `tests/features-06-binding.test.mjs` (5). Novel filler 8/8 + repeated input 8/8 vs 0/16; inconsistent binding rejected.
- [x] Cross-feature fixes (`629fd13`): ranked sense margin prevents arbitrary sense activation on tied/contradictory contexts; relation slot transfer respects abstract-class fit. 126/126 tests pass. `scripts/features-study.mjs` writes `docs/features.phase4.json`; `docs/FEATURES.md` status table; `docs/stress.phase4.json` curve 0.70→1.00 with 13/13 breaks; `docs/after.phase4.json` refreshed.
- [x] Spec saved verbatim (`c9daaaf`): `docs/specs/02_ProtoNeuronz_40_Intelligence_Features_Revised.txt` (121,981 chars, 312 lines).
- [x] Feature 01 spec alignment (`5640767`): candidate frequency/compression gain/context evidence, context-aware ranking, stem-prefix interpretation guard rejects suffix-only/suffix-dominant fragments with persisted `rejectedMerges` and `subwordReport()`; `tests/features-01-subword.test.mjs` (6).
- [x] Feature 07 phrases (`1341c72`): repeated input/reply phrases + hierarchy + reversible segmentation + phrase frames/followers; `tests/features-07-phrases.test.mjs` (5); chosen/candidate 12/12 vs 0/12.
- [x] Feature 08 latent roles (`69cde10`): closed anchors, open roles, mapped arguments with role/class conflict guards; `tests/features-08-roles.test.mjs` (5); 8/8 vs 0/8.
- [x] Feature 09 agreement (`913d0b7`): purity-1 cue co-variation table, mapped slot, free intervening filler, cue-at-end; `tests/features-09-agreement.test.mjs` (5); 12/12 vs 0/12.
- [x] Feature 10 analogy (`612f8ec`): mapping-shape source schema openness transferred to smaller/single target clusters with target literals, alignments, uncertainty; `tests/features-10-analogy.test.mjs` (5); 12/12 vs 0/12.
- [x] Feature 11 multi-hop (`b3f79be`): provenance-aware bounded path aggregation, noisy-OR with shared-doc discount and duplicate novelty 0; `tests/features-11-multihop.test.mjs` (5); indirect reuse candidate 8/8 vs 0/8 (chosen 0/8 both — honest limit).
- [x] Feature 12 contradictions (`42044e2`): scoped genuine conflicts, contextual exceptions, balancing/resolution factors, conflict diagnostics; `tests/features-12-contradictions.test.mjs` (5); unresolved minority cobalt 11/12 vs 1/12 off; plus feature-interaction regression fixes keeping older tests green.
- [x] Features 02–06 exact-wording alignment (`428bb7d`): held-out concept retrieval + frequent-unrelated control; unseen-context sense test; abstraction `memberLinks` + `exceptions` provenance and non-entailment test; explicit reversed-edge relation `ren hands kavo`; swapped-role/novel-combination binding test. 35/35 focused tests pass.
- [x] Feature 04/11 fixes (`257fc52`): relation distinctiveness gate restores feature 04 held-out transfer to 16/16; multi-hop distinctiveness gate lets indirect evidence win when it explains the input better (chosen and reuse 8/8 on vs 0/8 off), with regression tests; full suite 162/162 at that point.
- [x] Feature 13 belief revision (`7c1bb38`): withdrawn audit fields and `Brain.withdrawExperience`; active/superseded/retracted belief claims with confidence, history and dependents; generator stale discount (0.35) and revised-active gain (1.1225); `tests/features-13-belief-revision.test.mjs` (7); stale factor 0.35 vs 1, contested claims stay equal.
- [x] Feature 14 source reliability learning (`a9fdda5`): Laplace reliability from confirmations/errors (corrections and withdrawals), explicit uncertainty, conservative below-neutral factors (clean 1, noisy 0.8); `tests/features-14-source-reliability.test.mjs` (7); held-out reliable claim 15/16 on vs 6/16 off; label swap follows history.
- [x] Feature 15 temporal knowledge (`fb0e05c`): ISO query parsing, half-open validity intervals from revisions/withdrawals, `recallAt`/temporal claims/candidates/summary, factors 1.5/valid and 0.25/stale, historical candidate injection; `tests/features-15-temporal-knowledge.test.mjs` (7); current+historical 24/24 on vs 14/24 off; pre-history no recall.
- [x] Feature 16 entity continuity (`e1b88a4`): bounded recent-turn entity state (4 turns, 12 entities, decay 0.65), distributional relation resolution with distinctiveness margin, generator factor `1+confidence`; `tests/features-16-entity-continuity.test.mjs` (8); cue telo 10/10 on vs 3/10 off; ambiguous stays unboosted.
- [x] Feature 17 working memory (`0e2b70c`): bounded goals/entities/unresolved/resolved state, older-goal focus boost, recent-context block, unresolved persistence and correction resolution; snapshot/validation restore; `tests/features-17-working-memory.test.mjs` (8); retained goal 8/8 on vs 0/8 off; bounded and decays.
- [x] Feature 18 episodic memory indexing (`ccfd8cf`): incremental postings for keys, bigrams, contexts, concepts, guidance, shape, scope and provenance; lazy concept refresh; indexed vs linear retrieval in generator with matched choices; redaction of all new diagnostics/state for `.pnz` reports; `tests/features-18-episodic-indexing.test.mjs` (8); evaluated docs 2 vs 82 (reduction 0.9756), recall 1.0 across novel/typo/context/unseen, phase6 timing 0.3591 ms vs 0.0756 ms (4.75x).
- [x] Phase 6 study and docs: `scripts/features-study.mjs` extended to 01–18; `docs/features.phase6.json`; `docs/stress.phase6.json` curve 0.6917→0.8083→0.8667→0.9333→1.00 with 13/13 breaks; `docs/FEATURES.md`, README and ARCHITECTURE updated. Final `npm test`: 207/207 pass; anti-hardcoding 3/3.
- [x] Feature 19 semantic consolidation (`30cc038`): repeated cross-episode input→reply key associations with Laplace confidence, purity, exception doc ids and bounded 400 entries; generator boost normalized by weakest candidate factor; `tests/features-19-semantic-consolidation.test.mjs` (8); shared-reply factor 1.2167 vs 1, exception candidate available 10/10 and still wins its own query 6/6.
- [x] Feature 20 interference management (`2de1afd`): lexical input+context groups, representative prior anchor = earliest reply variant, risk `(new-old)/(new+old)`, protection factor `1+0.8*risk*fade`; `tests/features-20-interference-management.test.mjs` (8); contradictionDetection-off ablation old amber 19/20 on vs 0/20 off, 6x new evidence fades protection and adapts to cobalt 12/12.
- [x] Feature 21 spaced internal replay (`171834b`): Brain-owned persisted bounded replay schedule (64 entries, 2/turn, 4 reps, intervals 4→16, gain 0.25, decay 0.75), due-turn priority/strength boosts, reply-key matched candidate factor, store untouched; `tests/features-21-spaced-replay.test.mjs` (8); replayed north ridge 20/20 on vs 1/20 off, support unchanged.
- [x] Feature 22 novelty detection (`d54d85e`): key document frequencies and unordered pair co-occurrence, known/rare-known/paraphrase/novel/empty profiles, coverage-conditioned verbatim reuse discount, normalized factors, confidence/exploration effect, summary/diagnostics; `tests/features-22-novelty-detection.test.mjs` (8; later +1 regression); `milo glorp` stored replies 0/20 variety 14 on vs 19/20 variety 3 off; known neutral.
- [x] Feature 23 calibrated uncertainty (`1cd23f6`): evidence strength, distinct-candidate consistency, outcome/reliability/correction/belief history plus persisted feedback bias, novelty/conflict penalties, confidence cap 0.95 threshold 0.35, learned-alternative ` / ` hedges with conflict bypass, persisted predictions/outcomes; `tests/features-23-calibrated-uncertainty.test.mjs` (8; later +1 regression); strong 0.8158 unhedged, novel 0.2015 hedged, withdrawal lowers confidence and hedges.
- [x] Feature 24 information-seeking (`103b515`): inquiry frames learned only from taught clarification questions embedding ≥2 learned answer variants, entropy/expected-info-gain/confidence/helpfulness gates, persisted asked/resolved/ignored outcomes and pending question, resolution via option-key overlap, redacted diagnostics; `tests/features-24-information-seeking.test.mjs` (8); held-out milo asks 8/8 on vs 0/8 off; resolution returns chosen learned reply, ignored lowers helpfulness to 0.3333 and stops asking.
- [x] Phase 7 cross-feature regressions and docs (`9e04601` plus docs commit): fixed novelty grounding/date annotation handling, calibration construction bonus and belief-score precision with explicit regression tests (features 22 and 23 now 9 tests each); study script extended to 01–24 and `docs/features.phase7.json` written; `docs/stress.phase7.json` curve 0.6583→0.825→0.8583→0.9417→1.00 with 13/13 breaks; `docs/FEATURES.md`, README and ARCHITECTURE updated.
- [x] Feature 25 goal inference (`987f5ba`): derived bounded goal hypotheses (max 256, gain 0.3) from learned input→reply objectives plus context overlap, corrections and confirmations; decisive context/outcome support only; temporal historical priority preserved; `tests/features-25-goal-inference.test.mjs` (8); study on 11/12 vs off 8/12, tie stays uncertain, corrected outcome `noro beta`.
- [x] Feature 26 subgoal decomposition (`54db4c4`): learned decomposition frames from composite replies containing complete component replies and reusable slot patterns across >=2 composites (max 64 frames/8 subgoals, gain 0.4), shared-key dependencies, plan/diagnostics; `tests/features-26-subgoal-decomposition.test.mjs` (8); plan/candidate 6/6 vs 0/6, chosen 6/6 both, unrelated/single controls none.
- [x] Feature 27 constraint propagation (`f68474c`): mined specific input-pair requirements and reply implications (512 rules/implications, depth 4, maxRequired 12, gain 0.6); forward chaining, conflicts reported not enforced, normalized factors; `tests/features-27-constraint-propagation.test.mjs` (11, 3 regressions); good reply 20/20 on vs 14/20 off; negative weak/split/unrelated none.
- [x] Feature 28 counterfactual reasoning (`bd760ed`): explicit `Brain.counterfactual` API and `cf:` command, snapshot-clone isolation replacing/teaching temporary assumptions without persistence, real reply-path comparison, provenance/isolation/caveat/redacted diagnostics; `tests/features-28-counterfactual-reasoning.test.mjs` (8); cf turns and hypothetical hits 8/8 on vs 0/8 off, persistent state unchanged.
- [x] Feature 29 causal hypothesis learning (`0941322`): contrast/sequence/correlation-separated hypotheses (128 cap, correlation <=0.35, sequence <=0.4, possible-cause <=0.9, gain 0.35), minimal-pair contrasts, selection factor gated on >=3 correlation support; `tests/features-29-causal-hypothesis-learning.test.mjs` (9, including thin-support guidance regression); glows 20/20 on vs 11/20 off; correlation-only unasserted, sequence-only no possible-cause.
- [x] Feature 30 outcome prediction (`98911f4`): reply-delta state signatures and document-order transitions (128 docs/64 states/128 transitions/minConfidence 0.45), `outcomeProfile`/`outcomeProfileForKey`/`outcomeEvaluate`/`outcomeSummary`, frequency and recency baseline evaluation with errors, abstention and weak-transition uncertainty, `realWorldClaim:false`, real reply `outcomePrediction`, redaction; `tests/features-30-outcome-prediction.test.mjs` (8); held-out model 5/5 (1.0) vs frequency 0.2/recency 0.0/off 0, broken-cycle error reported.
- [x] Phase 8 study and docs: `scripts/features-study.mjs` extended to 01–30 and `docs/features.phase8.json` written; `docs/stress.phase8.json` curve 0.6583→0.875→0.9583→1.00→1.00 with 13/13 breaks; `docs/FEATURES.md`, README and ARCHITECTURE updated; final `npm test` 309/309 pass, anti-hardcoding 3/3.
- [x] Feature 31 internal candidate competition (`0902328`): pairwise consensus over generic learned evidence dimensions with bounded gain 0.12 and independent-dimension/provenance requirements; `tests/features-31-candidate-competition.test.mjs` (8); isolated fixture cobalt shine 8/8 on vs amber glow 8/8 off, votes 3/1 factor 1.12; wide-margin/tie/single controls neutral.
- [x] Feature 32 iterative response refinement (`a21407c`): bounded max 3 rounds, penalty 0.18/floor 0.45, structural/key/constraint/stale/subgoal/context/entity/unsupported issue flags with historical exemptions and normalized factor/trace; `tests/features-32-iterative-refinement.test.mjs` (8); cobalt shine 8/8 on vs amber glow bright 8/8 off, constraint-violation factor 0.82, consistent output stops early.
- [x] Feature 33 error attribution (`8d0bebb`): generated `decisionTrace` plus real correction spans localize removed keys (penalty 0.18/key, floor 0.55) or fall back to traced origin; bounded persisted 24 events/64 keys/16 origins with provenance/redaction; `tests/features-33-error-attribution.test.mjs` (8); clean candidate bright 7/8 on vs 5/8 off (off high 3/8), key factor 0.82, origin fallback 0.9, no-change/no-trace safe.
- [x] Feature 34 credit assignment across turns (`de08821`): `src/credit.js` selective weights overlap .55/continuity .30/recency .15, threshold .35, recency decay 4, delayed real-chat `fixAnswer` credits target and associated decisions, distractors uncredited; normalized candidate factor; 8 decisions/64 keys/16 events; `tests/features-34-credit-assignment.test.mjs` (8); related weight .7053/amount .4974, factor .627 normalized .737 vs off 1, distractors factor 1 vs explicit indiscriminate baseline penalties.
- [x] Feature 35 learned strategy selection (`8dbe803`): `src/strategies.js` generic origin families + computation-trace circumstance buckets, real correction failures and matching teach confirmations, Beta bucket/global smoothing with bounded 0.70–1.30 factor, merged candidate best route, bounded 32 contexts/12 families/24 events, redaction; `tests/features-35-learned-strategy-selection.test.mjs` (8); held-out task family fixed seeds target 11/12 (0.9167) on vs 7/12 (0.5833) off, guided factor 0.7, confirmation boost 1.1667.
- [x] Feature 36 adaptive exploration (`1978c43`): `src/exploration.js` bounded pool 3–8 and temperature multiplier 0.55–1.75 from novelty, confidence and Beta-smoothed recent real outcomes (window 12, 24 events), persisted provenance and redaction, deterministic fixed seeds; `tests/features-36-adaptive-exploration.test.mjs` (8); familiar pool 6/multiplier 0.9298 vs novel pool 8/multiplier 1.4333 (off pool 6/multiplier 1), failure/success pressures ±0.1111; legacy exact-baseline fixtures isolate feature 36 off.
- [x] Phase 9 study and docs: `scripts/features-study.mjs` extended to 01–36 and `docs/features.phase9.json` written; `docs/stress.phase9.json` curve 0.6417→0.875→0.9583→1.00→1.00 with 13/13 breaks; `docs/FEATURES.md`, README and ARCHITECTURE updated; final `npm test` 357/357 pass, anti-hardcoding 3/3.
- [x] Part A private repository publish: checked `GITHUB_TOKEN` once (auth user `cinnamongold`), created PRIVATE `https://github.com/cinnamongold/ProtoNeurex`, set `origin`, pushed branch and tags, verified remote head and tree via API; upstream `cinnamongold/protoneuronz` untouched.
- [x] Feature 37 metacognitive failure detection: `src/metacognition.js` bounded profile/state/summary for unsupported inference, unresolved contradiction, repeated search states and inadequate vocabulary; penalty max 0.24 lowers confidence before temperature; unknown input and repeated/conflict real paths wired; snapshot validation/redaction; `tests/features-37-metacognitive-failure-detection.test.mjs` (8); three real failure probes flag rate 1.00 on vs 0 off, supported clean 3/3 both.
- [x] Feature 38 incremental self-supervised learning: `src/selfsupervised.js` adjacent-key predictive relations from labeled rows, guidance keys and real user turns; generated replies refused; bounded 128 relations/32 observations, candidate factor 0.85–1.25 normalized; `tests/features-38-self-supervised-learning.test.mjs` (8); held-out cobalt family 7/8 (0.875) on vs 4/8 (0.50) off, prediction top `cobalt` on vs abstain off, generated pair counts unchanged.
- [x] Feature 39 resource-aware inference scheduling: `src/scheduler.js` pure bounded plan (constrained 4/balanced 8/generous 12 units, clamp 4–24) caps docs/pool/refinement/consolidation from budget and measured real correction/confirmation utility; default generous preserves old behaviour; cancellation via `cancelInference:true` before mutation; bounded 24-event state/redaction; `tests/features-39-resource-aware-scheduling.test.mjs` (8); constrained retrieves 4/10 docs vs off 10/10, refinement rounds 0 vs generous 2, store unchanged, cancelled snapshot unchanged.
- [x] Feature 40 continual evaluation and rollback: `src/continual.js` plus Brain checkpoints/evaluate/rollback with payload excluding continual state, deterministic held-out probes, tolerance 0.15 reliable-baseline guard, auto checkpoint every 16 updates and auto evaluation at next cycle, rollback exact fingerprint and preserved continual history, bounded 3 checkpoints/16 evaluations/6 tasks, validation/redaction; `tests/features-40-continual-evaluation-rollback.test.mjs` (8); baseline 1.0/harmful 0.5 delta -0.50 regression true (rate 1.00 vs 0 off), rollback exact/unrelated preserved, auto cycle detects poisoned probe.
- [x] Phase 10 study and docs: `scripts/features-study.mjs` extended to 01–40 and `docs/features.phase10.json` written; `docs/stress.phase10.json` curve 0.6417→0.8833→0.9583→1.00→1.00 with 13/13 breaks; `docs/FEATURES.md`, README and ARCHITECTURE updated; final `npm test` 389/389 pass, anti-hardcoding 3/3; legacy exact-baseline fixtures isolate new features off where needed.
- [x] Owner extra chemistry layer: `src/chemistry.js` bounded neuromodulator proxy (14 sources, `docs/CHEMISTRY_RESEARCH.md`, `docs/CHEMISTRY.md`), flag `neurochemistry` default on, wired into teach/fix/respond/generator/neural reward, persistence validation, diagnostics redaction and off switch; `tests/chemistry.test.mjs` (8); ablation supported-choice 0.9688 on vs 0.1563 off (32 seeds, negative controls); study entry writes `docs/features.chemistry.json`; fresh stress `docs/stress.chemistry.json` 13/13; legacy fixtures 14/20 isolate `neurochemistry` off.
- [x] Part A2 public publish: scanned tracked tree and `git log -p` for secret patterns and key/env filenames with no findings; PATCHed `private=false`; verified unauthenticated API `private:false`, public page/README, default branch and untouched upstream.

## Percent reasoning (Phase 27, feature 48)

`percentreasoning` is the fourth row in the **Reasoning** group of the
Features panel, default on, with a live readout `on · N percent facts`. It
uses `src/percent.js` and exact integer ratios only. Taught quantity facts
(such as `the jar holds 400 ml`) and plain number facts (`the price is 200`)
are safe bases, so `what is 25% of the jar?` answers `25% of 400 ml is 100 ml`.
It also handles plus/minus percent questions, relative links
(`the box is 20% heavier than the jar`), percent-change statements and
questions, and percent-versus-number comparisons such as
`is 30% of 200 more than 50?`. Mixed-unit comparisons and division by zero
(for example percent change from 0) refuse with learned reply-kind wording;
untaught, unknown and percent-of-percent bases abstain and never invent a
base. Exact finite decimals with up to four places print exactly; other
values say `about` with one decimal every time (`(4 - 3) / 3 = about 33.3%`).
With the flag off, percent statements parse as before, no percent facts or
answers are created and quantity routing is unchanged. Tests are in
`tests/percent.test.mjs`; the separate eval section is `percent` in
`data/eval-corpus.json` (**41/41**, 5 abstained, 4 refused, 0 wrong) and every
existing eval number is unchanged.

## Quantifier rules (Phase 28, feature 49 / 52nd phase)

`quantifierreasoning` is the fifth row in the **Reasoning** group of the
Features panel, default on, with a live readout `on · N rules`. It uses
`src/quantifiers.js`. Taught statements keep their strength word: `all dogs
are animals`, `most birds can fly`, `no fish have feathers`, `some students
like math` and `not all cats are friendly`. `all` answers yes with certainty,
`no` answers no, and `most`, `some` and `not all` stay undecided (the
does-not-know kind, learned wording via double-tap). `probably` questions with
a `most` or `some` rule answer with the owner's own weak wording, never
stronger. `all` is-a links chain, alone or with owner-named category links,
and inherit `all` properties; weak links and weak ancestor rules do not
chain. Cycles refuse with `quantifier-loop` and contradictions (direct or
implied by an all chain) refuse with `quantifier-conflict`, leaving stored
facts unchanged for a correction. Untaught subjects, named things with no
owner naming and parts of a class not covered by a rule abstain. Repetition
never upgrades `most`, one statement never strengthens another, and `not all`
stays its own strength. With the flag off, statements parse as before and no
quantifier facts or answers are created. Tests are in `tests/quantifiers.test.mjs`;
the separate eval section is `quantifier` in `data/eval-corpus.json` (27/27,
7 abstained, 5 refused attempts, 0 wrong) and every existing eval number is
unchanged. Screenshots are `docs/audit-screenshots/52-quantifiers-*.png`.

## Loose numbers and bounds (Phase 29, feature 50 / 53rd phase)

`estimatereasoning` is the sixth row in the **Reasoning** group of the
Features panel, default on, with a live readout `on · N estimates`. It uses
`src/estimates.js`. Loose statements such as `about 30 people`, `roughly 5 km`
and `around 20 minutes`, and bounds such as `at least 5 kg`, `at most 10`,
`up to 8 people` and `less than 3 kg`, are stored with a marker
(`about`, `lower` or `upper`), the owner's word and the four-family quantity
metadata. Direct answers reuse the owner's wording, so `roughly` stays
`roughly`. Derived equations use one fixed display per marker: `about`,
`at least` or `at most`, as documented in `docs/EVAL.md`. A loose result is
always marked; bounds stay bounds. Sums and differences follow sound interval
rules: lower plus lower stays lower, upper plus upper stays upper, `about`
plus anything stays `about`, and upper minus upper gives a sound upper bound
instead of an exact value. Lower minus lower abstains because the answer
would be a guess. Percentages keep the base marker. Repeated statements never
sharpen a marker. Contradictory bounds (a lower bound above an upper bound,
or an exact value outside a bound) refuse with `estimate-conflict`, show both
owner wordings and leave stored facts unchanged for a correction. Untrained
or undecidable questions (rough comparisons, lower-minus-lower, untaught
subjects) abstain with the does-not-know notice, and mixed units keep the
existing refusal rules. With the flag off, statements parse as before and no
estimate facts, answers or readouts are created. Tests are in
`tests/estimates.test.mjs`; the separate eval section is `estimates` in
`data/eval-corpus.json` (25/25, 3 abstained, 2 refused attempts plus 1 refused
question, 0 wrong) and every existing eval number is unchanged. Screenshots
are `docs/audit-screenshots/53-estimates-*.png`.

## Phase 41: history and undo

Phase 41 adds the 55th flag `historyUndo` (default on) and a bounded newest-first
history of the last 10 learning actions in `src/history.js`: teaches, fixes,
guidance edits, feature toggles, imports, restores and observable automatic chat
learning. Entries keep turn/time, kind, stable id, capped input/reply (80 chars),
capped detail (120 chars) and what changed (new experience, revision, correction
layer, credit applied). Undoable entries hold one compact inverse patch (max
65,536 bytes each, 131,072 bytes total) instead of a second snapshot. Undo works
one step at a time, newest active entry first, only when the current learning
state matches the stored after-state; it restores the exact prior snapshot via
`Brain.fromSave`, marks the entry undone and deletes its patch. Refusals
(`later-dependent-learning`, `automatic-learning`, `import-not-undoable`,
`restore-not-undoable`, `feature-off`) leave state untouched and explain why.
The History panel sits beside Features and Lab in the header and learning menu,
with plain rows, icon buttons, a Confirm undo step and no phone overflow at 390.
Tests are in `tests/features-41-history-undo.test.mjs`; screenshots are
`docs/audit-screenshots/65-history-*.png`.

## Phase 42: knowledge search and pins

Phase 42 adds the 56th flag `knowledgeSearch` (default on) and a Knowledge panel
in the header and learning menu next to History, Features and Lab. Search covers
taught pairs, fixed replies and their layers, facts with lineage, comparison and
category chains, chat turns, and learned or category words. It matches visible
wording the user typed, never internal keys, and shows the type, turn or time
and a short preview. Filters cover the six kinds and a warning/conflict filter.
Opening an item shows full learned wording, what it was built from, layers, a
plain why explanation and the matching Phase 41 history entries. Pins are
bounded at 8, sort matching results first, unpin in one tap, survive save,
reload, import and undo, and never change answers. Bounds live in
`src/knowledge.js` (`KNOWLEDGE_BOUNDS`) and are shared by the producer, save
validator and restorer. The panel does no work on open or during normal replies:
search runs lazily after a 140 ms typing debounce with the query capped at 80
characters. Tests are in `tests/features-42-knowledge-search.test.mjs` (6, full
suite 639/639). Full offline eval and engine-alone eval JSON are identical to
Phase 41 ignoring `generatedAt`; probes are 91/91 and stress is 13/13 with the
same 0.6417 to 1.0 curve. Phone profile answer time stayed within noise (median
242.95 ms after vs 262.37 ms before over 8 alternating runs). On the 390x844
browser phone profile with 4x CPU throttle, panel open took 12.6 ms with no
search work and the first search took 201.1 ms including the 140 ms debounce
(213.7 ms combined); a broad query took 202.5 ms. Screenshots are
`docs/audit-screenshots/66-knowledge-*.png`.

## Phase 43: readable brain file

Phase 43 adds the 57th flag `readableBrainFile` (row 57 in Self-learning and
control, default on, readout `on · readable file` or `off · old blob`).
Settings has Export brain and Import brain buttons with readable icons next to
the existing backup buttons. Export writes a plain indented `.pnz.json` file
with a fixed key order (format, schema, app, appVersion, exportedAt, counts,
then taught, fixed, facts, categories, quantities, comparisons, chains, layers,
words, pins, conversation, and exactState last). Only `exportedAt` changes
between exports of an unchanged brain, so exports are byte-identical. Owner
text is stored as typed. Import validates the file, shows a summary with when
it was made, app version, schema version, item counts and the current brain
counts and file size, then offers Merge or Replace. Merge keeps existing
wording on direct clashes and lists them; Replace shows one more confirmation
before calling `replaceBrainFile` with `confirmed: true`. Every refusal leaves
the current brain byte-identical, and a fuzz test proves mutated files never
half-apply. `exactState` carries answer-relevant state for lossless import and
leaves out `continualEvaluation` checkpoints and `migration` bookkeeping. A
2 MB cap and item/text bounds apply to export, validation and restore. With the
flag off, Export brain returns the exact old backup blob. A real 98-taught-pair
brain exports to 825,906 bytes (about 807 KB). Tests are in
`tests/features-43-brain-file.test.mjs` (8, full suite 647/647). Full offline
eval and engine-alone eval JSON are identical to Phase 42 ignoring
`generatedAt`; probes are 91/91 and stress is 13/13 on the same 0.6417 to 1.0
curve. Preview checks at 1280x800 and 390x844 with cache disabled passed for
settings, export, import summary, merge clash listing, second-confirmed replace
and flag-off old blob, with no horizontal overflow. Live checks on the rebuilt
GitHub Pages app at the same sizes and cache setting also passed with no page
errors. Plain English guide: `docs/BRAIN_FILE.md`. Screenshots are
`docs/audit-screenshots/67-brain-file-*.png`.

## Next

Features 01–40 plus the owner-extra chemistry layer are delivered, documented, committed locally
and pushed to the public repository `cinnamongold/ProtoNeurex` (remote head verified). Phase 4
surfaces/packaging remain planned. Weak
spots are tracked in `docs/FEATURES.md` (bounded heuristics for consolidation/interference/replay/
novelty/calibration/inquiry, goal/subgoal/constraint/causal/outcome reasoning, competition/
refinement/attribution/credit/strategy/exploration, metacognitive flags/self-supervised adjacent
keys/scheduler stage-cost heuristics/continual probe sets, small invented fixtures, soft belief/
source/temporal penalties, lazy concept postings, one-fixture index timing, learned-clarification-
frame limits, explicit-only counterfactuals, snapshot-only rollback, and no real-world outcome or
causal claims).

## Phase 44: Dream topics

Phase 44 adds a Dream up a topic action in the plus menu. A dream mixes two or
three unrelated learned pieces (words, taught pairs, facts, categories,
quantities, comparisons, layers and recent turns) using only owner-taught
sentence shapes and learned words. Every topic ends as a question. A fresh
brain with no learned material shows the system notice inside the dream and a
double-tap opens teach. Each dream has its own bounded thread, short title and
prompt; replies use normal learning, answers and abstention and stay out of the
main chat log. Dreams are marked, saved, shown in Knowledge as kind Dream, can
be opened and deleted after a confirm, survive save, reload and the readable
brain file (new `dreams` section and count), and sit behind flag 58 (`dreamTopics`,
default on; off hides the action and keeps existing dreams readable). New tests
are in `tests/features-44-dream-topic.test.mjs` (8, full suite 655/655). Offline
eval and engine-alone eval are identical to Phase 43 ignoring `generatedAt`;
probes are 91/91; stress is 13/13 on the same curve. A dream generated in
25.5 ms at 4x CPU throttle on the 390x844 phone profile; main-chat reply medians
were 289.5 ms before and 295.6 ms after. Screenshots are
`docs/audit-screenshots/68-dream-topic-*.png`.

## Phase 45: dreams in main chat and a cleaner phone screen

Phase 45 changes the default: Dream up a topic adds the dream to the main chat
log as a marked message with a small Dream badge and a where from toggle for its
sources. Replies happen in the main input with normal learning, answers and
abstention. Flag 59 (`dreamsInSeparateMenu`, default off) restores the Phase 44
separate thread with its own reply box, another-dream button and delete. Existing
dreams stay readable both ways, and the switch works live. The header now keeps
no action buttons: account, map, memory, knowledge, history, features and
settings moved into the plus menu. Panels close each other. A readable file made
before Phase 44 imports with an empty dream list and says so. New tests are in
`tests/features-45-dreams-main-and-declutter.test.mjs` (6, full suite 661/661).
