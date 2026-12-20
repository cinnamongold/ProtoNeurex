// Owner-facing icon contract: inline SVG only, every referenced icon exists,
// no cryptic glyph controls remain, icon-only buttons have accessible names and
// tooltips, and touch targets stay at least 40px.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const uiSource = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
const panelSource = readFileSync(new URL('../src/feature-panel.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

const symbols = new Set([...html.matchAll(/<symbol id="i-([a-z-]+)"/g)].map(m => m[1]));
const htmlUses = [...html.matchAll(/<use href="#i-([a-z-]+)"/g)].map(m => m[1]);
const jsUses = [...(uiSource + '\n' + panelSource).matchAll(/iconMarkup\('([a-z-]+)'/g)].map(m => m[1]);

test('every inline SVG icon reference resolves to a symbol in the page shell', () => {
  assert.ok(symbols.size >= 15, 'the page defines a clear icon set');
  for (const name of [...htmlUses, ...jsUses]) {
    assert.ok(symbols.has(name), 'missing symbol for icon: ' + name);
  }
  for (const required of [
    'account', 'map', 'memory', 'features', 'settings', 'news', 'plus', 'send', 'close',
    'chevron-left', 'chevron-right', 'zoom-in', 'zoom-out', 'layers', 'check', 'x', 'reset'
  ]) {
    assert.ok(symbols.has(required), 'missing required icon: ' + required);
  }
  assert.ok(!/<script[^>]*src=["']https?:/i.test(html), 'no remote icon or script source');
});

test('cryptic glyph controls are gone and icon controls have names and tooltips', () => {
  for (const glyph of ['◌', '◉', '▤', '▦', '⚙', '×', '‹', '›', '↑', '−']) {
    assert.ok(!html.includes(glyph), 'index.html still has old glyph ' + glyph);
    if (glyph === '×') continue; // diagnostic multiplication text is not a button glyph
    assert.ok(!uiSource.includes(glyph), 'ui.js still has old glyph ' + glyph);
    assert.ok(!panelSource.includes(glyph), 'feature-panel.js still has old glyph ' + glyph);
  }
  const buttonPattern = /<button\b([^>]*)>([\s\S]*?)<\/button>/g;
  for (const match of html.matchAll(buttonPattern)) {
    const attrs = match[1];
    const body = match[2];
    const id = (attrs.match(/\bid="([^"]+)"/) || [])[1] || '(no id)';
    const visibleText = body.replace(/<[^>]*>/g, '').replace(/&[a-z]+;/gi, ' ').trim();
    const hasVisibleText = /[A-Za-z]/.test(visibleText);
    const iconOnly = body.includes('<use href="#i-') && !hasVisibleText;
    if (iconOnly) {
      assert.match(attrs, /aria-label="[^"]+"/, id + ' icon-only button needs an accessible name');
      assert.match(attrs, /title="[^"]+"/, id + ' icon-only button needs a plain tooltip');
    }
    if (body.includes('<use href="#i-')) {
      assert.match(body, /<svg[^>]*aria-hidden="true"/, id + ' decorative SVG must be hidden from screen readers');
    }
  }
  for (const id of ['accountButton', 'mapButton', 'memoryButton', 'featuresButton', 'settingsButton', 'moreButton', 'send', 'zoomOut', 'zoomIn', 'prevCell', 'nextCell', 'changelogOpen']) {
    const match = html.match(new RegExp('<button\\b[^>]*\\bid="' + id + '"[^>]*>'));
    assert.ok(match, 'missing button #' + id);
    assert.match(match[0], /aria-label="[^"]+"/, id + ' has an accessible name');
    assert.match(match[0], /title="[^"]+"/, id + ' has a tooltip');
  }
  assert.match(uiSource, /btn\.title = 'Show ' \+ layers\.length \+ ' reply layers for this message'/, 'Layers button has a plain tooltip');
  assert.match(panelSource, /row\.button\.title = value \? 'Turn ' \+ row\.item\.name \+ ' off' : 'Turn ' \+ row\.item\.name \+ ' on'/, 'Feature switches have plain tooltips');
});

test('icons follow the theme and keep 40px touch targets on phone layouts', () => {
  assert.match(css, /\.icon\{[^}]*width:20px;height:20px[^}]*stroke:currentColor/, 'icons use currentColor so dark and light themes follow');
  assert.match(css, /\.icon\{[^}]*stroke-linecap:round;stroke-linejoin:round/, 'icons have crisp rounded strokes');
  assert.match(css, /\.round\{[^}]*width:40px;height:40px;min-height:40px/, 'round buttons stay 40px');
  assert.match(css, /\.send\{[^}]*width:40px;height:40px;min-width:40px;min-height:40px/, 'send button stays 40px');
  assert.match(css, /\.close-btn\{[^}]*min-height:40px;min-width:40px/, 'dialog close buttons stay 40px');
  assert.match(css, /\.map-controls button\{[^}]*min-height:40px;min-width:40px/, 'map controls stay 40px');
  assert.match(css, /\.layer-open\{[^}]*min-height:40px/, 'Layers button stays 40px');
  assert.match(css, /\.feature-switch\{[^}]*min-height:40px;min-width:68px/, 'panel row switches stay 40px');
  assert.ok(!css.includes('.feature-switch::before'), 'bare circle on feature switches is gone');
  assert.match(css, /\.bar-btn \.btn-label\{display:none/, 'phone header stays icon-only to avoid overflow');
  assert.match(css, /@media\(min-width:760px\)\{[\s\S]{0,200}\.bar-btn \.btn-label\{display:inline\}/, 'wider header shows short labels');
  assert.match(css, /html,body\{[^}]*max-width:100%[^}]*overflow-x:clip/, 'page cannot scroll sideways');
});
