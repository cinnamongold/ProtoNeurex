// Feature 55: bounded learning history and safe one-step undo.
// History is newest first and capped at 10 entries. Text fields are short and
// capped. Undo restores exact prior state from a compact inverse patch that
// stores only changed values, never a second full snapshot. Patch bytes are
// capped per entry and in total; older undo data is dropped first when full.

export const HISTORY_BOUNDS = Object.freeze({
  maxEntries: 10,
  maxTextLength: 80,
  maxDetailLength: 120,
  maxPatchBytes: 65536,
  maxTotalPatchBytes: 131072
});

export const HISTORY_KINDS = Object.freeze(['teach', 'fix', 'guidance', 'feature', 'import', 'restore', 'auto']);

const clone = value => JSON.parse(JSON.stringify(value));
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
const cap = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';

export function emptyHistoryState() {
  return { nextId: 1, entries: [] };
}

// Stable hash over a canonical key-sorted JSON form. Object key order does not
// matter, so an exact restore hashes the same as the original snapshot.
export function snapshotHash(value) {
  const parts = [];
  const visit = v => {
    if (Array.isArray(v)) {
      parts.push('[');
      for (const item of v) { visit(item); parts.push(','); }
      parts.push(']');
      return;
    }
    if (plain(v)) {
      parts.push('{');
      for (const key of Object.keys(v).sort()) {
        if (v[key] === undefined) continue;
        parts.push(JSON.stringify(key), ':');
        visit(v[key]);
        parts.push(',');
      }
      parts.push('}');
      return;
    }
    parts.push(v === undefined ? 'u' : (JSON.stringify(v) ?? 'null'));
  };
  visit(value);
  const str = parts.join('');
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// Build the inverse of before -> after. Applying the result to `after`
// returns an object deep-equal to `before`.
export function undoDiff(before, after) {
  const bc = new WeakMap(), ac = new WeakMap();
  const json = (v, cache) => {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    let text = cache.get(v);
    if (text === undefined) { text = JSON.stringify(v); cache.set(v, text); }
    return text;
  };
  const same = (a, b) => {
    if (a === b) return true;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
      return typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b);
    }
    return json(a, bc) === json(b, ac);
  };
  const walk = (a, b) => {
    if (Array.isArray(a) && Array.isArray(b)) {
      const s = [], i = [];
      const min = Math.min(a.length, b.length);
      for (let idx = 0; idx < min; idx++) {
        if (same(a[idx], b[idx])) continue;
        if (a[idx] === null || typeof a[idx] !== 'object') s.push([idx, a[idx]]);
        else { const sub = walk(a[idx], b[idx]); if (sub !== undefined) i.push([idx, sub]); }
      }
      for (let idx = min; idx < a.length; idx++) {
        if (a[idx] === null || typeof a[idx] !== 'object') s.push([idx, a[idx]]);
        else i.push([idx, { v: clone(a[idx]) }]);
      }
      const out = { a: { l: a.length } };
      if (s.length) out.a.s = s;
      if (i.length) out.a.i = i;
      return out;
    }
    if (plain(a) && plain(b)) {
      const ops = [];
      const seen = new Set();
      for (const k of [...Object.keys(a), ...Object.keys(b)]) {
        if (seen.has(k)) continue;
        seen.add(k);
        if (!(k in a)) { ops.push([k, { x: 1 }]); continue; }
        if (!(k in b)) { ops.push([k, { v: clone(a[k]) }]); continue; }
        if (same(a[k], b[k])) continue;
        const sub = walk(a[k], b[k]);
        if (sub !== undefined) ops.push([k, sub]);
      }
      return ops.length ? { o: ops } : undefined;
    }
    return { v: a === undefined ? null : clone(a) };
  };
  return walk(before, after);
}

export function applyUndoPatch(current, op) {
  if (!plain(op)) return current;
  if (op.x === 1) return undefined;
  if ('v' in op) return clone(op.v);
  if (Array.isArray(op.o)) {
    const out = plain(current) ? { ...current } : {};
    for (const pair of op.o) {
      if (!Array.isArray(pair) || typeof pair[0] !== 'string') continue;
      if (['__proto__', 'constructor', 'prototype'].includes(pair[0])) continue;
      const value = applyUndoPatch(out[pair[0]], pair[1]);
      if (value === undefined) delete out[pair[0]];
      else out[pair[0]] = value;
    }
    return out;
  }
  if (plain(op.a)) {
    const out = Array.isArray(current) ? current.slice() : [];
    if (Array.isArray(op.a.s)) for (const pair of op.a.s) if (Array.isArray(pair)) out[pair[0]] = pair[1];
    if (Array.isArray(op.a.i)) for (const pair of op.a.i) if (Array.isArray(pair)) out[pair[0]] = applyUndoPatch(out[pair[0]], pair[1]);
    out.length = Number.isInteger(op.a.l) && op.a.l >= 0 ? op.a.l : out.length;
    return out;
  }
  return current;
}

function patchOpValid(op, depth = 0, budget = { n: 0 }) {
  if (depth > 16 || !plain(op)) return false;
  if (++budget.n > 20000) return false;
  const keys = Object.keys(op);
  if (keys.length !== 1) return false;
  const key = keys[0];
  if (key === 'x') return op.x === 1;
  if (key === 'v') return op.v !== undefined;
  if (key === 'o') {
    if (!Array.isArray(op.o) || op.o.length > 4000) return false;
    const seen = new Set();
    for (const pair of op.o) {
      if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || pair[0].length > 80 || seen.has(pair[0])) return false;
      if (['__proto__', 'constructor', 'prototype'].includes(pair[0])) return false;
      seen.add(pair[0]);
      if (!patchOpValid(pair[1], depth + 1, budget)) return false;
    }
    return true;
  }
  if (key === 'a') {
    const a = op.a;
    if (!plain(a) || Object.keys(a).some(k => !['l', 's', 'i'].includes(k))) return false;
    if (!Number.isInteger(a.l) || a.l < 0 || a.l > 100000) return false;
    if (a.s !== undefined) {
      if (!Array.isArray(a.s) || a.s.length > 4000) return false;
      for (const pair of a.s) {
        if (!Array.isArray(pair) || pair.length !== 2 || !Number.isInteger(pair[0]) || pair[0] < 0 || pair[0] > 100000 || (pair[1] !== null && typeof pair[1] === 'object')) return false;
      }
    }
    if (a.i !== undefined) {
      if (!Array.isArray(a.i) || a.i.length > 4000) return false;
      for (const pair of a.i) {
        if (!Array.isArray(pair) || pair.length !== 2 || !Number.isInteger(pair[0]) || pair[0] < 0 || pair[0] > 100000 || !patchOpValid(pair[1], depth + 1, budget)) return false;
      }
    }
    return true;
  }
  return false;
}

function undoValid(undo, bounds = HISTORY_BOUNDS) {
  if (!plain(undo) || Object.keys(undo).some(k => k !== 'h' && k !== 'p')) return false;
  if (typeof undo.h !== 'string' || !/^[0-9a-f]{8}$/.test(undo.h)) return false;
  if (undo.p === undefined || !patchOpValid(undo.p)) return false;
  return JSON.stringify(undo).length <= bounds.maxPatchBytes;
}

function cleanEntry(raw, bounds, clonePatches = true) {
  if (!plain(raw)) return null;
  const id = typeof raw.id === 'string' && /^h_\d+$/.test(raw.id) && raw.id.length <= 24 ? raw.id : '';
  if (!id) return null;
  const entry = {
    id,
    turn: Number.isInteger(raw.turn) && raw.turn >= 0 ? raw.turn : 0,
    at: cap(raw.at, 40),
    kind: HISTORY_KINDS.includes(raw.kind) ? raw.kind : 'auto',
    input: cap(raw.input, bounds.maxTextLength),
    reply: cap(raw.reply, bounds.maxTextLength),
    detail: cap(raw.detail, bounds.maxDetailLength),
    status: raw.status === 'undone' ? 'undone' : 'active'
  };
  if (entry.status === 'active' && raw.undo && undoValid(raw.undo, bounds)) entry.undo = clonePatches ? clone(raw.undo) : raw.undo;
  return entry;
}

export function sanitizeHistoryState(raw, bounds = HISTORY_BOUNDS, { clonePatches = true } = {}) {
  const out = emptyHistoryState();
  if (!plain(raw)) return out;
  out.nextId = Number.isInteger(raw.nextId) && raw.nextId >= 1 ? raw.nextId : 1;
  if (Array.isArray(raw.entries)) {
    for (const item of raw.entries.slice(0, bounds.maxEntries)) {
      const entry = cleanEntry(item, bounds, clonePatches);
      if (!entry) continue;
      out.entries.push(entry);
      const m = /^h_(\d+)$/.exec(entry.id);
      if (m) out.nextId = Math.max(out.nextId, Number(m[1]) + 1);
    }
  }
  let total = 0;
  for (const entry of out.entries) {
    if (!entry.undo) continue;
    const size = JSON.stringify(entry.undo).length;
    if (size > bounds.maxPatchBytes || total + size > bounds.maxTotalPatchBytes) delete entry.undo;
    else total += size;
  }
  return out;
}

export function validateHistoryState(raw, bounds = HISTORY_BOUNDS) {
  if (!plain(raw) || !Number.isInteger(raw.nextId) || raw.nextId < 1) return 'History state is invalid';
  if (!Array.isArray(raw.entries) || raw.entries.length > bounds.maxEntries) return 'History state is invalid';
  const ids = new Set();
  let total = 0;
  for (const entry of raw.entries) {
    if (!plain(entry) || typeof entry.id !== 'string' || !/^h_\d+$/.test(entry.id) || entry.id.length > 24 || ids.has(entry.id)) return 'History entry is invalid';
    ids.add(entry.id);
    if (!Number.isInteger(entry.turn) || entry.turn < 0 || typeof entry.at !== 'string' || entry.at.length > 40 || !HISTORY_KINDS.includes(entry.kind)) return 'History entry is invalid';
    if (typeof entry.input !== 'string' || entry.input.length > bounds.maxTextLength ||
      typeof entry.reply !== 'string' || entry.reply.length > bounds.maxTextLength ||
      typeof entry.detail !== 'string' || entry.detail.length > bounds.maxDetailLength) return 'History entry is invalid';
    if (entry.status !== 'active' && entry.status !== 'undone') return 'History entry is invalid';
    if (entry.undo !== undefined) {
      if (entry.status === 'undone' || !undoValid(entry.undo, bounds)) return 'History undo data is invalid';
      total += JSON.stringify(entry.undo).length;
      if (total > bounds.maxTotalPatchBytes) return 'History undo data is invalid';
    }
  }
  return null;
}

// Plain-English row copy for the History panel. UI text only, no reply logic.
export function historyEntryText(entry, featureName = null) {
  const turn = Number.isInteger(entry?.turn) ? entry.turn : 0;
  const input = entry?.input || '';
  const reply = entry?.reply || '';
  switch (entry?.kind) {
    case 'teach': return 'You taught "' + input + '" on turn ' + turn;
    case 'fix': return 'You fixed a reply to "' + input + '" on turn ' + turn;
    case 'guidance': return 'You added guidance to "' + input + '" on turn ' + turn;
    case 'feature': return featureName
      ? (reply === 'features' ? 'You changed learning features on turn ' + turn : 'You turned "' + featureName + '" ' + (reply === 'on' ? 'on' : 'off') + ' on turn ' + turn)
      : 'You changed a learning feature on turn ' + turn;
    case 'import': return 'You imported a backup on turn ' + turn;
    case 'restore': return 'A checkpoint was restored on turn ' + turn;
    default: return 'The brain learned "' + input + '" from chat on turn ' + turn;
  }
}
