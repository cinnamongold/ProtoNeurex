# Offline Held-Out Evaluation

## Corpus

`data/eval-corpus.json` is a plain data file with **120 invented facts and 360
question wordings**. It was written by hand for this evaluation, in simple
English, and is not from real users or any existing dataset. It includes 12
ordinary topics (garden, kitchen, town, weather, farm, school, animals, home,
food, work, travel, music), 10 facts per topic, repeated answers (for example
many things are `red`, `blue`, `six` or `wood`), unique answers (invented names
such as `Toma`, `Veln`, `Piko`, `Lora`, `Torin`, `Sela`, `Brin` and one-off values such
as `brass` and `drawer`), and question wordings in four kinds:

- 120 `base` questions
- 120 `paraphrase` questions (same fact, different wording)
- 60 `reordered` questions (same content, changed word order)
- 60 `misspelling` questions (a real typo in the question, different from the base)

Every fact has one base question, one paraphrase, and either a reordered or a
misspelled version. Every misspelling was checked to differ from its base and
every question wording is unique. The corpus is offline data; it has no network
calls, no dependencies, and no text from `cinnamongold/protoneuronz`.

The `about` field in the JSON states the same origin note. The validator in
`scripts/eval.mjs` rejects duplicate fact ids, empty answers/questions, unknown
kinds and duplicate normalized question wordings.

## Protocol

Run with:

```sh
node scripts/eval.mjs --out docs/eval.phase14.json
```

`splitFacts()` hashes each fact id with 32-bit FNV-1a, sorts by hash, and puts
the first 30% of **facts** in the held-out set. All question wordings of a fact
stay together, so no held-out question wording is ever taught. With 120 facts
this gives the **fact split**:

- **84 training facts**, 252 taught question/answer pairs
- **36 held-out facts**, 108 held-out questions (36 base, 36 paraphrase,
  19 reordered, 17 misspelling)

A fresh `Brain` is taught all 252 training pairs with the default feature flags.
Each question is answered from a fresh snapshot clone with empty chat and recent
outputs, deterministic evaluation seed 7.

### Wording split

The same script also runs a separate **wording split**. Every one of the 120
facts is taught in its `base` wording only (120 taught pairs). Then the
`paraphrase`, `reordered` and `misspelling` wordings of those same facts are
tested (240 questions). A correct paraphrase answer therefore cannot come from
memorizing the taught sentence; it must come from the fact layer. This number is
reported apart from the unseen-fact score above.

Accuracy is a strict normalized exact match after lowercasing, removing accents
and punctuation, and collapsing whitespace. A hedged reply such as `blue / red`
does not count as either answer. Each reply is also classified as:

- **correct**: normalized reply equals the expected answer;
- **abstained**: status message `I do not know that yet. Please teach me.`
  (`kind: 'status'`, `replyKind: 'unsupported-question'`, `abstained: true`);
- **wrong**: any other non-matching reply, including a hedge.

Both splits keep the two baselines:

- **majority**: always reply with the most common normalized training answer.
  In the fact split that answer is `blue`; in the wording split it is also
  `blue`.
- **echo**: reply with the question text.

`exact taught` is a sanity check on the training questions themselves, not a
held-out score.

## Results

### Wording held out (new)

Every fact taught in base wording only; 240 other wordings tested.

| Test wording | Brain | Majority (`blue`) | Echo | Brain abstained | Brain wrong |
|---|---:|---:|---:|---:|---:|
| Paraphrase (120) | 94/120 (78.3%) | 9/120 (7.5%) | 0/120 (0.0%) | 26 | 0 |
| Reordered (60) | 25/60 (41.7%) | 4/60 (6.7%) | 0/60 (0.0%) | 32 | 3 |
| Misspelling (60) | 5/60 (8.3%) | 5/60 (8.3%) | 0/60 (0.0%) | 54 | 1 |
| All non-base (240) | 124/240 (51.7%) | 18/240 (7.5%) | 0/240 (0.0%) | 112 | 4 |

Base wording sanity check: brain 120/120 (100.0%), majority 9/120 (7.5%),
echo 0/120 (0.0%).

**The brain beats both baselines on held-out paraphrases of taught facts:**
78.3% vs 7.5% majority and 0.0% echo. It gives zero wrong answers on
paraphrases; the 26 failures are abstentions. It also beats both baselines on
reordered wordings. On misspellings it ties majority and beats echo.

### Held-out facts (unsupported questions)

| Condition | Brain | Majority (`blue`) | Echo | Brain abstained | Brain wrong |
|---|---:|---:|---:|---:|---:|
| All held-out questions (108) | 0/108 (0.0%) | 9/108 (8.3%) | 0/108 (0.0%) | 106 | 2 |
| Base questions (36) | 0/36 (0.0%) | 3/36 (8.3%) | 0/36 (0.0%) | 35 | 1 |
| Paraphrases (36) | 0/36 (0.0%) | 3/36 (8.3%) | 0/36 (0.0%) | 36 | 0 |
| Reordered questions (19) | 0/19 (0.0%) | 2/19 (10.5%) | 0/19 (0.0%) | 18 | 1 |
| Misspellings (17) | 0/17 (0.0%) | 1/17 (5.9%) | 0/17 (0.0%) | 17 | 0 |

Held-out fact questions have no taught fact and no matching nearby taught pair
by construction. The brain abstains on **106/108 (98.1%)** and gives a wrong
answer on **2/108 (1.9%)**. The 36 held-out paraphrases are all abstentions.

### Exact taught questions (sanity check)

| Condition | Brain | Majority | Echo |
|---|---:|---:|---:|
| Exact taught questions | 252/252 (100.0%) | 18/252 (7.1%) | 0/252 (0.0%) |

### Held-out by answer availability

| Held-out subset | Brain | Majority |
|---|---:|---:|
| Answer string also appears as a training answer (57 questions) | 0/57 (0.0%), 56 abstained, 1 wrong | 9/57 (15.8%) |
| Answer string never appears in training (51 questions) | 0/51 (0.0%), 50 abstained, 1 wrong | 0/51 (0.0%) |

Answer-string overlap no longer causes guesses. Both subsets abstain on almost
all questions; the two wrong answers are the same two unsupported failures
listed below.

### Hedging

- 0/108 held-out questions were hedged in phase 14 (phase 13 had 32 hedges).
  Almost all unsupported questions now abstain instead of listing alternatives.
- Multiple facts with different answers that are both taught still use the
  normal confidence path, which can hedge between those taught answers.

### Remaining unsupported failures (2 wrong)

| Fact | Question | Reply | Wanted |
|---|---|---|---|
| `music-09` | `The drummer plays a box made of what?` | `paper` | `wood` |
| `food-01` | `What does the market sell fresh?` | `market` | `fish` |

Both are unparsed question forms that still found a weak structural or wording
candidate. They are the reason the wrong-answer rate is 1.9% rather than zero.

### Wording-split wrong answers (4)

Three are reordered forms that produced a hedge between two taught answers or
used a weak candidate (`Glass, what is the oven door made of?`,
`At noon, who starts work?`, `The drummer plays a box made of what?`). One is
a misspelled question form (`What place does the weather report nme?`) that
hedged. The paraphrase column has no wrong answers.

## What changed and why

Phase 13 showed that memorizing question/answer strings does not generalize:
held-out facts scored 6/108 (5.6%) and held-out paraphrases 2/36 (5.6%), below
the majority baseline, and the brain usually guessed instead of abstaining.

Phase 14 adds a declarative fact layer in `src/facts.js` and integrates it:

1. **Facts are stored, not just wording.** `ExperienceStore.teach()` extracts a
   typed fact `(subject, relation, object)` from a statement or a taught
   question/answer pair and stores it on the experience record. It is saved in
   `snapshot()` inside `experiences`, validated on load, survives
   `BrainStorage`, and is derived for old saves without a `fact` field.
2. **Retrieval looks up facts.** `Brain` rebuilds a fact index and extracts
   `(subject, relation)` queries from new questions. Matching facts become
   generator candidates. For the wording split, this raises paraphrase accuracy
   from 5.6% (phase 13 fact split) to **78.3%**, with zero wrong paraphrase
   answers. Multiple matching facts stay separate and use the existing
   confidence path.
3. **Abstention replaces guessing.** For question-like input with no fact, no
   exact taught pair, no learned construction, and no nearby pair with matching
   subject, the brain replies
   `I do not know that yet. Please teach me.` instead of a guess or a hedge.
   Unsupported-question wrong answers drop from 102/108 (94.4%) in phase 13 to
   **2/108 (1.9%)**, and abstention rises from 0 to 106/108 (98.1%).
4. **Safety filter on fact subjects.** A fact match is dropped if the asked
   subject contains an unknown word, and a nearby taught pair counts only when
   its recorded subject covers the asked subject. This prevents answers about a
   different thing that shares a word (for example a lock on a gate when only
   the gate was taught).
5. **The eval measures wording separately.** `scripts/eval.mjs` now reports the
   wording split and correct/abstained/wrong counts alongside the fact split,
   keeping majority and echo baselines.

## Honest weaknesses

1. **Question pattern coverage.** The paraphrase score is 94/120, not 120/120.
   The 26 paraphrase abstentions are mostly wordings the query patterns do not
   recognize yet (for example `begin` vs `start`, passive relatives, and
   `what number of ...` forms).
2. **Misspelled subjects abstain.** Wording misspellings score only 5/60 and
   tie majority because subject matching is token-exact after simple
   singularization. Safe, but low coverage.
3. **Two unsupported questions still got a wrong answer.** Both are unparsed
   question forms (`made of what?`, `What does the market sell fresh?`).
4. **A wording miss still loses to majority if it answers.** On held-out facts
   the brain still has 0% accuracy; abstention is not a correct answer, so the
   fact-split accuracy table stays below majority even though wrong answers are
   near zero. The two scores measure different things and are reported apart.
5. **Small single-split result.** 108 held-out fact questions and 240 wording
   questions from one deterministic split and one seed. Answers are mostly
   single words.
6. **No negation, tense or multi-fact inference.** The fact schema has one
   subject, one relation and one object. It does not combine facts or model
   negation.

## What to fix next

1. Add general question patterns for remaining paraphrase forms
   (`begin`/`start`, passive `played by`, `what number of`), with no hardcoded
   corpus phrases. Target the 26 remaining paraphrase abstentions.
2. Add bounded spelling similarity for subject tokens so a typo in a known
   subject still finds the fact. This should raise wording misspelling coverage
   without opening wrong-subject matches.
3. Tighten support for question-like forms the query parser does not cover, to
   remove the last two unsupported wrong answers.
4. Add a per-relation correctness breakdown and a second seed so the report
   shows which relations are weak.
5. Keep an abstention-aware summary beside raw accuracy: correct, abstained,
   wrong, and coverage among answered questions.
