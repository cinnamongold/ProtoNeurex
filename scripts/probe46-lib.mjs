import { runProbes, makeWorld } from './probe-lib.mjs';
import { harden } from './hard-words.mjs';
import { Brain } from '../src/brain.js';
import { BrainStorage, MemoryBackend } from '../src/persistence.js';
import { exportBrainFile, parseBrainFile, replaceBrainFile } from '../src/brainfile.js';

const clone = value => JSON.parse(JSON.stringify(value));

function learnedBrain(seed = 1) {
  const b = new Brain({ seed });
  b.teach({ input: 'the lantern is blue', replyText: 'the lantern glows blue', now: '2026-01-01T00:00:00Z' });
  b.teach({ input: 'the river carries a silver stone', replyText: 'the river runs cold', now: '2026-01-01T00:00:00Z' });
  b.teach({ input: 'mira keeps a red feather in the box', replyText: 'the feather is soft', now: '2026-01-01T00:00:00Z' });
  b.teach({ input: 'the quiet garden has six green pots', replyText: 'the garden smells fresh', now: '2026-01-01T00:00:00Z' });
  b.teach({ input: 'kora is a bird', replyText: 'kora is a bird', now: '2026-01-01T00:00:00Z' });
  b.teach({ input: 'the kora stone is heavier than the veko feather', replyText: 'the kora stone is heavier', now: '2026-01-01T00:00:00Z' });
  b.teach({ input: 'the kora stone weighs 12 kg', replyText: '12 kg', now: '2026-01-01T00:00:00Z' });
  return b;
}

function fresh(snapshot) {
  const b = Brain.fromSave(clone(snapshot));
  b.chat = [];
  b.recentOutputs = [];
  return b;
}

function row(id, path, cause, input, msg, ok, severity, why, extra = {}) {
  return {
    id, path, tags: extra.tags || [], cause, input,
    reply: msg ? String(msg.text ?? '').replace(/\s*\n\s*/g, ' / ') : '(no message)',
    replyKind: msg?.replyKind || null,
    module: extra.module || 'brain.js',
    expected: extra.expected || null,
    ok: !!ok,
    severity: ok ? null : (severity || 'unclear-wording'),
    why: ok ? null : why,
    layer: msg?.layerUsed?.label || null
  };
}

function extraProbes(seed) {
  const rows = [];

  // Dream in main chat.
  {
    const b = learnedBrain(seed);
    const beforeChat = b.chat.length;
    const r = b.dreamUp({ seed: 7, now: '2026-01-01T00:00:00Z' });
    const dream = (b.dreamState?.dreams || [])[0];
    const chatHasDream = b.chat.length > beforeChat && b.chat.some(m => m.dream === true);
    const ok = !!r.ok && !!dream && chatHasDream;
    rows.push(row('dream-main-chat', 'dreams', 'dreams:main-chat-message', 'Dream up a topic', r.ok ? { text: 'dream created' } : null, ok, 'missed-answer',
      'dream did not land in the main chat as a marked message', { expected: 'one marked dream message in main chat', module: 'brain.js' }));
  }

  // Dream delete.
  {
    const b = learnedBrain(seed);
    const r = b.dreamUp({ seed: 7, now: '2026-01-01T00:00:00Z' });
    const dream = (b.dreamState?.dreams || [])[0];
    const del = dream ? b.deleteDream(dream.id, { confirmed: true }) : { ok: false };
    const ok = !!r.ok && !!del.ok && (b.dreamState?.dreams || []).length === 0;
    rows.push(row('dream-delete', 'dreams', 'dreams:delete', 'Delete dream', del.ok ? { text: 'deleted' } : null, ok, 'missed-answer',
      'confirmed dream delete did not remove the dream', { expected: 'dream removed', module: 'brain.js' }));
  }

  // Separate menu toggle keeps dreams readable.
  {
    const b = learnedBrain(seed);
    b.dreamUp({ seed: 7, now: '2026-01-01T00:00:00Z' });
    const before = (b.dreamState?.dreams || []).length;
    b.setFeature('dreamsInSeparateMenu', true);
    const afterOn = (b.dreamState?.dreams || []).length;
    b.setFeature('dreamsInSeparateMenu', false);
    const afterOff = (b.dreamState?.dreams || []).length;
    const ok = before === 1 && afterOn === 1 && afterOff === 1;
    rows.push(row('dream-toggle-readable', 'dreams', 'dreams:toggle-readable', 'Toggle Dreams in a separate menu', { text: `${before}/${afterOn}/${afterOff}` }, ok, 'missed-answer',
      'toggling the setting lost a dream', { expected: '1/1/1', module: 'brain.js' }));
  }

  // Brain file round trip keeps dreams.
  {
    const b = learnedBrain(seed);
    b.dreamUp({ seed: 7, now: '2026-01-01T00:00:00Z' });
    const text = exportBrainFile(b);
    const parsed = parseBrainFile(text);
    const restored = parsed.ok ? replaceBrainFile(new Brain({ seed: seed + 1 }), parsed, { confirmed: true }) : { ok: false };
    const ok = parsed.ok && restored.ok && (restored.brain.dreamState?.dreams || []).length === 1;
    rows.push(row('brainfile-dream-roundtrip', 'brainfile', 'brainfile:dream-roundtrip', 'Export and import brain file', restored.ok ? { text: 'imported' } : null, ok, 'missed-answer',
      'brain file round trip lost the dream', { expected: 'one dream after import', module: 'brainfile.js' }));
  }

  // Save and reload keeps a taught fact.
  {
    const b = learnedBrain(seed);
    const backend = new MemoryBackend();
    const storage = new BrainStorage(backend);
    storage.save(b.snapshot());
    const loaded = storage.load();
    const r = loaded.ok ? Brain.fromSave(loaded.save) : null;
    const msg = r ? r.respond('what color is the lantern?', { seed: 7 }) : null;
    const ok = !!msg && !msg.abstained && String(msg.text || '').toLowerCase().includes('blue');
    rows.push(row('save-reload-fact', 'reload', 'persistence:reload-lost-memory', 'what color is the lantern?', msg, ok, 'missed-answer',
      'save and reload lost the taught fact', { expected: 'blue', module: 'persistence.js' }));
  }

  // Undo a teach.
  {
    const b = new Brain({ seed });
    b.teach({ input: 'the lantern is blue', replyText: 'blue', now: '2026-01-01T00:00:00Z' });
    const entryId = b.historyState?.entries?.[0]?.id || null;
    const undo = entryId ? b.undoHistory(entryId, { now: '2026-01-01T00:00:00Z' }) : { ok: false };
    const after = b.respond('what color is the lantern?', { seed: 7 });
    const ok = !!undo.ok && !!after && (after.abstained === true || after.replyKindCanonical === 'does-not-know');
    rows.push(row('undo-teach', 'undo', 'history:undo-teach', 'what color is the lantern?', after, ok, 'missed-answer',
      'undo did not remove the taught fact', { expected: 'abstention after undo', module: 'history.js' }));
  }

  // Undo refuses a later dependent action.
  {
    const b = learnedBrain(seed);
    b.teach({ input: 'the lantern is red', replyText: 'red', now: '2026-01-01T00:00:00Z' });
    const firstId = b.historyState?.entries?.find(e => e.input === 'the lantern is blue')?.id || null;
    const check = firstId ? b.historyUndoCheck(firstId) : { ok: true };
    const ok = !check.ok;
    rows.push(row('undo-dependent-refusal', 'undo', 'history:later-dependent-refusal', 'Undo older dependent action', { text: check.reason || 'allowed' }, ok, 'wrong-answer',
      'older action was undoable although newer learning depends on it', { expected: 'later-dependent-learning refusal', module: 'history.js' }));
  }

  return { rows };
}

export function runProbe46({ seeds = [20261221, 20261222, 20261223, 20261224, 20261225], verbose = false, hard = false } = {}) {
  const allRows = [];
  for (const seed of seeds) {
    const r = runProbes({ seed, verbose, inputTransform: hard ? harden : null });
    for (const rowItem of r.rows) allRows.push({ ...rowItem, id: rowItem.id + '@' + seed });
  }
  const extra = extraProbes(seeds[0]);
  allRows.push(...extra.rows);

  const failures = allRows.filter(r => !r.ok);
  const groups = new Map();
  for (const f of failures) {
    const key = f.cause;
    if (!groups.has(key)) groups.set(key, { cause: key, severity: f.severity, probes: [], paths: new Set(), modules: new Set() });
    const g = groups.get(key);
    g.probes.push(f.id);
    g.paths.add(f.path);
    g.modules.add(f.module);
    const sevRank = { 'wrong-answer': 6, 'false-certainty': 5, 'invented-detail': 4, 'missed-answer': 3, 'wrong-refusal': 2, 'unclear-wording': 1 };
    if (sevRank[f.severity] > sevRank[g.severity]) g.severity = f.severity;
  }
  const ranked = [...groups.values()].map(g => ({
    cause: g.cause,
    kind: g.severity,
    count: g.probes.length,
    probes: g.probes.slice().sort(),
    paths: [...g.paths].sort(),
    modules: [...g.modules].sort()
  })).sort((a, b) => {
    const r = { 'wrong-answer': 6, 'false-certainty': 5, 'invented-detail': 4, 'missed-answer': 3, 'wrong-refusal': 2, 'unclear-wording': 1 };
    return r[b.kind] - r[a.kind] || b.count - a.count || a.cause.localeCompare(b.cause);
  });
  ranked.forEach((r, i) => { r.rank = i + 1; });

  const byPath = {};
  for (const rowItem of allRows) {
    byPath[rowItem.path] = byPath[rowItem.path] || { total: 0, failed: 0 };
    byPath[rowItem.path].total += 1;
    if (!rowItem.ok) byPath[rowItem.path].failed += 1;
  }

  const originCounts = {};
  for (const rowItem of allRows) {
    originCounts[rowItem.module] = (originCounts[rowItem.module] || 0) + 1;
  }

  return {
    total: allRows.length,
    failed: failures.length,
    passed: allRows.length - failures.length,
    rows: allRows,
    failures,
    ranked,
    byPath,
    originCounts,
    seeds
  };
}
