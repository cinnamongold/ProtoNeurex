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

The file also has a separate top-level `polarity` section with **20 negation
questions** and **20 tense questions**. It is not part of the 120-fact split and
does not change the 360 original questions. The negation section teaches seven
statements (six negative facts and one positive guard fact). Twelve questions
ask about matching negative facts, four ask negative questions with no negative
support, and four ask positive questions about facts that exist only as
negative. The tense section teaches five present-state statements and asks four
past or future forms of each, across `was`, `were`, `did`, `will` and `used to`.
The questions are general invented sentences written for this section; none is
copied from the 120 facts or appears in `src/`.

The file also has a separate top-level `reasoning` section for safe transitive
comparisons. It is not part of the 120-fact split and does not change the 360
original questions. It has six scale cases (`size`, `mass`, `age`, `speed`,
`height`, `length`) with **34 questions**: one-step, two-step, three-step,
reverse, superlative, tie, cross-scale and untaught forms. A small `cycleTraps`
part teaches a three-item size chain, tries two statements that would close a
cycle, and then asks one question to confirm that the stored facts are
unchanged. Expected non-abstaining answers include the chain line. None of the
reasoning question or teaching text appears in `src/`.

The file also has a separate top-level `category` section for safe category
inference. It is not part of the 120-fact split and does not change the 360
original questions. It has six cases (animals, penguin override, sea animals,
duck override, plants and tools) with **31 questions**: one-step, two-step,
three-step, kind-of, what-is, property, override, negative-property, untaught
and unmodelled-rule forms. A small `traps` part teaches a three-item category
chain, tries a loop, a self loop and a conflicting category (all refused at
teaching time), and then asks two questions to confirm that the stored facts are
unchanged and untaught properties still abstain. Expected non-abstaining answers
include the chain line or the member-own-fact line. None of the category
question or teaching text appears in `src/`.

The file also has a separate top-level `quantities` section for safe quantity
reasoning. It is not part of the 120-fact split and does not change the 360
original questions. It has five cases (mass, length, volume, count and units)
with **36 questions**: value, same-family comparison and reverse, conversion,
subject conversion, difference, how-many-more and total forms. A separate
`traps` part teaches known quantities and one unparseable amount, then asks
**16 trap questions**: 8 mixed-family refusal cases (conversion, comparison,
difference, total and count mixing) and 8 expected abstentions (unparseable
 amounts, untaught subjects and unsupported multiplication, percentage or
averaging). Expected non-abstaining answers include the stored value, the
converted value with both units, or the working line. None of the quantities
question or teaching text appears in `src/`.

The file also has a separate top-level `percent` section for safe percentage
reasoning. It is not part of the 120-fact split and does not change the 360
original questions. It has five cases (taught volume bases, plain numbers and
percent changes, relative links, percent-versus-number comparison, and percent
change) with **32 questions**. A separate `traps` part teaches one known volume,
one unparseable amount and no plain number, then asks **9 trap questions**:
4 refusals (two mixed-unit comparisons and two division-by-zero percent
changes) and 5 listed expected abstentions (an untaught base, an unknown amount
and three percent-of-percent questions). Every expected abstention is listed in
the corpus. None of the percent question or teaching text appears in `src/`.

The file also has a separate top-level `quantifier` section for safe quantifier
rules. It has 6 cases, 11 case questions, 7 trap questions and 9 trap teaching
attempts. The cases cover all-are, no-rule, weak most and some abstentions,
probably answers, all-are chains (two and three steps) and an all property
chain. Expected abstentions are listed in the corpus: 7 questions say
`I do not know that yet. Please teach me.` (weak rules, not-all, a subclass of
a most rule and a weak probably rule). Refused trap attempts are listed with
their reason: conflicts (direct all/no, all/not-all, no/most and implied chain
conflict) and one loop; allowed repeats and weaker additions are also listed.
All 27 rows are correct, 0 are wrong, and stored facts stay unchanged after
every refusal. None of the quantifier question or teaching text appears in
`src/`.

The file also has a separate top-level `estimates` section for loose numbers
and bounds. It has 6 cases, 13 case questions, 6 trap questions and 6 trap
teaching attempts. The cases cover loose event counts, owner words (`roughly`,
`around`), lower and upper totals and differences, rough sums and differences,
and percentages of rough and bounded bases. Expected abstentions are listed in
the corpus: 3 trap questions say `I do not know that yet. Please teach me.`
(a rough comparison, an undecidable difference of two lower bounds and an
untaught subject). One trap question is listed as a plain refusal
(`I cannot ...`) for mixed units. Refused trap attempts are listed with their
reason `estimate-conflict`; allowed new, repeated and compatible bounds are
also listed. All 25 rows are correct, 0 are wrong, and stored facts stay
unchanged after every refusal. None of the estimates question or teaching text
appears in `src/`.

**Marker display rule:** direct estimate answers reuse the owner's stored
wording exactly, so the owner's word (`about`, `roughly`, `around`, `at least`,
`at most`, `up to`, `less than`) is what appears. Derived equations (total,
difference, percent, conversion) use one fixed canonical word per internal
marker: `about` for a rough result, `at least` for a lower bound, and `at most`
for an upper bound, on both the operands and the result (for example
`at least 5 kg + at least 3 kg = at least 8 kg`). No bound is ever shown as an
exact number, and no rough number loses its marker.

**Rounding rule:** percentage arithmetic uses exact integer ratios. If the
exact result has a finite decimal expansion with four or fewer decimal places,
it is printed exactly (for example `25% of 400 ml is 100 ml`, `15% of 250 ml is
37.5 ml` and `(50 - 40) / 40 = 25%`). Otherwise the value is rounded half-up to
one decimal place and marked with `about` every time (for example
`(4 - 3) / 3 = about 33.3%`, recorded as `rounded: true`). Division by zero
(for example a percent change from 0) is refused plainly and never prints
`Infinity` or `NaN`.

## No fixed reply frames (Phase 25)

Before Phase 25, several sections expected literal sentence frames from `src/`
(`Yes, ...`, `No, ...`, `Direct category: ...`, `That conflicts with what I
know`, `I cannot convert ...`, the value/comparison/difference/total frames,
`I only know the current state: ...`, and the old abstention line). Those frames
were removed. Reply text now comes from learned facts, learned chains, the
owner's stored wording, arithmetic expressions made from taught values, or
taught reply-kind wording. The behind-the-scenes reply kinds are `answer`,
`does-not-know`, `conflicts`, `refused`, `clarified`, `tense-only` and
`unparsed`. An untrained honesty kind shows the in-message system notice
`The system doesn't know how to respond. Double-tap to teach it`, and
double-tap/fix teaches that kind only.

The eval expectations were changed honestly to match this rule:

- **Polarity tense (20)**: a tense-only reply is correct when the message keeps
  `tenseOnly: true` and the `present-state-only` honesty kind, and either uses
  learned `tense-only` wording or shows the system notice. The old exact
  `I only know the current state: ...` wording is no longer required. Negation
  still compares learned answers exactly.
- **Reasoning (37)**: answers are checked for the inferred chain, winner, tie or
  yes/no direction from structured inference data and learned chain statements,
  not for a `Yes,`/`No,`/`The heaviest is` frame. Cycle traps still require the
  refusal reason and learned input facts left unchanged.
- **Category (36)**: answers are checked for inferred chain statements, direct
  category, property statements and override own-fact content, not for
  `Direct category:`, `has its own fact` or yes/no frames. Loop and conflict
  traps still require refusal and unchanged facts.
- **Quantities (52)**: value answers use the owner's stored statement, and
  conversion, comparison, difference and total answers use equations built from
  taught values. Refusals require the `refused` kind plus notice or learned
  wording. Mixed-family and count-mixing questions are still refused and
  untaught/unsupported questions still abstain.
- **Percent (41)**: percent-of, plus/minus, relative link and percent-change
  answers are equations built from the owner's taught values and unit words.
  Refusals require the `refused` kind plus notice or learned wording; untrained
  abstentions show the does-not-know notice. Mixed units, zero division,
  percent-of-percent and untaught or unknown bases are never guessed.
- **Quantifier (27)**: all/no answers use the owner's stored rule wording;
  chain answers add a conclusion built from the rule subject and predicate;
  probably answers use the owner's weak rule wording. Weak, not-all, subclass
  and untaught cases must abstain with the does-not-know notice. Refused conflict
  and loop attempts must keep the reason, the message and stored facts; allowed
  repeats and weaker additions are listed in the corpus.
- **Estimates (25)**: direct answers reuse the owner's wording; totals,
  differences, percentages and conversions use the fixed canonical marker
  display above. Expected abstentions must show the does-not-know notice and
  mixed-unit questions must be refused with the notice. Refused conflict
  attempts must keep the `estimate-conflict` reason, both owner wordings and
  stored facts; allowed new, repeated and compatible attempts are listed in the
  corpus.
- **Conversational, layers, single-reply, anti-hardcoding**: unchanged
  expectations, plus `tests/no-fixed-replies.test.mjs` guards the banned fixed
  reply frames and proves that teaching a kind's wording makes the same
  question answer in the owner's words.

Results: exact taught **252/252**, held-out **0/108** with **108 abstained** and
**0 wrong**, wording split **235/240** with 5 abstentions and **0 wrong**
(unchanged), negation **20/20** (8 abstained), tense **20/20** (0 abstained,
20 present-state-only), reasoning **37/37** (5 abstained, 2 cycle traps
refused), category **36/36** (7 abstained, 3 traps refused), quantities
**52/52** (8 abstained, 8 refusals), percent **41/41** (5 abstained, 4
refusals, 9 traps), quantifier **27/27** (7 abstained, 5 refusals, 9 allowed
trap attempts), estimates **25/25** (3 abstained, 3 refusals, 4 allowed trap
attempts), conversational **30/30**, layers **25/25**, single-reply
**4/4**. No reported number went down. The only removed
checks were literal fixed-frame wordings; that wording-exactness was tied to
frames that no longer exist, and the meaning-based checks still report full
correctness with zero wrong answers.

## Conversational learning section

The top-level `conversational` section has 30 scripted owner-chat cases and is not
part of the 120-fact split. Categories: `facts-from-chat` (8 cases: plain statements
pick up facts answered later), `clarify-once` (6: no subject, two meanings, question
inside, cancel and unclear answer all ask once and store nothing until answered),
`corrections-winning` (6: corrections override the old fact, use pronoun form,
refuse later old values and explicit old-value teach lines), `teach-line-boost` (4:
explicit teach confirms passive support 1->2, fresh teach boost 3 vs passive 1,
passive conflict refused), and `reply-kind-wording` (6: `does-not-know`,
`conflicts` and `refused` each show the system notice until taught and then use
their own learned wording, with double-tap fix tested for `does-not-know`).
`evaluateConversational()` records each step and case; a failed expectation counts
as wrong. `docs/eval.phase21.json` has **30/30 correct, 0 wrong** and no source
copies of the eval text. Existing sections keep their earlier numbers.

## Layered replies section

The top-level `layers` section has 25 scripted cases and is not part of the
120-fact split. Categories: `two-contexts` (6: same message gives different
correct replies for night/morning, evening/afternoon, box/lamp topic, two
named topics, topic+time and first/later stage), `retention` (5: fix or teach
keeps older layers and older wording stays usable in its own context or via
the list; newest same-key layer wins while all layers stay stored),
`specificity` (5: named context beats a moment layer, topic+time beats topic,
combined beats moment, time+stage beats time, current-message topic works),
`tie` (3: two equal disagreeing keys ask one question without guessing, and a
more specific layer resolves the tie), `flag-off` (3: flag off restores old
replace behaviour, creates no layers and ignores `when`), and `honesty` (3:
named fix keeps facts unchanged, conflicting fact stays refused, auto-learned
language and layers create no facts). `evaluateLayers()` records every step;
a failed expectation counts as wrong. `docs/eval.phase22.json` has **25/25
correct, 0 wrong** and no source copies of the eval text. Existing sections
keep their earlier numbers.

## Protocol

Run with:

```sh
node scripts/eval.mjs --out docs/eval.phase20.json
```

The eval runs **three fact-level splits**, with split seeds `0`, `1` and `2`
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
and punctuation, and collapsing whitespace. A reply that lists two answers such as
`blue / red` does not count as either answer. Each reply is also classified as:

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
spread is max minus min in percentage points**. `docs/eval.phase20.json` has the
current per-seed rows, aggregate values and the separate `polarity`, `reasoning`,
`category` and `quantities` sections; `docs/eval.phase19.json` keeps the earlier
category baseline;
`docs/eval.phase16.json` keeps the earlier 120-fact baseline (235/240 wording);
`docs/eval.phase15.json` keeps the 225/240 baseline before that.

### Wording held out (new)

Every fact taught in base wording only; 240 other wordings tested per split.

| Test wording | Brain mean (spread) | Majority mean (spread) | Echo | Brain abstained mean (spread) | Brain wrong mean (spread) |
|---|---:|---:|---:|---:|---:|
| Paraphrase (120) | 120/120 (100.0% ± 0.0) | 9/120 (7.5% ± 0.0) | 0/120 (0.0%) | 0 (± 0) | 0 (± 0) |
| Reordered (60) | 57/60 (95.0% ± 0.0) | 4/60 (6.7% ± 0.0) | 0/60 (0.0%) | 3 (± 0) | 0 (± 0) |
| Misspelling (60) | 58/60 (96.7% ± 0.0) | 5/60 (8.3% ± 0.0) | 0/60 (0.0%) | 2 (± 0) | 0 (± 0) |
| All non-base (240) | 235/240 (97.9% ± 0.0) | 18/240 (7.5% ± 0.0) | 0/240 (0.0%) | 5 (± 0) | 0 (± 0) |

Base wording sanity check: brain 120/120 (100.0%), majority 9/120 (7.5%),
echo 0/120 (0.0%).

**The brain beats both baselines on every held-out wording condition:** all
three reworded conditions have zero wrong answers. The 5 remaining failures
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
in every split and gives **0 wrong answers** (phase 14: 2 wrong). Thirteen relation types occur in the corpus; the held-out splits cover nine of them
(`action`, `color`, `location`, `material`, `name`, `origin`, `property`,
`quantity`, `time`), and all nine are answered 0 times with 0 wrong answers.
`multiSplit.perRelation.heldOut` records the mean and spread of questions and
abstentions for each relation.

### Exact taught questions (sanity check)

| Condition | Brain mean (spread) | Majority mean (spread) | Echo |
|---|---:|---:|---:|
| Exact taught questions (252 per split) | 252/252 (100.0% ± 0.0) | 16.0/252 (6.3% ± 1.2 pp) | 0/252 (0.0%) |

### Negation and tense (separate section)

These checks use fresh brains taught only the small setup lists in the
`polarity` section. They are reported outside the 120-fact split.

| Section | Questions | Correct | Abstained | Wrong | Setup failures |
|---|---:|---:|---:|---:|---:|
| Negation | 20 | 20/20 (100.0%) | 8 | 0 | 0 |
| Tense | 20 | 20/20 (100.0%) | 0 | 0 | 0 |

The 8 negation abstentions are the 4 negative questions with no negative fact
and the 4 positive questions about negative-only facts. The 12 supported
negative questions return the subject from stored negative facts. No
conflicting statement or positive question returns a wrong answer.

For tense, **20/20 replies use the present-state wording**
(`I only know the current state: ...`, `replyKind: 'present-state-only'`,
`tenseOnly: true`), **0 abstain**, **0 are wrong**, and **0 are counted as plain
present answers**. The same numbers hold in all three split runs (spread 0).
Compared with the phase-16 baseline, every 120-fact number is unchanged:
wording stays 235/240 with 5 abstained and 0 wrong, exact taught 252/252,
held-out 0/108 with all abstained and 0 wrong, coverage 13/13.

### Safe comparison reasoning (separate section)

These checks use a fresh brain for each scale case taught only the small setup
list in the `reasoning` section. They are reported outside the 120-fact split.
All 37 scored rows (34 case questions, 2 cycle attempts and 1 post-cycle
question) are correct in the primary run (5 of them are expected abstentions:
cross-scale, untaught and an incomparable top candidate), with 0 wrong
answers. The twelve question kinds (`one-step`, `two-step`, `three-step`, `reverse`,
`reverse-no`, `superlative`, `tie`, `incomparable`, `cross-scale`, `untaught`,
`cycle-trap`, `cycle-unchanged`) all have zero wrong answers. Both cycle
attempts are refused with the expected plain message and the stored facts stay
unchanged. Setup failures are 0. All 120-fact numbers and the negation/tense
numbers are unchanged.

### Safe category inference (separate section)

These checks use a fresh brain for each case taught only the small setup list
in the `category` section. They are reported outside the 120-fact split. All 36
scored rows (31 case questions, 3 trap attempts and 2 post-trap questions) are
correct in the primary run (7 of them are expected abstentions: untaught
members/properties, an unmodelled `all` rule, a negative-property question and
the post-trap abstention), with 0 wrong answers. All 14 question kinds have
zero wrong answers. All 3 traps are refused with the expected plain messages
(2 loops including a self loop, 1 conflicting category) and the stored facts
stay unchanged. Setup failures are 0. All 120-fact numbers, the negation/tense
numbers and the comparison reasoning numbers are unchanged.

### Safe quantity reasoning (separate section)

These checks use a fresh brain for each case taught only the small setup list
in the `quantities` section. They are reported outside the 120-fact split. All
52 scored rows (36 case questions and 16 trap questions) are correct in the
primary run: 8 rows are expected abstentions (unparseable amounts, untaught
subjects and unsupported operations), 8 trap rows are plain mixed-family
refusals and the rest are supported answers. Wrong answers are 0 and setup
failures are 0. All question kinds have zero wrong answers, and the trap facts
stay unchanged. All 120-fact numbers, the negation/tense numbers, the
comparison reasoning numbers and the category numbers are unchanged.

### Safe percent reasoning (separate section)

These checks use a fresh brain for each case taught only the small setup list
in the `percent` section. They are reported outside the 120-fact split. All
41 scored rows (32 case questions and 9 trap questions) are correct in the
primary run: 5 rows are listed expected abstentions (untaught base, unknown
amount and percent-of-percent), 4 trap rows are plain refusals (two mixed-unit
comparisons and two division-by-zero changes) and the rest are supported
computations. Wrong answers are 0 and setup failures are 0. All question kinds
have zero wrong answers, and the trap facts stay unchanged. All 120-fact
numbers, the negation/tense numbers, the comparison reasoning numbers, the
category numbers and the quantity numbers are unchanged.

### Safe quantifier reasoning (separate section)

These checks use a fresh brain for each case taught only the small setup list
in the `quantifier` section. They are reported outside the 120-fact split. All
27 scored rows (11 case questions, 9 trap teaching attempts and 7 trap
questions) are correct in the primary run: 7 rows are listed expected
abstentions (weak most and some, not all, a subclass of a most rule and a weak
probably rule), 5 trap attempts are plain refusals (conflicts and one loop)
and 4 trap attempts are allowed repeats or weaker additions checked as stored.
Wrong answers are 0 and setup failures are 0. All question kinds have zero
wrong answers, and stored facts stay unchanged after every refused attempt. All
120-fact numbers, the negation/tense numbers, the comparison reasoning numbers,
the category numbers, the quantity numbers and the percent numbers are
unchanged.

### Safe loose numbers and bounds (separate section)

These checks use a fresh brain for each case taught only the small setup list
in the `estimates` section. They are reported outside the 120-fact split. All
25 scored rows (13 case questions, 6 trap teaching attempts and 6 trap
questions) are correct in the primary run: 3 rows are listed expected
abstentions (a rough comparison, lower-minus-lower difference and an untaught
subject), 2 trap attempts are plain `estimate-conflict` refusals, 1 trap
question is a mixed-unit refusal, and 4 trap attempts are allowed new,
repeated or compatible bounds checked as stored. Wrong answers are 0 and setup
failures are 0. All question kinds have zero wrong answers, and stored facts
stay unchanged after every refused attempt. All 120-fact numbers, the
negation/tense numbers, the comparison reasoning numbers, the category
numbers, the quantity numbers, the percent numbers and the quantifier numbers
are unchanged.

### Per-relation coverage (primary split, wording held out)

Relation counts come from the base question's extracted fact relation. All
**13 relation types that occur in the corpus came up in the wording split, and
all 13 were answered at least once**. Overall: **235/240 answered (97.9%)**,
5 abstained, 0 wrong. The multi-split aggregate for this table is in
`multiSplit.perRelation.wording`.

| Relation | Questions | Answered | Correct | Accuracy | Abstained | Wrong |
|---|---:|---:|---:|---:|---:|---:|
| action | 4 | 4 | 4 | 100.0% | 0 | 0 |
| color | 66 | 65 | 65 | 98.5% | 1 | 0 |
| duration | 4 | 4 | 4 | 100.0% | 0 | 0 |
| location | 40 | 36 | 36 | 90.0% | 4 | 0 |
| material | 38 | 38 | 38 | 100.0% | 0 | 0 |
| name | 10 | 10 | 10 | 100.0% | 0 | 0 |
| origin | 2 | 2 | 2 | 100.0% | 0 | 0 |
| owner | 4 | 4 | 4 | 100.0% | 0 | 0 |
| property | 12 | 12 | 12 | 100.0% | 0 | 0 |
| quantity | 20 | 20 | 20 | 100.0% | 0 | 0 |
| shape | 6 | 6 | 6 | 100.0% | 0 | 0 |
| time | 32 | 32 | 32 | 100.0% | 0 | 0 |
| topic | 2 | 2 | 2 | 100.0% | 0 | 0 |
| **All** | **240** | **235** | **235** | **97.9%** | **5** | **0** |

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

### Remaining wording abstentions (5, 0 wrong)

There are no wrong answers in any wording split. The 5 misses are abstentions
that must stay:

| Kind | Fact | Question | Why it must stay abstained |
|---|---|---|---|
| reordered | `garden-03` | `North of the pond, what stands there?` | The subject is omitted and only the answer direction is given as context; several things could be north of the pond, so no subject fact is identified. |
| reordered | `kitchen-09` | `On the board, what lies there?` | The subject (`sharp knife`) is omitted. `what lies there` does not identify which stored fact is asked. |
| reordered | `home-03` | `On the bed, what is there?` | The subject (`soft pillow`) is omitted. `what is there` is not a unique subject, so guessing from the answer place would be unsafe. |
| misspelling | `home-08` | `Where is the old ky?` | `ky` is 2 letters, below the safe typo bound. Expanding 2-letter words is too risky because many short words collide; 2-letter tokens stay exact. |
| misspelling | `food-04` | `What color is the bowl for the suop?` | `suop` is one edit from both stored tokens `soup` and `stop`, so the edit-distance tie must abstain. |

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
   contains both the primary report and `multiSplit` for the Phase 15 baseline.

### Phase 16 wording follow-up (current)

Five general rules in `src/facts.js` close 10 of the 15 Phase 15 wording
abstentions without adding any wrong answer:

1. **Short 3-letter typos.** When no exact subject token exists, a 3-letter
token may match a 4-letter token by one missing/extra letter, or another
3-letter token by an adjacent swap. Plain letter substitution (`koy` vs `key`)
and 2-letter words stay exact. An ambiguous 3-letter tie (for example `hll`
against `hall` and `hill`) stays unresolved instead of rewriting the subject;
other tokens and the subject head can still match. This closes `wll`, `mugg`,
`sunn`, `brn`, `hya` and `dor`.
2. **Repeated-letter plural normalization.** Three or more repeated letters
collapse to two before the normal plural rule, so `egggs` reads as `egg` and
matches the stored `eggs` fact. Normal words such as `glass` are unchanged.
3. **Fixed name-cue typo.** The verb after `what place/name does ...` accepts
one bounded cue typo (`nme` for `name`) only in that fixed grammar position.
4. **Preposition typo before a determiner.** A one-edit closed-class prep before
a determiner (`clouds abov the hill`) acts as the function word `above`, not
the subject head. Targets shorter than 5 letters are excluded and a determiner
is required, so content words such as `form`, `oven` and `wall` stay intact.
5. **Postposed what-kind clause.** `The hens sleep in what kind of coop?`
builds the subject from the clause head and the kind noun (`hen coop`) and
offers material and property queries. Kind can describe either, so both are
tried; the stored fact decides which relation has support.

New tests in `tests/generalization.test.mjs` cover every rule with positive
cases and negative guards: the `suop` tie must abstain, a 2-letter typo must
not match, a 3-letter substitution must not match, omitted subjects must stay
abstained, and normal words such as `oven`, `wall` and `glass` must not be
changed. `docs/eval.phase20.json` is the current output and includes the separate
`reasoning`, `category`, `quantities`, `percent`, `quantifier` and `estimates` sections. The comparison section adds
34 scale-case questions and three cycle trap rows; the category section adds 31
case questions, three refusal traps and two post-trap questions; the quantities
section adds 36 case questions and 16 trap questions. `docs/eval.phase21.json`
keeps all of those numbers and adds the separate `conversational` section described
below; `docs/eval.phase22.json` keeps all of them and adds the separate `layers`
section. The eval report also includes a `singleReply` guard: low-confidence
prompts with two distinct candidates must return exactly one candidate answer,
never text joined by ` / `. None changes the 120-fact split.

## Honest weaknesses

1. **Five wording abstentions remain.** Three reordered questions omit the
   subject (`garden-03`, `kitchen-09`, `home-03`). One misspelling is a 2-letter
   word (`home-08` `ky`), and one is an edit-distance tie (`food-04` `suop`
   matches both `soup` and `stop`). They abstain safely; none gives a wrong
   answer.
2. **Held-out accuracy is still 0% by design.** The brain abstains on all 108
   unsupported questions. Because abstention is not scored as correct, raw
   held-out accuracy is below the majority baseline even though the wrong
   answer count is zero. These two measures are reported side by side.
3. **The wording split has zero spread across splits.** All 120 facts are
   taught in that split, and changing the split seed or neural seed did not
   change a single wording result. It is a fixed 240-question measurement, not
   an independent sample.
4. **Held-out relation coverage varies with the split seed.** Nine of the 13
   relation types appear in each held-out split, but the counts per relation
   vary (for example `time` has 9-18 questions). Wrong answers stay zero in
   every split, but per-relation held-out rates have small denominators.
5. **Narrow multi-fact scope.** The fact schema has one subject, one relation
   and one object, plus polarity, comparison, category and quantity metadata.
   Multi-fact inference is limited to safe same-scale comparison chains, safe
   category links with nearest-category properties and four-family quantities.
   Negation, simple tense, comparison, category and quantity inference cover
   only the listed patterns. There are no general rules with `all` or `most`,
   no multi-property chaining beyond the shown chain, no event times, no
   inference across time, no arithmetic outside the four quantity families and
   listed factors, no estimation, multiplication, percentages or averaging, and
   no inference combining these with other relations.
6. **Short-token typos are intentionally conservative.** Exact matching for
   2-letter words, no substitution-only matching for 3-letter words, unresolved
   short ties and hard abstention on long ties avoid mapping different short
   words onto known subjects. Two misspelling abstentions remain (`ky`, `suop`).

## What to fix next

1. Omitted-subject reordered clauses (`what stands there`, `what lies there`,
   `what is there`) stay deliberately abstained. Closing them would need a
   general rule that proves a unique predicate-and-value match without using
   the value alone as a guess.
2. Add confidence intervals for the small per-relation held-out counts.
3. Extend the fact layer to multi-fact and negative queries while keeping the
   abstention-first support policy.
4. Keep the 2-letter exact guard and add new general grammar tests whenever a
   new question shape is supported.

## Phase 46 comparison

Offline eval and engine-alone eval were rerun on the Phase 44 tree and the current tree with the same seeds. Every number matched. See the tables in the commit history for the full side-by-side values. Phase 46 changed dream placement, the phone header, and import handling, not fact learning or engine scoring.

## Phase 53 measurement names

| Number name | What it teaches first | What it measures |
|---|---|---|
| recall | exact taught wording | the exact taught wording asked back |
| unfamiliar wording | base wording of a fact | other wordings of that fact, base never a test row |
| unseen facts | train facts only | questions about facts never taught in any wording |
| reasoning from learned facts | learned facts | comparison, category, quantities, percent, quantifier, estimates |

The old "held-out facts" figure (94/108, 41/108, 1/108) taught base wordings of all 120 facts including test facts. That number is now labelled legacy only.
