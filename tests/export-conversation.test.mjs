import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';

test('full conversation export contains the whole chat and is not truncated', () => {
  const brain = new Brain({ seed: 1 });
  for (let i = 0; i < 60; i++) {
    brain.respond('hello turn ' + i);
  }
  const report = buildDiagnosticsReport({
    stats: brain.stats(), lastDiagnostics: brain.lastDiagnostics, settings: brain.settings,
    chat: brain.chat, includeChat: true, tokenizer: brain.tokenizer, experiences: brain.store.all()
  });
  const payload = JSON.stringify(report, null, 1);
  assert.ok(payload.length > 6144, 'export passes the old cap');
  const parsed = JSON.parse(payload);
  assert.ok(Array.isArray(parsed.chat), 'chat array present');
  assert.ok(parsed.chat.length > 0, 'chat non-empty');
  assert.ok(payload.includes('hello turn 0'), 'first turn present');
  assert.ok(payload.includes('hello turn 59'), 'last turn present');
});
