// Owner-facing changelog: one data file, newest first, real dates, short plain
// lines, a single clear rule for adding entries, and an unread dot that clears
// when the owner opens the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CHANGELOG, CHANGELOG_STORAGE_KEY, latestChangelogId, isChangelogUnread,
  readSeenChangelogId, markChangelogSeen, formatChangelogDate
} from '../src/changelog.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const uiSource = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const changelogSource = readFileSync(new URL('../src/changelog.js', import.meta.url), 'utf8');
const progress = readFileSync(new URL('../docs/PROGRESS.md', import.meta.url), 'utf8');

test('visible changelog entries are newest first, dated, plain and non-empty', () => {
  assert.ok(Array.isArray(CHANGELOG) && CHANGELOG.length >= 10, 'changelog has real entries');
  const ids = new Set();
  let previousDate = null;
  for (const [index, entry] of CHANGELOG.entries()) {
    const where = 'entry ' + index + ' (' + (entry.id || 'no id') + ')';
    assert.ok(entry.id && !ids.has(entry.id), where + ' has a unique id');
    ids.add(entry.id);
    assert.match(String(entry.date || ''), /^\d{4}-\d{2}-\d{2}$/, where + ' has a real date');
    const date = new Date(entry.date + 'T00:00:00Z');
    assert.ok(!Number.isNaN(date.getTime()), where + ' date parses');
    if (previousDate !== null) {
      assert.ok(entry.date <= previousDate, where + ' is not newer than the entry before it; list is unsorted');
    }
    previousDate = entry.date;
    assert.ok(entry.title && entry.title.trim() === entry.title && entry.title.length > 2, where + ' has a short title');
    assert.ok(Array.isArray(entry.lines) && entry.lines.length >= 1 && entry.lines.length <= 2, where + ' has one or two short lines');
    for (const line of entry.lines) {
      assert.equal(typeof line, 'string', where + ' line is text');
      assert.ok(line.trim().length > 0, where + ' has an empty line');
      assert.equal(line, line.trim(), where + ' line has no trailing spaces');
      assert.ok(line.length <= 140, where + ' line is short');
    }
    const visible = [entry.title, ...entry.lines].join(' ');
    assert.doesNotMatch(visible, /\b[0-9a-f]{7,40}\b/i, where + ' has no commit hash in visible text');
  }
  const allText = CHANGELOG.map(entry => [entry.title, ...entry.lines].join(' ')).join(' ').toLowerCase();
  for (const topic of [
    ['first build', /first .*build/], ['chemistry helper', /chemistry/], ['account sync', /account sync/],
    ['features panel', /features panel/], ['negation', /"not"/], ['past tense', /past/],
    ['comparison', /compare/], ['category groups', /groups/], ['quantity amounts', /amounts|units/],
    ['conversational chat', /normal chat/], ['layered replies', /more than one learned reply/],
    ['single reply fix', /slash/]
  ]) {
    assert.match(allText, topic[1], 'changelog mentions ' + topic[0]);
  }
});

test('adding to the changelog has one documented rule in the data file and progress doc', () => {
  assert.match(changelogSource, /Every new piece must add a new entry at the TOP of CHANGELOG/, 'data file states the rule');
  assert.match(progress, /Every new piece must add a new entry at the top of `src\/changelog\.js`/, 'PROGRESS states the rule');
  assert.match(changelogSource, /commit hashes/i, 'rule warns about visible commit hashes');
});

test('unread dot appears for unseen entries and clears when the changelog is opened', () => {
  const latest = latestChangelogId();
  assert.equal(latest, CHANGELOG[0].id);
  assert.equal(isChangelogUnread(''), true, 'fresh browser sees the dot');
  assert.equal(isChangelogUnread(CHANGELOG[1].id), true, 'an older seen id still shows the dot');
  assert.equal(isChangelogUnread(latest), false, 'latest seen id clears the dot');

  const store = new Map();
  const backend = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) };
  assert.equal(readSeenChangelogId(backend), '');
  markChangelogSeen(backend);
  assert.equal(store.get(CHANGELOG_STORAGE_KEY), latest);
  assert.equal(isChangelogUnread(readSeenChangelogId(backend)), false);
  const broken = { getItem() { throw new Error('disabled'); }, setItem() { throw new Error('disabled'); } };
  assert.equal(readSeenChangelogId(broken), '');
  assert.doesNotThrow(() => markChangelogSeen(broken));
  assert.equal(formatChangelogDate('2026-12-20'), '20 Dec 2026');
});

test('UI opens the changelog from Settings, renders the data file and controls both dots', () => {
  assert.ok(html.includes('id="settingsButton"'));
  assert.ok(html.includes('id="changelogOpen"'));
  assert.ok(html.includes('id="changelogDialog"'));
  assert.ok(html.includes('id="changelogList"'));
  assert.ok(html.includes('id="settingsUnreadDot"'));
  assert.ok(html.includes('id="changelogOpenDot"'));
  assert.match(uiSource, /import \{ CHANGELOG, formatChangelogDate, isChangelogUnread, readSeenChangelogId, markChangelogSeen \} from '\.\/changelog\.js'/);
  assert.match(uiSource, /\$\('changelogOpen'\)\.addEventListener\('click', openChangelog\)/);
  assert.match(uiSource, /function openChangelog\(\)[\s\S]{0,300}markChangelogSeen\(storage\.backend\)[\s\S]{0,160}showModal\(\)/);
  assert.match(uiSource, /function openChangelog\(\)[\s\S]{0,260}settingsDialog'\)\.close\(\)/, 'opens over Settings without stacking dialogs');
  assert.match(uiSource, /function renderChangelog\(\)[\s\S]{0,500}for \(const entry of CHANGELOG\)/);
  assert.match(uiSource, /function updateChangelogDot\(\)[\s\S]{0,240}settingsUnreadDot[\s\S]{0,120}changelogOpenDot/);
  assert.match(uiSource, /updateChangelogDot\(\);/, 'dot state is refreshed on boot and open');
  assert.match(css, /\.changelog-sheet\{width:min\(calc\(100vw - 16px\),560px\)\}/, 'changelog sheet is phone-sized');
  assert.match(css, /\.changelog-entry\{[^}]*overflow-wrap:anywhere/, 'entries wrap on small screens');
});
