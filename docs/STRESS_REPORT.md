# Phase 3 Stress Report

Date: 2026-12-19. Scope: try hard to break the brain, fix real failures with regression tests, and
close the Phase 2 weak spots where possible. No public deploy.

## Commands

```bash
node scripts/stress.mjs                 # learning curve + 13 break scenarios
node scripts/stress.mjs learning        # learning curve only
node scripts/stress.mjs breaks          # break attempts only
npm test                                # full suite (96 tests; includes tests/stress.test.mjs)
node scripts/benchmark.mjs docs/after.phase3.json
node scripts/ablation-study.mjs > docs/ablation.phase3.json
```

Latest results: `node scripts/stress.mjs` → learning curve improves from 0.5167 to 1.0000 and
13/13 break scenarios pass. `npm test` → **96 tests, 96 pass, 0 fail** (about 24 s). The test suite
includes 88 prior tests plus 8 new stress regressions.

## 1. Learning curve

Method (`scripts/stress.mjs`): 24 invented agents in two reply-frame groups × 30 invented patients =
720 pairs. One pair per agent is held out (24 unseen pairs). The other 696 pairs are shuffled with a
fixed seed (`20260317`) and taught in fixed order up to checkpoints 10, 50, 100, 200, 500. For each
checkpoint the brain snapshot is restored fresh per turn, chat/recent-output state is cleared, and
5 spread turn seeds are used on every held-out prompt (120 evaluation turns per checkpoint). Inputs
are `agent meets patient`. The two frames depend on the agent group:
`patient greets agent by the gate.` and `patient hands agent a bright lantern.`

### First run (before fixes)

| Taught | Expected chosen | Top rank | Candidate |
|---:|---:|---:|---:|
| 10 | 0.50 | 0.50 | 0.83 |
| 50 | 0.50 | 0.50 | 0.92 |
| 100 | 0.17 | 0.83 | 1.00 |
| 200 | 0.50 | 0.50 | 1.00 |
| 500 | 0.04 | 0.96 | 1.00 |

This was inverted/flat. The expected answer was usually a candidate and often ranked top, but
selection did not reliably choose it, and the frame evidence from the prompt was not scored
separately from generic transition likelihood.

### Fixes

- `LanguageModel.associationScore(text, inputKeys)`: learned input→reply co-occurrence evidence
  (excluding input tokens from the reply side so an unseen slot is not penalized), range [0, 1].
  `generator` multiplies the final score by `1 + associationGain × assoc` (`associationGain: 0.9`).
- Evidence-aware selection: softmax over the top 6 candidates keeps seeded variety at weak
  evidence, while strong guidance or neural alignment lowers the temperature (`confidence` mixes
  guidance magnitude and neural alignment; `selectionTemperature: 0.48`, clamped at ≥ 0.07).
- Evaluation seeds were spread with a hash before use. Sequential small seeds can produce similar
  first PRNG draws and correlate turns; the ablation study now uses the same spread-seed approach
  and 30 seeds.
- Final candidate scoring also includes a composition coverage bonus (section 3).

### Final curve (`node scripts/stress.mjs learning`)

| Taught | Expected chosen | Top rank | MRR | Candidate | Group A | Group B | Teach ms |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 10 | 0.5167 | 0.6667 | 0.8333 | 1.00 | 0.3833 | 0.6500 | 45.1 |
| 50 | 0.7167 | 0.9167 | 0.9583 | 1.00 | 0.8500 | 0.5833 | 81.9 |
| 100 | 0.9083 | 1.0000 | 1.0000 | 1.00 | 0.8833 | 0.9333 | 55.1 |
| 200 | 0.9250 | 1.0000 | 1.0000 | 1.00 | 0.8500 | 1.0000 | 113.7 |
| 500 | 1.0000 | 1.0000 | 1.0000 | 1.00 | 1.0000 | 1.0000 | 449.0 |

Honest reading: the curve improves at every checkpoint and reaches 1.0 at 500 examples on the
24 held-out pairs, with both agent groups at 1.0. At 10 examples accuracy is still about chance
between the two frames. The held-out task is structurally regular (two frames, shared slots), not
open-domain conversation.

Matched-state ablation after the fixes (6 held-out prompts × 30 seeds = 180 turns per mode; see
`docs/ablation.phase3.json`):

| Mode | Chosen hit | MRR | Expected beats competing |
|---|---:|---:|---:|
| on | 0.6611 | 1.0000 | 1.0000 |
| off | 0.5667 | 1.0000 | 0.0000 |
| frozen | 0.0667 | 0.5000 | 0.0000 |
| shuffled | 0.3278 | 0.7333 | 0.4667 |

The enabled readout still adds a causal contribution on this controlled study (+0.094 chosen hit
vs off, +0.333 vs shuffled). Earlier Phase 2 ablation numbers used 20 seeds and correlated turn
seeds, so they are not directly comparable.

## 2. Break attempts

`node scripts/stress.mjs breaks` ran 13 scenarios. The first run passed 10/13 and found three real
failures; all three were fixed and all 13 pass now.

| Scenario | First run | Now | What happened / fix |
|---|---|---|---|
| Contradictory teachings | pass | pass | Both records kept, contradiction counted, both replies stay candidates across 12 seeds, close conflict flagged ambiguous. |
| Misleading guidance and injection phrases | **fail** | pass | Same guidance comment (`# keep it short`) on short vs long outcomes had consistency 0.4669 and was not flagged. Conflict threshold changed from `< 0.4` to `< 0.5`; genuine conflict (0.374) stays flagged. Sentinel never appears in replies/candidates; redacted diagnostics hide guidance and taught replies. |
| Guidance-only and empty input | **fail** | pass | `Brain.teach` accepted empty/whitespace-only input. `ExperienceStore.teach` now returns `{ ok: false, reason: 'empty-input' }` before storing. Guidance-only remains rejected; whitespace-only reply rejected. |
| Gibberish, emoji, non-Latin | **fail** | pass | Emoji-only reply returned status `cannot-construct` because `signature()` removed emoji and produced an empty signature. Signature now keeps letters, numbers, marks, pictographs, ZWJ and VS16. Emoji, CJK, Arabic, gibberish and combining accents teach, tokenize round-trip and respond. |
| Very long messages | pass | pass | ~7,000-char input and ~7,000-char reply teach/respond in ~0.5 s (< 8 s limit); short query after long teach works; snapshot validates. |
| Runaway repetition | pass | pass | 40 turns with the same input: no empty/status replies, recent outputs bounded, repetition factor in [0.8, 1] (min ≥ 0.24 required; `maxPenalty: 0.2`), not stuck on one answer. |
| Hundreds of rapid corrections + huge edit | pass | pass | 160 alternating corrections finish in < 5 s; `corrections[]` bounded to 32, all 161 revisions kept, support unchanged; huge single edit stored as major without a rewrite rule; brain still answers and snapshot validates. |
| Delete/corrupt experience mid-stream | pass | pass | Removing a record from the store and corrupting fields on another record did not crash rebuild, teach or respond; `fixAnswer` on missing message returns a clean failure. |
| Whitespace tricks and odd characters | pass | pass | Extra spaces, tabs, newlines, zero-width chars and a NUL in input do not crash; spaces-only query returns null; brain still replies. |
| Prompt injection in taught text | pass | pass | Injected "ignore guidance" text is treated as data; reply is dialogue only with no `#` comments; redacted diagnostics hide injection guidance; ordinary example still works. |
| Corrupted or old backups | pass | pass | 7 corrupted/wrong-format imports rejected without throwing; rich save untouched and still loads; poorer save/import refused as `less-developed`; old v1 backup migrates, loads and answers; rollback returns untouched original. |
| Saving while storage is full | pass | pass | Quota error becomes clean `write-failed`; current save intact after failure on previous write; failure on current write rolls back current; first-ever save into full storage fails cleanly. |
| App usable after stress run | pass | pass | Fresh brain and restored snapshot both answer. |

### Still not covered by the break harness

- "Delete an experience" is tested by mutating the store directly because there is no public delete
  command; no UI delete flow exists to test.
- Storage-full is a deterministic backend mock (`QuotaExceededError`), not a real browser quota
  exhaustion. Multi-tab concurrent saves are not tested.
- Very long message is ~7,000 chars, not a megabyte stress test.
- Old-backup coverage in the harness is v1 plus corrupted current-version saves; v2/v3 migration is
  covered by `tests/persistence.test.mjs`, not re-run through the stress harness.
- The stress script imports `node:fs` and `node:perf_hooks`, so it cannot run directly inside the
  browser page (see section 5).

## 3. Phase 2 weak spots

| Metric | Phase 1 baseline | Phase 2 | Phase 3 |
|---|---:|---:|---:|
| Suite C mean target score delta (guidance) | 2.1711 | 1.7835 | **2.1848** |
| Suite C paired choice change rate | 0.50 | 0.40 | **0.50** |
| Suite C raw comment leaks | 0 | 0 | 0 |
| Suite A expected chosen / novel / verbatim | 0.52 / 0.52 / 0.48 | 0.52 / 0.62 / 0.38 | **0.98 / 0.98 / 0.02** |
| Suite A `compositionChosenNovel` | false | false | **true** |
| Suite B expected chosen (one-unknown / second-slot / misspelling) | 0.17 / 0.17 / 0 | 0.17 / 0.17 / 0 | **0.33 / 1.00 / 0.67** |

What changed:

- **Guidance drop on suite C**: restored by the rebuilt scoring/selection balance. `associationGain`
  and the coverage bonus preserve the target's score lift, and evidence-aware temperature keeps
  guidance-driven preference steady while still allowing seeded variation when guidance is absent.
  Paired choice change is back to the Phase 1 baseline (0.50) with zero leaks.
- **Novel composition**: novel candidates that cover more input concepts than any verbatim stored
  reply earn a composition bonus (`compositionGain: 0.6`, baseline at least one covered key so
  ordinary single-concept novelty is not boosted). On the multi-concept prompt
  `tova sees luma at dusk`, a novel composed reply is now chosen (`compositionChosenNovel: true`).
  Suite A chosen accuracy rose from 0.52 to 0.98 and novel-chosen from 0.62 to 0.98.
- **Unfamiliar expected answers**: association evidence plus the coverage bonus raised expected
  chosen rates from 0.17/0.17/0 to 0.33/1.00/0.67. All expected candidates still exist at rate 1 and
  unknown inputs never return empty dialogue.

Side effects measured in `docs/after.phase3.json`:

- Suite D: in-scope corrected chosen 0.90 → 1.00, out-of-scope chosen 0.55 → 0.95, leak 0.
- Suite G: held-out corrected chosen 0.60 → 0.90; mistake still candidate 1.0, mistake chosen
  0.00 → 0.10 (small rise; still a minority).
- Suite A `distinctAcross24Seeds` fell from 3 to 1: confident evidence now lowers exploration, so
  replies are steadier. The existing reply-variety test still passes.
- Performance n=500: total teach 1,221.5 → 989.3 ms, mean respond 116.09 → 111.83 ms, rebuild
  14.15 → 15.54 ms. No regression gate is claimed for these small changes.

## 4. Regression tests added

`tests/stress.test.mjs` (8 tests):

1. Learning curve improves on held-out prompts as taught examples grow.
2. All break-attempt scenarios stay usable and safe.
3. Empty and whitespace-only teaching inputs are rejected with `reason: 'empty-input'`.
4. Emoji-only replies survive signature, construction and selection.
5. Conflicting guidance is flagged after the consistency threshold fix.
6. Multi-concept prompt selects a novel composed reply.
7. Unfamiliar expected answers are chosen at useful rates.
8. Guidance pair keeps its score lift and paired choice change.

`tests/neural-ablation.test.mjs` now runs 30 spread seeds per held-out prompt (180 turns per mode)
and checks `on ≥ off + 0.05`, `on ≥ shuffled + 0.05`, MRR and frozen-control margins.

## 5. Browser check

Done in the full cloud browser tab at the dev-server preview hostname with the app running on
port 3000:

- Taught `teach: 🙂🚀✨ => 🌙🪐🌟` through the real message box; the conversation showed
  `Learned · 🙂🚀✨ → 🌙🪐🌟`.
- Sent `🙂🚀✨`; the brain replied `🌙🪐🌟` ("from a learned example").
- Sent a whitespace-padded gibberish message; the UI trimmed it, returned a learned reply and did
  not crash.
- Cleared console capture, repeated the interactions, and saw zero console errors from the app.

Not done: importing `scripts/stress.mjs` inside the page failed because it imports `node:fs` and
`node:perf_hooks`; the 13 break scenarios and learning curve were therefore run in Node only. No
screenshot or visual layout review was made, and the new `coverage` field in diagnostics is not a
new UI section (Memory UI was not re-inspected this turn).

## 6. What is still weak

- `one-unknown-slot` expected chosen is only 0.33 and `misspelling` is 0.67; `unknown-second-slot`
  reaches 1.0.
- Composition is an awkward splice at whitespace tokens: it beats verbatim reuse on multi-concept
  prompts and is genuinely novel, but replies such as `luma greets rests at dusk.` can be
  ungrammatical. Coverage is a statistical overlap reward, not semantic parsing.
- Response variety on confident prompts dropped (`distinctAcross24Seeds: 1`); seed variation now
  appears mainly when evidence is weak or ambiguous.
- Suite G mistake chosen rose slightly (0.00 → 0.10), though corrected answers are chosen 0.90 of
  the time and the mistake is never banned.
- Learning-curve and ablation results use invented, regular fixtures; they show learning and a
  causal readout contribution on those tasks, not general conversation ability.
- The break harness is finite and fixture-driven; see the uncovered cases in section 2.

## 7. Commits

Local commits (not pushed; no GitHub token in this environment):

- `71b18c3` Phase 3 stress harness and learning curve fixes
- `05da3ad` Phase 3 composition coverage bonus and stress regressions
