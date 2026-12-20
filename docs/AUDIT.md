# ProtoNeurex Release Audit — Phase 11, plus hard-to-spot failures audit

Historical Phase 11 snapshot (2026-12-19) is kept below; the current pass is in
[Hard-to-spot failures](#hard-to-spot-failures) at the end. Where this older text says the app
makes no outbound requests or quotes 398 tests, that describes the Phase 11 build, not the
current optional-sync build.

Audit date: 2026-12-19
App code: work branch `freebuff/ae209b63ba3ba8ecbb39ef78` at `ec28d09`; live build `gh-pages` at `b508e2c`.
Live site: https://cinnamongold.github.io/ProtoNeurex/
Scope: all 40 intelligence features, the owner-extra chemistry layer, the live browser UI, and
the removal of internet search.

This audit is deliberately blunt. The app is a zero-dependency, offline, client-side prototype.
Its core plumbing is real. Its "intelligence" features are real wired code, but almost all of
their proof comes from small invented fixtures with fixed seeds. Read `docs/FEATURES.md` for the
long contracts and history. This file records what a close inspection would actually show.

## 1. Internet search — removed and not shipped

**Web search was removed completely. It is not shipped.**

- `src/web.js`, `tests/websearch.test.mjs`, `docs/SEARCH.md` and `docs/stress.web.json` are deleted.
- The `websearch` feature flag, the Settings toggle, the Web badge, source links in replies,
  the proxy option and all fetch/network code that served search are gone.
- `tests/anti-hardcoding.test.mjs` fails the build if any file in `src/` contains
  `fetch(`, `XMLHttpRequest`, `WebSocket`, `EventSource` or any `http://` / `https://` URL.
- The live site returns 404 for `/src/web.js`. The Settings dialog has no web controls.
- In this Phase 11 build the app made no outbound network requests. The current app adds
  optional Supabase account sync (`src/sync.js`, see `docs/SYNC.md`): it sends requests only
  while signed in. Local saves still stay in `localStorage`.

## 2. What is actually solid

- Offline zero-dependency runtime. `npm start` serves the app with Node built-ins only.
  `tests/server.test.mjs` proves it serves a path with spaces and rejects traversal.
- Save versioning and guards. Saves are `PNZNextBrain` v4 with v1→v2→v3→v4 migrations,
  upstream `.pnb` import, richness guard against overwriting a richer save, write failure
  rollback, corrupt-save fallback and backup restore. `tests/persistence.test.mjs` and the
  stress break tests cover these paths.
- Deterministic candidate generator with seeded selection. The same seed gives the same reply.
- The UI is a thin shell. Anti-hardcoding proves production `src/` contains no fixture dialogue,
  answer tables or keyword-intent maps.
- `tests/anti-hardcoding.test.mjs` 3/3 pass. At Phase 11 the full suite was 398/398 pass; the
  current count is in the hard-to-spot failures section.
- Stress harness: 13/13 break scenarios pass; learning curve is
  `0.6417 → 0.8833 → 0.9583 → 1.00 → 1.00`.

## 3. What would embarrass the owner in a close review

1. **Tiny invented fixtures are the only evidence.** There is no real corpus, no external
   benchmark, no held-out human evaluation and no statistical test. Every "held-out" prompt is
   invented by the same author as the training rows.
2. **Several ablations show no chosen-answer gain.** In the fresh study, features 01, 06 (repeat
   case), 13, 18, 19 and 26 have the same or worse chosen rate on vs off on their own fixtures
   (for example 19: 10/10 both; 26: 6/6 both; 13: 8/8 both). Their tests mostly prove a score
   factor or candidate exists, not that users get a better answer.
3. **Every feature is heuristic.** There are over 40 interacting scoring factors in one
   generator cascade. Many factors are normalised or capped so they only move near-ties. There
   is no interaction study, no ablation of combinations, and constants were hand-picked.
4. **"Calibrated uncertainty" is not calibrated.** The confidence score is a hand-weighted
   formula. It has never been fitted or checked against real error rates. It should not be read
   as a probability.
5. **Several features are much narrower than their names.**
   - Counterfactual reasoning (28) only works through an explicit API or exact `cf:` syntax.
   - Temporal knowledge (15) only parses explicit ISO-like dates, not tense or natural dates.
   - Information seeking (24) only asks after a clarification template with two embedded learned
     options was taught.
   - Outcome prediction (30) counts document-order transitions only and never reweights replies.
   - Resource-aware scheduling (39) defaults to `generous`, which preserves old behaviour; the
     feature mainly matters when a caller selects a constrained budget and then reduces work.
6. **The chemistry layer is a hand-set proxy.** Constants are design choices, not measurements.
   Its 31/32 vs 5/32 ablation relies on repeated duplicate teaches as confirmations and
   conflicting guidance. The serotonin gate rewards replies backed by more stored examples,
   which is frequency, not truth.
7. **Docs/FEATURES numbers have drifted from fresh study output.** For example, feature 14 off
   was listed as 0.375 and is now 0.125; feature 16 off was 0.30 and is now 0.50; feature 06
   fresh study repeat-input case is 0/8 while the unit test asserts the repeat case passes.
   Treat `docs/features.phase11.json` as the current source of numbers. The old table needs a
   later cleanup.
8. **Live outputs still show heuristic roughness.** In the walkthrough, an exact taught prompt
   (`kavo carries wick`) returned a shared reply taught for two other prompts, not its own taught
   reply. A direct taught answer starting with "The" was generated without the leading "The".
   A novel prompt returned a hedged `A / B` answer. These are generator limits, not UI bugs.

## 4. Live UI walkthrough

Browser: live GitHub Pages site at a 500×608 viewport. Steps: fresh start, teach four examples
(two with guidance lines, one plain, one direct Q&A), ask three questions, use "Fix this
answer", open Settings and Save now, open Memory and filter it, open Advanced Lab and run both
tools, open the neuron map and change neuron, learn one Response seed, reload and confirm the
saved brain and corrected reply return.

Screenshots: 30 files in `docs/audit-screenshots/`.
Steps 01–25 were taken on the removal build before UI fixes (they show the bugs). Steps 27, 28,
31, 32 and 33 were taken on the final build after fixes.

| File | Step |
| --- | --- |
| `01-home.png` | Fresh home, empty state |
| `02-menu.png` | `+` learning menu |
| `03-teach-dialog.png` | Empty Teach dialog |
| `04-teach-guidance.png` | Teach dialog with live grey guidance line |
| `05-first-taught-toast.png` | After first save (old grammar visible in status line) |
| `06-teach-plain.png` | Second/third teaching, plain reply |
| `07-taught-four.png` | Four examples taught |
| `08-ask-taught.png` | Asked a taught prompt |
| `09-ask-direct.png` | Asked the direct Q&A |
| `10-ask-novel.png` | Asked a new prompt; hedged answer |
| `11-fix-dialog.png` | "Fix this answer" opened by double-click |
| `12-fix-edited.png` | Corrected answer typed |
| `13-fixed-reply.png` | Saved correction with `corrected · rev 2` |
| `14-settings.png` | Settings (no web search toggle; old schema label) |
| `15-save-now.png` | Save now clicked; no visible feedback on old build |
| `16-memory.png` | Memory browser |
| `17-memory-filter.png` | Memory filter `lantern` |
| `18-advanced-lab.png` | Advanced Lab |
| `19-lab-induced.png` | Induce subwords (old footer clipped) |
| `20-lab-step-neural.png` | Step spiking network (old footer clipped) |
| `21-neuron-map.png` | Neuron map (old translucent panel and split arrows) |
| `22-seeds-dialog.png` | Response seeds dialog |
| `23-seeds-learned.png` | Seed learned |
| `24-before-reload.png` | Before reload |
| `25-after-reload.png` | After reload; brain, chat and correction restored |
| `27-fixed-reload.png` | Final reload; `1 fix`, schema v4 |
| `28-settings-fixed.png` | Final Settings; Save now feedback visible, checkbox aligned |
| `31-advanced-lab-fixed.png` | Final Advanced Lab; output line fully visible, `1 correction` |
| `32-neuron-map-fixed.png` | Final neuron map; solid panel, arrows together |
| `33-final-home.png` | Final home with saved chat and corrected reply |

### Bugs found and fixed in this pass

| Visible bug | Fix | Verified |
| --- | --- | --- |
| Status line and notices used bad plurals (`1 fixes`, `1 guidance line(s)`) | `2ae834a` pluralisation helper | `27-fixed-reload.png`, `28-settings-fixed.png` |
| Settings said `schema v3` while saves are v4 | `2ae834a` use `SAVE_VERSION` | `28-settings-fixed.png`, storage line says schema v4 |
| Save now and Export backup gave no visible feedback: status line sat below the fold, and the toast renders behind the modal dialog | `fdc40fa` show `#backupStatus` above the Local data group | `28-settings-fixed.png` shows "Saved locally (… development points)." |
| Advanced Lab status text was clipped below the scroll viewport after Induce subwords or Step neural | `2ae834a` scroll the Lab sheet to the status line | `31-advanced-lab-fixed.png` |
| Neuron map panel was translucent and chat text bled through | `2ae834a` opaque panel background | `32-neuron-map-fixed.png` |
| Previous/next neuron buttons split across two rows | `2ae834a` group them in `.cell-nav` | `32-neuron-map-fixed.png` |
| Advanced Lab stat labels said `1 corrections`, `1 guidance lines`, etc. | `ec28d09` singular/plural labels | `31-advanced-lab-fixed.png` shows `1 correction` |
| Settings "Include conversation…" checkbox label was pushed to the far right | `ec28d09` left-align check rows | `28-settings-fixed.png` |

### Console and network

- Console errors: none.
- Outbound requests: none in that Phase 11 signed-out walkthrough. Network log contained only
  same-origin requests to `https://cinnamongold.github.io/ProtoNeurex/` and its `src/*.js` /
  `src/styles.css`. The current build sends Supabase requests only when an account is signed in.
- `src/web.js` on the live site: HTTP 404.
- No Web badge, source link, Settings toggle or web-search text exists in the DOM.

## 5. Feature-by-feature audit

Status vocabulary: **Solid (small fixture)** = real engineering effect proven on a small
fixture; **Works only on small fixtures** = mechanism is wired and wins on invented held-out
rows but has no wider evidence; **Heuristic only** = hand-tuned scoring/rules, evidence is
mostly a score factor or a small fixed-seed fixture. No feature below is validated on a real
corpus.

Fresh study column comes from `docs/features.phase11.json` (on vs off chosen/other rate or
noted metric).

| # | Feature | Where in code | Test that proves it | Honest status | Fresh study on/off | Gap that would embarrass a close review |
| --- | --- | --- | --- | --- | --- | --- |
| 01 | Incremental subword induction | `src/tokenizer.js`, `src/language.js` | `tests/features-01-subword.test.mjs` (6) | Heuristic only | similarity 0.7322/0.6154; candidate 1/0; chosen 0/0 | Greedy pair merges; guard rejects suffix fragments; still loses selection to short fragments (`chosenRate` 0 both). |
| 02 | Distributional concept representations | `src/language.js` | `tests/features-02-concepts.test.mjs` (6) | Heuristic only | top-1 hit 1/1; partner share 0.6392/0.5; hub 0.4055/1 | Top-1 retrieval is 4/4 with feature on **and** off. Only partner share/hub weights move; PPMI is corpus-size sensitive. |
| 03 | Dynamic sense separation | `src/language.js` | `tests/features-03-senses.test.mjs` (7) | Heuristic only | 16/16 vs 8/16 | Greedy cosine clustering on 4 invented rows; needs repeated words; tie/ambiguous contexts stay inactive. |
| 04 | Concept abstraction | `src/language.js` | `tests/features-04-abstraction.test.mjs` (6) | Heuristic only | 16/16 vs 8/16 | Greedy clustering with a distinctiveness gate; unseen keys neutral; no real semantic class check. |
| 05 | Typed relationship induction | `src/language.js` | `tests/features-05-relations.test.mjs` (5) | Works only on small fixtures | 8/8 vs 0/8 | Needs at least two examples with the same shape and mapping; unique substitutions only; overlaps feature 08. |
| 06 | Compositional concept binding | `src/language.js` | `tests/features-06-binding.test.mjs` (6) | Works only on small fixtures | 8/16 vs 0/16 (repeat case 0/8 fresh study) | Fixed content anchor required; no recursive binding or pronouns. Fresh study repeat-input case fails while unit test asserts it: evidence is inconsistent. |
| 07 | Hierarchical phrase discovery | `src/language.js` | `tests/features-07-phrases.test.mjs` (5) | Works only on small fixtures | 12/12 vs 0/12 | Phrases exist only when repeated; bounded frames; grammar is only observed slot layouts. |
| 08 | Latent grammatical roles | `src/language.js` | `tests/features-08-roles.test.mjs` (5) | Works only on small fixtures | 8/8 vs 0/8 | Needs fully mapped positions plus an unmapped role; cannot invent unseen structure or crossing dependencies. |
| 09 | Agreement and dependency induction | `src/language.js` | `tests/features-09-agreement.test.mjs` (5) | Works only on small fixtures | 12/12 vs 0/12 | Needs deterministic cue/value table and non-empty filler; one cue per dependency; tiny invented fixture. |
| 10 | Analogical mapping | `src/language.js` | `tests/features-10-analogy.test.mjs` (5) | Works only on small fixtures | 12/12 vs 0/12 | Only transfers from a stronger source schema to a smaller target cluster; needs a literal anchor; uncertainty stays high for one target. |
| 11 | Multi-hop evidence aggregation | `src/language.js` | `tests/features-11-multihop.test.mjs` (5) | Heuristic only | 8/8 vs 0/8 | Indirect evidence still loses to direct candidates; graph is bag-of-co-occurrence, not typed semantics. |
| 12 | Contradiction detection | `src/language.js`, `src/generator.js` | `tests/features-12-contradictions.test.mjs` (5) | Heuristic only | cobalt 11/12 vs 1/12; amber 1/12 vs 11/12 | Lexical `contextSimilarity >= 0.34`; exact input groups only; 20% minority threshold is arbitrary; no negation logic. |
| 13 | Belief revision | `src/language.js`, `src/brain.js` | `tests/features-13-belief-revision.test.mjs` (7) | Heuristic only | chosen 8/8 both; stale factor 0.35 vs 1 | Soft penalties, not logic; chosen answer is the same on and off on the fixture; withdrawn reply can be rebuilt by other routes. |
| 14 | Source reliability learning | `src/language.js`, `src/brain.js` | `tests/features-14-source-reliability.test.mjs` (7) | Heuristic only | 15/16 vs 2/16 | Smoothed counts from arbitrary source strings; no errors means never inflated; tiny sample. Fresh off rate (0.125) differs from old docs (0.375). |
| 15 | Temporal knowledge | `src/language.js`, `src/features.js` | `tests/features-15-temporal-knowledge.test.mjs` (7) | Heuristic only | 24/24 vs 12/24 | Only explicit ISO-like dates; no tense or natural date parsing; sub-60s gaps stay same session; no timezone handling. |
| 16 | Entity continuity | `src/language.js`, `src/brain.js` | `tests/features-16-entity-continuity.test.mjs` (8) | Heuristic only | 10/10 vs 5/10 | Recency-bounded; needs learned distributional relations and a 1.5× heuristic margin; no pronoun coreference. Fresh off rate (0.50) differs from old docs (0.30). |
| 17 | Working memory | `src/brain.js` | `tests/features-17-working-memory.test.mjs` (8) | Heuristic only | 8/8 vs 0/8 | Decay/capacity/gain heuristics; goals are recent inputs, not semantic plans; conflict records are generic input-overlap ambiguities. |
| 18 | Episodic memory indexing | `src/language.js` | `tests/features-18-episodic-indexing.test.mjs` (8) | Solid (small fixture) | chosen 6/6 both; docs scored 2 vs 82 | Real posting index reduces work on an 82-doc fixture, but only candidate generation is indexed; relevance scoring unchanged; chosen rate same on/off. |
| 19 | Semantic consolidation | `src/language.js` | `tests/features-19-semantic-consolidation.test.mjs` (8) | Heuristic only | chosen 10/10 both; factor 1.2167 vs 1 | Choice saturates on the fixture (10/10 both). Evidence is only a score factor; shared reply already wins without it. |
| 20 | Interference management | `src/language.js` | `tests/features-20-interference-management.test.mjs` (8) | Heuristic only | 0.95 vs 0.05 | Ablation turns contradiction detection off to isolate it; earliest variant is an arbitrary anchor; protects only one prior reply; constants are heuristics. |
| 21 | Spaced internal replay | `src/brain.js`, `src/generator.js` | `tests/features-21-spaced-replay.test.mjs` (8) | Heuristic only | 20/20 vs 1/20 | Transient boost only on same reply key; schedule and interval growth are hand-set; fixture is 20 seeds of one pair. |
| 22 | Novelty detection | `src/language.js` | `tests/features-22-novelty-detection.test.mjs` (9) | Heuristic only | chosen 0/0.95; variety 10/3 | Purely frequency/pair statistics; 25% unknown-key threshold is a heuristic; single unknown in a short query marks it novel. |
| 23 | Calibrated uncertainty | `src/language.js`, `src/generator.js` | `tests/features-23-calibrated-uncertainty.test.mjs` (9) | Heuristic only | 1/0; confidence 0.1485; hedged text `A / B` | Confidence is a hand-weighted score, not an error probability. Hedge is just joining two learned candidates with ` / `. |
| 24 | Information-seeking behavior | `src/language.js`, `src/brain.js` | `tests/features-24-information-seeking.test.mjs` (8) | Works only on small fixtures | 8/8 vs 0/8 | Asks only after a clarification template with two learned options is taught; resolution is lexical overlap; unrelated turn counts as ignored. |
| 25 | Goal inference from evidence | `src/language.js` | `tests/features-25-goal-inference.test.mjs` (8) | Heuristic only | 0.8333 vs 0.6667 | Learned reply-objective patterns only, no planning; small gain over off on 12 invented prompts; thresholds are heuristics. |
| 26 | Subgoal decomposition | `src/language.js` | `tests/features-26-subgoal-decomposition.test.mjs` (8) | Heuristic only | chosen 6/6 both; candidate 1/0 | Chosen answer is identical on and off because the direct composite reply wins; only candidate presence changes. |
| 27 | Constraint propagation | `src/language.js` | `tests/features-27-constraint-propagation.test.mjs` (11) | Heuristic only | 20/20 vs 14/20 | Lexical pair/implication rules, not logic; conflicts are reported but not enforced; rules need repeated observations in tiny fixtures. |
| 28 | Counterfactual reasoning | `src/brain.js` | `tests/features-28-counterfactual-reasoning.test.mjs` (8) | Works only on small fixtures | 8/8 vs 0/8 | Only explicit API or exact `cf:` syntax; no natural-language detection; on/off gap exists partly because the syntax is gated by the flag. |
| 29 | Causal hypothesis learning | `src/language.js` | `tests/features-29-causal-hypothesis-learning.test.mjs` (9) | Heuristic only | 1.0 vs 0.4 | Statistical contrast/correlation only, not causality; minimal pairs can be confounded; support ≥3 gate is tuned to a guidance regression. |
| 30 | Outcome prediction | `src/language.js`, `src/brain.js` | `tests/features-30-outcome-prediction.test.mjs` (8) | Heuristic only | model accuracy 5/5 vs off; 0/0 on/off | Document-order transition counts only; state signatures are lexical reply deltas; no candidate reweighting; abstains without evidence. |
| 31 | Internal candidate competition | `src/generator.js` | `tests/features-31-candidate-competition.test.mjs` (8) | Heuristic only | chosen 1/1 both; factor 1/1 in study | Study ablation shows no chosen or factor difference; evidence dimensions are hand-made heuristics as voters, not semantic debate. |
| 32 | Iterative response refinement | `src/generator.js` | `tests/features-32-iterative-refinement.test.mjs` (8) | Heuristic only | chosen 8/8 both | Chosen rate same on/off on the fixture; only re-ranks candidates using structural key checks; cannot repair wording. |
| 33 | Error attribution | `src/brain.js`, `src/generator.js` | `tests/features-33-error-attribution.test.mjs` (8) | Heuristic only | 0.875 vs 0.5 | Lexical span subtraction plus trace context, not blame; one correction localises only changed keys; small 7/8 vs 5/8 gap. |
| 34 | Credit assignment across turns | `src/brain.js`, `src/credit.js`, `src/generator.js` | `tests/features-34-credit-assignment.test.mjs` (8) | Heuristic only | chosen 1/1 both; candidate 1/0 | Choice is saturated (same on/off); overlap/recency heuristic approximates credit; only last 8 decisions considered. |
| 35 | Learned strategy selection | `src/strategies.js`, `src/brain.js`, `src/generator.js` | `tests/features-35-learned-strategy-selection.test.mjs` (8) | Heuristic only | 0.9167 vs 0.5833 | Coarse families/buckets learned from three tiny invented training families, tested on a fourth; sparse evidence shrunk to prior. |
| 36 | Adaptive exploration | `src/exploration.js`, `src/brain.js`, `src/generator.js` | `tests/features-36-adaptive-exploration.test.mjs` (8) | Heuristic only | chosen 1/0; pool 6 vs 8; temp ×0.93 vs ×1.43 | Explores more on novel prompts; not evidence of better answers; singleton unknowns count as novel; recent-window heuristic. |
| 37 | Metacognitive failure detection | `src/metacognition.js`, `src/brain.js`, `src/generator.js` | `tests/features-37-metacognitive-failure-detection.test.mjs` (8) | Heuristic only | flag rate 3/3 vs 0; chosen 1/0 | Four simple statistical flags, not understanding; small penalty (0.06–0.24) does not force a different answer; three-probe fixture. |
| 38 | Incremental self-supervised learning | `src/selfsupervised.js`, `src/brain.js`, `src/generator.js` | `tests/features-38-self-supervised-learning.test.mjs` (8) | Heuristic only | 0.875 vs 0.5 | Adjacent lexical-key transition counts only; 128-relation cap; small balanced fixture; can overfit recent user wording. |
| 39 | Resource-aware inference scheduling | `src/scheduler.js`, `src/brain.js`, `src/generator.js` | `tests/features-39-resource-aware-scheduling.test.mjs` (8) | Heuristic only | chosen 0.40 vs 1.00; docs 4 vs 10 | Default `generous` preserves old behaviour; constrained mode trades answer quality for less work by design; stage costs are work-unit guesses. |
| 40 | Continual evaluation and rollback | `src/continual.js`, `src/brain.js` | `tests/features-40-continual-evaluation-rollback.test.mjs` (8) | Heuristic only | 1/0; harmful accuracy 0.5; exact recovery true | Probes are exact normalized reply matches on two small tasks; tolerance/interval are heuristics; deterministic auto probes can miss changes; hash is non-cryptographic. |
| Extra | Neuromodulator and chemistry layer (owner extra) | `src/chemistry.js`, `src/brain.js`, `src/generator.js`, `src/persistence.js` | `tests/chemistry.test.mjs` (8) | Heuristic only | supported choice 31/32 (0.9688) vs 5/32 (0.1563) | Bounded proxy, not biology. Constants are hand-set, not measured. Ablation uses duplicate teaches as confirmations and conflicting guidance; support gate rewards more stored examples, not truth. |
| Web search | Removed internet search | Deleted (`src/web.js` gone; no network code in `src/`) | `tests/anti-hardcoding.test.mjs` (3) | Removed — not shipped | n/a | Nothing to inspect; feature deliberately dropped by owner. `src/web.js` returns 404 live. |

### Test count check by feature group

The 40 feature test files contain 293 tests. Chemistry adds 8 tests. With the core, UI-helper,
stress, server and anti-hardcoding tests, the Phase 11 full suite was **398 tests, 398 pass,
0 fail** (`docs/audit.npm-test.txt`, fresh after the final UI commit). Current counts are at the
end of this file.

## 6. Fresh audit outputs in `docs/`

- `docs/audit.npm-test.txt` — fresh Phase 11 `npm test`: 398 tests, 398 pass, 0 fail.
- `docs/audit.anti-hardcoding.txt` — fresh `node --test tests/anti-hardcoding.test.mjs`: 3/3 pass.
- `docs/stress.phase11.json` — fresh `node scripts/stress.mjs "" docs/stress.phase11.json`:
  curve `0.6417 → 0.8833 → 0.9583 → 1 → 1`, breaks `13/13`.
- `docs/audit.stress.txt` — console log from that stress run.
- `docs/features.phase11.json` — fresh `node scripts/features-study.mjs docs/features.phase11.json`:
  41 entries (features 01–40 plus chemistry), stress section included.
- `docs/audit.features-study.txt` — console log from that study run.
- `docs/audit-screenshots/` — 30 walkthrough screenshots.

## 7. Needed from the owner

- Decide whether these 40 features should be presented as research prototypes or trimmed. A
  close reviewer will see tiny fixtures and many no-gain ablations; the honest framing is
  "wired, tested prototypes with small invented fixtures", not measured intelligence.
- If general performance claims are wanted, fund/define a real held-out corpus and a baseline.
  That is a new project phase, not a bug fix.
- The old `docs/FEATURES.md` numbers should be regenerated or annotated against
  `docs/features.phase11.json`. This audit records the gap but did not rewrite that long file.
- Core generator behaviours seen live (exact taught reply losing to a majority reply, dropped
  leading article, hedged `A / B` answers) are documented limits, not fixed in this pass.

## Hard-to-spot failures

Audit pass: 2026-12-20. Work branch at `6929384` plus the screenshot/docs commit that adds this
section; live `gh-pages` at `15c9038`. Scope: the seven requested checks across `src/sync.js`,
the tests, the live browser UI, all feature flags, storage/export/import, error paths and
the four named docs. No brain answers or eval results were changed.

### Real bugs found and fixed

1. **The `+` learning menu kept `aria-expanded="true"` after Teach, Seeds or Advanced Lab
   opened from it.** The `extras` panel hid, but assistive tech still saw the button as
   expanded. Fix: shared `setLearningMenuOpen(menu, button, open)` updates `hidden` and
   `aria-expanded` together; all menu open/close paths use it.
2. **Sending an empty or whitespace-only chat message did nothing and said nothing.** No message
   was added and no notice appeared. Fix: `composerSubmission(raw)` trims, rejects empty input
   with the visible notice `Type a message first.` and leaves the input usable.
3. **A corrupt saved brain on boot silently started fresh.** The explanation was only written to
   the hidden Settings `#storageLine`. Fix: `loadNotice(loaded)` now feeds the visible `#notice`
   for corrupt, backup-restored and migrated saves; the app still starts usable.
4. **The Account panel went stale while open during background sync.** The UI never passed
   `onState` to `createSyncClient`, so a failed autosync (or a newer cloud load) while the
   Account dialog was open did not redraw `#accountInfo`. Fix: wire `onState: renderAccount`.
   Verified with a simulated signed-in session and a failing sync route: the open panel changed
   from the old success line to `Simulated sync outage`.

### Check 1 — Real service contract checks

**Checked.** Every Supabase call in `src/sync.js` against the live project and
`supabase/schema.sql`. Safe error requests only; no real email or password was used.

| Probe (publishable key) | Status and body |
| --- | --- |
| `GET /rest/v1/sync_state?select=snapshot,revision,updated_at&user_id=eq...&limit=1` with no token | `200 []` (RLS/filter returns no row) |
| Same REST GET with a fake bearer token | `401 PGRST301` — `JWT cryptographic operation failed` |
| `GET /rest/v1/` OpenAPI root | `401` — `Secret API key required` |
| `GET /auth/v1/user` with no token | `401 no_authorization` |
| `GET /auth/v1/user` with a fake token | `403 bad_jwt` |
| `POST /auth/v1/token?grant_type=refresh_token` with a fake token | `400 validation_failed` — `Refresh token is not valid` |
| `POST /auth/v1/otp` with invalid email / bad redirect | `400 email_address_invalid` or `validation_failed`; later probes hit `429 over_email_send_rate_limit` (stopped probing) |
| Column probes `user_id`, `snapshot`, `revision`, `updated_at` | `200 []` |
| Column probes `not_a_column`, `email` | `400 42703` (unknown column) |

**Request shapes verified:** OTP sends `redirect_to` in the query string and only
`{ email, create_user, gotrue_meta_security: {} }` in the JSON body; refresh sends only
`{ refresh_token }` with `grant_type=refresh_token`; `/auth/v1/user` is a GET with
`apikey`/`Authorization` and no body; REST read sends `select=snapshot,revision,updated_at`,
`user_id=eq.<id>` and `Accept: application/vnd.pgrst.object+json`; REST write posts
`{ user_id, snapshot, revision, updated_at }` with `Prefer: resolution=merge-duplicates`.
The table and column names match `supabase/schema.sql`; no field was found that the service
ignores or response key that does not exist.

**Errors shown to the owner:** every fetch path in `src/sync.js` was read; non-OK responses and
network failures throw or emit an error message through `serviceError`/state. No silent catch
swallows a service failure. The real defect in this area was the UI wiring bug (#4 above):
emits reached the client state but the open Account panel was not redrawn until reopened.
**Result:** one real UI wiring bug fixed; no wire-contract mismatch.

### Check 2 — Test mocks match the real service

**Checked.** `tests/sync.test.mjs` previously had handlers that mostly checked URLs but accepted
any body shape and did not enforce an exact header set. The mock is now strict for every mock
in the file: `validateRequestContract` checks the exact origin, pathname, method, query keys and
values, exact header-name set, required header values, absent bodies on GETs, and exact JSON
body keys and value types for refresh, user, OTP, read and write. Unknown routes fail; any
contract violation records an error and returns HTTP 500; `assertClean()` is asserted in every
test.

**Added tests (6, now 18 sync tests):** a dedicated test that the strict mock rejects the old
body-only redirect shape; refresh rejection (400 clears tokens and shows session-expired);
refresh 500 (keeps tokens, shows service error); read 500 and write 500 (show error, do not
apply or bump revision); a 401 read refreshes and retries once; network failure for magic link
and sync. The old mocks would have passed a wrong request body or redirect placement; the
new contract test fails if the redirect moves back into the body.

### Check 3 — Click every live control

**Checked.** Live site `https://cinnamongold.github.io/ProtoNeurex/` with cache-busting queries
and cleared cache, at **1280×800** and **390×844**. Fresh storage, then a corrupt-save reload.
Clicked and observed state/storage/brain changes for: all four header buttons; account open,
invalid email, mocked signed-in **Sync now** and **Sign out**; neuron-map open, zoom in/out,
fit, neuron select, next/prev, close; memory open, filter and close; settings open, mode select,
both gain sliders, Save now, Export backup, Import chooser, Export diagnostics,
Include-conversation checkbox, Advanced Lab, close; menu open, Teach, Response seeds, Advanced
Lab; teach message/reply fields and Save example; seed textarea and Learn from examples; chat
send button, Enter, empty message, normal Q&A; reply double-click Fix dialog, scope checkbox,
corrected text and Save correction; Lab debug seed, Induce subwords, Step spiking network;
all dialog close buttons.

**Findings:** the four real bugs above (menu aria state, empty-send silence, corrupt-save
notice, stale Account panel). No dead control, label mismatch or state loss on reopening was
found beyond those. **No JS console errors or page exceptions; no horizontal overflow**
(`1280/1280`, `390/390`). Seeds dialog intentionally stays open after saving to show its
`seedInfo` line (not a bug); Advanced Lab opened from Settings stacks over Settings and returns
to it on close (existing navigation design). For the signed-in Account check, requests were
intercepted by a synthetic route; no real Supabase write was made.

Screenshots added in `docs/audit-screenshots/` (14 files): `39-audit-desktop-home.png`,
`39-audit-desktop-corrupt-notice.png`, `39-audit-desktop-settings.png`,
`39-audit-desktop-menu.png`, `39-audit-desktop-account.png`,
`39-audit-desktop-empty-send.png`, `39-audit-desktop-reloaded.png`,
`39-audit-phone-home.png`, `39-audit-phone-corrupt-notice.png`,
`39-audit-phone-settings.png`, `39-audit-phone-menu.png`, `39-audit-phone-account.png`,
`39-audit-phone-empty-send.png`, `39-audit-phone-answer.png`.

### Check 4 — Every feature flag is wired

**Checked.** `FEATURE_KEYS` has **41** entries (features 01–40 plus `neurochemistry`), all
default `true`. A Node audit and `tests/contracts.test.mjs` confirm: every key is read
somewhere in `src/` outside `src/features.js`; setting each key to `false` updates both
`settings.features` and the language model's live `features`; and the off value survives
`snapshot()` → `Brain.fromSave()`. Browser stored settings carried all 41 flags. The Settings
UI controls that are present (`neuralMode`, `neuralGain`, `guidanceGain`) are read and
persisted; `diagChat` and `debugSeed` are read on export/inference respectively.

**Findings:** no flag exists without a read or effect; no UI toggle writes an unread value; no
default differs from the docs (all on). Feature flags are API-only by design — there is no UI
toggle for the 41 flags and the docs only claim `Brain.setFeature`, so this is a design limit,
not a bug.

### Check 5 — Storage round trips

**Checked in the local browser and Node.** Taught two facts (`the audit lamp is made of
copper`, `the audit sky color is teal`), changed `neuralMode` to `frozen`, `neuralGain` to
`1.25`, `guidanceGain` to `0.15`; reload restored experiences, settings, flags, chat and
status counts. Exported a `.pnb`, cleared `localStorage` and reloaded, imported the backup and
confirmed the same experiences/settings/chat returned. A partial/malformed backup was rejected
with a message (`Import failed; current brain unchanged...`) and left the existing state
untouched; a truncated backup was also rejected. A corrupt saved state on boot now shows the
visible notice and starts fresh; storage write failure shows `Save failed: QuotaExceeded`,
keeps the current state and recovers once storage is available.

One non-behavioral snapshot difference was observed: injected constant `bounds` copies on
saved `selfSupervised.observations` entries are dropped on restore; summaries recompute bounds
from the current constants, so no user-visible state changes. Left as cleanup, not a bug.

### Check 6 — Error paths

**Checked.** Rejected sign-in (invalid email, service redirect error, 429 rate limit, Enter
key), failed storage write, corrupt saved state, empty message, a 1500-character message and
an unsupported question. Each showed a clear owner-facing message and left the app usable:
no infinite spinner, empty screen or state loss. Unsupported questions still abstain with
`I do not know that yet. Please teach me.` and the app remains responsive. New sync tests cover
refresh rejection/server failure, read/write 500s, 401 refresh retry and network failure.
**Fixed real bugs:** corrupt-save notice, empty-send notice and stale Account panel (#2–#4).

### Check 7 — Docs match code

Corrections made:
- `docs/EVAL.md`: relation count corrected from “Fourteen”/“9 of 14” to **13** relation types
  and **“nine of the 13”** held-out (wording table and `multiSplit.perRelation` have 13 keys; `heldOut` has 9).
- `docs/SYNC.md`: refresh wording corrected — only HTTP 400/401/403 clear stored tokens;
  network and 5xx errors keep tokens for retry and show the error.
- `docs/FEATURES.md`: present-tense count corrected from `401` to **445** tests; the Phase 8
  `309/309` line is marked as a Phase 8 historical check.
- `docs/AUDIT.md`: Phase 11 claims of “no outbound network requests” and 398 tests are marked as
  historical; the current app sends Supabase requests only when signed in, while saves remain
  in `localStorage`.

### Test and check results

- `npm test`: **445 tests, 445 pass, 0 fail** (was 435; +4 in `tests/contracts.test.mjs`, +6 in
  `tests/sync.test.mjs`). `tests/contracts.test.mjs` adds regression tests for the UI helpers
  and UI wiring (which fail before these fixes), all 41 flags, and storage/export/import plus
  corrupt-file rejection.
- Anti-hardcoding: **3/3 pass**.
- Stress: **13/13 scenarios pass**; learning curve
  `0.6417 → 0.8833 → 0.9583 → 1.00 → 1.00` (unchanged).
- Features study: exit 0; **41 entries** (features 01–40 plus chemistry); no result changed
  from the prior phase.
- Eval: exact taught **252/252 (100%)**; wording **225/240 (93.8%)**, 15 abstained, 0 wrong;
  held-out **0/108**, 108 abstained, 0 wrong; relation coverage **13/13**; wording spread 0.0
  (unchanged from Phase 15).

### Left open / not bugs

- **Live mailbox round trip not retried:** live OTP probes reached `429 over_email_send_rate_limit`;
  no real email/password sign-in was attempted. Signed-in behavior was verified with injected
  sessions plus strict mocks and intercepted browser routes.
- **Feature-flag UI toggles:** intentionally API-only; adding toggles was not requested and no
  docs promise them.
- **Self-supervised observation `bounds` metadata:** stripped on restore; constants only, no
  behavior effect. Left as a possible future cleanup.
- Broader generator and heuristic limits listed in the Phase 11 audit remain unchanged; this
  pass did not alter answers or eval behavior.
