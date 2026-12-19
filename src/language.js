// Derived learned-language state. Everything here is rebuilt from the
// authoritative experience store plus the tokenizer, so corrections never
// double-count and no second copy of user knowledge exists.

import { BOS_ID, EOS_ID, UNK_ID } from './tokenizer.js';

export class LanguageModel {
  constructor(tokenizer) {
    this.tokenizer = tokenizer;
    this.reset();
  }

  reset() {
    this.docs = [];                 // one derived document per dialogue experience
    this.unigram = new Map();
    this.bigram = new Map();        // "a|b" -> weight
    this.trigram = new Map();       // "a|b|c" -> weight
    this.cont = new Map();          // prevId -> Map(nextId -> weight)
    this.inputReply = new Map();    // input key -> Map(reply key -> weight)
    this.replyInput = new Map();
    this.concepts = new Map();      // token key -> Map(neighbor key -> weight)
    this.templates = [];            // substitution structures from aligned examples
    this.guidanceAssoc = new Map(); // guidance key -> Map(reply key -> weight)
    this.guidanceDocs = new Map();  // guidance key -> Set(experience id)
    this.equivParent = new Map();   // canonical surface key -> parent key
    this.vocabKeys = new Set();     // canonical reply/input keys observed
    this.totals = { experiences: 0, replyTokens: 0, templates: 0, guidanceRecords: 0 };
  }

  // --- equivalence union-find -------------------------------------------
  _root(key) {
    let x = key;
    while (this.equivParent.has(x) && this.equivParent.get(x) !== x) x = this.equivParent.get(x);
    return x;
  }

  addEquivalence(a, b) {
    const ra = this._root(a), rb = this._root(b);
    if (ra !== rb) this.equivParent.set(ra, rb);
  }

  canonKey(surface) {
    return this._root(String(surface).toLowerCase());
  }

  // Segment text for matching. Unknown word runs stay as one provisional
  // token (id UNK) so an unseen or invented word such as "neo" aligns with a
  // slot learned from known words instead of splitting into characters.
  tokens(text) {
    const chunks = String(text ?? '').match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*|[^\p{L}\p{N}]+/gu) || [];
    const out = [];
    for (const chunk of chunks) {
      const isWord = /^[\p{L}\p{N}]/u.test(chunk);
      if (isWord) {
        const known = this.tokenizer.byText.get(chunk);
        out.push({ id: known ? known.id : UNK_ID, text: chunk, key: this.canonKey(chunk) });
      } else {
        for (const t of this.tokenizer.segment(chunk, { learn: false })) {
          out.push({ id: t.id, text: t.text, key: this.canonKey(t.text) });
        }
      }
    }
    return out;
  }

  keyList(text) {
    return this.tokens(text).map(t => t.key);
  }

  keyString(text) {
    return this.keyList(text).join(' ');
  }

  // --- rebuild from the store -------------------------------------------
  rebuild(store) {
    this.reset();
    const records = store.all();
    // Equivalences first so canonical keys are consistent everywhere.
    for (const rec of records) {
      if (rec.kind === 'equivalence') {
        const a = rec.a.toLowerCase(), b = rec.b.toLowerCase();
        if (!this.equivParent.has(a)) this.equivParent.set(a, a);
        if (!this.equivParent.has(b)) this.equivParent.set(b, b);
        this.addEquivalence(a, b);
      }
    }
    for (const rec of records) {
      if (rec.kind === 'equivalence') continue;
      this._addExperience(rec);
    }
    // Structural support: how many distinct experiences share one pattern.
    const byPattern = new Map();
    for (const tpl of this.templates) {
      if (!byPattern.has(tpl.pattern)) byPattern.set(tpl.pattern, new Set());
      byPattern.get(tpl.pattern).add(tpl.experienceId);
    }
    for (const tpl of this.templates) tpl.patternSupport = byPattern.get(tpl.pattern).size;
    this.totals.experiences = this.docs.length;
    this.totals.templates = this.templates.length;
    this.totals.guidanceRecords = this.docs.filter(d => d.guidanceKeys.length).length;
    return this;
  }

  _inc(map, key, weight) {
    map.set(key, (map.get(key) || 0) + weight);
    return map.get(key);
  }

  _inc2(map, outer, inner, weight) {
    let innerMap = map.get(outer);
    if (!innerMap) { innerMap = new Map(); map.set(outer, innerMap); }
    innerMap.set(inner, (innerMap.get(inner) || 0) + weight);
  }

  _addExperience(rec) {
    const weight = 1 + Math.log(Math.max(1, rec.support || 1));
    const inToks = this.tokens(rec.input);
    const outToks = this.tokens(rec.reply);
    const ctxToks = rec.context?.after ? this.tokens(rec.context.after) : [];
    const guidanceToks = rec.guidance?.length ? this.tokens(rec.guidance.map(g => g.text).join(' ')) : [];
    const validOut = outToks.filter(t => t.id !== UNK_ID);
    const outKeys = validOut.map(t => t.key);
    const outIds = validOut.map(t => t.id);
    const inKeys = inToks.map(t => t.key);
    const inIds = inToks.filter(t => t.id !== UNK_ID).map(t => t.id);
    const guidanceKeys = [...new Set(guidanceToks.map(t => t.key))];
    const doc = {
      id: rec.id,
      rec,
      inputKeys: inKeys,
      replyKeys: outKeys,
      inputIds: inIds,
      replyIds: outIds,
      replyTokens: outToks,
      guidanceKeys,
      contextKey: ctxToks.map(t => t.key).join(' '),
      contextKeys: [...new Set(ctxToks.map(t => t.key))],
      weight
    };
    if (outKeys.length === 0) return;
    this.docs.push(doc);
    this.totals.replyTokens += outKeys.length;

    // N-grams with boundary markers.
    const seq = [BOS_ID, ...outIds, EOS_ID];
    for (let i = 0; i < seq.length; i++) {
      this._inc(this.unigram, 'u:' + seq[i], weight);
      if (i + 1 < seq.length) {
        this._inc2(this.cont, seq[i], seq[i + 1], weight);
        this._inc(this.bigram, seq[i] + '|' + seq[i + 1], weight);
      }
      if (i + 2 < seq.length) {
        this._inc(this.trigram, seq[i] + '|' + seq[i + 1] + '|' + seq[i + 2], weight);
      }
    }
    // Input -> reply associations (translation evidence).
    for (const ik of new Set(inKeys)) {
      const r = 'r:' + ik;
      for (const ok of new Set(outKeys)) {
        this._inc2(this.inputReply, r, ok, weight);
        this._inc2(this.replyInput, ok, ik, weight);
        this.vocabKeys.add(ok);
      }
    }
    for (const ik of new Set(inKeys)) this.vocabKeys.add(ik);
    // Distributional co-occurrence over the full exchange.
    const allKeys = [...inKeys, ...outKeys];
    for (let i = 0; i < allKeys.length; i++) {
      for (let j = Math.max(0, i - 3); j <= Math.min(allKeys.length - 1, i + 3); j++) {
        if (i === j || allKeys[i] === allKeys[j]) continue;
        this._inc2(this.concepts, allKeys[i], allKeys[j], weight);
      }
    }
    // Structural templates: input token appearing exactly once in the reply
    // becomes a replaceable slot. No grammar or word list is involved.
    for (let j = 0; j < inKeys.length; j++) {
      const token = inKeys[j];
      if (!token) continue;
      const hits = outKeys.map((k, i) => (k === token ? i : -1)).filter(i => i >= 0);
      if (hits.length !== 1) continue;
      const pattern = inKeys.slice();
      pattern[j] = '*';
      this.templates.push({
        experienceId: rec.id,
        pattern: pattern.join(' '),
        patternKeys: pattern,
        slotPos: j,
        slotKey: token,
        replySlotIndex: hits[0],
        replyTokens: outToks.map(t => t.text),
        replyKeys: outKeys,
        support: rec.support || 1,
        weight,
        guidanceKeys
      });
    }
    // Guidance -> reply associations (learned evidence, not instructions).
    if (guidanceKeys.length) {
      for (const g of guidanceKeys) {
        if (!this.guidanceDocs.has(g)) this.guidanceDocs.set(g, new Set());
        this.guidanceDocs.get(g).add(rec.id);
        for (const ok of new Set(outKeys)) this._inc2(this.guidanceAssoc, g, ok, weight);
      }
    }
  }

  // --- similarity helpers ------------------------------------------------
  dice(a, b) {
    const A = new Set(a), B = new Set(b);
    if (!A.size || !B.size) return 0;
    let shared = 0;
    for (const x of A) if (B.has(x)) shared++;
    return (2 * shared) / (A.size + B.size);
  }

  conceptVector(keys) {
    const vec = new Map();
    for (const k of new Set(keys)) {
      const neighbors = this.concepts.get(k);
      if (neighbors) for (const [n, w] of neighbors) vec.set(n, (vec.get(n) || 0) + Math.log1p(w));
    }
    return vec;
  }

  cosineMaps(a, b) {
    if (!a.size || !b.size) return 0;
    let dot = 0, na = 0, nb = 0;
    for (const [k, v] of a) { na += v * v; if (b.has(k)) dot += v * b.get(k); }
    for (const v of b.values()) nb += v * v;
    return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
  }

  // Relevance of an experience to the current input and prior turn.
  relevance(doc, inputKeys, inputConcept, prevKeys) {
    const lexical = this.dice(inputKeys, doc.inputKeys);
    const concept = this.cosineMaps(inputConcept, this.conceptVector(doc.inputKeys.concat(doc.replyKeys))) ;
    const prevDice = prevKeys?.length ? this.dice(prevKeys, doc.contextKeys) : 0;
    let contextScore = 0;
    if (doc.contextKey) {
      // Scoped examples only count when the preceding context matches.
      const contextMatch = prevKeys?.length ? this.dice(prevKeys, doc.contextKeys) : 0;
      if (contextMatch < 0.5) return { score: 0, lexical, concept, contextScore: 0, scoped: true, eligible: false };
      contextScore = contextMatch;
    }
    const score = lexical * 1.0 + concept * 0.35 + prevDice * 0.25 + contextScore * 0.5;
    return { score, lexical, concept, contextScore, scoped: !!doc.contextKey, eligible: true };
  }

  // Substitution candidates from structural templates.
  matchTemplates(inputKeys) {
    const results = [];
    for (const tpl of this.templates) {
      if (tpl.patternKeys.length !== inputKeys.length) continue;
      let mismatch = -1, ok = true;
      for (let i = 0; i < inputKeys.length; i++) {
        if (tpl.patternKeys[i] === '*') { mismatch = i; continue; }
        if (tpl.patternKeys[i] !== inputKeys[i]) { ok = false; break; }
      }
      if (!ok || mismatch !== tpl.slotPos) continue;
      const newKey = inputKeys[tpl.slotPos];
      if (!newKey || newKey === tpl.slotKey) continue; // exact match handled as reuse
      results.push({ tpl, newKey });
    }
    return results;
  }

  applyTemplate(tpl, replacementText) {
    const tokens = tpl.replyTokens.slice();
    const original = tokens[tpl.replySlotIndex] || '';
    let rep = replacementText;
    if (original && /^\p{Lu}/u.test(original) && rep && /^\p{Ll}/u.test(rep)) {
      rep = rep[0].toUpperCase() + rep.slice(1);
    }
    tokens[tpl.replySlotIndex] = rep;
    return tokens.join('');
  }

  // Next-token distribution over the learned reply transitions.
  transitions(prev2, prev1, limit = 16) {
    const out = new Map();
    if (prev2 !== null && prev1 !== null) {
      for (const [key, w] of this.trigram) {
        const parts = key.split('|');
        if (+parts[0] === prev2 && +parts[1] === prev1) this._inc(out, +parts[2], w);
      }
    }
    if (!out.size && prev1 !== null) {
      const row = this.cont.get(prev1);
      if (row) for (const [next, w] of row) this._inc(out, next, w);
    }
    return [...out].sort((a, b) => b[1] - a[1]).slice(0, limit);
  }

  guidanceScore(candidateKeys, guidanceKeys) {
    if (!guidanceKeys.length || !candidateKeys.length) return 0;
    let sum = 0;
    const cand = new Set(candidateKeys);
    for (const g of guidanceKeys) {
      const row = this.guidanceAssoc.get(g);
      if (!row) continue;
      for (const k of cand) if (row.has(k)) sum += Math.log1p(row.get(k));
    }
    return sum / (Math.sqrt(candidateKeys.length) * (1 + Math.sqrt(guidanceKeys.length)));
  }
}
