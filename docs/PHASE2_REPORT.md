# Phase 2 Core Overhaul — Final Report

Date: 2026-12-19. Base: Phase 1 commit `c5a4363`. Local commits: M0 `c3acd97`, M1 `213a71a`,
M2 `99b022e`, M3 `e661ab1`, M4 `1796931`, M5 `8128648`, M6 (this delivery).

## GitHub

Step 1 could not be completed in this chat. The shell has no `gh` CLI, no credential helper, no SSH
key and no token variable. `https://api.github.com/repos/cinnamongold/ProtoNeurex` returns 404, so
the repository was not created. `cinnamongold/ProtoNeuronz` was not touched. All work is committed
on a local branch with `.gitignore` covering `reference/upstream/` and `node_modules/`. To publish:

```bash
git remote add origin https://github.com/cinnamongold/ProtoNeurex.git
git push -u origin HEAD
```

## Commands

```bash
npm test                                        # 88 tests, 88 pass, 0 fail
node scripts/benchmark.mjs docs/after.phase2.json
node scripts/ablation-study.mjs > docs/ablation.phase2.json
```

Baseline metrics: `docs/baseline.phase1.json` (Phase 1 code). After metrics: `docs/after.phase2.json`
(including benchmark suite H, identical to `docs/ablation.phase2.json`).

## Requirement → code and tests

| # | Requirement | Code | Tests / evidence |
|---|---|---|---|
| 1 | Separate teaching and correction; "Fix this answer" modal stays the correction path and does not compete with teach | `src/experiences.js` (`teach`, `correct`), `src/brain.js` (`teach`, `fixAnswer`), `src/ui.js` (existing double-click/double-tap/Enter → `#fixDialog`, Save/Cancel, optional scope) | `tests/upstream-behaviors.test.mjs`, `tests/experience.test.mjs`, `tests/anti-hardcoding.test.mjs` (modal shell) |
| 2 | Differential learning from corrections | `src/differential.js` (token/char alignment, reorder via LCS, span contexts, magnitude), `src/experiences.js` (`corrections[]` per record, revision indices), `src/language.js` (`_buildEditRules`, `applyEditRules`, `correctionEvidence`), `src/generator.js` (rewritten candidates, correction factor) | `tests/differential.test.mjs` (7), `tests/experience.test.mjs`, suites D and G below |
| 3 | IDE-style `#` guidance comments and `\#` escape | `src/guidance.js` (`parseGuidance`, `guidanceText`), `src/ui.js` (mirror highlight, `messageLabel`), `src/ui-helpers.js` | `tests/guidance.test.mjs` (4), `tests/anti-hardcoding.test.mjs` |
| 4 | Guidance must change actual inference | `src/language.js` (`guidanceProfile`, `_guidanceConsistency`, `_guidanceFeatureScore`, `guidanceAssoc`, `guidanceInput`), `src/generator.js` (profile conditions chain construction, token bias and final score), `src/brain.js` diagnostics | `tests/guidance-inference.test.mjs` (6), `tests/generation.test.mjs` (paired guidance test), suite C |
| 5 | Unfamiliar input and progressive inference | `src/language.js` (`lexicalSimilarity`, `softDice`, `indirectPaths`, `matchTemplates` approximations), `src/generator.js` (discounted approximate candidates, bounded paths, copy of unknown slot), `src/brain.js` (`_observeUnfamiliar`, bounded observation log) | `tests/unfamiliar.test.mjs` (7), suite B |
| 6 | Generative response engine; no primary retrieval assumption | `src/generator.js` (`buildCandidates`: frames, templates, reuse, splice, chains, edited candidates; scored mixture rather than retrieval-first), `src/language.js` | `tests/generation.test.mjs`, `tests/structure-context.test.mjs`, suite A |
| 7 | Contextual learning | `src/language.js` (`contextSimilarity`, `contextBias`, `contextAssoc`, scoped templates/frames), `src/generator.js` (two prior user turns, context factor), `src/brain.js` (`priorUsers`) | `tests/structure-context.test.mjs`, suite D scope checks |
| 8 | Structure induction and reinforcement | `src/language.js` (multi-slot frames with fixed-content requirement, positional patterns), `src/brain.js` (contradictory inputs kept and flagged, support counts, self-generated turns counted separately), `src/experiences.js` (repeat corrections do not double-increment support) | `tests/structure-context.test.mjs` (9), `tests/experience.test.mjs` |
| 9 | Anti-hardcoding contract | Production `src/` uses only generic algorithms; no fixture strings, no keyword/intent maps, no authored fallback dialogue, no network or external model | `tests/anti-hardcoding.test.mjs` (scan passes; `intent|keyword` absent in `src/`). Fixture text lives only in `tests/` and `scripts/`. |
| 10 | Save compatibility and migration | `src/persistence.js` (`SAVE_VERSION = 4`, `v1→v2→v3→v4`, `v3to4` rebuilds differential analyses from revision lineage, normalizes `corrections[]`, `unfamiliar`, `selfGeneratedTurns`, validates new fields, richness score includes them), `src/experiences.js` validation, `src/brain.js` snapshot/load | `tests/persistence.test.mjs` (9), `tests/upstream-behaviors.test.mjs`, `tests/unfamiliar.test.mjs` (observations persist) |
| 11 | Performance and diagnostics | `src/tokenizer.js` (cached longest-match lookup with first-character buckets, O(1) id lookup), `src/language.js` (`appendExperience`, `_refreshStructure`), `src/brain.js` incremental teach, diagnostics in `src/brain.js` + `src/ui-helpers.js` redaction, Memory UI sections for correction analyses, rewrite rules, guidance evidence, unfamiliar terms | suite F below; `tests/upstream-behaviors.test.mjs` (diagnostics redaction), `tests/experience.test.mjs` |
| 12 | Required tests (including matched-brain neural ablations on/off/frozen/shuffled, held-out transfer, guidance paired brains, invented vocabulary) | `tests/neural-ablation.test.mjs`, `scripts/ablation-study.mjs`, `tests/differential.test.mjs`, `tests/guidance-inference.test.mjs`, `tests/unfamiliar.test.mjs`, `tests/generation.test.mjs` | 88 tests pass; suite H below |
| 13 | Delivery and report | This file, `docs/PROGRESS.md`, README and ARCHITECTURE updates, local commits after each milestone | No public deployment was done |

## Measured metrics (baseline Phase 1 → after Phase 2)

| Suite | Metric | Phase 1 | Phase 2 | Note |
|---|---|---|---|---|
| A structural (50 turns) | expected chosen | 0.52 | 0.52 | flat |
| | novel chosen | 0.52 | 0.62 | +0.10 |
| | verbatim chosen | 0.48 | 0.38 | lower; novelty rises, exact repeats fall |
| | candidates include expected / MRR | 1 / 1 | 1 / 1 | |
| | composition chosen on novel input | false | false | still unproven (see limits) |
| B unfamiliar | one-unknown / second-slot candidate rate | 1 / 1 | 1 / 1 | empty rate 0 |
| | misspelling candidate rate | 1 | 1 | |
| | expected chosen (one-unknown / second-slot / misspelling) | 0.17 / 0.17 / 0 | 0.17 / 0.17 / 0 | unchanged; expected candidate exists but seeded selection often picks another valid candidate |
| | mostly/all unknown empty rate; adoption after teach | 0; acquired true, recalled false | 0; acquired true, recalled false | |
| C guidance | mean target score delta | 2.1711 | 1.7835 | lower |
| | paired choice change rate | 0.50 | 0.40 | guidance still changes choices, effect is smaller on this suite |
| | raw comment leaks | 0 | 0 | |
| D correction scope | in-scope (`vemi nol` → `vemi zub nol`) candidate / chosen | old protocol: candidate 1, chosen 0.5 for `vemi nol`; second held-out was out of scope and wrongly expected | candidate 1.0, chosen 0.9 | protocol now separates scopes |
| | out-of-scope candidates kept / leak of corrected form / chosen | not reported | 1.0 / 0.0 / 0.55 | no leakage outside learned scope |
| | taught corrected / taught untouched | — | 1.0 / 1.0 | |
| E correction basics | punctuation-only accepted, support unchanged, repeat no-op | true, true, true | true, true, true | |
| G rewrite transfer (new) | held-out candidate / top rank | no mechanism existed (Phase 1 edit rules absent) | 1.0 / 1.0 | rule `zup→zub` applied to uncorrected template |
| | chosen (seeded, 10 seeds) | — | 0.6 | remaining 40% picks another valid candidate from the pool |
| | mistake still a candidate / mistake chosen | — | 1.0 / 0.0 | discouraged, never banned |
| F performance, n = 500 | total teach | 57,145.6 ms | 1,221.5 ms | 46.8× faster |
| | mean teach | 114.29 ms | 2.44 ms | |
| | mean respond | 200.34 ms | 116.09 ms | 1.73× faster |
| | full rebuild | 266.22 ms | 14.15 ms | 18.8× faster |
| | heap used | 62.1 MB | 63.1 MB | similar |

n = 50 and n = 200 follow the same trend: total teach 266.8→84 ms and 6,793.8→379.4 ms; respond
28.71→7.46 ms and 89.04→45.21 ms; rebuild 7.51→1.18 ms and 67.33→4.27 ms.

## Matched-state neural ablations (suite H)

Design (`scripts/ablation-study.mjs`): 8 base examples establish one reply frame after inputs
`bren *`; 3 new examples establish a second reply frame after the same input shape. All four modes
start from the same base snapshot, get the same new examples and seeds, and have identical store,
tokenizer and derived language state before inference (asserted in
`tests/neural-ablation.test.mjs`). 6 held-out prompts × 20 seeds = 120 turns per mode. Each turn
compares the newly taught reply frame against the base frame for the same held-out input.

| Mode | Intervention | Expected candidate rate | Chosen hit | MRR | Expected > competing | Mean alignment expected / competing | Readout updated |
|---|---|---|---|---|---|---|---|
| on | trains and scores with readout | 1.0 | 0.70 | 1.00 | 1.00 | 0.4355 / 0.3245 | yes |
| off | no network, readout score 0 | 1.0 | 0.60 | 1.00 | 0.00 (tie) | 0 / 0 | no |
| frozen | forward only, weights frozen | 1.0 | 0.15 | 0.50 | 0.00 | 0.1740 / 0.4567 | no |
| shuffled | same training, token→readout pairing permuted per turn seed | 1.0 | 0.575 | 0.729 | 0.458 | 0.4069 / 0.4154 | yes |

Interpretation: the enabled readout causally shifts held-out selection toward the newly taught frame
(+0.10 chosen hit over off, +0.55 over frozen, +0.125 over shuffled; MRR +0.27 over shuffled and
+0.50 over frozen). Frozen keeps the base frame bias, so learning itself matters. Shuffled keeps
training and scores but destroys token identity, so the preference disappears.

Note: the shuffled control permutes token-to-readout row lookup with the turn seed instead of
permuting the activity vector. An activity permutation was tried first; because learned readout
rows have stable sign structure, it still ranked the expected frame first in 100% of pairs while
looking different numerically. It was a weak control, so it was replaced and documented here.

## Limits and unproven claims

- **Neural contribution is demonstrated only on this controlled held-out study** (two competing
  learned reply frames after `bren *`). It is not proven to improve general conversation quality.
  The chosen-hit gap over `off` is modest (0.70 vs 0.60, 12 of 120 turns).
- **Suite C guidance effect decreased** from Phase 1 (paired choice change 0.40 vs 0.50; mean target
  delta 1.78 vs 2.17). Guidance still changes inference and leaks no raw comment text, but this
  suite does not show an improvement. Guidance is statistical evidence about reply shape and
  vocabulary, not semantic understanding of the comment.
- **Suite A expected chosen rate is flat** (0.52). Novelty is chosen more often (0.62 vs 0.52), but
  verbatim replies are chosen less (0.38 vs 0.48). Composition candidates exist (20) yet are never
  the selected reply on held-out novel prompts (`compositionChosenNovel: false`): genuinely new
  composition selection is unproven.
- **Unfamiliar expected-answer accuracy is low** in suite B (expected candidate present in 100% of
  cases, chosen 0.17 or lower). The generator continues and copies unknown slots, but seeded
  exploration often chooses another structurally valid candidate. No definitions are learned for
  unfamiliar words; only contextual observations are recorded.
- **Scope of learned rules is bounded**: at most 64 rewrite rules, at most 3 edits per candidate;
  single corrections with wildcard context on both sides are ignored. Major corrections only inform
  relevance, not rewrites. Reorders are stored as evidence, not applied as rewrite rules.
- **Migrated v3 correction analyses** are rebuilt from revision lineage with the default
  word/punctuation alignment (not the runtime tokenizer-aware alignment), so their spans can be
  coarser than analyses stored after Phase 2.
- **Context** uses at most the two preceding user turns and lexical/concept overlap. Frames are
  learned only when at least one fixed content token remains. No grammatical agreement or semantic
  roles are claimed.
- **Benchmarks are small, fixture-based harnesses** (50-turn structural suite, 20 guidance pairs,
  120-turn ablation). They measure this implementation's behaviour, not general language ability.
- **UI coverage was a short browser smoke test**, not a full interaction pass. After seeding a
  saved brain, the Memory dialog rendered the new sections in a real browser with zero console
  errors: correction analyses, rewrite rules, guidance records and unfamiliar-term observations.
  The other dialogs and the last-turn guidance/correction evidence sections were checked only by
  syntax check and Node tests.
- **GitHub push was not done** (no credentials in this chat).
