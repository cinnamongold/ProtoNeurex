# Progress

Phase 1 is accepted. Phase 2 (Core Overhaul) is in progress.

## GitHub

GitHub access is not available in this chat's shell: there is no `gh` CLI, no credential helper, no SSH key and no token variable. The repository `cinnamongold/ProtoNeurex` does not exist yet (GitHub API returns 404). The remote `cinnamongold/ProtoNeuronz` was not touched.
Commits are made locally so work is not lost. To push later:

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
- [x] M5: Neural integration and matched-state ablations. Prompt-to-reply readout training (`learnPromptReply`), content-token prompt codes, readout diagnostics, shuffled control that permutes token-readout pairing, study script `scripts/ablation-study.mjs`, results `docs/ablation.phase2.json`, tests `tests/neural-ablation.test.mjs` (4). Ablation (6 held-out prompts x 20 seeds = 120 turns per mode): on hit 0.70 / MRR 1.00 / expected beats competing 1.00; off 0.60 / 1.00 / 0; frozen 0.15 / 0.50 / 0; shuffled 0.575 / 0.729 / 0.458. 87/87 tests passed at this point.
- [ ] M6: Persistence v4, performance, diagnostics and final report (items 9-13).

## Next

M6: save version 4 and migration, performance optimizations, diagnostics and memory UI fields, anti-hardcoding scan, full benchmark, final report `docs/PHASE2_REPORT.md`, README/ARCHITECTURE updates.
