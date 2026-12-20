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
node scripts/eval.mjs --out docs/eval.phase13.json
```

`splitFacts()` hashes each fact id with 32-bit FNV-1a, sorts by hash, and puts
the first 30% of **facts** in the held-out set. All question wordings of a fact
stay together, so no held-out question wording is ever taught. With 120 facts
this gives:

- **84 training facts**, 252 taught question/answer pairs
- **36 held-out facts**, 108 held-out questions (36 base, 36 paraphrase,
  19 reordered, 17 misspelling)

A fresh `Brain` is taught all 252 training pairs with the default feature flags.
Each held-out question is answered from a fresh snapshot clone with empty chat
and recent outputs, deterministic evaluation seed 7. Accuracy is a strict
normalized exact match after lowercasing, removing accents and punctuation, and
collapsing whitespace. A hedged reply such as `blue / red` does not count as
either answer. The same split supplies both baselines:

- **majority**: always reply with the most common normalized training answer.
  In this split that answer is `blue`.
- **echo**: reply with the question text.

`exact taught` is a sanity check on the training questions themselves, not a
held-out score.

## Results

### Held-out facts

| Condition | Brain | Majority (`blue`) | Echo |
|---|---:|---:|---:|
| All held-out questions | 6/108 (5.6%) | 9/108 (8.3%) | 0/108 (0.0%) |
| Base questions | 2/36 (5.6%) | 3/36 (8.3%) | 0/36 (0.0%) |
| Paraphrases | 2/36 (5.6%) | 3/36 (8.3%) | 0/36 (0.0%) |
| Reordered questions | 1/19 (5.3%) | 2/19 (10.5%) | 0/19 (0.0%) |
| Misspellings | 1/17 (5.9%) | 1/17 (5.9%) | 0/17 (0.0%) |

**The brain does not beat both baselines on held-out paraphrases.** It beats
the echo baseline (5.6% vs 0.0%) but loses to the majority baseline (5.6% vs
8.3%). On held-out overall it also loses to majority. On misspellings it ties
majority, and it beats echo everywhere.

### Exact taught questions (sanity check)

| Condition | Brain | Majority | Echo |
|---|---:|---:|---:|
| Exact taught questions | 252/252 (100.0%) | 18/252 (7.1%) | 0/252 (0.0%) |

The brain reproduces every taught question/answer pair exactly. That confirms
teaching, storage, retrieval and answer selection work for learned pairs on the
larger set, but it is memorization of taught wording, not held-out learning.

### Held-out by answer availability

| Held-out subset | Brain | Majority |
|---|---:|---:|
| Answer string also appears as a training answer (57 questions) | 6/57 (10.5%) | 9/57 (15.8%) |
| Answer string never appears in training (51 questions) | 0/51 (0.0%) | 0/51 (0.0%) |

Shared-answer string overlap did not help the brain beat majority. The six
brain hits are consistent with question-wording neighbours rather than use of a
shared answer: for example `stone` for `home-02` appears in other taught
`made of` answers, `red` for `music-01` appears in taught color questions, and
`night`/`green` for `animals-04`/`animals-03` appear in taught time/color
questions. All correct brain answers happened on the 76 unhedged replies; none
of the 32 hedged replies was fully correct.

### Hedging

- 32/108 held-out questions were answered with a hedged pair (`a / b`), 0 of
  those matched the expected answer.
- 76/108 were unhedged single answers, 6 of those matched.
- For 102/108 held-out questions the brain gave a wrong answer; most were
  stated without hedging.

## What changed and why

**No changes were made to `src/`.** The evaluation exposed no crash and no
clear general code defect on taught data: exact taught accuracy is 100%. The
held-out misses are facts that were never taught. The brain retrieves taught
questions that share words or question frames (`made of`, `where is`, `what
color`, `what time`) and reuses their answers. Examples from the run:

- `What is the desk lamp made of?` -> `stone` (wanted `brass`); `stone` comes
  from taught material questions.
- `Where is the old key?` -> `cupboard / old bridge` (wanted `drawer`);
  `cupboard` and `old bridge` come from taught `where is` answers.
- `What color is the front door?` -> `red` (wanted `blue`); `red` is common in
  taught color questions.
- `How many strings does the guitar have?` -> `twelve` (wanted `six`); `twelve`
  is a taught quantity answer.

Tuning retrieval, thresholds or feature weights against these fixed held-out
facts would be fitting the test set, so it was not done. The honest conclusion
is that this brain learns taught question/answer pairs on a larger corpus, but
does not yet generalize to held-out facts, and it usually does not abstain when
the supporting fact is absent.

## Honest weaknesses

1. **No fact-level generalization.** Teaching only question/answer pairs gives
   the brain no way to know a fact whose answer was never taught. A held-out
   fact is unseen vocabulary attached to an unseen answer.
2. **Nearest-neighbour answers look confident.** Function words and shared
   question frames (`what`, `is`, `the`, `made`, `of`) retrieve unrelated
   taught pairs. 76/108 held-out replies were unhedged wrong answers.
3. **Hedging is not a fix.** 32/108 replies listed two candidates joined by
   ` / ` and none matched. Calibration rarely fires, and when it does the
   output is a candidate list, not a useful "I do not know" or a correct answer.
4. **No abstention baseline or metric.** Accuracy counts wrong guesses and
   abstentions the same (both wrong). A truthful "not taught" would not raise
   this table, but would be more useful than a confident guess.
5. **Misspellings are only tested on unseen facts here.** The misspelling
   numbers measure nearest-neighbour fallback, not spelling robust recall for a
   fact the brain actually knows. Taught misspellings are exact-taught by
   construction.
6. **Small, single-split result.** 108 held-out questions from one deterministic
   fact split and one evaluation seed are noisy (one item is about 0.9
   percentage points). Answers are mostly single words; longer answers would
   make exact match even stricter.
7. **Shared-answer check is string-level.** "Shared answer" only means the
   normalized answer string occurred in training; it does not test whether the
   brain understands that two facts have the same answer for a reason.

## What to fix next

1. Add an explicit **not-taught / no-support abstention** path when no learned
   content-word evidence supports a candidate, and measure coverage plus
   accuracy on answered items instead of rewarding guesses.
2. Add a separate **taught-fact paraphrase-only diagnostic** (same fact taught
   under base wording, paraphrases held out) to measure wording generalization
   independently from fact generalization. Keep it clearly separated from the
   fact-level held-out score.
3. Teach declarative facts alongside questions and learn entity/attribute/value
   structure, so a new wording of a known fact can be tied to the same
   property instead of matching question templates by accident.
4. Add a stronger plain baseline, such as the most common answer conditioned on
   the question's first content word (`color`, `made`, `where`), to distinguish
   real learning from guessing the training answer prior.
