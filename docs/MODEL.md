# Model and Learning Notes

This file describes what the brain stores, how a reply is built, and which parts
changed in the declarative-fact and polarity phases. Numbers come from the
offline evaluation in `docs/EVAL.md` and `docs/eval.phase17.json`.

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
and confidence path choose or hedge between them.

Fact candidates are injected into the generator with origin `fact` and a high
base score. When all fact matches give the same reply, that reply is put in a
dedicated direct pool. When several facts match with different objects, they
stay separate candidates with no forced direct tier, so the existing scoring
and confidence path choose or hedge between them.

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
| Reordered (60) | 56/60 (93.3% ± 0.0) | 4/60 (6.7%) | 0/60 (0.0%) | 4 | 0 |
| Misspelling (60) | 49/60 (81.7% ± 0.0) | 5/60 (8.3%) | 0/60 (0.0%) | 11 | 0 |
| All non-base (240) | 225/240 (93.8% ± 0.0) | 18/240 (7.5%) | 0/240 (0.0%) | 15 | 0 |

Base wording sanity check: 120/120 (100.0%) exact taught. All 13 relation
types that occur in the corpus came up in the wording split and all 13 were
answered at least once; overall 225/240 answered and 0 wrong.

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

## Honest weaknesses and next fixes

1. **Fifteen wording abstentions remain.** Four reordered forms omit the
   subject or use a postposed clause; eleven misspellings use short tokens,
   weird plurals, or a tie between two close stored words. They abstain safely.
2. **Short-token typos are conservative.** Tokens under 4 characters need an
   exact match; that prevents different short words from mapping onto each
   other but leaves the short-token misspellings unresolved.
3. **No multi-fact inference or event times.** The fact schema still has one
   subject, one relation and one object, plus a narrow polarity flag. It has no
   event times, no inference across time and no combining of facts. Negation
   and simple tense cover only the narrow patterns described above.
4. **Wording split has zero spread.** All 120 facts are taught in that split;
   repeated runs produced the same wording counts.
5. **Small corpus and single-word answers.** Per-relation held-out counts are
   small, and most answers are one word.

The live app uses the same `Brain` code as the offline evaluation.
