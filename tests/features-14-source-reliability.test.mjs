import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-02T00:00:00.000Z';

function run(brain, prompt, seed = 1) {
  const x = Brain.fromSave(clone(brain.snapshot()));
  x.chat = [];
  x.recentOutputs = [];
  const message = x.respond(prompt, { seed });
  return { message, cands: x.lastDiagnostics.candidates, diag: x.lastDiagnostics };
}

// Build two synthetic sources with identical claim support on the held-out
// input, but different observed error histories. Clean source also has extra
// clean confirmations; noisy source has one corrected+withdrawn claim.
function sourceFixture({ seed = 17, clean = 'oracle', noisy = 'rumor' } = {}) {
  const b = new Brain({ seed });
  for (const key of ['nara', 'vemi', 'sora']) {
    b.teach({ input: `${clean} ${key}`, replyText: `${key} stays true`, source: clean, now: T0 });
  }
  b.teach({ input: `${clean} lumo`, replyText: 'tara sings bell', source: clean, now: T0 });
  const bad = b.teach({ input: `${noisy} fable`, replyText: 'fable falls false', source: noisy, now: T0 }).record;
  const msg = b.respond(`${noisy} fable`, { seed: 1, now: T0 });
  const fix = b.fixAnswer({ messageId: msg.id, text: 'fable stands true', now: T1 });
  assert.equal(fix.ok, true);
  const wd = b.withdrawExperience(bad.id, { reason: 'retracted-source-claim', now: T1 });
  assert.equal(wd.ok, true);
  b.teach({ input: `${noisy} lumo`, replyText: 'tara sings gong', source: noisy, now: T1 });
  return b;
}

test('source reliability data contract tracks confirmations, errors and provenance', () => {
  const b = sourceFixture();
  const summary = b.language.sourceSummary();
  assert.equal(summary.mode, 'history');
  const clean = summary.sources.find(s => s.source === 'oracle');
  const noisy = summary.sources.find(s => s.source === 'rumor');
  assert.equal(clean.confirmations, 4);
  assert.equal(clean.errors, 0);
  assert.ok(Math.abs(clean.reliability - 5 / 6) < 1e-4);
  assert.equal(noisy.confirmations, 1);
  assert.equal(noisy.errors, 2);
  assert.ok(Math.abs(noisy.reliability - 0.4) < 1e-4);
  assert.ok(noisy.correctedExperiences.length === 1);
  assert.ok(noisy.withdrawnExperiences.length === 1);
  assert.ok(clean.reliability > noisy.reliability);
  assert.ok(clean.uncertainty > 0 && noisy.uncertainty > 0, 'small samples keep explicit uncertainty');
  const cleanHoldout = b.language.sourceWeightFor([], {}, 'tara sings bell');
  const noisyHoldout = b.language.sourceWeightFor([], {}, 'tara sings gong');
  assert.deepEqual(cleanHoldout.sources, ['oracle']);
  assert.deepEqual(noisyHoldout.sources, ['rumor']);
  assert.equal(cleanHoldout.factor, 1, 'a source with no observed errors is not inflated above neutral');
  assert.ok(noisyHoldout.factor < 1);
  assert.ok(clean.reliability > noisy.reliability);
  assert.ok(cleanHoldout.citedIds.length >= 1 && noisyHoldout.citedIds.length >= 1);
});

test('held-out claim weighting favors the reliable source only with the feature on', () => {
  const b = sourceFixture();
  // Isolate the source-reliability baseline from the newer chemistry layer.
  b.setFeature('neurochemistry', false);
  let onBell = 0, offBell = 0;
  for (let seed = 1; seed <= 16; seed++) {
    const on = run(b, 'lumo', seed);
    if (on.message.text === 'tara sings bell') onBell++;
    const bell = on.cands.find(c => c.text === 'tara sings bell');
    const gong = on.cands.find(c => c.text === 'tara sings gong');
    assert.ok(bell && gong);
    assert.equal(bell.sourceFactor, 1);
    assert.equal(gong.sourceFactor, 0.8);
    assert.deepEqual(bell.sources, ['oracle']);
    assert.deepEqual(gong.sources, ['rumor']);
    assert.ok(bell.final > gong.final, 'reliable held-out claim outranks the unreliable one');
    const offBrain = Brain.fromSave(clone(b.snapshot()));
    offBrain.setFeature('sourceReliability', false);
    const off = run(offBrain, 'lumo', seed);
    if (off.message.text === 'tara sings bell') offBell++;
    const offBellCand = off.cands.find(c => c.text === 'tara sings bell');
    const offGongCand = off.cands.find(c => c.text === 'tara sings gong');
    assert.equal(offBellCand.sourceFactor, 1);
    assert.equal(offGongCand.sourceFactor, 1);
    assert.equal(off.diag.sources.mode, 'off');
    assert.ok(offGongCand.final > offBellCand.final, 'baseline is source-blind');
  }
  assert.ok(onBell >= 12, `expected reliable claim to win on most seeds, got ${onBell}/16`);
  assert.ok(onBell > offBell, `on ${onBell} should beat off ${offBell}`);
});

test('reliability follows observed history, not source identity', () => {
  const a = sourceFixture({ clean: 'alpha', noisy: 'beta' });
  const swapped = sourceFixture({ clean: 'beta', noisy: 'alpha' });
  const sa = a.language.sourceSummary().sources;
  const sb = swapped.language.sourceSummary().sources;
  const alphaClean = sa.find(s => s.source === 'alpha');
  const alphaNoisy = sb.find(s => s.source === 'alpha');
  const betaClean = sb.find(s => s.source === 'beta');
  const betaNoisy = sa.find(s => s.source === 'beta');
  assert.equal(alphaClean.reliability, betaClean.reliability);
  assert.equal(alphaNoisy.reliability, betaNoisy.reliability);
  assert.ok(alphaClean.reliability > 0.8 && alphaNoisy.reliability < 0.45);
  // With names swapped, the clean source is beta and its held-out reply wins.
  let betaWins = 0;
  for (let seed = 1; seed <= 16; seed++) {
    if (run(swapped, 'lumo', seed).message.text === 'tara sings bell') betaWins++;
  }
  assert.ok(betaWins >= 12, `clean source beta should win after label swap, got ${betaWins}/16`);
});

test('negative controls: equal sources stay balanced and unknown sources are neutral', () => {
  const b = new Brain({ seed: 29 });
  b.teach({ input: 'mira kavo', replyText: 'kavo rings low', source: 'source-one', now: T0 });
  b.teach({ input: 'mira kavo', replyText: 'kavo rings high', source: 'source-two', now: T0 });
  const r = run(b, 'mira kavo', 1);
  const c1 = r.cands.find(c => c.text === 'kavo rings low');
  const c2 = r.cands.find(c => c.text === 'kavo rings high');
  assert.ok(c1 && c2);
  assert.equal(c1.sourceFactor, c2.sourceFactor);
  assert.equal(c1.sourceReliability, c2.sourceReliability);
  assert.equal(c1.sourceFactor, 1, 'clean equal sources stay at neutral weight until an error is observed');
  assert.equal(b.language.sourceWeightFor([], {}, 'never taught reply').factor, 1);
  assert.equal(b.language.sourceWeightFor([], {}, 'never taught reply').reliability, 0.65);
  // A single clean claim of a fresh label stays uncertain, not blindly trusted.
  const fresh = b.language.sourceSummary().sources.find(s => s.source === 'source-one');
  assert.ok(Math.abs(fresh.reliability - 2 / 3) < 1e-4);
  assert.ok(fresh.uncertainty > 0.4);
});

test('source evidence updates dynamically after confirmation, correction and withdrawal', () => {
  const b = sourceFixture();
  const before = b.language.sourceWeightFor([], {}, 'tara sings gong');
  // Confirm the noisy source's held-out claim: reliability rises with confirmations.
  b.teach({ input: 'rumor lumo', replyText: 'tara sings gong', source: 'rumor', now: T1 });
  b.teach({ input: 'rumor lumo', replyText: 'tara sings gong', source: 'rumor', now: T1 });
  const afterConfirm = b.language.sourceWeightFor([], {}, 'tara sings gong');
  assert.ok(afterConfirm.reliability > before.reliability);
  assert.ok(afterConfirm.factor > before.factor);
  // A new independently corrected claim lowers the clean source's estimate.
  const cleanRec = b.teach({ input: 'oracle nova', replyText: 'nova glows pale', source: 'oracle', now: T1 }).record;
  const msg = b.respond('oracle nova', { seed: 1, now: T1 });
  const fix = b.fixAnswer({ messageId: msg.id, text: 'nova glows deep', now: T1 });
  assert.equal(fix.ok, true);
  const clean = b.language.sourceSummary().sources.find(s => s.source === 'oracle');
  assert.ok(clean.errors >= 1);
  assert.ok(clean.correctedExperiences.includes(cleanRec.id));
  assert.ok(b.language.sourceWeightFor([], {}, 'tara sings bell').factor < 1.1467);
});

test('source reliability state survives round trips and feature toggle persistence', () => {
  const b = sourceFixture();
  const summaryBefore = b.language.sourceSummary();
  const restored = Brain.fromSave(clone(b.snapshot()));
  assert.deepEqual(restored.language.sourceSummary(), summaryBefore);
  const rBefore = run(b, 'lumo', 1);
  const rAfter = run(restored, 'lumo', 1);
  assert.deepEqual(rAfter.cands.map(c => [c.text, c.sourceFactor, c.sources]), rBefore.cands.map(c => [c.text, c.sourceFactor, c.sources]));
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('sourceReliability', false);
  const savedOff = Brain.fromSave(clone(off.snapshot()));
  assert.equal(savedOff.settings.features.sourceReliability, false);
  assert.equal(savedOff.language.sourceSummary().mode, 'off');
  const offRun = run(savedOff, 'lumo', 1);
  assert.ok(offRun.cands.every(c => c.sourceFactor === 1));
});

test('honest limits: reliability is a smoothed history estimate, not ground truth', () => {
  const b = sourceFixture();
  const noisy = b.language.sourceSummary().sources.find(s => s.source === 'rumor');
  assert.ok(noisy.reliability > 0, 'an unreliable source is discounted, never treated as certainly false');
  assert.ok(noisy.reliability < 0.5);
  // Mixed citations average their sources; composition attribution is approximate.
  const mixed = b.language.sourceWeightFor(['exp_1', 'exp_6'], {}, 'composed text not stored');
  assert.ok(mixed.factor > 0.9 && mixed.factor < 1.05, 'mixed-source composition gets an averaged weight, not a neutral pass');
  assert.deepEqual(new Set(mixed.sources), new Set(['oracle', 'rumor']));
  assert.ok(mixed.reliability > noisy.reliability && mixed.reliability < 5 / 6);
  // A source with many confirmations can recover from earlier errors.
  for (let i = 0; i < 10; i++) b.teach({ input: 'rumor lumo', replyText: 'tara sings gong', source: 'rumor', now: T1 });
  const recovered = b.language.sourceSummary().sources.find(s => s.source === 'rumor');
  assert.ok(recovered.reliability > noisy.reliability);
});
