# Protoneuronz Next — Stress-Tested Core + Intelligence Features 01–40 + Chemistry Layer + Web Search

A from-scratch, fully client-side learned brain. No external model, no API, no build step.
See [docs/INVENTORY.md](docs/INVENTORY.md) for the upstream study,
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for owners and interfaces,
[docs/PHASE2_REPORT.md](docs/PHASE2_REPORT.md) for the Phase 2 requirement map, metrics, ablation
results and limits, [docs/STRESS_REPORT.md](docs/STRESS_REPORT.md) for the Phase 3 learning
curve, break attempts, fixes and remaining weak spots, and [docs/FEATURES.md](docs/FEATURES.md) for
the delivered intelligence features 01–40 (status table, contract evidence, ablations, limits).
The owner-extra neuromodulator layer is documented in [docs/CHEMISTRY.md](docs/CHEMISTRY.md), with
its sources in [docs/CHEMISTRY_RESEARCH.md](docs/CHEMISTRY_RESEARCH.md). The owner-extra internet
search layer (keyless Wikipedia + Open Library providers, cache, provenance, runtime-only proxy
option, limits, privacy, endpoint probes and weak points) is documented in
[docs/SEARCH.md](docs/SEARCH.md). Live site: https://cinnamongold.github.io/ProtoNeurex/.
The attached spec is saved at
[docs/specs/02_ProtoNeuronz_40_Intelligence_Features_Revised.txt](docs/specs/02_ProtoNeuronz_40_Intelligence_Features_Revised.txt).

## Run

```bash
npm start        # serves the app at http://localhost:3000
npm test         # runs the Node test suite
node scripts/stress.mjs             # learning curve + 13 break scenarios
node scripts/stress.mjs learning    # learning curve only
node scripts/stress.mjs breaks      # break attempts only
node scripts/features-study.mjs docs/features.chemistry.json  # features 01–40 + chemistry ablations + controls
```

No dependencies are needed. `PORT=8080 npm start` changes the port. Opening `index.html` from a file
will not work because the browser blocks ES modules on `file://`.

## Use

- **+ → Teach an example**: message + reply. Reply lines starting with `#` are guidance comments
  (gray in the editor). Write `\#` for a literal leading `#`. Guidance is stored separately and is
  never shown or retrieved as a reply.
- **+ → Response seeds**: one exchange per line `message → reply`, blank line between conversations;
  follow-up lines use the previous message as context.
- **Chat**: plain messages are answered from learned vocabulary, learned structures, guidance
  evidence, corrections and experiences. `teach: input => reply` teaches in chat, `a = b` records
  a word equivalence, `calc: (2+3)*4` computes deterministically. An untrained brain shows a status
  message instead of fake dialogue. Unfamiliar words become discounted hypotheses, not definitions.
- **Fix this answer**: double-click, double-tap, or focus a brain reply and press Enter. Edit and
  press **Save correction**; optional "Only after the previous message" scopes it to that context.
  **Cancel** changes nothing. The edit is analyzed (spans and contexts), stored in revisions, and
  small edits can become context-scoped rewrite rules used for held-out inputs. The original reply
  and revision history stay in Memory.
- **Neuron map** (◉): inspect spiking cells, activity and readout weights.
- **Memory** (▤): experiences (with correction count), revision history, differential correction
  evidence, guidance records, learned rewrite rules, unfamiliar-term observations, vocabulary,
  subword merges, readout, last-turn candidates with correction/context scores, last guidance
  evidence and learned structures.
- **Settings** (⚙): neural mode (`on`, `off`, `frozen`, `shuffled` ablations), gains, save/export
  `.pnb` backup, import, diagnostics `.pnz`, and **Advanced Lab** (stats, real candidate scores,
  debug seed, subword induction, manual network step).
- **Neuromodulator chemistry** (owner extra, default on): a bounded chemistry state updates on real
  teach/confirmation and correction outcomes, ticks once per reply, and modulates selection
  temperature, candidate support/attention factors and neural feedback reward. Turn it off with
  `brain.setFeature('neurochemistry', false)`; diagnostics expose `chemistry` and
  `neurochemistry` blocks without text. Details and sources: `docs/CHEMISTRY.md`,
  `docs/CHEMISTRY_RESEARCH.md`.
- **Web search** (owner extra, default on): when stored knowledge does not cover a question, the
  browser asks keyless Wikipedia (Action search + REST summary) and falls back to Open Library,
  learns the sanitized fact with source URL/title/fetch time into the experience store, and shows a
  `Web` badge with safe source links under the reply. Toggle it in **Settings → Web search** or
  with `brain.setFeature('websearch', false)`. An optional proxy endpoint/key is memory-only and
  never saved; no key or secret is in the repo or site. Failed, offline, empty or capped lookups
  say plainly they could not look it up and do not guess; fetched text is data only (never
  guidance or commands). Bounds, endpoint probes and privacy: `docs/SEARCH.md`.

## Files

```
index.html                  UI shell (no embedded logic or dialogue)
server.mjs                  zero-dependency static server
src/tokenizer.js            reversible tokenizer v3, stable ids, cached lookup, auto subword induction (feature 01)
src/neural.js               spiking network + learned readout + prompt→reply association training
src/guidance.js             # comment parsing, \# escape, line mask for highlighting
src/differential.js         correction alignment, spans, contexts, rewrite-rule evidence
src/experiences.js          experience store: taught, corrected, revisions, corrections[], scope, guidance
src/features.js             feature flags (01–40 plus neurochemistry and websearch), temporal query parsing, normalization, sparse cosine and top-entry helpers
src/web.js                  owner extra: zero-dependency web search adapter (Wikipedia + Open Library + optional runtime proxy), boundaries, cache, sanitization, provenance data
src/strategies.js           feature 35 generic strategy families, circumstance buckets, Beta-smoothed selection factors and bounds
src/exploration.js          feature 36 adaptive pool/temperature policy, real outcome evidence, bounds and summaries
src/metacognition.js        feature 37 bounded failure signals, penalty profile, event state and summary
src/selfsupervised.js       feature 38 adjacent-key relation learning, predictions, bounded factors and summary
src/scheduler.js            feature 39 bounded budget/stage allocations, measured stage utility, cancellation plan
src/continual.js            feature 40 checkpoint/evaluation task cleaning, stable hash and scoring helpers
src/chemistry.js            owner extra: bounded neuromodulator levels, RPE updates, reset, encoding gate, decay, neural reward and candidate/temperature factors
src/language.js             derived n-grams, PPMI concepts, senses, abstractions, relations, bound frames, templates, phrases, roles, agreement, analogies, multi-hop paths, contradictions, beliefs, source reliability, temporal intervals, entity relations, episodic index, consolidations, interference, novelty, inquiry frames, goal/subgoal/constraint/causal hypotheses, outcome transitions, context, guidance, edit rules
src/generator.js            candidate construction, scoring, feature factors/conflict handling, indexed/linear retrieval, consolidation/interference/replay/novelty/calibration/goal/subgoal/constraint/causal/strategy/chemistry factors, candidate competition, iterative refinement, adaptive exploration, chemistry temperature, bounded repetition, seeded selection
src/brain.js                orchestrator, commands, counterfactual evaluation, correction, withdrawal, replay schedule, calibration outcomes, inquiry state, entity continuity, working memory, hypotheses, outcome predictions, strategy/exploration outcomes, metacognition/self-supervised/scheduler/chemistry/web-search state, checkpoints/evaluation/rollback, snapshots
src/persistence.js          v1→v2→v3→v4 migrations, upstream .pnb adapter, storage guard/rollback
src/ui.js                   browser UI, guidance editor, dialogs, neuron map, memory, lab
src/ui-helpers.js           pure UI helpers (seed parser, diagnostics report and redaction)
scripts/benchmark.mjs       before/after measurement suites A–H (fixture text only in scripts)
scripts/ablation-study.mjs  matched-state neural ablation study (on / off / frozen / shuffled)
scripts/stress.mjs          Phase 3 learning-curve and 13 break-attempt stress harness
scripts/features-study.mjs  features 01–40 + chemistry on/off ablations, negative controls, provenance, persistence
tests/*.test.mjs            Node test suite (includes features 01–40, chemistry, web search and stress regressions)
docs/                       INVENTORY, ARCHITECTURE, PROGRESS, PHASE2_REPORT, STRESS_REPORT, baseline/after JSON
reference/upstream/         read-only clone of upstream ProtoNeuronz v0.8.14 (never modified)
```

## Saves

Versioned format `PNZNextBrain` v4 in `localStorage`; migrations from v1, v2, v3 and upstream
`ProtoNeuronzBrain` schema 1 are idempotent with rollback. v3→v4 rebuilds differential correction
analyses from revision lineage and adds the unfamiliar-term log and self-generated turn counter.
A less-developed save cannot overwrite a richer one. Normal use sends nothing off the device; web
search is the one opt-outable network feature, with runtime-only proxy settings never saved.

Phases 1–2, the Phase 3 stress hardening and intelligence features 01–40 (subword induction,
distributional concepts, sense separation, concept abstraction, typed relations, compositional
binding, hierarchical phrases, latent roles, agreement/dependency induction, analogical mapping,
multi-hop evidence aggregation, contradiction detection, belief revision, source reliability,
temporal knowledge, entity continuity, working memory, episodic memory indexing, semantic
consolidation, interference management, spaced internal replay, novelty detection, calibrated
uncertainty, information-seeking behavior, goal inference, subgoal decomposition, constraint
propagation, counterfactual reasoning, causal hypothesis learning, bounded outcome prediction,
internal candidate competition, iterative response refinement, error attribution, credit assignment
across turns, learned strategy selection, adaptive exploration, metacognitive failure detection,
incremental self-supervised learning, resource-aware inference scheduling, continual evaluation
and rollback) are complete. The owner-extra bounded neuromodulator/chemistry layer is also complete
(see [docs/CHEMISTRY.md](docs/CHEMISTRY.md) and `docs/features.chemistry.json`). Phase 4
surfaces/packaging remain planned in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The attached
spec is saved at `docs/specs/02_ProtoNeuronz_40_Intelligence_Features_Revised.txt`; see
[docs/FEATURES.md](docs/FEATURES.md) for contracts, ablations, spec-alignment notes and limits.
