# Progress

Phase 1 is accepted. Phase 2 (Core Overhaul, all 13 spec items) is delivered. Phase 3 stress testing
and hardening is delivered. Phase 4 has started: intelligence features 01–06 are delivered and
integrated (see `docs/FEATURES.md` for the status table, per-feature contract evidence, ablations,
negative controls and limits). See `docs/PHASE2_REPORT.md` for the Phase 2 requirement map, metrics,
ablations and limits, and `docs/STRESS_REPORT.md` for the Phase 3 learning curve, break attempts,
fixes, regressions and remaining weak spots.

The attached spec file `02_ProtoNeuronz_40_Intelligence_Features_Revised.txt` was not found in the
workspace or common temp/home paths, so features 01–06 were built from the feature names and the
global contract in the request; exact spec wording should be re-checked if the file is re-attached.

## GitHub

Checked again on 2026-12-19: `GITHUB_TOKEN` / `GH_TOKEN` are still unset and there is no `gh` CLI
or credential helper, so the repository `cinnamongold/ProtoNeurex` could not be created or pushed.
The remote `cinnamongold/ProtoNeuronz` was not touched. Commits are local so work is not lost. To
push later:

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

## Next

Features 01–06 are complete at a clean commit; next features 07+ from the spec remain planned
once the spec details are re-checked. Phase 4 surfaces/packaging remain planned. Optional push of
the local commits to `cinnamongold/ProtoNeurex` needs credentials in this environment; token check
this turn: `GITHUB_TOKEN` / `GH_TOKEN` are unset.
