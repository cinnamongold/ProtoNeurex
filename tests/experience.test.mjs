import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

test('teach dedupes identical examples and counts confirmations', () => {
  const brain = new Brain();
  const a = brain.teach({ input: 'ping', replyText: 'pong' });
  const b = brain.teach({ input: 'ping', replyText: 'pong' });
  assert.equal(a.deduped, false);
  assert.equal(b.deduped, true);
  assert.equal(a.record.id, b.record.id);
  assert.equal(b.record.support, 2);
  assert.equal(brain.language.docs.length, 1);
});

test('correction keeps the original reply, revision lineage and does not double-count', () => {
  const brain = new Brain();
  const taught = brain.teach({ input: 'q', replyText: 'wrong text' });
  const user = brain.respond('q', { seed: 7 });
  const replyIndex = brain.chat.length - 1;
  const priorChat = brain.chat.map(m => ({ ...m }));
  // Cancel is the absence of a call: brain state stays as it is.
  assert.deepEqual(brain.chat, priorChat);
  const fixed = brain.fixAnswer({ messageId: user.id, text: 'right text' });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.changed, true);
  const rec = brain.store.get(taught.record.id);
  assert.equal(rec.originalReply, 'wrong text');
  assert.equal(rec.reply, 'right text');
  assert.equal(rec.support, 1, 'support is not inflated by the displayed answer change');
  assert.ok(rec.revisions.length >= 2);
  assert.equal(rec.revisions[rec.revisions.length - 1].reply, 'right text');
  assert.equal(brain.chat[replyIndex].text, 'right text');
  // Applying the same correction again changes nothing.
  const again = brain.fixAnswer({ messageId: user.id, text: 'right text' });
  assert.equal(again.ok, true);
  assert.equal(again.changed, false);
  assert.equal(rec.revisions.length, 2);
});

test('corrections learn from the new reply and weaken the old one in generation', () => {
  const brain = new Brain();
  brain.teach({ input: 'what now', replyText: 'stale answer' });
  const msg = brain.respond('what now', { seed: 11 });
  brain.fixAnswer({ messageId: msg.id, text: 'fresh answer' });
  const built = brain.respond('what now', { seed: 3 });
  const diag = brain.lastDiagnostics;
  const texts = diag.candidates.map(c => c.text);
  assert.ok(texts.includes('fresh answer'), 'corrected reply is a candidate');
  assert.ok(!brain.language.docs.some(d => d.rec.reply === 'stale answer'), 'old reply left the dialogue corpus');
  assert.ok(brain.store.get(msg.experienceId).revisions.some(r => r.reply === 'stale answer'), 'old reply stays in revision history');
  assert.ok(built.text.length > 0);
});

test('contextual restriction only applies after matching context', () => {
  const brain = new Brain();
  brain.teach({ input: 'tea', replyText: 'warm cup for the evening', context: 'good evening' });
  brain.teach({ input: 'coffee', replyText: 'dark roast cup', context: '' });
  const direct = brain.respond('tea', { seed: 5 });
  const directCands = brain.lastDiagnostics.candidates.map(c => c.text);
  assert.ok(!directCands.includes('warm cup for the evening'), 'scoped reply not used without context');
  assert.ok(direct.text.length > 0, 'brain still explores learned language');
  brain.respond('good evening', { seed: 2 });
  brain.respond('tea', { seed: 5 });
  const scopedCands = brain.lastDiagnostics.candidates.map(c => c.text);
  assert.ok(scopedCands.includes('warm cup for the evening'), 'scoped reply is a candidate after matching context');
});

test('fixAnswer with scope restricts the corrected example to preceding context', () => {
  const brain = new Brain();
  brain.teach({ input: 'start of day', replyText: 'ready' });
  brain.respond('start of day', { seed: 1 });
  const msg = brain.respond('plan', { seed: 2 });
  const fixed = brain.fixAnswer({ messageId: msg.id, text: 'plan the morning first', scopeToPrevious: true });
  assert.equal(fixed.ok, true);
  const rec = fixed.record;
  assert.equal(rec.context.after, 'start of day');
  assert.equal(rec.originalReply, msg.originalText);
});

test('fixing with guidance keeps guidance separate and guidance-only changes nothing', () => {
  const brain = new Brain();
  brain.teach({ input: 'go', replyText: 'first version' });
  const msg = brain.respond('go', { seed: 9 });
  const before = JSON.stringify(brain.snapshot());
  const only = brain.fixAnswer({ messageId: msg.id, text: '# a note only' });
  assert.equal(only.ok, false);
  assert.equal(only.reason, 'guidance-only');
  assert.equal(JSON.stringify(brain.snapshot()), before, 'state is untouched');
  const fixed = brain.fixAnswer({ messageId: msg.id, text: 'second version\n# keep it brief' });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.record.reply, 'second version');
  assert.equal(fixed.record.guidance.length, 1);
  assert.equal(fixed.record.guidance[0].text, 'keep it brief');
});

test('equivalences are stored as learned evidence', () => {
  const brain = new Brain();
  const res = brain.teach({ input: 'hi', replyText: 'open channel' });
  const eq = brain.respond('hello = hi', { seed: 1 });
  assert.equal(eq.kind, 'teaching');
  assert.equal(eq.text, 'hello ↔ hi');
  assert.equal(brain.language.canonKey('hello'), brain.language.canonKey('hi'));
  assert.ok(res.ok);
  const out = brain.respond('hello', { seed: 4 });
  assert.ok(brain.lastDiagnostics.candidates.some(c => c.text === 'open channel'));
  assert.ok(out.text.length > 0);
});
