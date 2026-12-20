# Phase 26: size and diagnostics optimization

Date: 2026-12-20

## What changed

- Reachability pass over every export in `src/` and every top-level helper and
  constant. Removed dead exports/declarations and unused code; kept all runtime
  behavior, test meaning and evaluation meaning the same.
- Removed one unused HTML id (`emptyNote`). All 168 CSS rules and all 20 SVG
  symbols are still referenced by HTML or JS, so no CSS/icon rules were removed.
- Published tree on `gh-pages` now contains only `.nojekyll`, `index.html` and
  `src/*`. Removed `README.md` from the served copy; no docs, tests,
  screenshots, data files, source maps or build output are served.
- Added one hard diagnostics byte cap: `DIAGNOSTICS_BYTE_CAP = 6144` in
  `src/ui-helpers.js` (6 KiB, well under 8 KB).

### Deliberately kept

- Full `.pnb` backups and sync snapshots are user data, not diagnostics. They
  stay complete and uncapped so restore and behavior do not change; only the
  diagnostics export (`.pnz`), Lab output and status/debug text are capped.
- Existing bounded stores keep their behavior and existing tests: conversation
  chat 150 messages (input maxlength 1500), experiences 4096, layers
  `maxMessages: 512` / `maxLayers: 1024`, conversation `maxWords: 1200` /
  `maxForms: 512` / `maxPatterns: 160`, unfamiliar terms 512, replay schedule
  64, and the other per-feature bounds. Lowering those would change behavior.
- `data/eval-corpus.json` is not in the served bundle. `.nojekyll` is kept for
  GitHub Pages and is not downloaded by the browser.
- Source names and comments stay readable; nothing was minified or uglified.

## Diagnostics byte cap

- Constant: `DIAGNOSTICS_BYTE_CAP = 6144` in `src/ui-helpers.js` (one place).
- Text marker: `[truncated: shown X of Y bytes, cap 6144]`, where `X` is the
  shown bytes and `Y` is the real original byte size.
- JSON export stays valid JSON under the cap. When cut, it has a visible
  `truncated` block with `marker`, `shownBytes`, `originalBytes` and `capBytes`,
  plus the longest safe `excerpt` prefix. UTF-8 boundaries are respected.
- Applied to: Settings diagnostics export (`.pnz`), Lab diagnostics block, Lab
  status line, main status/storage lines, backup/import status, teach/fix/seed
  status, account/sync status lines, neuron cell info/map scale, feature
  readouts and notices.
- Worst case before: 71,113 bytes (160-turn conversation with chat included);
  43,931 bytes with chat excluded. After: worst observed block is 6,144 bytes
  (the cap), with the truncation marker visible. The new test checks 60-turn and
  160-turn reports with and without chat and confirms chat storage stays at 150.

## Served byte table

Raw and gzip are bytes of every file the browser downloads (`index.html` and
`src/*`), gzip level 9. No data files are served. Percentages are saved
(before - after) / before; negative means the new cap/marker code made that file
slightly larger while total bytes still fell.

| File | Before raw | After raw | Raw saved | Before gzip | After gzip | Gzip saved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| index.html | 19942 | 19927 | 0.08% | 4516 | 4512 | 0.09% |
| src/brain.js | 229450 | 229239 | 0.09% | 48898 | 48788 | 0.22% |
| src/categories.js | 19859 | 19514 | 1.74% | 4505 | 4437 | 1.51% |
| src/changelog.js | 5460 | 5767 | -5.62% | 1963 | 2064 | -5.15% |
| src/chemistry.js | 16711 | 16711 | 0.00% | 4396 | 4396 | 0.00% |
| src/comparisons.js | 16372 | 15781 | 3.61% | 3835 | 3729 | 2.76% |
| src/continual.js | 7070 | 5822 | 17.65% | 2452 | 2143 | 12.60% |
| src/conversational.js | 30478 | 30359 | 0.39% | 8446 | 8424 | 0.26% |
| src/credit.js | 10634 | 10634 | 0.00% | 3208 | 3208 | 0.00% |
| src/differential.js | 15145 | 14539 | 4.00% | 4830 | 4606 | 4.64% |
| src/experiences.js | 14156 | 14128 | 0.20% | 3618 | 3620 | -0.06% |
| src/exploration.js | 9898 | 9898 | 0.00% | 2826 | 2826 | 0.00% |
| src/facts.js | 55700 | 55475 | 0.40% | 14539 | 14473 | 0.45% |
| src/feature-catalog.js | 15165 | 15165 | 0.00% | 4566 | 4566 | 0.00% |
| src/feature-panel.js | 4105 | 4177 | -1.75% | 1273 | 1299 | -2.04% |
| src/features.js | 4642 | 4495 | 3.17% | 1777 | 1735 | 2.36% |
| src/generator.js | 108987 | 108973 | 0.01% | 28921 | 28922 | -0.00% |
| src/guidance.js | 2389 | 2389 | 0.00% | 990 | 990 | 0.00% |
| src/icons.js | 381 | 381 | 0.00% | 277 | 277 | 0.00% |
| src/language.js | 272003 | 272003 | 0.00% | 64189 | 64189 | 0.00% |
| src/layers.js | 17093 | 17072 | 0.12% | 5118 | 5120 | -0.04% |
| src/metacognition.js | 9814 | 9768 | 0.47% | 3134 | 3122 | 0.38% |
| src/neural.js | 16687 | 16687 | 0.00% | 4875 | 4875 | 0.00% |
| src/persistence.js | 35114 | 35107 | 0.02% | 8632 | 8633 | -0.01% |
| src/prng.js | 1341 | 1129 | 15.81% | 654 | 581 | 11.16% |
| src/quantities.js | 38141 | 37501 | 1.68% | 7322 | 7176 | 1.99% |
| src/scheduler.js | 15126 | 15112 | 0.09% | 4412 | 4413 | -0.02% |
| src/selfsupervised.js | 13026 | 13026 | 0.00% | 4054 | 4054 | 0.00% |
| src/strategies.js | 14329 | 14322 | 0.05% | 4250 | 4250 | 0.00% |
| src/styles.css | 15186 | 15186 | 0.00% | 4231 | 4231 | 0.00% |
| src/sync.js | 26781 | 26774 | 0.03% | 6448 | 6449 | -0.02% |
| src/tokenizer.js | 20455 | 20434 | 0.10% | 6082 | 6084 | -0.03% |
| src/ui-helpers.js | 62990 | 65287 | -3.65% | 13411 | 14099 | -5.13% |
| src/ui.js | 46040 | 46672 | -1.37% | 12669 | 12756 | -0.69% |
| **Total (33 downloaded files)** | **1190670** | **1189454** | **0.10%** | **295317** | **295047** | **0.09%** |

Live browser check (`https://cinnamongold.github.io/ProtoNeurex/`, cache
disabled, 33 resources):

- Encoded body bytes reported by the browser: 299,354 before, 299,050 after
  (304 bytes saved).
- Live load event median of 3 runs: 50 ms before, 48 ms after. Page navigation
  wall median: 135 ms before, 133 ms after. One cold post-deploy load was 490 ms
  (CDN/network variance). Live load time is noisy; byte counts are exact.
- The published tree is 11,131 bytes smaller in raw files than before
  (`README.md` 9,915 raw bytes removed from `gh-pages`, plus 1,216 bytes
  slimmed from served files).

## Checks

- Full `npm test`: 526/526 pass (522 existing + 4 new diagnostics cap tests).
- Eval output matches phase 25 exactly; only `generatedAt` differs.
  - Wording held out: 235/240 (5 abstained, 0 wrong)
  - Exact taught: 252/252
  - Held-out facts: 0/108 (108 abstained, 0 wrong)
  - Negation: 20/20 (8 abstained, 0 wrong)
  - Tense: 20/20 (0 abstained, 20 present-state-only)
  - Comparison: 37/37 (5 abstained, 0 wrong)
  - Category: 36/36 (7 abstained, 0 wrong)
  - Quantities: 52/52 (8 abstained, 0 wrong)
  - Conversational: 30/30
  - Layers: 25/25
  - Single reply: 4/4
- Stress break attempts: 13/13.
- Anti-hardcoding tests: 3/3. No-fixed-replies guard: 2/2.
- Real browser click-through at 1280x800 and 390x844: chat, teach, fix,
  layers, features panel, settings, changelog, diagnostics and export all work
  with no horizontal overflow. Diagnostics export and Lab output measured
  6,144 bytes with a visible truncation marker after a long conversation.

## Screenshots

`docs/audit-screenshots/50-optimization-*` contains desktop and mobile
screenshots for chat/home, fix, teach, layers, features, settings, changelog
and Advanced Lab, including the capped Lab output.
