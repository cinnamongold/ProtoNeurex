import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-02T00:00:00.000Z';

function fixture(newConfirmations = 2, { conflictFeature = false } = {}) {
  const b = new Brain({ seed: 23 });
  b.teach({ input: 'kavo signal', replyText: 'amber light', now: T0 });
  b.teach({ input: 'milo path', replyText: 'silver chime', now: T0 });
  for (let i = 0; i < newConfirmations; i++) {
    b.teach({ input: 'kavo signal', replyText: 'cobalt bell', now: T0 });
  }
  if (!conflictFeature) b.setFeature('contradictionDetection', false);
  return b;
}

function counts(brain, prompt, seeds = 12) {
  const out = {};
  for (let seed = 1; seed <= seeds; seed++) {
    const x = Brain.fromSave(clone(brain.snapshot()));
    x.chat = [];
    x.recentOutputs = [];
    const msg = x.respond(prompt, { seed });
    out[msg.text] = (out[msg.text] || 0) + 1;
  }
  return out;
}

function run(brain, prompt, seed = 1) {
  const x = Brain.fromSave(clone(brain.snapshot()));
  x.chat = [];
  x.recentOutputs = [];
  const message = x.respond(prompt, { seed });
  return { message, cands: x.lastDiagnostics.candidates, diag: x.lastDiagnostics };
}

test('interference data contract identifies representative prior evidence and degradation risk', () => {
  const b = fixture(2);
  const summary = b.language.interferenceSummary();
  assert.equal(summary.mode, 'managed');
  assert.equal(summary.groupCount, 1);
  assert.equal(summary.anchorCount, 1);
  const g = summary.groups[0];
  assert.equal(g.inputKey, 'kavo signal');
  assert.equal(g.representativeDocId, 'exp_1');
  assert.equal(g.priorReplyKey, 'amber light');
  assert.equal(g.priorReplyText, 'amber light');
  assert.deepEqual(g.priorDocIds, ['exp_1']);
  assert.equal(g.priorSupport, 1);
  assert.equal(g.newSupport, 2);
  assert.equal(g.totalDocs, 2);
  assert.equal(g.supportRatio, 2);
  assert.equal(g.rawRisk, 0.3333);
  assert.equal(g.adaptationFade, 1);
  assert.equal(g.risk, 0.3333);
  assert.equal(g.newReplies.length, 1);
  assert.equal(g.newReplies[0].replyKey, 'cobalt bell');
  assert.deepEqual(g.newReplies[0].docIds, ['exp_3']);
  assert.equal(g.newReplies[0].support, 2);
  const anchored = b.language.interferenceCandidate(b.language.keyList('kavo signal'), 'amber light', { gain: 0.8 });
  assert.equal(anchored.reason, 'protect-representative-prior');
  assert.equal(anchored.factor, +(1 + 0.8 * 0.3333).toFixed(4));
  assert.equal(anchored.representativeDocId, 'exp_1');
  assert.equal(anchored.priorSupport, 1);
  assert.equal(anchored.newSupport, 2);
  const newer = b.language.interferenceCandidate(b.language.keyList('kavo signal'), 'cobalt bell', { gain: 0.8 });
  assert.equal(newer.factor, 1);
  assert.equal(newer.reason, 'not-prior-anchor');
  const unrelated = b.language.interferenceCandidate(b.language.keyList('milo path'), 'silver chime', { gain: 0.8 });
  assert.equal(unrelated.factor, 1);
  assert.equal(unrelated.reason, 'no-interference');
});

test('sequential conflicting training retains older capability with interference management on', () => {
  // contradictionDetection is disabled here to isolate feature 20's balancing
  // from feature 12's conflict handling; both modes keep the same other flags.
  const b = fixture(2);
  // Isolate interference control from the newer chemistry layer.
  b.setFeature('neurochemistry', false);
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('interferenceManagement', false);
  const onCounts = counts(b, 'kavo signal', 20);
  const offCounts = counts(off, 'kavo signal', 20);
  assert.ok((onCounts['amber light'] || 0) >= 17, 'older reply is retained on most seeds: ' + JSON.stringify(onCounts));
  assert.equal(offCounts['amber light'] || 0, 0, 'baseline forgets the older reply: ' + JSON.stringify(offCounts));
  assert.equal(offCounts['cobalt bell'], 20);
  const onCand = run(b, 'kavo signal', 1).cands.find(c => c.text === 'amber light');
  assert.equal(onCand.interference.reason, 'protect-representative-prior');
  assert.ok(onCand.interferenceFactor > 1);
  const oldRun = run(b, 'kavo signal', 1);
  const offRun = (() => {
    const x = Brain.fromSave(clone(off.snapshot())); x.chat = []; x.recentOutputs = [];
    x.respond('kavo signal', { seed: 1 });
    return { cands: x.lastDiagnostics.candidates, diag: x.lastDiagnostics };
  })();
  assert.ok(onCand.final > offRun.cands.find(c => c.text === 'amber light').final, 'anchor score is lifted relative to baseline');
  assert.equal(oldRun.diag.interference.mode, 'managed');
  assert.equal(offRun.diag.interference.mode, 'off');
  assert.ok(offRun.cands.every(c => c.interferenceFactor === 1));
});

test('strong repeated new evidence still adapts and unrelated old capabilities stay intact', () => {
  const b = fixture(6);
  // Isolate interference control from the newer exploration budget.
  b.setFeature('adaptiveExploration', false);
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('interferenceManagement', false);
  const summary = b.language.interferenceSummary();
  const g = summary.groups[0];
  assert.equal(g.rawRisk, +(5 / 7).toFixed(4));
  assert.equal(g.adaptationFade, 0.25, 'protection fades once new support exceeds 3x old support');
  assert.equal(g.risk, +(5 / 7 * 0.25).toFixed(4));
  const onCounts = counts(b, 'kavo signal', 20);
  const offCounts = counts(off, 'kavo signal', 20);
  assert.ok((onCounts['cobalt bell'] || 0) >= 18, 'adapted reply still wins with strong new evidence: ' + JSON.stringify(onCounts));
  assert.ok((offCounts['cobalt bell'] || 0) >= 18);
  // Unrelated previously learned capability is retained in both modes.
  assert.equal(counts(b, 'milo path', 6)['silver chime'], 6);
  assert.equal(counts(off, 'milo path', 6)['silver chime'], 6);
  // Very dominant new evidence removes protection entirely.
  const dominant = fixture(10);
  const dg = dominant.language.interferenceSummary().groups[0];
  assert.equal(dg.supportRatio, 10);
  assert.equal(dg.adaptationFade, 0);
  assert.equal(dg.risk, 0);
  assert.equal(dominant.language.interferenceCandidate(dominant.language.keyList('kavo signal'), 'amber light').factor, 1);
});

test('negative controls: equal updates, distinct scopes and unique inputs are not interference', () => {
  const equal = fixture(1);
  assert.equal(equal.language.interferenceSummary().groupCount, 0);
  assert.equal(equal.language.interferenceCandidate(equal.language.keyList('kavo signal'), 'amber light').factor, 1);
  const scoped = new Brain({ seed: 29 });
  scoped.teach({ input: 'kavo signal', replyText: 'amber light', context: 'first dawn', now: T0 });
  scoped.teach({ input: 'kavo signal', replyText: 'cobalt light', context: 'last dusk', now: T0 });
  scoped.teach({ input: 'kavo signal', replyText: 'cobalt light', context: 'last dusk', now: T0 });
  assert.equal(scoped.language.interferenceSummary().groupCount, 0, 'separate context scopes are not conflicting updates');
  assert.equal(scoped.language.interferenceCandidate(scoped.language.keyList('kavo signal'), 'amber light').factor, 1);
  const unique = new Brain({ seed: 31 });
  unique.teach({ input: 'zora waits', replyText: 'zora stands calm', now: T0 });
  assert.equal(unique.language.interferenceSummary().groupCount, 0);
  assert.equal(unique.language.interferenceCandidate(unique.language.keyList('zora waits'), 'zora stands calm').reason, 'no-interference');
});

test('interference anchors update dynamically on withdrawal, correction and new evidence', () => {
  const b = fixture(2);
  const old = b.store.all()[0];
  const wd = b.withdrawExperience(old.id, { reason: 'retired-anchor', now: T1 });
  assert.equal(wd.ok, true);
  assert.equal(b.language.interferenceSummary().groupCount, 0, 'withdrawn anchor no longer represents active prior evidence');
  assert.equal(b.language.interferenceCandidate(b.language.keyList('kavo signal'), 'amber light').factor, 1);
  // Re-taught evidence after the newer claim becomes the new prior anchor.
  b.teach({ input: 'kavo signal', replyText: 'amber light', now: T1 });
  assert.equal(b.language.interferenceSummary().groupCount, 0, 'one newer support has not outgrown the 2x anchor yet');
  b.teach({ input: 'kavo signal', replyText: 'amber light', now: T1 });
  b.teach({ input: 'kavo signal', replyText: 'amber light', now: T1 });
  const s = b.language.interferenceSummary();
  assert.equal(s.groupCount, 1);
  assert.equal(s.groups[0].priorReplyKey, 'cobalt bell', 'earliest active reply is the prior anchor');
  assert.equal(s.groups[0].priorSupport, 2);
  assert.equal(s.groups[0].newSupport, 3);
  assert.equal(s.groups[0].risk, +(1 / 5).toFixed(4), 'newer evidence outgrew the active anchor');
  // A correction changes the variant key and rebuilds interference without stale docs.
  const x = fixture(2);
  const msg = x.respond('kavo signal', { seed: 1, now: T0 });
  const fix = x.fixAnswer({ messageId: msg.id, text: 'amber crimson', now: T1 });
  assert.equal(fix.ok && fix.changed, true);
  const corrected = x.language.interferenceSummary();
  assert.equal(corrected.groups.length, 1);
  assert.equal(corrected.groups[0].priorReplyKey, 'amber crimson', 'correction rebuilds the anchor using the current reply key');
  assert.equal(corrected.groups[0].priorReplyText, 'amber crimson');
  assert.equal(corrected.groups[0].priorReplyKey === 'amber light', false, 'no stale pre-correction anchor remains');
  const snap = JSON.stringify(x.language.interferenceSummary());
  assert.equal(x.withdrawExperience('exp_missing').ok, false);
  assert.equal(JSON.stringify(x.language.interferenceSummary()), snap);
});

test('guidance never enters interference dialogue and prior evidence provenance is preserved', () => {
  const b = new Brain({ seed: 37 });
  b.teach({ input: 'kavo signal', replyText: 'amber light\n# keep guidance secret', now: T0 });
  b.teach({ input: 'kavo signal', replyText: 'cobalt bell', now: T0 });
  b.teach({ input: 'kavo signal', replyText: 'cobalt bell', now: T0 });
  const g = b.language.interferenceSummary().groups[0];
  assert.equal(g.priorReplyText, 'amber light');
  assert.ok(!g.priorReplyText.includes('#') && !g.priorReplyText.includes('secret'));
  assert.equal(g.inputKey.includes('guidance'), false);
  assert.equal(b.language.interferenceCandidate(b.language.keyList('kavo signal'), 'amber light').factor > 1, true);
  for (let seed = 1; seed <= 4; seed++) {
    const r = run(b, 'kavo signal', seed);
    assert.ok(!r.message.text.includes('secret'));
  }
});

test('interference state survives persistence round trips and feature toggle persistence', () => {
  const b = fixture(2);
  const before = b.language.interferenceSummary();
  const restored = Brain.fromSave(clone(b.snapshot()));
  assert.deepEqual(restored.language.interferenceSummary(), before);
  const r1 = run(b, 'kavo signal', 4);
  const r2 = run(restored, 'kavo signal', 4);
  assert.equal(r1.message.text, r2.message.text);
  assert.deepEqual(r2.cands.map(c => [c.text, c.interferenceFactor, c.interference?.reason]), r1.cands.map(c => [c.text, c.interferenceFactor, c.interference?.reason]));
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('interferenceManagement', false);
  const savedOff = Brain.fromSave(clone(off.snapshot()));
  assert.equal(savedOff.settings.features.interferenceManagement, false);
  assert.equal(savedOff.language.interferenceSummary().mode, 'off');
  assert.equal(savedOff.language.interferenceSummary().groupCount, 0);
  const offRun = run(savedOff, 'kavo signal', 4);
  assert.ok(offRun.cands.every(c => c.interferenceFactor === 1));
  assert.equal(offRun.diag.interference.mode, 'off');
});

test('honest limits: no interference without active conflicting evidence and bounded anchors', () => {
  const empty = new Brain({ seed: 41 });
  assert.equal(empty.language.interferenceSummary().groupCount, 0);
  assert.equal(empty.language.interferenceCandidate(empty.language.keyList('unseen'), 'reply').reason, 'no-interference');
  const b = fixture(2);
  const c = b.language.interferenceCandidate(b.language.keyList('kavo signal'), 'amber light', { gain: 0.8 });
  assert.ok(c.factor > 1 && c.factor <= 1.8, 'interference factor is bounded by gain');
  assert.equal(b.language.interferenceSummary().anchorCount <= 64, true, 'representative anchors are bounded');
  // A completely copied single example produces no anchor.
  const one = new Brain({ seed: 43 });
  one.teach({ input: 'luma path', replyText: 'luma glows', now: T0 });
  assert.equal(one.language.interferenceSummary().groupCount, 0);
  assert.equal(one.language.interferenceCandidate(one.language.keyList('luma path'), 'luma glows').factor, 1);
});
