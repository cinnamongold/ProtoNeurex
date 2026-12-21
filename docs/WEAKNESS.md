# Weakness hunt

Probe run: **91 probes**, **83 passed**, **8 failed** (seed 20261221).
Each probe teaches generated facts to a fresh or reloaded brain, computes what a careful person should expect from those facts, and checks meaning (values, units, markers, certainty, refusals and abstentions), never a fixed sentence.

## Fixed while probing

- **facts:explicit-change-keeps-old-value-and-stale-reply** (wrong-answer, 3 probes before the fix: `change-color-explicit`, `change-material-explicit`, `reload-change`). An explicit teaching of a new value for a single-valued fact kept the old value as a second active fact, and the reply was stale or hedged. Now the old store record is withdrawn as audit evidence and only the new value contributes facts and replies. Those three probes and the reload probe stay in the harness and pass.
- **comparisons:natural-or-question** (missed-answer, 1 probe before the fix: `comparison-natural-or`). A two-way question like "which is heavier, X or Y?" abstained although the comparison chain was known. The comparison parser now reads this form as a binary comparison. The probe stays in the harness and passes.

## Top remaining weakness

**language:reworded-recall-unmatched** (missed-answer, 2 probes: recall-reword-give, recall-reword-tell). Recall is matched by wording overlap, so a paraphrase with no shared content words does not reach the taught reply. Fixing it needs a broader matching change, not a local patch; it is deliberately left for the next piece.

No broader structural weakness (for example the neural part doing little real work) is claimed here beyond what the probes measured. Reply-route counts: facts.js 18, brain.js / language.js 16, quantities.js 9.

## Ranked failures

| Rank | Kind | Cause | Probes broken | Severity | Fixable now? |
|---:|---|---|---:|---|---|
| 1 | missed-answer | `language:reworded-recall-unmatched` | 2 | missed-answer | Needs a bigger change: recall matching is by shared wording |
| 2 | missed-answer | `facts:action-question-missing` | 1 | missed-answer | No: adds a new question parser |
| 3 | missed-answer | `facts:location-is-in-not-location` | 1 | missed-answer | No: changes fact regex order across many relations |
| 4 | missed-answer | `facts:yes-no-color-question` | 1 | missed-answer | No: adds a yes/no fact query path |
| 5 | missed-answer | `long-input:filler-hides-question` | 1 | missed-answer | No: question extraction from long input |
| 6 | missed-answer | `quantifiers:all-property-chain` | 1 | missed-answer | No: quantifier and category facts are stored separately |
| 7 | missed-answer | `quantities:total-answer` | 1 | missed-answer | Small parser addition possible; left for a later piece |

Name each cause once even when it breaks several probes. A higher severity always outranks a larger count of milder failures.

## Probe counts by path

| Path | Probes | Failed |
|---|---:|---:|
| recall | 5 | 2 |
| reload | 6 | 0 |
| facts | 9 | 3 |
| fact-change | 4 | 0 |
| corrections | 2 | 0 |
| negation | 3 | 0 |
| tense | 2 | 0 |
| comparison | 6 | 0 |
| category | 4 | 0 |
| quantities | 10 | 1 |
| percent | 7 | 0 |
| quantifiers | 7 | 1 |
| estimates | 10 | 0 |
| layers | 3 | 0 |
| conversational | 3 | 0 |
| unlearned | 2 | 0 |
| nonsense | 1 | 0 |
| long-input | 3 | 1 |
| empty-input | 2 | 0 |
| repeat | 2 | 0 |

## Failure details

- **recall-reword-tell** (`recall`, missed-answer, brain.js / language.js, reply kind `unsupported-question`)
  - Input: `tell me the word for rulo?`
  - Brain said: `The system doesn't know how to respond. Double-tap to teach it`
  - Expected: blue square
  - Why: did not recall the taught pair
- **recall-reword-give** (`recall`, missed-answer, brain.js / language.js, reply kind `unsupported-question`)
  - Input: `what is the word for pimo?`
  - Brain said: `The system doesn't know how to respond. Double-tap to teach it`
  - Expected: amber oval
  - Why: did not recall the taught pair
- **fact-action** (`facts`, missed-answer, brain.js / language.js, reply kind `unsupported-question`)
  - Input: `what does the rulo carry?`
  - Brain said: `The system doesn't know how to respond. Double-tap to teach it`
  - Expected: lantern
  - Why: abstained although the learned fact supports lantern
- **fact-location-is-in** (`facts`, missed-answer, brain.js / language.js, reply kind `unsupported-question`)
  - Input: `where is the toben?`
  - Brain said: `The system doesn't know how to respond. Double-tap to teach it`
  - Expected: garden
  - Why: abstained although the learned fact supports garden
- **fact-color-yes-no** (`facts`, missed-answer, brain.js / language.js, reply kind `unsupported-question`)
  - Input: `is the miri blue?`
  - Brain said: `The system doesn't know how to respond. Double-tap to teach it`
  - Expected: blue
  - Why: abstained although the learned fact supports blue
- **quantity-total-count** (`quantities`, missed-answer, brain.js / language.js, reply kind `unsupported-question`)
  - Input: `how many apples are in the rulo and the pimo?`
  - Brain said: `The system doesn't know how to respond. Double-tap to teach it`
  - Expected: 9 apples
  - Why: abstained although the arithmetic is known
- **quantifier-all-property** (`quantifiers`, missed-answer, brain.js / language.js, reply kind `unsupported-question`)
  - Input: `can a drali fly?`
  - Brain said: `The system doesn't know how to respond. Double-tap to teach it`
  - Expected: a chain or answer that an drali can fly
  - Why: abstained although the rule supports the answer
- **long-filler-before-question** (`long-input`, missed-answer, brain.js / language.js, reply kind `unsupported-question`)
  - Input: `please tell me again with care please tell me again with car ... what color is the drali?`
  - Brain said: `The system doesn't know how to respond. Double-tap to teach it`
  - Expected: blue
  - Why: abstained although the learned fact supports blue

## Where replies came from

Counts of probe replies by responsible module or route:

- facts.js: 18 (20%)
- brain.js / language.js: 16 (18%)
- quantities.js: 9 (10%)
- estimates.js: 9 (10%)
- brain.js: 8 (9%)
- comparisons.js: 6 (7%)
- percent.js: 6 (7%)
- categories.js: 5 (5%)
- layers.js: 5 (5%)
- generator.js / language.js: 4 (4%)
- quantifiers.js: 4 (4%)
- conversational.js: 1 (1%)

