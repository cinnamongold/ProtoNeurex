// Feature 12: contradiction detection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const clone = x => JSON.parse(JSON.stringify(x));

function taught(replyCounts, context = '') {
  const b = new Brain({ seed: 43 });
  for (const [reply, count] of replyCounts) {
    for (let i = 0; i < count; i++) b.teach({ input: 'kavo signal', replyText: reply, context });
  }
  return b;
}

function fresh(brain, prompt, seed = 1, prev = null) {
  const b = Brain.fromSave(clone(brain.snapshot()));
  b.chat = [];
  b.recentOutputs = [];
  if (prev) b.respond(prev, { seed: 1 });
  const msg = b.respond(prompt, { seed });
  const diag = b.lastDiagnostics;
  return { msg, brain: b, texts: (diag.candidates || []).map(c => c.text), cands: diag.candidates || [], diag, contradictions: diag.contradictions, selection: diag.selection };
}

function activeConflicts(brain, prompt, prev = null) {
  const b = Brain.fromSave(clone(brain.snapshot()));
  b.chat = [];
  b.recentOutputs = [];
  if (prev) b.respond(prev, { seed: 1 });
  b.respond(prompt, { seed: 2 });
  return b.lastDiagnostics.contradictions;
}

test('genuine conflicts are detected for comparable scopes with retained variants and provenance', () => {
  const b = taught([['amber light', 2], ['cobalt bell', 1]]);
  const s = b.language.contradictionSummary(b.language.keyList('kavo signal'));
  assert.equal(s.mode, 'scoped');
  assert.equal(s.groupCount, 1);
  assert.equal(s.genuineCount, 1);
  assert.equal(s.exceptionCount, 0);
  assert.equal(s.unresolvedCount, 1);
  assert.equal(s.resolvedCount, 0);
  const g = s.groups[0];
  assert.equal(g.kind, 'genuine-conflict');
  assert.equal(g.status, 'unresolved');
  assert.equal(g.comparable, true);
  assert.equal(g.retained, true);
  assert.equal(g.uncertainty, 0.6667);
  assert.deepEqual(g.docIds.slice().sort(), ['exp_1', 'exp_2']);
  assert.equal(g.variants.length, 2);
  const amber = g.variants.find(v => v.reply === 'amber light');
  const cobalt = g.variants.find(v => v.reply === 'cobalt bell');
  assert.equal(amber.support, 2);
  assert.equal(cobalt.support, 1);
  assert.deepEqual(amber.docIds, ['exp_1']);
  assert.deepEqual(cobalt.docIds, ['exp_2']);
  assert.equal(g.genuine.length, 1);
  assert.equal(g.genuine[0].scopeKey, 'global');
  assert.equal(g.genuine[0].status, 'unresolved');
  assert.equal(g.genuine[0].variants.length, 2);
  assert.equal(g.genuine[0].docIds.length, 2);
  assert.equal(g.exceptions.length, 0);
  // A global conflict stays active even with unrelated preceding context.
  const active = activeConflicts(b, 'kavo signal', 'we discuss the weather');
  assert.equal(active.mode, 'scoped');
  assert.ok(active.active);
  assert.equal(active.active.kind, 'genuine-conflict');
  assert.equal(active.active.unresolved, true);
});

test('an unresolved conflict balances the reply path and an evidence-resolved conflict prefers the majority, only with the feature on', () => {
  const unresolved = taught([['amber light', 2], ['cobalt bell', 1]]);
  const off = Brain.fromSave(clone(unresolved.snapshot()));
  off.setFeature('contradictionDetection', false);
  const onCounts = {}, offCounts = {};
  let onSample = null, offSample = null;
  for (let seed = 1; seed <= 12; seed++) {
    const rOn = fresh(unresolved, 'kavo signal', seed);
    onCounts[rOn.msg.text] = (onCounts[rOn.msg.text] || 0) + 1;
    const rOff = fresh(off, 'kavo signal', seed);
    offCounts[rOff.msg.text] = (offCounts[rOff.msg.text] || 0) + 1;
    // Both conflicting claims remain constructible candidates on every seed.
    for (const r of [rOn, rOff]) {
      assert.ok(r.texts.includes('amber light') && r.texts.includes('cobalt bell'));
    }
    if (seed === 2) { onSample = rOn; offSample = rOff; }
  }
  assert.ok((offCounts['amber light'] || 0) >= 9, 'baseline favors the confirmed majority: ' + JSON.stringify(offCounts));
  assert.ok((offCounts['cobalt bell'] || 0) <= 2, 'baseline rarely surfaces the minority: ' + JSON.stringify(offCounts));
  assert.ok((onCounts['cobalt bell'] || 0) >= 5, 'feature on surfaces the minority claim under unresolved conflict');
  assert.ok((onCounts['amber light'] || 0) >= 1, 'feature on still retains the majority claim');
  assert.ok((onCounts['cobalt bell'] || 0) > 2 * (offCounts['cobalt bell'] || 0), 'conflict handling shifts selection away from the raw support majority');
  assert.notDeepEqual(onCounts, offCounts);

  const amberCand = onSample.cands.find(c => c.text === 'amber light');
  const cobaltCand = onSample.cands.find(c => c.text === 'cobalt bell');
  assert.equal(amberCand.contradiction.phase, 'balancing');
  assert.equal(cobaltCand.contradiction.phase, 'balancing');
  assert.equal(cobaltCand.contradiction.factor > 1, true, 'minority claim is balanced upward, not dropped');
  assert.ok(cobaltCand.contradiction.factor > amberCand.contradiction.factor);
  assert.equal(onSample.selection.conflicted, true);
  assert.equal(onSample.selection.ambiguous, true);
  assert.equal(onSample.selection.variantsInPool, 2);
  assert.equal(onSample.selection.contradiction.kind, 'genuine-conflict');
  assert.equal(onSample.selection.contradiction.unresolved, true);
  assert.equal(onSample.contradictions.mode, 'scoped');
  assert.ok(onSample.contradictions.active);
  assert.equal(offSample.selection.conflicted, false);
  assert.equal(offSample.selection.contradiction, null);
  assert.equal(offSample.diag.candidates.every(c => !c.contradiction), true);
  assert.equal(offSample.contradictions.mode, 'off');
  assert.equal(offSample.contradictions.active, null);
  assert.equal(offSample.contradictions.groupCount, 0);

  // Six supporting examples against one is resolved evidence: majority wins,
  // the minority claim is still retained in the candidate pool and provenance.
  const resolved = taught([['amber light', 6], ['cobalt bell', 1]]);
  const s = resolved.language.contradictionSummary(resolved.language.keyList('kavo signal'));
  assert.equal(s.resolvedCount, 1);
  assert.equal(s.unresolvedCount, 0);
  assert.equal(s.groups[0].status, 'resolved');
  assert.equal(s.groups[0].genuine[0].resolved, true);
  assert.equal(s.groups[0].variants.length, 2);
  assert.deepEqual(s.groups[0].docIds.slice().sort(), ['exp_1', 'exp_2']);
  const r1 = fresh(resolved, 'kavo signal', 2);
  assert.equal(r1.msg.text, 'amber light');
  assert.equal(r1.selection.conflicted, false);
  assert.equal(r1.selection.ambiguous, false);
  assert.ok(r1.texts.includes('cobalt bell'), 'minority claim is retained after resolution');
  const resolvedCobalt = r1.cands.find(c => c.text === 'cobalt bell');
  assert.equal(resolvedCobalt.contradiction.phase, 'resolved');
  assert.ok(resolvedCobalt.contradiction.factor < 1);
  for (let seed = 1; seed <= 8; seed++) {
    assert.equal(fresh(resolved, 'kavo signal', seed).msg.text, 'amber light');
  }
});

test('contextual exceptions differ from genuine conflicts and selected scope follows the learned context', () => {
  const b = new Brain({ seed: 43 });
  b.teach({ input: 'kavo signal', replyText: 'amber light', context: 'first dawn' });
  b.teach({ input: 'kavo signal', replyText: 'cobalt bell', context: 'last dusk' });
  const s = b.language.contradictionSummary(b.language.keyList('kavo signal'), b.language.keyList('we meet at first dawn'));
  assert.equal(s.groupCount, 1);
  assert.equal(s.genuineCount, 0);
  assert.equal(s.exceptionCount, 1);
  assert.equal(s.unresolvedCount, 0);
  assert.equal(s.resolvedCount, 0);
  const g = s.groups[0];
  assert.equal(g.kind, 'contextual-exception');
  assert.equal(g.status, 'contextual-exception');
  assert.equal(g.comparable, false);
  assert.equal(g.retained, true);
  assert.equal(g.genuine.length, 0);
  assert.equal(g.exceptions.length, 1);
  assert.deepEqual(g.exceptions[0].docIds.slice().sort(), ['exp_1', 'exp_2']);
  assert.equal(g.variants.length, 2);
  const amber = g.variants.find(v => v.reply === 'amber light');
  const cobalt = g.variants.find(v => v.reply === 'cobalt bell');
  assert.deepEqual(amber.scopes.map(x => x.scopeKey), ['first dawn']);
  assert.deepEqual(cobalt.scopes.map(x => x.scopeKey), ['last dusk']);
  assert.equal(s.active.contextual.active, true);
  assert.equal(s.active.contextual.scopeKey, 'first dawn');
  assert.deepEqual(s.active.contextual.allowedKeys, ['amber light']);
  assert.deepEqual(s.active.contextual.otherKeys, ['cobalt bell']);

  const dawn = fresh(b, 'kavo signal', 2, 'we meet at first dawn');
  assert.equal(dawn.msg.text, 'amber light');
  assert.equal(dawn.contradictions.active.kind, 'contextual-exception');
  assert.equal(dawn.contradictions.active.contextual.scopeKey, 'first dawn');
  const dawnAmber = dawn.cands.find(c => c.text === 'amber light');
  assert.equal(dawnAmber.contradiction.scopeFit, 'matched');
  assert.ok(dawnAmber.contradiction.factor > 1);
  assert.equal(dawn.selection.conflicted, false);

  const dusk = fresh(b, 'kavo signal', 2, 'we meet at last dusk');
  assert.equal(dusk.msg.text, 'cobalt bell');
  assert.equal(dusk.contradictions.active.contextual.scopeKey, 'last dusk');
  const duskCobalt = dusk.cands.find(c => c.text === 'cobalt bell');
  assert.equal(duskCobalt.contradiction.scopeFit, 'matched');
  assert.ok(duskCobalt.contradiction.factor > 1);
  const duskAmber = dusk.cands.find(c => c.text === 'amber light');
  if (duskAmber) {
    assert.equal(duskAmber.contradiction.scopeFit, 'mismatched');
    assert.ok(duskAmber.contradiction.factor < 1, 'other-scope claim is downweighted, not deleted');
  }

  const unrelated = activeConflicts(b, 'kavo signal', 'we discuss the weather');
  assert.equal(unrelated.profile.active, false);
  assert.equal(unrelated.active, null);

  // Same scope is a genuine conflict even when a context is present.
  const same = new Brain({ seed: 43 });
  same.teach({ input: 'kavo signal', replyText: 'amber light', context: 'first dawn' });
  same.teach({ input: 'kavo signal', replyText: 'cobalt bell', context: 'first dawn' });
  const ss = same.language.contradictionSummary(same.language.keyList('kavo signal'), same.language.keyList('at first dawn'));
  assert.equal(ss.genuineCount, 1);
  assert.equal(ss.exceptionCount, 0);
  assert.equal(ss.groups[0].kind, 'genuine-conflict');
  assert.equal(ss.groups[0].comparable, true);
  assert.equal(ss.groups[0].genuine[0].scopeKey, 'first dawn');
  const scopedActive = activeConflicts(same, 'kavo signal', 'at first dawn');
  assert.equal(scopedActive.active.kind, 'genuine-conflict');
  assert.equal(scopedActive.active.genuine[0].scopeKey, 'first dawn');
  assert.equal(scopedActive.active.unresolved, true);
});

test('negative controls: matching claims and unrelated inputs are not conflicts', () => {
  const b = new Brain({ seed: 43 });
  for (let i = 0; i < 3; i++) b.teach({ input: 'kavo signal', replyText: 'amber light' });
  b.teach({ input: 'milo signal', replyText: 'cobalt bell' });
  b.teach({ input: 'kavo signal', replyText: 'amber light', context: 'first dawn' });
  const s = b.language.contradictionSummary(b.language.keyList('kavo signal'));
  assert.equal(s.groupCount, 0);
  assert.equal(s.genuineCount, 0);
  assert.equal(s.exceptionCount, 0);
  assert.equal(s.active, null);
  const r = fresh(b, 'kavo signal', 2);
  assert.equal(r.msg.text, 'amber light');
  assert.equal(r.selection.conflicted, false);
  assert.equal(r.cands.every(c => !c.contradiction || c.contradiction.matched === false), true);
  const other = fresh(b, 'milo signal', 2);
  assert.equal(other.msg.text, 'cobalt bell');
  assert.equal(other.contradictions.groupCount, 0);
  assert.equal(other.contradictions.active, null);
  // A different input with only one reply is not a conflict even next to a
  // real conflict on another input.
  const mixed = taught([['amber light', 2], ['cobalt bell', 1]]);
  mixed.teach({ input: 'milo signal', replyText: 'silver chime' });
  const m = fresh(mixed, 'milo signal', 2);
  assert.equal(m.msg.text, 'silver chime');
  assert.equal(m.contradictions.groupCount, 1);
  assert.equal(m.contradictions.active, null);
  assert.equal(m.contradictions.profile.active, false);
});

test('conflict state survives round trips, toggle persistence and new evidence dynamically', () => {
  const b = taught([['amber light', 2], ['cobalt bell', 1]]);
  const keys = b.language.keyList('kavo signal');
  const before = b.language.contradictionSummary(keys);
  const restored = Brain.fromSave(clone(b.snapshot()));
  assert.deepEqual(restored.language.contradictionSummary(keys), before);
  const t1 = fresh(b, 'kavo signal', 4);
  const t2 = fresh(restored, 'kavo signal', 4);
  assert.equal(t1.msg.text, t2.msg.text);
  assert.deepEqual(t1.texts, t2.texts);
  assert.deepEqual(t1.diag.selection, t2.diag.selection);
  assert.deepEqual(t1.cands.find(c => c.text === 'cobalt bell')?.contradiction, t2.cands.find(c => c.text === 'cobalt bell')?.contradiction);

  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('contradictionDetection', false);
  const reloaded = Brain.fromSave(clone(off.snapshot()));
  assert.equal(reloaded.settings.features.contradictionDetection, false);
  assert.equal(reloaded.language.contradictionSummary(keys).mode, 'off');
  assert.equal(reloaded.language.contradictionSummary(keys).groupCount, 0);
  assert.equal(reloaded.language.contradictions.length, 0);
  reloaded.setFeature('contradictionDetection', true);
  assert.deepEqual(reloaded.language.contradictionSummary(keys), before);

  // New evidence can resolve an unresolved conflict and unresolved it again.
  const grown = Brain.fromSave(clone(b.snapshot()));
  for (let i = 0; i < 4; i++) grown.teach({ input: 'kavo signal', replyText: 'amber light' });
  let s = grown.language.contradictionSummary(keys);
  assert.equal(s.resolvedCount, 1);
  assert.equal(s.unresolvedCount, 0);
  assert.equal(s.groups[0].status, 'resolved');
  assert.deepEqual(s.groups[0].docIds.slice().sort(), ['exp_1', 'exp_2']);
  assert.equal(fresh(grown, 'kavo signal', 3).msg.text, 'amber light');

  grown.teach({ input: 'kavo signal', replyText: 'cobalt bell' });
  s = grown.language.contradictionSummary(keys);
  assert.equal(s.groups[0].variants.find(v => v.reply === 'cobalt bell').support, 2);
  assert.equal(s.unresolvedCount, 1);
  assert.equal(s.groups[0].status, 'unresolved', 'minority share 2/8 = 0.25 reopens the conflict');
  const r = fresh(grown, 'kavo signal', 3);
  assert.equal(r.selection.conflicted, true);
  assert.ok(r.texts.includes('amber light') && r.texts.includes('cobalt bell'));
});
