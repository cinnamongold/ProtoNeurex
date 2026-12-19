import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';

// Invented symbols. Objectives are learned reply patterns; contexts are
// observed preceding turns. No goal words or cue lists exist in the source.
function fixture() {
  const b = new Brain({ seed: 25 });
  b.teach({ input: 'milo waits north', replyText: 'milo ready north', now: T0 });
  b.teach({ input: 'milo waits south', replyText: 'milo ready south', now: T0 });
  b.teach({ input: 'kavo signal', replyText: 'amber light', context: 'milo waits north', now: T0 });
  b.teach({ input: 'kavo signal', replyText: 'cobalt bell', context: 'milo waits south', now: T0 });
  // A corrected objective: outcome evidence without context.
  b.teach({ input: 'noro task', replyText: 'noro alpha', now: T0 });
  b.respond('noro task', { seed: 1, now: T0 });
  const answer = b.chat[b.chat.length - 1];
  const fixed = b.fixAnswer({ messageId: answer.id, text: 'noro beta', now: T0 });
  assert.equal(fixed.ok, true);
  return b;
}

function prior(b, text) {
  b.chat.push({ id: 'seed_' + b.seq++, role: 'user', text, at: T0 });
  b.chat.push({ id: 'seed_' + b.seq++, role: 'brain', text: 'seen', at: T0 });
}

test('goal hypotheses are learned from evidence with provenance and competing objectives', () => {
  const b = fixture();
  const s = b.language.goalSummary();
  assert.equal(s.mode, 'goals');
  assert.equal(s.active, true);
  assert.deepEqual(s.bounds, { maxHypotheses: 256, goalGain: 0.3 });
  const signal = s.hypotheses.filter(h => h.inputKey === 'kavo signal');
  assert.equal(signal.length, 2);
  const amber = signal.find(h => h.replyText === 'amber light');
  const cobalt = signal.find(h => h.replyText === 'cobalt bell');
  assert.ok(amber.docIds.length === 1);
  assert.deepEqual(amber.contextKeys.sort(), ['milo', 'north', 'waits']);
  assert.deepEqual(cobalt.contextKeys.sort(), ['milo', 'south', 'waits']);
  assert.ok(amber.support >= 1 && cobalt.support >= 1);
  const corrected = s.hypotheses.find(h => h.inputKey === 'noro task' && h.replyText === 'noro beta');
  assert.ok(corrected);
  assert.equal(corrected.correctedDocs, 1);
  assert.ok(corrected.baseScore > 1);
  const diag = b.stats();
  assert.equal(diag.goals.mode, 'goals');
  assert.equal(diag.goals.hypothesisCount, s.hypothesisCount);
});

test('identical wording in different contexts changes the inferred goal and the reply', () => {
  const north = fixture();
  prior(north, 'milo waits north');
  const rn = north.respond('kavo signal', { seed: 3, now: T0 });
  assert.equal(rn.kind, 'generated');
  assert.equal(rn.goal.replyText, 'amber light');
  assert.equal(rn.goal.applied, true);
  assert.equal(rn.goal.contextMatched, true);
  assert.equal(rn.goal.reason, 'context-supported-goal');
  assert.equal(rn.text, 'amber light');
  const gn = north.lastDiagnostics.goals;
  assert.equal(gn.active, true);
  assert.equal(gn.top.replyText, 'amber light');
  assert.equal(gn.hypothesisCount, 2);
  assert.equal(gn.competing, 1);
  assert.ok(gn.confidence > 0.55);
  assert.deepEqual(gn.matchedContextKeys.sort(), ['milo', 'north', 'waits']);
  assert.equal(gn.top.evidence.contextMatched, 3);

  const south = fixture();
  prior(south, 'milo waits south');
  const rs = south.respond('kavo signal', { seed: 3, now: T0 });
  assert.equal(rs.goal.replyText, 'cobalt bell');
  assert.equal(rs.text, 'cobalt bell');
  assert.notEqual(rn.goal.hypothesisId, rs.goal.hypothesisId);
  assert.notEqual(rn.text, rs.text);
  assert.deepEqual(south.lastDiagnostics.goals.matchedContextKeys.sort(), ['milo', 'south', 'waits']);
});

test('held-out context phrasing with a novel input modifier still resolves the learned goal', () => {
  const b = fixture();
  prior(b, 'milo waits south calmly');
  const r = b.respond('kavo signal now', { seed: 1, now: T0 });
  const g = b.lastDiagnostics.goals;
  assert.equal(g.active, true);
  assert.equal(g.top.replyText, 'cobalt bell');
  assert.equal(g.applied, true);
  assert.equal(g.contextMatched, true);
  assert.ok(g.top.matchedContextKeys.includes('south'));
  assert.equal(r.goal.replyText, 'cobalt bell');
  assert.equal(r.text, 'cobalt bell');
});

test('correction outcome evidence resolves competing objectives without context', () => {
  const b = fixture();
  const r = b.respond('noro task', { seed: 1, now: T0 });
  const g = b.lastDiagnostics.goals;
  assert.equal(g.active, true);
  assert.equal(g.top.replyText, 'noro beta');
  assert.equal(g.top.correctedDocs, 1);
  assert.equal(g.applied, true);
  assert.equal(g.contextMatched, false);
  assert.equal(g.reason, 'outcome-supported-goal');
  assert.equal(g.top.evidence.correctedDocs, 1);
  assert.equal(r.goal.replyText, 'noro beta');
  assert.equal(r.text, 'noro beta');
});

test('negative controls: unsupported, context-free ties and unknown inputs do not force a goal', () => {
  // Without prior context the two learned objectives compete and stay uncertain.
  const tie = fixture();
  const r = tie.respond('kavo signal', { seed: 1, now: T0 });
  const g = tie.lastDiagnostics.goals;
  assert.equal(g.active, true);
  assert.equal(g.hypothesisCount, 2);
  assert.equal(g.decisive, false);
  assert.equal(g.applied, false);
  assert.equal(g.uncertainty, 'high');
  assert.equal(g.reason, 'competing-goals-uncertain');
  assert.equal(g.hypotheses.length, 2);
  const cand = tie.lastDiagnostics.candidates[0];
  assert.equal(cand.goalFactor, 1);
  assert.equal(cand.goal.applied, false);

  // Identical context-free docs with the same objective do not get an outcome
  // or context boost.
  const plain = new Brain({ seed: 26 });
  plain.teach({ input: 'tavo hum', replyText: 'tavo calm', now: T0 });
  const p = plain.language.goalProfile(plain.language.keyList('tavo hum'), []);
  assert.equal(p.active, true);
  assert.equal(p.decisive, true);
  assert.equal(p.applied, false);
  assert.equal(p.reason, 'goal-without-context-or-outcome');

  // Unknown wording has no learned objective and no reply claim.
  const unknown = plain.respond('zebo unknown', { seed: 1, now: T0 });
  assert.equal(unknown.goal, null);
  assert.equal(plain.lastDiagnostics.goals.active, false);
  assert.equal(plain.lastDiagnostics.goals.reason, 'no-learned-objectives');
  assert.equal(plain.lastDiagnostics.goals.top, null);
});

test('feature-off ablation disables goal inference and leaves candidate scores neutral', () => {
  const b = fixture();
  b.setFeature('goalInference', false);
  const s = b.language.goalSummary();
  assert.equal(s.mode, 'off');
  assert.equal(s.active, false);
  assert.equal(s.hypothesisCount, 0);
  const priorKeys = b.language.keyList('milo waits north');
  const p = b.language.goalProfile(b.language.keyList('kavo signal'), priorKeys);
  assert.equal(p.mode, 'off');
  assert.equal(p.active, false);
  assert.equal(p.applied, false);
  assert.equal(p.confidence, 0);
  const c = b.language.goalCandidate(b.language.keyList('kavo signal'), 'amber light', p);
  assert.equal(c.mode, 'off');
  assert.equal(c.factor, 1);
  prior(b, 'milo waits north');
  const r = b.respond('kavo signal', { seed: 3, now: T0 });
  assert.equal(r.goal, null);
  assert.equal(b.lastDiagnostics.goals.mode, 'off');
  assert.ok(b.lastDiagnostics.candidates.every(x => x.goal.mode === 'off' && x.goalFactor === 1));
  assert.equal(b.stats().goals.mode, 'off');
});

test('goal inference persists across snapshot and save round trip', () => {
  const b = fixture();
  prior(b, 'milo waits north');
  b.respond('kavo signal', { seed: 2, now: T0 });
  const beforeSummary = clone(b.language.goalSummary());
  const beforeProfile = clone(b.language.goalProfile(b.language.keyList('kavo signal'), b.language.keyList('milo waits north')));
  const save = clone(b.snapshot());
  const restored = Brain.fromSave(save);
  assert.deepEqual(restored.language.goalSummary(), beforeSummary);
  assert.deepEqual(restored.language.goalProfile(restored.language.keyList('kavo signal'), restored.language.keyList('milo waits north')), beforeProfile);
  const r = restored.respond('kavo signal', { seed: 2, now: T0 });
  assert.equal(r.goal.replyText, 'amber light');
  assert.equal(r.text, 'amber light');
  // Feature flag round trips off as well.
  b.setFeature('goalInference', false);
  const off = Brain.fromSave(clone(b.snapshot()));
  assert.equal(off.stats().features.goalInference, false);
  assert.equal(off.language.goalSummary().mode, 'off');
});

test('goal hypotheses are bounded and diagnostics keep competing evidence without hidden answer text', () => {
  const b = new Brain({ seed: 27 });
  for (let i = 0; i < 12; i++) {
    b.teach({ input: 'tiko step', replyText: 'tiko state ' + i, context: 'milo waits north', now: T0 });
  }
  const p = b.language.goalProfile(b.language.keyList('tiko step'), b.language.keyList('milo waits north'));
  assert.equal(p.active, true);
  assert.equal(p.hypothesisCount, 12);
  assert.ok(p.hypotheses.length <= 6);
  assert.equal(p.hypotheses.length, 6);
  assert.equal(p.competing, 11);
  assert.ok(p.confidence < 0.55);
  assert.equal(p.decisive, false);
  assert.equal(p.applied, false);
  for (const h of p.hypotheses) {
    assert.ok(h.evidence && typeof h.evidence.support === 'number');
    assert.ok(Array.isArray(h.docIds) && h.docIds.length >= 1);
    assert.ok(h.docIds.every(id => /^exp_/.test(id)));
  }
  const c = b.language.goalCandidate(b.language.keyList('tiko step'), p.top.replyText, p);
  assert.equal(c.factor, 1);
  assert.equal(c.reason, 'competing-goals-uncertain');
  assert.ok(b.language.goalSummary().hypothesisCount <= 256);
});
