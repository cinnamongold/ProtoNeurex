import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { parseTemporalQuery } from '../src/features.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';
const TM = '2026-01-05T00:00:00.000Z';
const T2 = '2026-01-10T00:00:00.000Z';
const T3 = '2026-01-15T00:00:00.000Z';

function run(brain, prompt, seed = 1) {
  const x = Brain.fromSave(clone(brain.snapshot()));
  x.chat = [];
  x.recentOutputs = [];
  const message = x.respond(prompt, { seed });
  return { message, cands: x.lastDiagnostics.candidates, diag: x.lastDiagnostics };
}

// Two separate observations of a changing state, days apart, so both remain
// in the store but the later one is current.
function stateFixture() {
  const b = new Brain({ seed: 33 });
  b.teach({ input: 'kora hums at dawn', replyText: 'kora glows pale', now: T0 });
  b.teach({ input: 'kora hums at dawn', replyText: 'kora dims deep', now: T2 });
  return b;
}

// A correction revises the same record: the earlier reply survives only as a
// validity interval in the audit history.
function correctedFixture() {
  const b = new Brain({ seed: 35 });
  b.teach({ input: 'vemi takes bren', replyText: 'bren rings low', now: T0 });
  const msg = b.respond('vemi takes bren', { seed: 1, now: T0 });
  const fix = b.fixAnswer({ messageId: msg.id, text: 'bren rings high', now: T2 });
  assert.equal(fix.ok, true);
  assert.equal(fix.changed, true);
  return b;
}

test('temporal data contract exposes validity intervals, provenance and exact-time recall', () => {
  const b = stateFixture();
  const summary = b.language.temporalSummary('kora hums at dawn');
  assert.equal(summary.mode, 'intervals');
  assert.equal(summary.inputs, 1);
  assert.equal(summary.events, 2);
  assert.equal(summary.now, T2);
  assert.equal(summary.stateProgression, true);
  assert.equal(summary.history.length, 2);
  const first = summary.history.find(h => h.replyText === 'kora glows pale');
  const second = summary.history.find(h => h.replyText === 'kora dims deep');
  assert.equal(first.from, T0);
  assert.equal(first.to, null);
  assert.equal(first.recordId, 'exp_1');
  assert.equal(first.revisionIndex, 0);
  assert.equal(first.active, true);
  assert.equal(second.from, T2);
  assert.equal(second.recordId, 'exp_2');
  const mid = b.language.recallAt('kora hums at dawn', Date.parse(TM));
  assert.equal(mid.length, 1);
  assert.equal(mid[0].replyText, 'kora glows pale');
  assert.equal(mid[0].recordId, 'exp_1');
  assert.equal(mid[0].ageMs, Date.parse(TM) - Date.parse(T0));
  const after = b.language.recallAt('kora hums at dawn', Date.parse(T2));
  assert.equal(after.length, 1);
  assert.equal(after[0].replyText, 'kora dims deep');
  assert.equal(b.language.recallAt('kora hums at dawn', Date.parse('2025-12-31T00:00:00Z')).length, 0);
});

test('current and historical queries select different states only with temporal knowledge on', () => {
  const b = stateFixture();
  // Isolate temporal recall from adaptive exploration's novelty-dependent budget
  // and feature 38 self-supervised candidate preferences.
  b.setFeature('adaptiveExploration', false);
  b.setFeature('selfSupervisedLearning', false);
  let onCurrent = 0, onHistorical = 0, offCurrent = 0, offHistorical = 0;
  const offCurrentChoices = [], offHistoricalChoices = [];
  for (let seed = 1; seed <= 12; seed++) {
    const cur = run(b, 'kora hums at dawn', seed);
    const hist = run(b, 'kora hums at dawn 2026-01-05', seed);
    if (cur.message.text === 'kora dims deep') onCurrent++;
    if (hist.message.text === 'kora glows pale') onHistorical++;
    const curCand = cur.cands.find(c => c.text === 'kora dims deep');
    const oldCand = cur.cands.find(c => c.text === 'kora glows pale');
    assert.equal(curCand.temporalFactor, 1.5);
    assert.equal(curCand.temporal.validAt, true);
    assert.equal(oldCand.temporalFactor, 0.25);
    assert.equal(oldCand.temporal.reason, 'older-than-latest');
    assert.equal(hist.diag.temporal.queryTime, TM);
    const histOld = hist.cands.find(c => c.text === 'kora glows pale');
    const histNew = hist.cands.find(c => c.text === 'kora dims deep');
    assert.equal(histOld.temporalFactor, 1.5);
    assert.equal(histOld.temporal.reason, 'valid-at-query-time');
    assert.equal(histNew.temporalFactor, 0.25);
    const offBrain = Brain.fromSave(clone(b.snapshot()));
    offBrain.setFeature('temporalKnowledge', false);
    const offCur = run(offBrain, 'kora hums at dawn', seed);
    const offHist = run(offBrain, 'kora hums at dawn 2026-01-05', seed);
    if (offCur.message.text === 'kora dims deep') offCurrent++;
    if (offHist.message.text === 'kora glows pale') offHistorical++;
    offCurrentChoices.push(offCur.message.text);
    offHistoricalChoices.push(offHist.message.text);
    assert.ok(offCur.cands.every(c => c.temporalFactor === 1));
    assert.equal(offHist.diag.temporal.mode, 'off');
  }
  assert.equal(onCurrent, 12);
  assert.equal(onHistorical, 12);
  assert.ok(offCurrent < onCurrent && offCurrent > 0, 'baseline shows no recency preference');
  assert.ok(offHistorical < onHistorical && offHistorical > 0, 'baseline shows no historical recall');
  // Baseline uses the same stripped query, so each seed chooses the same reply;
  // direct-match priority changed the old 6/6 split, so compare per-seed replies.
  assert.deepEqual(offHistoricalChoices, offCurrentChoices, 'baseline treats historical text as the same current query');
});

test('correction keeps the earlier state queryable without overwriting current knowledge', () => {
  const b = correctedFixture();
  const summary = b.language.temporalSummary('vemi takes bren');
  assert.equal(summary.history.length, 2);
  const old = summary.history.find(h => h.replyText === 'bren rings low');
  const cur = summary.history.find(h => h.replyText === 'bren rings high');
  assert.equal(old.from, T0);
  assert.equal(old.to, T2);
  assert.equal(old.active, false);
  assert.equal(cur.from, T2);
  assert.equal(cur.to, null);
  assert.equal(cur.active, true);
  assert.equal(cur.recordId, old.recordId);
  let onCurrent = 0, onHistory = 0, offHistory = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const cur = run(b, 'vemi takes bren', seed);
    const hist = run(b, 'vemi takes bren 2026-01-05', seed);
    if (cur.message.text === 'bren rings high') onCurrent++;
    if (hist.message.text === 'bren rings low') onHistory++;
    const historicalOld = hist.cands.find(c => c.text === 'bren rings low');
    assert.ok(historicalOld, 'historical reply is proposed from the revision interval');
    assert.equal(historicalOld.temporalFactor, 1.5);
    assert.equal(historicalOld.temporal.claim.recordId, old.recordId);
    assert.equal(historicalOld.temporal.claim.revisionIndex, 0);
    const current = cur.cands.find(c => c.text === 'bren rings high');
    assert.equal(current.temporalFactor, 1.5);
    const offBrain = Brain.fromSave(clone(b.snapshot()));
    offBrain.setFeature('temporalKnowledge', false);
    const offHist = run(offBrain, 'vemi takes bren 2026-01-05', seed);
    if (offHist.message.text === 'bren rings low') offHistory++;
  }
  assert.ok(onCurrent >= 7, `current correction should win, got ${onCurrent}/8`);
  assert.ok(onHistory >= 7, `historical reply should be recalled, got ${onHistory}/8`);
  assert.equal(offHistory, 0, 'without temporal knowledge the old reply is not proposed');
  assert.equal(b.language.recallAt('vemi takes bren', Date.parse(TM))[0].replyText, 'bren rings low');
  assert.equal(b.language.recallAt('vemi takes bren', Date.parse(T3))[0].replyText, 'bren rings high');
});

test('negative controls: missing timestamps, unrelated candidates and tied observations stay unforced', () => {
  const b = stateFixture();
  const missing = run(b, 'kora hums at dawn 2025-12-31', 1);
  assert.equal(missing.diag.temporal.recalled.length, 0);
  assert.notEqual(missing.message.text, 'kora glows pale', 'a time before all observations never recalls the historical reply');
  const oldAtMissing = missing.cands.find(c => c.text === 'kora glows pale');
  assert.equal(oldAtMissing.temporalFactor, 0.25, 'claims outside their interval stay discounted with no valid recall');
  assert.equal(missing.cands[0].origins.includes('temporal'), false);
  const unrelated = b.language.temporalCandidate('kora hums at dawn', 'totally unseen reply');
  assert.equal(unrelated.factor, 1);
  assert.equal(unrelated.mode, 'none');
  const parsedWord = parseTemporalQuery('before kora hums at dawn');
  assert.equal(parsedWord.queryTime, null, 'no word is treated as a tense cue');
  assert.equal(parsedWord.text, 'before kora hums at dawn');
  const badDate = parseTemporalQuery('kora hums at dawn 2026-99-99');
  assert.equal(badDate.queryTime, null);
  assert.equal(badDate.text, 'kora hums at dawn 2026-99-99');
  // A fresh single observation has no state progression and a neutral factor.
  const fresh = new Brain({ seed: 5 });
  fresh.teach({ input: 'mira waits', replyText: 'mira stands calm', now: T0 });
  const neutral = fresh.language.temporalCandidate('mira waits', 'mira stands calm');
  assert.equal(neutral.factor, 1);
  assert.equal(neutral.reason, 'no-state-progression');
  // Same-time conflicting observations remain distinguishable and tied.
  const tied = new Brain({ seed: 7 });
  tied.teach({ input: 'zora hums', replyText: 'zora hums low', now: T0 });
  tied.teach({ input: 'zora hums', replyText: 'zora hums high', now: T0 });
  const recalled = tied.language.recallAt('zora hums', Date.parse(T0));
  assert.equal(recalled.length, 2);
  assert.ok(recalled.every(r => r.tied));
  assert.equal(tied.language.temporalCandidate('zora hums', 'zora hums low').factor, 1);
  assert.equal(tied.language.temporalCandidate('zora hums', 'zora hums high').factor, 1);
});

test('temporal state updates dynamically, including withdrawal reopening earlier knowledge', () => {
  const b = stateFixture();
  const later = b.store.all().find(r => r.input === 'kora hums at dawn' && r.reply === 'kora dims deep');
  const wd = b.withdrawExperience(later.id, { reason: 'later-state-ended', now: T3 });
  assert.equal(wd.ok, true);
  const summary = b.language.temporalSummary('kora hums at dawn');
  assert.equal(summary.now, T3);
  const abandoned = summary.history.find(h => h.replyText === 'kora dims deep');
  assert.equal(abandoned.to, T3);
  assert.equal(abandoned.withdrawn, true);
  assert.equal(abandoned.active, false);
  const atT3 = b.language.recallAt('kora hums at dawn', Date.parse(T3));
  assert.equal(atT3.length, 1);
  assert.equal(atT3[0].replyText, 'kora glows pale');
  for (let seed = 1; seed <= 6; seed++) {
    const r = run(b, 'kora hums at dawn', seed);
    assert.equal(r.message.text, 'kora glows pale');
    assert.ok(r.diag.temporal.history.some(h => h.withdrawn && h.replyText === 'kora dims deep'));
  }
  const mid = b.language.recallAt('kora hums at dawn', Date.parse(TM));
  assert.equal(mid[0].replyText, 'kora glows pale');
});

test('temporal state survives persistence round trips and feature toggle persistence', () => {
  const b = stateFixture();
  const before = b.language.temporalSummary('kora hums at dawn');
  const restored = Brain.fromSave(clone(b.snapshot()));
  assert.deepEqual(restored.language.temporalSummary('kora hums at dawn'), before);
  assert.deepEqual(restored.language.recallAt('kora hums at dawn', Date.parse(TM)).map(c => [c.replyText, c.recordId, c.from, c.to]), b.language.recallAt('kora hums at dawn', Date.parse(TM)).map(c => [c.replyText, c.recordId, c.from, c.to]));
  const r1 = run(b, 'kora hums at dawn 2026-01-05', 2);
  const r2 = run(restored, 'kora hums at dawn 2026-01-05', 2);
  assert.equal(r1.message.text, r2.message.text);
  assert.deepEqual(r2.cands.map(c => [c.text, c.temporalFactor]), r1.cands.map(c => [c.text, c.temporalFactor]));
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('temporalKnowledge', false);
  const savedOff = Brain.fromSave(clone(off.snapshot()));
  assert.equal(savedOff.settings.features.temporalKnowledge, false);
  assert.equal(savedOff.language.temporalSummary().mode, 'off');
  assert.deepEqual(savedOff.language.recallAt('kora hums at dawn', Date.parse(TM)), []);
});

test('honest limits: timestamps come only from supplied metadata and short gaps stay same-session', () => {
  const T0p = '2026-02-01T10:00:00.000Z';
  const T0p10 = '2026-02-01T10:00:10.000Z';
  const b = new Brain({ seed: 11 });
  b.teach({ input: 'nira sings', replyText: 'nira sings low', now: T0p });
  b.teach({ input: 'nira sings', replyText: 'nira sings high', now: T0p10 });
  const summary = b.language.temporalSummary('nira sings');
  assert.equal(summary.stateProgression, false, 'observations ten seconds apart are treated as the same session');
  assert.equal(b.language.temporalCandidate('nira sings', 'nira sings low').factor, 1);
  assert.equal(b.language.temporalCandidate('nira sings', 'nira sings high').factor, 1);
  // Explicit timestamps still resolve ordering even for a short gap.
  assert.equal(b.language.recallAt('nira sings', Date.parse('2026-02-01T10:00:05Z'))[0].replyText, 'nira sings low');
  assert.equal(b.language.recallAt('nira sings', Date.parse(T0p10))[0].replyText, 'nira sings high');
  // Observations without valid timestamps are not placed on the timeline.
  const raw = Brain.fromSave(clone(b.snapshot()));
  const exp = raw.store.all()[0];
  exp.revisions[0].at = 'not-a-date';
  exp.provenance.createdAt = '';
  raw.rebuild();
  assert.equal(raw.language.temporalSummary('nira sings').history.some(h => h.recordId === exp.id && h.revisionIndex === 0 && h.replyText === 'nira sings low'), false);
});
