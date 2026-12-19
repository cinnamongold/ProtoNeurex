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
- [x] M3: Unfamiliar input and progressive inference (item 5). Lexical similarity, fuzzy template matches (discounted, reported), soft Dice, bounded multi-hop concept paths with discount and node budget, unfamiliar-term observation log (no definitions), diagnostics vocabulary redaction. Tests in `tests/unfamiliar.test.mjs` (7). 74/74 pass.
- [ ] M4: Generation engine, context, structure and reinforcement (items 6, 7, 8).
- [ ] M5: Neural integration ablations (top-level rule 2, item 2 tests).
- [ ] M6: Persistence v4, performance, diagnostics and final report (items 9-13).

## Next

M4: multi-slot frames, contextual similarity and context-conditioned associations, contradiction retention, self-generated material kept separate, composition improvements, generation quality tests.
