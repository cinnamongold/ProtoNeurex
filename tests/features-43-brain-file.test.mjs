// Phase 43: readable brain file export, validated summary import, merge, replace and fuzz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Brain } from '../src/brain.js';
import { validateSave, exportBackup, importBackup } from '../src/persistence.js';
import { FEATURE_KEYS } from '../src/features.js';
import { FEATURE_GROUPS, featureReadout } from '../src/feature-catalog.js';
import {
  BRAIN_FILE_BOUNDS, BRAIN_FILE_FORMAT, BRAIN_FILE_SCHEMA, BRAIN_FILE_APP_VERSION,
  exportBrainFile, parseBrainFile, mergeBrainFile, replaceBrainFile, brainFileItemCounts,
  brainFileCounts
} from '../src/brainfile.js';

const T0 = '2026-12-21T10:00:00.000Z';
const T1 = '2026-12-21T10:00:05.000Z';
const T2 = '2026-12-21T11:30:00.000Z';
const T3 = '2026-12-21T12:00:00.000Z';
const clone = x => JSON.parse(JSON.stringify(x));

function richBrain(seed = 43) {
  const b = new Brain({ seed });
  b.teach({ input: 'zumi counts blue stones', replyText: 'piko stacks smooth pebbles', now: T0 });
  b.teach({ input: 'kora is a bird', replyText: 'kora is a bird', now: T0 });
  b.teach({ input: 'the kora stone is heavier than the veko feather', replyText: 'the kora stone is heavier', now: T0 });
  b.teach({ input: 'the veko feather is heavier than the tavi leaf', replyText: 'the veko feather is heavier', now: T0 });
  b.teach({ input: 'the kora stone weighs 12 kg', replyText: '12 kg', now: T0 });
  b.teach({ input: 'mira watches', replyText: 'mira watches sky', now: T0 });
  const reply = b.respond('mira watches', { seed: 1, now: T0 });
  const fixed = b.fixAnswer({ messageId: reply.id, text: 'mira watches stars', now: T1 });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.changed, true);
  b.teach({ input: 'greet the visitor', replyText: 'night words', when: 'when I ask at night', now: T1 });
  b.respond('greet the visitor', { seed: 1, now: T1 });
  const kora = b.knowledgeSearch({ query: 'kora', limit: 40 });
  assert.ok(kora.items.length >= 3);
  assert.equal(b.pinKnowledge(kora.items[0].id).ok, true);
  assert.equal(b.pinKnowledge('word:bird').ok, true);
  assert.equal(b.knowledgePins().length, 2);
  assert.ok(b.historyList().length >= 5);
  return b;
}

function evalAnswers(brain, questions) {
  return questions.map(q => {
    const r = brain.respond(q, { seed: 1, now: T3 });
    return { text: r.text, kind: r.kind || null, origin: r.origin || null, lineage: r.lineage || null };
  });
}

const EVAL_QUESTIONS = [
  'zumi counts blue stones',
  'kora is a bird',
  'is the kora stone heavier than the tavi leaf?',
  'which is heavier, the kora stone or the veko feather?',
  'the kora stone weighs 12 kg',
  'how much does the kora stone weigh?',
  'mira watches',
  'greet the visitor',
  'what is a kora?',
  'is kora a bird?'
];

test('phase 43 export then import gives the same answers, eval output, pins and history', () => {
  const b = richBrain();
  const text = exportBrainFile(b, { now: T2 });
  const parsed = parseBrainFile(text);
  assert.equal(parsed.ok, true, parsed.message || '');
  assert.equal(parsed.summary.exportedAt, T2);
  assert.equal(brainFileItemCounts(b).total > 0, true);
  assert.ok(brainFileCounts(b).taughtPairs >= 5);

  const replaced = replaceBrainFile(b, parsed, { confirmed: true, now: T2 });
  assert.equal(replaced.ok, true, replaced.message || '');
  const restored = replaced.brain;
  assert.deepEqual(restored.knowledgePins(), b.knowledgePins());
  assert.deepEqual(restored.historyList(), b.historyList());
  assert.equal(validateSave(restored.snapshot()).ok, true);

  const beforeEval = evalAnswers(Brain.fromSave(clone(b.snapshot())), EVAL_QUESTIONS);
  const afterEval = evalAnswers(Brain.fromSave(clone(restored.snapshot())), EVAL_QUESTIONS);
  assert.deepEqual(afterEval, beforeEval, 'every eval answer and lineage must stay identical');
  assert.ok(afterEval.every(a => typeof a.text === 'string' && a.text.length > 0));
  assert.equal(exportBrainFile(restored, { now: T2 }), text, 'round trip re-export is byte-identical');
});

test('phase 43 two exports of an unchanged brain are byte-identical and only export time can differ', () => {
  const b = richBrain();
  const first = exportBrainFile(b, { now: T2 });
  const second = exportBrainFile(b, { now: T2 });
  assert.equal(first, second);
  assert.ok(first.endsWith('\n'));
  assert.match(first, /^\{\n  "format": "PNZNextReadableBrain",\n  "schema": 1,/);
  const later = exportBrainFile(b, { now: T3 });
  assert.notEqual(later, first);
  const stripTime = text => text.split('\n').filter(line => !line.includes('"exportedAt"')).join('\n');
  assert.equal(stripTime(later), stripTime(first), 'only the top export time line may change');
  const obj = JSON.parse(first);
  assert.equal(Object.keys(obj)[0], 'format');
  assert.ok(Object.keys(obj).indexOf('exportedAt') < Object.keys(obj).indexOf('counts'));
  assert.equal(Object.values(obj).filter(v => typeof v === 'string' && /^2026-12-21T/.test(v)).length, 1, 'only exportedAt is an export timestamp');
});

test('phase 43 readable file parses as JSON and shows owner text and every learned kind', () => {
  const b = richBrain();
  const text = exportBrainFile(b, { now: T2 });
  const obj = JSON.parse(text);
  assert.equal(obj.format, BRAIN_FILE_FORMAT);
  assert.equal(obj.schema, BRAIN_FILE_SCHEMA);
  assert.equal(obj.appVersion, BRAIN_FILE_APP_VERSION);
  assert.equal(obj.exportedAt, T2);
  assert.equal(Object.keys(obj).at(-1), 'exactState', 'carried state stays in one section at the end');
  for (const key of ['taught', 'fixed', 'facts', 'categories', 'quantities', 'comparisons', 'chains', 'layers', 'words', 'pins', 'conversation']) {
    assert.ok(Array.isArray(obj[key]), key + ' is a readable list');
    assert.equal(obj.counts[key === 'taught' ? 'taughtPairs' : key === 'fixed' ? 'fixedReplies' : key === 'conversation' ? 'conversationTurns' : key], obj[key].length, key + ' count matches');
  }
  const snap = b.snapshot();
  for (const rec of snap.experiences.records) {
    assert.ok(text.includes(rec.input), 'taught input appears as typed: ' + rec.input);
    assert.ok(text.includes(rec.reply), 'reply appears as typed: ' + rec.reply);
    if (rec.fact) assert.ok(text.includes(rec.fact.wording), 'fact wording appears as typed: ' + rec.fact.wording);
  }
  assert.ok(obj.taught.some(t => t.input === 'zumi counts blue stones' && t.reply === 'piko stacks smooth pebbles'));
  assert.ok(obj.fixed.some(t => t.input === 'mira watches' && t.reply === 'mira watches stars' && t.earlierReply === 'mira watches sky'));
  assert.ok(obj.facts.some(f => f.subject === 'kora' && f.value === 'a bird'));
  assert.ok(obj.facts.some(f => f.subject === 'the kora stone' && f.property === 'heavier than' && f.value === 'the veko feather'));
  assert.ok(obj.categories.some(c => c.subject === 'kora' && c.category === 'a bird'));
  assert.ok(obj.quantities.some(q => q.subject === 'the kora stone' && /12 kg/.test(q.value)));
  assert.ok(obj.comparisons.length >= 2 && obj.comparisons.some(c => /heavier/.test(c.wording)));
  assert.ok(obj.chains.length >= 1, 'comparison and category chains are readable');
  assert.ok(obj.layers.some(l => l.when === 'when I ask at night') || obj.layers.some(l => l.when), 'layers keep their circumstance');
  assert.ok(obj.words.some(w => w.word === 'bird' && w.kind === 'category'));
  assert.ok(obj.words.some(w => w.word === 'pebbles' && w.kind === 'learned'));
  assert.ok(obj.pins.some(p => p.id === 'word:bird' && p.title === 'bird'));
  assert.ok(obj.conversation.some(t => t.role === 'user' && t.text === 'mira watches'));
  assert.ok(obj.conversation.some(t => t.role === 'brain' && /stars/.test(t.text)));
  assert.ok(obj.exactState && typeof obj.exactState === 'object');
  assert.equal(obj.exactState.continualEvaluation, undefined, 'checkpoint backups are left out');
  assert.equal(obj.exactState.migration, undefined, 'migration bookkeeping is left out');
  const bytes = new TextEncoder().encode(text).length;
  assert.ok(bytes <= BRAIN_FILE_BOUNDS.maxFileBytes, 'exported size stays under the cap');
});

test('phase 43 merge adds new items, keeps existing wording on a clash and lists the clash', () => {
  const base = new Brain({ seed: 43 });
  base.teach({ input: 'zumi counts stones', replyText: 'piko stacks pebbles', now: T0 });
  base.teach({ input: 'kora is a bird', replyText: 'kora is a bird', now: T0 });
  const incoming = new Brain({ seed: 44 });
  incoming.teach({ input: 'zumi counts stones', replyText: 'sora paints boats', now: T1 });
  incoming.teach({ input: 'tavi paints walls', replyText: 'vemi colors doors', now: T1 });
  incoming.teach({ input: 'luma is a fish', replyText: 'luma is a fish', now: T1 });
  const fishPin = incoming.knowledgeSearch({ query: 'fish' }).items.find(i => i.kind === 'word');
  assert.ok(fishPin);
  assert.equal(incoming.pinKnowledge(fishPin.id).ok, true);
  const parsed = parseBrainFile(exportBrainFile(incoming, { now: T2 }));
  assert.equal(parsed.ok, true, parsed.message || '');
  const baseBefore = JSON.stringify(base.snapshot());
  const merged = mergeBrainFile(base, parsed, { now: T2 });
  assert.equal(merged.ok, true, merged.message || '');
  const mb = merged.brain;
  assert.equal(JSON.stringify(base.snapshot()), baseBefore, 'merge must not mutate the current brain object');
  assert.equal(mb.respond('zumi counts stones', { seed: 1, now: T3 }).text, 'piko stacks pebbles', 'existing wording wins on a direct clash');
  assert.equal(mb.respond('tavi paints walls', { seed: 1, now: T3 }).text, 'vemi colors doors', 'new items are added');
  assert.match(mb.respond('is luma a fish?', { seed: 1, now: T3 }).text, /luma is a fish/);
  assert.equal(merged.summary.clashes.length, 1);
  assert.equal(merged.summary.clashes[0].kind, 'taught pair');
  assert.equal(merged.summary.clashes[0].input, 'zumi counts stones');
  assert.equal(merged.summary.clashes[0].kept, 'piko stacks pebbles');
  assert.equal(merged.summary.clashes[0].skipped, 'sora paints boats');
  assert.ok(merged.summary.addedByKind.taughtPairs >= 2);
  assert.ok(merged.summary.addedByKind.pins >= 1);
  assert.ok(merged.summary.countsAfter.taughtPairs > merged.summary.countsBefore.taughtPairs);
  assert.ok(merged.summary.sizeAfter > merged.summary.sizeBefore);
  assert.ok(mb.knowledgePins().includes(fishPin.id));
  assert.equal(validateSave(mb.snapshot()).ok, true);
  assert.equal(JSON.stringify(base.snapshot()), baseBefore);
});

test('phase 43 replace needs the second confirmation and does not run without it', () => {
  const base = new Brain({ seed: 43 });
  base.teach({ input: 'zumi counts stones', replyText: 'piko stacks pebbles', now: T0 });
  const incoming = new Brain({ seed: 44 });
  incoming.teach({ input: 'tavi paints walls', replyText: 'vemi colors doors', now: T1 });
  incoming.teach({ input: 'luma is a fish', replyText: 'luma is a fish', now: T1 });
  const parsed = parseBrainFile(exportBrainFile(incoming, { now: T2 }));
  assert.equal(parsed.ok, true);
  const before = JSON.stringify(base.snapshot());
  const refused = replaceBrainFile(base, parsed, { now: T2 });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'confirm-required');
  assert.match(refused.message, /confirm/i);
  assert.equal(JSON.stringify(base.snapshot()), before, 'replace does not run without the second confirmation');
  const answeredBefore = base.respond('zumi counts stones', { seed: 1, now: T3 }).text;
  const beforeReplace = JSON.stringify(base.snapshot());
  const done = replaceBrainFile(base, parsed, { confirmed: true, now: T2 });
  assert.equal(done.ok, true, done.message || '');
  assert.equal(JSON.stringify(base.snapshot()), beforeReplace, 'replace returns a new brain and leaves the old object untouched');
  assert.equal(done.brain.respond('tavi paints walls', { seed: 1, now: T3 }).text, 'vemi colors doors');
  assert.notEqual(done.brain.respond('zumi counts stones', { seed: 1, now: T3 }).text, answeredBefore);
  assert.ok(done.summary.sizeBefore > 0 && done.summary.sizeAfter > 0);
  assert.ok(done.summary.countsBefore.taughtPairs >= 1 && done.summary.countsAfter.taughtPairs >= 2);
});

test('phase 43 refused imports leave the brain byte-identical and explain what is wrong', () => {
  const current = richBrain();
  const valid = exportBrainFile(current, { now: T2 });
  const obj = JSON.parse(valid);
  const before = JSON.stringify(current.snapshot());
  const cases = [
    ['malformed JSON', valid.slice(0, Math.floor(valid.length / 2)), /JSON/i],
    ['bad schema', JSON.stringify({ ...obj, schema: 999 }), /schema version/i],
    ['bad format', JSON.stringify({ ...obj, format: 'SomeOtherFormat' }), /format/i],
    ['unknown top-level field', JSON.stringify({ ...obj, surpriseField: true }), /unknown field/i],
    ['broken pin bounds', JSON.stringify({
      ...obj,
      pins: Array.from({ length: BRAIN_FILE_BOUNDS.maxPins + 1 }, (_, i) => ({ id: 'word:w' + i, kind: 'word', title: 'w' + i })),
      counts: { ...obj.counts, pins: BRAIN_FILE_BOUNDS.maxPins + 1 }
    }), /pin/i],
    ['oversized text item', JSON.stringify({
      ...obj,
      taught: obj.taught.map((t, i) => i === 0 ? { ...t, input: 'x'.repeat(BRAIN_FILE_BOUNDS.maxTextLength + 1) } : t)
    }), /too long|text/i],
    ['broken exact state', JSON.stringify({ ...obj, exactState: { ...obj.exactState, neural: { bad: true } } }), /state|neural|invalid/i],
    ['mismatched readable sections', JSON.stringify({
      ...obj,
      taught: obj.taught.map((t, i) => i === 0 ? { ...t, reply: 'tampered reply' } : t)
    }), /match|tampered|readable/i],
    ['missing top-level field', JSON.stringify((() => { const c = { ...obj }; delete c.facts; return c; })()), /missing|field/i]
  ];
  let checked = 0;
  for (const [name, text, pattern] of cases) {
    const parsed = parseBrainFile(text);
    assert.equal(parsed.ok, false, name + ' must be refused');
    assert.equal(typeof parsed.message, 'string');
    assert.ok(parsed.message.length > 8, name + ' message is plain and specific');
    assert.match(parsed.message, pattern, name + ' message says what is wrong: ' + parsed.message);
    const refusedReplace = replaceBrainFile(current, parsed, { confirmed: true, now: T2 });
    assert.equal(refusedReplace.ok, false, name + ' replace is refused');
    const refusedMerge = mergeBrainFile(current, parsed, { now: T2 });
    assert.equal(refusedMerge.ok, false, name + ' merge is refused');
    assert.equal(JSON.stringify(current.snapshot()), before, name + ' leaves the current brain byte-identical');
    checked++;
  }
  assert.equal(checked, cases.length);

  // The oversized file is rejected before parsing even when the text is not JSON.
  const tooBig = JSON.stringify(obj) + ' '.repeat(BRAIN_FILE_BOUNDS.maxFileBytes + 1);
  assert.ok(new TextEncoder().encode(tooBig).length > BRAIN_FILE_BOUNDS.maxFileBytes);
  const oversize = parseBrainFile(tooBig);
  assert.equal(oversize.ok, false);
  assert.equal(oversize.reason, 'oversized');
  assert.match(oversize.message, /too large|limit|MB/i);
  assert.equal(JSON.stringify(current.snapshot()), before);
});

test('phase 43 fuzz: mutated files never leave a half-applied brain', () => {
  const current = richBrain();
  const valid = exportBrainFile(current, { now: T2 });
  const baseObj = JSON.parse(valid);
  const before = JSON.stringify(current.snapshot());
  let seed = 0x43f00d;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const pick = arr => arr[Math.floor(rand() * arr.length)];
  const mutate = () => {
    const kind = Math.floor(rand() * 9);
    let obj;
    try { obj = clone(baseObj); } catch { obj = clone(baseObj); }
    if (kind === 0) return valid.slice(0, Math.floor(rand() * valid.length));
    if (kind === 1) return valid + pick(['}', ']', 'x', '{}', '\u0000']);
    if (kind === 2) { obj.schema = pick([0, 2, 99, '1', null]); return JSON.stringify(obj); }
    if (kind === 3) { obj[pick(['format', 'app', 'appVersion', 'exportedAt'])] = pick([null, 3, '', 'bad']); return JSON.stringify(obj); }
    if (kind === 4) { obj[pick(['taught', 'fixed', 'facts', 'categories', 'quantities', 'comparisons', 'chains', 'layers', 'words', 'pins', 'conversation'])] = pick([null, {}, 'x', 7]); return JSON.stringify(obj); }
    if (kind === 5) {
      const section = pick(['taught', 'fixed', 'facts', 'categories', 'quantities', 'comparisons', 'chains', 'layers', 'words', 'pins', 'conversation']);
      const arr = obj[section];
      if (Array.isArray(arr) && arr.length) {
        const i = Math.floor(rand() * arr.length);
        const item = arr[i];
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const keys = Object.keys(item);
          if (keys.length) item[pick(keys)] = pick([null, 7, {}, [], 'x'.repeat(BRAIN_FILE_BOUNDS.maxTextLength + 5)]);
        } else arr[i] = pick([null, 7, 'x']);
      }
      return JSON.stringify(obj);
    }
    if (kind === 6) {
      if (obj.counts && typeof obj.counts === 'object') {
        const k = pick(Object.keys(obj.counts));
        obj.counts[k] = pick([-1, 0, 999999, 'many', null]);
      }
      return JSON.stringify(obj);
    }
    if (kind === 7) {
      if (obj.exactState && typeof obj.exactState === 'object') {
        const k = pick(['neural', 'experiences', 'tokenizer', 'history', 'knowledge', 'chat', 'settings', 'seq']);
        obj.exactState[k] = pick([null, true, 5, 'bad', {}, []]);
      }
      return JSON.stringify(obj);
    }
    obj.extra = pick([true, 'x', 1]);
    return JSON.stringify(obj);
  };

  let refused = 0, accepted = 0;
  for (let i = 0; i < 140; i++) {
    const mutated = mutate();
    let parsed;
    assert.doesNotThrow(() => { parsed = parseBrainFile(mutated); }, 'mutation ' + i + ' must not throw');
    assert.equal(typeof parsed, 'object');
    if (!parsed.ok) {
      refused++;
      assert.equal(typeof parsed.message, 'string');
      assert.ok(parsed.message.length > 0);
      assert.equal(JSON.stringify(current.snapshot()), before, 'refused mutation leaves the brain untouched at step ' + i);
      continue;
    }
    accepted++;
    const merged = mergeBrainFile(current, parsed, { now: T2 });
    assert.equal(merged.ok, true, 'accepted valid mutation merges cleanly: ' + (merged.message || ''));
    assert.equal(validateSave(merged.brain.snapshot()).ok, true);
    const replaced = replaceBrainFile(current, parsed, { confirmed: true, now: T2 });
    assert.equal(replaced.ok, true, 'accepted valid mutation replaces cleanly: ' + (replaced.message || ''));
    assert.equal(validateSave(replaced.brain.snapshot()).ok, true);
    assert.equal(JSON.stringify(current.snapshot()), before, 'applying a mutated file never mutates the current brain');
  }
  assert.ok(refused > 100, 'fuzz exercised many refused mutations: ' + refused);
  assert.equal(JSON.stringify(current.snapshot()), before);
  void accepted;
});

test('phase 43 feature flag, icons, import dialog and old blob fallback are wired', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const uiSource = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

  assert.equal(FEATURE_KEYS.includes('readableBrainFile'), true);
  const catalogKeys = FEATURE_GROUPS.flatMap(g => g.items.map(item => item.key));
  assert.equal(catalogKeys.includes('readableBrainFile'), true);
  const row = FEATURE_GROUPS.flatMap(g => g.items).find(item => item.key === 'readableBrainFile');
  assert.equal(row.number, '57');
  const flagBrain = new Brain({ seed: 42 });
  assert.equal(flagBrain.settings.features.readableBrainFile, true);
  assert.equal(featureReadout(flagBrain, 'readableBrainFile'), 'on · readable file');
  flagBrain.setFeature('readableBrainFile', false);
  assert.equal(featureReadout(flagBrain, 'readableBrainFile'), 'off · old blob');
  flagBrain.setFeature('readableBrainFile', true);
  assert.equal(featureReadout(flagBrain, 'readableBrainFile'), 'on · readable file');

  // Feature off restores today's blob exactly, with the same savedAt and indent.
  const offBrain = richBrain();
  offBrain.setFeature('readableBrainFile', false);
  const oldBlob = exportBrainFile(offBrain, { now: T2 });
  assert.equal(oldBlob, exportBackup(offBrain.snapshot(), { now: T2 }));
  assert.equal(JSON.parse(oldBlob).format, 'PNZNextBrain');
  assert.equal(importBackup(oldBlob).save.format, 'PNZNextBrain');
  const parsedOld = parseBrainFile(oldBlob);
  assert.equal(parsedOld.ok, false);
  assert.match(parsedOld.message, /format|not a readable brain file/i);
  const onBrain = richBrain();
  assert.notEqual(exportBrainFile(onBrain, { now: T2 }), oldBlob);
  assert.ok(JSON.parse(exportBrainFile(onBrain, { now: T2 })).format === BRAIN_FILE_FORMAT);

  assert.ok(html.includes('id="exportBrainFile"'));
  assert.ok(html.includes('id="importBrainFile"'));
  assert.ok(html.includes('id="brainFileInput"'));
  assert.ok(html.includes('id="brainImportDialog"'));
  for (const id of ['brainImportSummary', 'brainImportCounts', 'brainImportBefore', 'brainImportMerge', 'brainImportReplace', 'brainConfirmReplace', 'brainReplaceCancel', 'brainImportResult']) {
    assert.ok(html.includes('id="' + id + '"'), 'missing element: ' + id);
  }
  const settingsStart = html.indexOf('<dialog id="settingsDialog"');
  const settingsEnd = html.indexOf('<dialog id="accountDialog"');
  const settingsDialog = html.slice(settingsStart, settingsEnd);
  for (const marker of ['id="exportBrainFile"', 'id="importBrainFile"']) {
    const at = settingsDialog.indexOf(marker);
    assert.ok(at > 0, marker + ' sits in Settings');
    const tagStart = settingsDialog.lastIndexOf('<button', at);
    const tagEnd = settingsDialog.indexOf('</button>', at);
    const tag = settingsDialog.slice(tagStart, tagEnd + '</button>'.length);
    assert.match(tag, /aria-label="[^"]+"/, marker + ' has an accessible name');
    assert.match(tag, /title="[^"]+"/, marker + ' has a tooltip');
    assert.match(tag, /<use href="#i-[a-z-]+"/, marker + ' has a readable icon');
  }
  for (const icon of ['download', 'upload']) assert.ok(html.includes('<symbol id="i-' + icon + '"'), 'missing icon symbol: ' + icon);
  assert.match(html.match(/<input id="brainFileInput"[^>]*>/)?.[0] || '', /accept="[^"]*\.pnz\.json/);
  const importDialog = html.slice(html.indexOf('<dialog id="brainImportDialog"'), html.indexOf('<dialog id="settingsDialog"'));
  assert.ok(!importDialog.includes('—'), 'import dialog has no em dash');
  assert.ok(!importDialog.includes('&mdash;'), 'import dialog has no em dash entity');
  assert.equal((importDialog.match(/<button/g) || []).length, (importDialog.match(/<use href="#i-[a-z-]+"/g) || []).length, 'every import dialog button has an icon');
  assert.ok(importDialog.includes('id="brainReplaceConfirm"'));
  assert.match(importDialog, /hidden/);

  assert.match(uiSource, /import \{[^}]*exportBrainFile[^}]*parseBrainFile[^}]*mergeBrainFile[^}]*replaceBrainFile[^}]*\} from '\.\/brainfile\.js'/, 'UI uses the brain file module');
  assert.match(uiSource, /\$\('exportBrainFile'\)\.addEventListener\('click'/);
  assert.match(uiSource, /\$\('importBrainFile'\)\.addEventListener\('click'/);
  assert.match(uiSource, /replaceBrainFile\(brain, pendingBrainFile, \{ confirmed: true/, 'replace runs only from the second confirmation');
  assert.match(uiSource, /\$\('brainImportReplace'\)\.addEventListener\('click',[\s\S]{0,500}brainReplaceConfirm'\)\.hidden = false/, 'first Replace click only reveals the confirmation');
  assert.match(uiSource, /readableBrainFile/, 'UI reads the readable format flag');
  assert.match(uiSource, /\.pnz\.json/, 'export names the readable file extension');
  assert.match(css, /\.brain-file-dialog[^{]*\{[^}]*overflow-wrap:anywhere/, 'import summary wraps on a phone');
  assert.match(css, /\.brain-file-actions button\{[^}]*min-height:40px/, 'import actions keep 40px touch targets');
});
