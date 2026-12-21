// Phase 41: bounded learning history and safe exact undo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { validateSave } from '../src/persistence.js';
import { FEATURE_KEYS } from '../src/features.js';
import { FEATURE_GROUPS, featureReadout } from '../src/feature-catalog.js';
import { HISTORY_BOUNDS, HISTORY_KINDS, historyEntryText, validateHistoryState } from '../src/history.js';

const T0 = '2026-12-21T10:00:00.000Z';
const T1 = '2026-12-21T10:00:01.000Z';
const T2 = '2026-12-21T10:00:02.000Z';
const T3 = '2026-12-21T10:00:03.000Z';
const clone = x => JSON.parse(JSON.stringify(x));
const stripHistory = snap => { const out = clone(snap); delete out.history; return out; };

function assertEntryShape(entry) {
  assert.ok(HISTORY_KINDS.includes(entry.kind), 'known history kind: ' + entry.kind);
  assert.match(entry.id, /^h_\d+$/);
  assert.equal(Number.isInteger(entry.turn) && entry.turn >= 0, true);
  assert.equal(typeof entry.at, 'string');
  assert.ok(entry.input.length <= HISTORY_BOUNDS.maxTextLength);
  assert.ok(entry.reply.length <= HISTORY_BOUNDS.maxTextLength);
  assert.ok(entry.detail.length <= HISTORY_BOUNDS.maxDetailLength);
  assert.ok(entry.status === 'active' || entry.status === 'undone');
}

test('phase 41 teach then undo restores the exact prior snapshot ignoring the history entry', () => {
  const b = new Brain({ seed: 41 });
  const before = stripHistory(b.snapshot());
  const res = b.teach({ input: 'zumi counts stones', replyText: 'piko stacks pebbles', now: T0 });
  assert.equal(res.ok, true);
  const entries = b.historyList();
  assert.equal(entries.length, 1);
  assertEntryShape(entries[0]);
  assert.equal(entries[0].kind, 'teach');
  assert.equal(entries[0].input, 'zumi counts stones');
  assert.equal(entries[0].reply, 'piko stacks pebbles');
  assert.match(entries[0].detail, /new experience/);
  assert.equal(entries[0].status, 'active');
  assert.ok(entries[0].undo);
  assert.match(historyEntryText(entries[0]), /^You taught "zumi counts stones" on turn \d+$/);
  const afterTeach = b.snapshot();
  assert.equal(validateSave(afterTeach).ok, true);
  const undo = b.undoHistory();
  assert.equal(undo.ok, true);
  assert.equal(undo.undone, true);
  assert.deepEqual(stripHistory(b.snapshot()), before);
  const afterUndo = b.historyList();
  assert.equal(afterUndo.length, 1);
  assert.equal(afterUndo[0].id, entries[0].id);
  assert.equal(afterUndo[0].status, 'undone');
  assert.equal(afterUndo[0].undo, undefined);
  assert.equal(validateSave(b.snapshot()).ok, true);
});

test('phase 41 fix then undo restores the reply and the prior credit state', () => {
  const b = new Brain({ seed: 41 });
  b.teach({ input: 'mira watches', replyText: 'kora tends tavi at noon', now: T0 });
  const reply = b.respond('mira watches', { seed: 1, now: T1 });
  assert.equal(reply.text, 'kora tends tavi at noon');
  const priorReply = reply.text;
  const priorCredit = clone(b.creditState);
  const beforeFix = stripHistory(b.snapshot());
  const fix = b.fixAnswer({ messageId: reply.id, text: 'kora tends tavi at night', now: T2 });
  assert.equal(fix.ok, true);
  assert.equal(fix.changed, true);
  assert.ok(fix.credit.keysAppliedCount > 0, 'the correction applies credit');
  assert.notDeepEqual(b.creditState.totals, priorCredit.totals);
  const fixEntry = b.historyList()[0];
  assertEntryShape(fixEntry);
  assert.equal(fixEntry.kind, 'fix');
  assert.equal(fixEntry.input, 'mira watches');
  assert.match(fixEntry.detail, /revision/);
  assert.match(fixEntry.detail, /credit applied/);
  assert.equal(validateSave(b.snapshot()).ok, true);
  const undo = b.undoHistory();
  assert.equal(undo.ok, true);
  assert.equal(b.chat.find(m => m.id === reply.id).text, priorReply);
  assert.deepEqual(b.creditState, priorCredit);
  assert.deepEqual(stripHistory(b.snapshot()), beforeFix);
  assert.equal(b.historyList()[0].status, 'undone');
  assert.equal(validateSave(b.snapshot()).ok, true);
});

test('phase 41 undo refuses later dependent learning with a clear reason and leaves state untouched', () => {
  const b = new Brain({ seed: 41 });
  const beforeAny = stripHistory(b.snapshot());
  b.teach({ input: 'zumi counts stones', replyText: 'piko stacks pebbles', now: T0 });
  const afterFirst = stripHistory(b.snapshot());
  b.teach({ input: 'tova paints walls', replyText: 'vemi colors doors', now: T1 });
  const [newest, older] = b.historyList();
  const stateBeforeRefusal = clone(b.snapshot());
  const refused = b.undoHistory(older.id);
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'later-dependent-learning');
  assert.match(refused.message, /Cannot undo/);
  assert.match(refused.message, /newer learning/);
  assert.deepEqual(b.snapshot(), stateBeforeRefusal, 'a refused undo must not change state');
  assert.equal(b.historyList().find(e => e.id === older.id).status, 'active');

  // One at a time newest first: undo the newer action, then the older one works.
  assert.equal(b.undoHistory(newest.id).ok, true);
  assert.deepEqual(stripHistory(b.snapshot()), afterFirst);
  const undoOlder = b.undoHistory(older.id);
  assert.equal(undoOlder.ok, true);
  assert.deepEqual(stripHistory(b.snapshot()), beforeAny);

  // A later chat turn changes state, so the older teach cannot be undone.
  const c = new Brain({ seed: 41 });
  c.teach({ input: 'zumi counts stones', replyText: 'piko stacks pebbles', now: T0 });
  c.respond('zumi counts stones', { seed: 1, now: T1 });
  const stateAfterTurn = clone(c.snapshot());
  const refusedTurn = c.undoHistory();
  assert.equal(refusedTurn.ok, false);
  assert.equal(refusedTurn.reason, 'later-dependent-learning');
  assert.match(refusedTurn.message, /Cannot undo/);
  assert.deepEqual(c.snapshot(), stateAfterTurn);
});

test('phase 41 history cap, save reload round trip, bounded text and validation bounds', () => {
  const b = new Brain({ seed: 41 });
  for (let i = 0; i < 13; i++) {
    const res = b.teach({ input: 'zumi counts stones ' + i, replyText: 'piko stacks pebbles ' + i, now: T0 });
    assert.equal(res.ok, true);
  }
  const entries = b.historyList();
  assert.equal(entries.length, HISTORY_BOUNDS.maxEntries);
  assert.equal(entries[0].id, 'h_13');
  assert.equal(entries[entries.length - 1].id, 'h_4');
  assert.equal(b.historySummary().entryCount, HISTORY_BOUNDS.maxEntries);
  assert.equal(validateSave(b.snapshot()).ok, true);

  const long = 'z'.repeat(300);
  const c = new Brain({ seed: 41 });
  c.teach({ input: 'miro holds ' + long, replyText: long, now: T0 });
  const longEntry = c.historyList()[0];
  assert.equal(longEntry.input.length <= HISTORY_BOUNDS.maxTextLength, true);
  assert.equal(longEntry.reply.length <= HISTORY_BOUNDS.maxTextLength, true);
  assert.equal(longEntry.detail.length <= HISTORY_BOUNDS.maxDetailLength, true);
  assert.equal(validateSave(c.snapshot()).ok, true);

  const d = new Brain({ seed: 41 });
  const beforeTeach = stripHistory(d.snapshot());
  d.teach({ input: 'zumi counts stones', replyText: 'piko stacks pebbles', now: T0 });
  const saved = clone(d.snapshot());
  assert.equal(validateSave(saved).ok, true);
  const restored = Brain.fromSave(clone(saved));
  assert.deepEqual(restored.historyList(), d.historyList());
  assert.deepEqual(restored.snapshot().history, saved.history);
  assert.equal(restored.undoHistory().ok, true);
  assert.deepEqual(stripHistory(restored.snapshot()), beforeTeach);
  assert.equal(restored.historyList()[0].status, 'undone');

  const oldSave = clone(saved);
  delete oldSave.history;
  assert.equal(validateSave(oldSave).ok, true);
  const oldRestored = Brain.fromSave(clone(oldSave));
  assert.deepEqual(oldRestored.historyList(), []);

  const tooMany = clone(saved);
  tooMany.history.entries = Array.from({ length: HISTORY_BOUNDS.maxEntries + 1 }, (_, i) => ({
    id: 'h_' + (i + 1), turn: 1, at: T0, kind: 'teach', input: 'a', reply: 'b', detail: 'c', status: 'active'
  }));
  assert.equal(validateSave(tooMany).ok, false);
  assert.match(validateHistoryState(tooMany.history), /invalid/i);

  const tooLong = clone(saved);
  tooLong.history.entries[0].input = 'x'.repeat(HISTORY_BOUNDS.maxTextLength + 1);
  assert.equal(validateSave(tooLong).ok, false);

  const badUndo = clone(saved);
  badUndo.history.entries[0].undo.h = 'not-a-hash';
  assert.equal(validateSave(badUndo).ok, false);
  const badPatch = clone(saved);
  badPatch.history.entries[0].undo.p = { o: [['__proto__', { v: 1 }]] };
  assert.equal(validateSave(badPatch).ok, false);
  const undoneWithPatch = clone(saved);
  undoneWithPatch.history.entries[0].status = 'undone';
  assert.equal(validateSave(undoneWithPatch).ok, false);

  const dirty = new Brain({ seed: 41 });
  dirty.teach({ input: 'zumi counts stones', replyText: 'piko stacks pebbles', now: T0 });
  const raw = clone(saved.history);
  raw.entries = Array.from({ length: 15 }, (_, i) => ({ ...clone(saved.history.entries[0]), id: 'h_' + (i + 1) }));
  raw.entries.forEach(e => { e.input = 'i'.repeat(120); e.reply = 'r'.repeat(120); });
  raw.entries[0].undo = { h: 'bad', p: {} };
  dirty.historyState = raw;
  const snap = dirty.snapshot();
  assert.equal(snap.history.entries.length, HISTORY_BOUNDS.maxEntries);
  assert.equal(snap.history.entries.every(e => e.input.length <= HISTORY_BOUNDS.maxTextLength && e.reply.length <= HISTORY_BOUNDS.maxTextLength), true);
  assert.equal(snap.history.entries[0].undo, undefined);
  assert.equal(validateSave(snap).ok, true);
  const sanitized = Brain.fromSave(clone(snap));
  assert.equal(sanitized.historyList().length, HISTORY_BOUNDS.maxEntries);
  assert.equal(validateSave(sanitized.snapshot()).ok, true);
});

test('phase 41 automatic, guidance, feature, import and restore entries are recorded honestly', () => {
  const b = new Brain({ seed: 41 });
  const teach = b.teach({ input: 'zumi counts stones', replyText: 'piko stacks pebbles', now: T0 });
  const recId = teach.record.id;
  const guidance = b.addGuidance({ experienceId: recId, text: '# keep the answer short', now: T1 });
  assert.equal(guidance.ok, true);
  assert.equal(guidance.changed, true);
  const gEntry = b.historyList()[0];
  assert.equal(gEntry.kind, 'guidance');
  assert.match(historyEntryText(gEntry), /^You added guidance to "zumi counts stones" on turn \d+$/);
  assert.equal(b.undoHistory().ok, true);
  assert.equal(b.historyList()[0].status, 'undone');

  const beforeToggle = stripHistory(b.snapshot());
  b.setFeature('neurochemistry', false);
  const fEntry = b.historyList()[0];
  assert.equal(fEntry.kind, 'feature');
  assert.equal(fEntry.reply, 'neurochemistry');
  assert.equal(fEntry.detail, 'neurochemistry off');
  assert.equal(fEntry.status, 'active');
  assert.match(historyEntryText(fEntry, 'Neurochemistry'), /^You turned "Neurochemistry" off on turn \d+$/);
  const fUndo = b.undoHistory();
  assert.equal(fUndo.ok, true);
  assert.equal(b.settings.features.neurochemistry, true);
  assert.deepEqual(stripHistory(b.snapshot()), beforeToggle);
  assert.equal(b.historyList()[0].status, 'undone');

  const auto = b.teach({ input: 'tova paints walls', replyText: 'vemi colors doors', source: 'conversation-passive', now: T2 });
  assert.equal(auto.ok, true);
  const autoEntry = b.historyList()[0];
  assertEntryShape(autoEntry);
  assert.equal(autoEntry.kind, 'auto');
  assert.match(historyEntryText(autoEntry), /^The brain learned "tova paints walls" from chat on turn \d+$/);
  const autoState = clone(b.snapshot());
  const autoRefused = b.undoHistory(autoEntry.id);
  assert.equal(autoRefused.ok, false);
  assert.equal(autoRefused.reason, 'automatic-learning');
  assert.match(autoRefused.message, /Cannot undo automatic learning/);
  assert.deepEqual(b.snapshot(), autoState);

  const imp = b.recordHistoryEvent({ kind: 'import', input: 'backup.pnb', reply: '', detail: 'backup imported', at: T3 });
  assert.equal(imp.kind, 'import');
  assert.match(historyEntryText(imp), /^You imported a backup on turn \d+$/);
  const impRefused = b.undoHistory(imp.id);
  assert.equal(impRefused.ok, false);
  assert.equal(impRefused.reason, 'import-not-undoable');
  const rest = b.recordHistoryEvent({ kind: 'restore', input: 'cp1', reply: '', detail: 'checkpoint restored: cp1', at: T3 });
  assert.equal(rest.kind, 'restore');
  assert.match(historyEntryText(rest), /^A checkpoint was restored on turn \d+$/);
  const restRefused = b.undoHistory(rest.id);
  assert.equal(restRefused.ok, false);
  assert.equal(restRefused.reason, 'restore-not-undoable');

  // Feature flag: on by default, catalog row 55, live readout, and off stops recording.
  assert.equal(FEATURE_KEYS.includes('historyUndo'), true);
  const catalogKeys = FEATURE_GROUPS.flatMap(g => g.items.map(item => item.key));
  assert.equal(catalogKeys.includes('historyUndo'), true);
  const row = FEATURE_GROUPS.flatMap(g => g.items).find(item => item.key === 'historyUndo');
  assert.equal(row.number, '55');
  const flagBrain = new Brain({ seed: 41 });
  assert.equal(flagBrain.settings.features.historyUndo, true);
  assert.equal(featureReadout(flagBrain, 'historyUndo'), 'on · 0 entries');
  flagBrain.teach({ input: 'zumi counts stones', replyText: 'piko stacks pebbles', now: T0 });
  assert.equal(featureReadout(flagBrain, 'historyUndo'), 'on · 1 entry');
  flagBrain.setFeature('historyUndo', false);
  assert.equal(featureReadout(flagBrain, 'historyUndo'), 'off · 2 entries');
  const countAtOff = flagBrain.historyList().length;
  flagBrain.teach({ input: 'tova paints walls', replyText: 'vemi colors doors', now: T1 });
  assert.equal(flagBrain.historyList().length, countAtOff);
  assert.equal(flagBrain.undoHistory().reason, 'feature-off');
});

test('phase 41 fuzz: mixed learning, feature toggles, reloads and undo calls stay valid and bounded', () => {
  let seed = 41;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const pick = arr => arr[Math.floor(rand() * arr.length)];
  let b = new Brain({ seed: 41 });
  let undoOk = 0, undoRefused = 0;
  for (let i = 0; i < 70; i++) {
    const op = pick(['teach', 'teach', 'feature', 'undo', 'undo', 'reload', 'respond', 'guidance']);
    if (op === 'teach') {
      const res = b.teach({ input: 'kavo ' + pick(['likes', 'sees', 'holds']) + ' luma ' + i, replyText: 'ren ' + pick(['paints', 'counts', 'tends']) + ' sora ' + i, now: T0 });
      assert.equal(res.ok, true);
    } else if (op === 'feature') {
      const key = pick(['neurochemistry', 'layeredreplies', 'factContrast', 'conversationallearning']);
      b.setFeature(key, !b.settings.features[key]);
    } else if (op === 'respond') {
      b.respond('kavo likes luma 0', { seed: 1, now: T1 });
    } else if (op === 'guidance') {
      const rec = b.store.all().find(r => r.kind !== 'equivalence' && !r.withdrawn);
      if (rec) b.addGuidance({ experienceId: rec.id, text: '# note ' + i, now: T1 });
    } else if (op === 'undo') {
      const entries = b.historyList();
      const target = entries.length && rand() < 0.75 ? pick(entries).id : null;
      const before = clone(b.snapshot());
      const res = b.undoHistory(target);
      if (res.ok) {
        undoOk++;
        assert.equal(validateSave(b.snapshot()).ok, true);
        assert.equal(b.historyList().some(e => e.id === res.id && e.status === 'undone'), true);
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
    const entries = b.historyList();
    assert.ok(entries.length <= HISTORY_BOUNDS.maxEntries);
    assert.ok(new Set(entries.map(e => e.id)).size === entries.length);
    for (const entry of entries) assertEntryShape(entry);
    const state = validateHistoryState(snap.history);
    assert.equal(state, null);
  }
  assert.ok(undoOk > 0, 'fuzz exercised successful undos');
  assert.ok(undoRefused > 0, 'fuzz exercised refused undos');
});
