import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { validateSave, migrateSave } from '../src/persistence.js';
import { CREDIT_BOUNDS, emptyCreditState, applyCreditAssignments } from '../src/credit.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-02T00:00:00.000Z';

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Several nearby decisions share prompt keys but have distinct 8-key replies,
// so one delayed correction credits three decisions and applies 17 keys.
function wideCreditFixture() {
  const b = new Brain({ seed: 40 });
  const shared = 'tavi tends at noon high north river stone cloud';
  const prompts = Array.from({ length: 5 }, (_, i) => shared + ' u' + i);
  const replies = prompts.map((_, i) => Array.from({ length: 8 }, (_, j) => 'w' + i + 'k' + j).join(' '));
  for (let i = 0; i < prompts.length; i++) {
    for (let k = 0; k < 5; k++) b.teach({ input: prompts[i], replyText: replies[i], now: T0 });
  }
  const msgs = prompts.map(p => b.respond(p, { seed: 1, now: T0 }));
  const target = msgs[2];
  const fix = b.fixAnswer({ messageId: target.id, text: msgs[2].text.replace('w2k7', 'w2kx'), now: T1 });
  return { b, fix };
}

test('phase 40 repro: real delayed correction applying more than 16 keys saves and validates', () => {
  const { b, fix } = wideCreditFixture();
  assert.equal(fix.ok, true);
  assert.equal(fix.changed, true);
  assert.equal(fix.credit.keysAppliedCount, 17, 'real correction path applied more than 16 keys');
  assert.ok(fix.credit.assignments.filter(a => a.credited).length >= 3);
  assert.equal(fix.credit.keysApplied.length, CREDIT_BOUNDS.maxKeysPerEvent);
  assert.deepEqual(fix.credit.keysApplied, ['w1k0', 'w1k1', 'w1k2', 'w1k3', 'w1k4', 'w1k5', 'w1k6', 'w1k7', 'w2k7', 'w3k0', 'w3k1', 'w3k2', 'w3k3', 'w3k4', 'w3k5', 'w3k6']);
  const save = b.snapshot();
  const check = validateSave(save);
  assert.equal(check.ok, true, check.error);
  const migrated = migrateSave(save);
  assert.equal(validateSave(migrated.save).ok, true);
  assert.equal(migrated.save.creditAssignment.events.length, 1);
  assert.equal(migrated.save.creditAssignment.events[0].keysAppliedCount, 17);
  assert.equal(migrated.save.creditAssignment.events[0].keysApplied.length, CREDIT_BOUNDS.maxKeysPerEvent);
  assert.equal(migrated.save.creditAssignment.totals.keysApplied, 17);
  const restored = Brain.fromSave(save);
  assert.equal(JSON.stringify(restored._creditSnapshot()), JSON.stringify(b._creditSnapshot()));
  assert.equal(restored.creditState.last.keysApplied.length, CREDIT_BOUNDS.maxKeysPerEvent);
  assert.equal(restored.creditState.last.keysAppliedCount, 17);
});

test('phase 40 apply bounds every path, including no-wrong-key credit', () => {
  const decisions = Array.from({ length: 8 }, (_, i) => ({
    messageId: 'm' + i, turn: i + 1,
    replyKeys: Array.from({ length: 8 }, (_, j) => 'k' + i + '_' + j)
  }));
  const assignments = decisions.map((_, i) => ({
    decisionIndex: i, decisionMessageId: 'm' + i, turn: i + 1, status: 'associated', credited: true,
    weight: 1, confidence: 1, uncertainty: 'low',
    components: { overlap: 1, continuity: 0, recency: 1, sharedKeyCount: 1, sharedDocCount: 0 },
    reason: 'test-bound'
  }));
  const state = applyCreditAssignments(emptyCreditState(), assignments, {
    decisions, now: T1, turn: 9, eventId: 'wide'
  });
  assert.equal(state.events.length, 1);
  assert.equal(state.last.assignmentCount, CREDIT_BOUNDS.maxDecisions);
  assert.equal(state.last.assignments.length, CREDIT_BOUNDS.maxDecisions);
  assert.equal(state.last.keysAppliedCount, 64);
  assert.equal(state.last.keysApplied.length, CREDIT_BOUNDS.maxKeysPerEvent);
  assert.equal(state.totals.keysApplied, 64);
  assert.equal(Object.keys(state.keys).length, CREDIT_BOUNDS.maxKeys);
  // More than maxDecisions assignments are capped, and the no-wrong-key event
  // keeps assignments and last bounded with an honest zero count.
  const none = applyCreditAssignments(emptyCreditState(), Array.from({ length: 12 }, (_, i) => ({
    decisionIndex: i, decisionMessageId: 'n' + i, turn: i + 1, status: 'uncredited', credited: false,
    weight: 0, confidence: 0, uncertainty: 'high',
    components: { overlap: 0, continuity: 0, recency: 0, sharedKeyCount: 0, sharedDocCount: 0 },
    reason: 'below-attribution-threshold'
  })), { decisions: Array.from({ length: 12 }, () => ({ replyKeys: [] })), now: T1, turn: 10, eventId: 'none' });
  assert.equal(none.last.reason, 'no-wrong-key-credit');
  assert.equal(none.last.applied, false);
  assert.equal(none.last.keysAppliedCount, 0);
  assert.deepEqual(none.last.keysApplied, []);
  assert.equal(none.last.assignments.length, CREDIT_BOUNDS.maxDecisions);
  assert.equal(none.events[0].assignments.length, CREDIT_BOUNDS.maxDecisions);
  assert.deepEqual(none.last.bounds, CREDIT_BOUNDS);
});

test('phase 40 in-memory 64-key event sanitizes at snapshot and round-trips stable', () => {
  const b = new Brain({ seed: 41 });
  for (let i = 0; i < 3; i++) b.teach({ input: 'mira watches', replyText: 'kora tends tavi at noon', now: T0 });
  b.respond('mira watches', { seed: 1, now: T0 });
  const keysApplied = Array.from({ length: 64 }, (_, i) => 'key' + String(i).padStart(2, '0'));
  const keys = Object.fromEntries(keysApplied.map((k, i) => [k, {
    negative: +(1 - i / 100).toFixed(4), count: i + 1, lastTurn: 1, lastEvent: 1
  }]));
  const assignments = Array.from({ length: 8 }, (_, i) => ({
    decisionIndex: i, decisionMessageId: 'm' + i, decisionTurn: i + 1, status: 'associated', credited: true,
    weight: 1, confidence: 1, uncertainty: 'low',
    components: { overlap: 1, continuity: 0, recency: 1, sharedKeyCount: 1, sharedDocCount: 0 },
    reason: 'legacy-wide-event', appliedKeyCount: 8, appliedAmount: 1
  }));
  const event = {
    mode: 'learned', active: true, applied: true, reason: 'selective-credit-applied', eventId: 'cr_legacy',
    at: T1, turn: 1, targetTurn: 1, assignmentCount: 8, creditedCount: 8, uncreditedCount: 0,
    keysAppliedCount: 64, keysApplied: keysApplied.slice(), assignments, bounds: { ...CREDIT_BOUNDS }
  };
  const totals = { corrections: 8, assignments: 8, credited: 8, uncredited: 0, keysApplied: 64, noReliable: 0 };
  b.creditState = { ...emptyCreditState(), keys: clone(keys), events: [clone(event)], totals: clone(totals), last: clone(event) };
  const save = b.snapshot();
  const check = validateSave(save);
  assert.equal(check.ok, true, check.error);
  const cr = save.creditAssignment;
  assert.equal(Object.keys(cr.keys).length, 64);
  assert.deepEqual(cr.totals, totals);
  assert.equal(cr.events.length, 1);
  assert.equal(cr.events[0].keysApplied.length, CREDIT_BOUNDS.maxKeysPerEvent);
  assert.equal(cr.events[0].keysAppliedCount, 64);
  assert.equal(cr.last.keysApplied.length, CREDIT_BOUNDS.maxKeysPerEvent);
  assert.equal(cr.last.keysAppliedCount, 64);
  for (const k of keysApplied) {
    assert.equal(cr.keys[k].negative, keys[k].negative);
    assert.equal(cr.keys[k].count, keys[k].count);
  }
  const migrated = migrateSave(save);
  assert.equal(validateSave(migrated.save).ok, true);
  const restored = Brain.fromSave(save);
  const again = restored.snapshot();
  assert.equal(validateSave(again).ok, true);
  assert.equal(JSON.stringify(again.creditAssignment), JSON.stringify(save.creditAssignment));
  assert.equal(JSON.stringify(Brain.fromSave(again).snapshot().creditAssignment), JSON.stringify(again.creditAssignment));
});

test('phase 40 fuzz: random teach/respond/fix/toggle/reload sequences validate after every op', () => {
  const shared = 'tavi tends at noon high north river stone cloud';
  const prompts = Array.from({ length: 10 }, (_, i) => shared + ' u' + i);
  const replies = prompts.map((_, i) => Array.from({ length: 8 }, (_, j) => 'w' + i + 'k' + j).join(' '));
  let maxKeysAppliedCount = 0;
  for (const seed of [40, 41]) {
    const rnd = makeRng(seed);
    const pick = arr => arr[Math.floor(rnd() * arr.length)];
    let b = new Brain({ seed });
    for (let i = 0; i < prompts.length; i++) {
      for (let k = 0; k < 3; k++) b.teach({ input: prompts[i], replyText: replies[i], now: T0 });
    }
    const counts = { teach: 0, respond: 0, fixAnswer: 0, toggle: 0, reload: 0 };
    let fixed = 0;
    for (let op = 0; op < 160; op++) {
      const r = rnd();
      if (r < 0.28) {
        counts.teach++;
        if (rnd() < 0.7) {
          const i = Math.floor(rnd() * prompts.length);
          b.teach({ input: prompts[i], replyText: replies[i], now: T0 });
        } else {
          const input = 'q' + op + 'a q' + op + 'b';
          const reply = 'r' + op + 'a r' + op + 'b r' + op + 'c';
          for (let k = 0; k < 2; k++) b.teach({ input, replyText: reply, now: T0 });
        }
      } else if (r < 0.56) {
        counts.respond++;
        const prompt = rnd() < 0.7 ? pick(prompts) : ('z' + op + 'a z' + op + 'b');
        b.respond(prompt, { seed: 1 + Math.floor(rnd() * 3), now: T0 });
      } else if (r < 0.72) {
        counts.fixAnswer++;
        const candidates = b.chat.filter(m => m.role === 'brain' && m.kind === 'generated' && typeof m.text === 'string' && m.text);
        if (candidates.length) {
          const msg = pick(candidates);
          const tokens = msg.text.split(' ');
          tokens[tokens.length - 1] = 'fx' + (fixed++);
          const res = b.fixAnswer({ messageId: msg.id, text: tokens.join(' '), now: T1 });
          if (res && res.credit) maxKeysAppliedCount = Math.max(maxKeysAppliedCount, res.credit.keysAppliedCount || 0);
        }
      } else if (r < 0.86) {
        counts.toggle++;
        const key = pick(Object.keys(b.settings.features));
        b.setFeature(key, !b.settings.features[key]);
      } else {
        counts.reload++;
        const snap = b.snapshot();
        b = Brain.fromSave(snap);
      }
      const save = b.snapshot();
      const check = validateSave(save);
      assert.equal(check.ok, true, 'seed ' + seed + ' op ' + op + ': ' + check.error);
      const last = save.creditAssignment?.last;
      if (last) maxKeysAppliedCount = Math.max(maxKeysAppliedCount, last.keysAppliedCount || 0);
      for (const e of save.creditAssignment?.events || []) {
        assert.ok(e.keysApplied.length <= CREDIT_BOUNDS.maxKeysPerEvent);
        assert.ok(e.assignments.length <= CREDIT_BOUNDS.maxDecisions);
      }
    }
    for (const kind of Object.keys(counts)) assert.ok(counts[kind] > 0, 'seed ' + seed + ' exercised ' + kind);
  }
  assert.ok(maxKeysAppliedCount > CREDIT_BOUNDS.maxKeysPerEvent, 'fuzz reached a >16-key credit event');
});

test('phase 40 audit: restored continual evaluation ignores inflated raw bounds', () => {
  const b = new Brain({ seed: 42 });
  b.setFeature('continualEvaluation', true);
  for (let i = 0; i < 3; i++) b.teach({ input: 'mira watches', replyText: 'kora tends tavi at noon', now: T0 });
  const save = b.snapshot();
  save.continualEvaluation.bounds = {
    maxCheckpoints: 10, maxEvaluations: 100, maxTasks: 100, maxTaskTextLength: 500,
    maxLabelLength: 500, autoInterval: 16, tolerance: 0.15, seeds: [1]
  };
  const check = validateSave(save);
  assert.equal(check.ok, true, check.error);
  const restored = Brain.fromSave(save);
  assert.equal(restored.continualState.bounds.maxCheckpoints, 3);
  assert.equal(restored.continualState.bounds.maxTasks, 6);
  for (let i = 0; i < 5; i++) {
    const res = restored.createCheckpoint({ label: 'audit-' + i, tasks: [{ input: 'mira watches', expectedReply: 'kora tends tavi at noon' }], now: T1 });
    assert.equal(res.ok, true);
  }
  const after = restored.snapshot();
  assert.ok(after.continualEvaluation.checkpoints.length <= 3);
  const saved = validateSave(after);
  assert.equal(saved.ok, true, saved.error);
  assert.ok(restored.continualState.checkpoints.every(cp => cp.tasks.length <= 6));
});
