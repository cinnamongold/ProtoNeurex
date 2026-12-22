// Regression contracts for hard-to-spot failures found in the phase-16 audit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Brain } from '../src/brain.js';
import { FEATURE_KEYS, FEATURE_DEFAULTS } from '../src/features.js';
import { BrainStorage, MemoryBackend, exportBackup, importBackup, SAVE_FORMAT } from '../src/persistence.js';
import { setLearningMenuOpen, composerSubmission, loadNotice } from '../src/ui-helpers.js';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
const uiSource = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');

test('every feature flag is readable outside its definition, defaults on, and survives reload', () => {
  assert.equal(FEATURE_KEYS.length, 59, '40 features plus negative polarity, transitive comparison, category inference, quantity reasoning, percent reasoning, quantifier reasoning, estimate reasoning, conversational learning, layered replies, time facts, follow-up questions, why explanations, second-path self-check, chemistry, history undo, knowledge search, readable brain file, dream topics and dreams in a separate menu');
  assert.deepEqual(FEATURE_KEYS.filter(key => FEATURE_DEFAULTS[key] !== true && key !== 'dreamsInSeparateMenu'), []);
  const files = readdirSync(srcDir).filter(name => name.endsWith('.js') && name !== 'features.js');
  const sources = Object.fromEntries(files.map(name => [name, readFileSync(srcDir + name, 'utf8')]));
  for (const key of FEATURE_KEYS) {
    assert.ok(files.some(name => new RegExp('\\b' + key + '\\b').test(sources[name])), key + ' must be read outside features.js');
  }
  const brain = new Brain({ seed: 13 });
  for (const key of FEATURE_KEYS) {
    const startsOn = key !== 'dreamsInSeparateMenu';
    assert.equal(brain.settings.features[key], startsOn, key + ' starts ' + (startsOn ? 'on' : 'off'));
    brain.setFeature(key, false);
    assert.equal(brain.settings.features[key], false, key + ' turns off in settings');
    assert.equal(brain.language.features[key], false, key + ' turns off in the language model');
    const restored = Brain.fromSave(JSON.parse(JSON.stringify(brain.snapshot())));
    assert.equal(restored.settings.features[key], false, key + ' survives snapshot -> reload');
    brain.setFeature(key, true);
    assert.equal(brain.settings.features[key], true);
    assert.equal(brain.language.features[key], true);
  }
});

test('empty send, learning menu and load notices expose real UI state', () => {
  assert.deepEqual(composerSubmission('   '), { text: '', error: 'Type a message first.' });
  assert.deepEqual(composerSubmission('  hello  '), { text: 'hello', error: '' });

  const menu = { hidden: false };
  const attrs = {};
  const button = { setAttribute: (name, value) => { attrs[name] = value; } };
  setLearningMenuOpen(menu, button, true);
  assert.equal(menu.hidden, false);
  assert.equal(attrs['aria-expanded'], 'true');
  setLearningMenuOpen(menu, button, false);
  assert.equal(menu.hidden, true);
  assert.equal(attrs['aria-expanded'], 'false');

  assert.match(loadNotice({ ok: false, reason: 'corrupt' }), /unreadable.*starting fresh/i);
  assert.equal(loadNotice({ ok: true }), '');
  assert.match(loadNotice({ ok: true, fromBackup: true, warning: 'Previous save restored: bad json' }), /Previous save restored/);
  assert.match(loadNotice({ ok: true, migrated: true, steps: ['v1->v2'] }), /v1->v2/);
});

test('ui wiring uses the menu, composer, load notice and live sync state hooks', () => {
  assert.match(uiSource, /onState:\s*renderAccount/, 'sync state changes must redraw the Account panel');
  assert.match(uiSource, /composerSubmission\(input\.value\)/, 'chat submit must use the empty-input guard');
  assert.match(uiSource, /loadNotice\(loaded\)/, 'boot must show corrupt/backup load notices');
  assert.match(uiSource, /setLearningMenuOpen\(\$\('extras'\), \$\('moreButton'\), false\)/, 'menu items must reset aria-expanded');
});

test('taught facts, settings, flags and chat survive save/load and export/import; bad files are rejected', () => {
  const brain = new Brain({ seed: 11 });
  brain.setNeuralMode('frozen');
  brain.setSetting('neuralGain', 1.25);
  brain.setSetting('guidanceGain', 0.15);
  brain.setFeature('spacedReplay', false);
  brain.teach({ input: 'the audit lamp is made of copper', replyText: 'copper' });
  brain.teach({ input: 'the audit sky color is teal', replyText: 'teal' });
  brain.respond('What is the audit lamp made of?', { seed: 9 });
  const snapshot = brain.snapshot();

  const backend = new MemoryBackend();
  const storage = new BrainStorage(backend);
  assert.equal(storage.save(snapshot).ok, true);
  const loaded = storage.load();
  assert.equal(loaded.ok, true);
  const restored = Brain.fromSave(loaded.save);
  assert.deepEqual(restored.settings, brain.settings);
  assert.deepEqual(restored.listFacts(), brain.listFacts());
  assert.deepEqual(restored.chat, brain.chat);
  assert.equal(restored.stats().experiences, 2);
  assert.equal(restored.respond('What is the audit lamp made of?', { seed: 9 }).text, 'copper');

  const backupText = exportBackup(brain.snapshot());
  const imported = importBackup(backupText);
  const restoredFromBackup = Brain.fromSave(imported.save);
  assert.deepEqual(restoredFromBackup.settings, brain.settings);
  assert.deepEqual(restoredFromBackup.listFacts(), brain.listFacts());
  assert.deepEqual(restoredFromBackup.chat, brain.chat);

  const corruptBackend = new MemoryBackend();
  corruptBackend.setItem('pnznext.current', '{bad json');
  const corrupt = new BrainStorage(corruptBackend).load();
  assert.equal(corrupt.ok, false);
  assert.equal(corrupt.reason, 'corrupt');
  assert.match(loadNotice(corrupt), /unreadable/i);

  assert.throws(() => importBackup('{bad json'), /not valid JSON/);
  assert.throws(() => importBackup(JSON.stringify({ format: SAVE_FORMAT, version: 4, experiences: {} })), /Tokenizer|invalid/i);
});
