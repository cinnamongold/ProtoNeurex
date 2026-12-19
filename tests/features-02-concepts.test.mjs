// Feature 02: distributional concept representations (PPMI vs raw counts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const ROWS = [
  ['kavo welds ren gra', 'ren polishes the glim'],
  ['milo welds tavi gra', 'tavi polishes the glim'],
  ['sora welds luma gra', 'luma polishes the glim'],
  ['pico welds nora gra', 'nora polishes the glim']
];
const PAIRS = [['kavo', 'ren'], ['milo', 'tavi'], ['sora', 'luma'], ['pico', 'nora']];

function trained() {
  const b = new Brain({ seed: 5 });
  for (const [input, reply] of ROWS) b.teach({ input, replyText: reply });
  return b;
}

function partnerStats(lang) {
  lang.ensureConcepts();
  const out = [];
  for (const [agent, partner] of PAIRS) {
    const row = lang.concepts.get(agent) || new Map();
    const total = [...row.values()].reduce((n, v) => n + v, 0) || 1;
    const sorted = [...row].sort((a, b) => b[1] - a[1]);
    out.push({
      agent,
      top: sorted[0]?.[0] || null,
      share: (row.get(partner) || 0) / total,
      hub: row.get('gra') || 0,
      runnerUp: sorted[1]?.[0] || null
    });
  }
  return out;
}

test('PPMI concept weights keep the true partner and damp the shared generic word', () => {
  const b = trained();
  const ppmi = partnerStats(b.language);
  assert.ok(ppmi.every(s => s.top !== null));
  const ppmiHits = ppmi.filter(s => s.top === s.agent || PAIRS.some(([a, p]) => a === s.agent && s.top === p)).length;
  assert.equal(ppmiHits, 4, JSON.stringify(ppmi));
  for (const s of ppmi) assert.ok(s.hub > 0 && s.hub < 0.5, 'generic shared word has only a small positive PMI weight');

  b.setFeature('distributionalConcepts', false);
  const raw = partnerStats(b.language);
  for (const s of raw) assert.ok(s.hub >= 1, 'raw baseline gives the shared word a full count weight');
  const meanPpmiShare = ppmi.reduce((n, s) => n + s.share, 0) / ppmi.length;
  const meanRawShare = raw.reduce((n, s) => n + s.share, 0) / raw.length;
  assert.ok(meanPpmiShare > meanRawShare, `PPMI share ${meanPpmiShare} vs raw ${meanRawShare}`);
  const meanPpmiHub = ppmi.reduce((n, s) => n + s.hub, 0) / ppmi.length;
  const meanRawHub = raw.reduce((n, s) => n + s.hub, 0) / raw.length;
  assert.ok(meanPpmiHub < meanRawHub, 'PPMI lowers the generic-word weight');
});

test('concept diagnostics expose mode, provenance and top neighbours', () => {
  // The generic function word appears in every reply; PPMI drops it as a
  // positive neighbour while raw counts keep it.
  const b = trained();
  b.respond('kavo welds', { seed: 1 });
  const d = b.lastDiagnostics.concepts;
  assert.equal(d.mode, 'ppmi');
  assert.ok(d.keyCount > 0 && d.edgeCount > 0);
  const kavo = d.keys.find(k => k.key === 'kavo');
  assert.ok(kavo && kavo.docs >= 1 && kavo.docIds.length >= 1);
  assert.equal(kavo.neighbors[0].key, 'ren');
  assert.ok(kavo.neighbors[0].weight > 0 && kavo.neighbors[0].raw > 0);
  b.setFeature('distributionalConcepts', false);
  b.respond('kavo welds', { seed: 1 });
  assert.equal(b.lastDiagnostics.concepts.mode, 'raw');
});

test('negative control: unrelated unseen keys have no concept edge or path', () => {
  const b = trained();
  const lang = b.language;
  assert.equal(lang.cosineMaps(lang.conceptVector(['qorb']), lang.conceptVector(['zell'])), 0);
  assert.equal(lang.indirectPaths(lang.keyList('qorb')).size, 0);
  const summary = lang.conceptSummary(['qorb']);
  assert.equal(summary.keys[0].docs, 0);
  assert.equal(summary.keys[0].neighbors.length, 0);
});

test('concept mode and summary survive save round trip and rebuilding', () => {
  const b = trained();
  const before = b.language.conceptSummary(['kavo', 'ren', 'gra'], 4);
  b.snapshot();
  const restored = Brain.fromSave(JSON.parse(JSON.stringify(b.snapshot())));
  const after = restored.language.conceptSummary(['kavo', 'ren', 'gra'], 4);
  assert.deepEqual(after, before);
  assert.equal(restored.settings.features.distributionalConcepts, true);
  restored.setFeature('distributionalConcepts', false);
  const snap = restored.snapshot();
  const offRestored = Brain.fromSave(JSON.parse(JSON.stringify(snap)));
  assert.equal(offRestored.settings.features.distributionalConcepts, false);
  assert.equal(offRestored.language.conceptSummary(['kavo']).mode, 'raw');
});

test('held-out related concept retrieval separates a frequent unrelated term', () => {
  const b = trained();
  // zell is frequent (8 documents) but its contexts never overlap kavo's;
  // frequency alone must not make it a related concept.
  for (let i = 0; i < 8; i++) {
    b.teach({ input: `zell wanders grom${i}`, replyText: `glim${i} waits` });
  }
  const lang = b.language;
  lang.ensureConcepts();
  const zellDocs = lang._conceptDocs.get('zell')?.size || 0;
  assert.ok(zellDocs >= 8, 'unrelated term is frequent in the corpus');
  const kavoTop = [...(lang.concepts.get('kavo') || new Map())].sort((a, c) => c[1] - a[1] || a[0].localeCompare(c[0]))[0]?.[0];
  assert.equal(kavoTop, 'ren', 'held-out query kavo retrieves its related partner, not the frequent term');
  assert.ok(lang.cosineMaps(lang.conceptVector(['kavo']), lang.conceptVector(['ren'])) > 0);
  assert.equal(lang.cosineMaps(lang.conceptVector(['kavo']), lang.conceptVector(['zell'])), 0, 'frequent unrelated term has no similarity');
  let retrieved = 0;
  for (const [agent, partner] of PAIRS) {
    const top = [...(lang.concepts.get(agent) || new Map())].sort((a, c) => c[1] - a[1] || a[0].localeCompare(c[0]))[0]?.[0];
    if (top === partner) retrieved++;
  }
  assert.equal(retrieved, 4, 'held-out partner retrieval succeeds for all four learned contexts');
  const summary = lang.conceptSummary(['kavo', 'zell'], 4);
  const kavo = summary.keys.find(k => k.key === 'kavo');
  const zell = summary.keys.find(k => k.key === 'zell');
  assert.equal(kavo.neighbors[0].key, 'ren');
  assert.ok(!kavo.neighbors.some(n => n.key === 'zell'));
  assert.ok(zell.docs >= 8, 'frequent unrelated term provenance is visible without being related');
});

test('concept edges are bounded and ignore whitespace-only keys', () => {
  const b = trained();
  const sum = b.language.conceptSummary(['kavo', '   ', 'glow'], 3);
  assert.equal(sum.keys.length, 2);
  assert.ok(sum.keys.every(k => k.key.trim()));
  assert.ok(sum.edgeCount < 200);
});
