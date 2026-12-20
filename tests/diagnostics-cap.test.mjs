// Diagnostics stay under one hard byte cap, show a visible truncation marker
// with the real size, and do not grow with conversation length.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { buildDiagnosticsReport, capDiagnosticText, serializeDiagnosticsReport, DIAGNOSTICS_BYTE_CAP } from '../src/ui-helpers.js';

const bytes = text => Buffer.byteLength(String(text));

test('diagnostics cap is one small named constant under 8 KB', () => {
  assert.equal(typeof DIAGNOSTICS_BYTE_CAP, 'number');
  assert.ok(DIAGNOSTICS_BYTE_CAP > 0 && DIAGNOSTICS_BYTE_CAP < 8192, 'cap stays well under 8 KB');
});

test('text cap keeps UTF-8 output under the limit and marks the real size', () => {
  for (const raw of ['x'.repeat(DIAGNOSTICS_BYTE_CAP + 500), 'é'.repeat(DIAGNOSTICS_BYTE_CAP)]) {
    const capped = capDiagnosticText(raw);
    assert.ok(bytes(capped) <= DIAGNOSTICS_BYTE_CAP, 'capped text fits the cap');
    assert.ok(capped.length < raw.length, 'long text is really cut');
    assert.match(capped, /\[truncated: shown \d+ of \d+ bytes, cap \d+\]/);
    assert.ok(capped.includes('of ' + bytes(raw) + ' bytes'), 'marker shows the real original size');
    assert.ok(capped.includes('cap ' + DIAGNOSTICS_BYTE_CAP), 'marker shows the cap');
  }
  const short = 'short diagnostic';
  assert.equal(capDiagnosticText(short), short, 'short text is unchanged');
});

test('serialized diagnostics stay valid JSON under the cap', () => {
  const small = { format: 'PNZNextDiagnostics', schema: 1, created: '2026-12-20T00:00:00.000Z', stats: { experiences: 0 } };
  assert.equal(serializeDiagnosticsReport(small), JSON.stringify(small, null, 1), 'small report is unchanged');
  const big = buildDiagnosticsReport({
    stats: { blob: 'x'.repeat(DIAGNOSTICS_BYTE_CAP * 2) }, lastDiagnostics: null, settings: {},
    chat: [], includeChat: false, tokenizer: null, experiences: []
  });
  const out = serializeDiagnosticsReport(big);
  assert.ok(bytes(out) <= DIAGNOSTICS_BYTE_CAP, 'serialized report fits the cap');
  const parsed = JSON.parse(out);
  assert.equal(parsed.format, 'PNZNextDiagnostics');
  assert.match(parsed.truncated.marker, /\[truncated: shown \d+ of \d+ bytes, cap \d+\]/);
  assert.ok(parsed.truncated.originalBytes > DIAGNOSTICS_BYTE_CAP);
  assert.ok(parsed.truncated.shownBytes > 0 && parsed.truncated.shownBytes <= bytes(parsed.excerpt));
  assert.equal(parsed.truncated.capBytes, DIAGNOSTICS_BYTE_CAP);
});

test('long conversation keeps diagnostics capped and chat storage bounded', () => {
  const brain = new Brain();
  const prompts = ['hello', 'what color is the moon?', 'one plus one', 'what is a cat'];
  const sizes = [];
  for (let i = 0; i < 160; i++) {
    brain.respond(prompts[i % prompts.length] + ' ' + i);
    if (i === 59 || i === 159) {
      for (const includeChat of [false, true]) {
        const report = buildDiagnosticsReport({
          stats: brain.stats(), lastDiagnostics: brain.lastDiagnostics, settings: brain.settings,
          chat: brain.chat, includeChat, tokenizer: brain.tokenizer, experiences: brain.store.all()
        });
        const out = serializeDiagnosticsReport(report);
        assert.ok(bytes(out) <= DIAGNOSTICS_BYTE_CAP, 'diagnostics bytes stay under cap at turn ' + (i + 1));
        const parsed = JSON.parse(out);
        if (parsed.truncated) {
          assert.ok(parsed.truncated.originalBytes > DIAGNOSTICS_BYTE_CAP);
          assert.match(parsed.truncated.marker, /\[truncated:/);
        }
        sizes.push(bytes(out));
      }
    }
  }
  assert.ok(sizes.every(n => n <= DIAGNOSTICS_BYTE_CAP), 'every measured diagnostics block is capped');
  assert.equal(brain.chat.length, 150, 'stored conversation is capped at 150 messages');
  const snap = brain.snapshot();
  assert.ok(snap.chat.length <= 150, 'saved conversation stays capped');
  assert.ok(brain.unfamiliar.size <= 512, 'unfamiliar observations stay capped');
});
