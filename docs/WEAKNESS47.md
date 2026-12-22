# Weakness hunt 47

Easy mode: **462 probes, 462 passed, 0 failed**.
Hard mode: **462 probes, 355 passed, 107 failed** (76.8%).

## Ranked failure classes (hard mode)

| Rank | Class | Count | Example | Cause in code |
|---:|---|---:|---|---|
| 1 | missed-answer: percent change answer | 8 | "Just what is the percent change from 3 to 5?, thanks?" | percent change parser misses filler and alternate wording |
| 2 | missed-answer: estimate bound arithmetic | 7 | "Just what is the difference in weight between the sappo and the rulo?, thanks?" | estimate bound wording misses filler |
| 3 | missed-answer: fact lookup value | 7 | "Just what color is the drali?, thanks?" | fact lookup misses filler and rewording |
| 4 | missed-answer: fact negative lookup | 6 | "Just what is not the drali?, thanks?" | negation lookup misses filler |
| 5 | missed-answer: fact explicit change keeps old value | 5 | "Just what is the sappo made of?, thanks?" | change wording misses filler |
| 6 | missed-answer: quantity total answer | 5 | "Just what is the total weight?, thanks?" | quantity total wording misses filler |
| 7 | missed-answer: quantity value answer | 5 | "Just what is the weight of the drali?, thanks?" | quantity value wording misses filler |

The filler-stripping fix raised hard mode from 298/462 to 355/462. The remaining 107 failures are wording variants the parsers do not handle yet.

## What I fixed

- Added conversational filler stripping in src/brain.js so polite filler no longer breaks routing. Hard mode moved from 298/462 to 355/462.
- Added tests/hard-filler.test.mjs for the hard wording cases.
EOF
echo done