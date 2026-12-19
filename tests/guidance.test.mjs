import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGuidance, guidanceLineMask, classifyLine } from '../src/guidance.js';
import { Brain } from '../src/brain.js';
import { buildCandidates } from '../src/generator.js';

test('guidance lines are parsed out, kept in order, and escaped hashes stay dialogue', () => {
  const raw = [
    'Yes, I can help you plan your day.',
    '   # Give the user several practical activity ideas.',
    'For example, you could visit a donut shop.',
    '# Keep the tone short',
    '\\# This line starts with a literal hash',
    'Hash in the middle # is dialogue.'
  ].join('\n');
  const parsed = parseGuidance(raw);
  assert.equal(parsed.guidance.length, 2);
  assert.equal(parsed.guidance[0].text, 'Give the user several practical activity ideas.');
  assert.equal(parsed.guidance[0].afterDialogueLine, 0);
  assert.equal(parsed.guidance[1].text, 'Keep the tone short');
  assert.equal(parsed.guidance[1].afterDialogueLine, 1);
  assert.equal(parsed.guidanceOnly, false);
  assert.equal(parsed.escaped, 1);
  assert.ok(parsed.dialogue.includes('\n# This line starts with a literal hash'));
  assert.ok(!parsed.dialogue.includes('\\#'));
  assert.ok(parsed.dialogue.includes('Hash in the middle # is dialogue.'));
  assert.ok(!parsed.dialogue.includes('practical activity'));
});

test('line mask drives the live gray highlight', () => {
  const text = 'reply\n  # guidance\n# guidance 2\n\\# literal';
  assert.deepEqual(guidanceLineMask(text), [false, true, true, false]);
  assert.equal(classifyLine('  # x').guidance, true);
  assert.equal(classifyLine('x # y').guidance, false);
  assert.equal(classifyLine(' \\# x').escaped, true);
});

test('guidance-only submission creates no dialogue target', () => {
  const brain = new Brain();
  const res = brain.teach({ input: 'hello', replyText: '# only a note' });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'guidance-only');
  assert.equal(brain.store.size, 0);
  const parsed = parseGuidance('# note only');
  assert.equal(parsed.guidanceOnly, true);
});

test('guidance is stored separately and never retrieved as a reply', () => {
  const brain = new Brain();
  const res = brain.teach({
    input: 'plan my day',
    replyText: 'Try a short walk.\n# secret guidance marker quillwort\nThen rest.'
  });
  assert.equal(res.ok, true);
  assert.equal(res.record.reply, 'Try a short walk.\nThen rest.');
  assert.equal(res.record.reply.includes('quillwort'), false);
  assert.equal(res.record.guidance.length, 1);
  assert.ok(res.record.guidance[0].text.includes('quillwort'));
  const tokensInDialogue = brain.language.docs.flatMap(d => d.replyKeys);
  assert.ok(!tokensInDialogue.includes('quillwort'), 'guidance tokens are not in the dialogue corpus');
  for (let seed = 1; seed <= 25; seed++) {
    const out = buildCandidates({ language: brain.language, tokenizer: brain.tokenizer, neural: brain.neural, inputText: 'plan my day', seed, recentOutputs: [] });
    for (const c of out.candidates) {
      assert.ok(!c.text.includes('quillwort'), 'guidance text leaked into candidate: ' + c.text);
      assert.ok(!c.text.includes('secret guidance'), 'guidance text leaked');
    }
  }
});
