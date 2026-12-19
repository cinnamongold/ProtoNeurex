import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';

function archiveFixture(seed = 61, filler = 80) {
  const b = new Brain({ seed });
  b.teach({ input: 'tara carries luma', replyText: 'luma glows soft', source: 'archive', now: T0 });
  b.teach({ input: 'tara watches bren', replyText: 'bren hums low', source: 'archive', now: T0 });
  for (let i = 0; i < filler; i++) {
    b.teach({ input: `z${i} q${i}`, replyText: `r${i} s${i}`, source: 'filler', now: T0 });
  }
  return b;
}

function linearScan(language, text, prevText = '') {
  const inputKeys = language.keyList(text);
  const prevKeys = prevText ? language.keyList(prevText) : [];
  const inputConcept = language.conceptVector(inputKeys);
  const indirect = language.aggregatePaths(inputKeys);
  const out = [];
  for (const doc of language.docs) {
    const rel = language.relevance(doc, inputKeys, inputConcept, prevKeys, { indirect });
    if (rel.eligible && rel.score > 0) out.push(doc.id);
  }
  return out;
}

function indexedScan(language, text, prevText = '') {
  const result = language.episodicQuery(text, { prevText });
  const inputKeys = language.keyList(text);
  const prevKeys = prevText ? language.keyList(prevText) : [];
  const inputConcept = language.conceptVector(inputKeys);
  const indirect = language.aggregatePaths(inputKeys);
  const scored = [];
  for (const doc of result.docs) {
    const rel = language.relevance(doc, inputKeys, inputConcept, prevKeys, { indirect });
    if (rel.eligible && rel.score > 0) scored.push(doc.id);
  }
  return { result, scored };
}

function respond(brain, prompt, seed = 1, clear = true) {
  const x = Brain.fromSave(clone(brain.snapshot()));
  if (clear) { x.chat = []; x.recentOutputs = []; }
  const message = x.respond(prompt, { seed });
  return { message, diag: x.lastDiagnostics, cands: x.lastDiagnostics.candidates, brain: x };
}

test('episodic index data contract exposes feature, context, provenance and shape postings', () => {
  const b = archiveFixture();
  b.teach({ input: 'ember north', replyText: 'the ember is bright\n# concise tone', source: 'archive', now: T0 });
  b.teach({ input: 'kavo path', replyText: 'kavo glows', context: 'tara waits', source: 'archive', now: T0 });
  const summary = b.language.episodicSummary();
  assert.equal(summary.mode, 'indexed');
  assert.equal(summary.totalDocs, 84);
  assert.equal(summary.updates, 84);
  assert.ok(summary.postings > 100);
  assert.ok(summary.tagCategories.in > 0);
  assert.ok(summary.tagCategories.reply > 0);
  assert.ok(summary.tagCategories.bg > 0, 'character bigram features index fuzzy wording');
  assert.equal(summary.tagCategories.src, 2, 'provenance postings keep distinct source labels');
  assert.ok(summary.tagCategories.guide >= 2, 'guidance keys are indexed separately from dialogue');
  assert.ok(summary.tagCategories.shape > 0);
  assert.ok(summary.tagCategories.scope >= 2);
  assert.ok(summary.provenance.includes('src:archive') && summary.provenance.includes('src:filler'));
  assert.deepEqual(b.language.episodesForTag('in:tara'), ['exp_1', 'exp_2']);
  assert.equal(b.language.episodesForTag('src:archive').length, 4);
  const guideDoc = b.language.episodesForTag('guide:concise');
  assert.equal(guideDoc.length, 1);
  const guided = b.language.episodic.docById.get(guideDoc[0]);
  assert.equal(guided.rec.reply.includes('#'), false, 'guidance text itself never enters reply postings');
  assert.deepEqual(b.language.episodesForTag('ctx:tara'), ['exp_84']);
  assert.deepEqual(b.language.episodesForTag('tag:missing'), []);
  const q = b.language.episodicQuery('tara glorp');
  assert.equal(q.stats.mode, 'indexed');
  assert.equal(q.stats.totalDocs, 84);
  assert.ok(q.stats.candidateDocs < 10, 'query evaluates only indexed candidate episodes');
  assert.equal(q.stats.evaluatedDocs, q.stats.candidateDocs);
  assert.equal(q.stats.skippedDocs, 84 - q.stats.candidateDocs);
  assert.ok(q.stats.reduction > 0.85);
  assert.ok(q.stats.postingsQueried > 0);
  assert.ok(q.stats.retrievedIds.includes('exp_1') && q.stats.retrievedIds.includes('exp_2'));
  assert.ok(q.stats.candidateDocs <= 6, 'concept-neighbour expansion stays small');
  const after = b.language.episodicSummary();
  assert.equal(after.conceptDirtyDocs, 0);
  assert.equal(after.conceptUpdates, 84);
  assert.ok(after.tagCategories.concept > 0, 'learned concept-neighbour postings are built lazily');
  assert.ok(after.postings < after.totalDocs * 20, 'posting memory stays bounded per experience');
  assert.equal(after.lastQuery.mode, 'indexed');
  assert.equal(after.lastQuery.candidateDocs, q.stats.candidateDocs);
});

test('indexed retrieval matches linear recall on novel wording, typos and unseen queries', () => {
  const b = archiveFixture();
  for (const [text, prev] of [['tara glorp', ''], ['carris', ''], ['kavo path', 'tara waits'], ['quorvax zemi', '']]) {
    const linear = linearScan(b.language, text, prev);
    const { result, scored } = indexedScan(b.language, text, prev);
    assert.deepEqual(scored, linear, `indexed recall equals linear recall for "${text}"`);
    assert.ok(linear.every(id => result.stats.retrievedIds.includes(id)), 'every linearly relevant episode is retrieved');
  }
  const typo = indexedScan(b.language, 'carris');
  assert.deepEqual(typo.scored, ['exp_1'], 'bigram index preserves fuzzy lexical recall');
  assert.equal(typo.result.stats.candidateDocs, 2, 'typo query still avoids scanning unrelated filler');
  const unseen = indexedScan(b.language, 'quorvax zemi');
  assert.equal(unseen.result.stats.candidateDocs, 0);
  assert.equal(unseen.scored.length, 0, 'missing evidence returns no episodes, not a nearest guess');
});

test('real reply path uses indexed retrieval only with the feature on and keeps matched choices', () => {
  const b = archiveFixture();
  for (let seed = 1; seed <= 6; seed++) {
    const on = respond(b, 'tara glorp', seed);
    const offBrain = Brain.fromSave(clone(b.snapshot()));
    offBrain.setFeature('episodicIndexing', false);
    const off = respond(offBrain, 'tara glorp', seed);
    assert.equal(on.message.text, off.message.text, 'matched seed choice is unchanged by indexing');
    assert.deepEqual(on.cands.map(c => [c.text, c.final]), off.cands.map(c => [c.text, c.final]));
    assert.equal(on.diag.retrieval.mode, 'indexed');
    assert.equal(on.diag.episodic.mode, 'indexed');
    assert.equal(on.diag.episodic.totalDocs, 82);
    assert.ok(on.diag.episodic.evaluatedDocs <= 3);
    assert.ok(on.diag.episodic.skippedDocs >= 79);
    assert.equal(on.diag.episodic.scoredDocs, 2);
    assert.equal(off.diag.retrieval.mode, 'linear');
    assert.equal(off.diag.episodic.mode, 'linear');
    assert.equal(off.diag.episodic.evaluatedDocs, 82, 'baseline scans every stored episode');
    assert.equal(off.diag.episodic.skippedDocs, 0);
    assert.equal(off.diag.episodic.postingsQueried, 0);
    assert.equal(off.diag.episodic.reduction, 0);
    assert.equal(on.diag.episodic.scoredDocs, off.diag.episodic.scoredDocs);
  }
});

test('incremental updates index new episodes and corrections without full rebuilds', () => {
  const b = archiveFixture(63, 12);
  const before = b.language.episodicSummary();
  const added = b.teach({ input: 'zumi walks', replyText: 'zumi hums', source: 'field', now: T0 }).record;
  const afterAdd = b.language.episodicSummary();
  assert.equal(afterAdd.totalDocs, before.totalDocs + 1);
  assert.equal(afterAdd.updates, before.updates + 1, 'one new document adds one incremental index update');
  assert.ok(afterAdd.postings > before.postings);
  assert.deepEqual(b.language.episodesForTag('in:zumi'), [added.id]);
  assert.deepEqual(b.language.episodesForTag('src:field'), [added.id]);
  assert.ok(afterAdd.conceptDirtyDocs > 0, 'only documents with touched keys wait for concept refresh');
  const query = b.language.episodicQuery('zumi');
  assert.ok(query.stats.retrievedIds.includes(added.id));
  assert.equal(b.language.episodicSummary().conceptDirtyDocs, 0);
  // Correction rebuilds postings from active evidence: old reply tags disappear,
  // new reply tags appear, and the same experience id is retained.
  const msg = b.respond('zumi walks', { seed: 1, now: T0 });
  const fix = b.fixAnswer({ messageId: msg.id, text: 'zumi fades', now: T0 });
  assert.equal(fix.ok, true);
  assert.equal(fix.changed, true);
  assert.deepEqual(b.language.episodesForTag('reply:fades'), [added.id]);
  assert.equal(b.language.episodesForTag('reply:hums').includes(added.id), false);
  // Withdrawal removes the episode from every posting.
  const wd = b.withdrawExperience(added.id, { reason: 'retired', now: T0 });
  assert.equal(wd.ok, true);
  assert.deepEqual(b.language.episodesForTag('in:zumi'), []);
  assert.deepEqual(b.language.episodesForTag('src:field'), []);
  const afterWd = b.language.episodicSummary();
  assert.equal(afterWd.totalDocs, before.totalDocs);
  assert.equal(afterWd.updates, before.totalDocs, 'rebuild indexes active documents only');
  const afterWithdrawal = indexedScan(b.language, 'zumi');
  assert.equal(afterWithdrawal.result.stats.retrievedIds.includes(added.id), false);
  assert.equal(afterWithdrawal.scored.includes(added.id), false);
  assert.equal(afterWithdrawal.scored.length, 0, 'withdrawn episode no longer scores for its old input');
});

test('context and provenance postings retrieve scoped experiences and keep guidance separate', () => {
  const b = archiveFixture(65, 30);
  const rec = b.teach({ input: 'kavo path', replyText: 'kavo glows\n# concise tone', context: 'tara waits', source: 'contextual-source', now: T0 }).record;
  assert.deepEqual(b.language.episodesForTag('ctx:tara'), [rec.id]);
  assert.deepEqual(b.language.episodesForTag('src:contextual-source'), [rec.id]);
  assert.deepEqual(b.language.episodesForTag('guide:concise'), [rec.id]);
  const linear = linearScan(b.language, 'kavo path', 'tara waits');
  const { result, scored } = indexedScan(b.language, 'kavo path', 'tara waits');
  assert.deepEqual(scored, linear);
  assert.ok(result.stats.retrievedIds.includes(rec.id), 'scoped episode is retrieved through context postings');
  assert.ok(scored.includes(rec.id));
  const linearNoCtx = linearScan(b.language, 'kavo path', '');
  const idxNoCtx = indexedScan(b.language, 'kavo path', '');
  assert.deepEqual(idxNoCtx.scored, linearNoCtx);
  assert.equal(idxNoCtx.scored.includes(rec.id), false, 'scoped episode is rejected when context does not match');
  const doc = result.docs.find(d => d.id === rec.id);
  assert.equal(doc.rec.reply, 'kavo glows');
  assert.equal(doc.rec.guidance.length, 1);
  assert.equal(doc.guidanceKeys.includes('concise'), true);
});

test('episodic index state survives round trips and feature toggle persistence', () => {
  const b = archiveFixture(67, 20);
  const before = b.language.episodicSummary();
  const qBefore = b.language.episodicQuery('tara glorp').stats;
  const restored = Brain.fromSave(clone(b.snapshot()));
  const after = restored.language.episodicSummary();
  assert.equal(after.mode, before.mode);
  assert.equal(after.totalDocs, before.totalDocs);
  assert.equal(after.postings, before.postings);
  assert.deepEqual(after.tagCategories, before.tagCategories);
  assert.equal(after.updates, before.updates);
  assert.deepEqual(restored.language.episodesForTag('in:tara'), ['exp_1', 'exp_2']);
  const qAfter = restored.language.episodicQuery('tara glorp').stats;
  assert.deepEqual(qAfter.retrievedIds, qBefore.retrievedIds);
  assert.equal(qAfter.candidateDocs, qBefore.candidateDocs);
  assert.equal(qAfter.reduction, qBefore.reduction);
  const r1 = respond(b, 'tara glorp', 4);
  const r2 = respond(restored, 'tara glorp', 4);
  assert.equal(r2.message.text, r1.message.text);
  assert.equal(r2.diag.retrieval.evaluatedDocs, r1.diag.retrieval.evaluatedDocs);
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('episodicIndexing', false);
  const savedOff = Brain.fromSave(clone(off.snapshot()));
  assert.equal(savedOff.settings.features.episodicIndexing, false);
  assert.equal(savedOff.language.episodicSummary().mode, 'off');
  const offRun = respond(savedOff, 'tara glorp', 4);
  assert.equal(offRun.diag.retrieval.mode, 'linear');
  assert.equal(offRun.diag.episodic.evaluatedDocs, offRun.diag.retrieval.totalDocs);
});

test('latency and recall comparison against linear scanning on a larger corpus', () => {
  const b = archiveFixture(69, 180);
  const linearIds = linearScan(b.language, 'tara glorp');
  const { result, scored } = indexedScan(b.language, 'tara glorp');
  assert.deepEqual(scored, linearIds, 'indexed recall is complete');
  assert.ok(result.stats.reduction > 0.9);
  const time = fn => {
    const runs = [];
    for (let i = 0; i < 9; i++) {
      const start = performance.now();
      fn();
      runs.push(performance.now() - start);
    }
    runs.sort((a, b) => a - b);
    return runs[Math.floor(runs.length / 2)];
  };
  const linearMs = time(() => linearScan(b.language, 'tara glorp'));
  const indexedMs = time(() => indexedScan(b.language, 'tara glorp'));
  assert.ok(indexedMs < linearMs, `indexed retrieval (${indexedMs.toFixed(3)} ms) is faster than linear scan (${linearMs.toFixed(3)} ms)`);
});

test('honest limits: empty or unrelated queries retrieve nothing and index cost is upfront memory', () => {
  const empty = new Brain({ seed: 71 });
  const q = empty.language.episodicQuery('nothing taught');
  assert.equal(q.stats.mode, 'indexed');
  assert.equal(q.stats.totalDocs, 0);
  assert.equal(q.stats.candidateDocs, 0);
  assert.equal(q.stats.reduction, 0);
  assert.deepEqual(q.docs, []);
  assert.equal(empty.language.episodesForTag('in:anything').length, 0);
  const b = archiveFixture(73, 25);
  const unseen = b.language.episodicQuery('qqqq wwww');
  assert.equal(unseen.stats.candidateDocs, 0);
  const s = b.language.episodicSummary();
  assert.ok(s.postings > s.totalDocs, 'index pays extra posting storage for fast candidate lookup');
  assert.ok(s.tagCategories.bg > 0, 'fuzzy recall depends on bigram postings, not semantic matching');
  // Indexing changes candidate generation only; relevance scoring and evidence
  // quality are unchanged, so a wrong or missing learned structure is still wrong.
  assert.equal(linearScan(b.language, 'quorvax zemi').length, 0);
});
