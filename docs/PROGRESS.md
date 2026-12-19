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
- [ ] M1: Differential learning from corrections (item 2).
- [ ] M2: Guidance changes inference (item 4).
- [ ] M3: Unfamiliar input and progressive inference (item 5).
- [ ] M4: Generation engine, context, structure and reinforcement (items 6, 7, 8).
- [ ] M5: Neural integration ablations (item 2 of the top-level rules).
- [ ] M6: Persistence v4, performance, diagnostics and final report (items 9-13).

## Next

Write and run the baseline harness, then commit Phase 1.
