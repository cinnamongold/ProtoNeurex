import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';

// Invented task symbols. Two observed actors (kavo, milo) perform the same
// composite task through two component experiences. Sora is held out: only
// component and composite patterns are learned, never a checklist.
function fixture({ dependent = true } = {}) {
  const b = new Brain({ seed: 26 });
  const rows = [
    ['kavo gathers wick', 'wick ready'],
    [dependent ? 'kavo fits wick' : 'kavo fits glass', 'glass ready'],
    ['milo gathers wick', 'wick ready'],
    [dependent ? 'milo fits wick' : 'milo fits glass', 'glass ready'],
    ['kavo lights lantern', 'wick ready glass ready lantern shines'],
    ['milo lights lantern', 'wick ready glass ready lantern shines']
  ];
  rows.forEach(([input, replyText]) => b.teach({ input, replyText, now: T0 }));
  return b;
}

test('decomposition frames are learned from observed composites and components with provenance', () => {
  const b = fixture();
  const s = b.language.subgoalSummary();
  assert.equal(s.mode, 'subgoals');
  assert.equal(s.active, true);
  assert.equal(s.frameCount, 1);
  assert.deepEqual(s.bounds, { maxFrames: 64, maxSubgoals: 8, subgoalGain: 0.4 });
  const f = s.frames[0];
  assert.match(f.id, /^subgoal_\d+$/);
  assert.deepEqual(f.patternKeys, ['*', 'lights', 'lantern']);
  assert.equal(f.slotPos, 0);
  assert.equal(f.support, 2);
  assert.deepEqual(f.compositeDocIds, ['exp_5', 'exp_6']);
  assert.equal(f.components.length, 2);
  assert.deepEqual(f.components[0].skeleton, ['*', 'gathers', 'wick']);
  assert.equal(f.components[0].replyKey, 'wick ready');
  assert.deepEqual(f.components[0].docIds.sort(), ['exp_1', 'exp_3']);
  assert.deepEqual(f.components[1].skeleton, ['*', 'fits', 'wick']);
  assert.equal(f.components[1].replyKey, 'glass ready');
  assert.deepEqual(f.components[1].docIds.sort(), ['exp_2', 'exp_4']);
  const st = b.stats();
  assert.equal(st.subgoals.frameCount, 1);
});

test('held-out novel task actor resolves learned subgoals, dependencies and reply plan', () => {
  const b = fixture();
  const r = b.respond('sora lights lantern', { seed: 1, now: T0 });
  assert.equal(r.kind, 'generated');
  assert.equal(r.text, 'wick ready glass ready lantern shines');
  assert.ok(r.plan);
  assert.equal(r.plan.frameId, 'subgoal_0');
  assert.deepEqual(r.plan.goalPattern, ['sora', 'lights', 'lantern']);
  assert.equal(r.plan.subgoals.length, 2);
  assert.equal(r.plan.subgoals[0].inputKey, 'sora gathers wick');
  assert.equal(r.plan.subgoals[0].inputText, 'sora gathers wick');
  assert.equal(r.plan.subgoals[0].replyKey, 'wick ready');
  assert.deepEqual(r.plan.subgoals[0].dependsOn, []);
  assert.equal(r.plan.subgoals[1].inputKey, 'sora fits wick');
  assert.equal(r.plan.subgoals[1].replyKey, 'glass ready');
  assert.deepEqual(r.plan.subgoals[1].dependsOn, [1]);
  assert.deepEqual(r.plan.dependencies, [{ from: 1, to: 2 }]);
  assert.equal(r.plan.support, 2);
  assert.equal(r.plan.confidence, 0.75);
  const diag = b.lastDiagnostics;
  assert.equal(diag.subgoals.mode, 'subgoals');
  assert.equal(diag.subgoals.matched, true);
  assert.equal(diag.subgoals.subgoalCount, 2);
  assert.equal(diag.subgoals.fixedAnchors, 2);
  assert.equal(diag.subgoalState.frameCount, 1);
  const chosen = diag.candidates.find(c => c.text === r.text);
  assert.equal(chosen.subgoals.reason, 'covers-all-learned-subgoals');
  assert.equal(chosen.subgoals.matchedSubgoals, 2);
  assert.ok(chosen.subgoalFactor > 1);
  assert.equal(chosen.subgoals.frameId, 'subgoal_0');
  // The learned component doc ids stay attached to each planned subgoal.
  assert.ok(r.plan.subgoals.every(s => s.docIds.length === 2 && s.docIds.every(id => /^exp_/.test(id))));
});

test('dependency inference follows shared learned keys, not position alone', () => {
  const independent = fixture({ dependent: false });
  const p = independent.language.subgoalProfile(independent.language.keyList('sora lights lantern'));
  assert.equal(p.active, true);
  assert.equal(p.subgoalCount, 2);
  assert.deepEqual(p.subgoals[0].dependsOn, []);
  assert.deepEqual(p.subgoals[1].dependsOn, []);
  assert.deepEqual(p.dependencies, []);
  assert.equal(p.subgoals[1].inputKey, 'sora fits glass');
});

test('negative controls: single examples, unrelated inputs and component-only data do not invent deps', () => {
  const single = new Brain({ seed: 27 });
  single.teach({ input: 'kavo gathers wick', replyText: 'wick ready', now: T0 });
  single.teach({ input: 'kavo fits wick', replyText: 'glass ready', now: T0 });
  single.teach({ input: 'kavo lights lantern', replyText: 'wick ready glass ready lantern shines', now: T0 });
  assert.equal(single.language.subgoalSummary().frameCount, 0);
  const none = single.language.subgoalProfile(single.language.keyList('sora lights lantern'));
  assert.equal(none.active, false);
  assert.equal(none.matched, false);
  assert.equal(none.reason, 'no-learned-decomposition');
  assert.deepEqual(none.subgoals, []);
  assert.equal(none.confidence, 0);

  const b = fixture();
  const unrelated = b.language.subgoalProfile(b.language.keyList('sora mends fence'));
  assert.equal(unrelated.active, false);
  assert.equal(unrelated.reason, 'no-matching-decomposition-frame');
  assert.equal(unrelated.subgoals.length, 0);
  const c = b.language.subgoalCandidate(b.language.keyList('sora mends fence'), 'wick ready glass ready lantern shines');
  assert.equal(c.factor, 1);
  assert.equal(c.reason, 'no-matching-decomposition-frame');
  const r = b.respond('sora mends fence', { seed: 1, now: T0 });
  assert.equal(r.plan, null);
});

test('feature-off ablation disables decomposition frames and candidate factors', () => {
  const b = fixture();
  b.setFeature('subgoalDecomposition', false);
  assert.equal(b.language.subgoalSummary().mode, 'off');
  assert.equal(b.language.subgoalSummary().frameCount, 0);
  const p = b.language.subgoalProfile(b.language.keyList('sora lights lantern'));
  assert.equal(p.mode, 'off');
  assert.equal(p.active, false);
  assert.equal(p.matched, false);
  assert.equal(p.subgoalCount, 0);
  const c = b.language.subgoalCandidate(b.language.keyList('sora lights lantern'), 'wick ready glass ready lantern shines', p);
  assert.equal(c.mode, 'off');
  assert.equal(c.factor, 1);
  const r = b.respond('sora lights lantern', { seed: 1, now: T0 });
  assert.equal(r.plan, null);
  assert.equal(b.lastDiagnostics.subgoals.mode, 'off');
  assert.ok(b.lastDiagnostics.candidates.every(x => x.subgoalFactor === 1 && x.subgoals.mode === 'off'));
  assert.equal(b.stats().subgoals.mode, 'off');
});

test('decomposition persists across snapshot round trip and feature flags restore', () => {
  const b = fixture();
  b.respond('sora lights lantern', { seed: 2, now: T0 });
  const beforeSummary = clone(b.language.subgoalSummary());
  const beforeProfile = clone(b.language.subgoalProfile(b.language.keyList('sora lights lantern')));
  const save = clone(b.snapshot());
  const restored = Brain.fromSave(save);
  assert.deepEqual(restored.language.subgoalSummary(), beforeSummary);
  assert.deepEqual(restored.language.subgoalProfile(restored.language.keyList('sora lights lantern')), beforeProfile);
  const r = restored.respond('sora lights lantern', { seed: 2, now: T0 });
  assert.equal(r.text, 'wick ready glass ready lantern shines');
  assert.deepEqual(r.plan.dependencies, [{ from: 1, to: 2 }]);
  b.setFeature('subgoalDecomposition', false);
  const off = Brain.fromSave(clone(b.snapshot()));
  assert.equal(off.stats().features.subgoalDecomposition, false);
  assert.equal(off.language.subgoalSummary().mode, 'off');
});

test('diagnostic exports redact subgoal task text while keeping numeric plan shape', () => {
  const b = fixture();
  b.respond('sora lights lantern', { seed: 1, now: T0 });
  const report = buildDiagnosticsReport({ stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings, chat: b.chat, includeChat: false });
  const newSections = JSON.stringify({ subgoals: report.lastTurn.subgoals, subgoalState: report.lastTurn.subgoalState, stats: report.stats.subgoals });
  assert.equal(newSections.includes('gathers'), false);
  assert.equal(newSections.includes('lantern'), false);
  assert.equal(newSections.includes('wick ready'), false);
  assert.equal(newSections.includes('subgoal_0'), false);
  assert.ok(report.lastTurn.subgoals.subgoalCount === 2);
  assert.equal(report.lastTurn.subgoals.subgoals.length, 2);
  assert.equal(report.lastTurn.subgoals.subgoals[0].replyKeyCount, 2);
  assert.equal(report.stats.subgoals.frameCount, 1);
  assert.equal(report.stats.subgoals.frames[0].components.length, 2);
});

test('decomposition stays bounded and rejects malformed or oversized tasks', () => {
  const b = new Brain({ seed: 28 });
  const comps = [];
  for (let i = 0; i < 9; i++) {
    comps.push(['kavo step' + String.fromCharCode(97 + i) + ' wick', 'out' + i]);
    comps.push(['milo step' + String.fromCharCode(97 + i) + ' wick', 'out' + i]);
  }
  // Components share "wick"; composite reply includes six distinct component
  // replies (the builder is bounded to six steps).
  for (const [input, replyText] of comps) b.teach({ input, replyText, now: T0 });
  const compositeReply = [0, 1, 2, 3, 4, 5].map(i => 'out' + i).join(' ');
  b.teach({ input: 'kavo lights lantern', replyText: compositeReply + ' lantern shines', now: T0 });
  b.teach({ input: 'milo lights lantern', replyText: compositeReply + ' lantern shines', now: T0 });
  const p = b.language.subgoalProfile(b.language.keyList('sora lights lantern'));
  assert.equal(p.active, true);
  assert.ok(p.subgoals.length <= 8);
  assert.ok(p.subgoals.length >= 2);
  for (const s of p.subgoals) {
    assert.ok(s.dependsOn.every(d => d < s.index));
  }
  assert.ok(b.language.subgoalSummary().frameCount <= 64);
  // Inputs with wrong arity or wrong fixed anchors do not match.
  assert.equal(b.language.subgoalProfile(b.language.keyList('sora lights')).active, false);
  assert.equal(b.language.subgoalProfile(b.language.keyList('sora mends lantern')).active, false);
});
