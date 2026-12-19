// Guards for the anti-hardcoding contract on production code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const srcDir = new URL('../src/', import.meta.url).pathname;
const files = readdirSync(srcDir).filter(f => f.endsWith('.js'));
const source = Object.fromEntries(files.map(f => [f, readFileSync(join(srcDir, f), 'utf8')]));
const all = Object.values(source).join('\n');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('production code has no external model or CDN dependency', () => {
  // Network access and remote URLs are confined to the owner-extra web search
  // adapter (src/web.js). Every other module stays fully offline.
  const nonWeb = Object.entries(source).filter(([f]) => f !== 'web.js').map(([, s]) => s).join('\n');
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource/.test(nonWeb), 'network calls only allowed in src/web.js');
  assert.ok(!/import\s+[^;]*from\s+['"]https?:/i.test(all), 'no remote module imports');
  assert.ok(!/huggingface|jsdelivr|unpkg|openai|anthropic|transformers|smollm/i.test(all + html), 'no external model or CDN reference');
  assert.ok(!/https?:\/\//.test(nonWeb), 'remote URLs only allowed in src/web.js');
  // No committed credentials: web.js reads optional proxy settings only from memory.
  assert.ok(!/\b(?:api[_-]?key|secret|password|token)\b\s*[:=]\s*['"][A-Za-z0-9_\-]{12,}['"]/i.test(all), 'no hardcoded credentials');
  assert.ok(!/Authorization\s*:\s*['"]Bearer\s+[A-Za-z0-9_\-]{8,}/i.test(all), 'no hardcoded bearer token');
});

test('production code has no fixture dialogue, answer tables or keyword-intent maps', () => {
  const forbidden = [
    'glad to see', 'open channel', 'incoming transmission', 'ober domi', 'pavo', 'zorb', 'glorp', 'kravin',
    'quillwort', 'welcome ivy', 'hello there', 'how are you', 'nice to meet you', 'good morning'
  ];
  for (const f of files) {
    for (const word of forbidden) {
      assert.ok(!source[f].toLowerCase().includes(word.toLowerCase()), f + ' contains fixture text: ' + word);
    }
  }
  // No intent tables: a literal map from keywords to labels/intents.
  assert.ok(!/intent|keyword/i.test(all), 'no keyword-to-intent machinery');
  // No canned chat fallback: the only fixed strings are status/error notices.
  assert.ok(!/fallback reply|canned/i.test(all));
});

test('index.html stays a thin shell that loads the real modules', () => {
  assert.ok(html.includes('<script type="module" src="./src/ui.js"></script>'));
  assert.ok(!/<script>[\s\S]{200,}<\/script>/.test(html), 'no embedded dialogue or logic blob in HTML');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'DOM ids are unique');
  for (const id of ['fixDialog', 'teachDialog', 'neuronPanel', 'memoryDialog', 'settingsDialog', 'labDialog', 'fixScope', 'teachEditorHost', 'fixEditorHost', 'webSearchEnabled', 'webProxyUrl', 'webProxyKey', 'webProxySave', 'webSearchLine']) {
    assert.ok(ids.includes(id), 'missing #' + id);
  }
  // The fix modal has explicit Save and Cancel controls.
  assert.ok(html.includes('id="fixSave"') && html.includes('id="fixCancel"'));
  assert.ok(html.includes('Fix this answer'));
  assert.ok(html.includes('Save correction'));
  assert.ok(html.includes('Only after the previous message'));
});
