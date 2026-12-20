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
node scripts/eval.mjs --out docs/eval.phase15.json
```

Phase 15 runs **three fact-level splits**, with split seeds `0`, `1` and `2`
(`--split-seeds` changes the list). `splitFacts()` hashes each fact id with
32-bit FNV-1a salted by the split seed, sorts by hash, and puts the first 30%
of **facts** in the held-out set. All question wordings of a fact stay
together, so no held-out question wording is ever taught. With 120 facts each
split has:

- **84 training facts**, 252 taught question/answer pairs
- **36 held-out facts**, 108 held-out questions (36 base, 36 paraphrase,
  mean 17.0 reordered, mean 19.0 misspelling across the three splits)

A fresh `Brain` is taught all 252 training pairs with the default feature flags.
Each question is answered from a fresh snapshot clone with empty chat and recent
outputs. The primary report (split seed `0`) keeps the phase-14 structure. The
same report also has `multiSplit`, which repeats the evaluation for every split
seed and reports the **mean, minimum, maximum and spread (max minus min)** for
each condition. The wording split uses a different `brainSeed` per run, so its
spread is also measured rather than copied from one run.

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

Every summary now carries `abstained`, `wrong`, `answered`,
`answeredRate = answered / total` and `answeredAccuracy = correct / answered`
beside accuracy. `answeredAccuracy` is `null` when no question was answered.
The wording split and the multi-split report also group results by fact
relation (`perRelation`), with `relationCoverage` showing how many relation
types came up and how many were answered.

Both splits keep the two baselines:

- **majority**: always reply with the most common normalized training answer.
  In the fact split that answer is `blue`; in the wording split it is also
  `blue`.
- **echo**: reply with the question text.

`exact taught` is a sanity check on the training questions themselves, not a
held-out score.

## Results

All numbers below are **mean over three fact-level splits (seeds 0, 1, 2);
spread is max minus min in percentage points**. `docs/eval.phase15.json` has
the per-seed rows and all aggregate values.

### Wording held out (new)

Every fact taught in base wording only; 240 other wordings tested per split.

| Test wording | Brain mean (spread) | Majority mean (spread) | Echo | Brain abstained mean (spread) | Brain wrong mean (spread) |
|---|---:|---:|---:|---:|---:|
| Paraphrase (120) | 120/120 (100.0% ± 0.0) | 9/120 (7.5% ± 0.0) | 0/120 (0.0%) | 0 (± 0) | 0 (± 0) |
| Reordered (60) | 56/60 (93.3% ± 0.0) | 4/60 (6.7% ± 0.0) | 0/60 (0.0%) | 4 (± 0) | 0 (± 0) |
| Misspelling (60) | 49/60 (81.7% ± 0.0) | 5/60 (8.3% ± 0.0) | 0/60 (0.0%) | 11 (± 0) | 0 (± 0) |
| All non-base (240) | 225/240 (93.8% ± 0.0) | 18/240 (7.5% ± 0.0) | 0/240 (0.0%) | 15 (± 0) | 0 (± 0) |

Base wording sanity check: brain 120/120 (100.0%), majority 9/120 (7.5%),
echo 0/120 (0.0%).

**The brain beats both baselines on every held-out wording condition:** all
three reworded conditions have zero wrong answers. The 15 remaining failures
are abstentions. The wording split uses all 120 facts and every wording is
scored from the fact layer, so the result is the same across split seeds.

### Held-out facts (unsupported questions)

| Condition | Brain mean (spread) | Majority mean (spread) | Echo | Brain abstained mean (spread) | Brain wrong mean (spread) |
|---|---:|---:|---:|---:|---:|
| All held-out questions (108 per split) | 0/108 (0.0% ± 0.0) | 3.0/108 (2.8% ± 8.3 pp; 0.0-8.3%) | 0/108 (0.0%) | 108 (± 0) | 0 (± 0) |
| Base questions (36) | 0/36 (0.0% ± 0.0) | 1.0/36 (2.8% ± 8.3 pp; 0.0-8.3%) | 0/36 (0.0%) | 36 (± 0) | 0 (± 0) |
| Paraphrases (36) | 0/36 (0.0% ± 0.0) | 1.0/36 (2.8% ± 8.3 pp; 0.0-8.3%) | 0/36 (0.0%) | 36 (± 0) | 0 (± 0) |
| Reordered (mean 17.0) | 0/17.0 (0.0% ± 0.0) | 3.5% ± 10.5 pp (0.0-10.5%) | 0/17.0 (0.0%) | 17.0 (± 3.0; 16-19) | 0 (± 0) |
| Misspellings (mean 19.0) | 0/19.0 (0.0% ± 0.0) | 2.0% ± 5.9 pp (0.0-5.9%) | 0/19.0 (0.0%) | 19.0 (± 3.0; 17-20) | 0 (± 0) |

Held-out fact questions have no taught fact and no matching nearby taught pair
by construction. The brain abstains on **108/108 (100.0%)** held-out questions
in every split and gives **0 wrong answers** (phase 14: 2 wrong). Fourteen
relation types occur in the corpus; the held-out splits cover nine of them
(`action`, `color`, `location`, `material`, `name`, `origin`, `property`,
`quantity`, `time`), and all nine are answered 0 times with 0 wrong answers.
`multiSplit.perRelation.heldOut` records the mean and spread of questions and
abstentions for each relation.

### Exact taught questions (sanity check)

| Condition | Brain mean (spread) | Majority mean (spread) | Echo |
|---|---:|---:|---:|
| Exact taught questions (252 per split) | 252/252 (100.0% ± 0.0) | 16.0/252 (6.3% ± 1.2 pp) | 0/252 (0.0%) |

### Per-relation coverage (primary split, wording held out)

Relation counts come from the base question's extracted fact relation. All
**13 relation types that occur in the corpus came up in the wording split, and
all 13 were answered at least once**. Overall: **225/240 answered (93.8%)**,
15 abstained, 0 wrong. The multi-split aggregate for this table is in
`multiSplit.perRelation.wording`.

| Relation | Questions | Answered | Correct | Accuracy | Abstained | Wrong |
|---|---:|---:|---:|---:|---:|---:|
| action | 4 | 4 | 4 | 100.0% | 0 | 0 |
| color | 66 | 62 | 62 | 93.9% | 4 | 0 |
| duration | 4 | 4 | 4 | 100.0% | 0 | 0 |
| location | 40 | 35 | 35 | 87.5% | 5 | 0 |
| material | 38 | 36 | 36 | 94.7% | 2 | 0 |
| name | 10 | 9 | 9 | 90.0% | 1 | 0 |
| origin | 2 | 2 | 2 | 100.0% | 0 | 0 |
| owner | 4 | 4 | 4 | 100.0% | 0 | 0 |
| property | 12 | 12 | 12 | 100.0% | 0 | 0 |
| quantity | 20 | 19 | 19 | 95.0% | 1 | 0 |
| shape | 6 | 5 | 5 | 83.3% | 1 | 0 |
| time | 32 | 31 | 31 | 96.9% | 1 | 0 |
| topic | 2 | 2 | 2 | 100.0% | 0 | 0 |
| **All** | **240** | **225** | **225** | **93.8%** | **15** | **0** |

### Held-out by answer availability

| Held-out subset (primary split) | Brain | Majority |
|---|---:|---:|
| Answer string also appears as a training answer (57 questions) | 0/57 (0.0%), 57 abstained, 0 wrong | 9/57 (15.8%) |
| Answer string never appears in training (51 questions) | 0/51 (0.0%), 51 abstained, 0 wrong | 0/51 (0.0%) |

Both subsets abstain on every question. Answer-string overlap no longer causes
guesses.

### Hedging

- 0/108 held-out questions were hedged in phase 15 (phase 14: 0).
- Multiple facts with different answers that are both taught still use the
  normal confidence path, which can hedge between those taught answers.

### Remaining wording failures (15 abstentions, 0 wrong)

There are no wrong answers in any wording split. The 15 misses are abstentions:

| Kind | Fact | Question | Why it still abstains |
|---|---|---|---|
| reordered | `garden-03` | `North of the pond, what stands there?` | The question omits the subject noun and gives only the answer direction as context. |
| reordered | `kitchen-09` | `On the board, what lies there?` | The base fact has no verb in its subject, so `lies` has no stored subject support. |
| reordered | `farm-03` | `The hens sleep in what kind of coop?` | The postposed `what kind of` clause is not in the supported pattern set. |
| reordered | `home-03` | `On the bed, what is there?` | The question omits the subject (`soft pillow`) and only gives the answer (`bed`) as context. |
| misspelling | `garden-06` | `What shape is the old wll?` | `wll` is 3 characters; short tokens use exact matching only. |
| misspelling | `kitchen-02` | `Where is the red mugg?` | `mugg` is 4 characters but the base token `mug` is 3; short-token bound is exact only. |
| misspelling | `weather-06` | `What color is the bright sunn?` | `sunn` is 4 characters but `sun` is 3; short-token bound is exact only. |
| misspelling | `weather-08` | `What color are the clouds abov the hill?` | Misspelled preposition changes the subject head; safe match refuses it. |
| misspelling | `weather-10` | `What place does the weather report nme?` | `nme` is 3 characters; the relation cue `name` is not fuzzy-corrected in this position. |
| misspelling | `farm-02` | `What color is the big brn?` | `brn` is 3 characters; short-token bound is exact only. |
| misspelling | `farm-04` | `When does the horse eat hya?` | `hya` is 3 characters; short-token bound is exact only. |
| misspelling | `school-08` | `What is the map by the dor made of?` | `dor` is 3 characters while `door` is 4; short-token bound is exact only. |
| misspelling | `home-08` | `Where is the old ky?` | `ky` is 2 characters; short-token bound is exact only. |
| misspelling | `food-04` | `What color is the bowl for the suop?` | `suop` is one edit from both stored tokens `soup` and `stop`, so the unique-match rule ties and abstains. |
| misspelling | `food-06` | `How many egggs does the cook add?` | Singularization turns `egggs` into `eggg`, so the bounded match against `egg` is outside the length rule. |

## What changed and why

Phase 14 had 94/120 paraphrases, 25/60 reordered, 5/60 misspellings, and 2
unsupported wrong answers. Phase 15 works on the generator and fact matcher,
not on corpus-specific phrases:

1. **General question grammar.** `src/facts.js` adds grammar rules for
   `what/which X does Y <verb>` inversions, passive relatives (`the X that Y
   <verb>s`, `played by`, `worn by`, `sold by`), `begin`/`start`, `name`/`call`,
   `what number of`, `how many`, `whose`, `where ... located`, copula-free
   clauses and leading reordered clauses. Relation cues such as `made of/from`,
   `called`, `about`, `owns`, `does` and `season` accept bounded cue spelling
   tolerance in fixed cue positions. The rules use grammatical roles and
   placeholders, so they work on subjects and relations outside the corpus.
2. **Bounded spelling similarity.** `lookupFacts()` resolves an exact subject
   token first. If no exact token exists, it allows an optimal-string-alignment
   distance of 1 for tokens whose shorter length is 4-6, 2 for length 7 or
   more, and 0 for shorter tokens. A token that is already an exact known
   vocabulary token is never rewritten. A tie between two nearest stored tokens
   aborts the query, and two different stored subjects that tie after fuzzy
   matching abstain. This raises misspelling from 5/60 to 49/60 with zero wrong
   answers.
3. **Strict support checks.** `_questionSupport()` now abstains when a
   question cannot be parsed into a subject and relation, when the parsed
   relation has no stored fact at all, or when a parsed query has no matching
   fact and no exact taught pair. The old learned-structure, nearby-pair and
   composition fallbacks no longer support question-like input. Both phase-14
   unsupported wrong answers are gone: the two forms now parse, find no
   matching fact for their subject, and abstain.
4. **Honest multi-split eval.** `scripts/eval.mjs` adds split seeds, salted
   FNV-1a fact splits, mean/spread aggregation for every condition, per-relation
   tables, relation coverage and abstention/answered counts beside accuracy.
   Majority and echo baselines are kept everywhere. `docs/eval.phase15.json`
   contains both the primary report and `multiSplit`.

## Honest weaknesses

1. **Fifteen wording abstentions remain.** Four reordered questions omit the
   subject or use an unsupported postposed clause. Eleven misspellings involve
   short tokens (under 4 characters) or a singularization edge case. They
   abstain safely; none gives a wrong answer.
2. **Held-out accuracy is still 0% by design.** The brain abstains on all 108
   unsupported questions. Because abstention is not scored as correct, raw
   held-out accuracy is below the majority baseline even though the wrong
   answer count is zero. These two measures are reported side by side.
3. **The wording split has zero spread across splits.** All 120 facts are
   taught in that split, and changing the split seed or neural seed did not
   change a single wording result. It is a fixed 240-question measurement, not
   an independent sample.
4. **Held-out relation coverage varies with the split seed.** Nine of the 14
   relation types appear in each held-out split, but the counts per relation
   vary (for example `time` has 9-18 questions). Wrong answers stay zero in
   every split, but per-relation held-out rates have small denominators.
5. **Single-fact, single-word scope.** The fact schema still has one subject,
   one relation and one object. There is no negation, tense, arithmetic from
   facts, or multi-fact inference.
6. **Short-token typos are intentionally conservative.** The 4-character
   boundary and exact short tokens avoid mapping different short words onto
   known subjects, at the cost of the 11 remaining misspelling abstentions.

## What to fix next

1. Support omitted-subject reordered clauses safely by requiring a unique
   predicate-and-value match, without using the value alone as a guess.
2. Add a safe lexical guard for 3-character typos and fix singularization for
   doubled-consonant plurals such as `egggs`.
3. Handle postposed `what kind of` and copula-free `what lies there` forms as
   general grammar rules.
4. Keep per-relation coverage in the primary report and add confidence
   intervals for the small per-relation held-out counts.
5. Extend the fact layer to multi-fact and negative queries while keeping the
   abstention-first support policy.
