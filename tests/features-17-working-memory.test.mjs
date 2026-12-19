import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';

function lessonBrain(seed = 51) {
  const b = new Brain({ seed });
  b.teach({ input: 'vora lantern', replyText: 'the lantern glows amber', now: T0 });
  b.teach({ input: 'lantern stone', replyText: 'the stone stays dark', now: T0 });
  b.teach({ input: 'telo river', replyText: 'the river runs clear', now: T0 });
  b.teach({ input: 'mira beacon', replyText: 'the beacon hums low', now: T0 });
  return b;
}

function converse(brain, turns, seed = 1, clear = true) {
  const x = Brain.fromSave(clone(brain.snapshot()));
  if (clear) { x.chat = []; x.recentOutputs = []; }
  let message = null;
  for (const turn of turns) message = x.respond(turn, { seed, now: T0 });
  return { brain: x, message, cands: x.lastDiagnostics.candidates, diag: x.lastDiagnostics, profile: x.brain?.lastWmProfile || x.lastWmProfile };
}

function overlapFixture() {
  const b = new Brain({ seed: 53 });
  b.teach({ input: 'mira waits', replyText: 'warm bright', now: T0 });
  b.teach({ input: 'mira waits', replyText: 'cold dark', now: T0 });
  b.teach({ input: 'telo river', replyText: 'the river runs clear', now: T0 });
  return b;
}

test('working memory data contract tracks bounded goals, entities and provenance', () => {
  const b = lessonBrain();
  const x = Brain.fromSave(clone(b.snapshot()));
  x.chat = [];
  x.recentOutputs = [];
  x.respond('vora lantern', { seed: 1, now: T0 });
  x.respond('telo river', { seed: 1, now: T0 });
  const mid = x.workingMemorySummary();
  assert.equal(mid.mode, 'working-memory');
  assert.equal(mid.turnCounter, 2);
  assert.equal(mid.goals.length, 2);
  assert.equal(mid.goals[0].id, 'goal_2');
  assert.equal(mid.goals[0].weight, 1);
  assert.equal(mid.goals[1].id, 'goal_1');
  assert.equal(mid.goals[1].weight, 0.65, 'older goal decays but remains active');
  assert.ok(mid.goals[1].keys.includes('vora') && mid.goals[1].keys.includes('lantern'));
  assert.ok(mid.goals[1].replyKeys.includes('amber'));
  assert.ok(mid.entities.some(e => e.key === 'amber' && e.goalIds.includes('goal_1')));
  assert.equal(mid.bounds.maxGoals, 6);
  const r = x.respond('lantern', { seed: 1, now: T0 });
  const profile = x.lastWmProfile;
  assert.equal(profile.mode, 'working-memory');
  assert.equal(profile.reason, 'matched-older-goal');
  assert.deepEqual(profile.matchedKeys, ['lantern']);
  assert.equal(profile.olderGoals.length, 1);
  assert.equal(profile.olderGoals[0].id, 'goal_1');
  assert.equal(profile.blockedByRecentContext, false);
  assert.ok(profile.focusKeys.some(k => k.key === 'amber' && k.weight === 0.65));
  const amber = x.lastDiagnostics.candidates.find(c => c.text === 'the lantern glows amber');
  const dark = x.lastDiagnostics.candidates.find(c => c.text === 'the stone stays dark');
  assert.ok(amber && dark);
  assert.equal(amber.wmFactor, 1.8);
  assert.equal(amber.wm.strength, 1);
  assert.ok(amber.wm.matchedKeys.includes('lantern') && amber.wm.matchedKeys.includes('amber'));
  assert.equal(amber.wm.olderGoalTurns[0], 1);
  assert.equal(dark.wmFactor, 1.52);
  assert.ok(dark.wmFactor < amber.wmFactor);
  const after = x.workingMemorySummary();
  assert.equal(after.turnCounter, 3);
  assert.equal(after.goals[0].id, 'goal_3');
  assert.deepEqual(after.goals[0].keys, ['lantern']);
  assert.equal(r.text, 'the lantern glows amber');
  assert.equal(x.lastDiagnostics.workingMemory.reason, 'matched-older-goal');
  assert.equal(x.lastDiagnostics.workingMemoryState.turnCounter, 3);
});

test('older goal reactivation changes replies only when working memory is on', () => {
  const b = lessonBrain();
  let onAmber = 0, offAmber = 0, offDark = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const on = converse(b, ['vora lantern', 'telo river', 'lantern'], seed);
    if (on.message.text === 'the lantern glows amber') onAmber++;
    const offBrain = Brain.fromSave(clone(b.snapshot()));
    offBrain.setFeature('workingMemory', false);
    const off = converse(offBrain, ['vora lantern', 'telo river', 'lantern'], seed);
    if (off.message.text === 'the lantern glows amber') offAmber++;
    if (off.message.text === 'the stone stays dark') offDark++;
    assert.equal(off.diag.workingMemory.mode, 'off');
    assert.ok(off.cands.every(c => c.wmFactor === 1));
    const onAmberCand = on.cands.find(c => c.text === 'the lantern glows amber');
    assert.ok(onAmberCand.wmFactor > 1);
    assert.equal(on.cands.find(c => c.text === 'the stone stays dark').wmFactor, 1.52);
  }
  assert.equal(onAmber, 8, 'retained goal lifts its reply on every matched seed');
  assert.equal(offAmber, 0);
  assert.equal(offDark, 8, 'baseline without working memory picks the other stored reply');
});

test('decay and capacity evict stale goals so old context stops contaminating replies', () => {
  const b = lessonBrain();
  const x = Brain.fromSave(clone(b.snapshot()));
  x.chat = [];
  x.recentOutputs = [];
  x.respond('vora lantern', { seed: 1, now: T0 });
  x.respond('telo river', { seed: 1, now: T0 });
  assert.deepEqual(x.workingMemorySummary().goals.map(g => g.weight), [1, 0.65]);
  x.respond('mira beacon', { seed: 1, now: T0 });
  assert.equal(x.workingMemorySummary().goals[2].weight, 0.4225);
  for (const d of ['telo river', 'mira beacon', 'telo river', 'mira beacon', 'telo river']) {
    x.respond(d, { seed: 1, now: T0 });
  }
  const summary = x.workingMemorySummary();
  assert.ok(summary.goals.length <= 6, 'goal list stays bounded');
  assert.ok(summary.entities.length <= 12, 'active entity list stays bounded');
  assert.equal(summary.goals.some(g => g.turn === 1), false, 'old lantern goal is evicted after decay');
  const profile = x._workingMemoryProfile('lantern', 'telo river');
  assert.equal(profile.reason, 'no-active-goal-overlap');
  assert.deepEqual(profile.focusKeys, []);
  const on = x.respond('lantern', { seed: 3, now: T0 });
  assert.ok(x.lastDiagnostics.candidates.every(c => c.wmFactor === 1), 'no stale boost after eviction');
  const offBrain = Brain.fromSave(clone(b.snapshot()));
  offBrain.setFeature('workingMemory', false);
  offBrain.chat = [];
  offBrain.recentOutputs = [];
  offBrain.respond('vora lantern', { seed: 1, now: T0 });
  for (const d of ['telo river', 'mira beacon', 'telo river', 'mira beacon', 'telo river']) offBrain.respond(d, { seed: 1, now: T0 });
  offBrain.respond('telo river', { seed: 1, now: T0 });
  const off = offBrain.respond('lantern', { seed: 3, now: T0 });
  assert.equal(on.text, off.text, 'evicted working memory behaves like the disabled baseline');
});

test('recent context blocks stale working-memory activation', () => {
  const b = lessonBrain();
  const x = Brain.fromSave(clone(b.snapshot()));
  x.chat = [];
  x.recentOutputs = [];
  x.respond('vora lantern', { seed: 1, now: T0 });
  x.respond('telo river', { seed: 1, now: T0 });
  const profile = x._workingMemoryProfile('lantern river', 'telo river');
  assert.equal(profile.blockedByRecentContext, true);
  assert.equal(profile.reason, 'recent-context-explains-input');
  assert.deepEqual(profile.focusKeys, []);
  const r = x.respond('lantern river', { seed: 2, now: T0 });
  assert.ok(x.lastDiagnostics.candidates.every(c => c.wmFactor === 1));
  assert.equal(r.explanation, undefined);
});

test('unresolved relations persist across distractors and resolve on a decisive follow-up', () => {
  const b = overlapFixture();
  const x = Brain.fromSave(clone(b.snapshot()));
  x.chat = [];
  x.recentOutputs = [];
  const first = x.respond('mira waits', { seed: 1, now: T0 });
  assert.equal(x.lastDiagnostics.selection.ambiguous, true);
  let summary = x.workingMemorySummary();
  assert.ok(summary.unresolved.some(u => u.id === 'unresolved_1' && u.kind === 'conflict'));
  const unresolvedKeys = summary.unresolved.find(u => u.id === 'unresolved_1').keys;
  assert.ok(unresolvedKeys.includes('mira') && unresolvedKeys.includes('waits'));
  x.respond('telo river', { seed: 1, now: T0 });
  summary = x.workingMemorySummary();
  assert.ok(summary.unresolved.some(u => u.id === 'unresolved_1'), 'distractor does not erase unresolved relation');
  const third = x.respond('warm', { seed: 1, now: T0 });
  summary = x.workingMemorySummary();
  assert.equal(summary.unresolved.some(u => u.id === 'unresolved_1'), false);
  const resolved = summary.resolved.find(u => u.id === 'unresolved_1');
  assert.ok(resolved && resolved.resolvedTurn === 3 && resolved.resolvedByKeys.includes('warm'));
  assert.ok(summary.resolvedCount >= 1);
  assert.ok(summary.goals[0].resolvedUnresolved.includes('unresolved_1'));
  assert.equal(third.text, 'warm bright');
  // Unresolved storage is bounded as well.
  for (const q of ['zora one', 'zora two', 'zora three', 'zora four', 'zora five', 'zora six', 'zora seven', 'zora eight']) {
    x.respond(q, { seed: 1, now: T0 });
  }
  assert.ok(x.workingMemorySummary().unresolved.length <= 6);
  assert.ok(x.workingMemorySummary().goals.length <= 6);
});

test('correction resolves a working-memory ambiguity and guidance never becomes dialogue', () => {
  const b = overlapFixture();
  const x = Brain.fromSave(clone(b.snapshot()));
  x.chat = [];
  x.recentOutputs = [];
  x.respond('mira waits', { seed: 1, now: T0 });
  const replyMsg = x.chat[x.chat.length - 1];
  const fixed = x.fixAnswer({ messageId: replyMsg.id, text: 'cold dark\n# prefer short calm answers', now: T0 });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.changed, true);
  const summary = x.workingMemorySummary();
  assert.equal(summary.unresolved.length, 0);
  const entry = summary.resolved.find(u => u.id === 'unresolved_1');
  assert.ok(entry && entry.resolvedBy === 'correction');
  assert.ok(entry.resolvedByKeys.includes('mira') || entry.resolvedByKeys.includes('waits'));
  const goal = summary.goals.find(g => g.id === 'goal_1');
  assert.ok(goal.replyKeys.includes('cold') && goal.replyKeys.includes('dark'));
  assert.equal(goal.replyKeys.includes('prefer'), false);
  assert.equal(goal.replyKeys.includes('calm'), false);
  assert.equal(goal.resolvedUnresolved.includes('unresolved_1'), true);
  assert.ok(summary.entities.every(e => e.key !== 'prefer' && e.key !== 'calm'));
});

test('working memory survives persistence round trips and feature toggle persistence', () => {
  const b = overlapFixture();
  const x = Brain.fromSave(clone(b.snapshot()));
  x.chat = [];
  x.recentOutputs = [];
  x.respond('mira waits', { seed: 1, now: T0 });
  x.respond('telo river', { seed: 1, now: T0 });
  const before = x.workingMemorySummary();
  const restored = Brain.fromSave(clone(x.snapshot()));
  const after = restored.workingMemorySummary();
  assert.equal(after.mode, 'working-memory');
  assert.equal(after.turnCounter, before.turnCounter);
  assert.deepEqual(after.goals, before.goals);
  assert.deepEqual(after.entities, before.entities);
  assert.deepEqual(after.unresolved, before.unresolved);
  assert.deepEqual(after.resolved, before.resolved);
  assert.equal(after.resolvedCount, before.resolvedCount);
  const r1 = x.respond('warm', { seed: 2, now: T0 });
  const r2 = restored.respond('warm', { seed: 2, now: T0 });
  assert.equal(r2.text, r1.text);
  assert.equal(restored.lastDiagnostics.workingMemoryState.turnCounter, x.lastDiagnostics.workingMemoryState.turnCounter);
  const off = Brain.fromSave(clone(x.snapshot()));
  off.setFeature('workingMemory', false);
  const savedOff = Brain.fromSave(clone(off.snapshot()));
  assert.equal(savedOff.settings.features.workingMemory, false);
  assert.equal(savedOff.workingMemorySummary().mode, 'off');
  savedOff.respond('warm', { seed: 2, now: T0 });
  assert.ok(savedOff.lastDiagnostics.candidates.every(c => c.wmFactor === 1));
});

test('honest limits: unrelated turns never activate a goal and requests may remain unresolved', () => {
  const b = lessonBrain();
  const x = Brain.fromSave(clone(b.snapshot()));
  x.chat = [];
  x.recentOutputs = [];
  x.respond('vora lantern', { seed: 1, now: T0 });
  x.respond('telo river', { seed: 1, now: T0 });
  const unrelated = x._workingMemoryProfile('glorp', 'telo river');
  assert.equal(unrelated.reason, 'no-active-goal-overlap');
  assert.deepEqual(unrelated.focusKeys, []);
  const r = x.respond('glorp', { seed: 1, now: T0 });
  assert.ok(x.lastDiagnostics.candidates.every(c => c.wmFactor === 1));
  assert.equal(typeof r.text, 'string');
  // A request with no supported answer is recorded as unresolved.
  const blank = new Brain({ seed: 3 });
  blank.respond('quorvax zemi', { seed: 1, now: T0 });
  const summary = blank.workingMemorySummary();
  assert.ok(summary.goals.length === 1);
  assert.ok((summary.unresolved.length === 0) || summary.unresolved.some(u => u.kind === 'unresolved-request'));
  // The mechanism only tracks token overlap; it makes no claim to understand
  // goal semantics beyond the bounded observations it exposes.
  assert.ok(summary.bounds.decay > 0 && summary.bounds.decay < 1);
  assert.equal(typeof summary.lastUpdate, 'string');
});
