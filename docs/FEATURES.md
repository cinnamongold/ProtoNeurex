# Intelligence Features 01–06 — Status and Contract Evidence

The attached spec file `02_ProtoNeuronz_40_Intelligence_Features_Revised.txt` was not present
anywhere in the workspace, project, `/tmp` or home directory when this phase started. Features 01–06
were therefore built from the feature names in the request and the global contract stated in the
request (data contract, baseline, ablation, held-out tests with invented content, negative controls,
provenance, persistence round trip, honest limitations). If the spec file is re-attached, the exact
wording and any per-feature thresholds should be re-checked against this implementation.

Full machine-readable numbers are in `docs/features.phase4.json` (produced by
`node scripts/features-study.mjs docs/features.phase4.json`). Stress and benchmark snapshots are
`docs/stress.phase4.json` and `docs/after.phase4.json`.

## Status table

| # | Feature | Status | Where it changes behaviour | Tests | Ablation (on vs off) | Limits |
|---|---|---|---|---|---|---|
| 01 | Incremental subword induction | Delivered, integrated | `Tokenizer.observe` auto merges; subword prefix similarity in `LanguageModel.lexicalSimilarity`; fuzzy-template eligibility; `pieces`/`subwordCoverage` in unfamiliar diagnostics | `tests/features-01-subword.test.mjs` (5) | Held-out similarity 0.7322 vs 0.6154; held-out reply candidate rate 1.00 vs 0.00; negative-control candidate 0 | Greedy pair merges, no morphology or segmentation quality metric; selected reply can lose to shorter fragments (chosen rate 0/5 both modes, expected candidate top-ranked on and absent off) |
| 02 | Distributional concept representations | Delivered, integrated | Lazy PPMI weights in `ensureConcepts`; concept vectors/indirect paths use PPMI when on, raw counts when off; concept diagnostics and summaries | `tests/features-02-concepts.test.mjs` (5) | Partner share 0.6392 vs 0.5000; generic hub weight 0.4055 vs 1.0000; top-neighbour hit 4/4 both; negative control cosine 0, docs 0 | PPMI is corpus-size and hub sensitive; still a bag-of-neighbours representation, not semantic vectors; direct response-path effect is indirect via concept vectors/paths |
| 03 | Dynamic sense separation | Delivered, integrated | `ensureSenses` context clustering per input key; `senseProfile`/`senseScoreForProfile`; generator sense factor and confidence; diagnostics `senses`, `senseSummary`, candidate `sense` | `tests/features-03-senses.test.mjs` (6, including tie regression) | Context-directed sense pick 16/16 (1.00) vs 4/16 (0.25); unrelated-context active 0; tied-context active 0 | Greedy cosine clustering (threshold 0.5, ≤4 senses, 180 keys); needs repeated occurrences; bag-of-words prototypes; tie/ambiguous contexts stay inactive; strong gain can surface fragments; dynamic third group 2→3 senses |
| 04 | Concept abstraction | Delivered, integrated | `ensureAbstractions` clusters concept rows; `abstractionFit` feeds template/frame slot fit and relation slot typing; diagnostics `abstractions`, candidate `abstraction` | `tests/features-04-abstraction.test.mjs` (4) | Held-out slot transfer 16/16 (1.00) vs 8/16 (0.50); negative control unseen word fit 0/class null | Greedy clustering (threshold 0.45, ≤12 members, 32 classes, top 120 keys); needs enough co-occurrence and can merge on shared frame hubs without dilution; unseen keys stay neutral; class IDs are arbitrary |
| 05 | Typed relationship induction | Delivered, integrated | `ensureRelations` groups exact substitution maps + reply skeletons; closed positions become typed anchors (`subject`/`predicate`), unique substituted positions become open object slots with reply positions; `matchRelations`/`applyRelation` add relation candidates | `tests/features-05-relations.test.mjs` (5) | Held-out object filler 8/8 (1.00) vs 0/8 (0.00); 4 negative prompts (unknown predicate, reversed roles, wrong-role known object, unknown subject) all 0 relation matches and 0 relation candidates | Needs ≥2 examples with the same token shape/mapping/skeleton; unique substitutions only (repeated references are feature 06); anchors bounded to 16 keys, 24 relations, 40 records/group; role names are heuristic (`predicate` when ≤3 observed keys); class fit needs feature 04 |
| 06 | Compositional concept binding | Delivered, integrated | Frames bind input positions to all reply positions; repeated input variables bind consistently; `matchFrames`/`applyFrame` fill every occurrence; binding boost/confidence; diagnostics `bindings` and candidate `bindings` | `tests/features-06-binding.test.mjs` (5) | Novel filler 8/8 and repeated-input variable 8/8 (16/16, 1.00) vs 0/16 off; inconsistent binding frame matches 0, bound candidates 0 | Fixed content anchor required; no recursive/nested or crossing bindings; no pronouns/discourse coreference; inconsistent input falls back to other candidates (can be awkward splices); frames grow with taught examples (3→4 after one new example) |

## Global contract checks

- **Derived state / persistence**: all six features are derived lazily from `ExperienceStore` +
  `Tokenizer`. `SAVE_VERSION` stays `4`; feature flags live in `settings.features`, are normalized on
  save/migration, and survive snapshot → `Brain.fromSave` → toggle-off reload. Each feature test and
  `docs/features.phase4.json` check that its summary/state is equal after a round trip.
- **Real learning and response path**: no feature is a standalone demo. Each one is invoked during
  `teach`/`respond` and changes candidates, scores, selection confidence, or diagnostics. Flags are
  in `src/features.js` (`FEATURE_KEYS`), default on, and toggleable via `Brain.setFeature(name, bool)`.
- **No hard-coding**: production `src/` contains no invented fixture strings, no answer tables, no
  keyword/intent maps, and no example-specific branches. Fixtures live only in `tests/` and
  `scripts/features-study.mjs`. `tests/anti-hardcoding.test.mjs` remains the guard.
- **Existing work deepened**: feature 01 extends the existing tokenizer/subword merges and lexical
  similarity; feature 02 replaces raw co-occurrence with PPMI over the existing concept model;
  feature 03 adds context-clustered senses on top of existing template/context evidence; feature 04
  adds abstract classes over the concept model and uses them in existing template/frame matching;
  feature 05 adds induced typed relations beside existing templates/frames; feature 06 extends
  existing multi-slot frames to repeated references and repeated input variables.
- **Cross-feature bug fixed**: senses previously activated on a zero-margin tie (identical input
  with contradictory replies), which picked sense 0 arbitrarily and broke ambiguity flagging and the
  learning curve; `senseProfile` now requires a positive margin (`>= 0.04`). Relation slot transfer
  now discounts known mismatched abstract classes, so feature 04 ablations stay clean.
- **Stress scripts kept working**: learning curve is `0.70 → 0.8083 → 0.9333 → 0.9333 → 1.00`
  (candidates 1.00 throughout, final group A/B 1.00/1.00, 0 status turns); break attempts 13/13.
  The low-data start rose from the Phase 3 value 0.52 to 0.70 due to the feature set (ablating
  sense/binding/relations lowers the 10-example score), so `tests/stress.test.mjs` now requires at
  least +0.25 (final ≥ 0.95 at this start) and at least halved remaining error instead of the old
  +0.35 absolute spread, which is arithmetically unreachable above a 0.65 start.
- **Benchmark snapshot** (`docs/after.phase4.json` vs `docs/after.phase3.json`): suite A chosen
  0.98→1.00; suite B one-unknown-slot 0.33→1.00, misspelling 0.67→1.00; suite C guidance score
  delta 2.18→3.21, paired choice change 0.50→0.10 (stronger/more deterministic guidance), leaks 0;
  suite D out-of-scope chosen 0.95→1.00, leaks 0; suite G unchanged; suite H neural-on chosen
  0.661→0.800 (off 0.567→0.600). Performance: n=500 teach 989→1632 ms, mean respond
  111.8→108.2 ms, rebuild 15.5→16.4 ms, heap 66.3→70.5 MB.

## Per-feature details

### 01 Incremental subword induction
Data contract: tokenizer word counts (`wordFreq`, bounded 2048), observation count, auto-merge
metadata `{id, a, b, text, count, trigger: 'auto', at}`; tokenizer version 3 with idempotent v2→v3
migration. Baseline: manual merges and character-only similarity. Held-out fixture: four
`* zorflick *` rows teach `<name> glows softly`; held-out `kavo zorflickishly vemi` gains
subword similarity 0.7322 vs 0.6154 and reaches candidate `vemi glows softly` 5/5 on vs 0/5 off
(top-ranked on). Negative control `kavo bronskishly vemi` never gains the candidate (0/5).
Provenance in `docs/features.phase4.json` (`autoMerges: 6`, sample merge metadata); old token ids
stay stable after new teaching; serialization round trip equal.

### 02 Distributional concept representations
Data contract: raw weighted co-occurrence rows (`_conceptRaw`), document provenance sets
(`_conceptDocs`), lazy PPMI rows (`concepts`). Baseline: raw weights when the flag is off.
Held-out fixture: invented `kavo/milo/sora/pico welds <partner> gra` → `<partner> polishes the
glim`. PPMI raises mean partner share 0.50→0.6392 and lowers the shared hub `gra` weight
1.00→0.4055; top-neighbour partner hit 4/4 in both (raw order ties but top is still the partner
with deterministic tie-break). Negative control: unrelated unseen keys `qorb`/`zell` have cosine 0,
zero concept docs and zero neighbours. Provenance: concept summary shows mode `ppmi`, 13 keys,
70 edges, `kavo` docs 1, top neighbour `ren`; diagnostics report mode `ppmi`; toggle off reloads as
`raw` with the flag persisted false.

### 03 Dynamic sense separation
Data contract: per-key occurrence context bags, ≤4 sense clusters with prototype, doc ids, doc
count and reply-token weights; derived from documents, rebuilt on new experiences. Baseline:
`senseSeparation: false` (no clustering, no sense factor). Held-out fixture: invented `kora` appears
in `dalen` contexts (`kora glims on the wavo`) and `mirn` contexts (`kora brins the zoop`); prior
context `we stand at dalen` / `we wait in mirn` with prompt `tell me about kora` picks a
sense-consistent reply (`wavo` / `zoop`) 16/16 on vs 4/16 off. Negative controls: unrelated prior
context activates 0 senses; a tied context (identical input, contradictory replies `amber light` /
`cobalt bell`) activates 0 and stays flagged ambiguous; dynamic third group grows kora from 2 to 3
senses. Persistence summary equal; provenance includes two senses with 2 doc ids each and prototype
tokens.

### 04 Concept abstraction
Data contract: deterministic bounded clusters of lexical keys over concept rows, with member lists,
prototype neighbours, doc ids and cohesion. Baseline: `conceptAbstraction: false` (slot matching
neutral). Held-out fixture: invented singers `ren/tavi/luma` reply with `sings`, objects
`zenn/voss/kril` reply with `rests`; filler experiences dilute shared frame words. `kavo brings luma`
must pick `luma sings softly`, `kavo brings kril` must pick `kril rests quietly`: 16/16 on vs 8/16
off. Abstraction summary puts singers in one class and objects in another (docs 10 and 9);
negative control unseen `zorp` has class `null` and fit 0 against both classes. Round trip summary
equal; toggle off/on restores the same classes.

### 05 Typed relationship induction
Data contract: relations grouped by input length, substitution mapping and reply skeleton; closed
positions carry typed anchors with roles and observed key sets; mapped positions carry an open
object slot with reply positions, observed values, support and doc ids. Baseline:
`typedRelations: false`. Held-out fixture: `kavo/milo/… hands ren/tavi` and `sora/pico passes
luma/voss` with shared reply skeleton `* smiles`; held-out `kavo passes vemi` gives `vemi smiles`
8/8 on vs 0/8 off, with release flagged at slot position 4 and provenance docs exp_1..exp_4.
Negative controls: `kavo ziffs vemi` (unknown predicate), `vemi passes kavo` (reversed roles),
`luma passes kavo` (known object in subject role) and `zorp hands ren` (unknown subject) all have
0 relation matches and 0 relation candidates. Dynamic update with `toki hands vemi` raises support
4→5, adds `toki` to subject keys and includes the new doc id. Round trip summary equal.

### 06 Compositional concept binding
Data contract: frames with bound variables over repeated input/reply positions; bindings report
`varId`, learned key, bound key, input positions, reply positions and release flag; frames require
a fixed content token. Baseline: `compositionalBinding: false` (only single-occurrence slots).
Held-out fixture: `kavo sends ren` → `ren greets ren warmly`, `milo sends tavi` →
`tavi greets tavi warmly`, plus repeated-input variable `ren greets ren` → `ren bows to ren`.
On gives `vemi greets vemi warmly` for `kavo sends vemi` (8/8) and `kavo bows to kavo` for
`kavo greets kavo` (8/8): 16/16 on vs 0/16 off. Negative control `kavo greets vemi` has
inconsistent bindings: 0 frame matches, 0 bound candidates, 0 active diagnostics; the fallback
chosen reply is an unrelated splice, not a guessed binding. Provenance: 3 multi-reference frames,
sample binding positions `[4] → [0,4]`, doc id present; dynamic new example raises multi-ref frames
to 4 and updates provenance; round trip equal.

## Honest limitations and what remains weak

- All held-out fixtures are small invented vocabularies. They show the mechanisms change behaviour
  on controlled tests, not general language understanding or open-domain intelligence.
- The six features are mostly statistical and greedy: cosine clustering, PPMI neighbour vectors,
  exact tokens and positional skeletons. There is no parser, morphology, semantic role labelling,
  coreference resolution, negation/polarity model, or paraphrase robustness beyond fuzzy token
  similarity.
- Thresholds (`minCosine` 0.5/0.45, caps, gains) were tuned on invented fixtures; larger real
  corpora may need calibration. Hub words can still merge classes without dilution; senses and
  relations need repeated evidence and are bounded.
- Feature 01 improves candidate reach but selection can still prefer short fragments; feature 03's
  strong `senseGain` can surface fragments when a sense is active. Feature 05's role labels are
  heuristic. Feature 06 rejects inconsistent repeated bindings cleanly but falls back to weaker
  candidates, which can be ungrammatical.
- Feature performance cost grew at n=500 teach (989→1632 ms) while respond time stayed similar;
  no full latency/memory matrix across all 40 planned features exists yet.
- The browser UI was not changed in this phase and was not re-inspected in a browser; diagnostics
  fields are available to the UI/helpers, and the existing preview server remains usable for a
  manual look. No public deployment was done and upstream `protoneuronz` was not touched.
