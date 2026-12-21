# Readable brain file (.pnz.json)

Phase 43 adds a readable save file next to the existing `.pnb` backup. The
readable file is plain indented JSON. Two exports of the same brain with the
same export time are byte-identical, and changing the export time changes only
the top `exportedAt` line.

Settings has Export brain and Import brain buttons. The feature flag
`readableBrainFile` (row 57 in Self-learning and control, default on) selects
the format. When it is off, Export brain calls the old `exportBackup` path and
produces the same `.pnb` blob as before, byte for byte.

## Short example

This excerpt shows the shape. Real files also carry every learned item and the
final `exactState` section.

```json
{
  "format": "PNZNextReadableBrain",
  "schema": 1,
  "app": "protoneuronz-next",
  "appVersion": "0.1.0-phase1",
  "exportedAt": "2026-12-21T12:00:00.000Z",
  "counts": {
    "taughtPairs": 7,
    "fixedReplies": 1,
    "facts": 6,
    "categories": 1,
    "quantities": 1,
    "comparisons": 2,
    "chains": 1,
    "layers": 8,
    "words": 24,
    "pins": 2,
    "conversationTurns": 4,
    "dreams": 1
  },
  "taught": [
    {
      "input": "kora is a bird",
      "reply": "kora is a bird",
      "when": "",
      "guidance": [],
      "support": 1
    }
  ],
  "fixed": [
    {
      "input": "mira watches",
      "reply": "mira watches stars",
      "earlierReply": "mira watches sky",
      "when": "",
      "guidance": [],
      "support": 2
    }
  ],
  "facts": [
    {
      "relation": "category",
      "subject": "kora",
      "property": "is",
      "value": "a bird",
      "wording": "kora is a bird"
    }
  ],
  "categories": [{ "subject": "kora", "category": "a bird", "wording": "kora is a bird" }],
  "quantities": [{ "subject": "the kora stone", "value": "12 kg", "wording": "the kora stone weighs 12 kg" }],
  "comparisons": [{ "subject": "the kora stone", "direction": "more", "scale": "heavier", "object": "the veko feather", "wording": "the kora stone is heavier than the veko feather" }],
  "chains": [{ "kind": "Comparison chain", "steps": ["the kora stone is heavier than the veko feather", "the veko feather is heavier than the tavi leaf"] }],
  "layers": [{ "input": "greet the visitor", "reply": "night words", "when": "when I ask at night", "timeOfDay": "", "topic": "", "stage": "" }],
  "words": [{ "word": "bird", "kind": "category" }],
  "pins": [{ "id": "word:bird", "kind": "word", "title": "bird" }],
  "conversation": [{ "role": "user", "text": "mira watches", "at": "2026-12-21T10:00:00.000Z", "kind": "message" }],
  "dreams": [
    {
      "id": "dream_1",
      "title": "Kora Smooth",
      "topic": "The kora stone is smooth?",
      "createdAt": "2026-12-21T10:00:00.000Z",
      "updatedAt": "2026-12-21T10:00:00.000Z",
      "notice": false,
      "sources": ["taught: kora is a bird -> kora is a bird", "word: smooth"],
      "messages": [{ "role": "brain", "text": "The kora stone is smooth?", "at": "2026-12-21T10:00:00.000Z", "kind": "dream-topic", "dream": true }]
    }
  ],
  "exactState": { "format": "PNZNextBrain", "version": 4 }
}
```

The top-level key order is fixed: `format`, `schema`, `app`, `appVersion`,
`exportedAt`, `counts`, then `taught`, `fixed`, `facts`, `categories`,
`quantities`, `comparisons`, `chains`, `layers`, `words`, `pins`,
`conversation`, `dreams`, and `exactState` last. Keys inside `exactState` are sorted, so
the file has no random ids or timestamps beyond `exportedAt`. History entries
and provenance keep the times of the actions the owner actually did.

## What a person can read

Every taught pair and fixed reply keeps the owner's exact `input` and `reply`
text. A fixed reply also shows `earlierReply`. Facts show `subject`,
`property`, `value` and the owner's `wording`; category, quantity and comparison
facts also appear in their own lists. Chains show the taught wording of each
step. Layers keep their `when` circumstance and simple circumstance fields.
Words show the visible word and whether it is learned or a category word. Pins
show the id, kind and title. Conversation turns show role and text. Dreams
show the short title, the dream topic, the learned pieces it was mixed from,
and each message with role, text, time, kind and the dream flag. A notice
dream has an empty title and topic and starts with the system notice.

All text is stored exactly as the owner typed it. The readable lists are rebuilt
from `exactState` on import and compared with the lists in the file, so editing
a readable list without changing the state is refused.

## Lossless state at the end

`exactState` is one section at the end. It carries everything the app needs to
answer exactly as the exported brain did, including the tokenizer, neural
state, experience records, settings, conversation, layers, pins, always
bookkeeping and undo history. Import restores it through the existing
`Brain.fromSave` path, so validation and migration stay shared with old saves.

Two derived or backup areas are left out of `exactState`:

- `continualEvaluation`: automatic checkpoints and rollback copies. They are
  backup data, not learned knowledge, and took most of the old blob size.
- `migration`: bookkeeping about how the save was upgraded. A readable file is
  always the current schema and does not need the upgrade log.

The app rebuilds language caches, fact tables, chains, knowledge search items
and neural readouts from the saved state on import. `exactState` also carries
the full dream state for a lossless round trip. Omitting the checkpoints
means rollback checkpoints do not survive a readable file import; answers,
pins and undo history are unchanged.

## Size and bounds

`BRAIN_FILE_BOUNDS.maxFileBytes` caps the whole file at 2 MB (2,097,152 bytes).
Export refuses with a plain message if the file would be larger. Import checks
the byte size before `JSON.parse`, so an oversized file never reaches the
parser. `parseBrainFile` also checks list limits, text length, guidance line
count, pin ids, numeric support values and the exact state shape with the same
bounds the producer and restorer use.

A real 98-taught-pair brain (the phone speed state: 98 taught pairs, 78 facts,
98 layers, 202 words and 25 chains) exports to **825,906 bytes** (about 807 KB),
which is under the 2 MB cap. The old pretty backup blob for that same state is
3,911,600 bytes, so the readable file is smaller as well as readable.

`exactState` still holds most of the bytes because neural weights and
tokenizer tables are needed for identical answers. The readable part is small
and easy to read. With one dream topic and one dream reply added to that same
phone state, the readable file is 853,655 bytes, about 27.6 KB more; the
without-dream export is 826,070 bytes.

Dreams have their own shared bounds: at most 12 dreams, 150 messages per dream
thread (the same bound as main chat) and 600 dream messages in total. The
producer, save validator, readable file validator and restorer all use the same
bounds. An over-limit dream is refused with a plain message before any change,
and the fuzz test covers mutated dream sections.

## Import, merge and replace

Pick a `.pnz.json` file with Import brain. The dialog shows the file size, when
it was made, app name and version, schema version, item counts by kind, and the
current brain counts and file size before any change. Then choose:

- **Merge into current brain** keeps the current brain's other state, appends
  non-clashing taught pairs and fixed replies with new record ids, adds new
  layers, chat turns, dreams and pins, and remaps pin ids. Dream duplicates
  with the same topic are skipped, and added dreams get new ids within the
  shared dream and message bounds. A direct clash is the same
  normalized input with different normalized reply wording. Existing wording
  wins and each clash is listed with kept and skipped text. Duplicate items are
  skipped. The merged result is checked again against the 2 MB cap.
- **Replace current brain** first shows one more confirmation. Only the confirm
  button calls `replaceBrainFile` with `confirmed: true`. Replace returns a new
  brain from the file and leaves the current brain untouched until the UI adopts
  it.

Refusals leave the current brain byte-identical and say what is wrong: bad
JSON, wrong format, missing or unknown fields, wrong schema version, invalid
export time, bad counts, broken item bounds, invalid pin ids, invalid saved
state, mutated readable sections, or an oversized file. The fuzz test mutates
the exported file in many ways and checks that applying a file never mutates
the current brain and never accepts an invalid save.

## Tests

New tests are in `tests/features-43-brain-file.test.mjs` (8):

- `phase 43 export then import gives the same answers, eval output, pins and history`
- `phase 43 two exports of an unchanged brain are byte-identical and only export time can differ`
- `phase 43 readable file parses as JSON and shows owner text and every learned kind`
- `phase 43 merge adds new items, keeps existing wording on a clash and lists the clash`
- `phase 43 replace needs the second confirmation and does not run without it`
- `phase 43 refused imports leave the brain byte-identical and explain what is wrong`
- `phase 43 fuzz: mutated files never leave a half-applied brain`
- `phase 43 feature flag, icons, import dialog and old blob fallback are wired`

## Limits

- `exactState` is valid JSON but it is still a state block for the app, not a
  file a person reads for pleasure. The readable lists are the human view.
- Merge keeps the current brain's neural weights, settings and derived caches.
  Incoming records and layers are added and rebuilt, so a merged brain can
  answer its learned items but its neural weights are not averaged.
- Clash matching normalizes case and whitespace only, not wording meaning.
- A file bigger than 2 MB is refused, even if it is a valid readable brain.
  The cap keeps imports predictable and memory-bounded.
- The file keeps owner text in plain JSON. It is not encrypted.
- Dream topics are assembled from learned words and owner-taught sentence
  shapes. They can be grammatically odd because no grammar rules are authored
  in code. A dream is always a question, never a claim.
- A Phase 44 dream section adds a `dreams` list and `dreams` count to the file
  and import summary. Tests are in `tests/features-44-dream-topic.test.mjs`
  (8): generation from learned material and the fresh-brain notice, the no
  fixed wording grep guard, question-only honesty, separate thread and
  Knowledge kind with confirmed delete, readable round trip, shared bounds and
  fuzz refusal, identical main chat answers, and the feature flag and UI
  wiring.
