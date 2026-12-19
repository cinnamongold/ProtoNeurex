import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-02T00:00:00.000Z';

// All symbols are invented. The clarification examples teach one question
// frame and its embedded answer variants; new ambiguous topics are held out.
function fixture() {
  const b = new Brain({ seed: 24 });
  b.teach({ input: 'lumo dawn', replyText: 'lumo bright', now: T0 });
  b.teach({ input: 'lumo dusk', replyText: 'lumo dim', now: T0 });
  b.teach({ input: 'lumo clue', replyText: 'Did you mean lumo bright or lumo dim?', now: T0 });
  b.teach({ input: 'milo dawn', replyText: 'milo runs north', now: T0 });
  b.teach({ input: 'milo dusk', replyText: 'milo walks south', now: T0 });
  b.teach({ input: 'kavo path', replyText: 'kavo rests calm', now: T0 });
  return b;
}

function fresh(brain) {
  const x = Brain.fromSave(clone(brain.snapshot()));
  x.chat = [];
  x.recentOutputs = [];
  return x;
}

test('inquiry frames are learned from taught clarification questions with provenance', () => {
  const b = fixture();
  const s = b.language.inquirySummary();
  assert.equal(s.mode, 'inquiry');
  assert.equal(s.frameCount, 1);
  assert.deepEqual(s.bounds, { maxFrames: 16, minHelpfulness: 0.4, minInfoGain: 0.25, minEntropy: 0.35, maxAskConfidence: 0.58 });
  const f = s.frames[0];
  assert.match(f.id, /^inquiry_[0-9a-f]{8}$/);
  assert.equal(f.template, 'Did you mean {option1} or {option2}?');
  assert.equal(f.optionCount, 2);
  assert.equal(f.exampleDocId, 'exp_3');
  assert.equal(f.exampleQuestion, 'Did you mean lumo bright or lumo dim?');
  assert.deepEqual(f.optionDocIds, ['exp_1', 'exp_2']);
  assert.deepEqual(f.optionReplies, ['lumo bright', 'lumo dim']);
  assert.equal(f.createdFrom, 'taught-clarification');
  // A question without embedded learned variants is not a usable frame.
  const plain = new Brain({ seed: 25 });
  plain.teach({ input: 'noro task', replyText: 'What do you want?', now: T0 });
  assert.equal(plain.language.inquirySummary().frameCount, 0);
  assert.equal(plain.language.inquiryCandidate('noro task', [{ text: 'alpha', final: 2 }, { text: 'beta', final: 2 }], { confidence: 0.2 }).reason, 'no-learned-inquiry-frame');
});

test('held-out new ambiguity asks a learned question and resolves on a user choice', () => {
  const b = fixture();
  const x = fresh(b);
  const q = x.respond('milo', { seed: 1, now: T0 });
  assert.equal(q.kind, 'generated');
  assert.equal(q.subtype, 'inquiry');
  assert.equal(q.replyKind, 'inquiry');
  assert.equal(q.text, 'Did you mean milo walks south or milo runs north?');
  assert.equal(q.text.includes('{'), false);
  assert.ok(q.text.endsWith('?'));
  assert.equal(q.hedged, false);
  assert.ok(q.inquiry);
  assert.equal(q.inquiry.frameId, b.language.inquiryFrames[0].id);
  assert.equal(q.inquiry.optionCount, 2);
  assert.ok(q.inquiry.expectedInfoGain >= 0.25);
  assert.equal(q.inquiry.entropy, 1);
  assert.equal(q.inquiry.helpfulness, 0.5);
  const diag = x.lastDiagnostics;
  assert.equal(diag.inquiry.asked, true);
  assert.equal(diag.inquiry.reason, 'learned-question-expected-info-gain');
  assert.equal(diag.inquiry.question, q.text);
  assert.deepEqual(diag.inquiry.optionTexts, ['milo walks south', 'milo runs north']);
  assert.ok(diag.inquiry.template.includes('{option1}'));
  assert.equal(diag.inquiryState.mode, 'inquiry');
  assert.equal(diag.inquiryState.totals.asked, 1);
  assert.ok(diag.inquiryState.pending);
  assert.equal(diag.inquiryState.pending.frameId, q.inquiry.frameId);
  // User picks one offered learned option: inquiry resolves and answer is returned.
  const answer = x.respond('north', { seed: 1, now: T0 });
  assert.equal(answer.subtype, 'inquiry-resolution');
  assert.equal(answer.text, 'milo runs north');
  assert.equal(answer.inquiryOutcome.outcome, 'resolved');
  assert.equal(answer.inquiryOutcome.selectedOption, 'milo runs north');
  assert.equal(x.lastDiagnostics.inquiryOutcome.outcome, 'resolved');
  assert.equal(x.lastDiagnostics.inquiry.reason, 'inquiry-outcome-recorded');
  const s = x.inquirySummary();
  assert.equal(s.totals.asked, 1);
  assert.equal(s.totals.resolved, 1);
  assert.equal(s.totals.ignored, 0);
  assert.equal(s.pending, null);
  assert.equal(s.outcomes[0].helpfulness, 0.6667);
  assert.equal(s.lastOutcome.resolution, 'user-choice');
});

test('negative controls: unambiguous, answered and feature-off cases do not ask', () => {
  const b = fixture();
  // High-confidence unambiguous known input: no question.
  const known = fresh(b).respond('kavo path', { seed: 2, now: T0 });
  assert.notEqual(known.subtype, 'inquiry');
  assert.equal(known.text, 'kavo rests calm');
  assert.equal(known.inquiry, null);
  // Existing learned question reply is returned directly, not re-asked.
  const remembered = fresh(b).respond('lumo clue', { seed: 2, now: T0 });
  assert.notEqual(remembered.subtype, 'inquiry');
  assert.equal(remembered.text, 'Did you mean lumo bright or lumo dim?');
  // A question frame without competing candidates cannot ask.
  const noOptions = b.language.inquiryCandidate('unrelated', [{ text: 'only one', final: 2 }], { confidence: 0.1 });
  assert.equal(noOptions.asked, false);
  assert.equal(noOptions.reason, 'no-competing-options');
  // Confident inference is not interrupted even if candidates exist.
  const confident = b.language.inquiryCandidate('kavo path', [{ text: 'alpha answer', final: 5 }, { text: 'beta answer', final: 4.8 }], { confidence: 0.8 });
  assert.equal(confident.asked, false);
  assert.equal(confident.reason, 'confidence-too-high');
  const entropy = b.language.inquiryCandidate('kavo path', [{ text: 'alpha answer', final: 19 }, { text: 'beta answer', final: 1 }], { confidence: 0.2 });
  assert.equal(entropy.asked, false);
  assert.ok(['low-entropy', 'low-expected-info-gain'].includes(entropy.reason));
  // Feature disabled: never asks and records no inquiry.
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('informationSeeking', false);
  assert.equal(off.language.inquirySummary().mode, 'off');
  assert.equal(off.inquirySummary().mode, 'off');
  const offRun = fresh(off).respond('milo', { seed: 1, now: T0 });
  assert.notEqual(offRun.subtype, 'inquiry');
  assert.equal(offRun.inquiry, null);
  assert.equal(offRun.text.includes('Did you mean milo'), false);
  const savedOff = Brain.fromSave(clone(off.snapshot()));
  assert.equal(savedOff.settings.features.informationSeeking, false);
  const savedOffRun = fresh(savedOff).respond('milo', { seed: 1, now: T0 });
  assert.notEqual(savedOffRun.subtype, 'inquiry');
  assert.equal(savedOff.inquirySummary().totals.asked, 0);
});

test('ignored questions lower helpfulness and the brain stops asking', () => {
  const b = fixture();
  const x = fresh(b);
  const q = x.respond('milo', { seed: 1, now: T0 });
  assert.equal(q.subtype, 'inquiry');
  const ignored = x.respond('completely unrelated topic', { seed: 1, now: T0 });
  assert.equal(ignored.inquiryOutcome.outcome, 'ignored');
  assert.equal(ignored.inquiryOutcome.selectedOption, null);
  assert.equal(x.lastDiagnostics.inquiry.reason, 'inquiry-outcome-recorded');
  let s = x.inquirySummary();
  assert.equal(s.totals.ignored, 1);
  assert.equal(s.totals.resolved, 0);
  assert.equal(s.outcomes[0].helpfulness, 0.3333);
  const again = x.respond('milo', { seed: 1, now: T0 });
  assert.notEqual(again.subtype, 'inquiry');
  assert.equal(again.inquiry, null);
  assert.equal(x.lastDiagnostics.inquiry.asked, false);
  assert.equal(x.lastDiagnostics.inquiry.reason, 'asking-not-helpful');
  assert.equal(x.inquirySummary().totals.asked, 1, 'no new question was asked');
  assert.equal(x.inquirySummary().pending, null);
  // A resolved outcome raises helpfulness and asking resumes.
  const y = fresh(b);
  y.respond('milo', { seed: 1, now: T0 });
  y.respond('north', { seed: 1, now: T0 });
  assert.equal(y.inquirySummary().totals.resolved, 1);
  const resumed = y.respond('milo', { seed: 1, now: T0 });
  assert.equal(resumed.subtype, 'inquiry');
  assert.equal(y.inquirySummary().totals.asked, 2);
});

test('question wording comes from the learned frame and current learned candidates, never a canned list', () => {
  const b = fixture();
  const frame = b.language.inquiryFrames[0];
  // New topic, new options: question uses only the learned frame and filled evidence.
  const p = b.language.inquiryCandidate('nova', [{ text: 'nova turns east', final: 3 }, { text: 'nova waits west', final: 2.9 }], { confidence: 0.3 });
  assert.equal(p.asked, true);
  assert.equal(p.question, 'Did you mean nova turns east or nova waits west?');
  assert.deepEqual(p.optionTexts, ['nova turns east', 'nova waits west']);
  // Verify the question is reconstructed from the learned template.
  assert.equal(p.question, frame.template.replace('{option1}', 'nova turns east').replace('{option2}', 'nova waits west'));
  // A different taught clarification produces a different learned frame, not a fixed string.
  const c = new Brain({ seed: 29 });
  c.teach({ input: 'rela kip', replyText: 'rela gold', now: T0 });
  c.teach({ input: 'rela lan', replyText: 'rela sand', now: T0 });
  c.teach({ input: 'rela ask', replyText: 'Which one for rela: rela gold, or rela sand?', now: T0 });
  const frames = c.language.inquirySummary().frames;
  assert.equal(frames.length, 1);
  assert.equal(frames[0].template, 'Which one for {input}: {option1}, or {option2}?');
  const q = c.language.inquiryCandidate('tova', [{ text: 'tova high', final: 4 }, { text: 'tova low', final: 3.8 }], { confidence: 0.2 });
  assert.equal(q.asked, true);
  assert.equal(q.question, 'Which one for tova: tova high, or tova low?');
  assert.equal(q.optionCount, 2);
  // The frame template itself contains placeholders, not the held-out option words.
  assert.equal(b.language.inquiryFrames[0].template.includes('milo'), false);
  assert.equal(b.language.inquiryFrames[0].template.includes('nova'), false);
});

test('inquiry outcomes persist across save round trips and malformed inquiry state is rejected', () => {
  const b = fixture();
  const x = fresh(b);
  x.respond('milo', { seed: 1, now: T0 });
  x.respond('north', { seed: 1, now: T0 });
  x.respond('milo', { seed: 1, now: T0 }); // second question remains pending
  const before = x.inquirySummary();
  const stateBefore = JSON.stringify(x._inquirySnapshot());
  const snap = clone(x.snapshot());
  const restored = Brain.fromSave(clone(snap));
  assert.equal(JSON.stringify(restored._inquirySnapshot()), stateBefore);
  const after = restored.inquirySummary();
  assert.deepEqual(after, before);
  assert.equal(after.totals.asked, 2);
  assert.equal(after.totals.resolved, 1);
  assert.ok(after.pending);
  // Pending question resolves after restoring the save.
  const ans = restored.respond('south', { seed: 1, now: T1 });
  assert.equal(ans.subtype, 'inquiry-resolution');
  assert.equal(ans.text, 'milo walks south');
  assert.equal(restored.inquirySummary().totals.resolved, 2);
  assert.equal(restored.inquirySummary().pending, null);
  const empty = fresh(b);
  assert.equal(empty.respond('kavo path', { seed: 1, now: T0 }).inquiryOutcome, null);
  const bad = clone(snap);
  bad.inquiry.outcomes[Object.keys(bad.inquiry.outcomes)[0]].asked = -1;
  assert.throws(() => Brain.fromSave(bad), /Inquiry state is invalid/);
  const bad2 = clone(snap);
  bad2.inquiry.totalAsked = 1.5;
  assert.throws(() => Brain.fromSave(bad2), /Inquiry state is invalid/);
  const bad3 = clone(snap);
  bad3.inquiry.outcomes = [];
  assert.throws(() => Brain.fromSave(bad3), /Inquiry state is invalid/);
});

test('ablation: disabling information seeking under matched seeds suppresses questions', () => {
  const b = fixture();
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('informationSeeking', false);
  let onQuestions = 0, offQuestions = 0, onDirect = 0, offDirect = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const onRun = fresh(b).respond('milo', { seed, now: T0 });
    const offRun = fresh(off).respond('milo', { seed, now: T0 });
    if (onRun.subtype === 'inquiry') onQuestions++; else onDirect++;
    if (offRun.subtype === 'inquiry') offQuestions++; else offDirect++;
    assert.equal(offRun.inquiry, null);
    assert.equal(offRun.inquiryOutcome, null);
    assert.ok(onRun.text !== offRun.text || onRun.subtype === offRun.subtype || onRun.subtype === 'inquiry');
  }
  assert.equal(onQuestions, 8, 'learned inquiry asks on every matched seed');
  assert.equal(offQuestions, 0, 'disabled feature never asks');
  assert.equal(offDirect, 8);
  assert.equal(onDirect, 0);
  assert.equal(fresh(off).inquirySummary().totals.asked, 0);
  // Asking is not isolated: with the feature on, the question is the actual reply and updates state.
  const live = fresh(b);
  const q = live.respond('milo', { seed: 4, now: T0 });
  assert.equal(q.subtype, 'inquiry');
  assert.equal(live.inquirySummary().totals.asked, 1);
  assert.ok(live.inquirySummary().pending);
  // Disabled baseline stays at matched candidate answer without touching the inquiry counter.
  const offLive = fresh(off);
  const a = offLive.respond('milo', { seed: 4, now: T0 });
  assert.notEqual(a.subtype, 'inquiry');
  assert.equal(offLive.inquirySummary().totals.asked, 0);
  assert.equal(offLive.inquirySummary().pending, null);
});

test('adversarial and honest-limit checks: asking requires learned evidence and stays bounded', () => {
  const b = fixture();
  // Learned frame does not force asking on unrelated or unambiguous inputs.
  for (const prompt of ['kavo path', 'lumo clue', 'unseen zzz']) {
    const r = fresh(b).respond(prompt, { seed: 3, now: T0 });
    assert.notEqual(r.subtype, 'inquiry', 'no question for ' + prompt);
  }
  // A misleading clarification doc with only one embedded learned variant creates no frame.
  const m = new Brain({ seed: 31 });
  m.teach({ input: 'dela one', replyText: 'dela north', now: T0 });
  m.teach({ input: 'dela ask', replyText: 'Do you mean dela north?', now: T0 });
  assert.equal(m.language.inquirySummary().frameCount, 0);
  assert.equal(m.language.inquiryCandidate('dela', [{ text: 'dela north', final: 3 }, { text: 'dela south', final: 2.9 }], { confidence: 0.1 }).reason, 'no-learned-inquiry-frame');
  // No pending inquiry: user choice text does not fabricate an outcome.
  const clean = fresh(b);
  const normal = clean.respond('kavo path', { seed: 1, now: T0 });
  assert.equal(normal.inquiryOutcome, null);
  assert.equal(clean.inquirySummary().totals.asked, 0);
  // Only learned candidates are offered; every option exists in the learned candidate set.
  const x = fresh(b);
  const q = x.respond('milo', { seed: 1, now: T0 });
  const optionSet = x.lastDiagnostics.inquiry.optionTexts;
  assert.equal(optionSet.length, 2);
  for (const opt of optionSet) assert.ok(x.lastDiagnostics.candidates.some(c => c.text === opt), 'offered learned option is a real candidate: ' + opt);
  // Helpfulness and expected information gain are bounded and never overconfident.
  assert.ok(q.inquiry.helpfulness >= 0 && q.inquiry.helpfulness <= 1);
  assert.ok(q.inquiry.expectedInfoGain >= 0 && q.inquiry.expectedInfoGain <= 1);
  // Per-frame bounded outcomes survive many ignored/resolved cycles.
  for (let i = 0; i < 12; i++) {
    x.respond('milo', { seed: 1, now: T0 });
    x.respond('north', { seed: 1, now: T1 });
  }
  const s = x.inquirySummary();
  assert.ok(s.outcomes.length <= 32);
  assert.ok(s.outcomes.every(o => o.asked >= o.resolved + o.ignored));
  assert.ok(s.frames.length <= 16);
});
