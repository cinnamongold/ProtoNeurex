// Behaviors recreated from upstream ProtoNeuronz v0.8.14, re-tested against
// the new brain. Each test names the upstream behavior it covers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { parseSeeds, messageLabel, isCorrectable, buildDiagnosticsReport } from '../src/ui-helpers.js';

test('upstream replies: cold starts show a gap/status, never stock chat', () => {
  const brain = new Brain();
  for (const q of ['hi', 'ok', 'bye', 'oh', 'whats. up', 'are you listening', 'you are stupid']) {
    const turn = brain.respond(q, { seed: 1 });
    assert.equal(turn.kind, 'status', q);
    assert.notEqual(turn.replyKind, 'suggested');
  }
});

test('upstream replies: taught pair plus synonym resolves and survives reload', () => {
  const brain = new Brain();
  brain.respond('teach: hi => open channel', { seed: 1 });
  brain.respond('hello=hi', { seed: 1 });
  const msg = brain.respond('yo=hello', { seed: 1 });
  assert.equal(msg.kind, 'teaching');
  const out = brain.respond('yo', { seed: 6 });
  assert.notEqual(out.kind, 'status');
  assert.ok(brain.lastDiagnostics.candidates.some(c => c.text === 'open channel'), 'synonym reaches the taught example');
  const restored = Brain.fromSave(JSON.parse(JSON.stringify(brain.snapshot())));
  const out2 = restored.respond('yo', { seed: 6 });
  assert.ok(restored.lastDiagnostics.candidates.some(c => c.text === 'open channel'));
  assert.ok(out2.text.length > 0);
});

test('upstream replies: two examples infer a one-word substitution and label it', () => {
  const brain = new Brain();
  brain.respond('teach: welcome ivy => glad to see ivy!', { seed: 1 });
  const gapMsg = brain.respond('welcome neo', { seed: 2 });
  // One example already supports the learned structure in this build.
  assert.ok(brain.lastDiagnostics.candidates.some(c => c.text === 'glad to see neo!'));
  brain.respond('teach: welcome zora => glad to see zora!', { seed: 1 });
  const msg = brain.respond('welcome neo', { seed: 9 });
  assert.equal(msg.text, 'glad to see neo!');
  assert.equal(msg.replyKind, 'analogy');
  assert.match(messageLabel(msg), /structure/);
  assert.ok(gapMsg.text.length > 0);
});

test('upstream corrections: double-tap flow keeps old reply and updates the display', () => {
  const brain = new Brain();
  brain.teach({ input: 'light', replyText: 'turn left' });
  const msg = brain.respond('light', { seed: 3 });
  assert.equal(isCorrectable(msg), true);
  // The modal prefill is the displayed reply; cancel is a no-op.
  const prefill = brain.store.get(msg.experienceId).reply;
  assert.equal(prefill, 'turn left');
  const fixed = brain.fixAnswer({ messageId: msg.id, text: 'turn right' });
  assert.equal(fixed.ok, true);
  assert.equal(msg.text, 'turn right');
  assert.equal(msg.originalText, 'turn left');
  const rec = brain.store.get(msg.experienceId);
  assert.equal(rec.originalReply, 'turn left');
  assert.equal(rec.revisions[0].reply, 'turn left');
  assert.equal(rec.revisions.at(-1).reply, 'turn right');
  assert.equal(isCorrectable({ role: 'brain', kind: 'status' }), false);
  assert.equal(isCorrectable({ role: 'brain', kind: 'tool' }), false);
});

test('upstream seeds editor: blocks, follow-up context and arrows parse', () => {
  const { rows, errors } = parseSeeds([
    'pavo => ober, domi?',
    '',
    'pavo => hera, luna?',
    'follow → answer',
    '# keep it short',
    'another → line'
  ].join('\n'));
  assert.equal(errors.length, 0);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].context, '');
  assert.equal(rows[1].context, '');
  assert.equal(rows[2].input, 'follow');
  assert.equal(rows[2].context, 'pavo');
  assert.equal(rows[3].input, 'another');
  assert.equal(rows[3].context, 'follow');
  assert.ok(rows[2].replyText.includes('# keep it short'));
  const brain = new Brain();
  for (const r of rows) brain.teach({ input: r.input, replyText: r.replyText, context: r.context, source: 'seed' });
  const out = brain.respond('pavo', { seed: 77 });
  assert.notEqual(out.kind, 'status');
  const labels = brain.lastDiagnostics.candidates.map(c => c.text);
  assert.ok(labels.some(t => t.includes('ober') || t.includes('hera')), 'seeded text is in learned candidates');
});

test('upstream seeds export/import: backup contains seeds, corrections and guidance separately', () => {
  const brain = new Brain();
  brain.teach({ input: 'pavo', replyText: 'ober domi\n# guidance here' });
  const msg = brain.respond('pavo', { seed: 1 });
  brain.fixAnswer({ messageId: msg.id, text: 'hera luna\n# new guidance' });
  const save = JSON.parse(brain.toBackupJSON());
  const rec = save.experiences.records[0];
  assert.equal(rec.reply, 'hera luna');
  assert.equal(rec.originalReply, rec.revisions[0].reply);
  assert.equal(rec.guidance[0].text, 'new guidance');
  assert.ok(!rec.reply.includes('#'));
  const restored = Brain.fromSave(save);
  assert.equal(restored.store.all()[0].guidance[0].text, 'new guidance');
});

test('upstream memory browser and diagnostics helpers include real computation only', () => {
  const brain = new Brain();
  brain.teach({ input: 'pavo', replyText: 'ober domi' });
  brain.respond('pavo', { seed: 5 });
  const report = buildDiagnosticsReport({
    stats: brain.stats(), lastDiagnostics: brain.lastDiagnostics, settings: brain.settings,
    chat: brain.chat, includeChat: false, tokenizer: brain.tokenizer, experiences: brain.store.all()
  });
  assert.equal(report.format, 'PNZNextDiagnostics');
  assert.equal(JSON.stringify(report).includes('ober domi'), false, 'redacted export excludes conversation text');
  assert.ok(report.lastTurn.candidates.length > 0, 'candidate scores are real');
  assert.ok(report.lastTurn.candidates[0].final > 0);
  const full = buildDiagnosticsReport({
    stats: brain.stats(), lastDiagnostics: brain.lastDiagnostics, settings: brain.settings,
    chat: brain.chat, includeChat: true, tokenizer: brain.tokenizer, experiences: brain.store.all()
  });
  assert.equal(JSON.stringify(full).includes('ober domi'), true);
});

test('upstream neural readout: saved / restored brain keeps neural state and token vocab', () => {
  const brain = new Brain();
  brain.teach({ input: 'glorp', replyText: 'glorp shines' });
  const snap = brain.snapshot();
  assert.ok(snap.neural.n >= 160);
  assert.ok(snap.neural.readout.length > 0);
  const restored = Brain.fromSave(JSON.parse(JSON.stringify(snap)));
  assert.deepEqual(restored.neural.snapshot().weights, snap.neural.weights);
  assert.deepEqual(restored.neural.snapshot().readout, snap.neural.readout);
});
