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
