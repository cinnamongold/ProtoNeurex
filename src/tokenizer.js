// Expandable learned subword tokenizer.
// - Token text is its exact surface string, so decode(encode(text)) === text.
// - IDs are assigned once and never change. New words and characters append.
// - Subword merges are induced from observed token streams (compression gain).
// - Serialized state is versioned and migrates forward without losing IDs.

export const SPECIALS = Object.freeze([
  { id: 0, text: '<pad>', kind: 'special' },
  { id: 1, text: '<bos>', kind: 'special' },
  { id: 2, text: '<eos>', kind: 'special' }
]);
export const PAD_ID = 0;
export const BOS_ID = 1;
export const EOS_ID = 2;
export const UNK_ID = -1;
export const TOKENIZER_VERSION = 2;

const WORD_RUN = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const WORD_LIKE = /^[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*$/u;

export function isWordLike(text) {
  return WORD_LIKE.test(text);
}

export class Tokenizer {
  constructor() {
    this.byText = new Map();
    this.tokens = [];
    this.merges = [];
    this.nextId = 0;
    for (const s of SPECIALS) this._push(s.text, s.kind, s.id);
    // Space and common single characters are not pre-seeded with words.
    this.observeTextCounts = new Map(); // pair text -> frequency (learned evidence)
    this._segVersion = 0;
    this._segCache = null;
  }

  _push(text, kind, forcedId) {
    const id = forcedId ?? this.nextId;
    if (id >= this.nextId) this.nextId = id + 1;
    const entry = { id, text, kind };
    this.tokens.push(entry);
    if (id >= 0) this.byText.set(text, entry);
    this._segVersion++;
    return entry;
  }

  // Id lookup and longest-match segmentation share one cache. The cache is
  // rebuilt only after the vocabulary changes, never per text or per token.
  _lookupCache() {
    if (this._segCache && this._segCache.version === this._segVersion) return this._segCache;
    const byFirst = new Map();
    const idMap = new Map();
    for (const t of this.tokens) {
      if (t.kind === 'special' || !t.text.length) continue;
      idMap.set(t.id, t);
      const first = String.fromCodePoint(t.text.codePointAt(0));
      if (!byFirst.has(first)) byFirst.set(first, []);
      byFirst.get(first).push(t);
    }
    for (const list of byFirst.values()) {
      list.sort((a, b) => b.text.length - a.text.length || a.id - b.id);
    }
    this._segCache = { version: this._segVersion, byFirst, idMap };
    return this._segCache;
  }

  get(id) {
    return this._lookupCache().idMap.get(id) || null;
  }

  get size() {
    return this.nextId;
  }

  has(text) {
    return this.byText.has(text);
  }

  // Add a character token on demand. Returns its stable id.
  ensureChar(ch) {
    const existing = this.byText.get(ch);
    if (existing) return existing.id;
    return this._push(ch, 'char').id;
  }

  // Register a word as a token. Existing tokens keep their id and kind.
  addWord(word) {
    if (!word) return null;
    const existing = this.byText.get(word);
    if (existing) return existing.id;
    if (!isWordLike(word)) {
      // Non-word chunks are learned as single characters.
      for (const ch of word) this.ensureChar(ch);
      return null;
    }
    return this._push(word, 'word').id;
  }

  // Learn surface material from user-confirmed text (never from guidance).
  learn(text) {
    const added = [];
    for (const ch of String(text)) {
      const had = this.byText.has(ch);
      this.ensureChar(ch);
      if (!had) added.push({ text: ch, kind: 'char' });
    }
    for (const m of String(text).matchAll(WORD_RUN)) {
      const had = this.byText.has(m[0]);
      if (m[0].length > 1) this.addWord(m[0]);
      if (!had) added.push({ text: m[0], kind: 'word' });
    }
    return added;
  }

  // Greedy longest-match segmentation. Unknown characters become char tokens
  // when learn=true, otherwise they map to UNK_ID (-1) and are reported.
  segment(text, { learn = false } = {}) {
    const str = String(text ?? '');
    let cache = this._lookupCache();
    const out = [];
    let i = 0;
    while (i < str.length) {
      const cp = str.codePointAt(i);
      const ch = String.fromCodePoint(cp);
      const list = cache.byFirst.get(ch);
      let matched = null;
      if (list) {
        for (const t of list) {
          if (str.startsWith(t.text, i)) { matched = t; break; }
        }
      }
      if (matched) {
        out.push({ id: matched.id, text: matched.text, kind: matched.kind, start: i, end: i + matched.text.length });
        i += matched.text.length;
        continue;
      }
      if (learn) {
        const id = this.ensureChar(ch);
        out.push({ id, text: ch, kind: 'char', start: i, end: i + ch.length });
        cache = this._lookupCache();
      } else {
        out.push({ id: UNK_ID, text: ch, kind: 'unknown', start: i, end: i + ch.length });
      }
      i += ch.length;
    }
    return out;
  }

  encode(text, options = {}) {
    return this.segment(text, options).map(t => t.id);
  }

  // Reversible: concatenation of token texts equals the original text.
  decode(ids) {
    let out = '';
    const idMap = this._lookupCache().idMap;
    for (const id of ids) {
      if (id === UNK_ID) { out += '\uFFFD'; continue; }
      const t = idMap.get(id);
      if (t && t.kind !== 'special') out += t.text;
    }
    return out;
  }

  // Record observed token pairs from a confirmed text for subword induction.
  // Whole words are learned as word tokens, and adjacent character pairs
  // inside each word run are counted so frequent fragments can become
  // subword tokens later.
  observe(text) {
    this.learn(text);
    const str = String(text ?? '');
    const pairs = dataPair(this);
    for (const m of str.matchAll(WORD_RUN)) {
      const chars = [...m[0]];
      for (let i = 0; i + 1 < chars.length; i++) {
        const a = this.ensureChar(chars[i]);
        const b = this.ensureChar(chars[i + 1]);
        const key = a + ':' + b;
        pairs.set(key, (pairs.get(key) || 0) + 1);
      }
    }
    return this.segment(text, { learn: true });
  }

  // Induce subword tokens from frequent observed adjacent pairs.
  // Compression gain: each merge replaces freq occurrences of 2 tokens with 1.
  induceSubwords({ minFrequency = 3, maxMerges = 8 } = {}) {
    const pairs = dataPair(this);
    const created = [];
    for (let step = 0; step < maxMerges; step++) {
      let bestKey = null, bestCount = 0;
      for (const [key, count] of pairs) {
        if (count < minFrequency) continue;
        if (count > bestCount) { bestCount = count; bestKey = key; }
      }
      if (!bestKey) break;
      const [aId, bId] = bestKey.split(':').map(Number);
      const a = this.tokens.find(t => t.id === aId), b = this.tokens.find(t => t.id === bId);
      pairs.delete(bestKey);
      if (!a || !b) continue;
      const text = a.text + b.text;
      const existing = this.byText.get(text);
      if (existing) {
        created.push({ id: existing.id, text, reused: true });
        continue;
      }
      if (text.length > 24) continue;
      const entry = this._push(text, 'subword');
      this.merges.push({ id: entry.id, a: aId, b: bId, text, count: bestCount });
      created.push({ id: entry.id, text, count: bestCount });
    }
    return created;
  }

  serialize() {
    return {
      version: TOKENIZER_VERSION,
      nextId: this.nextId,
      tokens: this.tokens.map(t => ({ id: t.id, text: t.text, kind: t.kind })),
      merges: this.merges.map(m => ({ ...m })),
      pairCounts: [...dataPair(this)].slice(0, 4096).map(([k, n]) => [k, n])
    };
  }

  // Migration is idempotent: migrate(migrate(x)) equals migrate(x).
  static migrate(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('Invalid tokenizer state');
    if (raw.version === 1) {
      // v1 stored only a character list. Characters keep their v1 order and
      // get ids 3..; later learn() calls append word/subword ids above them.
      const tk = new Tokenizer();
      const chars = Array.isArray(raw.chars) ? raw.chars : [];
      for (const ch of chars) if (typeof ch === 'string' && ch.length) tk.ensureChar(ch);
      return tk.serialize();
    }
    if (raw.version !== TOKENIZER_VERSION) throw new Error('Unknown tokenizer version ' + raw.version);
    const tk = new Tokenizer();
    tk.tokens = [];
    tk.byText.clear();
    tk.nextId = 0;
    const list = Array.isArray(raw.tokens) ? raw.tokens.slice() : [];
    list.sort((x, y) => x.id - y.id);
    for (const t of list) {
      if (!t || !Number.isInteger(t.id) || t.id < 0 || typeof t.text !== 'string') throw new Error('Bad token entry');
      if (t.id < tk.nextId) throw new Error('Duplicate token id');
      tk._push(t.text, t.kind || 'char', t.id);
    }
    tk.nextId = Math.max(tk.nextId, Number.isInteger(raw.nextId) ? raw.nextId : 0);
    tk.merges = Array.isArray(raw.merges) ? raw.merges.filter(m => m && Number.isInteger(m.id)).map(m => ({ ...m })) : [];
    const pairMap = dataPair(tk);
    if (Array.isArray(raw.pairCounts)) {
      for (const row of raw.pairCounts.slice(0, 4096)) {
        if (Array.isArray(row) && typeof row[0] === 'string' && Number.isFinite(row[1]) && row[1] > 0) {
          pairMap.set(row[0], Math.min(1e9, row[1]));
        }
      }
    }
    return tk.serialize();
  }

  static from(raw) {
    const state = Tokenizer.migrate(raw);
    const tk = new Tokenizer();
    tk.tokens = state.tokens.map(t => ({ ...t }));
    tk.byText = new Map(tk.tokens.map(t => [t.text, t]));
    tk.nextId = state.nextId;
    tk.merges = state.merges.map(m => ({ ...m }));
    dataPair(tk).clear();
    for (const [k, n] of state.pairCounts) dataPair(tk).set(k, n);
    return tk;
  }
}

const pairStore = new WeakMap();
function dataPair(tk) {
  if (!pairStore.has(tk)) pairStore.set(tk, new Map());
  return pairStore.get(tk);
}
