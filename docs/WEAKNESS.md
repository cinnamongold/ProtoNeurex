# Weakness hunt

Probe run: **91 probes**, **91 passed**, **0 failed** (seed 20261221).
Each probe teaches generated facts to a fresh or reloaded brain, computes what a careful person should expect from those facts, and checks meaning (values, units, markers, certainty, refusals and abstentions), never a fixed sentence.

## Fixed while probing

- **facts:explicit-change-keeps-old-value-and-stale-reply** (wrong-answer, 3 probes before the fix: `change-color-explicit`, `change-material-explicit`, `reload-change`). An explicit teaching of a new value for a single-valued fact kept the old value as a second active fact, and the reply was stale or hedged. Now the old store record is withdrawn as audit evidence and only the new value contributes facts and replies. Those three probes and the reload probe stay in the harness and pass.
- **comparisons:natural-or-question** (missed-answer, 1 probe before the fix: `comparison-natural-or`). A two-way question like "which is heavier, X or Y?" abstained although the comparison chain was known. The comparison parser now reads this form as a binary comparison. The probe stays in the harness and passes.
- **language:reworded-recall-unmatched** (missed-answer, 2 probes before the fix: `recall-reword-tell`, `recall-reword-give`). Reworded recall now matches learned question/answer pairs by the same content words in any order, with light spelling tolerance and a polite request word ignored. No token match or a near tie still abstains. Both probes stay and pass.
- **facts:yes-no-color-question** (missed-answer, 1 probe before the fix: `fact-color-yes-no`). Yes/no questions about a known single-valued fact now answer with the stored fact statement. When the asked value differs, the reply gives the known different value. Unknown subjects still abstain. The probe stays and passes.
- **facts:action-question-missing** (missed-answer, 1 probe before the fix: `fact-action`). Action statements such as "the cat carries a lantern" now become action facts with their verb. "What does the cat carry?" reaches the object, and a different verb still abstains. The probe stays and passes.
- **facts:location-is-in-not-location** (missed-answer, 1 probe before the fix: `fact-location-is-in`). "The book is in the drawer" now becomes a location fact, so "where is the book?" answers. Color and material statements with "is" keep their own relations. The probe stays and passes.
- **long-input:filler-hides-question** (missed-answer, 1 probe before the fix: `long-filler-before-question`). A question opener inside a long friendly message is found and answered, and the filler does not become a fact. The probe stays and passes.
- **quantities:total-answer** (missed-answer, 1 probe before the fix: `quantity-total-count`). "How many apples are in X and Y?" now reaches the existing count-total reasoning instead of the single-subject value path. The probe stays and passes.
- **quantifiers:all-property-chain** (missed-answer, 1 probe before the fix: `quantifier-all-property`). An all rule now chains through a plain class property, and category member links join the class path. Some and most still never become all, conflicting class properties are refused, and a member exception stays in charge. The probe stays and passes.

## Top remaining weakness

No probe failure remains in this harness. That means all watched cases pass; it does not prove the system handles every question. See `docs/ROUTES.md` for where answers come from.

## Neural engine alone (phase 33 baseline)

With the candidate engine as the only decider, it answered 242/252 exact-taught questions (10 wrong) and 121/240 held-out wording questions (119 wrong), and only 6/108 held-out facts. Across 83 engine-decided probe rows, it got 11 right, abstained 9 times and was wrong 63 times.
Raw engine top-choice guessing is therefore not safe enough to replace direct recall or fact lookup. The recall-only gate lets the engine answer first only when its top candidate is a direct recall candidate, score >= 7.9 and margin ratio >= 0.24 (calibrated on the training split only, never held-out). Spaced neural reviews (after 12 and 36 further teachings) improved engine-only held-out wording from 121/240 to 126/240.

## Ranked failures

| Rank | Kind | Cause | Probes broken | Severity | Fixable now? |
|---:|---|---|---:|---|---|
| — | — | No probe failure remains in this harness | 0 | — | — |

Name each cause once even when it breaks several probes. A higher severity always outranks a larger count of milder failures.

## Probe counts by path

| Path | Probes | Failed |
|---|---:|---:|
| recall | 5 | 0 |
| reload | 6 | 0 |
| facts | 9 | 0 |
| fact-change | 4 | 0 |
| corrections | 2 | 0 |
| negation | 3 | 0 |
| tense | 2 | 0 |
| comparison | 6 | 0 |
| category | 4 | 0 |
| quantities | 10 | 0 |
| percent | 7 | 0 |
| quantifiers | 7 | 0 |
| estimates | 10 | 0 |
| layers | 3 | 0 |
| conversational | 3 | 0 |
| unlearned | 2 | 0 |
| nonsense | 1 | 0 |
| long-input | 3 | 0 |
| empty-input | 2 | 0 |
| repeat | 2 | 0 |

## Failure details

No probe failed.

## Where replies came from

Counts of probe replies by responsible module or route:

- facts.js: 23 (25%)
- quantities.js: 10 (11%)
- estimates.js: 9 (10%)
- brain.js: 8 (9%)
- brain.js / language.js: 7 (8%)
- generator.js / language.js: 6 (7%)
- comparisons.js: 6 (7%)
- percent.js: 6 (7%)
- categories.js: 5 (5%)
- layers.js: 5 (5%)
- quantifiers.js: 5 (5%)
- conversational.js: 1 (1%)

