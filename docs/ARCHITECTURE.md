# Architecture: Protoneuronz Next

This is a new build, written from scratch. It uses the same UI spirit as upstream ProtoNeuronz
(dark chat shell, neuron map, memory browser, settings, Advanced Lab), but the learner is organised
around one owner per kind of learned state and shared evidence records. It has no external model,
no API, no CDN asset and no authored dialogue in production code.

Phase 1 (this turn) delivers the foundations listed in the brief. Phases 2–4 remain planned work;
nothing in Phase 1 pretends to be one of the 40 features already finished.

## 1. Authoritative owners of learned state

| Learned state | Authoritative owner | File | Notes |
|---|---|---|---|
| Vocabulary, stable token ids, characters, words, subword merges, pair counts | `Tokenizer` | `src/tokenizer.js` | IDs are append-only. `decode(encode(text)) === text` for any text whose characters are learnable. New words from taught/confirmed text are added as word tokens; subword merges are induced from observed character-pair frequencies. Versioned serialization (`version: 2`), v1 (characters-only) migration keeps old IDs and is idempotent. |
| Experiences: taught examples, corrections, original replies, revision lineage, contextual scope, guidance records, confirmations/support, provenance | `ExperienceStore` | `src/experiences.js` | Single source of truth for user knowledge. Guidance is parsed out before storage. Corrections never delete the original reply; `support` counts confirmations, not edits. Equivalences are stored as records with `kind: 'equivalence'`. |
| Synaptic weights, neuron state, eligibility traces, dopamine, learned readout weights | `NeuralNetwork` (SNN + readout) | `src/neural.js` | LIF spiking cells (160–768, 12 synapses each), reward-modulated eligibility plasticity, and a learned sparse linear readout `tokenId → weights over neurons`. Code cells depend only on the stable token id. |
| Settings, chat transcript, recent-output signatures (repetition context), sequence counter | `Brain` | `src/brain.js` | Chat is UI history, not evidence. Recent output signatures are a bounded window used only for the repetition penalty. |
| Derived language: n-gram counts, transition table, input↔reply associations, co-occurrence concept vectors, positional substitution templates, guidance→reply associations, canonical equivalence keys | `LanguageModel` | `src/language.js` | **Derived, never persisted.** Rebuilt from `ExperienceStore` + `Tokenizer` after every learn/correct/equivalence change. This prevents duplicate facts and double-counting after corrections. |

Transient state: neuron activity vector during one generation, candidate list, diagnostics for the
last turn. None of it is treated as durable evidence.

## 2. Shared evidence, provenance and confidence interfaces

Every learned item carries the same minimal shape:

```js
// Experience record (stored)
{
  id: 'exp_7',                       // stable, append-only
  kind: 'taught' | 'corrected' | 'equivalence',
  input, reply,                      // current dialogue only (guidance removed)
  originalReply,                     // first reply ever stored for this id
  guidance: [{ index, line, text, afterDialogueLine }],
  guidanceSource,                    // joined guidance text for token features
  context: { after },                // optional preceding-context restriction
  revisions: [{ at, reply, guidance, reason }],   // lineage, oldest first
  provenance: { origin, createdAt, updatedAt },
  support, confirmations: [at]
}
```

- **Candidate provenance** (`Brain.lastDiagnostics`, shown in Memory and Advanced Lab):
  `{ text, kind, origins, base, neural, guidance, repetition, final, verbatim, experiences[] }`.
  Each score component is the number used in the final product
  `final = base × (1 + 0.6·neural·neuralGain) × (1 + guidanceGain·guidance) × repetition × verbatimFactor`.
- **Learning feedback report** (`brain.lastNeuralFeedback`): `{ mode, trained, stimulated, spikes,
  dopamine, synapseDelta, readoutDelta, readoutTokens, readoutError }`. Diagnostics show real counts
  from the actual computation, not narrative text.
- **Neural readout interface**: `stimulateIds(ids)` → `step(n, {plastic})` → `activity()` →
  `readoutScore(tokenId, activity)` (tanh-bounded). `learnSequence(promptIds, replyIds)` trains the
  readout with positive targets and sampled negatives and sends reward into synapses.
- **Ablation contract**: `settings.neuralMode` is one of `on`, `off` (readout unused, no network
  step, no feedback), `frozen` (forward activity only, no weight or readout updates), `shuffled`
  (activity permuted with the turn seed before the readout). Guidance gain is also a setting.
- **Confidence**: Phase 1 exposes support, structural pattern support and evidence scores.
  Calibrated uncertainty (Spec 02 §23) is not implemented; no score is presented as a probability of
  correctness.

## 3. Data flow

### Teaching (Teach modal, Seeds sheet, `teach:` command)
1. `parseGuidance(text)` removes `#` lines (leading whitespace allowed) and turns `\#` at the start
   of a line into a literal leading `#` in dialogue. Guidance-only input returns
   `{ ok: false, reason: 'guidance-only' }` and creates no dialogue target.
2. `ExperienceStore.teach()` dedupes identical examples by incrementing support and appending a
   confirmation.
3. `Tokenizer.observe()` learns dialogue characters and words; guidance text is tokenised with
   `Tokenizer.learn()` so guidance features exist, but it never enters dialogue counts.
4. `LanguageModel.rebuild()` recomputes transitions, associations, concepts, templates and guidance
   associations from the store.
5. `Brain._feedback()` runs the spiking network on prompt + reply token ids and trains the readout
   (unless mode is `off`/`frozen`).

### Fix this answer
1. Double-click, double-tap (movement/selection guarded) or Enter on a correctable reply opens
   `#fixDialog` prefilled with the current reply (plus its guidance lines if any).
2. Cancel closes the dialog without calling the brain; state is unchanged.
3. Save calls `Brain.fixAnswer()` → `ExperienceStore.correct()`: keeps `originalReply`, appends a
   revision, updates the displayed text. If the displayed reply came from one stored experience,
   that experience's lineage is extended; otherwise a new `corrected` record keeps the displayed
   reply as its original. Repeating the same correction is a no-op. Optional "Only after the
   previous message" sets `context.after`.
4. Tokenizer, derived language and neural feedback are updated once for a real change.

### Responding
1. Explicit commands first: `a = b` (equivalence), `teach: q => a`, arithmetic `calc:` / pure
   numeric expressions. These are deterministic and exempt from exploration/repetition.
2. Otherwise `buildCandidates()` builds: substitution candidates from learned templates, reuse of
   relevant experiences, spliced/clause-recombined candidates, and transition-sampled candidates
   biased by input associations and the neural readout. Candidates are scored with relevance,
   structural support, neural alignment, guidance evidence, bounded repetition factor and a small
   verbatim preference penalty.
3. Selection is softmax over the top candidates with the turn seed (`crypto` seed by default,
   explicit seed for tests/debug). The same seed and state give the same reply.
4. If the brain has no dialogue experience, it returns a `status` message explaining that it has no
   learned language. If learned language exists, it always explores learned vocabulary; it never
   emits authored fallback dialogue.

### Repetition penalty
`repetitionFactor(sig, recent, {maxPenalty: 0.75, penaltyWindow: 8})` returns a multiplier in
`[0.25, 1]`. Penalty decays with distance in the recent-output window and is reduced for answers of
≤2 tokens. It never reaches zero, so a reply is never banned, only discouraged while viable
alternatives exist. Old replies remain candidates (asserted in tests).

## 4. Persistence

- Format `PNZNextBrain`, current `version: 3`, stored in browser `localStorage` under
  `pnznext.current` with `pnznext.previous` as the rollback slot (an injectable backend is used in
  tests). IndexedDB is not used.
- `migrateSave(raw)` accepts v1, v2, v3 and upstream `ProtoNeuronzBrain` (schema 1). The upstream
  adapter imports `language.pairs`, `anchors`, `vocab` strings and chat; it reports dropped binary
  state in `migration.dropped`. v1→v2 converts the character tokenizer, creates the experience store
  and a fresh neural network; v2→v3 normalises guidance/revisions, chat ids and tokenizer state.
  Migration is pure, idempotent and validated; `migrateWithRollback(raw)` returns `rollback()`.
- `developmentScore(save)` = 1000/experience + support + revision + guidance + vocabulary/merge +
  readout tokens + capped spikes + chat length. `shouldReplace(existing, incoming)` refuses a
  lower-scoring save. `BrainStorage.save()` checks this guard, then writes `previous` before
  `current`, and restores `current` if a write fails. `load()` falls back to `previous` if
  `current` is corrupt.
- Backup export is `.pnb` (JSON). Diagnostics export is `.pnz`, redacted by default (candidate text
  and chat removed unless "Include conversation" is checked).

## 5. Anti-hardcoding rule

Production code (`src/`, `index.html`) must not contain:

- authored dialogue, example replies, factual answer tables or topic lists;
- keyword-to-intent maps or hidden grammar fixes;
- example-specific branches, test-specific behavior or canned conversational fallbacks;
- external pretrained models, model APIs, CDNs or network calls.

Allowed: generic algorithms (tokenisation, counting, templates induced from data, bounded search,
statistical scoring, seeded PRNG), explicit command syntax (`calc:`, `teach:`, `a = b`), pure
numerical evaluation, serialization, UI status/error notices. Status notices explain application
state ("No learned language yet…") and are not dialogue.

Guard: `tests/anti-hardcoding.test.mjs` scans production files for fixture text, intent tables and
network/model references, and checks `index.html` is a thin shell.

## 6. Phase plan (remaining work)

### Phase 2 — Core learning and generation overhaul (Spec 01 remainder)
Dependency order:
1. **Differential correction learning**: character/token/phrase alignment of original vs corrected
   reply; extract insertions/deletions/substitutions/reorders with contexts; update structural
   counts and context-conditioned templates; learn only transferable relationships, keep narrow
   exceptions contextual.
2. **Real guidance inference**: learned features from guidance text to response structure,
   relevance and strategy (length, clause structure, concept choice, ordering) with conflict scope;
   expect semantics to stay limited and report it.
3. **Unfamiliar input and progressive inference**: subword/character fallback scoring, multi-hop
   associative search over concepts and experiences with provenance discount, cycle prevention;
   exploratory candidates that are genuinely composed.
4. **Context and grammar induction**: latent positional roles, agreement and ordering patterns from
   evidence, contradiction retention, reinforcement with self-generated material excluded.
5. **Import upstream language behaviours without hard-coded English**: generic learned relational
   extraction where feasible; deterministic command surfaces stay explicit. Upstream's rule solver
   and discourse graph are not ported as hand-written English parsers.
6. **Neural integration study**: matched learned states, seeds, exposure and compute across
   enabled/disabled/frozen/shuffled; measure held-out response quality and transfer, not firing
   counts. Extend readout to phrase transition decisions; never fake contribution.

### Phase 3 — Background intelligence systems (Spec 02 features 01–40)
Foundations map to features as follows: tokenizer (01 incremental subword induction — extension of
Phase 1), concepts (02 distributional representations, 03 sense separation, 04 abstraction),
templates/transitions (05 typed relationships, 06 binding, 07 phrases, 08 latent roles),
corrections/experiences (09–14 contradiction, belief revision, reliability), experiences/time
(15–19 temporal, entity continuity, working memory, episodic index, consolidation), replay and
interference (20–21), novelty/uncertainty (22–24), goal and planning (25–28), causal/outcome (29–30),
candidate/refinement/attribution (31–34), strategy/exploration/metacognition (35–39), and
evaluation/rollback (40, extends Phase 1 persistence). Each feature must add: explicit data
contract, integration into the real path, ablation or controlled comparison, invented-content
held-out test, persistence round trip, bounds and failure reporting.

### Phase 4 — Surfaces, performance and evidence
PWA/offline packaging, optional compact single-file build, mobile device verification, latency and
memory measurements across brain sizes, complete 40-feature metric matrix and audit.

## 7. Known limits in Phase 1

- The spiking readout's contribution is demonstrated in controlled ablations (scores change with
  on/off/frozen/shuffled states) and by learning feedback tests. It is **not** yet demonstrated to
  improve held-out conversational quality; that study is Phase 2.
- Guidance affects candidate scores only through learned token associations from examples that
  carry guidance. No semantic understanding of guidance is claimed.
- Transition sampling can produce awkward or ungrammatical replies when the learned data is small.
  The brain shows diagnostics instead of hiding this.
- Upstream natural-language subsystems (discourse graph, logic solver, routines/expressions,
  measurements, research, cognitive tools, fast-learning task, learning sessions, intent classifier,
  RNN decoder) are intentionally not recreated in Phase 1 to avoid porting hand-written grammar.
  Their user-facing slots in the UI (memory browser, Advanced Lab, neuron inspector, settings) exist.
- Browser UI interactions (double-tap timing, guidance mirror scrolling, modal behaviour, mobile
  keyboard) are implemented but were not exercised in a real browser in this environment; only the
  module logic, DOM ids/structure and Node tests were verified.
