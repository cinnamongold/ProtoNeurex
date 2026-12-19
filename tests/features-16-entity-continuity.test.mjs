import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';

function lessonBrain(seed = 41) {
  const b = new Brain({ seed });
  b.teach({ input: 'vora carries luma', replyText: 'luma greets vora', now: T0 });
  b.teach({ input: 'telo carries luma', replyText: 'luma greets telo', now: T0 });
  b.teach({ input: 'telo nara', replyText: 'nara meets telo', now: T0 });
  return b;
}

function converse(brain, turns, seed = 1) {
  const x = Brain.fromSave(clone(brain.snapshot()));
  let lastMessage = null;
  for (const turn of turns) lastMessage = x.respond(turn, { seed });
  return { brain: x, message: lastMessage, cands: x.lastDiagnostics.candidates, diag: x.lastDiagnostics, profile: x.lastEntityProfile };
}

test('entity continuity data contract exposes referents, learned relations and provenance', () => {
  const b = lessonBrain();
  const x = Brain.fromSave(clone(b.snapshot()));
  x.respond('telo', { seed: 1, now: T0 });
  let summary = x.entityContinuitySummary();
  assert.equal(summary.mode, 'continuity');
  assert.equal(summary.turnCounter, 1);
  assert.equal(summary.turns.length, 1);
  assert.deepEqual(summary.turns[0].keys, ['telo']);
  const entity = summary.entities.find(e => e.key === 'telo');
  assert.ok(entity && entity.weight === 1 && entity.mentions === 1 && entity.lastTurn === 1);
  const r = x.respond('luma', { seed: 1, now: T0 });
  const profile = x.lastEntityProfile;
  assert.equal(profile.mode, 'continuity');
  assert.equal(profile.resolved, true);
  assert.equal(profile.reason, 'resolved-by-learned-context');
  assert.equal(profile.referent.key, 'telo');
  assert.ok(profile.referent.confidence > 0.12);
  assert.equal(profile.referent.relationInput, 'luma');
  assert.ok(profile.referent.docIds.includes('exp_2'), 'referent preserves supporting experience ids');
  assert.deepEqual(profile.referent.sourceTurns, [1]);
  assert.equal(profile.ambiguous, false);
  const matched = r && x.lastDiagnostics.candidates.find(c => c.text === 'luma greets telo');
  const other = x.lastDiagnostics.candidates.find(c => c.text === 'luma greets vora');
  assert.ok(matched && other);
  assert.equal(matched.entityContinuity.matched, true);
  assert.equal(matched.entityContinuity.referent, 'telo');
  assert.ok(matched.entityFactor > 1);
  assert.equal(matched.entityFactor, +(1 + matched.entityContinuity.confidence).toFixed(4));
  assert.equal(other.entityContinuity.matched, false);
  assert.equal(other.entityFactor, 1);
  summary = x.entityContinuitySummary();
  assert.equal(summary.turnCounter, 2);
  assert.equal(summary.turns.length, 2);
  assert.ok(summary.turns[1].replyKeys.includes('telo'));
});

test('held-out ambiguous cue resolves with prior context only when continuity is on', () => {
  const b = lessonBrain();
  let onTelo = 0, offTelo = 0, offVora = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const on = converse(b, ['telo', 'luma'], seed);
    if (on.message.text === 'luma greets telo') onTelo++;
    const offBrain = Brain.fromSave(clone(b.snapshot()));
    offBrain.setFeature('entityContinuity', false);
    const off = converse(offBrain, ['telo', 'luma'], seed);
    if (off.message.text === 'luma greets telo') offTelo++;
    if (off.message.text === 'luma greets vora') offVora++;
    assert.equal(off.diag.entities.mode, 'off');
    assert.ok(off.cands.every(c => c.entityFactor === 1));
    const onVora = on.cands.find(c => c.text === 'luma greets vora');
    assert.equal(onVora.entityFactor, 1);
  }
  assert.equal(onTelo, 10, 'resolved referent wins on every matched seed');
  assert.ok(offTelo < onTelo, 'baseline without continuity mixes both referents');
  assert.ok(offVora > 0, 'baseline sometimes picks the other prior entity');
  // A fresh conversation without prior turns has no referent and no boost.
  const fresh = Brain.fromSave(clone(b.snapshot()));
  fresh.chat = [];
  fresh.recentOutputs = [];
  fresh.respond('luma', { seed: 1 });
  assert.equal(fresh.lastEntityProfile.reason, 'no-prior-entities');
  assert.equal(fresh.lastEntityProfile.resolved, false);
  assert.ok(fresh.lastDiagnostics.candidates.every(c => c.entityFactor === 1));
});

test('multiple plausible referents remain ambiguous and are not forced', () => {
  const b = lessonBrain();
  const r = converse(b, ['vora telo', 'luma'], 3);
  const profile = r.profile;
  assert.equal(profile.ambiguous, true);
  assert.equal(profile.reason, 'ambiguous-referents');
  assert.equal(profile.resolved, false);
  assert.equal(profile.referent, null);
  assert.equal(profile.referents.length, 2);
  assert.deepEqual(new Set(profile.referents.map(x => x.key)), new Set(['vora', 'telo']));
  assert.ok(profile.referents.every(x => x.docIds.length === 1 && x.confidence > 0));
  assert.ok(profile.ambiguityGap < 0.12, 'close confidences stay below the resolution margin');
  assert.ok(r.cands.every(c => c.entityFactor === 1), 'no candidate is boosted when the referent is ambiguous');
  assert.ok(r.cands.every(c => c.entityContinuity === null));
  const summary = r.brain.entityContinuitySummary();
  assert.ok(summary.entities.some(e => e.key === 'vora') && summary.entities.some(e => e.key === 'telo'));
  assert.ok(summary.entities.length <= 12);
  // Ambiguity is distinguishable from missing evidence.
  const missing = converse(lessonBrain(), ['telo', 'qel'], 2);
  assert.equal(missing.profile.reason, 'no-learned-relation');
  assert.notEqual(missing.profile.reason, 'ambiguous-referents');
  assert.equal(missing.profile.ambiguous, false);
});

test('negative controls: explicit entities, unrelated turns and unknown cues get neutral scores', () => {
  const b = lessonBrain();
  const explicit = converse(b, ['telo', 'telo luma'], 1);
  assert.equal(explicit.profile.reason, 'explicit-entity-in-current-turn');
  assert.equal(explicit.profile.resolved, false);
  assert.equal(explicit.profile.referent, null);
  assert.ok(explicit.cands.every(c => c.entityFactor === 1));
  const unrelated = converse(b, ['zumi', 'luma'], 1);
  assert.equal(unrelated.profile.resolved, false);
  assert.equal(unrelated.profile.reason, 'no-learned-relation');
  assert.ok(unrelated.profile.referents.every(r => r.key !== 'telo' || r.confidence === 0));
  assert.ok(unrelated.cands.every(c => c.entityFactor === 1));
  const noCue = converse(b, ['telo', 'pax'], 1);
  assert.equal(noCue.profile.resolved, false);
  assert.ok(noCue.cands.every(c => c.entityFactor === 1));
});

test('entity continuity updates dynamically when new observations change relations', () => {
  const b = lessonBrain();
  const before = converse(b, ['vora telo', 'luma'], 1);
  assert.equal(before.profile.ambiguous, true);
  // New observations strengthen only the vora-luma relationship.
  b.teach({ input: 'vora holds luma', replyText: 'luma greets vora', now: T0 });
  b.teach({ input: 'vora watches luma', replyText: 'luma greets vora', now: T0 });
  const after = converse(b, ['vora telo', 'luma'], 1);
  assert.equal(after.profile.resolved, true);
  assert.equal(after.profile.referent.key, 'vora');
  assert.ok(after.profile.referent.docIds.length >= 3, 'relation cites the new supporting observations');
  assert.equal(after.message.text, 'luma greets vora');
  const matched = after.cands.find(c => c.text === 'luma greets vora');
  assert.ok(matched.entityFactor > 1);
  assert.equal(matched.entityContinuity.matched, true);
});

test('correction and guidance stay separated from entity state', () => {
  const b = lessonBrain();
  const x = Brain.fromSave(clone(b.snapshot()));
  x.respond('telo', { seed: 1, now: T0 });
  const replyMsg = x.chat[x.chat.length - 1];
  const fixed = x.fixAnswer({ messageId: replyMsg.id, text: 'nara greets telo\n# prefer brief answers', now: T0 });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.changed, true);
  const summary = x.entityContinuitySummary();
  assert.deepEqual(summary.turns[0].keys, ['telo'], 'user turn entities are retained after correction');
  assert.ok(summary.turns[0].replyKeys.includes('nara'));
  assert.ok(summary.turns[0].replyKeys.includes('telo'));
  assert.equal(summary.turns[0].replyKeys.includes('prefer'), false, 'guidance line is not absorbed as dialogue');
  assert.equal(summary.turns[0].replyKeys.includes('brief'), false);
  assert.ok(summary.turns[0].correctedAt);
  assert.ok(summary.entities.every(e => e.key !== 'prefer' && e.key !== 'answers'));
  // Guidance taught with an example also never enters conversation entity state.
  b.teach({ input: 'nara waves', replyText: 'nara waves back\n# keep calm', now: T0 });
  assert.ok(b.entityContinuitySummary().turns.length === 0);
  assert.ok(b.entityContinuitySummary().entities.length === 0);
});

test('entity state survives persistence round trips and feature toggle persistence', () => {
  const b = lessonBrain();
  const x = Brain.fromSave(clone(b.snapshot()));
  x.respond('telo', { seed: 1, now: T0 });
  const stateBefore = x.entityContinuitySummary();
  const restored = Brain.fromSave(clone(x.snapshot()));
  const stateAfter = restored.entityContinuitySummary();
  assert.deepEqual(stateAfter.turns, stateBefore.turns);
  assert.deepEqual(stateAfter.entities, stateBefore.entities);
  assert.equal(stateAfter.turnCounter, stateBefore.turnCounter);
  const originalReply = x.respond('luma', { seed: 2, now: T0 });
  const restoredReply = restored.respond('luma', { seed: 2, now: T0 });
  assert.equal(restoredReply.text, originalReply.text);
  assert.equal(restored.lastEntityProfile.resolved, true);
  assert.equal(restored.lastEntityProfile.referent.key, 'telo');
  const off = Brain.fromSave(clone(x.snapshot()));
  off.setFeature('entityContinuity', false);
  const savedOff = Brain.fromSave(clone(off.snapshot()));
  assert.equal(savedOff.settings.features.entityContinuity, false);
  assert.equal(savedOff.entityContinuitySummary().mode, 'off');
  savedOff.respond('luma', { seed: 2, now: T0 });
  assert.equal(savedOff.lastEntityProfile.mode, 'off');
  assert.ok(savedOff.lastDiagnostics.candidates.every(c => c.entityFactor === 1));
});

test('honest limits: continuity is recency-bounded and cannot resolve without learned relations', () => {
  const b = lessonBrain();
  // Older turns fall outside the three-turn referent window.
  const farTurns = ['telo', 'zeta one', 'zeta two', 'zeta three', 'luma'];
  const far = converse(b, farTurns, 1);
  assert.equal(far.profile.referent, null);
  assert.equal(far.profile.resolved, false);
  assert.notEqual(far.profile.reason, 'resolved-by-learned-context');
  const x = far.brain;
  const summary = x.entityContinuitySummary();
  assert.ok(summary.turns.length <= 4, 'turn history is bounded');
  assert.ok(summary.entities.length <= 12, 'entity store is bounded');
  assert.equal(summary.turns.some(t => t.turn === 1), false, 'oldest turn is evicted');
  // No pronoun or semantic rule exists: an unseen cue with no co-occurrence
  // stays unresolved instead of guessing the last-mentioned entity.
  const unknownCue = converse(b, ['telo', 'quor'], 1);
  assert.equal(unknownCue.profile.reason, 'no-learned-relation');
  assert.equal(unknownCue.profile.resolved, false);
  // Repeated distractor turns decay old entity weight in the stored state.
  const decay = Brain.fromSave(clone(b.snapshot()));
  decay.respond('telo', { seed: 1 });
  decay.respond('zeta one', { seed: 1 });
  const w1 = decay.entityContinuitySummary().entities.find(e => e.key === 'telo').weight;
  decay.respond('zeta two', { seed: 1 });
  const w2 = decay.entityContinuitySummary().entities.find(e => e.key === 'telo').weight;
  assert.ok(w2 < w1, 'entity recency decays as distractors arrive');
});
