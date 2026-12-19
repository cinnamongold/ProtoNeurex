# Neuromodulator and Brain Chemistry Layer (Owner Extra)

This is an optional bounded layer beyond features 01–40, grounded in the published mechanisms
listed in [CHEMISTRY_RESEARCH.md](CHEMISTRY_RESEARCH.md). It is a proxy model: a small set of
levels modifies real reply selection, learning and neural feedback. It is not a biological
simulation, makes no clinical or real-world claim, and stores no text.

## Feature flag and off switch

- Flag: `neurochemistry` in `src/features.js` (default `true`; 41st key).
- Off in code: `brain.setFeature('neurochemistry', false)`, or set it in `features` on a save.
- When off: the generator uses factor `1` and temperature multiplier `1`; `teach` and
  `fixAnswer` skip chemistry updates and pass legacy neural rewards (`0.8` teach, `1.0` fix);
  `respond` does not tick state; diagnostics show `mode: 'off', active: false, reason: 'feature-off'`.
- Existing saves without a `neurochemistry` block load at baseline, and all prior features remain
  independent and can be turned off.

## State and bounds (`src/chemistry.js`)

State per brain: tonic levels for dopamine, serotonin, acetylcholine and norepinephrine; phasic
dopamine and norepinephrine; expected reward; adaptive learning rate; a bounded event log
(max 24); counters; and the bounds constants. Every numeric field is finite-clamped on restore,
update and tick; no text is stored.

| Quantity | Range / constant | Source next to choice | Honest note |
| --- | --- | --- | --- |
| Tonic baselines | DA 0.5, 5-HT 0.5, ACh 0.35, NE 0.15 | General baseline idea from Grace 1991; Turrigiano & Nelson 2004 | Design-choice set points on a 0–1 scale, not measurements |
| Level bounds | min 0.05 (ACh 0.02, NE 0), max 0.95 | Homeostatic stability: Turrigiano & Nelson 2004; Grace 1991 | Design-choice hard clamps |
| Phasic DA | −0.6..0.6, decay ×0.45 per reply | Phasic/tonic distinction: Grace 1991; RPE: Schultz et al. 1997 | Decay rate is a design choice |
| Expected reward | starts 0.5, range −1..1, update `expected += lr × RPE` | RPE-driven learning: Schultz et al. 1997; Doya 2002 | Starting prior 0.5 and range are design choices |
| Phasic NE | 0..0.8 above baseline, decay ×0.65 per reply | Unexpected-uncertainty reset: Yu & Dayan 2005; Bouret & Sara 2005; Aston-Jones & Cohen 2005 | Decay and burst size are design choices |
| NE reset threshold | absolute RPE ≥ 0.60, burst 0.30–0.85, resets expected reward to 0.5 | Unexpected uncertainty if prediction error is large: Yu & Dayan 2005; Bouret & Sara 2005 | Threshold, burst range and neutral reset value are design choices |
| Learning rate | base 0.18, range 0.06–0.36; `+0.18·|phasic DA| + 0.22·ACh excess + 0.10·phasic NE` | DA RPE, ACh memory-update speed, NE reset: Doya 2002; Schultz et al. 1997; Yu & Dayan 2005 | All gains and bounds are design choices |
| Tonic DA / 5-HT outcome step | `+0.10·RPE` / `+0.08·RPE`, then homeostatic pull | Tonic DA vigour and 5-HT value/patience: Niv et al. 2007; Cools et al. 2011; Miyazaki et al. 2012; Daw et al. 2002; Boureau & Dayan 2011 | Step sizes are design choices |
| ACh encoding gate | novel teach: `+0.12 + 0.35·novelty`; mistake: `+0.15 + 0.35·novelty`; decay ×0.55 per reply | ACh attention/encoding: Hasselmo & Sarter 2011; Yu & Dayan 2005; Doya 2002 | Values and decay are design choices |
| Homeostatic pull | 6% toward baseline per outcome and per reply; phasic decays to zero | Homeostatic plasticity: Turrigiano & Nelson 2004; Grace 1991 | 0.06 and exponential factors are design choices; fixed factors ensure no slow decay |
| Temperature multiplier | `exp(0.55·ΔDA + 0.30·ΔNE − 0.35·Δ5HT − 0.08·ΔACh)`, clamp 0.72–1.38 | DA/NE exploration and 5-HT patience: Doya 2002; Aston-Jones & Cohen 2005; Miyazaki et al. 2012; Cools et al. 2011 | Formula, gains and clamps are design choices |
| Candidate value gate | `1 + 0.45·Δ5HT·(2·support−1) + 0.12·ΔACh·(2·coverage−1)`, clamp 0.88–1.14; `support = min(1, supportDocs/4)`, coverage is 0/1 input overlap | 5-HT value/behavioural inhibition and ACh attention: Cools et al. 2011; Boureau & Dayan 2011; Hasselmo & Sarter 2011 | Formula, gains, denominator and clamps are design choices; at baseline both terms are zero |
| Neural feedback reward | base 0.8 (teach) or 1.0 (fix) `+0.15·ΔDA + 0.20·ΔACh − 0.12·ΔNE`, clamp 0.35–1.0 | Modulators gate plasticity/encoding: Doya 2002; Hasselmo & Sarter 2011; Yu & Dayan 2005 | Gain values are design choices |
| Event log | last 24 events (summary keeps last 8) | Bounded diagnostics design | Design choice |

## What is wired into the real paths

- **Teach (`Brain.teach`)**: computes pre-update input novelty from learned key document counts and
  raises ACh with an `encoding` event. A repeat teach (`deduped`) is a real confirmation: it emits
  a `success` outcome (+RPE, phasic DA, tonic DA/5-HT). A new row also receives a confirmation
  outcome when the scheduler confirmation hook reports success. The neural `_feedback` reward uses
  `chemistryNeuralReward` while the flag is on.
- **Correction (`Brain.fixAnswer`)**: emits a real `failure` outcome (negative RPE, phasic DA,
  lower tonic DA/5-HT, ACh boost and NE reset burst when |RPE| ≥ 0.60) before `_feedback`, then
  passes the chemistry-modulated reward.
- **Reply (`Brain.respond` → `buildCandidates` → `src/generator.js`)**: each turn ticks decay and
  homeostatic relaxation first. Each candidate gets `chemistryFactor` from the serotonin support
  gate and ACh coverage gate; factors are normalized by the strongest candidate so a shared state
  cannot shift all candidates globally. `chemistryFactorNormalized` multiplies candidate `final`.
  The temperature used by seeded selection is multiplied by `chemistryTemperatureMultiplier`.
  Diagnostics expose `reply.chemistry`, `selection.chemistry`, `lastDiagnostics.chemistry`,
  `lastDiagnostics.chemistryTurn`, `lastDiagnostics.chemistrySelection`, and `stats().neurochemistry`.
- **Persistence (`src/persistence.js`)**: optional `neurochemistry` save block; invalid types,
  non-finite/out-of-range values, bad counters or more than 24 events fail validation with
  `Neurochemistry state is invalid`. `Brain.fromSave` restores and re-clamps state.
- **Diagnostics redaction (`src/ui-helpers.js`)**: chemistry blocks are whitelisted to numeric and
  status fields; no dialogue or fixture text is emitted.

## Tests, ablation and study entry

- `tests/chemistry.test.mjs` (8 tests): bounded/NaN/long-run stability (6,000 mixed updates/tick
  plus 6,000 ticks), RPE/reset/encoding unit checks, temperature/gate bounds and identity-off,
  teach wiring and off neutrality, correction reset wiring, ablation with negative controls,
  persistence round-trip and invalid-save rejection, and diagnostics redaction.
- Ablation fixture (`tests/chemistry.test.mjs` and study entry `extra-neuromodulator-chemistry` in
  `scripts/features-study.mjs`): four invented actors support `cobalt shine`, one guided row has
  conflicting guidance toward `amber glow`, and four repeated teach rounds confirm the supported
  rows. Across 32 seeds, the supported-choice rate is **0.9688 on vs 0.1563 off** (31/32 vs 5/32).
  Negative controls: feature-off gives identity factors/temperature and zero state updates; a
  neutral state with the feature on reproduces off choices; without confirmations the chemistry
  layer does not manufacture a support preference; equal-support candidates get equal factors.
- Study output: `docs/features.chemistry.json` (which also contains the complete 01–40 study and
  stress section because the study script runs them all).

## Honest weak points

- This is a bounded proxy, not a spiking or biochemical model. Constants are reasoned design
  choices, not measurements; no parameter was fitted to neural data.
- The ablation fixture is intentionally small and invented. It uses repeated duplicate teaches as
  confirmations and explicit conflicting guidance; the large on-vs-off gap shows the gates and
  temperature act on the real selection path, but it is not evidence of general learning gains.
- Only real signals wired in are teach/confirmation, correction and reply-turn ticks; there is no
  continuous time, no direct measure of surprise from prediction confidence, and the serotonin
  support gate depends on candidate `experienceIds` counts, so it favors replies backed by more
  stored examples rather than verified truth.
- Coverage uses the generator's existing 0/1-ish `candidate.coverage` overlap count, so the ACh
  attention gate is coarse. Candidate factors can only change choices near score ties.
- Parameters are global and hand-set; no per-source tuning or online adaptation of the bounds.
- Long-run stability is guaranteed by clamps and fixed exponential decay, but totals counters grow
  without bound (bounded numeric size in practice; event log is capped).
