// Phase 39: why explanations from lineage, independent second-path self-check,
// learned explanation reply kind, live flags/readouts and eval sections.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT, canonicalReplyKind, replyKindWording } from '../src/conversational.js';
import { featureReadout } from '../src/feature-catalog.js';
import { ENGINE_LINEAGE_BYTE_CAP, hasEngineLineage } from '../src/lineage.js';
import { tamperSnapshotRecord } from '../src/selfcheck.js';
import { loadCorpus, evaluateWhy, evaluateSelfcheck, normalize } from '../scripts/eval.mjs';

const corpus = loadCorpus();
const norm = s => normalize(s || '');
const T0 = '2026-06-01T12:00:00.000Z';

function teachMany(brain, rows) {
  for (const row of rows) {
    const res = brain.teach({ input: row, replyText: 'noted', now: T0 });
    assert.equal(res.ok, true, 'teach failed for ' + row + ': ' + (res.reason || ''));
  }
}
function isGap(msg) {
  return !!msg && msg.kind === 'status' &&
    (msg.abstained === true || msg.replyKind === 'unsupported-question' || canonicalReplyKind(msg) === 'does-not-know') &&
    (msg.text === ABSTAIN_TEXT || msg.systemNotice?.text === ABSTAIN_TEXT);
}
function withEngineOnly(fn) {
  const previous = Brain.prototype.respond;
  Brain.prototype.respond = function engineOnlyRespond(text, opts = {}) {
    return this.respondEngineOnly(text, { ...opts, abstain: true });
  };
  try { return fn(); } finally { Brain.prototype.respond = previous; }
}

test('why questions explain facts, chain hops in order, time and follow-up turns in learned wording', () => {
  const b = new Brain({ seed: 7 });
  b.teachReplyKind('explanation', 'Because', { now: T0 });
  teachMany(b, ['the box is bigger than the jar', 'the jar is bigger than the coin']);
  let answer = b.respond('is the box bigger than the coin?', { seed: 7, now: T0 });
  assert.equal(answer.kind, 'generated');
  let why = b.respond('why?', { seed: 7, now: T0 });
  assert.equal(why.replyKindCanonical, 'explanation');
  assert.equal(why.replyKindWording, true);
  assert.equal(why.systemNotice, undefined);
  const chain = norm(why.text);
  assert.ok(chain.startsWith('because '), 'learned explanation wording is used');
  const hop1 = chain.indexOf(norm('the box is bigger than the jar'));
  const hop2 = chain.indexOf(norm('the jar is bigger than the coin'));
  const conclusion = chain.indexOf(norm('the box is bigger than the coin'), hop2 + 1);
  assert.ok(hop1 >= 0 && hop2 > hop1 && conclusion > hop2, 'hops and conclusion stay in order');
  assert.equal(why.explanation.mode, 'comparison-chain');

  why = b.respond('how do you know?', { seed: 7, now: T0 });
  assert.equal(why.replyKindCanonical, 'explanation');
  assert.ok(norm(why.text).includes(norm('the box is bigger than the jar')));
  why = b.respond('prove it', { seed: 7, now: T0 });
  assert.equal(why.replyKindCanonical, 'explanation');

  // Time answer names the time in the owner wording.
  teachMany(b, ['the car used to be red', 'the car is blue now']);
  b.respond('what color is the car now?', { seed: 7, now: T0 });
  why = b.respond('why is the car blue?', { seed: 7, now: T0 });
  assert.equal(why.explanation.mode, 'time');
  assert.ok(norm(why.text).includes('the car is blue now'));

  // Follow-up answer names the turn.
  teachMany(b, ['the box is red', 'the jar is blue']);
  b.respond('what color is the box?', { seed: 7, now: T0 });
  b.respond('what about the jar?', { seed: 7, now: T0 });
  why = b.respond('why?', { seed: 7, now: T0 });
  assert.equal(why.explanation.mode, 'followup');
  assert.ok(/turn\s*\d+/i.test(why.text), 'follow-up explanation names the turn');
  assert.ok(norm(why.text).includes('the jar is blue'));
});

test('why explains missing answers without inventing facts and abstains with no previous answer or lineage', () => {
  const empty = new Brain({ seed: 7 });
  empty.teachReplyKind('explanation', 'Because', { now: T0 });
  const missingAnswer = empty.respond('what color is the car?', { seed: 7, now: T0 });
  assert.ok(isGap(missingAnswer));
  const missingWhy = empty.respond('why?', { seed: 7, now: T0 });
  assert.equal(missingWhy.replyKindCanonical, 'explanation');
  assert.equal(missingWhy.explanation.status, 'missing');
  assert.ok(norm(missingWhy.text).includes('what color is the car'));
  assert.ok(!/red|blue|green/.test(norm(missingWhy.text)), 'missing explanation invents no fact');

  const refused = new Brain({ seed: 7 });
  refused.teachReplyKind('explanation', 'Because', { now: T0 });
  teachMany(refused, ['the box weighs 5 kg', 'the bottle holds 3 litres']);
  const refusal = refused.respond('which is heavier, the box or the bottle?', { seed: 7, now: T0 });
  assert.ok(refusal.refused || refusal.replyKindCanonical === 'refused');
  const refusalWhy = refused.respond('why?', { seed: 7, now: T0 });
  assert.equal(refusalWhy.explanation.status, 'missing');
  assert.ok(norm(refusalWhy.text).includes('which is heavier the box or the bottle'));
  assert.ok(!/5 kg|3 litres/.test(norm(refusalWhy.text).replace(norm('which is heavier the box or the bottle'), '')));

  const fresh = new Brain({ seed: 7 });
  fresh.teachReplyKind('explanation', 'Because', { now: T0 });
  const none = fresh.respond('why?', { seed: 7, now: T0 });
  assert.ok(isGap(none), 'why with no previous answer abstains');
  assert.equal(none.replyKindCanonical, 'does-not-know');

  const plain = new Brain({ seed: 7 });
  plain.teachReplyKind('explanation', 'Because', { now: T0 });
  plain.chat = [
    { id: 'u1', role: 'user', text: 'the box weighs 5 kg', at: T0 },
    { id: 'b1', role: 'brain', text: 'noted', at: T0, kind: 'generated' }
  ];
  const noLineage = plain.respond('why?', { seed: 7, now: T0 });
  assert.ok(isGap(noLineage), 'why with no lineage abstains');
  assert.equal(noLineage.replyKindCanonical, 'does-not-know');
});

test('explanation reply kind is untrained-safe and can be taught by double-tap fixAnswer', () => {
  const b = new Brain({ seed: 7 });
  teachMany(b, ['the box weighs 5 kg']);
  b.respond('how much does the box weigh?', { seed: 7, now: T0 });
  const untrained = b.respond('why?', { seed: 7, now: T0 });
  assert.equal(untrained.replyKindCanonical, 'explanation');
  assert.equal(canonicalReplyKind(untrained), 'explanation');
  assert.equal(untrained.text, SYSTEM_NOTICE_TEXT);
  assert.equal(untrained.systemNotice.kind, 'explanation');
  assert.equal(untrained.systemNotice.text, SYSTEM_NOTICE_TEXT);
  assert.equal(replyKindWording(b.conversationState, 'explanation'), '');

  const fixed = b.fixAnswer({ messageId: untrained.id, text: 'Because my notes say so' });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.replyKind, 'explanation');
  assert.equal(replyKindWording(b.conversationState, 'explanation'), 'Because my notes say so');

  b.respond('how much does the box weigh?', { seed: 7, now: T0 });
  const taught = b.respond('why?', { seed: 7, now: T0 });
  assert.equal(taught.replyKindCanonical, 'explanation');
  assert.equal(taught.replyKindWording, true);
  assert.equal(taught.systemNotice, undefined);
  assert.ok(norm(taught.text).startsWith(norm('Because my notes say so')));
  assert.ok(norm(taught.text).includes('the box weighs 5 kg'));
});

test('second path agrees on all four kinds, names both paths in lineage and caps long-chain lineage', () => {
  const b = new Brain({ seed: 7 });
  teachMany(b, ['the box is bigger than the jar', 'the jar is bigger than the coin']);
  let msg = b.respond('is the box bigger than the coin?', { seed: 7, now: T0, itemId: 'cmp-1' });
  assert.equal(msg.selfCheck.agree, true);
  assert.equal(msg.selfCheck.route, 'comparison');
  assert.ok((msg.comparisonInference.chain || []).some(c => norm(c).includes('the jar is bigger than the coin')));
  assert.ok(hasEngineLineage(msg));
  assert.ok(msg.engineLineage.text.includes('forward-chain'));
  assert.ok(msg.engineLineage.text.includes('backward-chain'));

  teachMany(b, ['the box weighs 5 kg', 'the jar weighs 2 kg']);
  msg = b.respond('what is the total weight of the box and the jar?', { seed: 7, now: T0 });
  assert.equal(msg.selfCheck.agree, true);
  assert.equal(msg.engineLineage.text.includes('direct-order') && msg.engineLineage.text.includes('second-order'), true);
  assert.equal(norm(msg.text), norm('5 kg + 2 kg = 7 kg'));

  teachMany(b, ['the jar holds 400 ml']);
  msg = b.respond('what is 25% of the jar?', { seed: 7, now: T0 });
  assert.equal(msg.selfCheck.agree, true);
  assert.equal(msg.engineLineage.text.includes('direct-order') && msg.engineLineage.text.includes('second-order'), true);
  assert.equal(norm(msg.text), norm('25% of 400 ml is 100 ml'));

  teachMany(b, ['the car used to be red', 'the car is blue now']);
  msg = b.respond('what color is the car now?', { seed: 7, now: T0 });
  assert.equal(msg.selfCheck.agree, true);
  assert.equal(msg.engineLineage.text.includes('time-match') && msg.engineLineage.text.includes('newest-time'), true);

  // Long chain: lineage is far over the cap without shrinking and keeps both path names.
  const words = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  const long = new Brain({ seed: 7 });
  for (let i = 0; i < words.length - 1; i++) {
    const res = long.teach({
      input: `the very big wooden box number ${words[i]} is heavier than the very big wooden box number ${words[i + 1]}`,
      replyText: 'noted', now: T0
    });
    assert.equal(res.ok, true);
  }
  const raw = `the very big wooden box number ${words[0]} is heavier than the very big wooden box number ${words[words.length - 1]}`;
  const longMsg = long.respond('is ' + raw.slice(4) + '?', { seed: 7, now: T0 });
  assert.equal(longMsg.selfCheck?.agree, true, 'long chain self-check agrees');
  assert.ok(hasEngineLineage(longMsg));
  const bytes = Buffer.byteLength(longMsg.engineLineage.text, 'utf8');
  assert.ok(bytes <= ENGINE_LINEAGE_BYTE_CAP, 'long-chain lineage stays inside byte cap: ' + bytes);
  assert.ok(longMsg.engineLineage.text.includes('forward-chain'));
  assert.ok(longMsg.engineLineage.text.includes('backward-chain'));
  assert.ok(longMsg.engineLineage.text.includes(words[words.length - 1]) || longMsg.engineLineage.factIds.length >= 4);
});

test('second path disagreement abstains, logs the item id and persists the log', () => {
  const base = new Brain({ seed: 7 });
  teachMany(base, ['the box is bigger than the jar', 'the jar is bigger than the coin']);
  const snapshot = JSON.parse(JSON.stringify(base.snapshot()));
  assert.equal(tamperSnapshotRecord(snapshot, { record: 0, path: 'fact.object', value: 'the coin' }), true);
  const b = Brain.fromSave(snapshot);
  const msg = b.respond('is the box bigger than the coin?', { seed: 7, now: T0, itemId: 'tampered-1' });
  assert.ok(isGap(msg), 'disagreement abstains instead of picking a path');
  assert.equal(msg.abstentionReason, 'selfcheck-disagreement');
  assert.equal(msg.selfCheck.agree, false);
  assert.equal(msg.selfCheck.route, 'comparison');
  const summary = b.selfCheckSummary();
  assert.equal(summary.active, true);
  assert.equal(summary.disagreements.length, 1);
  assert.equal(summary.disagreements[0].itemId, 'tampered-1');
  assert.equal(summary.disagreements[0].route, 'comparison');
  assert.equal(summary.lastDisagreement.itemId, 'tampered-1');
  const restored = Brain.fromSave(JSON.parse(JSON.stringify(b.snapshot())));
  assert.equal(restored.selfCheckSummary().disagreements[0].itemId, 'tampered-1');
});

test('whyanswers and selfcheck flags have live readouts and flag off restores today behaviour', () => {
  const b = new Brain({ seed: 7 });
  assert.equal(featureReadout(b, 'whyanswers'), 'on · 0 explanations');
  assert.equal(featureReadout(b, 'selfcheck'), 'on · 0 checks');
  b.teachReplyKind('explanation', 'Because', { now: T0 });
  teachMany(b, ['the box weighs 5 kg', 'the jar weighs 2 kg']);

  b.respond('how much does the box weigh?', { seed: 7, now: T0 });
  const why = b.respond('why?', { seed: 7, now: T0 });
  assert.equal(why.replyKindCanonical, 'explanation');
  assert.equal(featureReadout(b, 'whyanswers'), 'on · 1 explanation');
  const total = b.respond('what is the total weight of the box and the jar?', { seed: 7, now: T0 });
  assert.equal(total.selfCheck.agree, true);
  assert.equal(featureReadout(b, 'selfcheck'), 'on · 2 checks');

  b.setFeature('whyanswers', false);
  assert.equal(b.whySummary().active, false);
  assert.match(featureReadout(b, 'whyanswers'), /^off · 1 explanation$/);
  b.respond('how much does the box weigh?', { seed: 7, now: T0 });
  const oldWhy = b.respond('why?', { seed: 7, now: T0 });
  assert.equal(oldWhy.explanation, undefined, 'why handler is off');
  assert.equal(oldWhy.replyKindCanonical === 'explanation', false);
  assert.ok(!norm(oldWhy.text).startsWith('because the box weighs 5 kg'));

  b.setFeature('selfcheck', false);
  assert.equal(b.selfCheckSummary().active, false);
  assert.match(featureReadout(b, 'selfcheck'), /^off · 3 checks$/);
  const unchecked = b.respond('what is the total weight of the box and the jar?', { seed: 7, now: T0 });
  assert.equal(unchecked.selfCheck, undefined, 'self-check is off');
  assert.equal(norm(unchecked.text), norm('5 kg + 2 kg = 7 kg'));
  assert.ok(!String(unchecked.engineLineage?.text || '').includes('[paths:'));

  b.setFeature('whyanswers', true);
  b.setFeature('selfcheck', true);
  b.respond('how much does the box weigh?', { seed: 7, now: T0 });
  const whyOn = b.respond('why?', { seed: 7, now: T0 });
  assert.equal(whyOn.replyKindCanonical, 'explanation');
  assert.ok(norm(whyOn.text).includes('the box weighs 5 kg'));
  const checked = b.respond('what is the total weight of the box and the jar?', { seed: 7, now: T0 });
  assert.equal(checked.selfCheck.agree, true);
  assert.ok(checked.engineLineage.text.includes('direct-order'));
  assert.equal(featureReadout(b, 'selfcheck'), 'on · 5 checks');
});

test('eval why section has at least 30 items across required cases; full and engine-alone meet target with zero wrong', () => {
  const items = corpus.why.cases.reduce((n, c) => n + c.questions.length, 0);
  assert.ok(items >= 30, 'why section has at least 30 items');
  const cats = new Set(corpus.why.cases.map(c => c.category));
  for (const cat of ['single-fact', 'comparison-chain', 'quantity-chain', 'percent-chain', 'time', 'follow-up', 'abstention', 'refusal', 'no-previous']) {
    assert.ok(cats.has(cat), 'why category present: ' + cat);
  }
  const full = evaluateWhy(corpus);
  assert.ok(full.total >= 30);
  assert.ok(full.correct >= 24, 'full why target >= 24/30, got ' + full.correct + '/' + full.total);
  assert.equal(full.wrong, 0);
  assert.equal(full.setupFailures.length, 0);
  const engine = withEngineOnly(() => evaluateWhy(corpus));
  assert.ok(engine.correct >= 24, 'engine-alone why target >= 24/30, got ' + engine.correct + '/' + engine.total);
  assert.equal(engine.wrong, 0);
});

test('eval selfcheck section has at least 25 items, four inconsistent routes and meets target in both modes', () => {
  const items = corpus.selfcheck.cases.reduce((n, c) => n + c.questions.length, 0);
  assert.ok(items >= 25, 'selfcheck section has at least 25 items');
  const inconsistentRoutes = new Set(corpus.selfcheck.cases.filter(c => c.tamper).map(c => c.route));
  assert.deepEqual([...inconsistentRoutes].sort(), ['comparison', 'percent', 'quantity', 'time']);
  for (const [label, run] of [['full', () => evaluateSelfcheck(corpus)], ['engine', () => withEngineOnly(() => evaluateSelfcheck(corpus))]]) {
    const r = run();
    assert.ok(r.total >= 25);
    assert.ok(r.correct >= 20, label + ' selfcheck target >= 20/25, got ' + r.correct + '/' + r.total);
    assert.equal(r.wrong, 0, label + ' selfcheck has zero wrong');
    assert.equal(r.disagreements, 4, label + ' logs four disagreements');
    for (const route of ['comparison', 'quantity', 'percent', 'time']) {
      assert.ok(r.byRoute[route] && r.byRoute[route].wrong === 0, label + ' ' + route + ' zero wrong');
    }
    for (const row of r.rows.filter(x => x.inconsistent)) {
      assert.ok(row.abstained, 'inconsistent item abstains: ' + row.id);
      assert.equal(row.selfCheck.agree, false);
      assert.equal(row.disagreement.itemId, row.id);
    }
    for (const row of r.rows.filter(x => !x.inconsistent)) {
      assert.equal(row.selfCheck.agree, true, 'agreement path agrees: ' + row.id);
      assert.ok(row.lineage.text.includes(row.selfCheck.firstPath) && row.lineage.text.includes(row.selfCheck.secondPath));
    }
  }
});
