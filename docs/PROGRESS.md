# Progress

Phase 1 is accepted. Phase 2 (Core Overhaul, all 13 spec items) is delivered. Phase 3 stress testing
and hardening is delivered. Phase 4 delivered intelligence features 01–06; Phase 5 delivered
features 07–12 (hierarchical phrase discovery, latent grammatical roles, agreement/dependency
induction, analogical mapping, multi-hop evidence aggregation, contradiction detection) and a
exact-wording alignment pass over 01–06. Phase 6 delivered features 13–18 (belief revision, source
reliability learning, temporal knowledge, entity continuity, working memory, episodic memory
indexing) and restored feature 04 to 16/16 plus feature 11 indirect selection. Phase 7 delivered
features 19–24 (semantic consolidation, interference management, spaced internal replay, novelty
detection, calibrated uncertainty, information-seeking behavior) with cross-feature regression
fixes. See `docs/FEATURES.md` for the 01–24 status table, per-feature contracts, ablations,
negative controls, alignment notes and limits. See `docs/PHASE2_REPORT.md` for Phase 2 and
`docs/STRESS_REPORT.md` for Phase 3.

The attached spec is saved verbatim at
`docs/specs/02_ProtoNeuronz_40_Intelligence_Features_Revised.txt` (commit `c9daaaf`). Features
01–06 were re-read against its exact wording and mismatches fixed; features 07–24 were built from
the spec one by one. Full 01–24 numbers are in `docs/features.phase7.json`; stress snapshot is
`docs/stress.phase7.json`. Earlier snapshots remain in `docs/features.phase6.json` and
`docs/stress.phase6.json`.

## GitHub

Checked once at the start of this phase on 2026-12-19: `GITHUB_TOKEN` / `GH_TOKEN` are unset and
there is no `gh` CLI or credential helper, so the repository `cinnamongold/ProtoNeurex` could not
be created or pushed. The remote `cinnamongold/ProtoNeuronz` was not touched. Commits are local so
work is not lost. To push later:

```bash
git remote add origin https://github.com/cinnamongold/ProtoNeurex.git
git push -u origin HEAD
```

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

## Next

Features 01–24 are delivered and documented at a clean local commit; features 25–40 from the
spec remain planned. Phase 4 surfaces/packaging remain planned. Weak spots are tracked in
`docs/FEATURES.md` (bounded heuristics for consolidation/interference/replay/novelty/calibration/
inquiry, small invented fixtures, soft belief/source/temporal penalties, lazy concept postings,
one-fixture index timing, learned-clarification-frame limits). Optional push of local commits to
`cinnamongold/ProtoNeurex` needs credentials in this environment; token check at phase start on
2026-12-19: `GITHUB_TOKEN` / `GH_TOKEN` are unset (`TOKEN_MISSING`), so no push was made and the
remote `ProtoNeuronz` was not touched.
