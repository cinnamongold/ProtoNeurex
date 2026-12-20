# Model and Learning Notes

This file describes what the brain stores, how a reply is built, and which parts
changed in the declarative-fact, polarity, comparison, category and quantity
phases. Numbers come from the offline evaluation in `docs/EVAL.md` and
`docs/eval.phase20.json`.

## What the model is

The brain is still a small, local, deterministic memory and construction model.
It is not a large language model and it has no network calls or dependencies.
It has four main parts:

1. **Experience store** (`src/experiences.js`): taught input/reply pairs, their
   guidance, revisions, corrections, withdrawals and provenance. This is the
   single owner of durable learned facts.
2. **Language model** (`src/language.js`): derived indexes over active
   experiences (keys, frames, templates, phrases, relations, roles, senses,
   calibration and the other features in `docs/FEATURES.md`). It is rebuilt
   from the store.
3. **Generator** (`src/generator.js`): gathers candidate replies from direct
   matches, fact lookup, retrieval, learned structure and composition, scores
   them, and chooses a reply.
4. **Brain orchestrator** (`src/brain.js`): command handling, teaching,
   correction, persistence, and the support check that can abstain.

## What changed in the fact phase

### 1. Typed facts are stored with the wording

`src/facts.js` extracts a small set of typed facts `(subject, relation, object)`
plus the original wording. The supported relations are:

`capital`, `color`, `material`, `shape`, `location`, `time`, `quantity`,
`duration`, `owner`, `name`, `property`, `topic`, `origin`.

The extractor uses general plain-English patterns, not test phrases. Examples:

- Statements: `the capital of peru is lima`, `peru's capital is lima`,
  `lima is the capital of peru`, `the car is red`, `the box is made of wood`.
- Taught question and answer pairs: the question supplies the subject and
  relation, and the taught reply supplies the object. For example
  `what color is the car?` taught with `red` stores `(car, color, red)`.

Statements win when the input is a statement; otherwise a question pattern is
used. Each active non-equivalence experience record may carry a `fact` field.
That keeps one owner for facts, provenance, correction history and withdrawal.
Facts therefore save inside the existing `experiences` snapshot with no new
storage format, and `BrainStorage` round trips them unchanged. Loading an older
save that has no `fact` field derives facts from the stored input/reply pairs.

### 2. Retrieval by fact, not wording

When a question arrives, `extractQuestionQueries()` gets candidate
`(subject, relation)` queries from general grammar rules and reordered-clause
patterns. `lookupFacts()` compares the subject tokens with the recorded facts
and requires the same relation. Matching uses simple singularization,
stop-word removal and a small set of relation-verb noise words. When an exact
subject token is missing, it allows bounded edit distance (1 edit for 4-6
character tokens, 2 for longer tokens, exact only for shorter tokens). An exact
known token is never rewritten, and a tie between two nearest stored tokens or
two different tied subjects aborts to abstention. A subject-head check and a
fuzzy-aware safety guard stop a modifier or another subject from matching a
different stored thing (for example a lock on a gate when only the gate was
taught).

Fact candidates are injected into the generator with origin `fact` and a high
base score. When all fact matches give the same reply, that reply is put in a
dedicated direct pool. When several facts match with different objects, they
stay separate candidates with no forced direct tier, so the existing scoring
and confidence path choose between them while keeping alternatives in details.

Fact candidates are injected into the generator with origin `fact` and a high
base score. When all fact matches give the same reply, that reply is put in a
dedicated direct pool. When several facts match with different objects, they
stay separate candidates with no forced direct tier, so the existing scoring
and confidence path choose between them while keeping alternatives in details.

### 3. Truthful abstention

For question-like input only, `Brain._questionSupport()` decides whether there
is support:

- a typed fact match for the parsed subject and relation;
- an exact taught question/answer pair.

If a question cannot be parsed into a subject and relation, if the parsed
relation has no stored fact at all, or if a parsed query has no matching fact
and no exact taught pair, the brain returns a status message:

`I do not know that yet. Please teach me.`

The message has `kind: 'status'`, `replyKind: 'unsupported-question'` and
`abstained: true`. Diagnostics record `status: 'abstained'` and the reason.
Learned-structure, nearby-pair and composition fallbacks no longer support
question-like input. Non-question dialogue keeps the old status and generation
behaviour, and a brand-new brain with no language still returns its existing
`insufficient-language` status.

### 4. Wording-held-out evaluation

`scripts/eval.mjs` now runs three fact-level split seeds (`0`, `1`, `2`) and
reports mean and spread for each condition:

- **Fact split**: 84 facts taught under all their wordings and 36 facts never
  taught. Measures unseen-fact accuracy and abstention.
- **Wording split**: all 120 facts taught in their base wording only;
  paraphrase, reordered and misspelled wordings are tested. Measures wording
  generalization apart from unseen-fact accuracy.

Both keep the majority and echo baselines. Replies are counted as correct,
abstained, or wrong, with answered counts and per-relation coverage.

## Current numbers

Corpus: 120 invented facts, 360 questions. Mean over split seeds 0, 1 and 2;
spread is max minus min. Strict normalized exact match.

### Wording held out (base wording taught for every fact)

| Test wording | Brain mean | Majority | Echo | Brain abstained | Brain wrong |
|---|---:|---:|---:|---:|---:|
| Paraphrase (120) | 120/120 (100.0% ± 0.0) | 9/120 (7.5%) | 0/120 (0.0%) | 0 | 0 |
| Reordered (60) | 57/60 (95.0% ± 0.0) | 4/60 (6.7%) | 0/60 (0.0%) | 3 | 0 |
| Misspelling (60) | 58/60 (96.7% ± 0.0) | 5/60 (8.3%) | 0/60 (0.0%) | 2 | 0 |
| All non-base (240) | 235/240 (97.9% ± 0.0) | 18/240 (7.5%) | 0/240 (0.0%) | 5 | 0 |

Base wording sanity check: 120/120 (100.0%) exact taught. All 13 relation
types that occur in the corpus came up in the wording split and all 13 were
answered at least once; overall 235/240 answered and 0 wrong.

### Unseen facts (all wordings of 36 facts held out)

| Condition | Brain mean | Majority mean | Echo |
|---|---:|---:|---:|
| All held-out questions (108) | 0/108 (0.0%); 108 abstained, 0 wrong | 2.8% (range 0.0-8.3%) | 0/108 (0.0%) |
| Paraphrase (36) | 0/36; 36 abstained, 0 wrong | 2.8% (range 0.0-8.3%) | 0/36 (0.0%) |
| Reordered (mean 17.0) | 0/17.0; 17.0 abstained (±3.0), 0 wrong | 3.5% (range 0.0-10.5%) | 0/17.0 (0.0%) |
| Misspelling (mean 19.0) | 0/19.0; 19.0 abstained (±3.0), 0 wrong | 2.0% (range 0.0-5.9%) | 0/19.0 (0.0%) |

Held-out fact questions are unsupported questions by construction. The brain
abstains on 108/108 (100.0%) in every split and gives 0 wrong answers.

## What the results mean

- Fact retrieval, not wording memorization, carries held-out wording accuracy:
  93.8% overall against a 7.5% majority baseline and a 0% echo baseline, with
  zero wrong answers in every wording condition.
- The unseen-fact split stays at 0/108 accuracy, as expected: the brain cannot
  know a fact that was never taught. It now says so on every held-out
  question instead of guessing.
- Reordered and misspelled wordings still have 4 and 11 abstentions. They use
  omitted-subject clauses, postposed patterns, or short-token typos that the
  safe matcher does not resolve. None gives a wrong answer.
- Misspellings now beat majority and echo because bounded spelling similarity
  resolves known subjects without mapping a known different subject.
- The multi-split spread is zero for wording and abstention counts; the
  held-out majority baseline varies with which answers happen to be in the
  training split.

## Negation and simple tense

When the `negativepolarity` flag is on (default on), the fact layer records a
polarity with each fact. A statement with `not`, `never` or an `n't` contraction
is parsed after removing the cue, so `the ball is not red` becomes a negative
fact about the ball's color with value `red`. Positive lookup reads only
positive facts. `Brain.teach` refuses a new fact with the same subject key,
relation and value but the opposite polarity, stores nothing, and returns a
plain conflict message that names the stored fact. The existing correction
path can change the fact and keeps revision history.

A negative question goes only to negative-fact lookup. It answers with the
matching subject when a stored negative fact supports it; otherwise it abstains
with the normal plain abstention text. A past or future question (`was`, `were`,
`did`, `will`, or habit `used to`) is rewritten to a present-state question for
lookup, and the reply is prefixed with `I only know the current state:`. It is
marked `replyKind: 'present-state-only'` and is not counted as a plain present
answer. With the flag off, all of these paths are skipped and the earlier
behaviour is restored.

The fact schema still stores one subject, one relation, one value and one
polarity. It does **not** model event times, a history of past values, or any
inference across time. It also does not model general logical negation
(quantifiers, double negation, nested clauses) or tense forms outside the
listed simple markers and question shapes.

## Safe transitive comparison

When the `transitivecomparison` flag is on (default on), a statement such as
`the box is bigger than the jar` is stored as one comparison fact with a
subject, a direction (`more` or `less`), an object and one comparison scale
(`size`, `mass`, `height`, `length`, `age`, `speed`, `strength`, `width`,
`depth`). Opposite words map to the same scale, so `bigger` and `smaller`
both use `size`, and `heavier` and `lighter` both use `mass`. `shorter` is
stored on `height` with `length` as an alternate scale so height chains and
length chains both work without mixing the two scales in one inference. No
number is stored or inferred.

A binary question such as `is the box bigger than the coin?` walks directed
`more` edges on one scale only. A forward path answers `Yes, ...`; the reverse
path answers `No, ... is not ...`. A superlative question such as
`which is the biggest of the box, the jar and the coin?` requires every
candidate to be known on the same scale and requires the winner to dominate
every other candidate through real edges. When two or more candidates tie at
the top and all of them dominate the rest through real edges, the reply says
`It is a tie between ...` instead of picking one. If candidates are
incomparable, missing or on another scale, the question abstains with normal
abstention text. Every inferred answer has a second line with the shortest
chain it used, for example
`the box is bigger than the jar, and the jar is bigger than the coin`.
`Brain.teach` refuses any comparison that would close a cycle, stores nothing,
and returns a plain conflict message that names the existing chain. A self
comparison is refused the same way. The fact and reply carry
`relation: 'comparison'` metadata for provenance. The Features panel shows
`on · N chains ready` (or `off · 0 chains ready`), where the count is the
number of ordered comparable pairs reachable across stored same-scale
comparisons. With the flag off, comparison statements fall back to the older
plain property behaviour and all comparison inference is skipped, so earlier
behaviour is restored exactly.

The honest limits: this is one relation family only (order comparisons on one
scale). There are no numbers, no arithmetic, no inference over time and no
inference that combines comparisons with other relations such as color, place,
ownership or causation. Superlative questions need all named candidates to be
connected by taught comparisons; an unconnected candidate makes the question
abstain. Opposite words and scales are a fixed curated list, not learned.

## Safe category inference

When the `categoryinference` flag is on (default on), `src/categories.js`
parses plain "is a" statements (`a robin is a bird`, `a robin is a kind of
bird`, `a bird is an animal`) as category links from member to category. It
stores each link as one fact with subject, object and normalized keys. A
member has at most one direct category unless another taught category is its
ancestor or descendant; two unrelated taught categories for the same member
are refused at teaching time. A link that would close a loop (including a self
link) is also refused at teaching time with a plain message and stores nothing.
The stored facts stay unchanged after both kinds of refusal.

An "is a" question follows member-to-category edges and answers `Yes, a robin
is an animal.` with the chain on a second line, for example
`a robin is a bird, and a bird is an animal`. `what is a robin?` gives
`A robin is a bird.` and then `Direct category: a bird. Chain: ...` to the top
category through the clear chain. A member with no path to the asked category,
an unknown member, or an unmodelled rule abstains with normal abstention text.

Category properties are stored from statements such as `birds can fly`,
`a bird has feathers`, `birds cannot swim` and member statements such as
`the penguin cannot fly`. A property question (`can a robin fly?`,
`does a robin have feathers?`) uses a member's own property first. If that own
property differs from the nearest category property, the member's own fact
wins and the reply says `The penguin has its own fact: the penguin cannot fly.`
Otherwise the nearest category along the member's clear chain that has that
property is used, and the chain line lists the category links plus the property
statement. A property is only used with the polarity that was taught: a
positive category property never answers a negative question, and a negative
category property never answers a positive question. A nearer category
property with the opposite polarity blocks an older ancestor property and the
question abstains. No property is inferred across an unclear or branching
chain.

The honest limits: there are no general rules with `all`, `every` or `most`,
no numeric or fuzzy membership scores, no multi-property chaining beyond the
single category chain shown, no guessing for unknown members or untaught
properties, and no inference across other relations or over time. The
recognized category patterns and question shapes are a fixed set, not learned.
With the flag off, category statements fall back to the older plain property
behavior and all category inference, readout and refusal checks are skipped.

## Safe quantity reasoning

When the `quantityreasoning` flag is on (default on), `src/quantities.js`
parses taught statements with a number and a unit. It stores one `quantity`
fact with the subject, the written value, the unit, one of four families
(`mass`, `length`, `volume`, `count`) and whether the amount is known. Examples
are `the box weighs 5 kg`, `the plank is 2 m long`, `the jar holds 3 litres`,
`the bag has 12 apples` and `the bottle weighs 750 g`. A word amount such as
`a few`, `many` or `several` is stored as an unknown quantity with no value;
questions about it abstain with the normal abstention text.

Value questions return the stored value with its unit, for example
`The box weighs 5 kg.` `The plank is 2 m long.` `The jar holds 3 litres.`
`The bag has 12 apples.` Same-family comparisons answer in either order, for
example `The box is heavier than the jar: 5 kg is more than 2 kg.` A
same-family difference or total shows its working in one line, for example
`The difference is 3 kg: 5 kg - 2 kg = 3 kg.` and
`The total is 7 kg: 5 kg + 2 kg = 7 kg.` A `how many more` question answers only
when both quantities are taught.

Conversion is exact and stays inside one family only. The only factors are
kg to g (1000), m to cm (100), m to km (1 km is 1000 m) and litres to ml
(1000). A conversion shows both units, for example `5 kg is 5000 g.` and
`2 m is 200 cm.` A mixed-family conversion, comparison, difference or total is
refused plainly, for example `I cannot convert mass to volume.`,
`I cannot compare mass with volume.` or `I cannot add mass and volume.`
Count items never mix with another family or with another item noun. A nearest
same-family pair is used only when the facts support it; untaught subjects and
unsupported questions abstain.

The honest limits: only the four unit families listed are modelled, and only
the factors listed are used. There is no estimation, rounding, multiplication,
percentage, averaging or inference outside the named patterns. Count is not
converted to any other unit. Amount parsing accepts written digits or explicit
unknown words, not arbitrary number words or derived measurements. With the
flag off, quantity statements and questions fall back to the earlier parser and
reply path, so earlier behaviour is restored exactly.

## Conversational learning

When the `conversationallearning` flag is on (default on), ordinary owner chat
is the main learning channel. The Brain keeps a bounded, persisted
`conversation` state in the snapshot (`src/conversational.js`). It records
words, observed plural and verb forms, statement and question skeletons, tone
(punctuation, capitalization, emoji, message count) and a small favorite-word
list. These are observed language data, not facts: language learning never
creates or changes a fact. Forms are only normalized when both the base word
and the inflected form were observed in owner messages, and only in fact-query
lookup, so unseen words are never guessed.

A plain owner statement that parses as a typed fact is stored with the same
experience/fact record a teach line uses, with provenance
`origin: 'conversation-passive'`, `priority: 'passive'`, `boost: 1`. The owner
gets a short acknowledgement composed from their own statement, styled with
the learned capitalization, punctuation and favorite words. Explicit
`teach:` lines still work and carry `priority: 'explicit'`, `boost: 3`; a line
that confirms an existing passive fact raises its support (for example 1 to
2). Corrections (`no, ...`, `actually, ...`, `correction: ...`, pronoun
forms such as `no, it is ...`) override the previous fact with the same
subject and relation: the old record is withdrawn but kept in lineage, the
new record is marked `kind: 'corrected'`, `priority: 'correction'`,
`boost: 5`, and both correction metadata and the conversation correction list
remember the change. Later passive old values (and explicit teach lines for
the old value) are refused as conflicts, so the correction stays strongest.

Unclear statements (no subject such as `is cold`, two meanings such as
`the box is red or blue`, a question inside such as `the box is red? maybe
blue`) ask one short question composed from the owner's wording and store
nothing. The pending clarification is persisted; a clear answer resolves it
once and stores the fact, an unclear answer keeps it pending and stores
nothing, and cancelling clears it.

Reply kinds stay behind the scenes as `answer`, `does-not-know`, `conflicts`,
`refused`, `clarified`, `tense-only` and `unparsed`. Each kind has its own
learned wording list. Answer and clarification text is built from learned
facts, learned chains and owner phrasing; honesty kinds (`does-not-know`,
`conflicts`, `refused`, `tense-only`, `unparsed`) use their learned wording
when taught. Until a kind has wording, messages of that kind carry
`systemNotice` with `The system doesn't know how to respond.
Double-tap to teach it`. Double-tap/fix on such a message teaches wording for
that kind only; later replies of that kind use the learned wording and keep
their honesty flags (`abstained`, `refused`, conflict metadata). No fixed
reply sentence frames remain in `src/`; `tests/no-fixed-replies.test.mjs`
guards this. With the flag off, the original response path runs unchanged and
no conversation state is updated.

Scripted conversation evidence (`tests/conversational.test.mjs`, 20 owner
turns with invented words/forms and mostly lowercase `!` tone, plus `wow`/
`neat`): before the conversation an unseen plural question (`what color are
the lorbexes?`) was understood 0/1, vocabulary 0, learned forms 0, sentence
patterns 0, question patterns 0, style learned false, reply tone/vocabulary
match 0/0 and 0/0. After it the same plural question was understood 1/1,
vocabulary 21, learned forms 6 (plural and verb), sentence patterns 6,
question patterns 2, style learned true (lowercase, `!`), and the later reply
matched the owner tone and added an owner favorite word (1/1 and 1/1).
Honest limit: this is observable morphology, pattern and style mimicry from
owner messages; it is not semantic understanding of arbitrary unknown words.

## Layered replies

When the `layeredreplies` flag is on (default on), the same owner message can
keep several learned replies and choose one from the circumstances. A bounded,
persisted `layers` state in the snapshot (`src/layers.js`) stores each layer
with the exact message text it answers and a circumstance key. The key can
use the previous turn topic, the time of day (`morning`, `afternoon`,
`evening`, `night`), the conversation stage (`first` exchange or `later`), and
a context stated in words such as `when I ask at night` or `when we talk about
the box`. A layer made without a stated context gets the circumstances of the
moment it was made plus the message text it fixes. A named fix (`when:`) adds a
layer and leaves the stored experiences and facts untouched; a teach or fix
without a named context also adds a layer and keeps older layers stored.

Resolution picks the matching layer with the most specific key (named context,
then time, topic and stage), then the newest layer with the same key. If two
different matching keys have equal specificity and disagree in wording, the
brain does not guess: it asks one short question made from the owner's own
message and returns both options in `layerTie`. Layers change wording and
reply choice only. They never create or change a fact, and a conflict,
refusal or abstention is never overridden by layer wording. Each used reply
carries `layerUsed` with its circumstance label, and `brain.layersFor(input)`
lists saved layers for the small phone-friendly Layers dialog; tapping an
older layer calls `brain.useLayer(id)` to make its wording current again.
With the flag off, the old response and replace behaviour runs exactly, no
layer is created or applied, and existing layer records stay stored but
ignored. Old saves load with clean empty layer state.

Evidence: `tests/layers.test.mjs` (9 tests, including flag readout, context
parser, two contexts for the same message, retained old layers, specificity,
tie question, reuse, persistence and fact honesty) and the 25-case `layers`
eval section (`docs/eval.phase22.json`, 25/25 correct, 0 wrong). No new fixed
reply sentence frames were added; a tie question is composed from the owner's
message.

## Honest weaknesses and next fixes

1. **Fifteen wording abstentions remain.** Four reordered forms omit the
   subject or use a postposed clause; eleven misspellings use short tokens,
   weird plurals, or a tie between two close stored words. They abstain safely.
2. **Short-token typos are conservative.** Tokens under 4 characters need an
   exact match; that prevents different short words from mapping onto each
   other but leaves the short-token misspellings unresolved.
3. **Narrow multi-fact inference only.** The fact schema has one subject, one
   relation and one object, plus polarity, comparison, category and quantity
   metadata. The only multi-fact inference is safe same-scale comparison
   chains, safe category links with nearest-category properties and four-family
   quantities. There are no general rules with `all` or `most`, no inference
   across time, no numbers outside taught quantity facts, no estimation,
   multiplication, percentages or averaging, no multi-property chaining beyond
   the shown chain, and no inference combining these with other relation types.
   Negation, simple tense, comparison, category and quantity inference cover
   only the narrow patterns described above.
4. **Wording split has zero spread.** All 120 facts are taught in that split;
   repeated runs produced the same wording counts.
5. **Small corpus and single-word answers.** Per-relation held-out counts are
   small, and most answers are one word.

The live app uses the same `Brain` code as the offline evaluation.
