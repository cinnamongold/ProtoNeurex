# Model and Learning Notes

This file describes what the brain stores, how a reply is built, and which parts
changed in the declarative-fact phase. Numbers come from the offline evaluation
in `docs/EVAL.md` and `docs/eval.phase14.json`.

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
`(subject, relation)` queries from plain-English question patterns.
`lookupFacts()` then compares the subject content tokens with the recorded
facts and requires the same relation. Matching is token-based and
morphology-light (simple singularization, stop-word removal), so a new
sentence wording for the same subject and relation finds the same fact.

`Brain._filterFactMatches()` is a safety guard: if the asked subject adds a
word the brain has never learned, the fact match is dropped. That word may name
a different thing (for example a lock on a gate when only the gate was taught).
It is better to abstain than to answer about the wrong subject.

Fact candidates are injected into the generator with origin `fact` and a high
base score. When all fact matches give the same reply, that reply is put in a
dedicated direct pool. When several facts match with different objects, they
stay separate candidates with no forced direct tier, so the existing scoring
and confidence path choose or hedge between them.

### 3. Truthful abstention

For question-like input only, `Brain._questionSupport()` decides whether there
is support:

- a typed fact match;
- an exact taught question;
- a learned construction for an unparsed question (template, frame, relation,
  role, agreement, analogy, phrase frame, correction rule, composition);
- a nearby taught pair whose recorded subject matches the asked subject.

If none holds, the brain returns a status message:

`I do not know that yet. Please teach me.`

The message has `kind: 'status'`, `replyKind: 'unsupported-question'` and
`abstained: true`. Diagnostics record `status: 'abstained'` and the reason.
Non-question dialogue keeps the old status and generation behaviour, and a
brand-new brain with no language still returns its existing
`insufficient-language` status.

### 4. Wording-held-out evaluation

`scripts/eval.mjs` now runs two separate evaluations:

- **Fact split** (from phase 13): 84 facts taught under all their wordings and
  36 facts never taught. Measures unseen-fact accuracy and abstention.
- **Wording split** (new): all 120 facts taught in their base wording only;
  paraphrase, reordered and misspelled wordings are tested. Measures wording
  generalization apart from unseen-fact accuracy.

Both keep the majority and echo baselines. Replies are also counted as correct,
abstained, or wrong.

## Current numbers

Corpus: 120 invented facts, 360 questions. Deterministic seed; strict
normalized exact match.

### Wording held out (base wording taught for every fact)

| Test wording | Brain | Majority | Echo | Brain abstained | Brain wrong |
|---|---:|---:|---:|---:|---:|
| Paraphrase (120) | 94/120 (78.3%) | 9/120 (7.5%) | 0/120 (0.0%) | 26 | 0 |
| Reordered (60) | 25/60 (41.7%) | 4/60 (6.7%) | 0/60 (0.0%) | 32 | 3 |
| Misspelling (60) | 5/60 (8.3%) | 5/60 (8.3%) | 0/60 (0.0%) | 54 | 1 |
| All non-base (240) | 124/240 (51.7%) | 18/240 (7.5%) | 0/240 (0.0%) | 112 | 4 |

Base wording sanity check: 120/120 (100.0%) exact taught.

### Unseen facts (all wordings of 36 facts held out)

| Condition | Brain | Majority (`blue`) | Echo |
|---|---:|---:|---:|
| All held-out questions (108) | 0/108 (0.0%); 106 abstained, 2 wrong | 9/108 (8.3%) | 0/108 (0.0%) |
| Paraphrase (36) | 0/36; 36 abstained, 0 wrong | 3/36 (8.3%) | 0/36 (0.0%) |
| Reordered (19) | 0/19; 18 abstained, 1 wrong | 2/19 (10.5%) | 0/19 (0.0%) |
| Misspelling (17) | 0/17; 17 abstained, 0 wrong | 1/17 (5.9%) | 0/17 (0.0%) |

Held-out fact questions are unsupported questions by construction. The brain
abstains on 106/108 (98.1%) and gives a wrong answer on 2/108 (1.9%). For the
36 held-out paraphrases it abstains on all 36.

## What the results mean

- The wording split shows that fact retrieval, not wording memorization, now
  carries paraphrase accuracy: 94/120 (78.3%) against a 7.5% majority baseline
  and a 0% echo baseline, with zero wrong paraphrase answers.
- The unseen-fact split stays at 0/108 accuracy, as expected: the brain cannot
  know a fact that was never taught. It now mostly says so instead of guessing.
- Reordered and misspelled wordings are weaker than paraphrases. They often use
  question forms the query extractor does not yet recognize, or a misspelled
  subject that does not exactly match a recorded subject, so the brain abstains.
  This is safe but lowers coverage.
- Wording misspellings tie the majority baseline because most are abstentions.
  Paraphrases are the target metric and clearly beat both baselines.

## Honest weaknesses and next fixes

1. **Question pattern coverage.** 19 of 120 paraphrase wordings still miss the
   fact parser and abstain. Add general patterns for more verb and clause forms
   (`begin`/`start`, passive relatives, `what number of ...`).
2. **Subject matching is token exact after singularization.** Small typos in a
   known subject prevent fact lookup. Add bounded spelling similarity for
   subject tokens.
3. **Two unsupported questions were still answered.** Both came from weak
   wording or unparsed-question paths that bypassed the parsed-subject check.
   Tighten support for unparsed question forms.
4. **Case and negation are not modelled.** A negated statement or a question
   asking what something is *not* is not represented in the fact schema.
5. **Single seed and small corpus.** One deterministic split and mostly
   single-word answers. Longer answers and multiple seeds would make the
   result more robust.

The live app uses the same `Brain` code as the offline evaluation.
