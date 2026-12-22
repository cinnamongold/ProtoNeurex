# Weakness hunt 46

Probe run: **462 probes**, **462 passed**, **0 failed** (seeds 20261221 to 20261225).

## Ranked failure classes

| Rank | Class | Count | Severity | Example | Cause in code |
|---:|---|---:|---|---|---|
| — | None | 0 | — | No failing probe | No code change needed |

All 462 probes pass. The extra dream, brain file, save and reload, and undo probes also pass.

## What I fixed

No top failure class needed a code fix. The five extra probes that failed first were probe-generator errors, not product errors: dreams were read from `brain.dreams` instead of `brain.dreamState.dreams`, the brain file probe did not create a dream before export, and the undo probe asked a question before undoing. Those generator mistakes were corrected.

## Route share

See `docs/ROUTES.md`. No route changed in Phase 46.
