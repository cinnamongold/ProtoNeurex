import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-02T00:00:00.000Z';

function fixture() {
  const b = new Brain({ seed: 77 });
  const rows = [
    ['luma north', 'luma glows warm'],
    ['luma south', 'luma rests cool'],
    ['milo east', 'milo runs bright'],
    ['milo west', 'milo rests cool'],
    ['sora north', 'sora glows warm'],
    ['sora east', 'sora glows bright'],
    ['pico path', 'pico rests calm']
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

test('novelty data contract distinguishes known, rare-known, paraphrase and novel inputs', () => {
  const b = fixture();
  const known = b.language.noveltyProfile('luma north');
  assert.equal(known.mode, 'distributional');
  assert.equal(known.active, true);
  assert.equal(known.status, 'known');
  assert.equal(known.score, 0);
  assert.equal(known.familiarity, 1);
  assert.equal(known.reason, 'seen-keys-and-pairings');
  assert.deepEqual(known.keys.map(k => [k.key, k.count, k.status]), [['luma', 2, 'known'], ['north', 2, 'known']]);
  assert.equal(known.unknownCount, 0);
  assert.equal(known.unseenPairCount, 0);
  assert.ok(known.pairCount >= 1);

  const rare = b.language.noveltyProfile('luma south');
  assert.equal(rare.status, 'rare-known');
  assert.equal(rare.reason, 'single-document-keys');
  assert.deepEqual(rare.rareKeys, ['south']);
  assert.equal(rare.unknownCount, 0);
  assert.ok(rare.score > 0 && rare.score <= 0.45);
  assert.equal(rare.familiarity, +(1 - rare.score).toFixed(4));

  const para = b.language.noveltyProfile('milo north');
  assert.equal(para.status, 'paraphrase');
  assert.equal(para.reason, 'unseen-key-pairing');
  assert.equal(para.knownCount, 2);
  assert.equal(para.unknownCount, 0);
  assert.equal(para.unseenPairCount, 1);
  assert.deepEqual(para.unseenPairs, [['milo', 'north']]);
  assert.ok(para.score > 0 && para.score <= 0.45);

  const novel = b.language.noveltyProfile('glorp north');
  assert.equal(novel.status, 'novel');
  assert.equal(novel.reason, 'unseen-content-keys');
  assert.deepEqual(novel.unknownKeys, ['glorp']);
  assert.equal(novel.unknownCount, 1);
  assert.equal(novel.score, 0.8);
  assert.ok(novel.score > para.score && novel.score > rare.score);
  const allNew = b.language.noveltyProfile('glorp zent');
  assert.equal(allNew.status, 'novel');
  assert.equal(allNew.score, 1);
  assert.equal(allNew.familiarity, 0);
  const empty = b.language.noveltyProfile('');
  assert.equal(empty.status, 'empty');
  assert.equal(empty.score, 0);
  assert.equal(empty.reason, 'no-content-keys');
});

test('novelty summary reports bounded key and pair statistics with document counts', () => {
  const b = fixture();
  const s = b.language.noveltySummary();
  assert.equal(s.mode, 'distributional');
  assert.equal(s.totalDocs, 7);
  assert.equal(s.keyCount, 16);
  assert.equal(s.knownKeyCount, 10);
  assert.equal(s.rareKeyCount, 6);
  assert.equal(s.pairCount, 36);
  assert.equal(s.profile, null);
  const counts = new Map(b.language.noveltyProfile('luma north').keys.map(k => [k.key, k.count]));
  for (const [k, n] of [['luma', 2], ['north', 2], ['south', 1], ['glows', 3], ['calm', 1]]) {
    assert.equal(counts.get(k) ?? b.language.keyDocCounts.get(k), n, 'doc frequency for ' + k);
  }
});

test('novelty discounts verbatim reuse and increases exploration on novel inputs', () => {
  const b = fixture();
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('noveltyDetection', false);
  const onRun = run(b, 'milo glorp', 1);
  const offRun = run(off, 'milo glorp', 1);
  assert.equal(onRun.diag.novelty.status, 'novel');
  assert.equal(onRun.diag.novelty.score, 0.8);
  assert.equal(offRun.diag.novelty.mode, 'off');
  const stored = onRun.cands.find(c => c.text === 'milo rests cool');
  assert.ok(stored, 'verbatim stored reply stays available under novelty');
  assert.equal(stored.novelty.status, 'novel');
  assert.equal(stored.novelty.verbatim, true);
  assert.equal(stored.novelty.factor, 0.64);
  assert.equal(stored.novelty.reason, 'discount-verbatim-reuse-novel');
  assert.equal(stored.noveltyFactor, 0.64);
  const offStored = offRun.cands.find(c => c.text === 'milo rests cool');
  assert.ok(stored.final < offStored.final, 'verbatim reply final is lower with novelty on');
  assert.equal(offStored.novelty, null);
  assert.equal(offStored.noveltyFactor, 1);
  const composed = onRun.cands.find(c => c.text === 'milo rests calm');
  assert.ok(composed && composed.novelty.verbatim === false);
  assert.equal(composed.novelty.factor, 1);
  assert.equal(composed.noveltyFactorNormalized, 1);
  assert.ok(onRun.cands.some(c => c.noveltyFactorNormalized === 0.64 && c.novelty.verbatim));
  // Confidence drops and selection temperature rises with novelty uncertainty.
  assert.ok(onRun.diag.selection.confidence < offRun.diag.selection.confidence);
  assert.equal(onRun.diag.selection.novelty.confidencePenalty, 0.28);
  assert.ok(onRun.diag.selection.temperature > offRun.diag.selection.temperature);
});

test('novelty ablation shifts choices away from blind verbatim reuse on held-out novel inputs', () => {
  const b = fixture();
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('noveltyDetection', false);
  const storedReplies = new Set(b.store.snapshot().records.map(r => r.reply.trim().toLowerCase()));
  let onStored = 0, offStored = 0;
  const onSelected = new Set(), offSelected = new Set();
  for (let seed = 1; seed <= 20; seed++) {
    const y1 = Brain.fromSave(clone(b.snapshot())); y1.chat = []; y1.recentOutputs = [];
    const m1 = y1.respond('milo glorp', { seed });
    onSelected.add(y1.lastDiagnostics.selection?.chosenText || m1.text);
    if (storedReplies.has(m1.text.trim().toLowerCase())) onStored++;
    const y2 = Brain.fromSave(clone(off.snapshot())); y2.chat = []; y2.recentOutputs = [];
    const m2 = y2.respond('milo glorp', { seed });
    offSelected.add(y2.lastDiagnostics.selection?.chosenText || m2.text);
    if (storedReplies.has(m2.text.trim().toLowerCase())) offStored++;
  }
  assert.ok(offStored >= 15, 'baseline chooses a verbatim stored reply on most seeds: ' + offStored);
  assert.ok(onStored <= 5, 'novelty reduces blind verbatim reuse: ' + onStored);
  assert.ok(onSelected.size > offSelected.size, 'novelty explores more varied selected candidates: ' + onSelected.size + ' vs ' + offSelected.size);
});

test('negative controls: known inputs stay neutral and rare or paraphrased inputs are not called novel', () => {
  const b = fixture();
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('noveltyDetection', false);
  // Known input: no candidate discount, identical selection and reply.
  const knownOn = run(b, 'luma north', 2);
  const knownOff = run(off, 'luma north', 2);
  assert.equal(knownOn.message.text, knownOff.message.text);
  assert.equal(knownOn.diag.novelty.status, 'known');
  assert.equal(knownOn.diag.selection.novelty.confidencePenalty, 0);
  assert.ok(knownOn.cands.every(c => c.noveltyFactor === 1 && c.noveltyFactorNormalized === 1));
  assert.equal(knownOn.diag.selection.confidence, knownOff.diag.selection.confidence);
  // Paraphrase: known words get only a small verbatim discount, never a novel label.
  const para = run(b, 'milo north', 2);
  const paraOff = run(off, 'milo north', 2);
  assert.equal(para.diag.novelty.status, 'paraphrase');
  const pStored = para.cands.find(c => c.novelty?.verbatim && c.novelty.score > 0);
  assert.ok(pStored);
  assert.equal(pStored.novelty.factor, 0.9291);
  assert.equal(pStored.novelty.reason, 'discount-verbatim-reuse-paraphrase');
  assert.ok(Math.abs(para.diag.novelty.score - 0.45) < 1e-6);
  assert.ok(pStored.final < paraOff.cands.find(c => c.text === pStored.text).final);
  // Rare-known: still not novel; discount is smaller than paraphrase/novel.
  const rare = b.language.noveltyProfile('luma south');
  assert.equal(rare.status, 'rare-known');
  assert.ok(rare.score < 0.45);
  const onlyRare = b.language.noveltyProfile('south');
  assert.equal(onlyRare.status, 'rare-known');
});

test('novelty statistics update dynamically after teaching and withdrawal', () => {
  const b = fixture();
  assert.equal(b.language.noveltyProfile('glorp north').status, 'novel');
  b.teach({ input: 'glorp north', replyText: 'glorp glows warm', now: T1 });
  const rare = b.language.noveltyProfile('glorp north');
  assert.equal(rare.status, 'rare-known');
  assert.equal(rare.unknownCount, 0);
  assert.deepEqual(rare.rareKeys, ['glorp']);
  // A second independent doc makes glorp common and the pair observed.
  b.teach({ input: 'glorp east', replyText: 'glorp rests cool', now: T1 });
  assert.equal(b.language.noveltyProfile('glorp north').status, 'known');
  assert.equal(b.language.noveltyProfile('glorp east').score, 0);
  // Withdraw both docs: glorp becomes unseen again.
  const ids = b.store.snapshot().records.filter(r => r.input.includes('glorp')).map(r => r.id);
  assert.equal(ids.length, 2);
  for (const id of ids) b.withdrawExperience(id, { reason: 'retired-novelty', now: T1 });
  const gone = b.language.noveltyProfile('glorp north');
  assert.equal(gone.status, 'novel');
  assert.ok(gone.unknownKeys.includes('glorp'));
  const bad = b.withdrawExperience('exp_missing');
  assert.equal(bad.ok, false);
  assert.equal(b.language.noveltyProfile('glorp north').status, 'novel');
});

test('novelty state survives round trips, toggle persistence and guidance stays separate', () => {
  const b = fixture();
  b.teach({ input: 'noro task', replyText: 'noro answer bright\n# secret guidance token', now: T0 });
  // Guidance-only words are not distributional evidence.
  assert.equal(b.language.keyDocCounts.has('secret'), false);
  assert.equal(b.language.keyDocCounts.has('guidance'), false);
  assert.equal(b.language.keyDocCounts.has('token'), false);
  assert.equal(b.language.noveltyProfile('secret token').status, 'novel');
  const before = b.language.noveltySummary();
  const profileBefore = b.language.noveltyProfile('noro glorp');
  const snap = clone(b.snapshot());
  const restored = Brain.fromSave(clone(snap));
  assert.deepEqual(restored.language.noveltySummary(), before);
  assert.deepEqual(restored.language.noveltyProfile('noro glorp'), profileBefore);
  const r1 = run(b, 'milo glorp', 4);
  const r2 = run(restored, 'milo glorp', 4);
  assert.equal(r1.message.text, r2.message.text);
  assert.deepEqual(
    r2.cands.map(c => [c.text, c.noveltyFactor, c.noveltyFactorNormalized, c.novelty?.status]),
    r1.cands.map(c => [c.text, c.noveltyFactor, c.noveltyFactorNormalized, c.novelty?.status])
  );
  const off = Brain.fromSave(clone(snap));
  off.setFeature('noveltyDetection', false);
  const savedOff = Brain.fromSave(clone(off.snapshot()));
  assert.equal(savedOff.settings.features.noveltyDetection, false);
  assert.equal(savedOff.language.noveltySummary().mode, 'off');
  assert.equal(savedOff.language.noveltyProfile('milo glorp').mode, 'off');
  assert.equal(savedOff.language.noveltyProfile('milo glorp').status, 'off');
  const offRun = run(savedOff, 'milo glorp', 4);
  assert.equal(offRun.diag.novelty.mode, 'off');
  assert.ok(offRun.cands.every(c => c.novelty === null && c.noveltyFactor === 1));
});

test('honest limits: distributional novelty is bounded, non-semantic and never bans a reply', () => {
  const empty = new Brain({ seed: 83 });
  assert.equal(empty.language.noveltySummary().keyCount, 0);
  assert.equal(empty.language.noveltyProfile('glorp').status, 'novel');
  assert.equal(empty.language.noveltyProfile('').status, 'empty');
  const b = fixture();
  // A known-word phrase can still be semantically novel: only a paraphrase warning.
  assert.equal(b.language.noveltyProfile('north east').status, 'paraphrase');
  // Scores stay within [0,1], and long inputs bound stored profile keys.
  const many = Array.from({ length: 30 }, (_, i) => 'zz' + i).join(' ');
  const p = b.language.noveltyProfile(many);
  assert.equal(p.status, 'novel');
  assert.equal(p.score, 1);
  assert.equal(p.keyCount, 16, 'profile key list is bounded');
  assert.ok(p.keyCount <= 16);
  const only = new Brain({ seed: 89 });
  only.teach({ input: 'solo path', replyText: 'solo shines calm', now: T0 });
  const stored = new Set(only.store.snapshot().records.map(r => r.reply));
  assert.equal(stored.has('solo shines calm'), true);
  const r = run(only, 'solo glorp', 1);
  assert.equal(r.diag.novelty.status, 'novel');
  // Even if only verbatim candidates exist, one is still returned with a bounded discount.
  const candidate = r.cands.find(c => c.text === 'solo shines calm');
  assert.ok(candidate);
  assert.ok(candidate.noveltyFactor >= 0.2 && candidate.noveltyFactor <= 1);
  assert.ok(r.message.text.length > 0);
});

test('regression: typo-tolerant reuse stays grounded and temporal annotations are not novelty', () => {
  const b = fixture();
  // Temporal annotation is query metadata, not a novel content word, even when
  // temporal recall is disabled: the dated baseline matches the plain query.
  const offT = Brain.fromSave(clone(b.snapshot()));
  offT.setFeature('temporalKnowledge', false);
  const plain = run(offT, 'luma north', 2);
  const dated = run(offT, 'luma north 2026-01-05', 2);
  assert.equal(dated.diag.novelty.status, 'known');
  assert.equal(dated.diag.novelty.unknownKeys.includes('2026-01-05'), false);
  assert.equal(dated.message.text, plain.message.text);
  // Typo-tolerant learned template covers the input entity; it is grounded
  // reuse, so its candidate is not blindly discounted below an unrelated reply.
  const s = new Brain({ seed: 2025 });
  for (const [input, replyText] of [
    ['welcome ivy', 'glad to see ivy!'], ['welcome zora', 'glad to see zora!'],
    ['fen qal', 'the fen holds qal'], ['fen mor', 'the fen holds mor']
  ]) s.teach({ input, replyText });
  const r = run(s, 'wlecome ivy', 1);
  const ivy = r.cands.find(c => c.text === 'glad to see ivy!');
  const zora = r.cands.find(c => c.text === 'glad to see zora!');
  assert.equal(r.diag.novelty.status, 'novel');
  assert.ok(ivy.origins.includes('fuzzy-template'));
  assert.equal(ivy.noveltyFactor, 1);
  assert.equal(ivy.novelty.reason, 'neutral');
  assert.ok(ivy.final > zora.final, 'grounded typo-tolerant reuse outranks unrelated name');
});
