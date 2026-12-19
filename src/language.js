// Derived learned-language state. Everything here is rebuilt from the
// authoritative experience store plus the tokenizer, so corrections never
// double-count and no second copy of user knowledge exists.

import { BOS_ID, EOS_ID, UNK_ID } from './tokenizer.js';
import { extractRewriteRules, alignmentTokens } from './differential.js';
import { FEATURE_DEFAULTS, normalizeFeatureFlags, sparseCosine, topEntries } from './features.js';

export class LanguageModel {
  constructor(tokenizer, features = null) {
    this.tokenizer = tokenizer;
    this.features = normalizeFeatureFlags({ ...FEATURE_DEFAULTS, ...(features || {}) });
    this.reset();
  }

  setFeatures(features) {
    this.features = normalizeFeatureFlags({ ...this.features, ...(features || {}) });
    if (this.docs.length) this._invalidateDerived();
    return this.features;
  }

  _invalidateDerived() {
    this._caches.key.clear();
    this._conceptsDirty = true;
    this._sensesDirty = true;
    this._abstractionsDirty = true;
    this._relationsDirty = true;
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
    this.templates = [];            // single-slot substitution structures from aligned examples
    this.frames = [];               // multi-slot position frames from aligned examples
    this.contextAssoc = new Map();  // context key -> Map(reply key -> weight)
    this.guidanceAssoc = new Map(); // guidance key -> Map(reply key -> weight)
    this.guidanceDocs = new Map();  // guidance key -> Set(experience id)
    this.guidanceInput = new Map(); // guidance key -> Map(input key -> weight)
    this.guidanceStats = new Map(); // guidance key -> outcome statistics (distinct docs)
    this._caches = { ngram: new Map(), key: new Map() };
    this._conceptRaw = new Map();
    this._conceptDocs = new Map();
    this._conceptsDirty = true;
    this._sensesDirty = true;
    this._abstractionsDirty = true;
    this._relationsDirty = true;
    this.senses = new Map();
    this.senseReply = new Map();
    this._senseOfDoc = new Map();
    this.abstractions = [];
    this.abstractOf = new Map();
    this.relations = [];
    this.equivParent = new Map();   // canonical surface key -> parent key
    this.vocabKeys = new Set();     // canonical reply/input keys observed
    this.editRules = [];            // learned differential rewrite evidence
    this.correctionStats = { corrections: 0, rules: 0, minor: 0, major: 0, punctuation: 0 };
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

  // Same tokenization as tokens(), with surface offsets and canonical keys.
  tokensWithOffsets(text) {
    const str = String(text ?? '');
    const out = [];
    for (const m of str.matchAll(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*|[^\p{L}\p{N}]+/gu)) {
      const chunk = m[0];
      const base = m.index ?? 0;
      if (/^[\p{L}\p{N}]/u.test(chunk)) {
        const known = this.tokenizer.byText.get(chunk);
        out.push({ id: known ? known.id : UNK_ID, text: chunk, key: this.canonKey(chunk), start: base, end: base + chunk.length });
      } else {
        let filled = 0;
        for (const t of this.tokenizer.segment(chunk, { learn: false })) {
          const s = base + (Number.isInteger(t.start) ? t.start : filled);
          const e = base + (Number.isInteger(t.end) ? t.end : filled + t.text.length);
          out.push({ id: t.id, text: t.text, key: this.canonKey(t.text), start: s, end: e });
          filled += t.text.length;
        }
      }
    }
    return out;
  }

  keyList(text) {
    return this.tokens(text).map(t => t.key);
  }

  contentKeys(keys) {
    return (keys || []).filter(k => k && k.trim());
  }

  // Distributional concept model (feature 02). Raw co-occurrence counts are
  // converted lazily to positive PMI weights when the feature is on; with the
  // feature off the raw weighted counts are exposed (the Phase 1-3 baseline).
  ensureConcepts() {
    if (!this._conceptsDirty) return this.concepts;
    this._conceptsDirty = false;
    const out = new Map();
    const raw = this._conceptRaw;
    if (!this.features.distributionalConcepts) {
      for (const [a, row] of raw) if (row.size) out.set(a, new Map(row));
      this.concepts = out;
      return this.concepts;
    }
    let total = 0;
    const rowSum = new Map(), colSum = new Map();
    for (const [a, row] of raw) {
      for (const [b, w] of row) {
        total += w;
        rowSum.set(a, (rowSum.get(a) || 0) + w);
        colSum.set(b, (colSum.get(b) || 0) + w);
      }
    }
    if (total <= 0) { this.concepts = out; return this.concepts; }
    for (const [a, row] of raw) {
      const outRow = new Map();
      for (const [b, w] of row) {
        const pmi = Math.log((w * total) / ((rowSum.get(a) || 1) * (colSum.get(b) || 1)));
        if (pmi > 0) outRow.set(b, +pmi.toFixed(6));
      }
      if (outRow.size) out.set(a, outRow);
    }
    this.concepts = out;
    return this.concepts;
  }

  _isLexicalKey(k) {
    return typeof k === 'string' && !!k.trim() && /[\p{L}\p{N}]/u.test(k);
  }

  // Dynamic sense separation (feature 03). For each input key, occurrence
  // contexts across exchanges are grouped by context cosine. A key gets
  // senses only when its occurrences actually split into two or more context
  // clusters; each sense stores a context prototype, document ids and reply
  // token weights learned from its occurrences.
  ensureSenses() {
    if (!this._sensesDirty) return this.senses;
    this._sensesDirty = false;
    this.senses = new Map();
    this.senseReply = new Map();
    this._senseOfDoc = new Map();
    if (!this.features.senseSeparation) return this.senses;
    const maxSenses = 4, minCosine = 0.5, maxKeys = 180;
    const occByKey = new Map();
    for (const doc of this.docs) {
      const inLex = [...new Set(doc.inputKeys.filter(k => this._isLexicalKey(k)))].slice(0, 12);
      if (!inLex.length) continue;
      const outLex = [...new Set(doc.replyKeys.filter(k => this._isLexicalKey(k)))].slice(0, 16);
      const all = [...new Set([...inLex, ...outLex])];
      for (const key of inLex) {
        const neighbors = new Map();
        for (const k of all) if (k !== key) neighbors.set(k, doc.weight || 1);
        let list = occByKey.get(key);
        if (!list) { list = []; occByKey.set(key, list); }
        list.push({ docId: doc.id, neighbors, replyKeys: outLex, weight: doc.weight || 1 });
      }
    }
    const keys = [...occByKey.keys()]
      .sort((a, b) => occByKey.get(b).length - occByKey.get(a).length || a.localeCompare(b))
      .slice(0, maxKeys);
    for (const key of keys) {
      const occs = occByKey.get(key);
      if (occs.length < 2) continue;
      const clusters = [];
      for (const occ of occs) {
        let best = null, bestSim = -1;
        for (const c of clusters) {
          const sim = sparseCosine(occ.neighbors, c.sum);
          if (sim > bestSim) { bestSim = sim; best = c; }
        }
        let cluster = best && bestSim >= minCosine ? best : null;
        if (!cluster) {
          if (clusters.length < maxSenses) {
            cluster = { sum: new Map(), docs: new Set(), occurrences: [], replyWeights: new Map() };
            clusters.push(cluster);
          } else {
            cluster = best;
          }
        }
        for (const [n, w] of occ.neighbors) cluster.sum.set(n, (cluster.sum.get(n) || 0) + w);
        cluster.docs.add(occ.docId);
        cluster.occurrences.push(occ);
        for (const rk of occ.replyKeys) cluster.replyWeights.set(rk, (cluster.replyWeights.get(rk) || 0) + occ.weight);
      }
      if (clusters.length < 2) continue;
      const list = clusters.map((c, i) => {
        const id = 'sense:' + key + ':' + i;
        for (const d of c.docs) this._senseOfDoc.set(key + '|' + d, id);
        this.senseReply.set(id, new Map(c.replyWeights));
        return {
          id, key, prototype: c.sum,
          prototypeTop: topEntries(c.sum, 6).map(([k, w]) => ({ key: k, weight: +w.toFixed(4) })),
          docs: new Set(c.docs), docIds: [...c.docs].slice(0, 8), count: c.occurrences.length
        };
      });
      this.senses.set(key, list);
    }
    return this.senses;
  }

  senseProfile(inputKeys, prevKeys = []) {
    this.ensureSenses();
    const active = [];
    if (!this.features.senseSeparation) return { active, mode: 'off', totalWeight: 0 };
    const inputLex = [...new Set((inputKeys || []).filter(k => this._isLexicalKey(k)))].slice(0, 12);
    const prevLex = [...new Set((prevKeys || []).filter(k => this._isLexicalKey(k)))].slice(0, 12);
    for (const key of inputLex) {
      const list = this.senses.get(key);
      if (!list || list.length < 2) continue;
      const ctx = new Map();
      for (const k of [...prevLex, ...inputLex]) if (k !== key) ctx.set(k, (ctx.get(k) || 0) + 1);
      if (!ctx.size) continue;
      const scored = list.map(s => ({ sense: s, match: sparseCosine(ctx, s.prototype) }));
      scored.sort((a, b) => b.match - a.match || a.sense.id.localeCompare(b.sense.id));
      const best = scored[0], second = scored[1] || { match: 0 };
      // A sense is active only when the context actually distinguishes it from
      // the alternatives. Equal matches (for example an identical input with
      // contradictory replies) must not pick a sense arbitrarily.
      if (best.match < 0.05 || best.match - second.match < 0.04) continue;
      const sum = scored.reduce((n, x) => n + x.match, 0) || 1;
      active.push({
        key, senseId: best.sense.id, match: +best.match.toFixed(4), margin: +(best.match - second.match).toFixed(4),
        weight: +(best.match / sum).toFixed(4), senses: list.length, docs: best.sense.docs.size,
        prototypeTop: best.sense.prototypeTop.slice(0, 4).map(x => x.key)
      });
    }
    const totalWeight = active.reduce((n, a) => n + a.weight, 0);
    return { active, mode: 'context', totalWeight: +totalWeight.toFixed(4) };
  }

  senseScoreForProfile(candidateKeys, profile) {
    if (!profile || !profile.active || !profile.active.length) return 0;
    const cand = [...new Set((candidateKeys || []).filter(k => this._isLexicalKey(k)))].slice(0, 24);
    if (!cand.length) return 0;
    const shareFor = (senseId) => {
      const row = this.senseReply.get(senseId);
      if (!row) return 0;
      let sum = 0;
      for (const k of cand) if (row.has(k)) sum += Math.log1p(row.get(k));
      return sum / Math.sqrt(cand.length);
    };
    let sum = 0, total = 0;
    for (const a of profile.active) {
      const list = this.senses.get(a.key) || [];
      const own = shareFor(a.senseId);
      const otherScores = list.filter(s => s.id !== a.senseId).map(s => shareFor(s.id));
      const otherAvg = otherScores.length ? otherScores.reduce((x, y) => x + y, 0) / otherScores.length : 0;
      const contrast = own > 0 ? (own - otherAvg) / (own + otherAvg + 0.5) : 0;
      sum += a.weight * Math.max(0, Math.min(1, contrast));
      total += a.weight;
    }
    return total > 0 ? Math.max(0, Math.min(1, sum / total)) : 0;
  }

  senseScore(candidate, inputKeys, prevKeys = []) {
    const keys = Array.isArray(candidate) ? candidate : this.keyList(candidate);
    return this.senseScoreForProfile(keys, this.senseProfile(inputKeys, prevKeys));
  }

  senseSummary(keys = []) {
    this.ensureSenses();
    const list = [...new Set((keys || []).filter(k => this._isLexicalKey(k)))].slice(0, 12);
    return {
      mode: this.features.senseSeparation ? 'context' : 'off',
      keyCount: this.senses.size,
      keys: list.map(k => ({
        key: k,
        senses: (this.senses.get(k) || []).map(s => ({ id: s.id, docs: s.docs.size, docIds: s.docIds, count: s.count, prototypeTop: s.prototypeTop.slice(0, 4) }))
      }))
    };
  }

  // Concept abstraction (feature 04). Distributionally similar lexical keys
  // are grouped into abstract classes over the current concept model.
  // Classes are deterministic, bounded, and carry member lists, prototype
  // neighbours and document provenance.
  ensureAbstractions() {
    if (!this._abstractionsDirty) return this.abstractions;
    this._abstractionsDirty = false;
    this.abstractions = [];
    this.abstractOf = new Map();
    if (!this.features.conceptAbstraction) return this.abstractions;
    this.ensureConcepts();
    const raw = this.concepts;
    const stats = [];
    for (const [k, row] of raw) {
      if (!this._isLexicalKey(k) || !row.size) continue;
      let mass = 0;
      for (const w of row.values()) mass += w;
      stats.push({ k, docs: this._conceptDocs.get(k)?.size || 0, mass });
    }
    stats.sort((a, b) => b.docs - a.docs || b.mass - a.mass || a.k.localeCompare(b.k));
    const picks = stats.slice(0, 120);
    const threshold = 0.45, maxMembers = 12, maxClasses = 48;
    const groups = [];
    for (const { k } of picks) {
      const vec = raw.get(k);
      if (!vec || !vec.size) continue;
      let best = null, bestSim = 0;
      for (const g of groups) {
        if (g.members.length >= maxMembers) continue;
        const sim = sparseCosine(vec, g.sum);
        if (sim > bestSim) { bestSim = sim; best = g; }
      }
      if (best && bestSim >= threshold) {
        best.members.push(k);
        best.sims.push(+bestSim.toFixed(4));
        for (const [n, w] of vec) best.sum.set(n, (best.sum.get(n) || 0) + w);
      } else if (groups.length < maxClasses) {
        groups.push({ members: [k], sum: new Map(vec), sims: [] });
      }
    }
    const kept = groups.filter(g => g.members.length >= 2)
      .sort((a, b) => b.members.length - a.members.length || a.members[0].localeCompare(b.members[0]))
      .slice(0, 32);
    kept.forEach((g, i) => {
      const id = 'abs_' + (i + 1);
      const docs = new Set();
      for (const m of g.members) for (const d of this._conceptDocs.get(m) || []) docs.add(d);
      const prototype = new Map(g.sum);
      const entry = {
        id,
        members: g.members.slice(0, 12),
        prototype,
        prototypeTop: topEntries(prototype, 8).map(([k, w]) => ({ key: k, weight: +w.toFixed(4) })),
        docs,
        docIds: [...docs].slice(0, 12),
        count: g.members.length,
        cohesion: g.sims.length ? +(g.sims.reduce((n, x) => n + x, 0) / g.sims.length).toFixed(4) : 1
      };
      this.abstractions.push(entry);
      for (const m of g.members) this.abstractOf.set(m, id);
    });
    return this.abstractions;
  }

  abstractClass(key) {
    this.ensureAbstractions();
    const id = this.abstractOf.get(key);
    if (!id) return null;
    return this.abstractions.find(a => a.id === id) || null;
  }

  // 1 = same abstract class, -1 = both known but different classes, 0 = neutral.
  abstractionFit(learnedKey, inputKey) {
    if (!this.features.conceptAbstraction) return 0;
    this.ensureAbstractions();
    const a = this.abstractOf.get(learnedKey);
    const b = this.abstractOf.get(inputKey);
    if (!a || !b) return 0;
    return a === b ? 1 : -1;
  }

  abstractionSummary(keys = [], limit = 4) {
    this.ensureAbstractions();
    const list = [...new Set((keys || []).filter(k => this._isLexicalKey(k)))].slice(0, 12);
    return {
      mode: this.features.conceptAbstraction ? 'classes' : 'off',
      classCount: this.abstractions.length,
      keys: list.map(k => {
        const cls = this.abstractClass(k);
        return {
          key: k,
          classId: cls ? cls.id : null,
          members: cls ? cls.members.slice(0, limit) : [],
          docs: cls ? cls.docs.size : 0,
          prototypeTop: cls ? cls.prototypeTop.slice(0, limit).map(p => p.key) : []
        };
      })
    };
  }

  // Typed relationship induction (feature 05). Experiences whose reply reuses
  // an input token are grouped by their input length, substitution mapping
  // and reply skeleton. Across the group, non-substituted input positions
  // become typed anchors with their observed key set; substituted positions
  // become open object slots mapped to reply positions.
  ensureRelations() {
    if (!this._relationsDirty) return this.relations;
    this._relationsDirty = false;
    this.relations = [];
    if (!this.features.typedRelations) return this.relations;
    const groups = new Map();
    for (const doc of this.docs.slice(0, 400)) {
      const inToks = this.tokens(doc.rec.input);
      const outToks = this.tokens(doc.rec.reply);
      const ik = inToks.map(t => t.key);
      const ok = outToks.map(t => t.key);
      if (ik.filter(k => k.trim()).length < 2 || ok.filter(k => k.trim()).length < 1) continue;
      const mapped = [];
      for (let i = 0; i < ik.length; i++) {
        if (!ik[i].trim()) continue;
        const hits = [];
        for (let j = 0; j < ok.length; j++) if (ok[j] === ik[i]) hits.push(j);
        // Unique substitution only: repeated reply references belong to
        // compositional binding (feature 06), not relation induction.
        if (hits.length !== 1) continue;
        mapped.push([i, hits]);
      }
      if (!mapped.length) continue;
      const replyOwner = new Map();
      for (const [i, hits] of mapped) for (const j of hits) if (!replyOwner.has(j)) replyOwner.set(j, i);
      const replyPattern = ok.map((k, j) => replyOwner.has(j) ? '*' : k);
      const sig = [ik.length, ok.length, mapped.map(([i, hits]) => i + '>' + hits.join(',')).join(';'), replyPattern.join('\u0001')].join('|');
      let g = groups.get(sig);
      if (!g) {
        g = { sig, mapped, replyOwner, records: [], docIds: new Set(), inputLen: ik.length, replyLen: ok.length };
        groups.set(sig, g);
      }
      if (g.records.length < 40) {
        g.records.push({ docId: doc.id, ik, ok, outTexts: outToks.map(t => t.text) });
        g.docIds.add(doc.id);
      }
    }
    const built = [];
    for (const g of groups.values()) {
      if (g.records.length < 2) continue;
      const mappedPos = new Map(g.mapped);
      const anchors = [];
      const inputAnchorValues = new Set(g.mapped.map(([i]) => i));
      for (let i = 0; i < g.inputLen; i++) {
        if (inputAnchorValues.has(i)) continue;
        const first = g.records[0].ik[i];
        if (!first || !first.trim()) continue;
        const keys = [];
        const seen = new Set();
        let stable = true;
        for (const rec of g.records) {
          const k = rec.ik[i];
          if (!k || !k.trim()) { stable = false; break; }
          if (!seen.has(k)) { seen.add(k); keys.push(k); }
        }
        if (!stable || !keys.length) continue;
        anchors.push({ inputPos: i, role: keys.length <= 3 ? 'predicate' : 'subject', keys: keys.slice(0, 16) });
      }
      const slots = [];
      for (const [inputPos, hits] of g.mapped) {
        const values = [];
        const seen = new Set();
        for (const rec of g.records) {
          const k = rec.ik[inputPos];
          if (!seen.has(k)) { seen.add(k); values.push(k); }
        }
        slots.push({ inputPos, role: 'object', replyPositions: hits.slice(), values: values.slice(0, 24), open: true });
      }
      if (!anchors.length || !slots.length) continue;
      const rep = g.records[0];
      const replySkeleton = [];
      let literalCount = 0;
      for (let j = 0; j < g.replyLen; j++) {
        if (g.replyOwner.has(j)) replySkeleton.push({ slot: g.replyOwner.get(j) });
        else {
          replySkeleton.push({ key: rep.ok[j], text: rep.outTexts[j] });
          if (rep.ok[j].trim()) literalCount++;
        }
      }
      if (!literalCount) continue;
      built.push({
        id: '', anchors, slots, replySkeleton, inputLen: g.inputLen, replyLen: g.replyLen,
        support: g.records.length, docIds: [...g.docIds].slice(0, 12),
        inputPattern: rep.ik.map((k, i) => mappedPos.has(i) ? '*' : k).join(''),
        replyPattern: replySkeleton.map(t => t.slot !== undefined ? '*' : t.text).join(''),
        mapping: g.mapped.map(([i, hits]) => ({ inputPos: i, replyPositions: hits.slice() }))
      });
    }
    built.sort((a, b) => b.support - a.support || a.inputPattern.localeCompare(b.inputPattern));
    built.slice(0, 24).forEach((r, i) => { r.id = 'rel_' + (i + 1); });
    this.relations = built.slice(0, 24);
    return this.relations;
  }

  matchRelations(inputKeys) {
    if (!this.features.typedRelations) return [];
    this.ensureRelations();
    const matches = [];
    for (const relation of this.relations) {
      if (inputKeys.length !== relation.inputLen) continue;
      let ok = true;
      let closed = 0;
      for (const anchor of relation.anchors) {
        const k = inputKeys[anchor.inputPos];
        if (!k || !anchor.keys.includes(k)) { ok = false; break; }
        closed++;
      }
      if (!ok) continue;
      const released = [];
      const fits = [];
      for (const slot of relation.slots) {
        const k = inputKeys[slot.inputPos];
        if (!k || !k.trim()) { ok = false; break; }
        if (!slot.values.includes(k)) released.push(slot.inputPos);
        if (this.features.conceptAbstraction) {
          let sum = 0, n = 0;
          for (const v of slot.values.slice(0, 12)) {
            const f = this.abstractionFit(v, k);
            if (f !== 0) { sum += f; n++; }
          }
          if (n) fits.push(sum / n);
        }
      }
      if (!ok) continue;
      const classFit = fits.length ? Math.max(-1, Math.min(1, fits.reduce((a, b) => a + b, 0) / fits.length)) : 0;
      matches.push({ relation, closed, released, classFit });
    }
    matches.sort((a, b) => b.classFit - a.classFit || b.relation.support - a.relation.support || b.closed - a.closed || a.relation.id.localeCompare(b.relation.id));
    return matches;
  }

  applyRelation(relation, inputKeys, surfaceByKey = new Map()) {
    return relation.replySkeleton.map(tok => {
      if (tok.slot === undefined) return tok.text;
      const k = inputKeys[tok.slot];
      let text = surfaceByKey.get(k) || k || '';
      const original = relation.replySkeleton.find(t => t.key && t.key === k);
      if (original?.text && /^\p{Lu}/u.test(original.text) && /^\p{Ll}/u.test(text)) text = text[0].toUpperCase() + text.slice(1);
      return text;
    }).join('').trim();
  }

  relationSummary(keys = []) {
    if (!this.features.typedRelations) return { mode: 'off', count: 0, active: [] };
    this.ensureRelations();
    const matches = this.matchRelations(keys);
    return {
      mode: 'typed',
      count: this.relations.length,
      active: matches.slice(0, 4).map(m => ({
        id: m.relation.id,
        relations: this.relations.length,
        anchors: m.relation.anchors.map(a => ({ inputPos: a.inputPos, role: a.role, keys: a.keys.slice(0, 8) })),
        slots: m.relation.slots.map(s => ({ inputPos: s.inputPos, role: s.role, replyPositions: s.replyPositions.slice(), open: s.open, known: s.values.includes(keys[s.inputPos]) || s.values.slice(0, 4) })),
        released: m.released.slice(),
        abstractionFit: +m.classFit.toFixed(2),
        support: m.relation.support,
        docIds: m.relation.docIds.slice(0, 6),
        inputPattern: m.relation.inputPattern,
        replyPattern: m.relation.replyPattern
      }))
    };
  }

  conceptSummary(keys = [], limit = 3) {
    this.ensureConcepts();
    const list = [...new Set((keys || []).filter(k => typeof k === 'string' && k.trim()))].slice(0, 12);
    return {
      mode: this.features.distributionalConcepts ? 'ppmi' : 'raw',
      keys: list.map(k => {
        const row = this.concepts.get(k) || new Map();
        const rawRow = this._conceptRaw.get(k) || new Map();
        return {
          key: k,
          docs: this._conceptDocs.get(k)?.size || 0,
          docIds: [...(this._conceptDocs.get(k) || [])].slice(0, 4),
          neighbors: topEntries(row, limit).map(([n, w]) => ({ key: n, weight: +w.toFixed(4), raw: +(rawRow.get(n) || 0).toFixed(4) }))
        };
      }),
      keyCount: this.concepts.size,
      edgeCount: [...this.concepts.values()].reduce((n, r) => n + r.size, 0)
    };
  }

  // --- lexical similarity and unfamiliar input ---------------------------
  // Edit-distance similarity between two surface keys. This is lexical
  // evidence only; it is never treated as meaning equivalence.
  lexicalSimilarity(a, b) {
    if (a === b) return 1;
    if (!a || !b || /\s/.test(a) || /\s/.test(b)) return 0;
    if (a.length < 3 || b.length < 3) return 0;
    const cacheKey = a < b ? a + '\u0000' + b : b + '\u0000' + a;
    const cached = this._caches.key.get(cacheKey);
    if (cached !== undefined) return cached;
    const maxLen = Math.max(a.length, b.length);
    if (Math.abs(a.length - b.length) / maxLen > 0.6) {
      // Subword pieces can still connect words whose character difference is
      // large (for example a known stem with a new suffix).
      const sub = this._subwordSimilarity(a, b);
      this._caches.key.set(cacheKey, sub);
      return sub;
    }
    const prev = new Array(b.length + 1);
    const cur = new Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      cur[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      for (let j = 0; j <= b.length; j++) prev[j] = cur[j];
    }
    let sim = Math.max(0, 1 - prev[b.length] / maxLen);
    const sub = this._subwordSimilarity(a, b);
    if (sub > sim) sim = sub;
    this._caches.key.set(cacheKey, sim);
    return sim;
  }

  _subwordSimilarity(a, b) {
    if (!this.features.subwordInduction || !this.tokenizer?.subwordSimilarity) return 0;
    const info = this.tokenizer.subwordSimilarity(a, b);
    if (info.sharedChars < 2) return 0;
    const charSim = this._caches.key.get(a < b ? a + '\u0000' + b : b + '\u0000' + a) ?? null;
    void charSim;
    return Math.min(1, 0.55 * this._charSimilarityOnly(a, b) + 0.45 * info.score);
  }

  _charSimilarityOnly(a, b) {
    const maxLen = Math.max(a.length, b.length) || 1;
    const prev = new Array(b.length + 1);
    const cur = new Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      cur[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      for (let j = 0; j <= b.length; j++) prev[j] = cur[j];
    }
    return Math.max(0, 1 - prev[b.length] / maxLen);
  }

  // Soft Dice overlap: exact token matches plus lexical near-matches above a
  // threshold. Used only when direct lexical evidence is weak.
  softDice(aKeys, bKeys, threshold = 0.7) {
    const A = [...new Set(this.contentKeys(aKeys))];
    const B = [...new Set(this.contentKeys(bKeys))];
    if (!A.length || !B.length) return { score: 0, approximations: [] };
    const Bset = new Set(B);
    const approximations = [];
    let softShared = 0;
    const usedB = new Set();
    for (const a of A) {
      if (Bset.has(a)) { softShared += 1; usedB.add(a); continue; }
      let best = null, bestSim = threshold;
      for (const b of B) {
        if (usedB.has(b) || Math.abs(a.length - b.length) > 2) continue;
        const sim = this.lexicalSimilarity(a, b);
        if (sim > bestSim) { bestSim = sim; best = b; }
      }
      if (best) { softShared += bestSim; usedB.add(best); approximations.push({ input: a, matched: best, similarity: +bestSim.toFixed(3) }); }
    }
    return { score: (2 * softShared) / (A.length + B.length), approximations };
  }

  // Top known vocabulary keys that are lexically close to an unfamiliar key.
  lexicalNeighbors(key, limit = 3, threshold = 0.6) {
    const found = [];
    for (const k of this.vocabKeys) {
      if (k === key || k.length < 3 || !/[\p{L}\p{N}]/u.test(k)) continue;
      const sim = this.lexicalSimilarity(key, k);
      if (sim >= threshold) found.push({ key: k, similarity: +sim.toFixed(3) });
    }
    found.sort((a, b) => b.similarity - a.similarity || a.key.localeCompare(b.key));
    return found.slice(0, limit);
  }

  // Bounded multi-hop walk over learned co-occurrence concepts. Returns a map
  // from reached keys to their best discounted path. Cycles are impossible
  // along one path; fan-out, depth and node count are capped.
  indirectPaths(inputKeys, { maxHops = 2, fanout = 5, maxNodes = 48, discount = 0.55 } = {}) {
    this.ensureConcepts();
    const reached = new Map();
    const starts = [...new Set(this.contentKeys(inputKeys))].filter(k => this.concepts.has(k)).slice(0, 8);
    if (!starts.length) return reached;
    let frontier = starts.map(k => ({ key: k, weight: 1, path: [k] }));
    const visited = new Set(starts);
    let nodes = starts.length;
    for (let hop = 1; hop <= maxHops && frontier.length; hop++) {
      const next = [];
      for (const item of frontier) {
        const row = this.concepts.get(item.key);
        if (!row) continue;
        const neighbors = [...row].filter(([k, w]) => k.trim() && w > 0 && !item.path.includes(k))
          .sort((a, b) => b[1] - a[1]).slice(0, fanout);
        if (!neighbors.length) continue;
        const rowMax = neighbors[0][1] || 1;
        for (const [n, w] of neighbors) {
          const strength = Math.log1p(w) / Math.log1p(rowMax);
          const weight = item.weight * discount * strength;
          if (weight < 0.08) continue;
          // The node budget covers every distinct key the walk may report.
          if (!visited.has(n)) {
            if (nodes >= maxNodes) continue;
            visited.add(n);
            nodes++;
          }
          const prev = reached.get(n);
          if (!prev || weight > prev.weight) {
            reached.set(n, { weight, hop, path: [...item.path, n], via: item.key });
            next.push({ key: n, weight, path: [...item.path, n] });
          }
        }
      }
      next.sort((a, b) => b.weight - a.weight);
      frontier = next.slice(0, 12);
    }
    return reached;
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
    this._refreshStructure(records);
    return this;
  }

  // Incremental append for one new taught experience. Existing docs and
  // counts stay valid because tokenizer ids only append and a new example
  // adds evidence without changing old evidence. Derived supports and edit
  // rules are refreshed from current docs; old docs are not re-tokenized.
  appendExperience(rec) {
    if (!rec || rec.kind === 'equivalence') return this;
    this._addExperience(rec);
    this._refreshStructure();
    return this;
  }

  // Structural support and derived rules over all current experiences.
  _refreshStructure(records = null) {
    // Structural support: how many distinct experiences share one pattern.
    const byPattern = new Map();
    for (const tpl of this.templates) {
      if (!byPattern.has(tpl.pattern)) byPattern.set(tpl.pattern, new Set());
      byPattern.get(tpl.pattern).add(tpl.experienceId);
    }
    for (const tpl of this.templates) tpl.patternSupport = byPattern.get(tpl.pattern).size;
    const framePatterns = new Map();
    for (const fr of this.frames) {
      if (!framePatterns.has(fr.pattern)) framePatterns.set(fr.pattern, new Set());
      framePatterns.get(fr.pattern).add(fr.experienceId);
    }
    for (const fr of this.frames) fr.patternSupport = framePatterns.get(fr.pattern).size;
    const ruleRecords = records || this.docs.map(d => d.rec);
    this._buildEditRules(ruleRecords);
    this.totals.experiences = this.docs.length;
    this.totals.templates = this.templates.length;
    this.totals.guidanceRecords = this.docs.filter(d => d.guidanceKeys.length).length;
    return this;
  }

  // --- differential correction evidence ---------------------------------
  // Group rewrite evidence by old->new surface change. Repeated evidence from
  // different experiences promotes a context anchor to unconstrained; rare or
  // single evidence stays contextual. Inverse rules are flagged as uncertain.
  _buildEditRules(records) {
    const groups = new Map();
    const stats = { corrections: 0, rules: 0, minor: 0, major: 0, punctuation: 0 };
    for (const rec of records) {
      if (rec.kind === 'equivalence') continue;
      const list = Array.isArray(rec.corrections) ? rec.corrections : [];
      const seenInExp = new Set();
      for (const entry of list) {
        const analysis = entry && entry.analysis;
        if (!analysis || !analysis.changed) continue;
        stats.corrections++;
        if (stats[analysis.magnitude] !== undefined) stats[analysis.magnitude]++;
        for (const r of extractRewriteRules(analysis)) {
          const key = r.oldKeys.join(' ') + '=>' + r.newKeys.join(' ');
          const dedupe = rec.id + '|' + key;
          if (seenInExp.has(dedupe)) continue;
          seenInExp.add(dedupe);
          let g = groups.get(key);
          if (!g) {
            g = {
              key, oldKeys: r.oldKeys.slice(), newKeys: r.newKeys.slice(),
              oldText: r.oldText, newText: r.newText, kind: r.kind,
              experiences: new Set(), contexts: [], magnitudes: new Set()
            };
            groups.set(key, g);
          }
          g.experiences.add(rec.id);
          g.contexts.push({ left: r.left ?? null, right: r.right ?? null, expId: rec.id });
          g.magnitudes.add(r.magnitude);
        }
      }
    }
    const rules = [];
    const byOld = new Map();
    let idx = 0;
    for (const g of groups.values()) {
      const lefts = new Set(g.contexts.map(c => (c.left === null ? '<s>' : c.left)));
      const rights = new Set(g.contexts.map(c => (c.right === null ? '<e>' : c.right)));
      const leftConstraint = lefts.size === 1 ? g.contexts[0].left : '*';
      const rightConstraint = rights.size === 1 ? g.contexts[0].right : '*';
      const count = g.experiences.size;
      const rule = {
        id: 'rule_' + (++idx), key: g.key, kind: g.kind,
        oldKeys: g.oldKeys, newKeys: g.newKeys, oldText: g.oldText, newText: g.newText,
        left: leftConstraint, right: rightConstraint,
        count, experiences: [...g.experiences],
        contexts: g.contexts.slice(0, 8),
        magnitudes: [...g.magnitudes],
        confidence: count / (count + 1),
        specificity: (leftConstraint === '*' ? 0 : 1) + (rightConstraint === '*' ? 0 : 1),
        conflicted: false
      };
      rules.push(rule);
      if (!byOld.has(rule.oldKeys.join(' '))) byOld.set(rule.oldKeys.join(' '), []);
      byOld.get(rule.oldKeys.join(' ')).push(rule);
    }
    for (const rule of rules) {
      const inverse = byOld.get(rule.newKeys.join(' ')) || [];
      if (inverse.some(r => r.oldKeys.join(' ') === rule.newKeys.join(' ') && r.newKeys.join(' ') === rule.oldKeys.join(' '))) {
        rule.conflicted = true;
        rule.confidence *= 0.6;
      }
    }
    rules.sort((a, b) => b.confidence - a.confidence || b.specificity - a.specificity || b.oldKeys.length - a.oldKeys.length || a.key.localeCompare(b.key));
    this.editRules = rules.slice(0, 64);
    stats.rules = this.editRules.length;
    this.correctionStats = stats;
  }

  _neighborKey(keys, from, dir) {
    for (let k = from; k >= 0 && k < keys.length; k += dir) {
      if (!/^\s+$/.test(keys[k])) return keys[k];
    }
    return null;
  }

  // Check context constraints for a rule applied at token range [i, j).
  // Whitespace tokens are skipped so anchors are content tokens.
  _ruleFits(keys, i, j, rule) {
    if (rule.left !== '*') {
      const left = this._neighborKey(keys, i - 1, -1);
      if (rule.left === null) { if (left !== null) return false; }
      else if (left !== rule.left) return false;
    }
    if (rule.right !== '*') {
      const right = this._neighborKey(keys, j, 1);
      if (rule.right === null) { if (right !== null) return false; }
      else if (right !== rule.right) return false;
    }
    return true;
  }

  _findRuleMatch(tokens, rule) {
    const keys = tokens.map(t => t.key);
    const L = rule.oldKeys.length;
    if (L === 0) {
      // Insertion: anchor after a concrete left token, or before a concrete right token.
      if (rule.left === null) return { i: 0, j: 0 };
      if (rule.left !== '*') {
        const idx = keys.indexOf(rule.left);
        if (idx >= 0) return { i: idx + 1, j: idx + 1 };
      }
      if (rule.right !== null && rule.right !== '*') {
        const idx = keys.indexOf(rule.right);
        if (idx >= 0 && (rule.left === '*' || idx > 0)) return { i: idx, j: idx };
      }
      return null;
    }
    for (let i = 0; i + L <= keys.length; i++) {
      let ok = true;
      for (let k = 0; k < L; k++) if (keys[i + k] !== rule.oldKeys[k]) { ok = false; break; }
      if (!ok) continue;
      if (!this._ruleFits(keys, i, i + L, rule)) continue;
      return { i, j: i + L };
    }
    return null;
  }

  // Apply learned rewrite rules to a text. Bounded: at most 3 edits, one per rule.
  applyEditRules(text) {
    let current = String(text ?? '');
    const applied = [];
    if (!this.editRules.length) return { text: current, applied };
    for (let guard = 0; guard < 3; guard++) {
      let did = false;
      for (const rule of this.editRules) {
        if (rule.kind === 'reorder') continue; // reorders are stored as structural evidence only
        if (applied.some(a => a.id === rule.id)) continue;
        if (rule.count < 2 && rule.left === '*' && rule.right === '*') continue; // single wildcard evidence is too weak
        const tokens = this.tokensWithOffsets(current);
        const match = this._findRuleMatch(tokens, rule);
        if (!match) continue;
        const { i, j } = match;
        let start, end;
        if (rule.oldKeys.length === 0) {
          if (i === 0) start = 0;
          else start = tokens[i - 1].end;
          end = start;
        } else {
          start = tokens[i].start; end = tokens[j - 1].end;
        }
        if (!Number.isInteger(start) || !Number.isInteger(end)) continue;
        let next = current.slice(0, start) + rule.newText + current.slice(end);
        if (rule.oldKeys.length === 0 && rule.newText) {
          // Keep word boundaries readable on insertion.
          const before = current.slice(0, start), after = current.slice(end);
          const addBefore = /[\p{L}\p{N}]$/u.test(before) && /^[\p{L}\p{N}]/u.test(rule.newText) ? ' ' : '';
          const addAfter = /^[\p{L}\p{N}]/u.test(after) && /[\p{L}\p{N}]$/u.test(rule.newText) ? ' ' : '';
          next = before + addBefore + rule.newText + addAfter + after;
        } else if (rule.newText === '') {
          // Collapse a doubled space left by deleting a whole word.
          next = next.replace(/(\S) {2,}(\S)/g, '$1 $2');
        }
        if (next === current) continue;
        current = next;
        applied.push({ id: rule.id, kind: rule.kind, oldText: rule.oldText, newText: rule.newText, count: rule.count, confidence: +rule.confidence.toFixed(3) });
        did = true;
        break;
      }
      if (!did) break;
    }
    return { text: current, applied };
  }

  // Score evidence for a candidate: corrected forms raise the score, the
  // mistaken form in a matching context lowers it. Never a hard ban.
  correctionEvidence(text) {
    let score = 0;
    const matches = [], mistakes = [];
    if (!this.editRules.length) return { score: 0, matches, mistakes };
    const tokens = this.tokensWithOffsets(text);
    const keys = tokens.map(t => t.key);
    for (const rule of this.editRules) {
      if (!rule.newKeys.length || rule.kind === 'reorder') continue;
      // Corrected form present with matching evidence context?
      for (let i = 0; i + rule.newKeys.length <= keys.length; i++) {
        let ok = true;
        for (let k = 0; k < rule.newKeys.length; k++) if (keys[i + k] !== rule.newKeys[k]) { ok = false; break; }
        if (!ok) continue;
        // Context anchors in the corrected form must match when a concrete
        // anchor exists; wildcard and boundary rules stay as learned.
        let ctxOk = true;
        if (rule.left !== '*' && rule.left !== null) ctxOk = this._neighborKey(keys, i - 1, -1) === rule.left;
        if (ctxOk && rule.right !== '*' && rule.right !== null) ctxOk = this._neighborKey(keys, i + rule.newKeys.length, 1) === rule.right;
        if (!ctxOk) continue;
        score += 0.5 * rule.confidence;
        matches.push({ id: rule.id, from: rule.oldText, to: rule.newText, count: rule.count, confidence: +rule.confidence.toFixed(3) });
        break;
      }
      // Mistaken old form still present in a matching context?
      if (rule.oldKeys.length) {
        for (let i = 0; i + rule.oldKeys.length <= keys.length; i++) {
          let ok = true;
          for (let k = 0; k < rule.oldKeys.length; k++) if (keys[i + k] !== rule.oldKeys[k]) { ok = false; break; }
          if (!ok) continue;
          if (!this._ruleFits(keys, i, i + rule.oldKeys.length, rule)) continue;
          score -= 0.4 * rule.confidence;
          mistakes.push({ id: rule.id, from: rule.oldText, to: rule.newText, count: rule.count, confidence: +rule.confidence.toFixed(3) });
          break;
        }
      }
    }
    return { score: Math.max(-1, Math.min(1.5, score)), matches, mistakes };
  }

  // Learned input→reply association evidence for a candidate reply. Uses only
  // observed co-occurrence counts: for each input content key, the share of
  // that input's reply evidence carried by the candidate's content tokens.
  // No word lists or answer tables; returned score is in [0, 1].
  associationScore(text, inputKeys) {
    const isContent = k => typeof k === 'string' && k.trim() && /[\p{L}\p{N}\p{M}\p{Extended_Pictographic}]/u.test(k);
    const inputs = [...new Set((inputKeys || []).filter(isContent))].slice(0, 12);
    const inputSet = new Set(inputs);
    // Tokens copied from the input are slot fillers, not frame evidence: do
    // not penalize a novel slot word that no input row has seen yet.
    const replyKeys = [...new Set(this.keyList(text).filter(k => isContent(k) && !inputSet.has(k)))].slice(0, 24);
    if (!inputs.length || !replyKeys.length) return 0;
    let total = 0, used = 0;
    for (const ik of inputs) {
      const row = this.inputReply.get('r:' + ik);
      if (!row || !row.size) continue;
      let rowSum = 0;
      for (const w of row.values()) rowSum += w;
      if (rowSum <= 0) continue;
      used++;
      const denom = Math.log1p(rowSum);
      let weight = 0;
      for (const rk of replyKeys) {
        const w = row.get(rk);
        if (w) weight += Math.log1p(w) / denom;
      }
      // Inputs seen in more examples carry more reliable evidence.
      total += (weight / replyKeys.length) * Math.min(1, denom / 2);
    }
    if (!used) return 0;
    return Math.max(0, Math.min(1, total / inputs.length));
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
    // Keys and surface texts keep every reply token (including a word the
    // tokenizer has not learned yet), so positional structures stay aligned.
    // N-gram statistics use only tokens with stable ids.
    const outKeys = outToks.map(t => t.key);
    const outIds = outToks.filter(t => t.id !== UNK_ID).map(t => t.id);
    const inKeys = inToks.map(t => t.key);
    const inIds = inToks.filter(t => t.id !== UNK_ID).map(t => t.id);
    // Whitespace tokens are structure for templates, not evidence features.
    const guidanceKeys = [...new Set(guidanceToks.map(t => t.key).filter(k => k.trim()))];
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
    // Input -> reply associations (translation evidence). Whitespace tokens
    // are not evidence: every message has spaces, so they would link every
    // input to every reply and contaminate concepts.
    const assocIn = [...new Set(inKeys.filter(k => k.trim()))];
    const assocOut = [...new Set(outKeys.filter(k => k.trim()))];
    for (const ik of assocIn) {
      const r = 'r:' + ik;
      for (const ok of assocOut) {
        this._inc2(this.inputReply, r, ok, weight);
        this._inc2(this.replyInput, ok, ik, weight);
      }
    }
    for (const k of assocIn) this.vocabKeys.add(k);
    for (const k of assocOut) this.vocabKeys.add(k);
    // Distributional co-occurrence over the full exchange. Raw counts are
    // kept here; PPMI weights are derived lazily (ensureConcepts).
    const allKeys = [...assocIn, ...assocOut];
    for (const k of allKeys) {
      this.vocabKeys.add(k);
      if (!this._conceptDocs.has(k)) this._conceptDocs.set(k, new Set());
      this._conceptDocs.get(k).add(rec.id);
    }
    for (let i = 0; i < allKeys.length; i++) {
      for (let j = Math.max(0, i - 4); j <= Math.min(allKeys.length - 1, i + 4); j++) {
        if (i === j || allKeys[i] === allKeys[j]) continue;
        this._inc2(this._conceptRaw, allKeys[i], allKeys[j], weight);
      }
    }
    this._conceptsDirty = true;
    this._sensesDirty = true;
    this._abstractionsDirty = true;
    this._relationsDirty = true;
    // Structural templates: input token appearing exactly once in the reply
    // becomes a replaceable slot. No grammar or word list is involved.
    const contextContent = [...new Set(ctxToks.map(t => t.key).filter(k => k.trim()))];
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
        guidanceKeys,
        contextKeys: contextContent
      });
    }
    // Frames: every content input token that occurs exactly once in the input
    // and exactly once in the reply becomes a positional slot. Two or more
    // slots allow multi-slot composition in a fixed order and position, learned
    // only from token identity, with no grammar rules.
    const inCounts = new Map(), outCounts = new Map();
    for (const k of inKeys) if (/[\p{L}\p{N}]/u.test(k)) inCounts.set(k, (inCounts.get(k) || 0) + 1);
    for (const k of outKeys) if (/[\p{L}\p{N}]/u.test(k)) outCounts.set(k, (outCounts.get(k) || 0) + 1);
    const slots = [];
    const inPositions = new Map();
    for (let j = 0; j < inKeys.length; j++) {
      const k = inKeys[j];
      if (!/[\p{L}\p{N}]/u.test(k)) continue;
      if (!inPositions.has(k)) inPositions.set(k, []);
      inPositions.get(k).push(j);
    }
    for (const [k, positions] of inPositions) {
      const outPositions = [];
      for (let r = 0; r < outKeys.length; r++) if (outKeys[r] === k) outPositions.push(r);
      if (!outPositions.length) continue;
      if (this.features.compositionalBinding) {
        // A variable binds all input occurrences of a key to all reply
        // occurrences of that key. Frames are only kept when there are two
        // slots or at least one repeated reference (input or reply).
        slots.push({
          varId: 'v' + slots.length, inputPos: positions[0], key: k,
          inputPositions: positions.slice(), replyIndex: outPositions[0], replyPositions: outPositions.slice()
        });
      } else if (positions.length === 1 && outPositions.length === 1) {
        slots.push({ inputPos: positions[0], key: k, replyIndex: outPositions[0] });
      }
    }
    const multiRef = slots.some(s => (s.inputPositions?.length || 1) > 1 || (s.replyPositions?.length || 1) > 1);
    if (slots.length >= 2 || (this.features.compositionalBinding && multiRef)) {
      const slotPositions = new Set();
      for (const s of slots) for (const p of (s.inputPositions || [s.inputPos])) slotPositions.add(p);
      const pattern = inKeys.map((k, i) => (slotPositions.has(i) ? '*' : k));
      // A frame with no fixed content token (only spaces or punctuation stay
      // fixed) would match any input of that length, so it is not a structure.
      const fixedContent = pattern.some((k, i) => !slotPositions.has(i) && /[\p{L}\p{N}]/u.test(k));
      if (fixedContent) {
        this.frames.push({
          experienceId: rec.id,
          pattern: pattern.join(' '),
          patternKeys: pattern,
          inputKeys: inKeys.slice(),
          slots,
          replyKeys: outKeys,
          replyTexts: outToks.map(t => t.text),
          support: rec.support || 1,
          weight,
          guidanceKeys,
          contextKeys: contextContent
        });
      }
    }
    // Context -> reply associations from scoped or contextual examples. These
    // let preceding turns bias replies for ambiguous inputs, using learned
    // similarity rather than exact matching.
    if (contextContent.length) {
      const outContent = [...new Set(outKeys.filter(k => k.trim()))];
      for (const ck of contextContent) {
        for (const ok of outContent) this._inc2(this.contextAssoc, ck, ok, weight);
      }
    }
    // Guidance -> reply, input and outcome-feature associations. These are
    // learned evidence about what replies looked like when a guidance comment
    // was present. They are never read as instructions or emitted as text.
    if (guidanceKeys.length) {
      const feats = this.textFeatures(rec.reply, inKeys);
      const outContent = [...new Set(outKeys.filter(k => k.trim()))];
      const inContent = [...new Set(inKeys.filter(k => k.trim()))];
      for (const g of guidanceKeys) {
        if (!this.guidanceDocs.has(g)) this.guidanceDocs.set(g, new Set());
        this.guidanceDocs.get(g).add(rec.id);
        for (const ok of outContent) this._inc2(this.guidanceAssoc, g, ok, weight);
        for (const ik of inContent) this._inc2(this.guidanceInput, g, ik, weight);
        let st = this.guidanceStats.get(g);
        if (!st) {
          st = { docs: new Set(), replyDocs: new Map(), outcomes: new Map() };
          this.guidanceStats.set(g, st);
        }
        st.docs.add(rec.id);
        for (const ok of outContent) {
          if (!st.replyDocs.has(ok)) st.replyDocs.set(ok, new Set());
          st.replyDocs.get(ok).add(rec.id);
        }
        // One outcome per experience, so repeated copies of the same example
        // (support > 1) do not count as independent confirmation.
        st.outcomes.set(rec.id, { keys: outContent, features: feats });
      }
    }
  }

  // Surface features used as guidance outcome evidence. Computed from tokens
  // and punctuation only; no word lists or language-specific rules.
  textFeatures(text, inputKeys = []) {
    const keys = this.keyList(text);
    const nonSpace = keys.filter(k => k.trim());
    const content = nonSpace.filter(k => /[\p{L}\p{N}]/u.test(k));
    const str = String(text ?? '').trim();
    const punctTokens = nonSpace.filter(k => /^[.!?…]$/.test(k));
    const last = nonSpace.length ? nonSpace[nonSpace.length - 1] : '';
    const endsPunct = /^[.!?…]$/.test(last);
    const clauses = Math.max(1, punctTokens.length + (endsPunct ? 0 : 1));
    const terminal = endsPunct ? last : 'none';
    const inputSet = new Set(inputKeys.filter(k => /[\p{L}\p{N}]/u.test(k)));
    const novelty = content.length ? content.filter(k => !inputSet.has(k)).length / content.length : 0;
    return {
      length: content.length, clauses, terminal,
      novelty: +novelty.toFixed(4), question: terminal === '?',
      wordCount: str ? str.split(/\s+/).filter(Boolean).length : 0
    };
  }

  // Consistency of outcomes across distinct experiences that share guidance.
  // Token overlap and structural feature similarity both count; low values
  // mean the same guidance was followed by different kinds of replies.
  _guidanceConsistency(g) {
    const st = this.guidanceStats.get(g);
    if (!st || st.outcomes.size < 2) return { consistency: 1, docs: st ? st.outcomes.size : 0 };
    const list = [...st.outcomes.values()];
    let sum = 0, worst = 1, pairs = 0;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const sa = new Set(a.keys), sb = new Set(b.keys);
        let shared = 0;
        for (const k of sa) if (sb.has(k)) shared++;
        const union = sa.size + sb.size - shared;
        const jac = union ? shared / union : 1;
        const fa = a.features, fb = b.features;
        const lenClose = 1 - Math.min(1, Math.abs(fa.length - fb.length) / Math.max(2, fa.length, fb.length));
        const clauseClose = 1 - Math.min(1, Math.abs(fa.clauses - fb.clauses) / Math.max(2, fa.clauses, fb.clauses));
        const termClose = fa.terminal === fb.terminal ? 1 : 0;
        const novClose = 1 - Math.min(1, Math.abs(fa.novelty - fb.novelty));
        const fsim = 0.3 * lenClose + 0.25 * clauseClose + 0.2 * termClose + 0.25 * novClose;
        const sim = 0.45 * jac + 0.55 * fsim;
        sum += sim;
        worst = Math.min(worst, sim);
        pairs++;
      }
    }
    // Worst pair decides conflict: even one opposed pair means the guidance
    // does not identify one outcome, while a few divergent content words with
    // the same shape still count as consistent strategy.
    return { consistency: pairs ? worst : 1, mean: pairs ? sum / pairs : 1, docs: list.length };
  }

  // Build the guidance evidence profile for this input from the guided
  // experiences that are relevant to it. Weights depend on relevance, idf and
  // reliability (how many distinct examples carry the guidance). Conflicts
  // keep their scope and lower the profile confidence.
  guidanceProfile(scoredDocs = [], inputKeys = []) {
    const empty = {
      keys: [], weights: new Map(), tokenBias: new Map(), conflict: [], uncertainty: 1, strength: 0,
      length: { target: null, tolerance: null }, clauses: { target: null }, terminal: new Map(), novelty: null,
      sources: [], inputContent: new Set(inputKeys.filter(k => /[\p{L}\p{N}]/u.test(k)))
    };
    const top = (scoredDocs || []).filter(s => s && s.doc && s.score > 0).slice(0, 8);
    if (!top.length) return empty;
    const guidedCount = Math.max(1, this.totals.guidanceRecords);
    const gWeights = new Map();
    const sources = [];
    let guidedDocsSeen = 0;
    for (const s of top) {
      const doc = s.doc;
      const gk = doc.guidanceKeys || [];
      if (!gk.length) continue;
      guidedDocsSeen++;
      const rel = Math.max(0.05, s.score);
      sources.push({ id: doc.id, relevance: +rel.toFixed(4), keys: gk.slice(0, 8) });
      for (const g of gk) {
        const st = this.guidanceStats.get(g);
        const docsN = st ? st.docs.size : 1;
        const idf = Math.log(1 + (guidedCount + 1) / (docsN + 0.5));
        const reliability = docsN / (docsN + 1);
        const cur = gWeights.get(g) || { raw: 0, docs: docsN, idf: 0, reliability: 0 };
        cur.raw += rel * Math.max(0.25, idf) * reliability * (1 + 0.1 * Math.log1p(doc.rec?.support || 1));
        cur.idf = Math.max(cur.idf, idf);
        cur.reliability = Math.max(cur.reliability, reliability);
        gWeights.set(g, cur);
      }
    }
    if (!gWeights.size) return empty;
    const rawSum = [...gWeights.values()].reduce((n, x) => n + x.raw, 0) || 1;
    const nKeys = gWeights.size;
    const keys = [];
    let wSum = 0, uncertainSum = 0, conflict = [];
    let nLen = 0, lenSum = 0, lenAbs = 0, nClause = 0, clauseSum = 0, nNov = 0, novSum = 0;
    const terminal = new Map();
    for (const [g, info] of gWeights) {
      const nw = Math.max(0.1, Math.min(3, info.raw / (rawSum / nKeys)));
      const { consistency, docs } = this._guidanceConsistency(g);
      const conflicted = docs >= 2 && consistency < 0.5;
      if (conflicted) conflict.push(g);
      uncertainSum += nw * (1 - consistency);
      wSum += nw;
      keys.push({
        key: g, weight: +nw.toFixed(4), raw: +info.raw.toFixed(4), docs, idf: +info.idf.toFixed(4),
        reliability: +info.reliability.toFixed(4), consistency: +consistency.toFixed(4), conflicted
      });
      const st = this.guidanceStats.get(g);
      if (st) {
        for (const outcome of st.outcomes.values()) {
          const f = outcome.features;
          nLen++; lenSum += f.length;
          nClause++; clauseSum += f.clauses;
          nNov++; novSum += f.novelty;
          terminal.set(f.terminal, (terminal.get(f.terminal) || 0) + 1);
        }
        // Tolerance uses the global spread of this guidance key's outcomes.
        if (st.outcomes.size) {
          const vals = [...st.outcomes.values()].map(o => o.features.length);
          const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
          lenAbs += nw * (vals.reduce((a, b) => a + Math.abs(b - mean), 0) / vals.length + 0.5);
        }
      }
    }
    keys.sort((a, b) => b.weight - a.weight || a.key.localeCompare(b.key));
    const uncertainty = Math.max(0, Math.min(1, wSum ? uncertainSum / wSum : 1));
    const termProb = new Map();
    for (const [t, n] of terminal) termProb.set(t, n / Math.max(1, nLen));
    // Token bias used by candidate construction (transition sampling).
    const tokenBias = new Map();
    for (const k of keys) {
      const row = this.guidanceAssoc.get(k.key);
      if (!row) continue;
      let rowSum = 0;
      for (const w of row.values()) rowSum += w;
      const denom = 1 + Math.log1p(rowSum);
      for (const [rk, w] of row) {
        if (!rk.trim()) continue;
        tokenBias.set(rk, (tokenBias.get(rk) || 0) + k.weight * Math.log1p(w) / denom / Math.max(1, Math.sqrt(nKeys)));
      }
    }
    const reliabilityMean = keys.reduce((n, k) => n + k.reliability, 0) / nKeys;
    return {
      keys, weights: new Map(keys.map(k => [k.key, k.weight])), tokenBias,
      conflict, uncertainty: +uncertainty.toFixed(4),
      strength: +(Math.min(1, nKeys / 2) * reliabilityMean * (1 - 0.5 * uncertainty)).toFixed(4),
      length: { target: nLen ? lenSum / nLen : null, tolerance: nLen ? Math.max(0.75, lenAbs / wSum) : null },
      clauses: { target: nClause ? clauseSum / nClause : null },
      terminal: termProb, novelty: nNov ? novSum / nNov : null,
      sources, inputContent: new Set(inputKeys.filter(k => /[\p{L}\p{N}]/u.test(k)))
    };
  }

  // Compare a candidate against the guidance profile's response features.
  // Returns a score roughly in [-0.5, +0.6]; positive means the candidate's
  // shape fits the outcomes seen when this guidance was present.
  _guidanceFeatureScore(candidateKeys, profile) {
    if (!profile || !profile.keys || !profile.keys.length) return 0;
    const nonSpace = candidateKeys.filter(k => k.trim());
    const content = nonSpace.filter(k => /[\p{L}\p{N}]/u.test(k));
    const len = content.length;
    const last = nonSpace.length ? nonSpace[nonSpace.length - 1] : '';
    const endsPunct = /^[.!?…]$/.test(last);
    const punct = nonSpace.filter(k => /^[.!?…]$/.test(k)).length;
    const clauses = Math.max(1, punct + (endsPunct ? 0 : 1));
    const terminal = endsPunct ? last : 'none';
    const inputSet = profile.inputContent || new Set();
    const novelty = len ? content.filter(k => !inputSet.has(k)).length / len : 0;
    let score = 0;
    const target = profile.length.target;
    const tol = profile.length.tolerance ?? 1;
    if (target !== null && target !== undefined) {
      const fit = Math.exp(-Math.abs(len - target) / (tol + 1));
      score += 0.55 * (fit - 0.55);
    }
    if (profile.clauses.target !== null && profile.clauses.target !== undefined) {
      const cfit = Math.exp(-Math.abs(clauses - profile.clauses.target) / 1.5);
      score += 0.22 * (cfit - 0.6);
    }
    if (profile.terminal.size) {
      const p = profile.terminal.get(terminal) || 0;
      score += 0.18 * (p - 0.5);
    }
    if (profile.novelty !== null && profile.novelty !== undefined) {
      score += 0.25 * ((1 - Math.min(1, Math.abs(novelty - profile.novelty))) - 0.6);
    }
    return score * profile.strength;
  }

  // --- similarity helpers ------------------------------------------------
  // Dice overlap over content keys. Whitespace tokens are ignored so every
  // message does not look partly similar to every other message.
  dice(a, b) {
    const A = new Set((a || []).filter(k => k && k.trim()));
    const B = new Set((b || []).filter(k => k && k.trim()));
    if (!A.size || !B.size) return 0;
    let shared = 0;
    for (const x of A) if (B.has(x)) shared++;
    return (2 * shared) / (A.size + B.size);
  }

  conceptVector(keys) {
    this.ensureConcepts();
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
  // Direct lexical and concept evidence come first. When that evidence is
  // weak, bounded lexical near-matches and multi-hop concept paths are added
  // with a discount and are reported separately as hypotheses.
  relevance(doc, inputKeys, inputConcept, prevKeys, opts = {}) {
    const directLexical = this.dice(inputKeys, doc.inputKeys);
    let lexical = directLexical;
    let fuzzy = 0, approximations = [];
    if (directLexical < 0.5) {
      const soft = this.softDice(inputKeys, doc.inputKeys);
      if (soft.score > lexical) {
        lexical = 0.8 * soft.score;
        fuzzy = +soft.score.toFixed(4);
        approximations = soft.approximations.slice(0, 3);
      }
    }
    const concept = this.cosineMaps(inputConcept, this.conceptVector(doc.inputKeys.concat(doc.replyKeys)));
    const prevDice = prevKeys?.length ? this.dice(prevKeys, doc.contextKeys) : 0;
    let contextScore = 0;
    if (doc.contextKey) {
      // Scoped examples only count when the preceding context is similar
      // enough. Similarity uses learned lexical and concept evidence, not
      // exact string matching alone.
      const contextMatch = this.contextSimilarity(prevKeys, doc.contextKeys);
      if (contextMatch < 0.34) return { score: 0, lexical, directLexical, fuzzy, concept, indirect: 0, paths: [], approximations, contextScore: 0, scoped: true, eligible: false, broadened: false };
      contextScore = contextMatch;
    }
    let indirect = 0, paths = [];
    const indirectMap = opts.indirect;
    if (indirectMap && indirectMap.size && (directLexical + concept * 0.35) < 0.55) {
      const docKeys = [...new Set(this.contentKeys(doc.inputKeys.concat(doc.replyKeys)))];
      const hits = [];
      for (const k of docKeys) {
        const h = indirectMap.get(k);
        if (h) hits.push({ key: k, ...h });
      }
      hits.sort((a, b) => b.weight - a.weight);
      const top = hits.slice(0, 3);
      let sum = 0;
      for (const h of top) sum += h.weight;
      indirect = Math.min(1, sum / Math.sqrt(Math.max(1, top.length) + 1));
      paths = top.map(h => ({ from: h.path[0], to: h.key, path: h.path, hop: h.hop, weight: +h.weight.toFixed(3) }));
    }
    const score = lexical * 1.0 + concept * 0.35 + prevDice * 0.25 + contextScore * 0.5 + indirect * 0.35;
    return {
      score, lexical, directLexical, fuzzy, concept, indirect, paths, approximations,
      contextScore, scoped: !!doc.contextKey, eligible: true, broadened: fuzzy > 0 || indirect > 0
    };
  }

  // Similarity of the preceding conversation to a stored context. Uses exact
  // overlap, then lexical near-matches, then learned concept overlap.
  contextSimilarity(prevKeys, docKeys) {
    const P = this.contentKeys(prevKeys), D = this.contentKeys(docKeys);
    if (!P.length || !D.length) return 0;
    let s = this.dice(P, D);
    if (s < 0.5) s = Math.max(s, 0.75 * this.softDice(P, D).score);
    if (s < 0.34) {
      const c = this.cosineMaps(this.conceptVector(P), this.conceptVector(D));
      s = Math.max(s, 0.6 * c);
    }
    return Math.min(1, s);
  }

  // Contextual reply evidence from preceding turns: how strongly candidate
  // tokens are associated with the current preceding context in learned data.
  contextBias(candidateKeys, prevKeys) {
    if (!prevKeys?.length || !this.contextAssoc.size) return 0;
    const prevContent = [...new Set(this.contentKeys(prevKeys))].slice(0, 8);
    if (!prevContent.length) return 0;
    const rows = [];
    for (const pk of prevContent) {
      const row = this.contextAssoc.get(pk);
      if (row) rows.push(row);
    }
    if (!rows.length) return 0;
    const cand = [...new Set(this.contentKeys(candidateKeys))];
    if (!cand.length) return 0;
    let sum = 0;
    for (const row of rows) for (const k of cand) if (row.has(k)) sum += Math.log1p(row.get(k));
    return sum / (Math.sqrt(rows.length) * (1 + Math.sqrt(cand.length)));
  }

  // Substitution candidates from structural templates. Fixed pattern tokens
  // may match lexically close input tokens (edit distance) with a discount and
  // a reported approximation; this is not semantic equivalence.
  matchTemplates(inputKeys, { fuzzy = true, threshold = 0.7, prevKeys = [] } = {}) {
    const results = [];
    for (const tpl of this.templates) {
      if (tpl.patternKeys.length !== inputKeys.length) continue;
      if (tpl.contextKeys?.length && this.contextSimilarity(prevKeys, tpl.contextKeys) < 0.34) continue;
      let mismatch = -1, ok = true;
      const approx = [];
      for (let i = 0; i < inputKeys.length; i++) {
        if (tpl.patternKeys[i] === '*') { mismatch = i; continue; }
        if (tpl.patternKeys[i] === inputKeys[i]) continue;
        if (fuzzy) {
          const a = tpl.patternKeys[i], b = inputKeys[i];
          if (a.trim() && b.trim() && /[\p{L}\p{N}]/u.test(a) && /[\p{L}\p{N}]/u.test(b)) {
            const sim = this.lexicalSimilarity(b, a);
            if (sim >= threshold) {
              approx.push({ position: i, input: b, learned: a, similarity: +sim.toFixed(3) });
              continue;
            }
          }
        }
        ok = false; break;
      }
      if (!ok || mismatch !== tpl.slotPos) continue;
      const newKey = inputKeys[tpl.slotPos];
      if (!newKey || newKey === tpl.slotKey) continue; // exact match handled as reuse
      const minSim = approx.length ? Math.min(...approx.map(a => a.similarity)) : 1;
      const classFit = this.features.conceptAbstraction ? this.abstractionFit(tpl.slotKey, newKey) : 0;
      results.push({ tpl, newKey, approx, minSim, classFit });
    }
    results.sort((a, b) => (b.classFit - a.classFit) || b.minSim - a.minSim || b.tpl.weight - a.tpl.weight);
    return results;
  }

  // Multi-slot frames: fixed wording stays, every slot is filled from the
  // matching input position. At least one slot must differ from the learned
  // example, so a pure copy is left to reuse.
  matchFrames(inputKeys, { prevKeys = [], surfaceByKey = new Map(), fuzzy = true, threshold = 0.7 } = {}) {
    const results = [];
    for (const frame of this.frames) {
      if (frame.patternKeys.length !== inputKeys.length) continue;
      if (frame.contextKeys?.length && this.contextSimilarity(prevKeys, frame.contextKeys) < 0.34) continue;
      const slotAt = new Map();
      for (const slot of frame.slots) {
        for (const pos of (slot.inputPositions || [slot.inputPos])) slotAt.set(pos, slot);
      }
      let ok = true, anyNovel = false;
      const approximations = [];
      const replacements = new Map();
      for (let i = 0; i < inputKeys.length; i++) {
        const slot = slotAt.get(i);
        if (slot) {
          const positions = slot.inputPositions || [slot.inputPos];
          const vals = positions.map(p => inputKeys[p]);
          if (vals.some(v => !v || !/[\p{L}\p{N}]/u.test(v))) { ok = false; break; }
          // A repeated input variable must bind the same surface key at every
          // one of its positions; inconsistent bindings reject the frame.
          if (vals.some(v => v !== vals[0])) { ok = false; break; }
          const inp = vals[0];
          replacements.set(slot.inputPos, surfaceByKey.get(inp) || inp);
          if (inp !== slot.key) anyNovel = true;
          continue;
        }
        const p = frame.patternKeys[i];
        if (p === inputKeys[i]) continue;
        if (fuzzy) {
          const a = p, b = inputKeys[i];
          if (a.trim() && b.trim() && /[\p{L}\p{N}]/u.test(a) && /[\p{L}\p{N}]/u.test(b)) {
            const sim = this.lexicalSimilarity(b, a);
            if (sim >= threshold) {
              approximations.push({ position: i, input: b, learned: a, similarity: +sim.toFixed(3) });
              continue;
            }
          }
        }
        ok = false; break;
      }
      if (!ok || !anyNovel) continue;
      const minSim = approximations.length ? Math.min(...approximations.map(a => a.similarity)) : 1;
      let classFit = 0;
      if (this.features.conceptAbstraction) {
        for (const slot of frame.slots) {
          const inp = inputKeys[slot.inputPos];
          const fit = this.abstractionFit(slot.key, inp);
          if (fit !== 0) classFit += fit;
        }
        classFit = Math.max(-1, Math.min(1, classFit));
      }
      const bindings = this.features.compositionalBinding ? frame.slots.map(slot => {
        const bound = inputKeys[slot.inputPos];
        return {
          varId: slot.varId || `v${slot.inputPos}`,
          key: slot.key,
          boundKey: bound,
          inputPositions: (slot.inputPositions || [slot.inputPos]).slice(),
          replyPositions: (slot.replyPositions || [slot.replyIndex]).slice(),
          released: bound !== slot.key
        };
      }) : [];
      results.push({ frame, replacements, approx: approximations, minSim, classFit, bindings });
    }
    results.sort((a, b) => (b.classFit - a.classFit) || b.minSim - a.minSim || b.frame.weight - a.frame.weight);
    return results;
  }

  applyFrame(frame, replacements) {
    const tokens = frame.replyTexts.slice();
    for (const slot of frame.slots) {
      const rep = replacements.get(slot.inputPos);
      if (rep === undefined) continue;
      for (const pos of (slot.replyPositions || [slot.replyIndex])) {
        let text = rep;
        const original = tokens[pos] || '';
        if (original && /^\p{Lu}/u.test(original) && text && /^\p{Ll}/u.test(text)) text = text[0].toUpperCase() + text.slice(1);
        tokens[pos] = text;
      }
    }
    return tokens.join('');
  }

  // Summary of multi-reference binding frames and their matches on an input.
  // Frames are learned only when an input key is reused in the reply; no
  // coreference rules or word lists are involved.
  bindingSummary(keys = []) {
    const multiFrames = this.frames.filter(f => f.slots.some(s => (s.replyPositions?.length || 1) > 1 || (s.inputPositions?.length || 1) > 1));
    if (!this.features.compositionalBinding) return { mode: 'off', multiRefFrames: 0, active: [] };
    const matches = this.matchFrames(keys);
    return {
      mode: 'bound',
      multiRefFrames: multiFrames.length,
      active: matches.slice(0, 3).map(m => ({
        experienceId: m.frame.experienceId,
        inputPattern: m.frame.pattern,
        bindings: m.bindings,
        repeatedSlots: m.bindings.filter(b => b.replyPositions.length > 1 || b.inputPositions.length > 1).length,
        consistency: 'consistent'
      }))
    };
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

  // Guidance evidence for a candidate. With a profile from guidanceProfile(),
  // each active guidance key is weighted by relevance, idf and reliability,
  // response features add a bounded shape score, and unresolved conflict
  // lowers confidence instead of forcing one interpretation.
  guidanceScore(candidateKeys, guidanceKeys, profile = null) {
    const hasProfile = profile && profile.keys && profile.keys.length > 0;
    if ((!guidanceKeys || !guidanceKeys.length) && !hasProfile) return 0;
    const content = [...new Set((candidateKeys || []).filter(k => k && k.trim()))];
    if (!content.length) return 0;
    let sum = 0;
    if (hasProfile) {
      for (const k of profile.keys) {
        const row = this.guidanceAssoc.get(k.key);
        if (!row) continue;
        for (const ck of content) if (row.has(ck)) sum += k.weight * Math.log1p(row.get(ck));
      }
    } else {
      for (const g of new Set(guidanceKeys)) {
        const row = this.guidanceAssoc.get(g);
        if (!row) continue;
        for (const ck of content) if (row.has(ck)) sum += Math.log1p(row.get(ck));
      }
    }
    const gCount = hasProfile ? profile.keys.length : new Set(guidanceKeys).size;
    const tokenScore = sum / (Math.sqrt(content.length) * (1 + Math.sqrt(gCount)));
    let score = tokenScore;
    if (hasProfile) {
      score = Math.max(0, score + this._guidanceFeatureScore(content, profile) * 0.9);
      score *= Math.max(0.25, 1 - 0.6 * profile.uncertainty);
    }
    return score;
  }
}
