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
export const TOKENIZER_VERSION = 3;

const WORD_RUN = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const WORD_LIKE = /^[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*$/u;

export function isWordLike(text) {
  return WORD_LIKE.test(text);
}

export class Tokenizer {
  constructor(options = {}) {
    this.byText = new Map();
    this.tokens = [];
    this.merges = [];
    this.nextId = 0;
    for (const s of SPECIALS) this._push(s.text, s.kind, s.id);
    // Word-type frequencies feed iterative subword induction. They are bounded
    // so long sessions keep a fixed memory budget.
    this.wordFreq = new Map();
    this.observations = 0;
    this.lastAutoMerges = [];
    this.lastRejected = [];
    this.rejectedMerges = [];
    this.auto = {
      enabled: options.autoSubwords !== false,
      interval: Number.isInteger(options.autoInterval) && options.autoInterval > 0 ? options.autoInterval : 8,
      minFrequency: Number.isInteger(options.autoMinFrequency) && options.autoMinFrequency > 0 ? options.autoMinFrequency : 3,
      maxMerges: Number.isInteger(options.autoMaxMerges) && options.autoMaxMerges > 0 ? options.autoMaxMerges : 6
    };
    this.observeTextCounts = new Map(); // pair text -> frequency (legacy counter)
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

  // Record one observed text. Whole words become word tokens and their
  // character/subword sequences feed pair counts. Every auto interval the
  // tokenizer runs one bounded iterative merge pass over the observed word
  // types, so induction advances online without a manual call.
  observe(text, { auto = true } = {}) {
    this.learn(text);
    const str = String(text ?? '');
    const pairs = dataPair(this);
    for (const m of str.matchAll(WORD_RUN)) {
      const word = m[0];
      this.wordFreq.set(word, (this.wordFreq.get(word) || 0) + 1);
      const chars = [...word];
      for (let i = 0; i + 1 < chars.length; i++) {
        const a = this.ensureChar(chars[i]);
        const b = this.ensureChar(chars[i + 1]);
        const key = a + ':' + b;
        pairs.set(key, (pairs.get(key) || 0) + 1);
      }
    }
    if (this.wordFreq.size > 2048) {
      const kept = [...this.wordFreq.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 1536);
      this.wordFreq = new Map(kept);
    }
    this.observations++;
    this.lastAutoMerges = [];
    if (auto && this.auto.enabled && this.observations % this.auto.interval === 0) {
      this.lastAutoMerges = this.induceSubwords({
        minFrequency: this.auto.minFrequency,
        maxMerges: this.auto.maxMerges,
        trigger: 'auto'
      });
    }
    return this.segment(text, { learn: true });
  }

  // Greedy decomposition of a word into existing character and subword
  // tokens only. Whole-word tokens are skipped so repeated words can expose
  // shared fragments instead of hiding behind the whole-word token.
  _pieceTokens(word) {
    const str = String(word ?? '');
    const out = [];
    let i = 0;
    while (i < str.length) {
      const cp = str.codePointAt(i);
      const ch = String.fromCodePoint(cp);
      const list = this._lookupCache().byFirst.get(ch) || [];
      let match = null;
      for (const t of list) {
        if (t.kind !== 'char' && t.kind !== 'subword') continue;
        if (!str.startsWith(t.text, i)) continue;
        if (!match || t.text.length > match.text.length || (t.text.length === match.text.length && t.id < match.id)) match = t;
      }
      if (match) {
        out.push(match);
        i += match.text.length;
        continue;
      }
      const id = this.ensureChar(ch);
      const token = this.byText.get(ch);
      out.push(token || { id, text: ch, kind: 'char' });
      i += ch.length;
    }
    return out;
  }

  pieces(word) {
    return this._pieceTokens(word).map(t => ({ id: t.id, text: t.text, kind: t.kind, subword: t.kind === 'subword' }));
  }

  setAutoSubwords(enabled) {
    this.auto = { ...this.auto, enabled: !!enabled };
    return this;
  }

  // Shared prefix of subword pieces between two surface strings. Only pieces
  // learned by induction (kind 'subword', at least two characters) count, so
  // single characters cannot inflate the score.
  subwordSimilarity(a, b) {
    if (a === b) return { score: 1, sharedChars: [...String(a)].length, sharedPieces: [] };
    if (!a || !b) return { score: 0, sharedChars: 0, sharedPieces: [] };
    const pa = this._pieceTokens(a), pb = this._pieceTokens(b);
    let sharedChars = 0;
    const sharedPieces = [];
    const n = Math.min(pa.length, pb.length);
    for (let i = 0; i < n; i++) {
      if (pa[i].text !== pb[i].text) break;
      if (pa[i].kind === 'subword' && [...pa[i].text].length >= 2) {
        sharedChars += [...pa[i].text].length;
        if (!sharedPieces.includes(pa[i].text)) sharedPieces.push(pa[i].text);
      }
    }
    const minLen = Math.min([...String(a)].length, [...String(b)].length) || 1;
    return { score: Math.min(1, sharedChars / minLen), sharedChars, sharedPieces };
  }

  // Induce subword tokens with iterative merges over observed word types.
  // Each step re-reads the current character/subword decomposition, so a new
  // merge can take part in later merges in the same pass. Candidates carry
  // frequency, compression gain (tokens saved), and contextual evidence
  // (distinct neighbor contexts and word types). A stem-prefix interpretation
  // guard rejects fragments that compress well only as suffixes or interior
  // pieces: merging those would block shared-prefix interpretation of related
  // words, so the gain is rejected even when it is the highest-frequency pair.
  induceSubwords({ minFrequency = 3, maxMerges = 8, trigger = 'manual' } = {}) {
    const created = [];
    const rejected = [];
    const skipped = new Set();
    for (let step = 0; step < maxMerges; step++) {
      const stats = this._pairStats();
      const ranked = [...stats.values()]
        .filter(s => !skipped.has(s.key) && s.frequency >= minFrequency)
        .sort((a, b) => b.score - a.score || b.frequency - a.frequency || a.order - b.order);
      if (!ranked.length) break;
      let chosen = null, reused = false;
      for (const cand of ranked) {
        const idMap = this._lookupCache().idMap;
        const a = idMap.get(cand.aId), b = idMap.get(cand.bId);
        if (!a || !b) { skipped.add(cand.key); continue; }
        // Repeating a token with itself only doubles it; it does not expose new
        // shared fragments, so it is skipped as a merge candidate.
        if (cand.aId === cand.bId) { skipped.add(cand.key); continue; }
        const text = a.text + b.text;
        const existing = this.byText.get(text);
        if (existing) {
          skipped.add(cand.key);
          created.push({ id: existing.id, text, reused: true });
          reused = true;
          break;
        }
        if ([...text].length > 24) { skipped.add(cand.key); continue; }
        const guard = this._interpretationGuard(cand);
        if (!guard.ok) {
          skipped.add(cand.key);
          const reject = {
            key: cand.key, a: cand.aId, b: cand.bId, text,
            count: cand.frequency, frequency: cand.frequency,
            compressionGain: cand.compressionGain, contexts: cand.contexts,
            prefixTypes: cand.prefixTypes, suffixTypes: cand.suffixTypes, interiorTypes: cand.interiorTypes,
            wordTypes: cand.wordTypes, score: +cand.score.toFixed(4),
            reason: guard.reason, trigger, at: this.observations
          };
          rejected.push(reject);
          this.rejectedMerges.push(reject);
          if (this.rejectedMerges.length > 128) this.rejectedMerges = this.rejectedMerges.slice(-128);
          continue;
        }
        chosen = { cand, text, guard };
        break;
      }
      if (reused) continue;
      if (!chosen) break;
      const { cand, text, guard } = chosen;
      skipped.add(cand.key);
      const entry = this._push(text, 'subword');
      const merge = {
        id: entry.id, a: cand.aId, b: cand.bId, text,
        count: cand.frequency, frequency: cand.frequency,
        compressionGain: cand.compressionGain, contexts: cand.contexts,
        contextDiversity: cand.contextDiversity, wordTypes: cand.wordTypes,
        prefixTypes: cand.prefixTypes, suffixTypes: cand.suffixTypes, interiorTypes: cand.interiorTypes,
        score: +cand.score.toFixed(4), interpretation: guard.ratio,
        trigger, at: this.observations
      };
      this.merges.push(merge);
      created.push({ ...merge });
    }
    this.lastRejected = rejected;
    return created;
  }

  // Prefix stems are what let related words share interpretable pieces. A
  // fragment is accepted when it starts most word types it occurs in; suffixes
  // and interior fragments are rejected so compression cannot erase stems.
  // Interior fragments are allowed when they can sit inside a shared stem (for
  // example a stem piece before a final consonant). A fragment that lives
  // mostly at the ends of several different words is a suffix paradigm: it
  // compresses those words but cannot interpret a held-out related form.
  _interpretationGuard(cand) {
    const ratio = +((cand.prefixTypes + cand.interiorTypes) / Math.max(1, cand.wordTypes)).toFixed(3);
    if (cand.prefixTypes === 0 && cand.interiorTypes === 0) return { ok: false, reason: 'suffix-only', ratio };
    if (cand.suffixTypes >= 2 && cand.suffixTypes > cand.prefixTypes + cand.interiorTypes && cand.suffixTypes / Math.max(1, cand.wordTypes) >= 0.5) {
      return { ok: false, reason: 'suffix-dominant', ratio };
    }
    return { ok: true, reason: cand.prefixTypes ? 'prefix-stem' : 'interior-stem', ratio };
  }

  // Pair evidence over observed word types: frequency, compression gain in
  // tokens saved, distinct neighbor contexts, word-type count and prefix /
  // suffix position counts. Ranking combines frequency with context evidence.
  _pairStats() {
    const stats = new Map();
    for (const [word, freq] of this.wordFreq) {
      if (!isWordLike(word) || [...word].length < 2) continue;
      const seq = this._pieceTokens(word);
      for (let i = 0; i + 1 < seq.length; i++) {
        const key = seq[i].id + ':' + seq[i + 1].id;
        let s = stats.get(key);
        if (!s) {
          s = {
            key, aId: seq[i].id, bId: seq[i + 1].id,
            frequency: 0, contextsSet: new Set(), prefixTypesSet: new Set(), suffixTypesSet: new Set(), interiorTypesSet: new Set(), wordTypesSet: new Set()
          };
          stats.set(key, s);
        }
        s.frequency += freq;
        const left = i > 0 ? seq[i - 1].id : '^';
        const right = i + 2 < seq.length ? seq[i + 2].id : '$';
        s.contextsSet.add(left + '|' + right);
        s.wordTypesSet.add(word);
        if (i === 0) s.prefixTypesSet.add(word);
        if (i + 2 === seq.length) s.suffixTypesSet.add(word);
        if (i > 0 && i + 2 < seq.length) s.interiorTypesSet.add(word);
      }
    }
    const out = new Map();
    let order = 0;
    for (const [key, s] of stats) {
      const contexts = s.contextsSet.size;
      const wordTypes = s.wordTypesSet.size;
      const compressionGain = s.frequency;
      const score = s.frequency * (1 + 0.25 * Math.log1p(contexts));
      out.set(key, {
        key, aId: s.aId, bId: s.bId, order: order++,
        frequency: s.frequency, compressionGain,
        contexts, contextDiversity: +(contexts / Math.max(1, wordTypes)).toFixed(3),
        wordTypes, prefixTypes: s.prefixTypesSet.size, suffixTypes: s.suffixTypesSet.size, interiorTypes: s.interiorTypesSet.size,
        score
      });
    }
    return out;
  }

  _piecePairs() {
    const pairs = new Map();
    for (const [key, s] of this._pairStats()) pairs.set(key, s.frequency);
    return pairs;
  }

  subwordReport() {
    return {
      learned: this.merges.map(m => ({ ...m })),
      rejected: this.rejectedMerges.map(r => ({ ...r })),
      candidates: [...this._pairStats().values()].map(s => ({ ...s }))
    };
  }

  serialize() {
    return {
      version: TOKENIZER_VERSION,
      nextId: this.nextId,
      tokens: this.tokens.map(t => ({ id: t.id, text: t.text, kind: t.kind })),
      merges: this.merges.map(m => ({ ...m })),
      rejectedMerges: this.rejectedMerges.slice(-64).map(r => ({ ...r })),
      pairCounts: [...dataPair(this)].slice(0, 4096).map(([k, n]) => [k, n]),
      observations: this.observations,
      wordFreq: [...this.wordFreq].slice(0, 2048).map(([w, n]) => [w, n])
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
    if (raw.version !== 2 && raw.version !== TOKENIZER_VERSION) throw new Error('Unknown tokenizer version ' + raw.version);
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
    tk.rejectedMerges = Array.isArray(raw.rejectedMerges) ? raw.rejectedMerges.filter(r => r && typeof r.text === 'string').slice(-64).map(r => ({ ...r })) : [];
    tk.observations = Number.isInteger(raw.observations) && raw.observations >= 0 ? raw.observations : 0;
    if (Array.isArray(raw.wordFreq)) {
      for (const row of raw.wordFreq.slice(0, 2048)) {
        if (Array.isArray(row) && typeof row[0] === 'string' && row[0] && Number.isFinite(row[1]) && row[1] > 0) {
          tk.wordFreq.set(row[0], Math.min(1e9, row[1]));
        }
      }
    } else {
      // v2 migration: reconstruct deterministic word-type counts from the
      // learned word tokens so future auto passes still see a corpus.
      for (const t of tk.tokens) {
        if (t.kind === 'word' && t.text) tk.wordFreq.set(t.text, 1);
      }
    }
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
    tk.rejectedMerges = (state.rejectedMerges || []).map(r => ({ ...r }));
    tk.observations = state.observations;
    tk.wordFreq = new Map(state.wordFreq.map(([w, n]) => [w, n]));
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
