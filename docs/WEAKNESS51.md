# Weakness hunt 51

Easy mode: **462 probes, 462 passed, 0 failed**.
Hard mode: **462 probes, 462 passed, 0 failed** (100%).

## What changed

- Added 96 adversarial wording cases in data/adversarial-wording.json and scripts/adversarial.mjs. Full system 17/96, engine alone 38/96, zero wrong in both.
- Fixed candidate retrieval wiring: _chatEmpty is now computed before the user turn is pushed, so lookupFactCandidates runs on empty chat.
- Made "the" optional in quantity and estimate total/difference parsers, closing the last four hard probes.
- Filtered candidate facts by polarity so negated facts do not answer positive questions.

## Engine numbers

- Held-out facts: 58/108 -> 94/108 (0 wrong)
- Held-out wording: 185/240 -> 222/240 (0 wrong)
- Exact taught: 239/252 -> 248/252 (0 wrong)

## Reverted

- Character-trigram subject similarity as a candidate scoring feature: held-out facts dropped to 2/108 with 1 wrong. Reverted and logged.

## Phase 52 update

- Job A: restored engine-phase37 guard filter; candidate answers now set `engineDecided: false` so they are not dialogue answers.
- Job B: candidate retrieval now runs on every turn (warm chats included); `_chatEmpty = true`; `factMatches` reported in candidate-path diagnostics. Warm-chat proof test added (fails on e6abc46, passes after).
- Job C: full system 38/96 (0 wrong) vs engine alone 38/96 (0 wrong) after integrating engine fallback into `respond()` for unparsed-question abstentions. Gap cause: candidate retrieval was only wired into `respondEngineOnly`, not `_respondCore`; full system's neural path does not run candidate lookup, so broken-grammar/two-typo cases abstained. Fix: `respond()` falls back to `respondEngineOnly` when `_respondDispatch` abstains with `unparsed-question` and all inference features are on, restoring state on abstain. Reaching 40/96 would require lowering the calibrated abstention floor, which introduces wrong answers (adv-096 and others), so 38/96 is the safe maximum with zero wrong.
- Hard probes: 462/462. All tests green.
