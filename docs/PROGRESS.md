# Progress

Phase 1 is accepted. Phase 2 (Core Overhaul, all 13 spec items) is delivered. Phase 3 stress testing
and hardening is delivered. See `docs/PHASE2_REPORT.md` for the Phase 2 requirement map, metrics,
ablations and limits, and `docs/STRESS_REPORT.md` for the Phase 3 learning curve, break attempts,
fixes, regressions and remaining weak spots.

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

## Next

Phase 3 stress hardening is complete. Background intelligence systems (Spec 02 features 01–40) and
Phase 4 surfaces/packaging remain planned. Optional push of the local commits to
`cinnamongold/ProtoNeurex` needs credentials in this environment.
