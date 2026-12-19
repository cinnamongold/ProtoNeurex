# Intelligence Features 01–18 — Status and Contract Evidence

The attached spec is saved verbatim at `docs/specs/02_ProtoNeuronz_40_Intelligence_Features_Revised.txt`
(commit `c9daaaf`). Features 01–06 were re-checked against its exact wording; mismatches and
evidence gaps fixed in that pass are recorded below. Features 07–18 were built from the same
spec, one at a time, each with the full contract: data contract, baseline/ablation, invented
held-out fixtures, negative controls, provenance, persistence round trip, honest limits, and wiring
into the real learning and reply path. Production `src/` contains no fixture strings or answer
tables (`tests/anti-hardcoding.test.mjs`, 3/3 pass).

Machine-readable numbers: `docs/features.phase6.json` (produced by
`node scripts/features-study.mjs docs/features.phase6.json`); stress snapshot
`docs/stress.phase6.json`. Earlier phase files remain for history: `docs/features.phase5.json`,
`docs/stress.phase5.json`, `docs/features.phase4.json`, `docs/stress.phase4.json`,
`docs/after.phase4.json`.

## Status table

| # | Feature | Status | Where it changes behaviour | Tests | Ablation (on vs off) | Limits |
|---|---|---|---|---|---|---|
| 01 | Incremental subword induction | Delivered, integrated | `Tokenizer.observe` auto merges; subword prefix similarity in `lexicalSimilarity`; fuzzy-template eligibility; `pieces`/`subwordCoverage` diagnostics; merge evidence `frequency`, `compressionGain`, `contexts`, `contextDiversity`, `wordTypes`, prefix/suffix/interior counts; interpretation guard records `rejectedMerges` and `subwordReport()` | `tests/features-01-subword.test.mjs` (6) | Held-out similarity 0.7322 vs 0.6154; expected candidate rate 1.00 vs 0.00; negative-control candidate 0; chosen rate 0/0 (short fragments win selection on both) | Greedy pair merges, no morphology or segmentation-quality metric; guard rejects suffix-only/suffix-dominant fragments even when frequent; still loses selection to shorter fragments |
| 02 | Distributional concept representations | Delivered, integrated | Lazy PPMI weights in `ensureConcepts`; vectors/paths/diagnostics use PPMI on, raw counts off | `tests/features-02-concepts.test.mjs` (6) | Partner share 0.6392 vs 0.5000; shared hub weight 0.4055 vs 1.0000; held-out partner top-1 retrieval 4/4 both; frequent unrelated `zell` (8 docs) has cosine 0 with `kavo` and is never its neighbour | PPMI is corpus-size/hub sensitive; bag of neighbours, not semantic vectors; direct reply effect is indirect through vectors/paths |
| 03 | Dynamic sense separation | Delivered, integrated | `ensureSenses` context clustering per input key; `senseProfile`/`senseScoreForProfile`; generator sense factor/confidence/diagnostics | `tests/features-03-senses.test.mjs` (7) | Context-directed pick 16/16 vs 3/16 (0.1875); unseen-context overlap pick 16/16 with both senses retained; unrelated-context and tied-context active 0 | Greedy cosine clustering (threshold 0.5, <=4 senses, 180 keys); needs repeated occurrences; bag-of-words prototypes; tie/ambiguous contexts stay inactive |
| 04 | Concept abstraction | Delivered, integrated | `ensureAbstractions` clusters concept rows; `abstractionFit` feeds templates/frames/relations/role checks plus a relation distinctiveness gate; provenance includes `memberLinks` and `exceptions`; summary/diagnostics expose them | `tests/features-04-abstraction.test.mjs` (6) | Held-out slot transfer 16/16 (1.00) vs 8/16 (0.50); unseen-key fit 0/class null; exception probe keeps `ren` in class (`fit 1`) with `solos/claps` retained, no transfer to `luma`; 9 member links | Greedy clustering (threshold 0.45, <=12 members, 32 classes, top 120 keys); needs co-occurrence; unseen keys neutral; distinctiveness gate can reject weak class-fit candidates |
| 05 | Typed relationship induction | Delivered, integrated | `ensureRelations` groups substitution maps + reply skeletons; closed typed anchors (`subject`/`predicate`), open object slot; `matchRelations`/`applyRelation` add relation candidates | `tests/features-05-relations.test.mjs` (5) | Held-out object filler 8/8 vs 0/8; five negative prompts including explicit reversed edge `ren hands kavo` all 0 matches/candidates; dynamic support 4->5 | Needs >=2 examples with same shape/mapping/skeleton; unique substitutions only (repeated references are feature 06); bounded 16 anchor keys/24 relations/40 records; role labels heuristic; overlaps feature 08 on two-predicate skeletons, ablation disables `latentRoles` to isolate 05 |
| 06 | Compositional concept binding | Delivered, integrated | Frames bind input positions to all reply positions; repeated input variables must bind consistently; `matchFrames`/`applyFrame`; binding boost/confidence/diagnostics | `tests/features-06-binding.test.mjs` (6) | Novel filler 8/8 + repeated input 8/8 (16/16) vs 0/16; swapped-role bestow test 16/16 vs 0/16; inconsistent binding 0 matches/candidates | Fixed content anchor required; no recursive/crossing bindings, pronouns or coreference; inconsistent inputs fall back to weaker splices |
| 07 | Hierarchical phrase discovery | Delivered, integrated | Repeated 2–3 token units on input+reply sides become `phrases` with hierarchy, support, doc ids, followers; `segmentPhrases` reversible; `phraseFrames` expand `<PHRASE>` slots in `matchPhraseFrames`; 1.8x phrase factor and diagnostics | `tests/features-07-phrases.test.mjs` (5) | Held-out + new-position chosen and phrase-frame candidate 12/12 (1.00) vs 0/12 (0.00); 3 negative prompts all 0 candidates/active; 9 phrases, 4 frames, `the gold key` follower `glints` support 4 | Support floor `max(2, min(4, ceil(docs*0.4)))`; closed-fragment pruning; phrases only from repeated corpus evidence; bounded 24 frames/followers; grammar limited to observed phrase-slot layouts |
| 08 | Latent grammatical roles | Delivered, integrated | Groups by input/reply length + identity mapping; repeated low-cardinality non-mapped roles become closed anchors, wide roles open, mapped positions mapped arguments; role-conflict and class-conflict guards; `matchLatentRoles`/`latentRoleSummary` | `tests/features-08-roles.test.mjs` (5) | Invented open-role prompt chosen and latent-role candidate 8/8 vs 0/8; 5 negative controls (unknown closed role, swaps, same-key double role, wrong length) all 0; frame support 4, docs exp_1..exp_4, novel positions [0,2] | Needs fully mapped positions and at least one non-mapped role; groups of 2+; closed/open threshold `keys > max(2, sqrt(support))`; all-mapped groups skipped; cannot invent unseen structure or handle crossing dependencies |
| 09 | Agreement and dependency induction | Delivered, integrated | Groups by input/output length + mapping; literal vs varying reply positions; deterministic cue co-variation (purity 1) stored as `valueByCue`; mapped slot + free intervening filler (min gap, longer allowed) + cue-at-end; 1.2x agreement factor | `tests/features-09-agreement.test.mjs` (5) | Held-out unseen object and longer filler: chosen and agreement candidate 12/12 vs 0/12; 4 negative controls (unknown cue, missing cue, swapped positions, no filler) all 0; frame support 4, cue pos 7 `borta->warm` / `zel->cool`, filler length 4, purity 1 | Needs >=2 examples with deterministic cue/value table; one cue per detected dependency; filler must be non-empty; bounded 24 frames; value table only as rich as observed contrasts; multiple simultaneous cues not yet independent |
| 10 | Analogical mapping | Delivered, integrated | Mapping-shape clusters (`inputLen|replyLen|pairs`); source schema (>=2 docs) supplies per-position openness; smaller/single-doc target clusters inherit openness + target literals; explicit alignments + uncertainty (`high` single target, `moderate` cluster); 1.12x analogy boost with literal anchors | `tests/features-10-analogy.test.mjs` (5) | Two target domains chosen and analogy candidate 12/12 vs 0/12; 4 mix/mismatch negative controls 0 candidates; schema support 4, mapping `2>0,3>2,4>3,5>4`, target support 1 uncertainty high; second target example lowers uncertainty and grows cluster | Only from a stronger source schema to a smaller/single-example target cluster; requires >=1 literal target anchor; target cluster size must be `< source.support`; uncertainty stays `high` for one target; no structure mapping beyond positional shape |
| 11 | Multi-hop evidence aggregation | Delivered, integrated | `aggregatePaths` enumerates simple paths (maxHops 3, fanout 4, maxNodes 48, <=6 paths/key) with bounded edge doc provenance; noisy-OR weights discount repeated docs; duplicate provenance gets novelty 0/effective 0; cycles prevented; generator uses aggregated paths when on and a distinctiveness gate lets indirect evidence win when it explains the input better | `tests/features-11-multihop.test.mjs` (5) | Indirect reuse retrieval and chosen rate 8/8 on vs 0/8 off; negative duplicate/shared-provenance paths flagged with novelty 0; cycle/depth checks pass | Indirect evidence can still lose to direct candidates when both explain the input equally; maxHops 3, fanout 4, 6 paths/key; shared-doc sources only partially independent (`sharedDocDiscount` 0.712 in fixture); relationship graph is bag-of-co-occurrence, not typed semantics |
| 12 | Contradiction detection | Delivered, integrated | Groups by normalized input keys; variants by normalized reply keys; normalized context scopes (global `''`); genuine conflicts with >=2 variants per scope; `minorityShare < 0.2` resolved else unresolved; disjoint scopes become contextual exceptions; balancing/boosting factors and conflict/uncertainty flags in selection | `tests/features-12-contradictions.test.mjs` (5) | Unresolved 2 amber vs 1 cobalt: cobalt chosen 11/12 (0.9167) on vs 1/12 (0.0833) off; amber 1/12 on vs 11/12 off; resolved 6 amber vs 1 cobalt: amber 8/8 and minority retained 8/8; contextual dawn/dusk picks amber/cobalt | Scope matching is lexical `contextSimilarity >= 0.34`; only exact normalized input groups; resolved threshold 20% minority is a heuristic; balancing caps at 1.8x; false conflict possible when context words overlap by accident; does not model negation or logical inference |
| 13 | Belief revision | Delivered, integrated | Withdrawn records keep audit fields (`withdrawn`, `withdrawnAt`, `withdrawnReason`) and stop teaching/winning; belief claims track `active`/`superseded`/`retracted`, confidence, support, events, history and dependent hypotheses; generator discounts stale claims (`beliefStalePenalty=0.65` -> factor 0.35) and adjusts revised active confidence (`beliefConfidenceGain=0.25`, fixture factor 1.1225) | `tests/features-13-belief-revision.test.mjs` (7) | Corrected claim: active/stale factor 1.1225/0.35 on vs 1/1 off; chosen current reply 8/8 both (other routes already favor it); withdrawn stale factor 0.35 on vs 1 off and retracted reply 0/6 chosen on; contested equal support stays both active | Penalties are soft, not logical contradiction; withdrawn reply can still be constructed by other routes; belief is exact normalized input/reply key based; correction cannot invent a replacement |
| 14 | Source reliability learning | Delivered, integrated | Per-source history from record provenance: confirmations and errors (corrected revisions + withdrawals); Laplace estimate `(confirmations+1)/(confirmations+errors+2)`; conservative factors only discount below-neutral sources (`neutral=0.65`, floor 0.55, clean stays 1); stored and composed citations attributed by reply key/provenance | `tests/features-14-source-reliability.test.mjs` (7) | Held-out lumo claim: reliable bell chosen 15/16 (0.9375) on vs 6/16 (0.375) off; clean factor 1 vs noisy 0.8; clean reliability 0.8333 (4 confirmations, 0 errors), noisy 0.4 (1/2); label-swap follows history not name; equal sources stay 1 | Smoothed history estimate, not ground truth; mixed/composed citations average and are approximate; source labels are arbitrary strings; tiny samples keep uncertainty; a source with no observed error is never inflated |
| 15 | Temporal knowledge | Delivered, integrated | ISO-like query dates parsed from prompt text (`parseTemporalQuery`); half-open validity intervals built from revisions/withdrawals per record; `recallAt`, `temporalClaims`, `temporalCandidate`; generator injects recalled states and applies factor 1.5 valid / 0.25 stale; short same-session gaps neutral | `tests/features-15-temporal-knowledge.test.mjs` (7) | Current + historical prompts: 24/24 (1.00) on vs 14/24 (0.5833) off; current 12/12 and historical 12/12 on, 7/12 each off; current factor 1.5, stale 0.25, historical recall 1.5; pre-history recall 0 | Timestamps only from supplied metadata; explicit ISO dates only (no tense or word-cue parsing); observations <60s apart stay same session unless queried explicitly; invalid dates fail closed; no timezone inference |
| 16 | Entity continuity | Delivered, integrated | Bounded recent-turn entity state (last 4 turns, <=12 entities, decay 0.65); distributional `contextRelation` profile; resolved referent requires top candidate >=1.5x second and gap >=0.12; explicit/absent/ambiguous cases stay unboosted; generator factor `1 + entityGain*confidence`; fixAnswer updates turn reply keys without guidance leak | `tests/features-16-entity-continuity.test.mjs` (8) | Cue `luma` after `telo`: telo chosen 10/10 (1.00) on vs 3/10 (0.30) off (vora 5/10 off); entity factor 1.2906; ambiguous `vora telo` stays unresolved with factor 1 | Recency-bounded, no pronoun/semantic coreference; resolution needs learned distributional relations and a heuristic distinctiveness margin; ambiguity distinguished from missing relation |
| 17 | Working memory | Delivered, integrated | Bounded goals (6, decay 0.65, minWeight 0.2, max age 4 turns), entities (12), unresolved items (6), resolved history (12); older-goal focus keys boosted `1 + 0.8*min(1, overlapWeight)`; recent-context overlap blocks stale activation; unresolved conflicts persist across distractors and resolve on decisive overlaps or correction; snapshot/validation restore | `tests/features-17-working-memory.test.mjs` (8) | Cue `lantern` after distractor: retained-reply chosen 8/8 (1.00) on vs 0/8 off (other reply 8/8 off); amber factor 1.8, decayed weight 0.65; recent-context blocked; unresolved survives distractors and resolves | Decay/capacity/gain heuristics; goals are recent inputs, not semantic plans; conflict records are generic input-overlap ambiguities; bounded so old context is evicted |
| 18 | Episodic memory indexing | Delivered, integrated | `LanguageModel` maintains postings for `in:`, `reply:`, `ctx:`, `bg:`, `bgctx:`, `concept:`, `src:`, `guide:`, `shape:`, `scope:`, `support:` tags; incremental append on teach, rebuild on corrections/withdrawals, lazy concept refresh only for dirty docs; generator retrieves indexed candidates before relevance scoring (linear scan when off); diagnostics expose mode, candidate/evaluated/skipped counts, reduction and postings | `tests/features-18-episodic-indexing.test.mjs` (8) | Matched choices and scored docs 6/6 on vs off; evaluated docs 2 vs 82 (reduction 0.9756); recall 1.0 for novel wording `tara glorp`, typo `carris`, context query and unseen query; phase6 median retrieval 0.3591 ms linear vs 0.0756 ms indexed (4.75x on 82-doc fixture); incremental teach adds 1 update, withdrawal removes postings | Candidate generation only: relevance scoring unchanged, so wrong/missing learned structure is still wrong; bigrams preserve typos but are not semantic embeddings; concept postings refresh lazily and can lag/scoped to touched docs until query; upfront posting memory grows with corpus (~5.4 postings/doc in fixture); latency varies by corpus and shared keys |

## Spec verification and alignment notes (01–06)

- **01**: Added candidate statistics (frequency, compression gain, distinct neighbor contexts, context
  diversity, word types, prefix/suffix/interior counts), context-aware ranking, the stem-prefix
  interpretation guard that rejects suffix-only and suffix-dominant fragments, and persisted
  `rejectedMerges` with `subwordReport()`. Evidence appears in `docs/features.phase5.json`:
  `autoMerges: 6`, sample merge frequency 7 / gain 7 / contexts 3 / interior 3, candidate sample,
  rejected merges 0 on the main fixture; the test verifies a suffix-dominant fragment is rejected
  with provenance. Limit: this guard also rejects fragments that merely compress well as suffixes
  even if another corpus would treat them as valid; no full segmentation quality metric exists.
- **02**: No representation mismatch found (PPMI + raw baseline already implemented). Exact-wording
  verification gap fixed: added a held-out partner-retrieval test with a frequent unrelated term
  (`zell` in 8 docs, cosine 0 with `kavo`, never a neighbour; partner retrieval 4/4), plus metrics
  in the study. Docs now state the distinction between frequency and similarity explicitly.
- **03**: No clustering mismatch found. Added explicit unseen-context test (`rest near dalen` /
  `we rest near mirn`: matching sense activates with both senses retained, 16/16 study hits;
  unrelated/tied contexts stay inactive). Docs now name unseen contexts explicitly.
- **04**: Implementation gap fixed for "retaining links to supporting examples and exceptions":
  each class now stores bounded `memberLinks` (`key`, `docs`, `docIds`) and `exceptions`
  (member-specific non-majority concept neighbours with doc ids); summary exposes both. Added
  explicit non-entailment/exception test: `ren solos -> ren sings softly and claps` keeps `ren`
  in the singer class (`fit(ren,luma)=1`), records `solos/claps` as exceptions, and does not
  transfer `claps` to `luma` or novel inputs. Class fit only signals membership, never private
  properties. One-seed held-out accuracy regression (15/16 vs phase 4 16/16) is reported above.
- **05**: No induction mismatch found. Exact-wording verification gap fixed: added explicit
  reversed-edge literal negative `ren hands kavo` (with `vemi passes kavo`, `luma passes kavo`,
  unknown predicate, unknown subject) to the negative-control test and study; all have 0 relation
  matches/candidates. Documented the overlap with feature 08 latent roles on the same two-predicate
  skeleton: the 05 ablation disables `latentRoles` so it isolates 05's contribution; both features
  are independently tested on their own fixtures with the other enabled.
- **06**: No binding mismatch found. Added swapped-role/novel-combination test: two repeated-reply
  variable frames (`kavo/milo bestows ren/tavi`); novel `zuki bestows nora` vs swapped
  `nora bestows zuki` produce distinct correct replies (`zuki crowns nora and nora thanks zuki` vs
  `nora crowns zuki and zuki thanks nora`) 16/16 on vs 0/16 off, with two multi-position bindings
  in diagnostics. Confirms role order is preserved, not averaged as an unordered bag.

## Per-feature details for 07–12

### 07 Hierarchical phrase discovery
Data contract: `phrases` (id, text, keys, support, docIds, level, parent, children, followers) from
repeated 2–3 token n-grams recurring on both input and reply sides; `phraseFrames` (pattern with
literal/phrase/free slots, anchors, reply layout, support, docIds); reversible `segmentPhrases`
keeps original spacing. Baseline: `phraseDiscovery: false` (token templates/reuse only). Fixture:
8 invented colored-gate/bell/key rows; held-out `sora hears the blue bell and the gold key` ->
`the blue bell rings and the gold key glints` and new position `sora carries the red gate` ->
`the red gate creaks`. On chosen/candidate 12/12 vs 0/12. Negative controls: copper key, wrong
connector, silver key give 0 phrase candidates/active. Provenance: 9 phrases, 4 frames,
`the gold key` support 4, 2 children, follower `glints` support 4/share 1, segmentation reversible.
Persistence summary equal across round trip and feature-off reload; dynamic four new examples learn
`the warm stone` at support 4. Limits: support floor, closed-fragment pruning, bounded 24 frames,
observed slot grammar only.

### 08 Latent grammatical roles
Data contract: `roleFrames` grouped by input length, reply length, mapping signature and reply
skeleton; non-mapped positions are roles: low-cardinality keys `<= max(2, sqrt(support))` are
closed anchors, wider roles open, mapped positions mapped arguments; class-conflict and role-conflict
guards. Baseline: `latentRoles: false`. Fixture: 4 invented `kavo/milo/sora/pico rilds/bants
ren/tavi/luma/nora` -> `<object> polishes the glim`; held-out `zuki rilds vemi` ->
`vemi polishes the glim`. On chosen/candidate 8/8 vs 0/8; frame support 4, docs exp_1..4, novel
positions [0,2]. Negative controls: unknown closed role, swapped roles, known object in subject
role, same key in two roles, wrong length -> 0. Provenance roles/open positions/doc ids and summary
persist; dynamic new example raises support 4->5. Limits: needs fully mapped position and at least
one non-mapped anchor/role; all-mapped groups skipped (prevents generic positional spill-over);
bounded 24 frames; no crossing dependencies or unseen structure.

### 09 Agreement and dependency induction
Data contract: `agreementFrames` grouped by input/output length, mapping and reply literal
positions; varying reply positions become literal values, a cue input position with deterministic
co-variation (purity 1) stores `valueByCue` with per-cue provenance; mapped slot plus free
intervening filler (min gap observed, longer allowed), cue-at-end; bound max gap/frames. Baseline:
`agreementInduction: false`. Fixture: 4 invented `brings ... lantern` rows with cues `borta`/`zel`
-> `warm`/`cool`; held-out unseen object `sora brings vemi with the tall lantern zel` ->
`vemi shines cool` and longer free filler `sora brings luma near the long bright lantern borta`
-> `luma shines warm`. On chosen/candidate 12/12 vs 0/12; frame support 4, doc ids exp_1..4, cue
position 7, distance 5, filler length 4, purity 1. Negative controls: unseen cue, missing cue,
swapped cue/object positions, no filler -> 0. Persistence equal; dynamic new contrast extends
`valueByCue`; diagnostics expose frame/cue/value/filler. Limits: deterministic cue-value table
needed, one cue per dependency, filler required, bounded 24 frames, multiple simultaneous cues not
yet independent.

### 10 Analogical mapping
Data contract: `analogySchemas` cluster docs by shape `inputLen|replyLen|identity mapping pairs`
and reply skeleton; source clusters >=2 docs expose per-position openness (closed when constant);
`analogies` map a stronger schema (`source.support`) onto a smaller/single-doc target cluster
(`targetSupport < sourceSupport`) using target literals at closed positions and in non-mapped reply
positions, with explicit input/reply alignments and uncertainty (`high` single-example target,
`moderate` small cluster). Baseline: `analogyMapping: false`. Fixture: 4 invented bring/raise rows
+ single warm-stone and silver-orb targets; held-out `nora passes kori the warm stone` ->
`kori guards the warm stone` and `tavi carries miri the silver orb` -> `miri polishes the silver
orb`. On chosen/candidate 12/12 vs 0/12; schema support 4, mapping pairs `2>0,3>2,4>3,5>4`, target
support 1 uncertainty high, alignments replace `brings->passes`, `bright->warm`, `cup->stone`,
`raises->guards`; second target example lowers uncertainty and grows the target cluster. Negative
controls: source/target word mixes, missing literal, wrong carrier verb -> 0 candidates/active.
Limits: stronger-source-to-weaker-target only, requires >=1 literal target anchor, no structural
recursion, positional shape only, uncertainty remains high for single target.

### 11 Multi-hop evidence aggregation
Data contract: `aggregatePaths` over bounded concept edges with first-32-doc provenance per edge;
enumerates simple paths up to maxHops 3, fanout 4, maxNodes 48, <=6 paths/key; each path carries
hop, docIds, independent flag, novelty and effective weight; noisy-OR combines independent paths,
shared-provenance discount applies, duplicate provenance gets novelty 0/effective 0, cycles are
prevented by visited-node lists. Generator uses aggregated paths when on, old single-best
`indirectPaths` when off; diagnostics `multiHopSummary` mode `aggregated` vs `single-best`.
Baseline: `multiHopAggregation: false`. Fixture: 8 invented zefs/zenns/bants/taks chain rows;
prompt `kavo pim`: indirect reuse candidate `loron glints softly` retrieved 8/8 on vs 0/8 off
with relevance >0 and provenance doc ids, `loron` independentGroups 2, weight 0.1159 > bestSingle
0.0957, shared-doc discount 0.712. Duplicate-proof test confirms one observation cannot inflate
confidence; cycles/depth tests pass. Persistence equal, feature-off reload returns `single-best`.
Limits: chosen rate 0/8 in both modes — indirect evidence retrieves the candidate but selection
still prefers direct candidates; bounded 3 hops/4 fanout/6 paths; graph is co-occurrence, not typed
semantics; shared upstream docs are only partially independent.

### 12 Contradiction detection
Data contract: `contradictions` grouped by normalized input keys; variants by normalized reply
keys; scopes by normalized context keys (global `''`); a scope with >=2 variants is a genuine
conflict; minority share `minSupport/total < 0.2` resolves it, otherwise unresolved with
uncertainty `2*minorityShare`; variant pairs in disjoint scopes become contextual exceptions.
Unresolved conflicts balance minority candidates by `min(1.8, sqrt(maxSupport/minSupport))` while
majority gets `0.85+0.35*ratio`; resolved favors majority `0.85+0.35*ratio` and downweights minority;
contextual profile uses `contextSimilarity >= 0.34`, boosts matching variant `1+0.4*match` and
downweights other-scope variant `0.55`. Generator flags `selection.conflicted`/`ambiguous`,
reports variants in pool, keeps both claims in candidate lists. Baseline:
`contradictionDetection: false`. Fixture invented amber-light/cobalt-bell claims: unresolved 2 amber
vs 1 cobalt gives cobalt 11/12 and amber 1/12 on vs amber 11/12 and cobalt 1/12 off; resolved 6 vs 1
gives amber 8/8 and retains cobalt candidate 8/8; contextual first-dawn/last-dusk picks amber after
dawn and cobalt after dusk with scope `last dusk`/`first dawn`; same scope stays genuine conflict;
matching claims and unrelated inputs are not conflicts. Provenance includes group/variant/scope
doc ids and uncertainty; round trip summary equal, toggle-off persists, new evidence reopens a
resolved conflict when minority share rises to 0.25. Limits: lexical context similarity threshold
0.34, exact normalized input matching, 20% resolution threshold and 1.8x balance cap are heuristics;
no negation/logical inference; accidental context overlap can produce false exceptions.

## Per-feature details for 13–18

### 13 Belief revision
Data contract: experience records can be withdrawn with `withdrawn`, `withdrawnAt`,
`withdrawnReason`; records stay in the store for audit and their revisions remain. Belief claims
are derived per normalized input/reply pair with status `active`, `superseded` or `retracted`,
confidence, support, event history and dependent active hypotheses. Baseline:
`beliefRevision: false`. Fixture: invented repeated `pax glows warm` claims plus a correction to
`pax dims cool`; on stale factor 0.35 and active revised factor 1.1225, off both 1. Negative
controls: unknown claims return null, equal-support contested claims stay both active with equal
confidence, missing withdrawal fails cleanly. Provenance lists active/superseded/retracted counts,
revision events and dependent links; summary is deep-equal after round trip and toggle-off reload;
withdrawn evidence keeps its revision audit and unrelated claims stay untouched. Limits: soft
score penalties, not truth maintenance; a retracted reply can still appear through other routes;
depends on exact normalized keys and cannot invent replacement knowledge.

### 14 Source reliability learning
Data contract: provenance origin strings identify sources; confirmations and errors come from
teaching and revision lineage/corrections/withdrawals, producing Laplace reliability with explicit
uncertainty, cited experience ids, confidence and factor. Baseline: `sourceReliability: false`.
Fixture: invented `oracle` source with four clean confirmations and `rumor` with one confirmation,
one corrected claim and one withdrawal; clean reliability 0.8333/factor 1, noisy reliability
0.4/factor 0.8; held-out lumo claim bell 15/16 on vs 6/16 off; swapping source names follows history.
Negative controls: equal fresh sources both factor 1, unknown reply factor 1, clean source not
inflated. Provenance includes reliability, errors, corrected and withdrawn experiences; summary
round-trips and toggle-off reload persists. Limits: smoothed estimates are not truth; composed
citations average sources approximately; label strings carry no intrinsic trust.

### 15 Temporal knowledge
Data contract: ISO-like date/time tokens are parsed from queries and stripped from content;
half-open validity intervals come from revision timestamps and withdrawal times per record, with
`recallAt(time)`, `temporalClaims`, `temporalCandidate` and `temporalSummary`. Baseline:
`temporalKnowledge: false`. Fixture: invented `kora hums at dawn` observations days apart;
current and historical prompts 24/24 on vs 14/24 off; valid factor 1.5 and stale 0.25; correction
keeps earlier state queryable; withdrawal reopens the earlier state. Negative controls: pre-history
query recalls nothing, invalid dates fail closed, unrelated claims and fresh single observations
stay neutral, tied same-time observations stay tied; sub-60-second edits stay neutral. Provenance:
interval history, record/revision ids, active flags; summary deep-equals after round trip and off
reload returns no recall. Limits: only supplied timestamps, no tense or word-cue parsing, short gaps
remain same-session, invalid timestamps excluded.

### 16 Entity continuity
Data contract: `entityState` keeps last 4 user turns (keys and reply keys), <=12 entities with
weight/mentions/lastTurn, decay 0.65; profile uses learned distributional `contextRelation` to
resolve a cue to a prior entity; resolution requires top >=1.5x second and confidence gap >=0.12;
generator factor `1 + entityGain*confidence`; fixAnswer updates the stored turn from corrected
dialogue without guidance leakage. Baseline: `entityContinuity: false`. Fixture: invented
vora/telo/luma lessons; after `telo`, cue `luma` picks `luma greets telo` 10/10 on vs 3/10 off
(vora 5/10 off); factor 1.2906 on, 1 off. Negative controls: ambiguous `vora telo` stays unresolved,
missing relation and explicit current entity stay unboosted, no prior entities neutral. Provenance:
turn/entity summary, referent doc ids and source turns; round trip and toggle persistence equal.
Limits: recency window, no pronouns or semantic coreference, requires learned co-occurrence
relations and a heuristic margin.

### 17 Working memory
Data contract: `wm` keeps bounded goals (<=6, max age 4 turns, decay 0.65, minWeight 0.2),
entities (<=12), unresolved items (<=6) and resolved history (<=12); older goals matching the
current input boost overlapping focus keys by `1 + 0.8*min(1, overlapWeight)`; immediate prior
context blocks stale activation (`recent-context-explains-input`); unresolved conflicts persist
across distractors and resolve on decisive overlap or correction. Baseline: `workingMemory: false`.
Fixture: invented lantern/river/beacon goals; cue `lantern` after distractor picks retained reply
8/8 on vs 0/8 off (other reply 8/8 off), factor 1.8. Negative controls: recent context blocked,
unrelated turns no focus, capacities enforced, decayed weight 0.65; correction resolves ambiguity
without guidance keys. Provenance includes goals/entities/unresolved/resolved summary; round trip
and toggle-off reload persist. Limits: decay and capacity heuristics; goals are recent inputs, not
semantic plans; conflict notion is generic overlap.

### 18 Episodic memory indexing
Data contract: postings map tags (`in:`, `reply:`, `ctx:`, `bg:`, `bgctx:`, `concept:`, `src:`,
`guide:`, `shape:`, `scope:`, `support:`) to experience ids with tag categories, provenance,
updates and concept dirty state; `episodicDocs` returns a candidate superset, `episodicQuery`
reports counts/reduction, and `episodesForTag` exposes provenance queries. Incremental teach adds
one update without rebuild; corrections/withdrawals rebuild; concept neighbour postings build
lazily only for dirty docs. Baseline: `episodicIndexing: false` linear scan. Fixture: invented
tara archive episodes plus 80 distinct filler docs; matched choices/scored docs 6/6 with linear
baseline, evaluated docs 2 vs 82, reduction 0.9756, recall 1.0 for novel `tara glorp`, typo
`carris`, context-scoped query and unseen `quorvax zemi`; phase6 median 0.3591 ms vs 0.0756 ms
(4.75x on that fixture). Negative controls: unseen query retrieves 0 candidates, withdrawn episode
removes from all tags, empty brain returns 0, guidance stays separate from dialogue postings.
Provenance: posting/tag counts, source labels, last query counts; summary round-trips and toggle
persists. Limits: candidate generation only, scoring unchanged; bigram fuzzy matching is not
semantic; concept postings are approximate/lazy; posting memory is upfront cost; timing depends
on corpus size and shared keys.

## Global contract checks

- **Derived state / persistence**: all 18 features are derived lazily from `ExperienceStore` +
  `Tokenizer` and rebuilt after corrections/confirmations/equivalences. `SAVE_VERSION` remains `4`;
  feature flags live in `settings.features`, are normalized on save/migration, and survive snapshot
  -> `Brain.fromSave` -> toggle-off reload. Optional persisted conversation state `entityContinuity`
  and `workingMemory` is validated on save load. Every feature test checks summary/state equality
  after a round trip; `persistence` blocks in `docs/features.phase6.json` confirm it for all 18.
  Diagnostics redaction strips all new text-bearing state (belief/dependent ids, source labels,
  temporal history, entity/WM keys and prompts, index tags) while keeping counts and modes.
- **Real learning and response path**: no feature is an isolated demo. Every one is invoked during
  `teach`/`respond` and changes candidates, scores, selection confidence, retrieval or diagnostics.
  Flags are in `src/features.js` (`FEATURE_KEYS`), all default on, toggleable via
  `Brain.setFeature(name, bool)`.
- **No hard-coding**: production `src/` has no invented fixture strings, answer tables or
  keyword/intent maps; fixtures live only in `tests/` and `scripts/features-study.mjs`.
  `tests/anti-hardcoding.test.mjs` passes 3/3.
- **Cross-feature regressions fixed with tests**: tokenizer alignment changes were kept compatible
  with older fixtures; latent roles had over-broad all-mapped and class-conflicting matches pruned
  (avoiding generic `the welcome holds neo` and wrong-class leftovers); analogical frames now skip
  all-open patterns and equal/larger target clusters, and use a smaller score boost so they do not
  hijack old templates or guidance exploration; pushed duplicate candidates merge correction
  evidence but not feature metadata that would change selection confidence; agreement base boost
  reduced and relation push order kept so template guidance choice-change tests and abstraction
  tests stay green.
- **Stress**: phase6 learning curve `0.6917 -> 0.8083 -> 0.8667 -> 0.9333 -> 1.00` (candidates
  1.00 throughout, final group A/B 1.00/1.00, 0 status turns); break attempts 13/13 pass. Full
  `docs/stress.phase6.json` matches `tests/stress.test.mjs`.
- **Tests**: `npm test` passes 207/207 at final check; targeted feature suites 01–18 all pass
  alone; anti-hardcoding 3/3. Phase 6 fixed feature 04 (back to 16/16) and feature 11 (indirect
  evidence chosen when it explains input better, 8/8 on vs 0/8 off) with regression tests.

## Honest limitations and what remains weak

- All held-out fixtures are small invented vocabularies. They show the mechanisms change behaviour
  on controlled tests, not general language understanding or open-domain intelligence.
- Features remain statistical, greedy and bounded: cosine clustering, PPMI neighbour vectors, exact
  tokens, positional skeletons and n-grams; no parser, morphology, semantic role labelling,
  coreference, negation/polarity or paraphrase robustness beyond fuzzy token similarity.
- Thresholds (support floors, 0.5/0.45 cosine, 0.34 context similarity, 0.2 conflict resolution,
  gains, caps) were tuned on invented fixtures; they are documented heuristics, not subject
  knowledge, and larger corpora will need calibration.
- Feature 04 is back to 16/16 held-out transfer via the relation distinctiveness gate; feature 11
  indirect evidence now wins 8/8 vs 0/8 off when it explains the input better. Feature 05's simple
  predicate skeleton overlaps feature 08 latent roles, so its ablation disables `latentRoles` to
  isolate its contribution.
- Features 13–18 use bounded heuristics: soft belief penalties, smoothed source estimates, explicit
  timestamp metadata only, recency-bounded entity/WM windows and approximate posting indexes;
  none performs logical inference or semantic parsing. Feature 18 timing is one small fixture, not
  a general performance guarantee; posting memory is an upfront cost.
- Feature performance cost grew with the added derived structures; no full latency/memory matrix
  across all 40 planned features exists yet. The browser UI was not changed or re-inspected in this
  phase; diagnostics fields are available to UI/helpers (and redacted by default).
- No GitHub token was available (`GITHUB_TOKEN`/`GH_TOKEN` unset), so the repository
  `cinnamongold/ProtoNeurex` could not be created/pushed; all commits remain local and upstream
  `ProtoNeuronz` was not touched.
