import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-02T00:00:00.000Z';

function fixture() {
  const b = new Brain({ seed: 27 });
  b.teach({ input: 'tavi route', replyText: 'tavi north ridge', now: T0 });
  b.teach({ input: 'milo path', replyText: 'silver chime', now: T0 });
  b.teach({ input: 'tavi route', replyText: 'tavi south', now: T0 });
  b.teach({ input: 'sora waits', replyText: 'sora rests cool', now: T0 });
  b.teach({ input: 'pico calls', replyText: 'pico answers warm', now: T0 });
  return b;
}

function run(brain, prompt, seed = 1) {
  const x = Brain.fromSave(clone(brain.snapshot()));
  x.chat = [];
  x.recentOutputs = [];
  const message = x.respond(prompt, { seed });
  return { message, cands: x.lastDiagnostics.candidates, diag: x.lastDiagnostics };
}

test('spaced replay data contract exposes bounded schedule, priorities and intervals', () => {
  const b = fixture();
  const s = b.replaySummary();
  assert.equal(s.mode, 'spaced');
  assert.equal(s.turnCounter, 0);
  assert.equal(s.totalReplays, 0);
  assert.equal(s.entries.length, 5);
  assert.deepEqual(s.bounds, { maxEntries: 64, maxPerTurn: 2, maxReps: 4, baseInterval: 4, maxInterval: 16, gain: 0.25, decay: 0.75 });
  const first = s.entries[0];
  assert.equal(first.docId, 'exp_1');
  assert.equal(first.nextTurn, 4);
  assert.equal(first.interval, 4);
  assert.equal(first.reps, 0);
  assert.equal(first.strength, 0);
  assert.equal(first.priority, 0.75);
  assert.deepEqual(first.reasons, ['underrepresented', 'conflict', 'informative']);
  assert.equal(first.lastReason, 'scheduled');
  const byId = new Map(s.entries.map(e => [e.docId, e]));
  assert.equal(byId.get('exp_1').nextTurn, 4);
  assert.equal(byId.get('exp_2').nextTurn, 5, 'initial schedule is staggered across turns');
  assert.equal(byId.get('exp_3').nextTurn, 6);
  assert.equal(byId.get('exp_2').reasons.includes('conflict'), false);
});

test('spaced replay improves retention against an equally supported rival with feature on', () => {
  const on = fixture();
  const off = Brain.fromSave(clone(on.snapshot()));
  off.setFeature('spacedReplay', false);
  // Three neutral turns advance the schedule; the fourth turn is when exp_1 is due.
  for (let t = 1; t <= 3; t++) {
    on.respond('milo path', { seed: t, now: T0 });
    off.respond('milo path', { seed: t, now: T0 });
  }
  const onSnap = clone(on.snapshot());
  const offSnap = clone(off.snapshot());
  const onCounts = {}, offCounts = {};
  let onCands = null, onDiag = null;
  for (let seed = 1; seed <= 20; seed++) {
    const x = Brain.fromSave(clone(onSnap)); x.chat = []; x.recentOutputs = [];
    const msg = x.respond('tavi route', { seed });
    onCounts[msg.text] = (onCounts[msg.text] || 0) + 1;
    if (seed === 1) { onCands = x.lastDiagnostics.candidates; onDiag = x.lastDiagnostics; }
    const y = Brain.fromSave(clone(offSnap)); y.chat = []; y.recentOutputs = [];
    const om = y.respond('tavi route', { seed });
    offCounts[om.text] = (offCounts[om.text] || 0) + 1;
  }
  assert.ok((onCounts['tavi north ridge'] || 0) >= 18, 'replayed reply is retained: ' + JSON.stringify(onCounts));
  assert.ok((offCounts['tavi south'] || 0) >= 15, 'baseline favors the non-replayed rival: ' + JSON.stringify(offCounts));
  const boosted = onCands.find(c => c.text === 'tavi north ridge');
  const rival = onCands.find(c => c.text === 'tavi south');
  assert.equal(boosted.replayFactor, 1.125);
  assert.equal(boosted.replay.mode, 'spaced');
  assert.equal(boosted.replay.reps, 1);
  assert.equal(boosted.replay.boost, 0.125);
  assert.deepEqual(boosted.replay.matchedDocIds, ['exp_1']);
  assert.equal(rival.replayFactor, 1);
  assert.equal(onDiag.replay.batch.mode, 'spaced');
  assert.equal(onDiag.replay.batch.processed.length, 1);
  assert.equal(onDiag.replayState.totalReplays, 1);
  // Per-turn cap on replay gains means the boost is bounded.
  assert.ok(boosted.replayFactor <= 1.25);
});

test('replayed documents are spaced with growing intervals and bounded repetitions', () => {
  const b = fixture();
  const replays = [];
  for (let t = 1; t <= 20; t++) {
    b.respond('milo path', { seed: t, now: T0 });
    const batch = b.lastDiagnostics.replay.batch;
    assert.ok(batch.processed.length <= 2, 'at most two replays per turn');
    for (const p of batch.processed) {
      replays.push({ turn: t, ...p });
      assert.ok(p.reps >= 1 && p.reps <= 4);
      assert.equal(p.nextTurn, t + p.interval);
      assert.equal(p.interval, Math.min(16, 8 * Math.pow(2, p.reps - 1)));
    }
  }
  assert.ok(replays.length >= 4, 'some spaced replays occurred');
  const seen = new Map();
  for (const r of replays) {
    if (!seen.has(r.docId)) seen.set(r.docId, []);
    seen.get(r.docId).push(r);
  }
  for (const list of seen.values()) {
    assert.ok(list.length <= 4, 'each doc has bounded repetitions');
    for (let i = 1; i < list.length; i++) {
      assert.ok(list[i].interval > list[i - 1].interval || list[i].interval === 16, 'interval grows until capped');
      assert.ok(list[i].turn >= list[i - 1].nextTurn, 'next replay happens no earlier than scheduled');
    }
  }
  const s = b.replaySummary();
  assert.equal(s.totalReplays, replays.length, 'replay count matches processed batch entries');
  assert.ok(s.entries.every(e => e.reps <= 4 && e.interval <= 16));
  assert.ok(s.entries.every(e => e.strength >= 0 && e.strength <= 1));
});

test('spaced replay never mutates stored support, confirmations, revisions or records', () => {
  const b = fixture();
  b.teach({ input: 'milo path', replyText: 'silver chime', now: T0 });
  const recordsBefore = JSON.stringify(b.store.snapshot().records);
  const statsBefore = JSON.stringify({ exp: b.stats().experiences, corr: b.stats().corrections, guide: b.stats().guideLines });
  const hypsBefore = b.hypotheses.length;
  let replayed = 0;
  for (let t = 1; t <= 14; t++) {
    b.respond('pico calls', { seed: t, now: T0 });
    replayed += b.lastDiagnostics.replay.batch.processed.length;
  }
  assert.ok(replayed >= 3);
  assert.equal(JSON.stringify(b.store.snapshot().records), recordsBefore, 'replay leaves store records untouched');
  assert.equal(JSON.stringify({ exp: b.stats().experiences, corr: b.stats().corrections, guide: b.stats().guideLines }), statsBefore);
  assert.ok(b.hypotheses.length >= hypsBefore, 'generated replies remain transient hypotheses');
  assert.ok(b.selfGeneratedTurns >= 14);
});

test('replay scheduling prioritizes informative or corrected docs and stays bounded', () => {
  const b = new Brain({ seed: 53 });
  for (let i = 0; i < 70; i++) {
    b.teach({ input: `item ${i} marker`, replyText: `reply ${i} detail`, now: T0 });
  }
  // Make one doc corrected so it gains the corrected reason without new text.
  const msg = b.respond('item 0 marker', { seed: 1, now: T0 });
  const fix = b.fixAnswer({ messageId: msg.id, text: 'reply zero polished', now: T1 });
  assert.equal(fix.ok && fix.changed, true);
  const s = b.replaySummary();
  assert.ok(s.entries.length <= 64, 'schedule is bounded to maxEntries');
  assert.equal(s.entries.length, 64);
  const corrected = s.entries.find(e => e.docId === fix.record.id);
  assert.ok(corrected, 'corrected doc is scheduled');
  assert.ok(corrected.reasons.includes('corrected'));
  assert.ok(corrected.priority > 0.6);
  assert.ok(s.entries.every(e => e.priority >= 0 && e.priority <= 1));
  const b2 = new Brain({ seed: 59 });
  for (let i = 0; i < 12; i++) b2.teach({ input: `entry ${i} key`, replyText: `value ${i}`, now: T0 });
  let maxBatch = 0;
  for (let t = 1; t <= 6; t++) {
    b2.respond('entry 0 key', { seed: t, now: T0 });
    maxBatch = Math.max(maxBatch, b2.lastDiagnostics.replay.batch.processed.length);
  }
  assert.ok(maxBatch <= 2);
});

test('negative controls: feature off and unrelated tasks stay at equal baseline', () => {
  const b = fixture();
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('spacedReplay', false);
  const s = off.replaySummary();
  assert.equal(s.mode, 'off');
  assert.deepEqual(s.entries, []);
  assert.equal(off.lastDiagnostics, null);
  let sawReplay = false;
  for (let t = 1; t <= 6; t++) {
    const m = off.respond('milo path', { seed: t });
    if (m.text !== 'silver chime') sawReplay = true;
    if (off.lastDiagnostics.replay.mode !== 'off') sawReplay = true;
    if (off.lastDiagnostics.candidates.some(c => c.replayFactor !== 1 || c.replay !== null)) sawReplay = true;
  }
  assert.equal(sawReplay, false, 'no replay effects when disabled');
  // Unrelated task is unaffected on/off at the same turn count.
  const on = fixture();
  for (const brain of [on, off]) {
    for (let t = 1; t <= 2; t++) brain.respond('milo path', { seed: t });
  }
  const onRes = run(on, 'milo path', 9);
  const offRes = run(off, 'milo path', 9);
  assert.equal(onRes.message.text, 'silver chime');
  assert.equal(offRes.message.text, 'silver chime');
  // Before the first due turn, no replay boost is applied.
  const early = run(fixture(), 'tavi route', 1);
  assert.equal(early.diag.replay.batch.processed.length, 0);
  assert.ok(early.cands.every(c => c.replayFactor === 1 && c.replay === null));
});

test('replay state survives save round trips, toggle persistence and rejects malformed schedule', () => {
  const b = fixture();
  for (let t = 1; t <= 4; t++) b.respond('milo path', { seed: t, now: T0 });
  const before = b.replaySummary();
  const snap = clone(b.snapshot());
  const restored = Brain.fromSave(clone(snap));
  assert.deepEqual(restored.replaySummary(), before);
  const batchBefore = b.lastDiagnostics.replay.batch;
  const r1 = run(b, 'tavi route', 3);
  const r2 = run(restored, 'tavi route', 3);
  assert.equal(r1.message.text, r2.message.text);
  assert.deepEqual(r2.cands.map(c => [c.text, c.replayFactor, c.replay?.strength]), r1.cands.map(c => [c.text, c.replayFactor, c.replay?.strength]));
  assert.ok(batchBefore);
  const off = Brain.fromSave(clone(snap));
  off.setFeature('spacedReplay', false);
  const savedOff = Brain.fromSave(clone(off.snapshot()));
  assert.equal(savedOff.settings.features.spacedReplay, false);
  assert.equal(savedOff.replaySummary().mode, 'off');
  assert.deepEqual(savedOff.replaySummary().entries, []);
  const bad = clone(snap);
  bad.replay.entries = Array.from({ length: 65 }, (_, i) => ({ docId: 'exp_' + i, reps: 0, interval: 4, nextTurn: 4, strength: 0, priority: 0.2, reasons: [] }));
  assert.throws(() => Brain.fromSave(bad), /Spaced replay state is invalid/);
  const bad2 = clone(snap);
  bad2.replay.entries[0].strength = 7;
  assert.throws(() => Brain.fromSave(bad2), /Spaced replay state is invalid/);
});

test('guidance stays out of replay and withdrawn evidence leaves the schedule', () => {
  const b = new Brain({ seed: 61 });
  b.teach({ input: 'noro task', replyText: 'noro answer bright\n# hidden guidance detail', now: T0 });
  b.teach({ input: 'noro task', replyText: 'noro answer dark', now: T0 });
  b.teach({ input: 'faro task', replyText: 'faro answer warm', now: T0 });
  const s = b.replaySummary();
  assert.ok(s.entries.length >= 2);
  assert.ok(s.entries.every(e => !('replyKey' in e)));
  assert.equal(JSON.stringify(s).includes('hidden guidance'), false);
  for (let t = 1; t <= 4; t++) b.respond('faro task', { seed: t, now: T0 });
  const wd = b.withdrawExperience('exp_1', { reason: 'retired-replay', now: T1 });
  assert.equal(wd.ok, true);
  assert.equal(b.replaySummary().entries.some(e => e.docId === 'exp_1'), false, 'withdrawn doc is removed from future schedule');
  assert.ok(b.replaySummary().entries.length <= 64);
  const r = run(b, 'faro task', 2);
  assert.ok(r.cands.every(c => !c.replay || !c.replay.matchedDocIds.includes('exp_1')));
  // Honest limit: empty brain has no schedule and no replay factor.
  const empty = new Brain({ seed: 67 });
  assert.equal(empty.replaySummary().entries.length, 0);
  const msg = empty.respond('anything', { seed: 1 });
  assert.equal(empty.lastDiagnostics.replay.mode, 'spaced');
  assert.equal(empty.lastDiagnostics.replay.batch.processed.length, 0);
  assert.ok(msg);
});
