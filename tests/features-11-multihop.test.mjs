// Feature 11: multi-hop evidence aggregation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const ROWS = [
  ['kavo zefs wavo', 'wavo glints'],
  ['wavo zenns loron', 'loron hums'],
  ['kavo bants zenn', 'zenn sings'],
  ['zenn taks loron', 'loron hums'],
  ['tork zefs morn', 'morn chimes'],
  ['kavo bants tork', 'tork rings'],
  ['pim zenns loron', 'loron glints softly'],
  ['pim zenns morn', 'morn shouts loudly']
];

const clone = x => JSON.parse(JSON.stringify(x));

function trained(seed = 37) {
  const b = new Brain({ seed });
  for (const [input, replyText] of ROWS) b.teach({ input, replyText });
  return b;
}

function fresh(brain, prompt, seed = 1) {
  const b = Brain.fromSave(clone(brain.snapshot()));
  b.chat = [];
  b.recentOutputs = [];
  const msg = b.respond(prompt, { seed });
  const diag = b.lastDiagnostics;
  return { msg, brain: b, texts: (diag.candidates || []).map(c => c.text), cands: diag.candidates || [], diag };
}

test('paths aggregate only independent provenance groups and report doc support', () => {
  const b = trained();
  const agg = b.language.aggregatePaths(b.language.keyList('kavo'));
  const loron = agg.get('loron');
  assert.ok(loron, 'multi-hop target loron is reached');
  assert.ok(loron.hop >= 2);
  assert.equal(loron.independentGroups, 2);
  assert.ok(loron.weight > loron.bestSingle, 'independent paths reinforce: ' + loron.weight + ' > ' + loron.bestSingle);
  assert.ok(loron.sharedDocDiscount < 1, 'shared provenance discount is recorded');
  assert.ok(loron.docIds.length >= 2);
  assert.ok(loron.paths.some(p => p.independent && p.docIds.length >= 1 && p.effectiveWeight > 0));
  assert.ok(loron.paths.every(p => p.docIds.every(id => /^exp_\d+$/.test(id))));
  // Repeated routes through documents already used are flagged, not added.
  const morn = agg.get('morn');
  assert.ok(morn && morn.duplicatePaths >= 1, 'duplicate provenance paths are flagged');
  assert.ok(morn.weight >= morn.bestSingle && morn.weight <= 1);
  assert.ok(morn.paths.some(p => p.duplicate && p.novelty === 0 && p.effectiveWeight === 0));
  for (const v of agg.values()) {
    for (const p of v.paths) {
      assert.equal(new Set(p.path).size, p.path.length, 'paths never repeat a node');
      assert.ok(p.hop <= 3 && p.hop >= 1);
    }
  }
});

test('duplicate paths from one observation do not inflate confidence, unlike independent chains', () => {
  const single = new Brain({ seed: 3 });
  single.teach({ input: 'zorb tarna', replyText: 'tarna lum' });
  single.teach({ input: 'tarna zell voss', replyText: 'voss hums' });
  const dup = single.language.aggregatePaths(single.language.keyList('zorb'));
  const dv = dup.get('voss');
  assert.ok(dv, 'target reached through the single chain');
  assert.equal(dv.independentGroups, 1);
  assert.ok(dv.duplicatePaths >= 1, 'alternate route using the same observations is a duplicate');
  assert.equal(dv.weight, dv.bestSingle, 'duplicate route adds no confidence');

  const independent = new Brain({ seed: 3 });
  independent.teach({ input: 'zorb tarna', replyText: 'tarna lum' });
  independent.teach({ input: 'tarna zell voss', replyText: 'voss hums' });
  independent.teach({ input: 'zorb marn', replyText: 'marn lum' });
  independent.teach({ input: 'marn zell voss', replyText: 'voss hums' });
  const agg = independent.language.aggregatePaths(independent.language.keyList('zorb'));
  const iv = agg.get('voss');
  assert.ok(iv, 'target reached through both chains');
  assert.equal(iv.independentGroups, 2);
  assert.ok(iv.weight > iv.bestSingle, 'independent chains combine: ' + iv.weight + ' > ' + iv.bestSingle);
  assert.ok(iv.weight > dv.weight, 'independent evidence exceeds duplicated evidence');
});

test('cycles terminate and all returned paths stay simple and depth-bounded', () => {
  const b = new Brain({ seed: 3 });
  b.teach({ input: 'zorb wavo', replyText: 'wavo zorb' });
  b.teach({ input: 'wavo glint', replyText: 'glint zorb' });
  b.teach({ input: 'glint zorb', replyText: 'zorb wavo' });
  const keys = b.language.keyList('zorb');
  const agg = b.language.aggregatePaths(keys, { maxHops: 3 });
  assert.ok(agg.size >= 1);
  for (const v of agg.values()) {
    assert.ok(v.hop >= 1 && v.hop <= 3);
    for (const p of v.paths) {
      assert.ok(p.hop <= 3);
      assert.equal(new Set(p.path).size, p.path.length, 'cycle edges are never traversed back to a visited node');
      assert.equal(p.path[0], 'zorb');
    }
  }
  const summary = b.language.multiHopSummary(keys, { maxHops: 3 });
  assert.equal(summary.mode, 'aggregated');
  assert.equal(summary.cyclesTerminated, true);
  assert.equal(summary.maxHops, 3);
  assert.ok(summary.entries.length >= 1);
});

test('real reply retrieval uses aggregated paths only with the feature on', () => {
  const b = trained();
  const onRuns = [], offRuns = [];
  for (let seed = 1; seed <= 6; seed++) onRuns.push(fresh(b, 'kavo pim', seed));
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('multiHopAggregation', false);
  for (let seed = 1; seed <= 6; seed++) offRuns.push(fresh(off, 'kavo pim', seed));

  const onReuse = onRuns.filter(r => r.cands.find(c => c.text === 'loron glints softly')?.origins.includes('reuse')).length;
  const offReuse = offRuns.filter(r => r.cands.find(c => c.text === 'loron glints softly')?.origins.includes('reuse')).length;
  assert.equal(onReuse, 6, 'aggregated indirect evidence retrieves the target experience through the reuse path');
  assert.equal(offReuse, 0, 'single-best baseline does not retrieve it as reuse');
  const onCand = onRuns[0].cands.find(c => c.text === 'loron glints softly');
  const offCand = offRuns[0].cands.find(c => c.text === 'loron glints softly');
  assert.ok(onCand && onCand.relevance > 0);
  assert.equal(offCand.relevance, 0);
  assert.ok(onCand.experiences.includes('exp_7'));
  // Aggregated indirect evidence explains the input better than direct
  // neighbours and can be chosen, while feature off never chooses it.
  assert.equal(onRuns.filter(r => r.msg.text === 'loron glints softly').length, 6, 'indirect reply is chosen on all seeds');
  assert.ok(offRuns.every(r => r.msg.text !== 'loron glints softly'), 'feature off does not choose the indirect reply');
  assert.ok(onCand.indirectExplain > 0.5, 'indirect explanation score is reported');
  assert.equal(onCand.indirectBoosted, true, 'distinctive indirect explanation earns the selection boost');
  assert.ok(onCand.indirectPaths.some(p => p.target === 'loron' && p.hop >= 2 && p.independentGroups >= 2));
  const direct = onRuns[0].cands.find(c => c.text === 'wavo glints');
  assert.ok(direct && onCand.indirectExplain > direct.indirectExplain, 'indirect candidate explains more input evidence than the direct candidate');
  assert.equal(direct.indirectBoosted, false, 'weak direct candidate is not boosted');
  assert.equal(offCand.indirectExplain, 0);
  assert.deepEqual(offCand.indirectPaths, []);
  const ev = onRuns[0].diag.retrieval.indirect.filter(p => p.to === 'loron');
  assert.ok(ev.length >= 1);
  assert.ok(ev.some(p => p.independentGroups >= 2 && p.docIds.length >= 2 && p.weight > 0));
  assert.equal(onRuns[0].diag.paths.mode, 'aggregated');
  assert.equal(offRuns[0].diag.paths.mode, 'single-best');
  assert.equal(offRuns[0].diag.paths.entries.every(e => e.independentGroups === 1), true);
});

test('aggregation state survives round trips and feature toggle persistence', () => {
  const b = trained();
  const keys = b.language.keyList('kavo');
  const before = b.language.multiHopSummary(keys);
  const restored = Brain.fromSave(clone(b.snapshot()));
  const after = restored.language.multiHopSummary(keys);
  assert.deepEqual(after, before);
  const t1 = fresh(b, 'kavo pim', 4);
  const t2 = fresh(restored, 'kavo pim', 4);
  assert.equal(t1.msg.text, t2.msg.text);
  assert.deepEqual(t1.diag.retrieval.indirect, t2.diag.retrieval.indirect);
  assert.deepEqual(t1.diag.paths, t2.diag.paths);

  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('multiHopAggregation', false);
  const reloaded = Brain.fromSave(clone(off.snapshot()));
  assert.equal(reloaded.settings.features.multiHopAggregation, false);
  assert.equal(reloaded.language.multiHopSummary(keys).mode, 'single-best');
  const r = fresh(reloaded, 'kavo pim', 4);
  assert.equal(r.diag.paths.mode, 'single-best');
  assert.equal(r.cands.find(c => c.text === 'loron glints softly')?.origins.includes('reuse'), false);
});
