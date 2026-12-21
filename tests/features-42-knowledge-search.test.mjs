// Phase 42: search learned knowledge, filters, warnings, bounded pins and lazy UI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Brain } from '../src/brain.js';
import { BrainStorage, MemoryBackend, validateSave, exportBackup, importBackup } from '../src/persistence.js';
import { FEATURE_KEYS } from '../src/features.js';
import { FEATURE_GROUPS, featureReadout } from '../src/feature-catalog.js';
import { KNOWLEDGE_BOUNDS, KNOWLEDGE_KINDS, sanitizeKnowledgeState, validateKnowledgeState } from '../src/knowledge.js';

const T0 = '2026-12-21T10:00:00.000Z';
const T1 = '2026-12-21T10:00:05.000Z';
const clone = x => JSON.parse(JSON.stringify(x));

function fixture(seed = 42) {
  const b = new Brain({ seed });
  b.teach({ input: 'zumi counts blue stones', replyText: 'piko stacks smooth pebbles', now: T0 });
  b.teach({ input: 'vora paints clay bowls', replyText: 'luma dries tall cups', now: T0 });
  b.teach({ input: 'the kora stone is heavier than the veko feather', replyText: 'the kora stone is heavier', now: T0 });
  b.teach({ input: 'the veko feather is heavier than the tavi leaf', replyText: 'the veko feather is heavier', now: T0 });
  b.teach({ input: 'the kora stone weighs 12 kg', replyText: '12 kg', now: T0 });
  b.teach({ input: 'kora is a bird', replyText: 'kora is a bird', now: T0 });
  b.teach({ input: 'mira watches', replyText: 'mira watches sky', now: T0 });
  const reply = b.respond('mira watches', { seed: 1, now: T0 });
  const user = b.chat.find(m => m.role === 'user');
  assert.equal(user?.text, 'mira watches');
  const fixed = b.fixAnswer({ messageId: reply.id, text: 'mira watches stars', now: T1 });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.changed, true);
  return b;
}

function itemText(item) {
  return [item.title, item.preview, item.input, item.reply, item.fullText, item.why, ...item.builtFrom].join(' ');
}

test('phase 42 search finds taught, fixed, fact, chain, conversation and word items by visible text only', () => {
  const b = fixture();

  const taught = b.knowledgeSearch({ query: 'blue stones' });
  const taughtItem = taught.items.find(i => i.kind === 'taught' && /zumi counts blue stones/.test(i.title));
  assert.ok(taughtItem, 'taught pair is found by its typed input');
  assert.equal(taughtItem.preview, 'piko stacks smooth pebbles');
  assert.ok(taughtItem.history.length >= 1, 'taught item reuses Phase 41 history');
  assert.match(taughtItem.why, /because you taught this pair/i);

  const unrelated = b.knowledgeSearch({ query: 'clay bowls' });
  assert.ok(unrelated.items.length >= 1, 'unrelated item is found only by its own words');
  assert.equal(unrelated.items.some(i => /zumi counts blue stones|piko stacks smooth pebbles/.test(itemText(i))), false, 'unrelated items are not returned');

  const fixed = b.knowledgeSearch({ query: 'stars' });
  const fixedItem = fixed.items.find(i => i.kind === 'fixed');
  assert.ok(fixedItem, 'fixed reply is found by its corrected visible text');
  assert.equal(fixedItem.title, 'mira watches');
  assert.match(fixedItem.preview, /mira watches stars/);
  assert.ok(fixedItem.layers.length >= 2, 'fixed reply includes its layers');
  assert.ok(fixedItem.warningReasons.includes('has a correction'));
  assert.ok(fixedItem.history.some(h => h.kind === 'fix'), 'fixed item reuses the fix history entry');
  assert.match(fixedItem.why, /corrected reply/i);
  assert.match(fixedItem.builtFrom.join(' '), /Earlier reply: "mira watches sky"/);
  assert.match(fixedItem.builtFrom.join(' '), /Layer:/);

  const fact = b.knowledgeSearch({ query: 'heavier', kind: 'fact' });
  assert.ok(fact.items.length >= 2, 'comparison facts are found by their visible wording');
  assert.ok(fact.items.every(i => i.kind === 'fact' && /heavier/.test(i.searchText)));
  const categoryFact = b.knowledgeSearch({ query: 'bird', kind: 'fact' }).items.find(i => /kora is a bird/.test(i.title));
  assert.ok(categoryFact, 'category fact is searchable');
  assert.match(categoryFact.typeLabel, /Category/i);
  assert.match(categoryFact.why, /places "kora" in "a bird"/);
  assert.ok(categoryFact.builtFrom.some(line => /From your example/.test(line)), 'fact shows lineage');
  const quantityFact = b.knowledgeSearch({ query: '12 kg', kind: 'fact' }).items.find(i => /12 kg/.test(i.title));
  assert.ok(quantityFact, 'quantity fact is searchable');

  const chain = b.knowledgeSearch({ query: 'tavi leaf', kind: 'chain' });
  assert.equal(chain.items.length >= 1, true, 'derived comparison chain is searchable by visible wording');
  const chainItem = chain.items[0];
  assert.match(chainItem.title, /kora stone.*tavi leaf/);
  assert.ok(chainItem.builtFrom.filter(line => /^Fact:/.test(line)).length >= 2);
  assert.match(chainItem.why, /chain joins 2 facts/i);
  assert.match(chainItem.fullText, /Then:/);

  const conversation = b.knowledgeSearch({ query: 'stars', kind: 'conversation' });
  assert.ok(conversation.items.some(i => i.typeLabel === 'Corrected reply' && /stars/.test(i.title)));
  const userTurn = b.knowledgeSearch({ query: 'mira watches', kind: 'conversation' }).items.find(i => i.typeLabel === 'Your message');
  assert.ok(userTurn, 'user conversation turn is searchable by the typed text');
  assert.match(userTurn.fullText, /^You: mira watches$/);
  assert.ok(userTurn.at || userTurn.turn != null, 'conversation shows a time or turn');
  const brainTurn = b.knowledgeSearch({ query: 'stars', kind: 'conversation' }).items.find(i => i.typeLabel === 'Corrected reply');
  assert.ok(brainTurn.warningReasons.includes('reply was corrected'));
  assert.match(brainTurn.why, /You corrected this reply/);

  const word = b.knowledgeSearch({ query: 'bird', kind: 'word' }).items.find(i => i.title === 'bird');
  assert.ok(word, 'category word is searchable');
  assert.equal(word.typeLabel, 'Category word');
  assert.match(word.why, /category term/i);
  assert.ok(word.builtFrom.some(line => /Category fact/.test(line)));
  const plainWord = b.knowledgeSearch({ query: 'pebbles', kind: 'word' }).items.find(i => i.title === 'pebbles');
  assert.ok(plainWord, 'learned word is searchable');
  assert.equal(plainWord.typeLabel, 'Learned word');

  // Internal keys, ids and record ids are not searchable text.
  for (const key of ['exp_1', 'recordId', 'subjectKey', 'h_1', 'layer_1', 'fixAnswer']) {
    assert.equal(b.knowledgeSearch({ query: key }).total, 0, 'internal key must not match: ' + key);
  }
  // Search input is capped and empty search does no item work.
  const long = b.knowledgeSearch({ query: 'z'.repeat(KNOWLEDGE_BOUNDS.maxQueryLength + 40) });
  assert.equal(long.query.length, KNOWLEDGE_BOUNDS.maxQueryLength);
  const empty = b.knowledgeSearch({ query: '   ' });
  assert.equal(empty.total, 0);
  assert.equal(empty.items.length, 0);
});

test('phase 42 filters narrow by kind and the warning/conflict filter works', () => {
  const b = fixture();
  const all = b.knowledgeSearch({ query: 'kora' });
  assert.ok(all.total >= 4, 'broad query has several kinds');
  for (const kind of KNOWLEDGE_KINDS) {
    const filtered = b.knowledgeSearch({ query: 'kora', kind });
    assert.ok(filtered.items.every(i => i.kind === kind), 'kind filter only returns ' + kind);
    assert.ok(filtered.total <= all.total);
  }
  assert.ok(b.knowledgeSearch({ query: 'kora', kind: 'word' }).items.some(i => i.title === 'kora'));
  assert.ok(b.knowledgeSearch({ query: 'kora', kind: 'fact' }).items.every(i => i.kind === 'fact'));
  assert.ok(b.knowledgeSearch({ query: 'kora', kind: 'chain' }).items.every(i => i.kind === 'chain'));
  assert.equal(b.knowledgeSearch({ query: 'kora', kind: 'conversation' }).items.every(i => i.kind === 'conversation'), true);

  const fixedAll = b.knowledgeSearch({ query: 'mira watches' });
  const fixedOnly = b.knowledgeSearch({ query: 'mira watches', kind: 'fixed' });
  const conversationOnly = b.knowledgeSearch({ query: 'mira watches', kind: 'conversation' });
  assert.ok(fixedOnly.total >= 1 && fixedOnly.total < fixedAll.total, 'fixed filter narrows the results');
  assert.ok(conversationOnly.total >= 1 && conversationOnly.total < fixedAll.total, 'conversation filter narrows the results');
  assert.ok(fixedOnly.items.every(i => i.kind === 'fixed'));
  assert.ok(conversationOnly.items.every(i => i.kind === 'conversation'));

  // Corrections and corrected chat turns carry warnings.
  const warned = b.knowledgeSearch({ query: 'stars', warningOnly: true });
  assert.ok(warned.total >= 2, 'warning filter finds fixed reply and corrected turn');
  assert.ok(warned.items.every(i => i.warning === true && i.warningReasons.length > 0));
  assert.ok(warned.items.some(i => i.kind === 'fixed'));
  assert.ok(warned.items.some(i => i.kind === 'conversation'));
  assert.equal(warned.items.some(i => i.kind === 'word'), false, 'plain word without a warning is filtered out');

  // Conflicting replies are flagged on both taught records.
  const conflict = new Brain({ seed: 42 });
  conflict.teach({ input: 'zumi counts stones', replyText: 'piko stacks pebbles', now: T0 });
  conflict.teach({ input: 'zumi counts stones', replyText: 'sora paints boats', now: T0 });
  const conflictWarn = conflict.knowledgeSearch({ query: 'zumi', warningOnly: true });
  assert.equal(conflictWarn.items.filter(i => i.kind === 'taught').length, 2);
  assert.ok(conflictWarn.items.every(i => i.warningReasons.includes('conflicting replies')));
  assert.equal(conflictWarn.items.some(i => i.kind === 'word'), false);
  const noWarn = conflict.knowledgeSearch({ query: 'zumi', warningOnly: false });
  assert.ok(noWarn.items.some(i => i.kind === 'word' && i.warning === false));
});

test('phase 42 pin, reload, unpin round trip, bounds and clear refusal', () => {
  const b = fixture();
  const results = b.knowledgeSearch({ query: 'kora', limit: 40 });
  assert.ok(results.total >= 8, 'fixture has enough items for pin bounds: ' + results.total);
  const firstId = results.items[0].id;
  assert.equal(validateSave(b.snapshot()).ok, true);

  const pinned = b.pinKnowledge(firstId);
  assert.equal(pinned.ok, true);
  assert.equal(pinned.pinned, true);
  assert.deepEqual(b.knowledgePins(), [firstId]);
  assert.equal(b.snapshot().knowledge.pins[0], firstId);
  assert.equal(validateSave(b.snapshot()).ok, true);
  assert.equal(featureReadout(b, 'knowledgeSearch'), 'on · 1 pinned');
  assert.equal(b.pinKnowledge(firstId).already, true, 'pinning twice is idempotent');

  const backend = new MemoryBackend();
  const storage = new BrainStorage(backend);
  assert.equal(storage.save(b.snapshot()).ok, true);
  const loaded = storage.load();
  assert.equal(loaded.ok, true);
  const reloaded = Brain.fromSave(loaded.save);
  assert.deepEqual(reloaded.knowledgePins(), [firstId]);
  const reSearch = reloaded.knowledgeSearch({ query: 'kora', limit: 40 });
  assert.equal(reSearch.items[0].id, firstId, 'pinned item stays at the top of results');

  const backupText = exportBackup(b.snapshot());
  const imported = importBackup(backupText);
  const restored = Brain.fromSave(imported.save);
  assert.deepEqual(restored.knowledgePins(), [firstId], 'pins survive export and import');

  const unpinned = b.unpinKnowledge(firstId);
  assert.equal(unpinned.ok, true);
  assert.equal(unpinned.removed, true);
  assert.deepEqual(b.knowledgePins(), []);
  const afterReload = Brain.fromSave(clone(b.snapshot()));
  assert.deepEqual(afterReload.knowledgePins(), [], 'unpin survives reload');

  // Fill to the documented cap and refuse the next pin without changing state.
  const ids = [];
  for (const query of ['kora', 'mira', 'blue stones', 'heavier', 'bird', 'pebbles', 'sky', 'clay bowls']) {
    for (const item of b.knowledgeSearch({ query, limit: 40 }).items) {
      if (!ids.includes(item.id)) ids.push(item.id);
      if (ids.length >= KNOWLEDGE_BOUNDS.maxPins + 1) break;
    }
    if (ids.length >= KNOWLEDGE_BOUNDS.maxPins + 1) break;
  }
  assert.ok(ids.length >= KNOWLEDGE_BOUNDS.maxPins + 1, 'enough real items for the over-limit test');
  for (let i = 0; i < KNOWLEDGE_BOUNDS.maxPins; i++) {
    const res = b.pinKnowledge(ids[i]);
    assert.equal(res.ok, true, 'pin ' + i + ' succeeds: ' + JSON.stringify(res));
  }
  assert.equal(b.knowledgePins().length, KNOWLEDGE_BOUNDS.maxPins);
  const before = clone(b.snapshot());
  const over = b.pinKnowledge(ids[KNOWLEDGE_BOUNDS.maxPins]);
  assert.equal(over.ok, false);
  assert.equal(over.reason, 'pin-limit');
  assert.match(over.message, new RegExp(String(KNOWLEDGE_BOUNDS.maxPins)));
  assert.match(over.message, /Unpin/i);
  assert.deepEqual(b.snapshot(), before, 'refused over-limit pin leaves state untouched');
  assert.equal(validateSave(b.snapshot()).ok, true);

  // Validator rejects bad state; sanitizer and restorer clamp to shared bounds.
  const tooMany = clone(b.snapshot());
  tooMany.knowledge.pins = Array.from({ length: KNOWLEDGE_BOUNDS.maxPins + 1 }, (_, i) => 'word:extra' + i);
  assert.equal(validateSave(tooMany).ok, false);
  assert.match(validateKnowledgeState(tooMany.knowledge), /invalid/i);
  const duplicate = clone(b.snapshot());
  duplicate.knowledge.pins = [ids[0], ids[0]];
  assert.equal(validateSave(duplicate).ok, false);
  const tooLong = clone(b.snapshot());
  tooLong.knowledge.pins = ['x'.repeat(KNOWLEDGE_BOUNDS.maxPinIdLength + 1)];
  assert.equal(validateSave(tooLong).ok, false);
  const badShape = clone(b.snapshot());
  badShape.knowledge.extra = true;
  assert.equal(validateSave(badShape).ok, false);
  const dirty = Array.from({ length: KNOWLEDGE_BOUNDS.maxPins + 5 }, (_, i) => i % 2 ? 'word:ok' + i : 'bad id ' + i);
  const clean = sanitizeKnowledgeState({ pins: dirty });
  assert.ok(clean.pins.length <= KNOWLEDGE_BOUNDS.maxPins);
  assert.ok(clean.pins.every(id => /^[A-Za-z0-9_.:~%-]+$/.test(id)));
  assert.equal(new Set(clean.pins).size, clean.pins.length);
  b.knowledgeState = { pins: dirty };
  const dirtySnap = b.snapshot();
  assert.ok(dirtySnap.knowledge.pins.length <= KNOWLEDGE_BOUNDS.maxPins);
  assert.equal(validateSave(dirtySnap).ok, true);
  const restoredDirty = Brain.fromSave(clone(dirtySnap));
  assert.equal(validateSave(restoredDirty.snapshot()).ok, true);

  // Old saves without knowledge still load.
  const oldSave = clone(b.snapshot());
  delete oldSave.knowledge;
  assert.equal(validateSave(oldSave).ok, true);
  assert.deepEqual(Brain.fromSave(clone(oldSave)).knowledgePins(), []);

  // Pins do not break exact undo and stay intact through undo.
  const c = new Brain({ seed: 42 });
  c.teach({ input: 'zumi counts stones', replyText: 'piko stacks pebbles', now: T0 });
  const pinId = c.knowledgeSearch({ query: 'zumi' }).items[0].id;
  assert.equal(c.pinKnowledge(pinId).ok, true);
  assert.equal(c.undoHistory().ok, true);
  assert.deepEqual(c.knowledgePins(), [pinId], 'undo keeps pins');
});

test('phase 42 answers and eval outputs are unaffected with pins present', () => {
  const a = fixture(7);
  const b = fixture(7);
  const beforePin = clone(b.snapshot({ includeKnowledge: false }));
  const pins = b.knowledgeSearch({ query: 'kora', limit: 40 }).items.slice(0, 3);
  for (const item of pins) assert.equal(b.pinKnowledge(item.id).ok, true);
  assert.deepEqual(b.snapshot({ includeKnowledge: false }), beforePin, 'pins change no learning state');
  assert.deepEqual(b.listFacts(), a.listFacts());
  const historyShape = list => list.map(e => ({ id: e.id, kind: e.kind, input: e.input, reply: e.reply, detail: e.detail, status: e.status }));
  assert.deepEqual(historyShape(b.historyList()), historyShape(a.historyList()));
  assert.deepEqual(b.stats().history, a.stats().history);
  const prompts = [
    'zumi counts blue stones', 'What is the kora stone heavier than?', 'kora is a bird',
    'mira watches', 'What is the kora stone made of?', 'an unknown prompt'
  ];
  for (const prompt of prompts) {
    const ra = a.respond(prompt, { seed: 9, now: T1 });
    const rb = b.respond(prompt, { seed: 9, now: T1 });
    assert.equal(rb.text, ra.text, 'pin presence changed reply for: ' + prompt);
    assert.equal(rb.kind, ra.kind);
  }
  assert.deepEqual(b.listFacts(), a.listFacts(), 'asking with pins changes no facts');
  assert.deepEqual(historyShape(b.historyList()), historyShape(a.historyList()), 'asking with pins changes no history');
  assert.equal(b.stats().experiences, a.stats().experiences);
  // Feature off stops searching and pinning but keeps pins for later.
  b.setFeature('knowledgeSearch', false);
  assert.equal(featureReadout(b, 'knowledgeSearch'), 'off · 3 pinned');
  const off = b.knowledgeSearch({ query: 'kora' });
  assert.equal(off.ok, false);
  assert.equal(off.reason, 'feature-off');
  assert.equal(off.items.length, 0);
  assert.equal(b.pinKnowledge('word:kora').ok, false);
  b.setFeature('knowledgeSearch', true);
  assert.equal(b.knowledgeSearch({ query: 'kora' }).ok, true);
});

test('phase 42 fuzz: pins and searches mixed into learning stay valid and bounded', () => {
  let seed = 42;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const pick = arr => arr[Math.floor(rand() * arr.length)];
  let b = new Brain({ seed: 42 });
  let searchOk = 0, pinOk = 0, pinRefused = 0, unpinOk = 0, undoOk = 0, undoRefused = 0;
  for (let i = 0; i < 80; i++) {
    const op = pick(['teach', 'teach', 'feature', 'undo', 'reload', 'respond', 'guidance', 'search', 'search', 'pin', 'pin', 'unpin']);
    if (op === 'teach') {
      const res = b.teach({ input: 'kavo ' + pick(['likes', 'sees', 'holds']) + ' luma ' + i, replyText: 'ren ' + pick(['paints', 'counts', 'tends']) + ' sora ' + i, now: T0 });
      assert.equal(res.ok, true);
    } else if (op === 'feature') {
      const key = pick(['neurochemistry', 'layeredreplies', 'conversationallearning', 'knowledgeSearch']);
      b.setFeature(key, !b.settings.features[key]);
    } else if (op === 'respond') {
      b.respond('kavo likes luma 0', { seed: 1, now: T1 });
    } else if (op === 'guidance') {
      const rec = b.store.all().find(r => r.kind !== 'equivalence' && !r.withdrawn);
      if (rec) b.addGuidance({ experienceId: rec.id, text: '# note ' + i, now: T1 });
    } else if (op === 'search') {
      const query = pick(['kavo', 'luma', 'ren', 'sora', 'note', 'paints', 'counts', 'a']);
      const kind = pick(['all', ...KNOWLEDGE_KINDS]);
      const res = b.knowledgeSearch({ query, kind, warningOnly: rand() < 0.25, limit: 40 });
      if (b.settings.features.knowledgeSearch) {
        assert.equal(res.ok, true);
        assert.ok(res.items.length <= KNOWLEDGE_BOUNDS.maxResults);
        assert.ok(res.items.every(item => kind === 'all' || item.kind === kind));
        assert.ok(res.items.every(item => !res.warningOnly || item.warning));
        searchOk++;
      } else {
        assert.equal(res.ok, false);
        assert.equal(res.reason, 'feature-off');
      }
    } else if (op === 'pin') {
      const res = b.knowledgeSearch({ query: pick(['kavo', 'luma', 'ren', 'sora', 'note']), limit: 40 });
      const candidate = res.items.length && rand() < 0.85 ? pick(res.items) : null;
      const id = candidate ? candidate.id : (b.knowledgePins()[0] || 'word:missing');
      const beforePins = clone(b.knowledgePins());
      const beforeSnapshot = clone(b.snapshot());
      const out = b.pinKnowledge(id);
      if (out.ok) {
        pinOk++;
        assert.ok(b.knowledgePins().length <= KNOWLEDGE_BOUNDS.maxPins);
        assert.ok(b.knowledgePins().includes(id));
      } else {
        pinRefused++;
        assert.equal(typeof out.reason, 'string');
        assert.equal(typeof out.message, 'string');
        assert.ok(out.message.length > 0);
        assert.deepEqual(b.knowledgePins(), beforePins, 'refused pin leaves pins untouched');
        assert.deepEqual(b.snapshot(), beforeSnapshot, 'refused pin leaves state untouched');
      }
    } else if (op === 'unpin') {
      const pins = b.knowledgePins();
      const id = pins.length ? pick(pins) : 'word:missing';
      const out = b.unpinKnowledge(id);
      assert.equal(out.ok, true);
      if (out.removed) unpinOk++;
      assert.ok(!b.knowledgePins().includes(id));
    } else if (op === 'undo') {
      const entries = b.historyList();
      const target = entries.length && rand() < 0.75 ? pick(entries).id : null;
      const before = clone(b.snapshot());
      const res = b.undoHistory(target);
      if (res.ok) {
        undoOk++;
        assert.equal(validateSave(b.snapshot()).ok, true);
      } else {
        undoRefused++;
        assert.equal(typeof res.reason, 'string');
        assert.equal(typeof res.message, 'string');
        assert.ok(res.message.length > 0);
        assert.deepEqual(b.snapshot(), before, 'refused undo leaves state untouched');
      }
    } else {
      b = Brain.fromSave(clone(b.snapshot()));
    }
    const snap = b.snapshot();
    const check = validateSave(snap);
    assert.equal(check.ok, true, 'fuzz save invalid at step ' + i + ' (' + op + '): ' + check.error);
    const pins = b.knowledgePins();
    assert.ok(pins.length <= KNOWLEDGE_BOUNDS.maxPins);
    assert.equal(new Set(pins).size, pins.length);
    assert.equal(validateKnowledgeState(snap.knowledge), null);
  }
  assert.ok(searchOk > 0, 'fuzz exercised searches');
  assert.ok(pinOk > 0, 'fuzz exercised successful pins');
  assert.ok(pinRefused > 0, 'fuzz exercised refused pins');
  assert.ok(unpinOk > 0, 'fuzz exercised unpins');
  assert.ok(undoOk > 0 && undoRefused > 0, 'fuzz kept the Phase 41 undo mix');
});

test('phase 42 knowledge panel is lazy, debounced, bounded and wired with readable icons', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const uiSource = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const knowledgeSource = readFileSync(new URL('../src/knowledge.js', import.meta.url), 'utf8');

  assert.equal(FEATURE_KEYS.includes('knowledgeSearch'), true);
  const catalogKeys = FEATURE_GROUPS.flatMap(g => g.items.map(item => item.key));
  assert.equal(catalogKeys.includes('knowledgeSearch'), true);
  const row = FEATURE_GROUPS.flatMap(g => g.items).find(item => item.key === 'knowledgeSearch');
  assert.equal(row.number, '56');
  const flagBrain = new Brain({ seed: 42 });
  assert.equal(flagBrain.settings.features.knowledgeSearch, true);
  assert.equal(featureReadout(flagBrain, 'knowledgeSearch'), 'on · 0 pinned');

  assert.ok(html.includes('id="knowledgeButton"'));
  assert.ok(html.includes('id="knowledgeOpenFromMenu"'));
  assert.ok(html.includes('id="knowledgeDialog"'));
  assert.ok(html.includes('id="knowledgeSearch"'));
  assert.ok(html.includes('id="knowledgeResults"'));
  assert.ok(html.includes('id="knowledgeSummary"'));
  assert.ok(html.includes('id="knowledgeWarnFilter"'));
  const searchInput = html.match(/<input id="knowledgeSearch"[^>]*>/)?.[0] || '';
  assert.match(searchInput, /maxlength="80"/, 'search input has a hard character cap');
  assert.match(searchInput, /type="search"/);
  for (const kind of KNOWLEDGE_KINDS) {
    assert.ok(html.includes('data-kind="' + kind + '"'), 'filter button for ' + kind);
  }
  const knowledgeDialog = html.slice(html.indexOf('<dialog id="knowledgeDialog"'), html.indexOf('<dialog id="settingsDialog"'));
  assert.ok(!knowledgeDialog.includes('—'), 'Knowledge panel has no em dash');
  assert.ok(!knowledgeDialog.includes('&mdash;'), 'Knowledge panel has no em dash entity');
  for (const icon of ['book', 'search', 'pin', 'unpin', 'warning']) {
    assert.ok(html.includes('<symbol id="i-' + icon + '"'), 'missing icon symbol: ' + icon);
  }
  for (const marker of ['id="knowledgeButton"', 'id="historyButton"', 'id="featuresButton"']) {
    const at = html.indexOf(marker);
    const tagStart = html.lastIndexOf('<button', at);
    const tagEnd = html.indexOf('</button>', at);
    const tag = html.slice(tagStart, tagEnd + '</button>'.length);
    assert.match(tag, /aria-label="[^"]+"/, marker + ' has an accessible name');
    assert.match(tag, /title="[^"]+"/, marker + ' has a tooltip');
    assert.match(tag, /<use href="#i-[a-z-]+"/, marker + ' has a readable icon');
  }
  assert.match(uiSource, /\$\('knowledgeButton'\)\.addEventListener\('click', openKnowledge\)/);
  assert.match(uiSource, /function openKnowledge\(\)[\s\S]{0,260}resetKnowledgePanel\(\);[\s\S]{0,100}showModal\(\)/);
  assert.match(uiSource, /function resetKnowledgePanel\(\)[\s\S]{0,400}\$\('knowledgeSearch'\)[\s\S]{0,200}value = ''/, 'opening resets the box without searching');
  assert.match(uiSource, /function runKnowledgeSearch\(\)[\s\S]{0,900}brain\.knowledgeSearch\(/, 'search runs only from runKnowledgeSearch');
  assert.match(uiSource, /maxQueryLength/, 'UI caps the handled query');
  assert.match(uiSource, /setTimeout\(\(\) => \{ knowledgeTimer = null; runKnowledgeSearch\(\); \}, KNOWLEDGE_BOUNDS\.debounceMs\)/, 'typing is debounced');
  assert.match(uiSource, /KNOWLEDGE_BOUNDS\.debounceMs\)/);
  assert.match(knowledgeSource, /KNOWLEDGE_BOUNDS = Object\.freeze\(\{/, 'bounds are shared constants');
  assert.match(knowledgeSource, /sanitizeKnowledgeState\(raw, bounds = KNOWLEDGE_BOUNDS\)/);
  assert.match(knowledgeSource, /validateKnowledgeState\(raw, bounds = KNOWLEDGE_BOUNDS\)/);
  assert.match(css, /\.knowledge-row\{[^}]*overflow-wrap:anywhere/, 'results wrap on a phone');
  assert.match(css, /\.knowledge-filter\{[^}]*min-height:40px/, 'filters keep 40px touch targets');
  assert.match(css, /\.knowledge-open\{[^}]*min-height:40px/, 'result open buttons keep 40px touch targets');
  assert.match(css, /\.knowledge-pin,\.knowledge-back\{[^}]*min-height:40px/, 'pin and back buttons keep 40px touch targets');
});
