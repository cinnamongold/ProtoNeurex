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

const SYNC_ORIGIN = 'https://irquggzuwrhxctjpobgf.supabase.co';
const SYNC_FILE = 'sync.js';

function networkScopeIssues({ syncSource = '', otherSources = {}, htmlText = '' }) {
  const issues = [];
  const netPattern = /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource/;
  for (const [file, text] of Object.entries(otherSources)) {
    if (netPattern.test(text)) issues.push('network call in ' + file);
    if (/https?:\/\//.test(text)) issues.push('remote URL in ' + file);
  }
  if (!syncSource) {
    issues.push('missing ' + SYNC_FILE);
  } else {
    if (!/\bfetch\s*\(/.test(syncSource)) issues.push('sync client has no fetch call');
    if (/XMLHttpRequest|WebSocket|EventSource/.test(syncSource)) issues.push('non-fetch network API in ' + SYNC_FILE);
    const urls = [...syncSource.matchAll(/https?:\/\/[^\s'"`)]+/g)].map(m => m[0]);
    for (const value of new Set(urls)) {
      if (value !== SYNC_ORIGIN && !value.startsWith(SYNC_ORIGIN + '/')) {
        issues.push('other host in ' + SYNC_FILE + ': ' + value);
      }
    }
    for (const match of syncSource.matchAll(/\bfetch\s*\(\s*['"`]([^'"`]+)['"`]/g)) {
      if (!match[1].startsWith(SYNC_ORIGIN)) issues.push('literal fetch target in ' + SYNC_FILE + ': ' + match[1]);
    }
  }
  if (/<script[^>]*\bsrc\s*=\s*["']https?:/i.test(htmlText)) issues.push('remote script in index.html');
  if (/<img[^>]*\bsrc\s*=\s*["']https?:/i.test(htmlText)) issues.push('remote image in index.html');
  if (/\b(?:src|href)\s*=\s*["']https?:\/\//i.test(htmlText)) issues.push('remote URL attribute in index.html');
  return issues;
}

test('production code has no external model or network dependency except scoped account sync', () => {
  const otherSources = Object.fromEntries(Object.entries(source).filter(([f]) => f !== SYNC_FILE));
  const issues = networkScopeIssues({ syncSource: source[SYNC_FILE] || '', otherSources, htmlText: html });
  assert.deepEqual(issues, [], issues.join('; '));
  assert.ok((source[SYNC_FILE] || '').includes("SUPABASE_URL = '" + SYNC_ORIGIN + "'"), 'sync points at the project URL');
  assert.ok(!/huggingface|jsdelivr|unpkg|openai|anthropic|transformers|smollm/i.test(all + html), 'no external model or CDN reference');

  // Negative controls: the scope check must still reject every other route.
  assert.ok(networkScopeIssues({ syncSource: 'fetch("https://evil.example/");', otherSources, htmlText: html }).length > 0, 'other host fails');
  assert.ok(networkScopeIssues({ syncSource: source[SYNC_FILE], otherSources: { ...otherSources, 'extra.js': 'fetch("/local")' }, htmlText: html }).length > 0, 'fetch outside sync.js fails');
  assert.ok(networkScopeIssues({ syncSource: source[SYNC_FILE], otherSources, htmlText: html + '<script src="https://evil.example/x.js"></script>' }).length > 0, 'remote script fails');
  assert.ok(networkScopeIssues({ syncSource: source[SYNC_FILE], otherSources, htmlText: html + '<img src="https://evil.example/x.png">' }).length > 0, 'remote image fails');
  assert.ok(networkScopeIssues({ syncSource: 'fetch("https://evil.example/");', otherSources, htmlText: html }).some(x => x.includes('other host')), 'scope reports host');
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
  for (const id of ['fixDialog', 'teachDialog', 'neuronPanel', 'memoryDialog', 'settingsDialog', 'labDialog', 'fixScope', 'teachEditorHost', 'fixEditorHost']) {
    assert.ok(ids.includes(id), 'missing #' + id);
  }
  // The fix modal has explicit Save and Cancel controls.
  assert.ok(html.includes('id="fixSave"') && html.includes('id="fixCancel"'));
  assert.ok(html.includes('Fix this answer'));
  assert.ok(html.includes('Save correction'));
  assert.ok(html.includes('Only after the previous message'));
});
