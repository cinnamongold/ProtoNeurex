// Guards for the no-hardcoded-replies contract and learned reply-kind wording.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import {
  REPLY_KINDS, SYSTEM_NOTICE_TEXT, normalizeReplyKind, teachReplyKind, replyKindWording
} from '../src/conversational.js';
import { Brain } from '../src/brain.js';

const srcDir = new URL('../src/', import.meta.url);
const files = readdirSync(srcDir).filter(f => f.endsWith('.js')).sort();
const source = Object.fromEntries(files.map(f => [f, readFileSync(new URL(f, srcDir), 'utf8')]));
const stripComments = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const code = Object.fromEntries(files.map(f => [f, stripComments(source[f])]));
const all = files.map(f => code[f]).join('\n');

test('production code has no fixed reply sentence frames', () => {
  const banned = [
    'I do not know that yet. Please teach me.',
    'That conflicts with what I know',
    'Teach it again with a correction',
    'I only know the current state',
    'Direct category:',
    'has its own fact',
    'I cannot convert',
    'I cannot compare',
    'I cannot add',
    'The difference is ',
    'The total is ',
    'They are the same:',
    'is equal to ',
    'is more than ',
    'is less than ',
    'It is a tie between ',
    'The biggest is ',
    'The heaviest is ',
    'The lightest is ',
    'Yes, ',
    'No, ',
    'The percentage is ',
    'The percent is ',
    'Percent of ',
    'percent of the total',
    'The new amount is ',
    'The new price is ',
    'went up by ',
    'went down by ',
    'Percent increase is ',
    'Percent decrease is ',
    'That rule does not decide',
    'The rule does not decide',
    'is certainly a ',
    'is certainly an ',
    'It is certain that ',
    'It is possible that ',
    'Yes, it is a ',
    'No, it is not a ',
    'Most of the ',
    'Some of the ',
    'The estimate is ',
    'The bound is ',
    'cannot be exact',
    'approximately equal',
    'roughly between',
    'the exact value is',
    'The range is '
  ];
  for (const phrase of banned) {
    for (const f of files) {
      assert.ok(!code[f].includes(phrase), f + ' contains fixed reply text: ' + phrase);
    }
  }
  // The system notice is the only fixed user-facing gap message.
  assert.ok(all.includes('Double-tap to teach it'));
});

test('reply-kind wording is learned per kind and the same question then uses the owner words', () => {
  assert.deepEqual([...REPLY_KINDS].sort(), ['acknowledge', 'answer', 'clarified', 'conflicts', 'does-not-know', 'explanation', 'feeling', 'greeting', 'refused', 'tense-only', 'unparsed']);
  for (const kind of REPLY_KINDS) assert.equal(normalizeReplyKind(kind), kind);

  const brain = new Brain({ seed: 7 });
  brain.teach({ input: 'the box weighs 5 kg', replyText: 'noted' });
  brain.teach({ input: 'the bottle holds 3 litres', replyText: 'noted' });
  const first = brain.respond('how many litres are in 5 kg?', { seed: 7 });
  assert.equal(first.replyKindCanonical, 'refused');
  assert.equal(first.text, SYSTEM_NOTICE_TEXT);
  assert.equal(first.systemNotice.text, SYSTEM_NOTICE_TEXT);

  const fixed = brain.fixAnswer({ messageId: first.id, text: 'those units do not mix in my notes' });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.replyKind, 'refused');
  assert.equal(replyKindWording(brain.conversationState, 'refused'), 'those units do not mix in my notes');

  const again = brain.respond('how many litres are in 5 kg?', { seed: 7 });
  assert.equal(again.replyKindCanonical, 'refused');
  assert.equal(again.text, 'those units do not mix in my notes');
  assert.equal(again.systemNotice, undefined);

  // A different kind still has no wording and keeps the system notice.
  const unknown = brain.respond('what color is the moon?', { seed: 7 });
  assert.equal(unknown.replyKindCanonical, 'does-not-know');
  assert.equal(unknown.text, SYSTEM_NOTICE_TEXT);
  assert.equal(unknown.systemNotice.kind, 'does-not-know');

  // A fresh kind taught directly uses the learned wording for its next reply.
  assert.equal(teachReplyKind(brain.conversationState, 'conflicts', 'that clashes with my notes').ok, true);
  const conflict = brain.respond('the box weighs 4 kg', { seed: 7 });
  assert.equal(conflict.replyKindCanonical, 'conflicts');
  assert.equal(conflict.text, 'that clashes with my notes');
  assert.equal(conflict.systemNotice, undefined);
});


test('no hardcoded fallback strings reach the user', () => {
  const files = ['brain.js', 'generator.js', 'conversational.js'];
  for (const f of files) {
    const txt = readFileSync(new URL(f, srcDir), 'utf8');
    assert.ok(!txt.includes('No learned language yet'), f + ' contains forbidden string');
    assert.ok(!/what is it/i.test(txt), f + ' contains forbidden string');
  }
});
