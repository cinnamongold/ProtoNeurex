import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-02T00:00:00.000Z';
const T2 = '2026-01-03T00:00:00.000Z';

function run(brain, prompt, seed = 1) {
  const x = Brain.fromSave(clone(brain.snapshot()));
  x.chat = [];
  x.recentOutputs = [];
  const message = x.respond(prompt, { seed });
  return { message, cands: x.lastDiagnostics.candidates, diag: x.lastDiagnostics, brain: x };
}

function correctedFixture() {
  const b = new Brain({ seed: 13 });
  b.teach({ input: 'nori feeds pax', replyText: 'pax glows warm', now: T0 });
  b.teach({ input: 'nori feeds pax', replyText: 'pax glows warm', now: T0 });
  b.teach({ input: 'dax feeds pax', replyText: 'pax glows warm', now: T0 });
  b.teach({ input: 'zef feeds pax', replyText: 'pax glows warm', now: T0 });
  const msg = b.respond('nori feeds pax', { seed: 1, now: T0 });
  const fix = b.fixAnswer({ messageId: msg.id, text: 'pax dims cool', now: T1 });
  assert.equal(fix.ok, true);
  assert.equal(fix.changed, true);
  return b;
}

function withdrawnFixture(seed = 21) {
  const b = new Brain({ seed });
  const a = b.teach({ input: 'luma takes bren', replyText: 'bren hums low', now: T0 }).record;
  b.teach({ input: 'luma takes bren', replyText: 'bren hums low', now: T0 });
  b.teach({ input: 'tavi takes bren', replyText: 'bren hums low', now: T0 });
  const res = b.withdrawExperience(a.id, { reason: 'retracted-test', now: T1 });
  assert.equal(res.ok, true);
  assert.equal(res.record.withdrawn, true);
  return b;
}

test('belief claims carry support, confidence, status and audit provenance', () => {
  const b = correctedFixture();
  const summary = b.language.beliefSummary();
  assert.equal(summary.mode, 'revision');
  assert.equal(summary.active, 3);
  assert.equal(summary.superseded, 1);
  assert.equal(summary.retracted, 0);
  assert.equal(summary.revisedInputs, 1);
  const stale = b.language.beliefFor('nori feeds pax', 'pax glows warm');
  assert.equal(stale.status, 'superseded');
  assert.equal(stale.confidence, 0);
  assert.ok(stale.history.some(e => e.action === 'superseded' && e.recordId === 'exp_1' && e.to.includes('dims')));
  assert.ok(stale.history.some(e => e.action === 'taught' && e.at === T0));
  const active = b.language.beliefFor('nori feeds pax', 'pax dims cool');
  assert.equal(active.status, 'active');
  assert.equal(active.activeSupport, 2);
  assert.ok(active.confidence > 0.6 && active.confidence < 1);
  assert.ok(active.provenance.includes('exp_1'));
  assert.ok(stale.dependents.some(d => d.id === active.id), 'dependent active hypothesis is linked to the stale claim');
  assert.ok(summary.events.some(e => e.action === 'superseded' && e.recordId === 'exp_1'));
});

test('correction changes downstream candidate scores with the feature on and not off', () => {
  const b = correctedFixture();
  const on = run(b, 'nori feeds pax', 1);
  const offBrain = Brain.fromSave(clone(b.snapshot()));
  offBrain.setFeature('beliefRevision', false);
  const off = run(offBrain, 'nori feeds pax', 1);
  const onCurrent = on.cands.find(c => c.text === 'pax dims cool');
  const onStale = on.cands.find(c => c.text === 'pax glows warm');
  const offStale = off.cands.find(c => c.text === 'pax glows warm');
  assert.ok(onCurrent && offStale, 'current and stale replies are both generated');
  assert.equal(onCurrent.belief.status, 'active');
  assert.equal(onCurrent.belief.revised, true);
  assert.ok(onCurrent.beliefFactor > 1, 'updated active belief confidence adjusts the active candidate');
  assert.ok(onStale, 'stale reply is still constructed by other routes');
  assert.equal(onStale.belief.status, 'superseded');
  assert.ok(onStale.beliefFactor < 0.5, 'stale claim is discounted');
  assert.equal(offStale.belief, null);
  assert.equal(offStale.beliefFactor, 1);
  assert.equal(off.diag.beliefs.mode, 'off');
  assert.ok(on.cands.findIndex(c => c.text === 'pax dims cool') < on.cands.findIndex(c => c.text === 'pax glows warm'));
});

test('withdrawn evidence is retracted without erasing its audit and stops winning replies', () => {
  const b = withdrawnFixture();
  const rec = b.store.all()[0];
  assert.equal(rec.withdrawn, true);
  assert.equal(rec.withdrawnReason, 'retracted-test');
  assert.equal(rec.reply, 'bren hums low');
  assert.ok(rec.revisions.length >= 1);
  const claim = b.language.beliefFor('luma takes bren', 'bren hums low');
  assert.equal(claim.status, 'retracted');
  assert.equal(claim.activeSupport, 0);
  assert.ok(claim.history.some(e => e.action === 'retracted' && e.recordId === rec.id && e.reason === 'retracted-test'));
  assert.ok(claim.dependents.some(d => d.id.startsWith('tavi')));
  let onStaleHits = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const r = run(b, 'luma takes bren', seed);
    if (r.message.text === 'bren hums low') onStaleHits++;
    const stale = r.cands.find(c => c.text === 'bren hums low');
    assert.equal(stale.belief.status, 'retracted');
    assert.equal(stale.beliefFactor, 0.35);
  }
  assert.equal(onStaleHits, 0, 'retracted reply never wins with belief revision on');
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('beliefRevision', false);
  const offRun = run(off, 'luma takes bren', 1);
  const offStale = offRun.cands.find(c => c.text === 'bren hums low');
  const onStale = run(b, 'luma takes bren', 1).cands.find(c => c.text === 'bren hums low');
  assert.ok(offStale && onStale);
  assert.equal(offStale.beliefFactor, 1);
  assert.equal(offStale.belief, null);
  assert.ok(onStale.final < offStale.final, 'retraction discount lowers the stale candidate relative to baseline');
  assert.ok(onStale.final / (onStale.beliefFactor || 1) > offStale.final, 'the unpenalised base score is unchanged');
  assert.ok(b.store.all().some(r => r.id === rec.id && r.withdrawn), 'withdrawn record remains in the store');
});

test('withdrawal is dynamic and unrelated facts stay untouched', () => {
  const b = correctedFixture();
  b.teach({ input: 'kavo rings zenn', replyText: 'zenn echoes far', now: T2 });
  const before = b.language.beliefSummary();
  const kavo = b.store.all().find(r => r.input === 'kavo rings zenn');
  const res = b.withdrawExperience(kavo.id, { reason: 'wrong-fact', now: T2 });
  assert.equal(res.ok, true);
  assert.equal(res.changed, true);
  const after = b.language.beliefSummary();
  assert.equal(after.retracted, before.retracted + 1);
  assert.equal(b.language.beliefFor('kavo rings zenn', 'zenn echoes far').status, 'retracted');
  const current = b.language.beliefFor('nori feeds pax', 'pax dims cool');
  assert.equal(current.status, 'active');
  assert.equal(current.activeSupport, 2);
  assert.equal(b.language.beliefFor('dax feeds pax', 'pax glows warm').status, 'active');
  const twice = b.withdrawExperience(kavo.id, { reason: 'again', now: T2 });
  assert.equal(twice.changed, false);
});

test('negative controls: missing claims add no belief factor and contested claims keep both active', () => {
  const b = new Brain({ seed: 31 });
  b.teach({ input: 'mira holds kavo', replyText: 'kavo glows soft', now: T0 });
  b.teach({ input: 'mira holds kavo', replyText: 'kavo fades hard', now: T1 });
  const r = run(b, 'mira holds kavo', 1);
  assert.equal(r.diag.beliefs.contestedInputs, 1);
  assert.equal(r.diag.beliefs.revisedInputs, 0);
  const a = b.language.beliefFor('mira holds kavo', 'kavo glows soft');
  const c = b.language.beliefFor('mira holds kavo', 'kavo fades hard');
  assert.equal(a.status, 'active');
  assert.equal(c.status, 'active');
  assert.equal(a.confidence, c.confidence, 'equal support gives equal confidence; no forced resolution');
  const unknown = b.language.candidateBelief('mira holds kavo', 'unseen answer words');
  assert.equal(unknown, null);
  const cand = r.cands.find(x => x.text !== 'kavo glows soft' && x.text !== 'kavo fades hard');
  if (cand) assert.equal(cand.beliefFactor, 1);
});

test('belief state survives persistence round trips and feature toggle persistence', () => {
  const b = correctedFixture();
  const before = b.language.beliefSummary();
  const restored = Brain.fromSave(clone(b.snapshot()));
  const after = restored.language.beliefSummary();
  assert.deepEqual(after, before);
  assert.equal(restored.language.beliefFor('nori feeds pax', 'pax glows warm').status, 'superseded');
  assert.equal(restored.store.all()[0].revisions.length, 2);
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('beliefRevision', false);
  const savedOff = Brain.fromSave(clone(off.snapshot()));
  assert.equal(savedOff.settings.features.beliefRevision, false);
  assert.equal(savedOff.language.beliefSummary().mode, 'off');
  assert.equal(savedOff.language.beliefFor('nori feeds pax', 'pax glows warm'), null);
});

test('honest limits: correction cannot invent a replacement and stale penalties are soft', () => {
  const b = new Brain({ seed: 41 });
  b.teach({ input: 'zora pats lumi', replyText: 'lumi purrs low', now: T0 });
  const msg = b.respond('zora pats lumi', { seed: 1, now: T0 });
  const fix = b.fixAnswer({ messageId: msg.id, text: 'lumi purrs low', now: T1 });
  assert.equal(fix.changed, false);
  const claim = b.language.beliefFor('zora pats lumi', 'lumi purrs low');
  assert.equal(claim.status, 'active');
  assert.equal(claim.activeSupport, 1);
  const bad = b.withdrawExperience('exp_missing');
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'missing');
  assert.equal(b.language.beliefFor('zora pats lumi', 'lumi purrs low').status, 'active');
});
