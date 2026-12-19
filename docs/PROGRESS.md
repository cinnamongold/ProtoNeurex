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

- [x] M0: `.gitignore`, local Phase 1 commit, baseline measurement harness and baseline metrics.
- [x] M1: Differential learning from corrections (item 2). New `src/differential.js`, stored analyses per correction in `corrections`, learned context-scoped rewrite rules, rewritten candidate variants and correction scoring. Tests in `tests/differential.test.mjs` (7). 61/61 pass.
- [ ] M2: Guidance changes inference (item 4).
- [ ] M3: Unfamiliar input and progressive inference (item 5).
- [ ] M4: Generation engine, context, structure and reinforcement (items 6, 7, 8).
- [ ] M5: Neural integration ablations (item 2 of the top-level rules).
- [ ] M6: Persistence v4, performance, diagnostics and final report (items 9-13).

## Next

M2: guidance must change actual inference (guidance profile with evidence weights, scope, conflict and uncertainty, feature targets, construction bias, paired-brain tests).
