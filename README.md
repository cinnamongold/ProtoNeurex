# Protoneuronz Next — Phase 1

A from-scratch, fully client-side learned brain. No external model, no API, no build step.
See [docs/INVENTORY.md](docs/INVENTORY.md) for the upstream study and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
for owners, interfaces and the phase plan.

## Run

```bash
npm start        # serves the app at http://localhost:3000
npm test         # runs the Node test suite (54 tests)
```

No dependencies are needed. `PORT=8080 npm start` changes the port. Opening `index.html` from a file
will not work because the browser blocks ES modules on `file://`.

## Use

- **+ → Teach an example**: message + reply. Reply lines starting with `#` are guidance comments
  (gray in the editor). Write `\#` for a literal leading `#`. Guidance is stored separately and is
  never shown or retrieved as a reply.
- **+ → Response seeds**: one exchange per line `message → reply`, blank line between conversations;
  follow-up lines use the previous message as context.
- **Chat**: plain messages are answered from learned vocabulary, learned structures and experiences.
  `teach: input => reply` teaches in chat, `a = b` records a word equivalence, `calc: (2+3)*4`
  computes deterministically. An untrained brain shows a status message instead of fake dialogue.
- **Fix this answer**: double-click, double-tap, or focus a brain reply and press Enter. Edit and
  press **Save correction**; optional "Only after the previous message" scopes it to that context.
  **Cancel** changes nothing. The original reply and revision history stay in Memory.
- **Neuron map** (◉): inspect spiking cells, activity and readout weights.
- **Memory** (▤): experiences, revision history, guidance, vocabulary, subword merges, readout and
  last-turn candidate scores.
- **Settings** (⚙): neural mode (`on`, `off`, `frozen`, `shuffled` ablations), gains, save/export
  `.pnb` backup, import, diagnostics `.pnz`, and **Advanced Lab** (stats, real candidate scores,
  debug seed, subword induction, manual network step).

## Files

```
index.html            UI shell (no embedded logic or dialogue)
server.mjs            zero-dependency static server
src/tokenizer.js      expandable reversible subword tokenizer, stable ids, migrations
src/neural.js         spiking network + learned readout + learning feedback
src/guidance.js       # comment parsing, \# escape, line mask for highlighting
src/experiences.js    experience store: taught, corrected, revisions, scope, guidance
src/language.js       derived n-grams, concepts, templates, guidance associations
src/generator.js      candidate construction, scoring, repetition penalty, seeded selection
src/brain.js          orchestrator, commands, correction, snapshots
src/persistence.js    v1→v2→v3 migrations, upstream .pnb adapter, storage guard/rollback
src/ui.js             browser UI, guidance editor, dialogs, neuron map, memory, lab
src/ui-helpers.js     pure UI helpers (seed parser, diagnostics report)
tests/*.test.mjs      Node test suite
docs/                 INVENTORY.md and ARCHITECTURE.md
reference/upstream/   read-only clone of upstream ProtoNeuronz v0.8.14 (never modified)
```

## Saves

Versioned format `PNZNextBrain` v3 in `localStorage`; migrations from v1, v2 and upstream
`ProtoNeuronzBrain` schema 1 are idempotent with rollback. A less-developed save cannot overwrite a
richer one. Nothing is sent off the device.

Phase 1 only. The core overhaul and the 40 background features are planned in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §6.
