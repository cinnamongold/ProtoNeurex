# Progress

Phase 1 is accepted. Phase 2 (Core Overhaul, all 13 spec items) is delivered. See
`docs/PHASE2_REPORT.md` for the requirement map, metrics, ablations and limits.

## GitHub

GitHub access is not available in this chat's shell: there is no `gh` CLI, no credential helper, no
SSH key and no token variable. The repository `cinnamongold/ProtoNeurex` does not exist (GitHub API
returns 404). The remote `cinnamongold/ProtoNeuronz` was not touched. Commits are local so work is
not lost. To push later:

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

## Next

Phases 3–4 (background intelligence systems, packaging and surfaces) are not started. Optional push
of the local commits to `cinnamongold/ProtoNeurex` needs credentials in this environment.
