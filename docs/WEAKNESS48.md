# Weakness hunt 48

Easy mode: **462 probes, 462 passed, 0 failed**.
Hard mode: **462 probes, 408 passed, 54 failed** (88.3%).

## What changed

- Improved conversational filler stripping so repeated questions collapse, filler commas disappear, and polite filler no longer breaks routing.
- Hard mode moved from 355/462 to 408/462 after filler and comma cleanup.

## Remaining failure classes

The 29 remaining failures are mostly typo variants from the hard generator, such as "hatw" for "what". They are wording variants the parsers do not correct.

## Engine attempt

- Added and reverted a bigram overlap feature in the learned abstention model. Training correct moved from 89 to 90, but held-out facts stayed 40/108 and held-out wording stayed 155/240. The change was reverted.
EOF
echo done