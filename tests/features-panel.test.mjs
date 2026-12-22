// Owner-facing Features panel: catalog coverage, real flag wiring, live
// readouts, persistence and reset behaviour.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Brain } from '../src/brain.js';
import { FEATURE_KEYS } from '../src/features.js';
import { FEATURE_GROUPS, FEATURE_PANEL_ITEMS, featureReadout } from '../src/feature-catalog.js';
import { createFeaturePanel, featurePanelCountText } from '../src/feature-panel.js';
import { BrainStorage, MemoryBackend, exportBackup, importBackup } from '../src/persistence.js';

class FakeElement {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attrs = {};
    this.listeners = {};
    this.dataset = {};
    this.className = '';
    this.id = '';
    this.type = '';
    this._text = '';
  }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
  setAttribute(name, value) {
    const v = String(value);
    this.attrs[name] = v;
    if (name === 'id') this.id = v;
  }
  getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null; }
  addEventListener(type, handler) { (this.listeners[type] ||= []).push(handler); }
  click() { for (const handler of this.listeners.click || []) handler({ target: this, currentTarget: this }); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = [...nodes]; }
  findAll(predicate, out = []) {
    if (predicate(this)) out.push(this);
    for (const child of this.children) child.findAll(predicate, out);
    return out;
  }
}

function fakeDocument() {
  return { createElement: tag => new FakeElement(tag) };
}

function makePanel(brain, onChange = null) {
  const document = fakeDocument();
  const host = document.createElement('div');
  const countEl = document.createElement('p');
  const resetButton = document.createElement('button');
  const panel = createFeaturePanel({ document, host, brain, countEl, resetButton, onChange });
  return { panel, host, countEl, resetButton, document };
}

test('feature panel catalog covers every runtime flag exactly once in nine groups', () => {
  assert.equal(FEATURE_KEYS.length, 59);
  assert.deepEqual(
    FEATURE_PANEL_ITEMS.map(item => item.key).sort(),
    [...FEATURE_KEYS].sort(),
    'every flag in FEATURE_KEYS must appear in the panel catalog exactly once; a new flag needs a row'
  );
  assert.equal(new Set(FEATURE_PANEL_ITEMS.map(item => item.key)).size, FEATURE_KEYS.length);
  assert.deepEqual(FEATURE_GROUPS.map(group => group.title), [
    'Representation and senses', 'Relations and composition', 'Evidence and belief',
    'Memory', 'Uncertainty and goals', 'Self-learning and control', 'Language honesty', 'Reasoning', 'Chemistry'
  ]);
  const honesty = FEATURE_GROUPS.find(group => group.id === 'language-honesty');
  assert.deepEqual(honesty.items.map(item => item.key), ['negativepolarity', 'conversationallearning', 'layeredreplies', 'timefacts', 'followupquestions', 'whyanswers', 'selfcheck']);
  const reasoning = FEATURE_GROUPS.find(group => group.id === 'reasoning');
  assert.deepEqual(reasoning.items.map(item => item.key), ['transitivecomparison', 'categoryinference', 'quantityreasoning', 'percentreasoning', 'quantifierreasoning', 'estimatereasoning']);
  for (const group of FEATURE_GROUPS) assert.ok(group.items.length > 0, group.title + ' has rows');
  for (const item of FEATURE_PANEL_ITEMS) {
    assert.ok(item.number, item.key + ' has a number');
    assert.ok(item.name && item.name.length > 2, item.key + ' has a short name');
    assert.ok(item.description && /[.!?]$/.test(item.description), item.key + ' has a plain sentence');
  }

  const brain = new Brain();
  const { panel, host } = makePanel(brain);
  assert.equal(panel.rows.size, FEATURE_KEYS.length);
  const switches = host.findAll(el => el.getAttribute('role') === 'switch');
  assert.equal(switches.length, FEATURE_KEYS.length, 'one switch per catalog item');
  const renderedKeys = switches.map(el => el.id.replace(/^feature-switch-/, '')).sort();
  assert.deepEqual(renderedKeys, [...FEATURE_KEYS].sort());
  for (const key of FEATURE_KEYS) {
    assert.equal(switches.filter(el => el.id === 'feature-switch-' + key).length, 1, key + ' appears once');
  }
});

test('every switch reads and writes the real brain flag and has an accessible label', () => {
  const brain = new Brain();
  const { panel, host } = makePanel(brain, () => {});
  const namesById = new Map(host.findAll(el => el.id.startsWith('feature-name-')).map(el => [el.id, el.textContent]));
  for (const item of FEATURE_PANEL_ITEMS) {
    const row = panel.rows.get(item.key);
    assert.ok(row, item.key + ' has a row');
    assert.equal(row.button.getAttribute('role'), 'switch');
    const startsOn = item.key !== 'dreamsInSeparateMenu';
    assert.equal(row.button.getAttribute('aria-checked'), String(startsOn), item.key + ' starts ' + (startsOn ? 'on' : 'off'));
    assert.equal(row.button.getAttribute('aria-labelledby'), 'feature-name-' + item.key);
    assert.equal(namesById.get('feature-name-' + item.key), item.name);
    assert.match(row.button.getAttribute('aria-describedby'), new RegExp('feature-desc-' + item.key));
    assert.match(row.button.getAttribute('aria-describedby'), new RegExp('feature-readout-' + item.key));

    const startsOn2 = item.key !== 'dreamsInSeparateMenu';
    row.button.click();
    assert.equal(brain.settings.features[item.key], !startsOn2, item.key + ' switch writes ' + (!startsOn2) + ' to the brain');
    assert.equal(brain.language.features[item.key], !startsOn2, item.key + ' switch reaches the language model');
    assert.equal(row.button.getAttribute('aria-checked'), String(!startsOn2), item.key + ' switch shows ' + (!startsOn2));
    assert.equal(row.readout.textContent, featureReadout(brain, item.key));

    row.button.click();
    assert.equal(brain.settings.features[item.key], startsOn2, item.key + ' switch writes ' + startsOn2 + ' to the brain');
    assert.equal(brain.language.features[item.key], startsOn2);
    assert.equal(row.button.getAttribute('aria-checked'), String(startsOn2));
  }
});

test('flipping every switch changes a live brain value and survives save, reload and backup import', () => {
  for (const key of FEATURE_KEYS) {
    const brain = new Brain();
    if (key === 'dreamsInSeparateMenu') brain.setFeature(key, true);
    const backend = new MemoryBackend();
    const storage = new BrainStorage(backend);
    const { panel } = makePanel(brain, () => storage.save(brain.snapshot()));
    const row = panel.rows.get(key);
    const onReadout = row.readout.textContent;
    const onStatsFlag = brain.stats().features[key];
    assert.equal(onReadout, featureReadout(brain, key));
    assert.equal(onStatsFlag, true);

    row.button.click();
    const offReadout = row.readout.textContent;
    assert.notEqual(offReadout, onReadout, key + ' readout must change when the switch flips');
    assert.equal(offReadout, featureReadout(brain, key), key + ' readout comes from the brain');
    assert.equal(brain.stats().features[key], false, key + ' stats read the real flag');
    assert.equal(row.readout.textContent, offReadout);

    const loaded = storage.load();
    assert.equal(loaded.ok, true);
    const reloaded = Brain.fromSave(loaded.save);
    assert.equal(reloaded.settings.features[key], false, key + ' survives save and reload');
    assert.equal(featureReadout(reloaded, key), offReadout, key + ' reloaded readout stays real');

    const exported = exportBackup(brain.snapshot());
    const imported = importBackup(exported);
    const restoredFromBackup = Brain.fromSave(imported.save);
    assert.equal(restoredFromBackup.settings.features[key], false, key + ' survives export and import');
    assert.equal(featureReadout(restoredFromBackup, key), offReadout);
  }
});

test('reset all turns every flag back on and updates the count and switches', () => {
  const brain = new Brain();
  const { panel, countEl, resetButton } = makePanel(brain);
  assert.equal(countEl.textContent, '58 of 59 on');
  assert.equal(featurePanelCountText(brain), '58 of 59 on');

  panel.rows.get('neurochemistry').button.click();
  panel.rows.get('workingMemory').button.click();
  panel.rows.get('typedRelations').button.click();
  assert.equal(countEl.textContent, '55 of 59 on');

  const allOff = {};
  for (const key of FEATURE_KEYS) allOff[key] = false;
  brain.setSetting('features', allOff);
  panel.paint();
  assert.equal(countEl.textContent, '0 of 59 on');

  resetButton.click();
  for (const key of FEATURE_KEYS) {
    assert.equal(brain.settings.features[key], true, key + ' reset to on');
    assert.equal(panel.rows.get(key).button.getAttribute('aria-checked'), 'true', key + ' switch shows on');
  }
  assert.equal(countEl.textContent, '59 of 59 on');
  assert.equal(featurePanelCountText(brain), '59 of 59 on');
});

test('Features panel is wired from the header without stacking on Settings and keeps 40px switches', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const uiSource = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const buttonAt = html.indexOf('id="featuresButton"');
  const settingsAt = html.indexOf('id="settingsButton"');
  assert.ok(buttonAt > 0 && settingsAt > buttonAt, 'Features button sits beside Settings in the header');
  assert.ok(html.includes('id="featuresDialog"'));
  assert.ok(html.includes('id="featuresList"'));
  assert.ok(html.includes('id="featuresReset"'));
  assert.ok(html.includes('id="featuresCount"'));
  assert.match(uiSource, /import \{ createFeaturePanel \} from '\.\/feature-panel\.js'/, 'UI uses the panel builder');
  assert.match(uiSource, /\$\('featuresButton'\)\.addEventListener\('click', openFeatures\)/);
  assert.match(uiSource, /featuresDialog'\)\.showModal\(\)/, 'opens the Features dialog');
  assert.doesNotMatch(uiSource, /settingsDialog'\)\.open[\s\S]{0,80}featuresDialog'\)\.showModal\(\)/, 'must not stack on Settings');
  assert.match(uiSource, /ev\.target !== dialog[\s\S]{0,200}ev\.clientX < rect\.left/, 'backdrop click closes the Features dialog');
  assert.match(uiSource, /data-close/, 'X button uses the shared close handler');
  assert.match(css, /\.feature-switch\{[^}]*min-height:40px/, 'switches keep a 40px touch target');
  assert.match(css, /\.feature-row\{[^}]*grid-template-columns:minmax\(0,1fr\) auto/, 'rows wrap inside the viewport');
  assert.match(css, /overflow-y:auto/, 'panel content scrolls vertically');
});
