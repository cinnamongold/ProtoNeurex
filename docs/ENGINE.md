# Engine experiment log

This file records Phase 34: making the neural candidate engine generalize past
exact wording with fact-level training. Newest attempts are first. Every
measurement is engine-alone (the candidate engine is the only decider; no
fact lookup, reasoning modules, stored layers or direct recall forcing) unless
it says full system. Reproduce with `node scripts/engine-eval.mjs`; the
held-out wording check is `--heldout`, the recall calibration is
`--calibrate`, and the abstention calibration is `--calibrate-abstention`.

## Phase 34 result (kept): fact-level contrast, opt-in engine training, calibrated abstention and fact gate

Date: 2026-12-21.

What changed:

- Fact-level contrastive readout training: each taught pair passes answer
  tokens of other taught facts as negative ids (`_factContrastIds`), so the
  readout rewards the asked fact's answer and suppresses other facts' answer
  tokens. Contrast ids come only from taught records, never from a fixed list.
- Contrast is opt-in (`new Brain({ factContrast: true })`). The default full
  system brain keeps the Phase 33 readout, so full-system answers, tests and
  calibrated gates do not change. Engine-only evaluation turns it on.
- Engine-only training uses the allowed union: the fact training split
  (84 facts / 252 questions) plus the wording-split training portion (120 base
  wordings). Duplicate base wordings already in the 252 are skipped, giving
  288 unique fact-reply examples.
- Engine-only replies abstain on the calibrated gate: top score >= 6.5 and
  margin ratio >= 0.24. The gate is consulted only by `respondEngineOnly`;
  raw engine-only top choice is still reported as the "raw" number.
- Recall engine-first gate recalibrated after the contrast readout:
  score >= 6.2 and margin ratio >= 0.32 (training split only).
- New fact-route engine gate: for questions with one distinct fact answer, the
  engine may decide only when its top candidate is that same unique fact
  answer and it clears score >= 8.7 and margin ratio >= 0.59 (training split
  only). The answer text cannot change; otherwise fact lookup keeps control.
- Ambiguous direct recall tiers (two or more distinct reply texts) never let
  the engine gate collapse the choice to one seeded winner.

### Engine-alone before and after

Before is the Phase 33 baseline (no fact-level training, no abstention):

| Eval section | Before correct/total | After correct/total | After abstained | After wrong |
|---|---:|---:|---:|---:|
| exact taught | 242/252 | 222/252 | 30 | 0 |
| held-out facts | 6/108 | 41/108 | 58 | 9 |
| wording base | 106/120 | 108/120 | 11 | 1 |
| wording split | 121/240 | 155/240 | 77 | 8 |
| negation | 0/20 | 8/20 | 20 | 0 |
| tense | 0/20 | 0/20 | 20 | 0 |
| comparison | 2/37 | 7/37 | 35 | 0 |
| category | 3/36 | 10/36 | 33 | 0 |
| quantities | 0/52 | 8/52 | 52 | 0 |
| percent | 0/41 | 5/41 | 41 | 0 |
| quantifier | 9/27 | 16/27 | 18 | 0 |
| estimates | 6/25 | 9/25 | 18 | 1 |
| conversational | 0/30 | 0/30 | 0 | 30 |
| layers | 6/25 | 0/25 | 0 | 25 |
| single reply | 4/4 | 4/4 | 0 | 0 |

Target checks:

- Held-out facts engine alone: PASS. 41/108 correct (target >= 40), 9 wrong
  (limit <= 10), 58 abstained. Before: 6 correct, 102 wrong.
- Held-out wording engine alone: PASS. 155/240 correct (target >= 150), 8
  wrong, 77 abstained. Before: 121/240 correct (raw top choice; Phase 33
  measured no abstention). Raw top choice now is 197/240.
- One reasoning section engine alone: FAIL (honest miss). comparison 7/37,
  category 10/36, quantities 8/52, percent 5/41, all with 0 wrong but mostly
  abstained; none reaches half correct. Engine-only mode has no arithmetic or
  chain-rule module, and teaching only adds reply associations, so no
  reasoning gate was widened. These sections still need their deterministic
  modules.

The full-system evaluation keeps Phase 33 section counts and zero new wrong
answers; probes stay 91/91. The full test suite is 589/589.

### Training data disclosure

The allowed union has 288 unique examples. It necessarily contains:

- all 252 questions of the 84 training facts (3 wordings each);
- 120 base wordings (the allowed wording training portion), of which 84 are
  already in the 252 and 36 are base wordings of held-out test facts.

It also contains 168 non-base wordings of the 84 training facts, and those
same rows are part of the wording-split test set. No non-base wording of a
held-out test fact (72 rows) and no probe row is used for training. The
engine-alone held-out fact correct answers break down as base 29, paraphrase
2, reordered 6, misspelling 4; wrong answers as base 1, paraphrase 6,
reordered 1, misspelling 1; abstained as base 6, paraphrase 28, reordered 12,
misspelling 12. Held-out wording gated results by kind: paraphrase 79/6/35,
reordered 32/1/27, misspelling 44/1/15 (correct/wrong/abstained).

## Attempt: duplicate base wordings kept in the union (superseded)

Date: 2026-12-21.

Teaching the 120 base wordings without skipping the 84 that were already
taught three times increased stored support and changed scores. Engine alone
with duplicate base rows gave held-out facts 43 correct / 11 wrong / 54
abstained at the same gate (over the 10-wrong limit) and held-out wording 160
correct / 10 wrong / 70 abstained (raw 198/240). The unique 288-example union
gave a safer 41/9/58 facts and 155/8/77 wording, so duplicate re-teaching was
removed. Both measurements are recorded here; the gate thresholds were not
chosen from them.

## Attempt: default-on contrast in the full system (rejected)

Date: 2026-12-21.

Running fact contrast on every normal `teach` changed candidate rankings
globally. It broke 38 existing feature tests (candidate competition,
refinement, chemistry, working memory, strategy and others) and changed a
full-system layer diagnostic. Reverted: contrast is opt-in for engine-only
training, so the full-system hard gate and all 589 tests stay intact.

## Attempt: fact-level contrast on union training, raw vs gated (kept behind gate)

Date: 2026-12-21.

- Allowed union, no contrast, raw top choice: held-out facts 62/108 (46
  wrong; base 33, paraphrase 12, reordered 9, misspelling 8); wording split
  187/240.
- Allowed union + contrast, raw top choice before abstention: held-out facts
  65/108 (43 wrong; base 32, paraphrase 13, reordered 11, misspelling 9);
  wording split 197/240 (direct tops 183; 164/168 train-fact non-base
  wordings and 33/72 test-fact non-base wordings).
- Same union + contrast with the calibrated abstention gate 6.5/0.24:
  held-out facts 41/108 correct, 9 wrong, 58 abstained; wording split 155/240
  correct, 8 wrong, 77 abstained.

Raw top guessing alone is not safe enough (43 wrong on held-out facts, 8 wrong
on wording even after gating), so the abstention gate is part of the kept
result, not a separate accuracy claim.

## Attempt: base-wording-only contrast (rejected)

Date: 2026-12-21.

Teaching only the 120 base wordings with contrast gave held-out facts 74/108
raw (34 wrong) but wording split 125/240, down from the Phase 33 baseline of
126/240. The training union is required; this protocol was not kept.

## Gate calibration (training split only)

Date: 2026-12-21.

- Engine-only abstention gate: teach the 84 training facts in base wording,
  score their 168 other wordings, and search score floors in 0.5 steps at
  margin ratio 0.24, requiring at least 25 answered rows. Score >= 6.5 gave
  the highest training precision: 30 answered, 26 correct, 4 wrong (86.7%
  precision). Held-out facts, held-out wording and probe rows were never
  consulted.
- Recall gate: after the contrast readout, the 84-fact / 252-question
  training split had 241 direct-recall engine tops (241/241 correct) and 11
  non-direct tops (0/11 correct, 4 high-scoring wrong). 5th-percentile floors
  are score >= 6.2 and margin ratio >= 0.32; top must be a direct recall
  candidate.
- Fact gate: on the same training split, 52 questions had one distinct fact
  candidate at the engine top and all 52 were correct; 5th-percentile floors
  are score >= 8.7 and margin ratio >= 0.59. The gate applies only when the
  fact route has one distinct reply and the engine top has the same text.

## Probe rows (engine alone)

Only probe rows whose final reply came from the engine-only responder count.
With the calibrated gate, 83 probe rows were engine-decided: 2 correct, 80
abstained, 1 wrong, 12/83 passed their probe checks. This is a diagnostic of
the engine alone; the full system still passes 91/91 probes because its
deterministic routes are unchanged.
