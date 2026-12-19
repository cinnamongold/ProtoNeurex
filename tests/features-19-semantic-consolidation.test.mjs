import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-02T00:00:00.000Z';

function fixture() {
  const b = new Brain({ seed: 19 });
  const rows = [
    ['kavo holds luma', 'luma glows warm'],
    ['milo holds luma', 'luma glows warm'],
    ['sora holds luma', 'luma glows warm'],
    ['dax holds zen', 'zen rests cool'],
    ['mira holds bren', 'bren rests cool'],
    ['pico holds tavi', 'tavi rests cool']
  ];
  for (const [input, replyText] of rows) b.teach({ input, replyText, now: T0 });
  return b;
}

function run(brain, prompt, seed = 1) {
  const x = Brain.fromSave(clone(brain.snapshot()));
  x.chat = [];
  x.recentOutputs = [];
  const message = x.respond(prompt, { seed });
  return { message, cands: x.lastDiagnostics.candidates, diag: x.lastDiagnostics, brain: x };
}

test('consolidation derives repeated cross-episode associations with provenance and purity', () => {
  const b = fixture();
  const summary = b.language.consolidationSummary(b.language.keyList('nora holds luma'));
  assert.equal(summary.mode, 'consolidated');
  assert.equal(summary.entryCount, 7);
  assert.equal(summary.keyCount, 2, 'only repeated input keys with repeated reply associations are consolidated');
  const entry = b.language.consolidationSummary().entries.find(e => e.inputKey === 'luma' && e.replyKey === 'glows');
  assert.ok(entry, 'luma→glows is consolidated from three distinct experiences');
  assert.equal(entry.support, 3);
  assert.equal(entry.totalDocs, 3);
  assert.equal(entry.purity, 1);
  assert.ok(Math.abs(entry.confidence - 0.8) < 1e-4, 'Laplace confidence (3+1)/(3+0+2)');
  assert.deepEqual(entry.docIds.slice().sort(), ['exp_1', 'exp_2', 'exp_3']);
  assert.equal(entry.exceptionsCount, 0);
  assert.ok(summary.profile.keys.some(k => k.inputKey === 'luma' && k.replyKey === 'glows'));
  assert.ok(summary.profile.keys.some(k => k.inputKey === 'holds' && k.confidence === 0.5));
  // Identity keys are not consolidated as cross-episode associations.
  assert.equal(summary.entries.some(e => e.inputKey === 'luma' && e.replyKey === 'luma'), false);
  const noLinks = b.language.consolidationCandidate(['unseen', 'qorp'], 'totally unrelated reply');
  assert.equal(noLinks.factor, 1);
  assert.equal(noLinks.reason, 'no-consolidated-links');
});

test('consolidated associations lift shared-reply scores while the exception stays available', () => {
  const b = fixture();
  let onSharedFactor = null, offSharedFactor = null, onExceptionFactor = null;
  const onCounts = {}, offCounts = {};
  let exceptionCandidates = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const on = run(b, 'nora holds luma', seed);
    onCounts[on.message.text] = (onCounts[on.message.text] || 0) + 1;
    const shared = on.cands.find(c => c.text === 'luma glows warm');
    const exception = on.cands.find(c => c.text === 'luma rests cool');
    assert.ok(shared, 'shared associative reply is generated');
    assert.equal(shared.consolidation.reason, 'consolidated-support');
    assert.equal(shared.consolidationFactor, +(1 + 0.5 * shared.consolidation.score).toFixed(4));
    onSharedFactor = shared.consolidationFactor;
    if (exception) {
      exceptionCandidates++;
      onExceptionFactor = exception.consolidationFactor;
      assert.ok(exception.consolidationFactor <= shared.consolidationFactor, 'the rare reply gets no more consolidated boost than the shared one');
    }
    const offBrain = Brain.fromSave(clone(b.snapshot()));
    offBrain.setFeature('semanticConsolidation', false);
    const off = run(offBrain, 'nora holds luma', seed);
    offCounts[off.message.text] = (offCounts[off.message.text] || 0) + 1;
    const offShared = off.cands.find(c => c.text === 'luma glows warm');
    offSharedFactor = offShared.consolidationFactor;
    assert.equal(offShared.consolidation.mode, 'off');
    assert.equal(off.diag.consolidation.mode, 'off');
    assert.ok(shared.final > offShared.final, 'consolidation increases the downstream score of the supported reply');
  }
  assert.ok(onSharedFactor > 1, 'shared reply receives a consolidated factor');
  assert.equal(offSharedFactor, 1);
  assert.ok(exceptionCandidates >= 10, 'rare exception remains a candidate on every matched seed');
  assert.ok(onExceptionFactor !== null && onExceptionFactor < onSharedFactor);
  // The rare exception still wins its own structural query, showing it survives.
  for (let seed = 1; seed <= 6; seed++) assert.equal(run(b, 'nora holds zen', seed).message.text, 'zen rests cool');
});

test('missing evidence stays neutral and contradictory associations remain distinguishable', () => {
  const b = new Brain({ seed: 23 });
  b.teach({ input: 'kora takes luma', replyText: 'luma glows warm', now: T0 });
  b.teach({ input: 'milo takes luma', replyText: 'luma glows warm', now: T0 });
  b.teach({ input: 'sora takes luma', replyText: 'luma rests cool', now: T0 });
  const summary = b.language.consolidationSummary();
  const glows = summary.entries.find(e => e.inputKey === 'luma' && e.replyKey === 'glows');
  const rests = summary.entries.find(e => e.inputKey === 'luma' && e.replyKey === 'rests');
  assert.ok(glows);
  assert.equal(rests, undefined, 'a single-document reply is an exception, not a consolidated association');
  assert.equal(glows.support, 2);
  assert.equal(glows.exceptionsCount, 1);
  assert.deepEqual(glows.exceptionDocIds, ['exp_3']);
  assert.ok(Math.abs(glows.confidence - 0.6) < 1e-4, 'exception lowers confidence to (2+1)/(2+1+2)');
  const exceptionCand = b.language.consolidationCandidate(['luma'], 'luma rests cool');
  assert.equal(exceptionCand.factor, 1);
  assert.equal(exceptionCand.reason, 'no-consolidated-links', 'contradiction is visible in glows provenance, not mistaken for missing evidence');
  const fresh = new Brain({ seed: 29 });
  fresh.teach({ input: 'zumi waits', replyText: 'zumi stands', now: T0 });
  assert.equal(fresh.language.consolidationSummary().entryCount, 0, 'one episode has no cross-episode association');
  assert.equal(fresh.language.consolidationCandidate(fresh.language.keyList('zumi waits'), 'zumi stands').reason, 'no-consolidated-links');
  assert.equal(fresh.language.consolidationCandidate([], '').reason, 'no-content-keys');
});

test('corrections and withdrawals rebuild consolidated state dynamically', () => {
  const b = fixture();
  // Isolate consolidation rebuild from feature 33 attribution steering, which
  // would already prefer the corrected reply on the second similar input.
  b.setFeature('errorAttribution', false);
  b.setFeature('crossTurnCredit', false);
  assert.ok(b.language.consolidationSummary().entries.some(e => e.inputKey === 'luma' && e.replyKey === 'warm'));
  // Two corrections to the same new reply create a new consolidated reply key
  // and remove the old one from consolidated support.
  const msg1 = b.respond('kavo holds luma', { seed: 1, now: T0 });
  const fix1 = b.fixAnswer({ messageId: msg1.id, text: 'luma glows bright', now: T1 });
  assert.equal(fix1.ok && fix1.changed, true);
  const msg2 = b.respond('milo holds luma', { seed: 1, now: T0 });
  const fix2 = b.fixAnswer({ messageId: msg2.id, text: 'luma glows bright', now: T1 });
  assert.equal(fix2.ok && fix2.changed, true);
  const corr = b.language.consolidationSummary().entries.find(e => e.inputKey === 'luma' && e.replyKey === 'bright');
  assert.ok(corr, 'corrected reply key is consolidated');
  assert.equal(corr.support, 2);
  assert.deepEqual(corr.docIds.slice().sort(), ['exp_1', 'exp_2']);
  assert.equal(b.language.consolidationSummary().entries.some(e => e.inputKey === 'luma' && e.replyKey === 'warm'), false, 'old reply key lost shared support');
  // Withdrawal drops dissolved support and provenance immediately.
  const first = b.store.all()[0];
  b.withdrawExperience(first.id, { reason: 'retired-consolidation', now: T1 });
  assert.equal(b.language.consolidationSummary().entries.some(e => e.inputKey === 'luma' && e.replyKey === 'bright'), false);
  const afterWd = b.language.consolidationSummary();
  assert.equal(afterWd.entries.some(e => e.docIds.includes(first.id)), false, 'withdrawn experience is removed from all consolidated provenance');
  // New repeated evidence creates a new consolidated association.
  const x = fixture();
  assert.equal(x.language.consolidationSummary().entries.some(e => e.inputKey === 'luma' && e.replyKey === 'rings'), false);
  x.teach({ input: 'toki holds luma', replyText: 'luma rings bright', now: T1 });
  x.teach({ input: 'vemi holds luma', replyText: 'luma rings bright', now: T1 });
  const grown = x.language.consolidationSummary().entries.find(e => e.inputKey === 'luma' && e.replyKey === 'rings');
  assert.ok(grown && grown.support === 2);
});

test('guidance is never consolidated into dialogue and guided provenance is counted separately', () => {
  const b = new Brain({ seed: 31 });
  b.teach({ input: 'kavo folds luma', replyText: 'luma glows warm\n# secret guidance token', now: T0 });
  b.teach({ input: 'milo folds luma', replyText: 'luma glows warm\n# secret guidance token', now: T0 });
  const summary = b.language.consolidationSummary();
  for (const e of summary.entries) {
    assert.notEqual(e.inputKey, 'secret');
    assert.notEqual(e.replyKey, 'secret');
    assert.notEqual(e.inputKey, 'guidance');
    assert.notEqual(e.replyKey, 'guidance');
  }
  const guided = summary.entries.filter(e => e.guidedDocs > 0);
  assert.ok(guided.length > 0, 'guided experiences keep provenance counts');
  assert.ok(b.language.consolidationCandidate(b.language.keyList('kavo folds luma'), 'luma glows warm').matched.every(m => !m.replyKey.includes('secret')));
  for (let seed = 1; seed <= 4; seed++) {
    const r = run(b, 'kavo folds luma', seed);
    assert.ok(!r.message.text.includes('#') && !r.message.text.includes('secret'));
  }
});

test('consolidation state survives round trips and feature toggle persistence', () => {
  const b = fixture();
  const before = b.language.consolidationSummary(b.language.keyList('nora holds luma'));
  const restored = Brain.fromSave(clone(b.snapshot()));
  const after = restored.language.consolidationSummary(b.language.keyList('nora holds luma'));
  assert.deepEqual(after, before);
  const r1 = run(b, 'nora holds luma', 3);
  const r2 = run(restored, 'nora holds luma', 3);
  assert.equal(r1.message.text, r2.message.text);
  assert.deepEqual(r2.cands.map(c => [c.text, c.consolidationFactor]), r1.cands.map(c => [c.text, c.consolidationFactor]));
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('semanticConsolidation', false);
  const savedOff = Brain.fromSave(clone(off.snapshot()));
  assert.equal(savedOff.settings.features.semanticConsolidation, false);
  assert.equal(savedOff.language.consolidationSummary().mode, 'off');
  assert.equal(savedOff.language.consolidationSummary().entryCount, 0);
  const offRun = run(savedOff, 'nora holds luma', 3);
  assert.ok(offRun.cands.every(c => c.consolidationFactor === 1));
});

test('independent concepts and post-correction state remain separate consolidated structures', () => {
  const b = fixture();
  const before = b.language.consolidationSummary().entries.find(e => e.inputKey === 'luma' && e.replyKey === 'glows');
  const report = {
    on: b.language.consolidationCandidate(b.language.keyList('nora holds luma'), 'luma glows warm'),
    exception: b.language.consolidationCandidate(b.language.keyList('nora holds zen'), 'zen rests cool')
  };
  assert.ok(report.on.factor > report.exception.factor);
  assert.equal(before.support, 3);
  // A failed withdrawal must not mutate consolidated state.
  const snap = JSON.stringify(b.language.consolidationSummary());
  const bad = b.withdrawExperience('exp_missing');
  assert.equal(bad.ok, false);
  assert.equal(JSON.stringify(b.language.consolidationSummary()), snap);
});

test('honest limits: consolidation needs repeated evidence and cannot invent an unseen reply', () => {
  const b = fixture();
  const phantom = b.language.consolidationCandidate(b.language.keyList('nora holds luma'), 'qorp zemi flarn');
  assert.equal(phantom.factor, 1);
  assert.equal(phantom.reason, 'no-consolidated-links');
  const empty = new Brain({ seed: 37 });
  assert.equal(empty.language.consolidationSummary().entryCount, 0);
  assert.equal(empty.language.consolidationCandidate(empty.language.keyList('anything'), 'anything').reason, 'no-consolidated-links');
  assert.equal(b.language.consolidationSummary().entryCount <= 400, true, 'consolidation table is bounded');
});
