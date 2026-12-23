import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

test('phase 55: "doctor office" never comes back as a question built from the user words', () => {
  const brain = new Brain({ seed: 1 });
  const msg = brain.respond('doctor office');
  const text = String(msg?.text || '');
  // Must not echo the user's words as a question.
  assert.notEqual(text.toLowerCase(), 'office?');
  assert.notEqual(text.toLowerCase(), 'doctor?');
  assert.ok(!/^office\??$/i.test(text.trim()), 'echoed "office?"');
  // Either a short non-repeating question, a connection, or the unknown message.
  const isUnknown = text === SYSTEM_NOTICE_TEXT;
  const isEcho = text.toLowerCase().split(/\s+/).every(w => 'doctor office'.includes(w));
  assert.ok(isUnknown || !isEcho, 'reply echoed the user words: ' + text);
});
