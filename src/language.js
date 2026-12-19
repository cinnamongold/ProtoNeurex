// Derived learned-language state. Everything here is rebuilt from the
// authoritative experience store plus the tokenizer, so corrections never
// double-count and no second copy of user knowledge exists.

import { BOS_ID, EOS_ID, UNK_ID } from './tokenizer.js';
import { extractRewriteRules, alignmentTokens } from './differential.js';
import { FEATURE_DEFAULTS, normalizeFeatureFlags, sparseCosine, topEntries, parseTemporalQuery } from './features.js';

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
    this._phrasesDirty = true;
    this._rolesDirty = true;
    this._agreementDirty = true;
    this._analogiesDirty = true;
    this._contradictionsDirty = true;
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
    this._conceptEdgeDocs = new Map();
    this._conceptsDirty = true;
    this._sensesDirty = true;
    this._abstractionsDirty = true;
    this._relationsDirty = true;
    this._phrasesDirty = true;
    this._rolesDirty = true;
    this._agreementDirty = true;
    this._analogiesDirty = true;
    this._contradictionsDirty = true;
    this.phrases = [];
    this.phraseFrames = [];
    this.phraseFollowers = new Map();
    this.roleFrames = [];
    this.agreementFrames = [];
    this.analogies = [];
    this.analogySchemas = [];
    this.contradictions = [];
    this._contradictionByInput = new Map();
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
    this._allRecords = [];
    this.beliefs = new Map();       // belief claim id -> revised claim + audit history
    this.beliefsByInput = new Map(); // canonical input key -> claim group
    this.beliefEvents = [];
    this.sources = new Map();       // source label -> reliability evidence
    this.sourceOfRecord = new Map(); // experience id -> source label
    this.timeline = new Map();       // canonical input key -> validity-interval claims
    this.temporalNowMs = null;
    this.temporalEventCount = 0;
    this.consolidations = [];
    this.consolidationByInput = new Map();
    this.interference = [];
    this.interferenceByInput = new Map();
    this.keyDocCounts = new Map();
    this.inquiryFrames = [];
    this.goalHypotheses = [];
    this.subgoalFrames = [];
    this.constraintRules = [];
    this.constraintImplications = [];
    this.constraintCooc = new Map();
    this.causalHypotheses = [];
    this.outcomeTransitions = [];
    this.outcomeStates = [];
    this.outcomeBaseline = null;
    this.outcomeDocCount = 0;
    this.episodic = {
      postings: new Map(), docById: new Map(), docTags: new Map(), docConceptTags: new Map(),
      docOrder: new Map(), dirtyConcept: new Set(), updates: 0, conceptUpdates: 0, lastQuery: null
    };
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
      // Member provenance links each member to its supporting examples, and
      // exceptions retain non-shared neighbours that belong to a member rather
      // than the whole class. Exceptions are evidence for the member only; a
      // class fit never transfers them to another member or a novel instance.
      const memberLinks = [];
      const sharedCounts = new Map();
      for (const m of g.members) {
        const row = this.concepts.get(m);
        if (!row) continue;
        for (const n of row.keys()) sharedCounts.set(n, (sharedCounts.get(n) || 0) + 1);
      }
      const majority = Math.floor(g.members.length / 2) + 1;
      const shared = new Set();
      for (const [n, c] of sharedCounts) if (c >= majority) shared.add(n);
      const exceptions = [];
      for (const m of g.members) {
        const mDocs = [...(this._conceptDocs.get(m) || [])];
        memberLinks.push({ key: m, docs: mDocs.length, docIds: mDocs.slice(0, 6) });
        const row = this.concepts.get(m) || new Map();
        const dev = [...row]
          .filter(([n]) => !shared.has(n))
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .slice(0, 4)
          .map(([n, w]) => ({ key: n, weight: +w.toFixed(4) }));
        if (dev.length) exceptions.push({ key: m, neighbors: dev, docs: mDocs.length, docIds: mDocs.slice(0, 4) });
      }
      const entry = {
        id,
        members: g.members.slice(0, 12),
        memberLinks: memberLinks.slice(0, 12),
        exceptions: exceptions.slice(0, 12),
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
          memberLinks: cls ? cls.memberLinks.slice(0, limit) : [],
          exceptions: cls ? cls.exceptions.slice(0, limit) : [],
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

  // --- feature 12: contradiction detection -------------------------------
  // Group learned claims by normalized input content keys. Claims that meet
  // under the same scope (global or identical context) and differ in reply are
  // genuine conflicts; both sides stay in the store and in the reply pool.
  // An unresolved conflict (minority support share >= 0.2) balances the reply
  // candidates and flags uncertainty. Claims that occur only in different
  // contexts are contextual exceptions, not genuine conflicts. Different
  // contexts are compared through learned context similarity.
  _normalizeContentKey(keys) {
    return [...new Set((keys || []).filter(k => this._isLexicalKey(k)).map(k => this.canonKey(k)))].join(' ');
  }

  ensureContradictions() {
    if (!this._contradictionsDirty) return this.contradictions;
    this._contradictionsDirty = false;
    this.contradictions = [];
    this._contradictionByInput = new Map();
    if (!this.features.contradictionDetection) return this.contradictions;
    const docs = this.docs.slice(0, 600);
    const byInput = new Map();
    for (const doc of docs) {
      const inputKey = this._normalizeContentKey(doc.inputKeys);
      const replyKey = this._normalizeContentKey(doc.replyKeys);
      if (!inputKey || !replyKey) continue;
      const scopeText = String(doc.rec.context?.after || '').trim();
      const scopeKey = scopeText ? this._normalizeContentKey(this.keyList(scopeText)) : '';
      const support = Math.max(1, doc.rec.support || 1);
      let g = byInput.get(inputKey);
      if (!g) { g = { inputKey, input: doc.rec.input, variants: new Map(), scopes: new Map() }; byInput.set(inputKey, g); }
      let v = g.variants.get(replyKey);
      if (!v) { v = { replyKey, reply: doc.rec.reply, docs: new Map(), scopes: new Map() }; g.variants.set(replyKey, v); }
      v.docs.set(doc.id, { docId: doc.id, support, scopeKey, scopeText });
      if (!v.scopes.has(scopeKey)) v.scopes.set(scopeKey, { support: 0, docIds: [] });
      const vs = v.scopes.get(scopeKey);
      vs.support += support;
      if (!vs.docIds.includes(doc.id)) vs.docIds.push(doc.id);
      let sc = g.scopes.get(scopeKey);
      if (!sc) { sc = { scopeKey, scopeText: scopeKey ? scopeText : 'global', support: 0, docIds: [], replyKeys: new Set() }; g.scopes.set(scopeKey, sc); }
      sc.support += support;
      if (!sc.docIds.includes(doc.id)) sc.docIds.push(doc.id);
      sc.replyKeys.add(replyKey);
    }
    const out = [];
    for (const g of byInput.values()) {
      if (g.variants.size < 2) continue;
      const variants = [];
      for (const v of g.variants.values()) {
        const scopes = [...v.scopes.entries()].map(([scopeKey, info]) => ({
          scopeKey: scopeKey || 'global', rawScopeKey: scopeKey, scopeText: scopeKey ? (g.scopes.get(scopeKey)?.scopeText || scopeKey) : 'global',
          support: info.support, docIds: info.docIds.slice()
        }));
        const support = [...v.docs.values()].reduce((n, d) => n + d.support, 0);
        variants.push({
          replyKey: v.replyKey, reply: v.reply, support, docIds: [...v.docs.keys()],
          scopes, scopeKeys: scopes.map(s => s.scopeKey)
        });
      }
      variants.sort((a, b) => b.support - a.support || a.replyKey.localeCompare(b.replyKey));
      const genuine = [];
      for (const sc of g.scopes.values()) {
        if (sc.replyKeys.size < 2) continue;
        const scopedVariants = [];
        for (const v of g.variants.values()) {
          const info = v.scopes.get(sc.scopeKey);
          if (!info || info.support <= 0) continue;
          scopedVariants.push({ replyKey: v.replyKey, reply: v.reply, support: info.support, docIds: info.docIds.slice() });
        }
        scopedVariants.sort((a, b) => b.support - a.support || a.replyKey.localeCompare(b.replyKey));
        const total = scopedVariants.reduce((n, x) => n + x.support, 0);
        const minSupport = Math.min(...scopedVariants.map(x => x.support));
        const minorityShare = minSupport / Math.max(1, total);
        const resolved = minorityShare < 0.2;
        genuine.push({
          scopeKey: sc.scopeKey || 'global', rawScopeKey: sc.scopeKey, scopeText: sc.scopeKey ? sc.scopeText : 'global',
          variants: scopedVariants, support: total, docIds: sc.docIds.slice(),
          resolved, status: resolved ? 'resolved' : 'unresolved',
          minorityShare: +minorityShare.toFixed(4), uncertainty: +(2 * minorityShare).toFixed(4), retained: true
        });
      }
      genuine.sort((a, b) => (a.scopeKey === 'global' ? -1 : 0) - (b.scopeKey === 'global' ? -1 : 0) || b.support - a.support);
      const exceptions = [];
      for (let i = 0; i < variants.length; i++) {
        for (let j = i + 1; j < variants.length; j++) {
          const A = variants[i], B = variants[j];
          const shared = A.scopeKeys.filter(k => B.scopeKeys.includes(k));
          if (shared.length) continue;
          if (A.scopeKeys.every(k => k === 'global') && B.scopeKeys.every(k => k === 'global')) continue;
          exceptions.push({
            variants: [A.replyKey, B.replyKey], scopes: [A.scopeKeys.slice(), B.scopeKeys.slice()],
            docIds: [...new Set([...A.docIds, ...B.docIds])],
            scopeTexts: [A.scopes.map(s => s.scopeText), B.scopes.map(s => s.scopeText)]
          });
        }
      }
      const kind = genuine.length && exceptions.length ? 'mixed-conflict-and-exception' : genuine.length ? 'genuine-conflict' : 'contextual-exception';
      const unresolved = genuine.some(x => x.status === 'unresolved');
      const status = genuine.length ? (unresolved ? 'unresolved' : 'resolved') : 'contextual-exception';
      const docIds = [...new Set(variants.flatMap(v => v.docIds))];
      const group = {
        id: '', inputKey: g.inputKey, input: g.input, kind, status, comparable: genuine.length > 0, retained: true,
        uncertainty: genuine.length ? Math.max(...genuine.map(x => x.uncertainty)) : 0,
        genuine, exceptions, variants: variants.map(v => ({
          replyKey: v.replyKey, reply: v.reply, support: v.support, docIds: v.docIds.slice(),
          scopes: v.scopes.map(s => ({ ...s, scopeKeys: undefined }))
        })), docIds, scopeCount: g.scopes.size
      };
      out.push(group);
    }
    out.sort((a, b) => (b.genuine.length ? 1 : 0) - (a.genuine.length ? 1 : 0) || a.inputKey.localeCompare(b.inputKey));
    out.forEach((g, i) => { g.id = 'ctr_' + (i + 1); this._contradictionByInput.set(g.inputKey, g); });
    this.contradictions = out.slice(0, 120);
    return this.contradictions;
  }

  contradictionProfile(inputKeys, prevKeys = []) {
    if (!this.features.contradictionDetection) {
      return { mode: 'off', active: false, inputKey: null, groupId: null, kind: null, genuine: [], unresolved: false, resolved: false, uncertainty: 0, contextual: null, variants: [], maxSupport: 0 };
    }
    this.ensureContradictions();
    const inputKey = this._normalizeContentKey(inputKeys);
    const group = this._contradictionByInput.get(inputKey);
    if (!group) return { mode: 'scoped', active: false, inputKey, groupId: null, kind: null, genuine: [], unresolved: false, resolved: false, uncertainty: 0, contextual: null, variants: [], maxSupport: 0 };
    const prevContent = (prevKeys || []).filter(k => this._isLexicalKey(k));
    let scopeMatch = null;
    if (prevContent.length) {
      for (const sc of group.variants.flatMap(v => v.scopes)) {
        if (sc.scopeKey === 'global' || sc.scopeKey === '') continue;
        const scopeToks = this.keyList(sc.scopeText).filter(k => this._isLexicalKey(k));
        const sim = this.contextSimilarity(prevKeys, scopeToks);
        if (sim >= 0.34 && (!scopeMatch || sim > scopeMatch.match || (sim === scopeMatch.match && sc.support > scopeMatch.support))) {
          scopeMatch = { scopeKey: sc.scopeKey, scopeText: sc.scopeText, match: +sim.toFixed(4), support: sc.support };
        }
      }
    }
    const genuine = group.genuine.filter(g => g.rawScopeKey === '' || !prevContent.length || (scopeMatch && scopeMatch.scopeKey === g.scopeKey));
    let contextual = null;
    if (scopeMatch && group.exceptions.length) {
      const matchedRaw = scopeMatch.scopeKey === 'global' ? '' : scopeMatch.scopeKey;
      const allowedKeys = [], otherKeys = [], scopedVariants = [];
      for (const v of group.variants) {
        const inScope = v.scopes.find(s => (s.rawScopeKey ?? (s.scopeKey === 'global' ? '' : s.scopeKey)) === matchedRaw);
        if (inScope) { allowedKeys.push(v.replyKey); scopedVariants.push({ replyKey: v.replyKey, reply: v.reply, support: inScope.support, docIds: inScope.docIds.slice() }); }
        else otherKeys.push(v.replyKey);
      }
      contextual = {
        active: allowedKeys.length > 0, scopeKey: scopeMatch.scopeKey, scopeText: scopeMatch.scopeText,
        match: scopeMatch.match, allowedKeys, otherKeys, variants: scopedVariants,
        scopes: [...new Set(group.variants.flatMap(v => v.scopes.map(s => s.scopeText)))].slice(0, 12)
      };
    }
    const unresolved = genuine.some(g => g.status === 'unresolved');
    const resolved = genuine.length > 0 && !unresolved;
    const uncertainty = genuine.length ? Math.max(...genuine.map(g => g.uncertainty)) : 0;
    const maxSupport = Math.max(...group.variants.map(v => v.support));
    return {
      mode: 'scoped', active: genuine.length > 0 || !!(contextual && contextual.active),
      inputKey, groupId: group.id, kind: group.kind, genuine, unresolved, resolved, uncertainty: +uncertainty.toFixed(4),
      contextual, maxSupport,
      variants: group.variants.map(v => ({ replyKey: v.replyKey, reply: v.reply, support: v.support, docIds: v.docIds.slice(), scopes: v.scopes.map(s => ({ ...s })) }))
    };
  }

  contradictionCandidate(candidateKeys, profile) {
    if (!profile || profile.mode === 'off' || !profile.active) return null;
    const ckey = this._normalizeContentKey(candidateKeys);
    const variant = profile.variants.find(v => v.replyKey === ckey);
    if (!variant) return null;
    let factor = 1;
    const info = {
      factor: 1, matched: true, replyKey: ckey, reply: variant.reply, support: variant.support,
      maxSupport: profile.maxSupport, kind: profile.kind, status: null, phase: null, scopeFit: null
    };
    if (profile.unresolved && profile.genuine.length) {
      const g = profile.genuine[0];
      const maxS = Math.max(...g.variants.map(x => x.support));
      const mine = g.variants.find(x => x.replyKey === ckey)?.support ?? variant.support;
      factor = Math.min(1.8, Math.sqrt(maxS / Math.max(1, mine)));
      info.status = g.status;
      info.uncertainty = g.uncertainty;
      info.phase = 'balancing';
      info.balanceFactor = +factor.toFixed(3);
    } else if (profile.resolved && profile.genuine.length) {
      const g = profile.genuine[0];
      const maxS = Math.max(...g.variants.map(x => x.support), variant.support);
      const mine = g.variants.find(x => x.replyKey === ckey)?.support ?? variant.support;
      factor = 0.85 + 0.35 * (mine / Math.max(1, maxS));
      info.status = 'resolved';
      info.uncertainty = g.uncertainty;
      info.phase = 'resolved';
      info.balanceFactor = +factor.toFixed(3);
    }
    if (profile.contextual && profile.contextual.active) {
      if (profile.contextual.allowedKeys.includes(ckey)) {
        factor *= 1 + 0.4 * profile.contextual.match;
        info.scopeFit = 'matched';
      } else if (profile.contextual.otherKeys.includes(ckey)) {
        factor *= 0.55;
        info.scopeFit = 'mismatched';
      }
      info.scopeKey = profile.contextual.scopeKey;
      info.scopeMatch = profile.contextual.match;
    }
    info.factor = +factor.toFixed(4);
    return info;
  }

  contradictionSummary(inputKeys = [], prevKeys = []) {
    if (!this.features.contradictionDetection) {
      return { mode: 'off', groupCount: 0, genuineCount: 0, exceptionCount: 0, unresolvedCount: 0, resolvedCount: 0, groups: [], active: null, profile: null };
    }
    this.ensureContradictions();
    const profile = this.contradictionProfile(inputKeys, prevKeys);
    const genuineScopes = this.contradictions.flatMap(g => g.genuine);
    return {
      mode: 'scoped', groupCount: this.contradictions.length,
      genuineCount: this.contradictions.filter(g => g.genuine.length > 0).length,
      exceptionCount: this.contradictions.filter(g => g.exceptions.length > 0 && g.genuine.length === 0).length,
      unresolvedCount: genuineScopes.filter(g => g.status === 'unresolved').length,
      resolvedCount: genuineScopes.filter(g => g.status === 'resolved').length,
      groups: this.contradictions.slice(0, 12).map(g => ({
        id: g.id, inputKey: g.inputKey, input: g.input, kind: g.kind, status: g.status, comparable: g.comparable,
        retained: g.retained, uncertainty: g.uncertainty, docIds: g.docIds.slice(),
        genuine: g.genuine.map(x => ({
          scopeKey: x.scopeKey, scopeText: x.scopeText, status: x.status, resolved: x.resolved,
          uncertainty: x.uncertainty, minorityShare: x.minorityShare, support: x.support, docIds: x.docIds.slice(),
          variants: x.variants.map(v => ({ replyKey: v.replyKey, reply: v.reply, support: v.support, docIds: v.docIds.slice() }))
        })),
        exceptions: g.exceptions.map(x => ({ variants: x.variants.slice(), scopes: x.scopes.map(s => s.slice()), docIds: x.docIds.slice(), scopeTexts: x.scopeTexts.map(s => s.slice()) })),
        variants: g.variants.map(v => ({
          replyKey: v.replyKey, reply: v.reply, support: v.support, docIds: v.docIds.slice(),
          scopes: v.scopes.map(s => ({ scopeKey: s.scopeKey, scopeText: s.scopeText, support: s.support, docIds: s.docIds.slice() }))
        }))
      })),
      active: profile.active ? {
        groupId: profile.groupId, inputKey: profile.inputKey, kind: profile.kind, mode: profile.mode,
        unresolved: profile.unresolved, resolved: profile.resolved, uncertainty: profile.uncertainty,
        genuine: profile.genuine.map(g => ({ scopeKey: g.scopeKey, status: g.status, uncertainty: g.uncertainty, support: g.support, variants: g.variants.map(v => ({ replyKey: v.replyKey, support: v.support })) })),
        contextual: profile.contextual ? { active: profile.contextual.active, scopeKey: profile.contextual.scopeKey, scopeText: profile.contextual.scopeText, match: profile.contextual.match, allowedKeys: profile.contextual.allowedKeys.slice(), otherKeys: profile.contextual.otherKeys.slice() } : null
      } : null,
      profile: {
        mode: profile.mode, active: profile.active, inputKey: profile.inputKey, groupId: profile.groupId, kind: profile.kind,
        unresolved: profile.unresolved, resolved: profile.resolved, uncertainty: profile.uncertainty,
        variants: profile.variants.map(v => ({ replyKey: v.replyKey, reply: v.reply, support: v.support, docIds: v.docIds.slice() })),
        contextual: profile.contextual
      }
    };
  }

  // --- feature 10: analogical mapping ------------------------------------
  // Documents with the same input/output lengths and surface-identity mapping
  // shape are aligned even when their reply literal words differ. A schema
  // with at least two supporting examples supplies openness per input
  // position; smaller target clusters (including single examples) inherit that
  // openness but use their own literal words. Alignments and uncertainty are
  // reported explicitly.
  _analogyDocView(doc) {
    const inLex = this.tokensWithOffsets(doc.rec.input).filter(t => this._isLexicalKey(t.key));
    const outLex = this.tokensWithOffsets(doc.rec.reply).filter(t => this._isLexicalKey(t.key));
    const ik = inLex.map(t => t.key), ok = outLex.map(t => t.key);
    if (!ik.length || !ok.length) return null;
    if (new Set(ik).size !== ik.length) return null;
    const mapped = [];
    const replyOwner = new Map();
    for (let i = 0; i < ik.length; i++) {
      const hits = [];
      for (let j = 0; j < ok.length; j++) if (ok[j] === ik[i]) hits.push(j);
      if (hits.length !== 1) continue;
      mapped.push({ inputPos: i, replyPos: hits[0], key: ik[i] });
      replyOwner.set(hits[0], i);
    }
    if (!mapped.length) return null;
    const replySkeletonKeys = ok.map((k, j) => replyOwner.has(j) ? '*' : k);
    if (!replySkeletonKeys.some(k => k !== '*')) return null;
    const mappingPairs = mapped.map(m => m.inputPos + '>' + m.replyPos).join(',');
    const shapeKey = [ik.length, ok.length, mappingPairs].join('|');
    const replySkeletonKey = [ik.length, ok.length, mappingPairs, replySkeletonKeys.join('\u0001')].join('|');
    return {
      doc, inLex, outLex, ik, ok, mapped, replyOwner, replySkeletonKeys, mappingPairs,
      shapeKey, replySkeletonKey, replyLiteralPositions: replySkeletonKeys.map((k, j) => k === '*' ? -1 : j).filter(j => j >= 0)
    };
  }

  ensureAnalogies() {
    if (!this._analogiesDirty) return this.analogies;
    this._analogiesDirty = false;
    this.analogies = [];
    this.analogySchemas = [];
    if (!this.features.analogyMapping) return this.analogies;
    const docs = this.docs.slice(0, 400);
    const shapeGroups = new Map();
    for (const doc of docs) {
      const view = this._analogyDocView(doc);
      if (!view) continue;
      if (!shapeGroups.has(view.shapeKey)) shapeGroups.set(view.shapeKey, []);
      shapeGroups.get(view.shapeKey).push(view);
    }
    const schemas = [];
    for (const [shapeKey, views] of shapeGroups) {
      if (views.length < 3) continue;
      const clusters = new Map();
      for (const v of views) {
        if (!clusters.has(v.replySkeletonKey)) clusters.set(v.replySkeletonKey, []);
        clusters.get(v.replySkeletonKey).push(v);
      }
      const builtSchemas = [];
      for (const [clusterKey, cviews] of clusters) {
        if (cviews.length < 2) continue;
        const first = cviews[0];
        const openness = [];
        for (let i = 0; i < first.ik.length; i++) {
          const counts = new Map();
          for (const v of cviews) counts.set(v.ik[i], (counts.get(v.ik[i]) || 0) + 1);
          const keys = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b));
          const mapped = first.mapped.find(m => m.inputPos === i) || null;
          openness.push({
            inputPos: i, open: keys.length > 1, keyCount: keys.length, keys: keys.slice(0, 24),
            sourceKey: keys.length === 1 ? keys[0] : null, mapped: !!mapped,
            replyPositions: mapped ? [mapped.replyPos] : [], counts: Object.fromEntries(keys.map(k => [k, counts.get(k)]))
          });
        }
        const replyLiterals = [];
        for (const j of first.replyLiteralPositions) replyLiterals.push({ replyPos: j, key: first.replySkeletonKeys[j] });
        const schema = {
          id: '', shapeKey, replySkeletonKey: clusterKey, support: cviews.length,
          docIds: cviews.map(v => v.doc.id).slice(0, 12), mappingPairs: first.mappingPairs,
          inputLen: first.ik.length, replyLen: first.ok.length, mapped: first.mapped,
          openness, replyLiterals
        };
        builtSchemas.push(schema);
      }
      builtSchemas.sort((a, b) => b.support - a.support || a.docIds[0].localeCompare(b.docIds[0]));
      for (const s of builtSchemas) schemas.push(s);
    }
    this.analogySchemas = schemas;
    schemas.slice(0, 24).forEach((s, i) => { s.id = 'schema_' + (i + 1); });
    const frames = [];
    for (const schema of this.analogySchemas.slice(0, 24)) {
      const group = shapeGroups.get(schema.shapeKey) || [];
      for (const target of group) {
        if (schema.docIds.includes(target.doc.id)) continue;
        // Target clusters use their own literal words at closed source positions
        // and in non-mapped reply positions; open positions keep source openness.
        const targetClusterSize = group.filter(v => v.replySkeletonKey === target.replySkeletonKey).length;
        if (targetClusterSize >= schema.support) continue;
        const pattern = [];
        const alignments = [];
        for (let i = 0; i < target.ik.length; i++) {
          const op = schema.openness[i];
          const targetKey = target.ik[i];
          if (op.open) {
            pattern.push({ type: 'open', sourceKey: null, keyCount: op.keyCount, sourceKeys: op.keys.slice(0, 8), mapped: op.mapped });
          } else {
            pattern.push({ type: 'literal', key: targetKey, sourceKey: op.sourceKey, mapped: op.mapped });
            if (targetKey !== op.sourceKey) {
              alignments.push({ side: 'input', position: i, role: op.mapped ? 'mapped-literal' : 'structure-literal', source: op.sourceKey, target: targetKey });
            }
          }
        }
        // An analogical frame needs structural literal anchors from the target;
        // a pattern made only of open slots would match arbitrary inputs.
        if (!pattern.some(p => p.type === 'literal')) continue;
        const replyText = target.doc.rec.reply;
        const parts = [];
        let cursor = 0;
        for (let j = 0; j < target.outLex.length; j++) {
          const span = target.outLex[j];
          if (span.start > cursor) parts.push({ literal: replyText.slice(cursor, span.start) });
          if (target.replyOwner.has(j)) parts.push({ slot: target.replyOwner.get(j) });
          else parts.push({ literal: span.text });
          cursor = span.end;
        }
        if (cursor < replyText.length) parts.push({ literal: replyText.slice(cursor) });
        const schemaLiteralByPos = new Map(schema.replyLiterals.map(x => [x.replyPos, x.key]));
        for (let j = 0; j < target.replySkeletonKeys.length; j++) {
          if (target.replySkeletonKeys[j] === '*') continue;
          const sourceKey = schemaLiteralByPos.get(j);
          const targetKey = target.replySkeletonKeys[j];
          if (sourceKey !== undefined && sourceKey !== targetKey) {
            alignments.push({ side: 'reply', position: j, role: 'reply-literal', source: sourceKey, target: targetKey });
          }
        }
        const openPositions = pattern.map((p, i) => p.type === 'open' ? i : -1).filter(i => i >= 0);
        const uncertainty = {
          level: targetClusterSize < 2 ? 'high' : 'moderate',
          reason: targetClusterSize < 2 ? 'single-example-target-cluster' : 'smaller-target-cluster',
          targetSupport: targetClusterSize, sourceSupport: schema.support
        };
        const frame = {
          id: '', schemaId: schema.id, sourceSchemaId: schema.id,
          sourceDocIds: schema.docIds.slice(), sourceSupport: schema.support,
          targetDocIds: [target.doc.id], targetSupport: targetClusterSize, targetDocId: target.doc.id,
          shapeKey: schema.shapeKey, pattern, replyParts: parts, openPositions, alignments, uncertainty,
          targetInputKeys: target.ik.slice(),
          mappingPairs: schema.mappingPairs, inputLen: schema.inputLen, replyLen: schema.replyLen,
          patternText: pattern.map(p => p.type === 'literal' ? p.key : '_').join(' '),
          replyText: target.replySkeletonKeys.map(k => k === '*' ? '*' : k).join(' ')
        };
        frames.push(frame);
      }
    }
    // Deduplicate generalized frames with the same target-side literals.
    const seen = new Map();
    for (const f of frames) {
      const key = f.schemaId + '|' + f.pattern.map(p => p.type === 'literal' ? p.key : '_').join(' ') + '|' + f.replyParts.map(p => p.slot !== undefined ? '<S' + p.slot + '>' : p.literal).join('');
      if (!seen.has(key)) seen.set(key, f);
    }
    const unique = [...seen.values()].sort((a, b) => b.sourceSupport - a.sourceSupport || a.targetSupport - b.targetSupport || a.patternText.localeCompare(b.patternText));
    unique.slice(0, 24).forEach((f, i) => { f.id = 'ana_' + (i + 1); });
    this.analogies = unique.slice(0, 24);
    return this.analogies;
  }

  matchAnalogies(inputOrKeys, { surfaceByKey = new Map() } = {}) {
    if (!this.features.analogyMapping) return [];
    this.ensureAnalogies();
    const text = Array.isArray(inputOrKeys) ? inputOrKeys.join('') : String(inputOrKeys ?? '');
    const inLex = this.tokensWithOffsets(text).filter(t => this._isLexicalKey(t.key));
    const keys = inLex.map(t => t.key);
    const matches = [];
    for (const frame of this.analogies) {
      if (keys.length !== frame.inputLen) continue;
      let ok = true;
      let novelOpen = 0;
      const matched = [];
      for (let i = 0; i < frame.pattern.length; i++) {
        const p = frame.pattern[i], k = keys[i];
        if (p.type === 'literal') {
          if (k !== p.key) { ok = false; break; }
          matched.push({ inputPos: i, type: 'literal', key: k, sourceKey: p.sourceKey, targetKey: p.key });
        } else {
          if (!k) { ok = false; break; }
          const novel = !(p.sourceKeys || []).includes(k);
          if (novel) novelOpen++;
          matched.push({ inputPos: i, type: 'open', key: k, novel, sourceKeyCount: p.keyCount, mapped: p.mapped });
        }
      }
      if (!ok) continue;
      const replacements = new Map();
      for (const m of matched) {
        const surface = surfaceByKey.get(m.key) || inLex[m.inputPos].text || m.key;
        replacements.set(m.inputPos, surface);
      }
      const outText = frame.replyParts.map(p => p.slot !== undefined ? (replacements.get(p.slot) || keys[p.slot] || '') : p.literal).join('').trim();
      if (!outText) continue;
      matches.push({
        frame, text: outText, matched, novelOpen,
        alignment: {
          shapeKey: frame.shapeKey, mappingPairs: frame.mappingPairs, openPositions: frame.openPositions.slice(),
          alignments: frame.alignments.map(a => ({ ...a })), novelOpenPositions: matched.filter(m => m.type === 'open' && m.novel).map(m => m.inputPos)
        },
        uncertainty: { ...frame.uncertainty }
      });
    }
    matches.sort((a, b) => b.frame.sourceSupport - a.frame.sourceSupport || b.novelOpen - a.novelOpen || a.frame.id.localeCompare(b.frame.id));
    return matches;
  }

  analogySummary(keys = []) {
    if (!this.features.analogyMapping) {
      return { mode: 'off', schemaCount: 0, frameCount: 0, schemas: [], active: [] };
    }
    this.ensureAnalogies();
    const text = Array.isArray(keys) ? keys.join('') : String(keys ?? '');
    const matches = this.matchAnalogies(text);
    return {
      mode: 'analogical-schemas',
      schemaCount: this.analogySchemas.length,
      frameCount: this.analogies.length,
      schemas: this.analogySchemas.slice(0, 8).map(s => ({
        id: s.id, support: s.support, docIds: s.docIds.slice(), mappingPairs: s.mappingPairs,
        inputLen: s.inputLen, replyLen: s.replyLen, replyLiterals: s.replyLiterals.map(x => ({ ...x })),
        openness: s.openness.map(o => ({ inputPos: o.inputPos, open: o.open, keyCount: o.keyCount, keys: o.keys.slice(), sourceKey: o.sourceKey, mapped: o.mapped, counts: o.counts }))
      })),
      frames: this.analogies.slice(0, 12).map(f => ({
        id: f.id, schemaId: f.schemaId, sourceDocIds: f.sourceDocIds.slice(), targetDocIds: f.targetDocIds.slice(),
        sourceSupport: f.sourceSupport, targetSupport: f.targetSupport, patternText: f.patternText, replyText: f.replyText,
        openPositions: f.openPositions.slice(), alignments: f.alignments.map(a => ({ ...a })), uncertainty: { ...f.uncertainty }
      })),
      active: matches.slice(0, 4).map(m => ({
        frameId: m.frame.id, sourceSchemaId: m.frame.schemaId, sourceDocIds: m.frame.sourceDocIds.slice(),
        targetDocIds: m.frame.targetDocIds.slice(), sourceSupport: m.frame.sourceSupport, targetSupport: m.frame.targetSupport,
        text: m.text, alignment: m.alignment, uncertainty: m.uncertainty, matched: m.matched
      }))
    };
  }

  // --- feature 09: agreement and dependency induction --------------------
  // Group expressions by input/output lengths and surface-identity mappings.
  // Reply positions that stay constant are literals; varying reply positions
  // are explained by the input position that co-varies most purely with them
  // across examples. No English agreement rule or feature list is built in:
  // the cue value -> reply value table comes only from observed contrasts.
  ensureAgreement() {
    if (!this._agreementDirty) return this.agreementFrames;
    this._agreementDirty = false;
    this.agreementFrames = [];
    if (!this.features.agreementInduction) return this.agreementFrames;
    const docs = this.docs.slice(0, 400);
    const groups = new Map();
    for (const doc of docs) {
      const inLex = this.tokensWithOffsets(doc.rec.input).filter(t => this._isLexicalKey(t.key));
      const outLex = this.tokensWithOffsets(doc.rec.reply).filter(t => this._isLexicalKey(t.key));
      const ik = inLex.map(t => t.key), ok = outLex.map(t => t.key);
      if (ik.length < 2 || ok.length < 2) continue;
      const mapped = [];
      const replyOwner = new Map();
      for (let i = 0; i < ik.length; i++) {
        const hits = [];
        for (let j = 0; j < ok.length; j++) if (ok[j] === ik[i]) hits.push(j);
        if (hits.length !== 1) continue;
        mapped.push({ inputPos: i, replyPos: hits[0], key: ik[i] });
        replyOwner.set(hits[0], i);
      }
      if (!mapped.length) continue;
      const sig = [ik.length, ok.length, mapped.map(m => m.inputPos + '>' + m.replyPos).join(';')].join('|');
      let g = groups.get(sig);
      if (!g) { g = { ikLen: ik.length, okLen: ok.length, mapped, replyOwner, records: [], docIds: new Set() }; groups.set(sig, g); }
      if (g.records.length >= 60) continue;
      g.records.push({ doc, ik, ok, inLex, outLex });
      g.docIds.add(doc.id);
    }
    const built = [];
    for (const g of groups.values()) {
      if (g.records.length < 2) continue;
      const support = g.records.length;
      const mappedInput = new Set(g.mapped.map(m => m.inputPos));
      const mappedReply = new Set(g.mapped.map(m => m.replyPos));
      const literalAt = new Map();
      const variableReply = [];
      for (let j = 0; j < g.okLen; j++) {
        if (mappedReply.has(j)) continue;
        const vals = [...new Set(g.records.map(r => r.ok[j]))];
        if (vals.length === 1) literalAt.set(j, vals[0]);
        else variableReply.push(j);
      }
      if (!variableReply.length) continue;
      const deps = [];
      let explained = true;
      for (const replyPos of variableReply) {
        let best = null;
        for (let inputPos = 0; inputPos < g.ikLen; inputPos++) {
          if (mappedInput.has(inputPos)) continue;
          const perCue = new Map();
          for (const r of g.records) {
            const cue = r.ik[inputPos], val = r.ok[replyPos];
            if (!perCue.has(cue)) perCue.set(cue, new Map());
            const row = perCue.get(cue);
            row.set(val, (row.get(val) || 0) + 1);
          }
          const cueValues = [...perCue.keys()];
          if (cueValues.length < 2) continue;
          const replyValues = new Set();
          let pure = true;
          for (const row of perCue.values()) {
            if (row.size !== 1) { pure = false; break; }
            replyValues.add([...row.keys()][0]);
          }
          if (!pure || replyValues.size < 2) continue;
          const valueByCue = {};
          const cueDocIds = {};
          for (const [cue, row] of perCue) {
            valueByCue[cue] = [...row.keys()][0];
            cueDocIds[cue] = g.records.filter(r => r.ik[inputPos] === cue).map(r => r.doc.id).slice(0, 8);
          }
          const distance = Math.min(...g.mapped.map(m => Math.abs(inputPos - m.inputPos)));
          const cand = { inputPos, replyPos, cueValues, valueByCue, cueDocIds, purity: 1, distance, docIds: [...g.docIds].slice(0, 12) };
          if (!best || cand.purity > best.purity || (cand.purity === best.purity && cand.distance > best.distance) || (cand.purity === best.purity && cand.distance === best.distance && cand.cueValues.length < best.cueValues.length)) best = cand;
        }
        if (!best) { explained = false; break; }
        deps.push(best);
      }
      if (!explained || !deps.length) continue;
      const depAtReply = new Map(deps.map((d, i) => [d.replyPos, i]));
      const rep = g.records[0];
      const replyText = rep.doc.rec.reply;
      const parts = [];
      let cursor = 0;
      for (let j = 0; j < rep.outLex.length; j++) {
        const span = rep.outLex[j];
        if (span.start > cursor) parts.push({ literal: replyText.slice(cursor, span.start) });
        if (g.replyOwner.has(j)) parts.push({ slot: g.replyOwner.get(j) });
        else if (depAtReply.has(j)) parts.push({ dep: depAtReply.get(j) });
        else parts.push({ literal: span.text });
        cursor = span.end;
      }
      if (cursor < replyText.length) parts.push({ literal: replyText.slice(cursor) });
      const cueAtEnd = deps.every(d => d.inputPos === g.ikLen - 1);
      const cuePos = cueAtEnd ? -1 : deps[0].inputPos;
      const firstSlot = Math.min(...g.mapped.map(m => m.inputPos));
      const gapLens = g.records.map(r => r.ik.length - 1 - firstSlot - 1).filter(n => n >= 0);
      const gapMin = gapLens.length ? Math.min(...gapLens) : 0;
      const mappedValues = {};
      for (const m of g.mapped) {
        const vals = [...new Set(g.records.map(r => r.ik[m.inputPos]))];
        mappedValues[m.inputPos] = vals.slice(0, 24);
      }
      built.push({
        id: '', inputLen: g.ikLen, replyLen: g.okLen,
        mapped: g.mapped.map(m => ({ inputPos: m.inputPos, replyPos: m.replyPos, values: mappedValues[m.inputPos], open: true })),
        dependencies: deps, replyParts: parts, cueAtEnd, cuePos, firstSlot, gapMin,
        literalPositions: [...literalAt.entries()].map(([pos, key]) => ({ pos, key })),
        support, docIds: [...g.docIds].slice(0, 12),
        inputPattern: rep.ik.map((k, i) => mappedInput.has(i) ? '*' : deps.some(d => d.inputPos === i) ? '[' + k + ']' : '_').join(' '),
        replyPattern: rep.ok.map((k, j) => g.replyOwner.has(j) ? '*' : depAtReply.has(j) ? '<DEP' + depAtReply.get(j) + '>' : k).join(' ')
      });
    }
    built.sort((a, b) => b.support - a.support || a.replyPattern.localeCompare(b.replyPattern));
    built.slice(0, 24).forEach((f, i) => { f.id = 'agr_' + (i + 1); });
    this.agreementFrames = built.slice(0, 24);
    return this.agreementFrames;
  }

  matchAgreement(inputOrKeys, { surfaceByKey = new Map() } = {}) {
    if (!this.features.agreementInduction) return [];
    this.ensureAgreement();
    const text = Array.isArray(inputOrKeys) ? inputOrKeys.join('') : String(inputOrKeys ?? '');
    const inLex = this.tokensWithOffsets(text).filter(t => this._isLexicalKey(t.key));
    const keys = inLex.map(t => t.key);
    const matches = [];
    for (const frame of this.agreementFrames) {
      if (keys.length < frame.firstSlot + 2) continue;
      if (!frame.cueAtEnd && keys.length !== frame.inputLen) continue;
      const cueIndex = frame.cueAtEnd ? keys.length - 1 : frame.cuePos;
      if (cueIndex <= frame.firstSlot) continue;
      const gapLen = cueIndex - frame.firstSlot - 1;
      if (gapLen < frame.gapMin) continue;
      let ok = true;
      const mapped = [];
      for (const m of frame.mapped) {
        const k = keys[m.inputPos];
        if (!k) { ok = false; break; }
        mapped.push({ inputPos: m.inputPos, replyPos: m.replyPos, key: k, novel: !m.values.includes(k), known: m.values.includes(k) });
      }
      if (!ok) continue;
      const cueKey = keys[cueIndex];
      const dependencies = [];
      for (const dep of frame.dependencies) {
        const cuePos = frame.cueAtEnd ? cueIndex : dep.inputPos;
        if (cuePos < 0 || cuePos >= keys.length) { ok = false; break; }
        const cue = keys[cuePos];
        if (!Object.prototype.hasOwnProperty.call(dep.valueByCue, cue)) { ok = false; break; }
        dependencies.push({
          inputPos: cuePos, replyPos: dep.replyPos, cue, value: dep.valueByCue[cue],
          purity: dep.purity, distance: cuePos - frame.firstSlot, cueValues: dep.cueValues.slice(),
          cueDocIds: dep.cueDocIds[cue] || [], docIds: dep.docIds.slice(0, 6)
        });
      }
      if (!ok) continue;
      const replacements = new Map();
      for (const m of mapped) replacements.set(m.inputPos, surfaceByKey.get(m.key) || inLex[m.inputPos].text || m.key);
      const outText = frame.replyParts.map(p => {
        if (p.slot !== undefined) return replacements.get(p.slot) || keys[p.slot] || '';
        if (p.dep !== undefined) return dependencies[p.dep]?.value || '';
        return p.literal;
      }).join('').trim();
      if (!outText) continue;
      matches.push({
        frame, text: outText, mapped, dependencies, cueIndex, cueKey,
        filler: { from: frame.firstSlot + 1, to: cueIndex - 1, length: gapLen },
        novelPositions: mapped.filter(m => m.novel).map(m => m.inputPos)
      });
    }
    matches.sort((a, b) => b.frame.support - a.frame.support || a.frame.id.localeCompare(b.frame.id));
    return matches;
  }

  agreementSummary(keys = []) {
    if (!this.features.agreementInduction) {
      return { mode: 'off', frameCount: 0, active: [], frames: [] };
    }
    this.ensureAgreement();
    const text = Array.isArray(keys) ? keys.join('') : String(keys ?? '');
    const matches = this.matchAgreement(text);
    return {
      mode: 'dependencies',
      frameCount: this.agreementFrames.length,
      frames: this.agreementFrames.slice(0, 8).map(f => ({
        id: f.id, inputPattern: f.inputPattern, replyPattern: f.replyPattern, support: f.support, docIds: f.docIds.slice(),
        mapped: f.mapped.map(m => ({ inputPos: m.inputPos, replyPos: m.replyPos, values: m.values.slice(), open: m.open })),
        dependencies: f.dependencies.map(d => ({ inputPos: d.inputPos, replyPos: d.replyPos, cueValues: d.cueValues.slice(), valueByCue: { ...d.valueByCue }, purity: d.purity, distance: d.distance, docIds: d.docIds.slice(0, 4), cueDocIds: d.cueDocIds })),
        cueAtEnd: f.cueAtEnd, gapMin: f.gapMin, literalPositions: f.literalPositions.map(x => ({ ...x }))
      })),
      active: matches.slice(0, 4).map(m => ({
        frameId: m.frame.id, support: m.frame.support, docIds: m.frame.docIds.slice(0, 6),
        inputPattern: m.frame.inputPattern, replyPattern: m.frame.replyPattern, text: m.text,
        mapped: m.mapped, dependencies: m.dependencies, filler: m.filler
      }))
    };
  }

  // --- feature 08: latent grammatical roles ------------------------------
  // Group expressions by how input positions map to the reply skeleton.
  // Non-mapped positions become latent roles. Low-cardinality roles with
  // repeated keys (for example a predicate class) are closed anchors; wide or
  // mapped argument roles are open and accept unseen keys unless the key has
  // an observed profile in a conflicting role (swapped-role control).
  _roleThreshold(support) { return Math.max(2, Math.sqrt(Math.max(1, support))); }

  ensureLatentRoles() {
    if (!this._rolesDirty) return this.roleFrames;
    this._rolesDirty = false;
    this.roleFrames = [];
    if (!this.features.latentRoles) return this.roleFrames;
    const docs = this.docs.slice(0, 400);
    const groups = new Map();
    for (const doc of docs) {
      const inLex = this.tokensWithOffsets(doc.rec.input).filter(t => this._isLexicalKey(t.key));
      const outLex = this.tokensWithOffsets(doc.rec.reply).filter(t => this._isLexicalKey(t.key));
      const ik = inLex.map(t => t.key), ok = outLex.map(t => t.key);
      if (!ik.length || !ok.length) continue;
      if (new Set(ik).size !== ik.length) continue;
      const mapped = [];
      const replyOwner = new Map();
      for (let i = 0; i < ik.length; i++) {
        const hits = [];
        for (let j = 0; j < ok.length; j++) if (ok[j] === ik[i]) hits.push(j);
        if (hits.length !== 1) continue;
        mapped.push({ inputPos: i, replyPositions: hits.slice(), key: ik[i] });
        replyOwner.set(hits[0], i);
      }
      if (!mapped.length) continue;
      const replySkeletonKeys = ok.map((k, j) => replyOwner.has(j) ? '*' : k);
      const literalCount = replySkeletonKeys.filter(k => k !== '*').length;
      if (!literalCount) continue;
      const mappingSig = mapped.map(m => m.inputPos + '>' + m.replyPositions.join(',')).join(';');
      const sig = [ik.length, ok.length, mappingSig, replySkeletonKeys.join('\u0001')].join('|');
      let g = groups.get(sig);
      if (!g) {
        g = {
          sig, inputLen: ik.length, replyLen: ok.length, mapping: mapped,
          replyOwner, replySkeletonKeys, records: [], docIds: new Set()
        };
        groups.set(sig, g);
      }
      if (g.records.length >= 60) continue;
      g.records.push({ doc, ik, ok, inLex, outLex });
      g.docIds.add(doc.id);
    }
    const built = [];
    for (const g of groups.values()) {
      if (g.records.length < 2) continue;
      const support = g.records.length;
      const mappedPos = new Set(g.mapping.map(m => m.inputPos));
      // Latent roles need at least one non-mapped position to act as an anchor
      // or argument role; a fully mapped pattern has no latent role content.
      if (mappedPos.size === g.inputLen) continue;
      const allKeys = new Set();
      for (const r of g.records) for (const k of r.ik) allKeys.add(k);
      const roles = [];
      for (let pos = 0; pos < g.inputLen; pos++) {
        const counts = new Map();
        const seenDocs = new Map();
        for (const r of g.records) {
          const k = r.ik[pos];
          counts.set(k, (counts.get(k) || 0) + 1);
          if (!seenDocs.has(k)) seenDocs.set(k, []);
          if (seenDocs.get(k).length < 6) seenDocs.get(k).push(r.doc.id);
        }
        const keys = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b));
        const isMapped = mappedPos.has(pos);
        const closed = !isMapped && keys.length <= this._roleThreshold(support);
        const mapping = g.mapping.find(m => m.inputPos === pos) || null;
        roles.push({
          roleId: 'role_' + pos, inputPos: pos, kind: isMapped ? 'mapped-argument' : closed ? 'closed-anchor' : 'open-role',
          role: isMapped ? 'argument' : closed ? 'anchor' : 'open-argument',
          keys, knownKeys: keys.slice(), keyCount: keys.length, support,
          docIds: keys.flatMap(k => seenDocs.get(k) || []).slice(0, 8),
          replyPositions: mapping ? mapping.replyPositions.slice() : [],
          counts: Object.fromEntries(keys.map(k => [k, counts.get(k)]))
        });
      }
      // Role profile for conflict checks: a key observed in one role cannot be
      // placed in another role of the same frame.
      const keyRoles = new Map();
      for (const role of roles) {
        for (const k of role.keys) {
          if (!keyRoles.has(k)) keyRoles.set(k, new Set());
          keyRoles.get(k).add(role.roleId);
        }
      }
      // Reply skeleton parts with exact literal spacing/punctuation preserved.
      const rep = g.records[0];
      const replyText = rep.doc.rec.reply;
      const parts = [];
      let cursor = 0;
      for (let j = 0; j < rep.outLex.length; j++) {
        const span = rep.outLex[j];
        if (span.start > cursor) parts.push({ literal: replyText.slice(cursor, span.start) });
        if (g.replyOwner.has(j)) parts.push({ slot: g.replyOwner.get(j) });
        else parts.push({ literal: span.text });
        cursor = span.end;
      }
      if (cursor < replyText.length) parts.push({ literal: replyText.slice(cursor) });
      const inputPattern = rep.ik.map((k, i) => mappedPos.has(i) ? '*' : k).join(' ');
      const replyPattern = g.replySkeletonKeys.map(k => k === '*' ? '*' : k).join(' ');
      const roleSignature = roles.map(r => r.kind + ':' + r.roleId).join('|');
      built.push({
        id: '', inputLen: g.inputLen, replyLen: g.replyLen, mapping: g.mapping, roles, keyRoles,
        replyParts: parts, inputPattern, replyPattern, roleSignature,
        support, docIds: [...g.docIds].slice(0, 12), mappingSignature: g.mapping.map(m => m.inputPos + '>' + m.replyPositions.join(',')).join(';')
      });
    }
    built.sort((a, b) => b.support - a.support || a.inputPattern.localeCompare(b.inputPattern));
    built.slice(0, 24).forEach((f, i) => { f.id = 'roleframe_' + (i + 1); });
    this.roleFrames = built.slice(0, 24);
    return this.roleFrames;
  }

  matchLatentRoles(inputOrKeys, { surfaceByKey = new Map() } = {}) {
    if (!this.features.latentRoles) return [];
    this.ensureLatentRoles();
    const text = Array.isArray(inputOrKeys) ? inputOrKeys.join('') : String(inputOrKeys ?? '');
    const inLex = this.tokensWithOffsets(text).filter(t => this._isLexicalKey(t.key));
    const keys = inLex.map(t => t.key);
    const matches = [];
    for (const frame of this.roleFrames) {
      if (keys.length !== frame.inputLen) continue;
      if (new Set(keys).size !== keys.length) continue;
      let ok = true;
      const roles = [];
      for (const role of frame.roles) {
        const k = keys[role.inputPos];
        const otherRoles = [...(frame.keyRoles.get(k) || [])].filter(id => id !== role.roleId);
        if (role.kind === 'closed-anchor') {
          if (!role.keys.includes(k)) { ok = false; break; }
        } else if (otherRoles.length) {
          // Swapped-role control: this key was only ever observed in a
          // different role of this frame, so the open role does not accept it.
          ok = false; break;
        } else if ((role.kind === 'mapped-argument' || role.kind === 'open-role') && !role.keys.includes(k) && this.features.conceptAbstraction && role.keys.length) {
          // Class conflict: a novel key whose learned abstract class disagrees
          // with every known filler of the role is rejected by the role.
          let sum = 0, n = 0;
          for (const v of role.keys.slice(0, 12)) {
            const fit = this.abstractionFit(v, k);
            if (fit !== 0) { sum += fit; n++; }
          }
          if (n > 0 && sum / n < -0.5) { ok = false; break; }
        }
        roles.push({
          roleId: role.roleId, inputPos: role.inputPos, kind: role.kind, role: role.role, key: k,
          known: role.keys.includes(k), novel: !role.keys.includes(k), conflict: false
        });
      }
      if (!ok) continue;
      const replacements = new Map();
      for (const r of roles) {
        const surface = surfaceByKey.get(r.key) || inLex[r.inputPos].text || r.key;
        replacements.set(r.inputPos, surface);
      }
      const outText = frame.replyParts.map(p => p.slot !== undefined ? (replacements.get(p.slot) || keys[p.slot] || '') : p.literal).join('').trim();
      const openPositions = roles.filter(r => r.kind !== 'closed-anchor').map(r => r.inputPos);
      const novelPositions = roles.filter(r => r.novel).map(r => r.inputPos);
      matches.push({
        frame, text: outText, roles, openPositions, novelPositions,
        prediction: {
          roles: roles.map(r => ({ inputPos: r.inputPos, roleId: r.roleId, kind: r.kind, role: r.role, key: r.key, known: r.known, novel: r.novel })),
          closed: roles.filter(r => r.kind === 'closed-anchor').map(r => r.key),
          open: openPositions
        }
      });
    }
    matches.sort((a, b) => b.frame.support - a.frame.support || a.frame.id.localeCompare(b.frame.id));
    return matches;
  }

  latentRoleSummary(keys = []) {
    if (!this.features.latentRoles) {
      return { mode: 'off', frameCount: 0, active: [], frames: [] };
    }
    this.ensureLatentRoles();
    const text = Array.isArray(keys) ? keys.join('') : String(keys ?? '');
    const matches = this.matchLatentRoles(text);
    return {
      mode: 'latent-roles',
      frameCount: this.roleFrames.length,
      frames: this.roleFrames.slice(0, 8).map(f => ({
        id: f.id, inputPattern: f.inputPattern, replyPattern: f.replyPattern, support: f.support, docIds: f.docIds.slice(),
        roleSignature: f.roleSignature, mappingSignature: f.mappingSignature,
        roles: f.roles.map(r => ({ roleId: r.roleId, inputPos: r.inputPos, kind: r.kind, role: r.role, keys: r.keys.slice(0, 8), keyCount: r.keyCount, support: r.support, docIds: r.docIds.slice(0, 4), replyPositions: r.replyPositions.slice() }))
      })),
      active: matches.slice(0, 4).map(m => ({
        frameId: m.frame.id, support: m.frame.support, docIds: m.frame.docIds.slice(0, 6),
        inputPattern: m.frame.inputPattern, replyPattern: m.frame.replyPattern,
        roles: m.roles, openPositions: m.openPositions, novelPositions: m.novelPositions,
        prediction: m.prediction, text: m.text
      }))
    };
  }

  // --- feature 07: hierarchical phrase discovery -------------------------
  // Repeated contiguous n-grams become phrase units. Longer units link to
  // their maximal sub-phrases (levels), followers are learned from the token
  // after a phrase in replies, and phrase frames generalize sentences with
  // the same gap shape and adjacent anchor tokens across experiences.
  _phraseMinSupport() {
    return Math.max(2, Math.min(4, Math.ceil(this.docs.length * 0.4)));
  }

  _containsPhrase(big, small) {
    if (small.length > big.length) return false;
    for (let i = 0; i + small.length <= big.length; i++) {
      let ok = true;
      for (let j = 0; j < small.length; j++) if (big[i + j] !== small[j]) { ok = false; break; }
      if (ok) return true;
    }
    return false;
  }

  _segmentPhrasesWith(text, phrases) {
    const str = String(text ?? '');
    const toks = this.tokensWithOffsets(str).filter(t => this._isLexicalKey(t.key));
    const sorted = phrases.slice().sort((a, b) => b.keys.length - a.keys.length || a.id.localeCompare(b.id));
    const lexical = [];
    let i = 0;
    while (i < toks.length) {
      let match = null;
      for (const p of sorted) {
        if (i + p.keys.length > toks.length) continue;
        let ok = true;
        for (let j = 0; j < p.keys.length; j++) if (toks[i + j].key !== p.keys[j]) { ok = false; break; }
        if (ok) { match = p; break; }
      }
      if (match) {
        const start = toks[i].start;
        const end = toks[i + match.keys.length - 1].end;
        lexical.push({ type: 'phrase', phraseId: match.id, keys: match.keys.slice(), text: str.slice(start, end), start, end });
        i += match.keys.length;
      } else {
        const t = toks[i];
        lexical.push({ type: 'literal', key: t.key, keys: [t.key], text: t.text, start: t.start, end: t.end });
        i++;
      }
    }
    const full = [];
    let cursor = 0;
    for (const u of lexical) {
      if (u.start > cursor) full.push({ type: 'gap', text: str.slice(cursor, u.start), start: cursor, end: u.start });
      full.push({ type: 'lexical', ...u });
      cursor = u.end;
    }
    if (cursor < str.length) full.push({ type: 'gap', text: str.slice(cursor), start: cursor, end: str.length });
    const reconstructed = full.map(u => u.text).join('');
    return { full, lexical, reconstructed, reversible: reconstructed === str };
  }

  segmentPhrases(text) {
    if (!this.features.phraseDiscovery) return { full: [], lexical: [], reconstructed: String(text ?? ''), reversible: false, mode: 'off' };
    this.ensurePhrases();
    return this._segmentPhrasesWith(text, this.phrases);
  }

  ensurePhrases() {
    if (!this._phrasesDirty) return this.phrases;
    this._phrasesDirty = false;
    this.phrases = [];
    this.phraseFrames = [];
    this.phraseFollowers = new Map();
    if (!this.features.phraseDiscovery) return this.phrases;
    const docs = this.docs.slice(0, 400);
    if (!docs.length) return this.phrases;
    const lexOf = keys => (keys || []).filter(k => this._isLexicalKey(k));
    const ngram = new Map();
    const replySupport = new Map();
    const addNgrams = (lex, docId, map) => {
      const seen = new Set();
      for (let len = 2; len <= 3; len++) {
        for (let i = 0; i + len <= lex.length; i++) {
          const keys = lex.slice(i, i + len);
          const key = keys.join('\u0001');
          if (seen.has(key)) continue;
          seen.add(key);
          let c = map.get(key);
          if (!c) { c = { keys, docs: new Set() }; map.set(key, c); }
          c.docs.add(docId);
        }
      }
    };
    for (const doc of docs) {
      addNgrams(lexOf(doc.inputKeys), doc.id, ngram);
      addNgrams(lexOf(doc.replyKeys), doc.id, replySupport);
    }
    const minSup = this._phraseMinSupport();
    const supportOf = keys => {
      const a = ngram.get(keys.join('\u0001'))?.docs || new Set();
      const b = replySupport.get(keys.join('\u0001'))?.docs || new Set();
      let n = 0;
      for (const d of a) if (b.has(d)) continue; else n++;
      return n + b.size;
    };
    // A phrase unit must recur on both sides of the exchange: repeated in
    // inputs and repeated in replies. This filters accidental bigrams that
    // only span a neighboring connector and part of a phrase.
    const candidates = [...ngram.values()].filter(c => {
      const key = c.keys.join('\u0001');
      const out = replySupport.get(key)?.docs;
      if (c.docs.size < minSup || !out || out.size < minSup) return false;
      c.replyDocs = out;
      return true;
    });
    // A longer fragment whose proper sub-phrase has strictly higher support is
    // probably a phrase plus a neighboring connector; keep the closed phrase.
    const closed = candidates.filter(c => {
      for (let len = 2; len < c.keys.length; len++) {
        for (let i = 0; i + len <= c.keys.length; i++) {
          if (supportOf(c.keys.slice(i, i + len)) > c.docs.size) return false;
        }
      }
      return true;
    }).sort((a, b) => b.docs.size - a.docs.size || b.keys.length - a.keys.length || a.keys.join(' ').localeCompare(b.keys.join(' ')))
      .slice(0, 80);
    const phrases = closed.map((c, i) => ({
      id: 'ph_' + (i + 1), keys: c.keys.slice(), text: c.keys.join(' '),
      support: c.docs.size, docIds: [...c.docs].slice(0, 12), level: 0, parent: null, children: [], docs: c.docs
    }));
    for (const p of phrases) {
      const subs = phrases.filter(q => q !== p && q.keys.length < p.keys.length && this._containsPhrase(p.keys, q.keys));
      const maxSubs = subs.filter(q => !subs.some(r => r.keys.length > q.keys.length && this._containsPhrase(r.keys, q.keys)));
      p.children = maxSubs.map(q => q.id);
    }
    for (const p of phrases) {
      let parent = null;
      for (const q of phrases) {
        if (q === p || q.keys.length <= p.keys.length || !this._containsPhrase(q.keys, p.keys)) continue;
        if (!parent || q.keys.length < parent.keys.length) parent = q;
      }
      p.parent = parent ? parent.id : null;
    }
    const byId = new Map(phrases.map(p => [p.id, p]));
    const levelOf = (p, seen = new Set()) => {
      if (!p.parent || seen.has(p.id)) return 0;
      seen.add(p.id);
      const par = byId.get(p.parent);
      return par ? 1 + levelOf(par, seen) : 0;
    };
    for (const p of phrases) p.level = levelOf(p);
    this.phrases = phrases;

    // Learned phrase followers from replies: the content token that follows
    // a phrase occurrence in a stored reply.
    const followRaw = new Map();
    for (const doc of docs) {
      const units = this._segmentPhrasesWith(doc.rec.reply, this.phrases).lexical;
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (u.type !== 'phrase') continue;
        let f = followRaw.get(u.phraseId);
        if (!f) { f = { counts: new Map(), docs: new Map(), phraseDocs: new Set() }; followRaw.set(u.phraseId, f); }
        f.phraseDocs.add(doc.id);
        const next = units[i + 1];
        if (!next || next.type !== 'literal') continue;
        if (!f.counts.has(next.key)) f.counts.set(next.key, { count: 0, docs: new Set() });
        const c = f.counts.get(next.key);
        c.count++;
        c.docs.add(doc.id);
      }
    }
    for (const [phraseId, f] of followRaw) {
      const ranked = [...f.counts.entries()].sort((a, b) => b[1].docs.size - a[1].docs.size || b[1].count - a[1].count || a[0].localeCompare(b[0]));
      if (!ranked.length) continue;
      const [key, c] = ranked[0];
      if (c.docs.size < 2) continue;
      const totalDocs = f.phraseDocs.size || c.docs.size;
      if (c.docs.size / totalDocs < 0.5) continue;
      this.phraseFollowers.set(phraseId, {
        phraseId, key, support: c.docs.size, count: c.count, totalDocs,
        share: +(c.docs.size / totalDocs).toFixed(3), docIds: [...c.docs].slice(0, 12)
      });
    }

    // Phrase frames: group inputs by phrase count, gap lengths and the anchor
    // tokens adjacent to phrases. Positions shared by every doc in a group are
    // literals; varying positions are free slots. Reply layouts are aligned by
    // input phrase slot so phrase followers and connectors generalize.
    const groups = new Map();
    for (const doc of docs) {
      const parsed = this._segmentPhrasesWith(doc.rec.input, this.phrases).lexical;
      const pUnits = parsed.filter(u => u.type === 'phrase');
      if (!pUnits.length) continue;
      const gaps = [];
      let cur = [];
      for (const u of parsed) {
        if (u.type === 'phrase') { gaps.push(cur); cur = []; } else cur.push(u.key);
      }
      gaps.push(cur);
      const pc = pUnits.length;
      const anchors = gaps.map((g, gi) => {
        const parts = [];
        if (g.length && gi > 0) parts.push('f:' + g[0]);
        if (g.length && gi < pc) parts.push('l:' + g[g.length - 1]);
        return parts.join('/');
      }).join('\u0002');
      const gkey = pc + '|' + gaps.map(g => g.length).join(',') + '|' + anchors;
      let g = groups.get(gkey);
      if (!g) { g = { pc, gaps, phraseUnits: [], records: [], docIds: new Set() }; groups.set(gkey, g); }
      if (g.records.length >= 40) continue;
      g.records.push({ doc, gaps, pUnits });
      g.docIds.add(doc.id);
    }
    const built = [];
    for (const g of groups.values()) {
      if (g.records.length < 2) continue;
      const pc = g.pc;
      const gapLens = g.gaps.map(x => x.length);
      const pattern = [];
      for (let gi = 0; gi <= pc; gi++) {
        for (let pos = 0; pos < gapLens[gi]; pos++) {
          const vals = g.records.map(r => r.gaps[gi][pos]);
          const first = vals[0];
          if (vals.every(v => v === first)) pattern.push({ type: 'literal', key: first });
          else pattern.push({ type: 'free' });
        }
        if (gi < pc) pattern.push({ type: 'phrase' });
      }
      if (!pattern.some(e => e.type === 'literal') || !pattern.some(e => e.type === 'phrase')) continue;
      let abstract = null;
      let template = null;
      let replyOk = true;
      for (const r of g.records) {
        const runits = this._segmentPhrasesWith(r.doc.rec.reply, this.phrases).lexical;
        const slotIds = r.pUnits.map(u => u.phraseId);
        const used = new Set();
        const abs = [];
        const tmpl = [];
        for (let i = 0; i < runits.length; i++) {
          const u = runits[i];
          if (u.type === 'phrase') {
            let slot = -1;
            for (let s = 0; s < slotIds.length; s++) if (!used.has(s) && slotIds[s] === u.phraseId) { slot = s; break; }
            if (slot < 0) { replyOk = false; break; }
            used.add(slot);
            const follower = this.phraseFollowers.get(u.phraseId);
            const next = runits[i + 1];
            if (follower && next && next.type === 'literal' && next.key === follower.key) {
              abs.push('p' + slot, 'f' + slot);
              tmpl.push({ phrase: slot }, { follower: slot });
              i++;
            } else {
              abs.push('p' + slot);
              tmpl.push({ phrase: slot });
            }
          } else {
            abs.push('l:' + u.key);
            tmpl.push({ literal: u.key, text: u.text });
          }
        }
        if (!replyOk || used.size !== pc) { replyOk = false; break; }
        const sig = abs.join('|');
        if (abstract === null) { abstract = sig; template = tmpl; }
        else if (abstract !== sig) { replyOk = false; break; }
      }
      if (!replyOk || !template) continue;
      if (!template.some(t => t.phrase !== undefined) || !template.some(t => t.follower !== undefined)) continue;
      built.push({
        pattern, phraseCount: pc, replyTemplate: template,
        support: g.records.length, docIds: [...g.docIds].slice(0, 12),
        patternText: pattern.map(e => e.type === 'literal' ? e.key : e.type === 'phrase' ? '<PHRASE>' : '<FREE>').join(' '),
        replyText: template.map(t => t.phrase !== undefined ? '<P>' : t.follower !== undefined ? '<F>' : t.text).join(' ')
      });
    }
    built.sort((a, b) => b.support - a.support || a.patternText.localeCompare(b.patternText));
    built.slice(0, 24).forEach((f, i) => { f.id = 'pf_' + (i + 1); });
    this.phraseFrames = built.slice(0, 24);
    return this.phrases;
  }

  matchPhraseFrames(inputOrKeys) {
    if (!this.features.phraseDiscovery) return [];
    this.ensurePhrases();
    const text = Array.isArray(inputOrKeys) ? inputOrKeys.join('') : String(inputOrKeys ?? '');
    const parsed = this._segmentPhrasesWith(text, this.phrases).lexical;
    const matches = [];
    for (const frame of this.phraseFrames) {
      if (parsed.length !== frame.pattern.length) continue;
      let ok = true;
      const slotPhrases = [];
      for (let i = 0; i < frame.pattern.length; i++) {
        const elem = frame.pattern[i], u = parsed[i];
        if (elem.type === 'phrase') {
          if (u.type !== 'phrase') { ok = false; break; }
          slotPhrases.push({ id: u.phraseId, text: u.text, keys: u.keys.slice() });
        } else if (elem.type === 'literal') {
          if (u.type !== 'literal' || u.key !== elem.key) { ok = false; break; }
        } else {
          if (u.type !== 'literal' || !u.key) { ok = false; break; }
        }
      }
      if (!ok || slotPhrases.length !== frame.phraseCount) continue;
      const tokens = [];
      const followers = [];
      let missing = false;
      for (const t of frame.replyTemplate) {
        if (t.phrase !== undefined) {
          tokens.push(slotPhrases[t.phrase].text);
        } else if (t.follower !== undefined) {
          const p = slotPhrases[t.follower];
          const f = this.phraseFollowers.get(p.id);
          if (!f) { missing = true; break; }
          tokens.push(f.key);
          followers.push({ slot: t.follower, phraseId: p.id, key: f.key, support: f.support, docIds: f.docIds.slice(0, 4) });
        } else {
          tokens.push(t.text || t.key);
        }
      }
      if (missing) continue;
      matches.push({
        frame, text: tokens.join(' ').replace(/\s+([,.!?;:])/g, '$1').trim(),
        slots: slotPhrases, followers, phraseCount: slotPhrases.length
      });
    }
    matches.sort((a, b) => b.frame.support - a.frame.support || a.frame.id.localeCompare(b.frame.id));
    return matches;
  }

  phraseSummary(keys = []) {
    if (!this.features.phraseDiscovery) {
      return { mode: 'off', phraseCount: 0, frameCount: 0, followerCount: 0, phrases: [], frames: [], followers: [], segmentation: null, active: [] };
    }
    this.ensurePhrases();
    const text = Array.isArray(keys) ? keys.join('') : String(keys ?? '');
    const seg = this._segmentPhrasesWith(text, this.phrases);
    const matches = this.matchPhraseFrames(keys);
    return {
      mode: 'phrases',
      phraseCount: this.phrases.length,
      frameCount: this.phraseFrames.length,
      followerCount: this.phraseFollowers.size,
      phrases: this.phrases.slice(0, 16).map(p => ({
        id: p.id, keys: p.keys.slice(), text: p.text, support: p.support, docIds: p.docIds.slice(),
        level: p.level, parent: p.parent, children: p.children.slice()
      })),
      frames: this.phraseFrames.slice(0, 8).map(f => ({
        id: f.id, pattern: f.pattern.map(e => e.type === 'literal' ? e.key : e.type === 'phrase' ? '<PHRASE>' : '<FREE>'),
        phraseCount: f.phraseCount, support: f.support, docIds: f.docIds.slice(), replyTemplate: f.replyTemplate.map(t => t.phrase !== undefined ? { phrase: t.phrase } : t.follower !== undefined ? { follower: t.follower } : { literal: t.key })
      })),
      followers: [...this.phraseFollowers.values()].slice(0, 16).map(f => ({ phraseId: f.phraseId, key: f.key, support: f.support, share: f.share, docIds: f.docIds.slice() })),
      segmentation: {
        units: seg.full.map(u => ({ type: u.type, text: u.text, start: u.start, end: u.end, phraseId: u.phraseId || null, key: u.key || null })),
        lexical: seg.lexical.map(u => ({ type: u.type, text: u.text, phraseId: u.phraseId || null, key: u.key || null })),
        reconstructed: seg.reconstructed, reversible: seg.reversible
      },
      active: matches.map(m => ({
        frameId: m.frame.id, text: m.text, support: m.frame.support, docIds: m.frame.docIds.slice(),
        phrases: m.slots.map(s => ({ phraseId: s.id, text: s.text })), followers: m.followers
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

  _edgeDocsFor(a, b) {
    return this._conceptEdgeDocs.get(a)?.get(b) || this._conceptEdgeDocs.get(b)?.get(a) || null;
  }

  // Feature 11: bounded multi-hop evidence aggregation. Enumerate simple paths
  // (a path never revisits a node, so cycles terminate), then combine path
  // evidence with a provenance-aware noisy-OR: each path's contribution is
  // discounted by the fraction of its supporting documents not already used by
  // stronger paths. Duplicate paths from one observation therefore cannot
  // inflate confidence, independent paths reinforce each other, and long paths
  // are discounted per hop.
  aggregatePaths(inputKeys, { maxHops = 3, fanout = 4, maxNodes = 48, maxPathsPerKey = 6, discount = 0.6, minWeight = 0.04, maxStates = 220 } = {}) {
    this.ensureConcepts();
    const reached = new Map();
    const starts = [...new Set(this.contentKeys(inputKeys))].filter(k => this.concepts.has(k)).slice(0, 6);
    if (!starts.length) return reached;
    const queue = starts.map(k => ({ key: k, weight: 1, hop: 0, path: [k], docIds: new Set() }));
    const pathsByKey = new Map();
    let states = 0, transitions = 0;
    while (queue.length && states < maxStates) {
      const item = queue.shift();
      states++;
      if (item.hop >= maxHops) continue;
      const row = this.concepts.get(item.key);
      if (!row || !row.size) continue;
      const neighbors = [...row]
        .filter(([k, w]) => k.trim() && w > 0 && !item.path.includes(k))
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, fanout);
      if (!neighbors.length) continue;
      const rowMax = neighbors[0][1] || 1;
      for (const [n, w] of neighbors) {
        const strength = Math.log1p(w) / Math.log1p(rowMax);
        const weight = item.weight * discount * strength;
        if (weight < minWeight) continue;
        const edgeDocs = this._edgeDocsFor(item.key, n);
        const docs = new Set(item.docIds);
        if (edgeDocs) for (const d of edgeDocs) docs.add(d);
        if (!pathsByKey.has(n)) {
          if (pathsByKey.size >= maxNodes) continue;
          pathsByKey.set(n, []);
        }
        const hop = item.hop + 1;
        const path = [...item.path, n];
        const docList = [...docs].sort();
        const candidate = { path, hop, weight, via: item.key, docIds: docList, provenanceKey: docList.join('|') };
        const list = pathsByKey.get(n);
        if (list.length < maxPathsPerKey) list.push(candidate);
        else {
          let worst = 0;
          for (let i = 1; i < list.length; i++) if (list[i].weight < list[worst].weight) worst = i;
          if (weight > list[worst].weight) list[worst] = candidate;
        }
        if (hop < maxHops && transitions < maxStates * 3) {
          queue.push({ key: n, weight, hop, path, docIds: docs });
          transitions++;
        }
      }
      if (queue.length > 64) {
        queue.sort((a, b) => b.weight - a.weight);
        queue.length = 64;
      }
    }
    for (const [target, list] of pathsByKey) {
      list.sort((a, b) => b.weight - a.weight || a.hop - b.hop || a.path.join('>').localeCompare(b.path.join('>')));
      const usedDocs = new Set();
      let remaining = 1;
      const entries = [];
      for (const p of list.slice(0, maxPathsPerKey)) {
        const docs = p.docIds || [];
        const novelDocs = docs.filter(d => !usedDocs.has(d));
        const novelty = docs.length ? novelDocs.length / docs.length : 1;
        const eff = Math.max(0, Math.min(1, p.weight)) * novelty;
        const entry = {
          path: p.path.slice(), hop: p.hop, weight: +p.weight.toFixed(4), via: p.via,
          docIds: docs.slice(0, 8), provenanceKey: p.provenanceKey,
          novelty: +novelty.toFixed(2), effectiveWeight: +eff.toFixed(4),
          sharedDocs: docs.length - novelDocs.length, independent: novelty > 0, duplicate: novelty === 0
        };
        if (novelty > 0) {
          remaining *= (1 - eff);
          for (const d of docs) usedDocs.add(d);
        }
        entries.push(entry);
      }
      const included = entries.filter(e => e.independent);
      const best = included[0] || entries[0];
      const combined = Math.max(0, Math.min(1, 1 - remaining));
      const singleSum = included.reduce((n, e) => n + e.weight, 0) || 1;
      reached.set(target, {
        weight: +combined.toFixed(4), hop: best.hop, path: best.path.slice(), via: best.via,
        docIds: [...usedDocs].sort().slice(0, 8), independentGroups: included.length,
        bestSingle: best.weight, bestHop: best.hop, sharedDocDiscount: +(combined / singleSum).toFixed(3),
        duplicatePaths: entries.filter(e => e.duplicate).length, paths: entries.slice(0, 6)
      });
    }
    return reached;
  }

  multiHopSummary(inputKeys, opts = {}) {
    if (!this.features.multiHopAggregation) {
      const base = this.indirectPaths(inputKeys, { maxHops: 2, fanout: 5, discount: 0.55 });
      const entries = [...base.entries()].sort((a, b) => b[1].weight - a[1].weight || a[0].localeCompare(b[0])).slice(0, 12).map(([key, v]) => ({
        key, weight: +v.weight.toFixed(4), hop: v.hop, path: v.path, via: v.via,
        docIds: [], independentGroups: 1, bestSingle: +v.weight.toFixed(4), duplicatePaths: 0, paths: []
      }));
      return { mode: 'single-best', entries, keyCount: entries.length, cyclesTerminated: true, maxHops: 2 };
    }
    const agg = this.aggregatePaths(inputKeys, opts);
    const entries = [...agg.entries()].sort((a, b) => b[1].weight - a[1].weight || a[0].localeCompare(b[0])).slice(0, 12).map(([key, v]) => ({ key, ...v }));
    return { mode: 'aggregated', entries, keyCount: agg.size, cyclesTerminated: true, maxHops: opts.maxHops ?? 3 };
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
    this._allRecords = records.slice();
    for (const rec of records) {
      if (rec.kind === 'equivalence' || rec.withdrawn) continue;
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
    if (!rec || rec.kind === 'equivalence' || rec.withdrawn) return this;
    if (!this._allRecords.some(r => r.id === rec.id)) this._allRecords.push(rec);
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
    const ruleRecords = (records || this._allRecords.length ? (records || this._allRecords) : this.docs.map(d => d.rec))
      .filter(r => r && !r.withdrawn && r.kind !== 'equivalence');
    this._buildEditRules(ruleRecords);
    this._buildBeliefs();
    this._buildSources();
    this._buildTemporal();
    this._buildConsolidations();
    this._buildInterference();
    this._buildNoveltyStats();
    this._buildInquiries();
    this._buildGoalHypotheses();
    this._buildSubgoalFrames();
    this._buildConstraints();
    this._buildCausalHypotheses();
    this._buildOutcomes();
    this.totals.experiences = this.docs.length;
    this.totals.templates = this.templates.length;
    this.totals.guidanceRecords = this.docs.filter(d => d.guidanceKeys.length).length;
    return this;
  }

  // --- feature 13: belief revision --------------------------------------
  // Claims are derived from every record's revision lineage, including
  // withdrawn records. Active claims get confidence from independent support
  // and competing claims; superseded/retracted claims stay in the audit with
  // links to dependent active hypotheses. Selection can then discount stale
  // replies and adjust confidence for revised inputs without erasing history.
  _buildBeliefs() {
    this.beliefs = new Map();
    this.beliefsByInput = new Map();
    this.beliefEvents = [];
    if (!this.features.beliefRevision) return;
    const ensureClaim = (inputKey, replyKey, inputRaw = '', replyRaw = '') => {
      const id = inputKey + '=>' + replyKey;
      let c = this.beliefs.get(id);
      if (!c) {
        c = {
          id, inputKey, replyKey, inputRaw: String(inputRaw || ''), replyRaw: String(replyRaw || ''),
          status: 'candidate', confidence: 0, activeSupport: 0, activeConfirmations: 0,
          activeRecordIds: [], provenance: [], history: [], firstAt: '', lastAt: '', dependents: []
        };
        this.beliefs.set(id, c);
      }
      return c;
    };
    const event = (claim, ev) => {
      const entry = { at: ev.at || '', action: ev.action, recordId: ev.recordId || null, reason: ev.reason || '' };
      if (ev.from !== undefined) entry.from = ev.from;
      if (ev.to !== undefined) entry.to = ev.to;
      claim.history.push(entry);
      if (entry.at && (!claim.firstAt || entry.at < claim.firstAt)) claim.firstAt = entry.at;
      if (entry.at && entry.at > claim.lastAt) claim.lastAt = entry.at;
      this.beliefEvents.push(entry);
    };
    for (const rec of this._allRecords || []) {
      if (!rec || rec.kind === 'equivalence') continue;
      const inputKey = this.keyList(rec.input).join(' ');
      if (!inputKey) continue;
      const revs = Array.isArray(rec.revisions) && rec.revisions.length
        ? rec.revisions.slice()
        : [{ at: rec.provenance?.createdAt || '', reply: rec.reply || rec.originalReply || '', reason: 'taught' }];
      const createdAt = rec.provenance?.createdAt || revs[0]?.at || '';
      let prevKey = null;
      for (let i = 0; i < revs.length; i++) {
        const rev = revs[i] || {};
        const replyText = rev.reply ?? rec.reply ?? '';
        const replyKey = this.keyList(replyText).join(' ');
        const claim = ensureClaim(inputKey, replyKey, rec.input, replyText);
        if (!claim.provenance.includes(rec.id)) claim.provenance.push(rec.id);
        if (i === 0) {
          event(claim, { at: rev.at || createdAt, action: 'taught', recordId: rec.id, reason: rev.reason || 'taught' });
        } else if (replyKey !== prevKey) {
          const from = ensureClaim(inputKey, prevKey, rec.input, '');
          event(from, {
            at: rev.at || rec.provenance?.updatedAt || '', action: 'superseded', recordId: rec.id,
            from: prevKey, to: replyKey, reason: rev.reason || 'correction'
          });
          event(claim, {
            at: rev.at || rec.provenance?.updatedAt || '', action: 'corrected', recordId: rec.id,
            from: prevKey, to: replyKey, reason: rev.reason || 'correction'
          });
        }
        prevKey = replyKey;
      }
      if (!prevKey) continue;
      const current = ensureClaim(inputKey, prevKey, rec.input, rec.reply || '');
      if (rec.withdrawn) {
        event(current, {
          at: rec.withdrawnAt || rec.provenance?.updatedAt || '', action: 'retracted', recordId: rec.id,
          to: prevKey, reason: rec.withdrawnReason || 'withdrawn'
        });
      } else {
        current.activeSupport += Math.max(1, Number(rec.support) || 1);
        current.activeConfirmations += Math.max(1, (rec.confirmations || []).length || 1);
        if (!current.activeRecordIds.includes(rec.id)) current.activeRecordIds.push(rec.id);
      }
    }
    // Determine status and confidence per input group.
    const groups = new Map();
    for (const claim of this.beliefs.values()) {
      let g = this.beliefsByInput.get(claim.inputKey);
      if (!g) {
        g = { inputKey: claim.inputKey, inputRaw: claim.inputRaw, claimIds: [], history: [], revised: false, contested: false };
        this.beliefsByInput.set(claim.inputKey, g);
        groups.set(claim.inputKey, g);
      }
      g.claimIds.push(claim.id);
      g.history.push(...claim.history);
    }
    for (const g of groups.values()) {
      const claims = g.claimIds.map(id => this.beliefs.get(id));
      const active = claims.filter(c => c.activeSupport > 0);
      const totalSupport = active.reduce((n, c) => n + c.activeSupport, 0);
      for (const c of claims) {
        const retracted = c.history.some(e => e.action === 'retracted');
        const superseded = c.history.some(e => e.action === 'superseded');
        c.status = c.activeSupport > 0 ? 'active' : (retracted ? 'retracted' : (superseded ? 'superseded' : 'candidate'));
        if (c.status === 'active') {
          const value = (c.activeSupport + 1) / (totalSupport + active.length);
          c.confidence = Math.max(0.05, Math.min(0.99, value));
        } else c.confidence = 0;
      }
      const hasRevisionEvent = g.history.some(e => ['corrected', 'superseded', 'retracted'].includes(e.action));
      g.revised = hasRevisionEvent;
      g.contested = active.length > 1;
      g.history.sort((a, b) => String(a.at).localeCompare(String(b.at)) || String(a.action).localeCompare(String(b.action)));
      g.activeClaimIds = active.map(c => c.id);
      g.staleClaimIds = claims.filter(c => c.status !== 'active').map(c => c.id);
    }
    // Dependent hypotheses: active claims that share the input frame or
    // content keys with a superseded/retracted claim are affected by it.
    const activeClaims = [...this.beliefs.values()].filter(c => c.status === 'active');
    for (const stale of this.beliefs.values()) {
      if (stale.status === 'active') continue;
      const keys = new Set([...this.contentKeys(stale.inputKey.split(' ')), ...this.contentKeys(stale.replyKey.split(' '))]);
      const deps = [];
      for (const other of activeClaims) {
        if (other.id === stale.id) continue;
        let dependent = other.inputKey === stale.inputKey;
        if (!dependent) {
          const otherKeys = [...this.contentKeys(other.inputKey.split(' ')), ...this.contentKeys(other.replyKey.split(' '))];
          dependent = otherKeys.some(k => keys.has(k));
        }
        if (dependent) deps.push({ id: other.id, inputKey: other.inputKey, replyKey: other.replyKey, confidence: +other.confidence.toFixed(4) });
        if (deps.length >= 8) break;
      }
      stale.dependents = deps;
    }
    this.beliefEvents.sort((a, b) => String(a.at).localeCompare(String(b.at)) || String(a.action).localeCompare(String(b.action)));
    if (this.beliefEvents.length > 128) this.beliefEvents = this.beliefEvents.slice(-128);
  }

  beliefFor(inputText, replyText) {
    if (!this.features.beliefRevision) return null;
    const inputKey = this.keyList(inputText).join(' ');
    const replyKey = this.keyList(replyText).join(' ');
    return this.beliefs.get(inputKey + '=>' + replyKey) || null;
  }

  candidateBelief(inputText, replyText) {
    const claim = this.beliefFor(inputText, replyText);
    if (!claim) return null;
    const group = this.beliefsByInput.get(claim.inputKey);
    return {
      id: claim.id, inputKey: claim.inputKey, replyKey: claim.replyKey,
      status: claim.status, confidence: +claim.confidence.toFixed(4),
      support: claim.activeSupport, revised: !!group?.revised, contested: !!group?.contested,
      history: claim.history.slice(-4), dependents: claim.dependents.slice(0, 6),
      experiences: claim.provenance.slice(0, 6)
    };
  }

  beliefSummary() {
    if (!this.features.beliefRevision) return { mode: 'off', inputs: 0, claims: 0, active: 0, superseded: 0, retracted: 0, revisedInputs: 0, contestedInputs: 0, dependentLinks: 0, events: [] };
    const claims = [...this.beliefs.values()];
    const groups = [...this.beliefsByInput.values()];
    return {
      mode: 'revision', inputs: groups.length, claims: claims.length,
      active: claims.filter(c => c.status === 'active').length,
      superseded: claims.filter(c => c.status === 'superseded').length,
      retracted: claims.filter(c => c.status === 'retracted').length,
      revisedInputs: groups.filter(g => g.revised).length,
      contestedInputs: groups.filter(g => g.contested).length,
      dependentLinks: claims.reduce((n, c) => n + c.dependents.length, 0),
      events: this.beliefEvents.slice(-6),
      activeClaims: claims.filter(c => c.status === 'active').sort((a, b) => b.confidence - a.confidence || a.id.localeCompare(b.id)).slice(0, 8).map(c => ({
        id: c.id, status: c.status, confidence: +c.confidence.toFixed(4), support: c.activeSupport,
        revised: !!this.beliefsByInput.get(c.inputKey)?.revised, experiences: c.activeRecordIds.slice(0, 6)
      }))
    };
  }

  // --- feature 15: temporal knowledge ------------------------------------
  // Every revision defines a validity interval for its reply. Intervals come
  // only from recorded timestamps; missing or invalid timestamps leave an
  // observation current-only, never guessed. Intervals are half-open
  // [from, to), so a correction at time t ends the old state and begins the
  // new one without losing the earlier claim.
  _buildTemporal() {
    this.timeline = new Map();
    this.temporalNowMs = null;
    this.temporalEventCount = 0;
    if (!this.features.temporalKnowledge) return;
    const consider = ms => { if (Number.isFinite(ms) && (this.temporalNowMs === null || ms > this.temporalNowMs)) this.temporalNowMs = ms; };
    const toMs = value => {
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      if (typeof value === 'string' && value.trim()) {
        const ms = Date.parse(value);
        if (Number.isFinite(ms)) return ms;
      }
      return null;
    };
    let total = 0;
    for (const rec of this._allRecords || []) {
      if (!rec || rec.kind === 'equivalence') continue;
      const inputKey = this.keyList(rec.input).join(' ');
      if (!inputKey) continue;
      const revs = Array.isArray(rec.revisions) && rec.revisions.length
        ? rec.revisions
        : [{ at: rec.provenance?.createdAt || '', reply: rec.reply || rec.originalReply || '', reason: 'taught' }];
      const parsed = [];
      for (let i = 0; i < revs.length; i++) {
        const rev = revs[i] || {};
        const replyText = String(rev.reply ?? rec.reply ?? '');
        const replyKey = this.keyList(replyText).join(' ');
        if (!replyKey) continue;
        const at = toMs(rev.at) ?? (i === 0 ? toMs(rec.provenance?.createdAt) : toMs(rec.provenance?.updatedAt));
        parsed.push({ replyText, replyKey, at, revisionIndex: i, reason: rev.reason || 'taught' });
      }
      if (!parsed.length) continue;
      const withdrawnAt = rec.withdrawn ? toMs(rec.withdrawnAt) : null;
      const updatedAt = toMs(rec.provenance?.updatedAt);
      consider(withdrawnAt); consider(updatedAt); consider(toMs(rec.provenance?.createdAt));
      let list = this.timeline.get(inputKey);
      if (!list) {
        if (this.timeline.size >= 2048) continue;
        list = { inputKey, inputRaw: rec.input, claims: [], stateProgression: false };
        this.timeline.set(inputKey, list);
      }
      for (let i = 0; i < parsed.length; i++) {
        const p = parsed[i];
        if (p.at === null) continue;
        const nextAt = i + 1 < parsed.length ? parsed[i + 1].at : null;
        const endsAt = nextAt !== null && nextAt > p.at ? nextAt : (i === parsed.length - 1 && rec.withdrawn && withdrawnAt !== null && withdrawnAt > p.at ? withdrawnAt : null);
        const finiteEnd = i + 1 < parsed.length || (rec.withdrawn && endsAt !== null);
        if (i + 1 < parsed.length && endsAt === null) continue;
        if (finiteEnd && endsAt !== null && endsAt <= p.at) continue;
        const claim = {
          inputKey, inputRaw: rec.input, replyKey: p.replyKey, replyText: p.replyText,
          fromMs: p.at, toMs: endsAt === null ? null : endsAt, from: new Date(p.at).toISOString(),
          to: endsAt === null ? null : new Date(endsAt).toISOString(),
          recordId: rec.id, revisionIndex: p.revisionIndex, reason: p.reason,
          active: endsAt === null && !rec.withdrawn, withdrawn: !!rec.withdrawn && endsAt !== null
        };
        consider(claim.fromMs); consider(claim.toMs);
        if (this._allRecordDuplicateClaim(list.claims, claim)) continue;
        list.claims.push(claim);
        total++;
      }
    }
    for (const entry of this.timeline.values()) {
      entry.claims.sort((a, b) => a.fromMs - b.fromMs || a.revisionIndex - b.revisionIndex || a.replyKey.localeCompare(b.replyKey));
      if (entry.claims.length > 64) entry.claims = entry.claims.slice(-64);
      const replies = new Set(entry.claims.map(c => c.replyKey));
      const starts = entry.claims.map(c => c.fromMs);
      const gaps = starts.length > 1 ? Math.max(...starts) - Math.min(...starts) : 0;
      const lasted = entry.claims.some(c => c.toMs !== null && c.toMs - c.fromMs >= 60000);
      // Immediate same-session corrections (under one minute) are revisions
      // but not treated as a changing-state timeline for current queries.
      entry.stateProgression = (replies.size > 1 && gaps >= 60000) || lasted ||
        entry.claims.some(c => c.withdrawn && c.toMs !== null && c.toMs - c.fromMs >= 60000);
    }
    this.temporalEventCount = total;
  }

  _allRecordDuplicateClaim(claims, claim) {
    return claims.some(c => c.recordId === claim.recordId && c.revisionIndex === claim.revisionIndex &&
      c.replyKey === claim.replyKey && c.fromMs === claim.fromMs && c.toMs === claim.toMs);
  }

  parseTemporalQuery(text) { return parseTemporalQuery(text); }

  // Claims valid at an explicit timestamp. Among overlapping observations the
  // most recent start wins; equal-time distinct replies remain tied and
  // unresolved. No valid claim returns an empty list (missing is not guessed).
  recallAt(inputText, queryTime) {
    if (!this.features.temporalKnowledge) return [];
    const q = typeof queryTime === 'number' ? queryTime : Date.parse(String(queryTime));
    if (!Number.isFinite(q)) return [];
    const inputKey = this.keyList(inputText).join(' ');
    const entry = this.timeline.get(inputKey);
    if (!entry) return [];
    const covering = entry.claims.filter(c => c.fromMs <= q && (c.toMs === null || q < c.toMs));
    if (!covering.length) return [];
    const latestFrom = Math.max(...covering.map(c => c.fromMs));
    const out = [];
    const seen = new Set();
    for (const c of covering) {
      if (c.fromMs !== latestFrom || seen.has(c.replyKey)) continue;
      seen.add(c.replyKey);
      out.push({
        inputKey, replyKey: c.replyKey, replyText: c.replyText, recordId: c.recordId,
        revisionIndex: c.revisionIndex, from: c.from, to: c.to, active: c.active,
        withdrawn: c.withdrawn, ageMs: q - c.fromMs, tied: covering.filter(x => x.fromMs === latestFrom && x.replyKey !== c.replyKey).length > 0
      });
    }
    return out;
  }

  temporalClaims(inputText) {
    if (!this.features.temporalKnowledge) return [];
    const entry = this.timeline.get(this.keyList(inputText).join(' '));
    if (!entry) return [];
    return entry.claims.map(c => ({
      replyKey: c.replyKey, replyText: c.replyText, recordId: c.recordId, revisionIndex: c.revisionIndex,
      from: c.from, to: c.to, active: c.active, withdrawn: c.withdrawn, fromMs: c.fromMs, toMs: c.toMs
    }));
  }

  // Temporal factor for a candidate at an explicit query time or at the
  // latest recorded observation time (current query). Only inputs with a
  // supported state progression (observations at least one minute apart, a
  // lasting revision interval, or a lasting withdrawal) are temporally scored;
  // fresh single facts and immediate edits stay neutral.
  temporalCandidate(inputText, replyText, { queryTime = null, gain = 0.5, stalePenalty = 0.75, minGapMs = 60000 } = {}) {
    const neutral = { factor: 1, mode: 'none', inTimeline: false, validAt: false, reason: 'no-temporal-evidence' };
    if (!this.features.temporalKnowledge) return { ...neutral, mode: 'off' };
    const inputKey = this.keyList(inputText).join(' ');
    const replyKey = this.keyList(replyText).join(' ');
    const entry = this.timeline.get(inputKey);
    if (!entry || !entry.claims.length) return neutral;
    const matching = entry.claims.filter(c => c.replyKey === replyKey);
    if (!matching.length) return neutral;
    const explicit = Number.isFinite(queryTime);
    const q = explicit ? queryTime : this.temporalNowMs;
    if (!Number.isFinite(q)) return neutral;
    if (!explicit) {
      const replies = new Set(entry.claims.map(c => c.replyKey));
      const starts = entry.claims.map(c => c.fromMs);
      const gap = starts.length > 1 ? Math.max(...starts) - Math.min(...starts) : 0;
      const lasted = entry.claims.some(c => c.toMs !== null && c.toMs - c.fromMs >= minGapMs);
      const progressed = (replies.size > 1 && gap >= minGapMs) || lasted ||
        entry.claims.some(c => c.withdrawn && c.toMs !== null && c.toMs - c.fromMs >= minGapMs);
      if (!progressed) return { ...neutral, reason: 'no-state-progression' };
    }
    const covering = entry.claims.filter(c => c.fromMs <= q && (c.toMs === null || q < c.toMs));
    const latestFrom = covering.length ? Math.max(...covering.map(c => c.fromMs)) : null;
    const match = matching.filter(c => c.fromMs <= q && (c.toMs === null || q < c.toMs)).sort((a, b) => b.fromMs - a.fromMs)[0];
    const validAt = !!match && match.fromMs === latestFrom;
    const factor = validAt ? 1 + gain : Math.max(0.05, 1 - stalePenalty);
    const shown = match || matching[matching.length - 1];
    return {
      factor: +factor.toFixed(4), mode: explicit ? 'at-time' : 'current', inTimeline: true, validAt,
      reason: validAt ? 'valid-at-query-time' : (covering.length ? 'older-than-latest' : 'not-valid-at-query-time'),
      queryTime: explicit ? new Date(q).toISOString() : null, decisionTime: new Date(q).toISOString(),
      claim: { recordId: shown.recordId, revisionIndex: shown.revisionIndex, from: shown.from, to: shown.to, active: shown.active, withdrawn: shown.withdrawn },
      historyCount: entry.claims.length, tied: covering.filter(c => c.fromMs === latestFrom).length > 1
    };
  }

  temporalSummary(inputText = null, queryTime = null) {
    if (!this.features.temporalKnowledge) return { mode: 'off', inputs: 0, events: 0, now: null, history: [] };
    const key = inputText != null ? this.keyList(inputText).join(' ') : null;
    const entry = key ? this.timeline.get(key) : null;
    const q = Number.isFinite(queryTime) ? queryTime : null;
    return {
      mode: 'intervals', inputs: this.timeline.size, events: this.temporalEventCount,
      now: this.temporalNowMs !== null ? new Date(this.temporalNowMs).toISOString() : null,
      queryTime: q !== null ? new Date(q).toISOString() : null,
      history: entry ? entry.claims.slice(-8).map(c => ({
        replyText: c.replyText, recordId: c.recordId, revisionIndex: c.revisionIndex, from: c.from, to: c.to,
        active: c.active, withdrawn: c.withdrawn, stateProgression: entry.stateProgression
      })) : [],
      recalled: entry && q !== null ? this.recallAt(inputText, q).map(c => ({ replyText: c.replyText, replyKey: c.replyKey, recordId: c.recordId, tied: c.tied, from: c.from, to: c.to })) : [],
      stateProgression: entry ? entry.stateProgression : false
    };
  }

  // --- feature 14: source reliability learning --------------------------
  // Reliability is estimated only from observed history: Laplace-smoothed
  // confirmation rate per source label. Clean claims are independent
  // confirmations; changed corrections and withdrawals count as errors. No
  // source name gets special treatment and an unseen source stays neutral.
  _buildSources() {
    this.sources = new Map();
    this.sourceOfRecord = new Map();
    if (!this.features.sourceReliability) return;
    for (const rec of this._allRecords || []) {
      if (!rec || rec.kind === 'equivalence') continue;
      const source = String(rec.provenance?.origin || 'unknown');
      this.sourceOfRecord.set(rec.id, source);
      let s = this.sources.get(source);
      if (!s) {
        s = {
          source, confirmations: 0, errors: 0, reliability: 0.5,
          experiences: [], correctedExperiences: [], withdrawnExperiences: []
        };
        this.sources.set(source, s);
      }
      if (!s.experiences.includes(rec.id)) s.experiences.push(rec.id);
      // A record created by the correction workflow is the user's confirmed
      // repair, not an error of that label's prior claims.
      if (source === 'correction') {
        s.confirmations += Math.max(1, Number(rec.support) || 1);
        continue;
      }
      if (!rec.withdrawn) s.confirmations += Math.max(1, Number(rec.support) || 1);
      const revs = Array.isArray(rec.revisions) ? rec.revisions : [];
      let previous = null;
      let changed = 0;
      for (const rev of revs) {
        const reply = String(rev?.reply ?? '').replace(/\s+/g, ' ').trim();
        if (previous !== null && reply !== previous) changed++;
        previous = reply;
      }
      if (changed > 0) {
        s.errors += changed;
        s.correctedExperiences.push(rec.id);
      }
      if (rec.withdrawn) {
        s.errors += 1;
        s.withdrawnExperiences.push(rec.id);
      }
    }
    for (const s of this.sources.values()) {
      s.reliability = (s.confirmations + 1) / (s.confirmations + s.errors + 2);
      s.uncertainty = 1 / Math.sqrt(s.confirmations + s.errors + 3);
    }
  }

  // --- feature 18: episodic memory indexing ------------------------------
  // Every active experience document is indexed under learned surface keys,
  // concept neighbours, fuzzy character bigrams, context keys, guidance keys,
  // structural shape features and provenance. New documents update postings
  // incrementally; concept postings refresh only for documents whose keys can
  // be affected by newly observed co-occurrence edges.
  _episodeDocKeys(list, max = 16) {
    const out = [];
    for (const k of list || []) {
      if (typeof k !== 'string' || !k.trim() || out.includes(k)) continue;
      out.push(k);
      if (out.length >= max) break;
    }
    return out;
  }

  _episodeBigrams(keys, max = 24) {
    const out = new Set();
    for (const k of keys) {
      const s = String(k);
      if (s.length < 3 || !/[\p{L}\p{N}]/u.test(s)) continue;
      for (let i = 0; i < s.length - 1; i++) {
        out.add(s.slice(i, i + 2));
        if (out.size >= max) return out;
      }
    }
    return out;
  }

  _episodeAddPosting(tag, docId) {
    const idx = this.episodic;
    let set = idx.postings.get(tag);
    if (!set) { set = new Set(); idx.postings.set(tag, set); }
    set.add(docId);
  }

  _indexEpisodeDoc(doc) {
    const idx = this.episodic;
    if (!idx || !doc) return;
    const tags = [];
    const add = tag => {
      if (tag && !tags.includes(tag)) { tags.push(tag); this._episodeAddPosting(tag, doc.id); }
    };
    const inKeys = [...new Set((doc.inputKeys || []).filter(k => k && k.trim()))];
    const replyKeys = [...new Set((doc.replyKeys || []).filter(k => k && k.trim()))];
    const ctxKeys = [...new Set((doc.contextKeys || []).filter(k => k && k.trim()))];
    for (const k of inKeys.slice(0, 16)) add('in:' + k);
    for (const k of replyKeys.slice(0, 16)) add('reply:' + k);
    for (const k of ctxKeys.slice(0, 12)) add('ctx:' + k);
    for (const bg of this._episodeBigrams(inKeys)) add('bg:' + bg);
    for (const bg of this._episodeBigrams(ctxKeys)) add('bgctx:' + bg);
    const rec = doc.rec || {};
    const origin = rec.provenance?.origin;
    if (origin) add('src:' + origin);
    for (const g of (doc.guidanceKeys || []).slice(0, 8)) add('guide:' + g);
    add('shape:in:' + Math.min(12, inKeys.length));
    add('shape:out:' + Math.min(12, replyKeys.length));
    add(doc.contextKey ? 'scope:scoped' : 'scope:open');
    const supportBucket = Math.min(5, Math.floor(Math.log2(Math.max(1, Number(rec.support) || 1))));
    add('support:' + supportBucket);
    idx.docTags.set(doc.id, tags);
    idx.docById.set(doc.id, doc);
    idx.docOrder.set(doc.id, idx.docOrder.size);
    idx.updates++;
    // Mark documents whose learned concept vector may have changed because a
    // key they contain now has new co-occurrence edges from this document.
    idx.dirtyConcept.add(doc.id);
    const touched = [...new Set([...inKeys, ...replyKeys])].slice(0, 32);
    for (const key of touched) {
      for (const prefix of ['in:', 'reply:', 'ctx:']) {
        const ids = idx.postings.get(prefix + key);
        if (ids) for (const id of ids) idx.dirtyConcept.add(id);
      }
    }
  }

  ensureEpisodicConceptIndex() {
    const idx = this.episodic;
    if (!idx.dirtyConcept.size) return;
    const dirty = [...idx.dirtyConcept];
    idx.dirtyConcept.clear();
    for (const id of dirty) {
      const doc = idx.docById.get(id);
      if (!doc) continue;
      const old = idx.docConceptTags.get(id) || [];
      for (const tag of old) {
        const set = idx.postings.get(tag);
        if (!set) continue;
        set.delete(id);
        if (!set.size) idx.postings.delete(tag);
      }
      const keys = [...(doc.inputKeys || []), ...(doc.replyKeys || []), ...(doc.contextKeys || [])];
      const cv = this.conceptVector(keys);
      const tags = [];
      for (const neighbor of cv.keys()) {
        const tag = 'concept:' + neighbor;
        tags.push(tag);
        this._episodeAddPosting(tag, id);
      }
      idx.docConceptTags.set(id, tags);
      idx.conceptUpdates++;
    }
  }

  // Retrieval candidate generation. The postings union is a superset of every
  // document that can receive positive relevance from exact keys, fuzzy
  // bigrams, concept neighbours, context keys or multi-hop targets; linear
  // relevance scoring is then run only on this candidate set.
  episodicDocs(inputKeys, inputConcept = null, prevKeys = [], { indirect = null } = {}) {
    const idx = this.episodic;
    const totalDocs = this.docs.length;
    if (!this.features.episodicIndexing) {
      return {
        docs: this.docs.slice(),
        stats: {
          mode: 'linear', totalDocs, candidateDocs: totalDocs, evaluatedDocs: totalDocs,
          skippedDocs: 0, postingsQueried: 0, reduction: 0, updates: idx.updates, conceptUpdates: idx.conceptUpdates
        }
      };
    }
    this.ensureConcepts();
    this.ensureEpisodicConceptIndex();
    const inputKeysClean = this._episodeDocKeys(inputKeys, 24);
    const prevKeysClean = this._episodeDocKeys(prevKeys, 20);
    const concept = inputConcept || this.conceptVector(inputKeysClean);
    const prevConcept = prevKeysClean.length ? this.conceptVector(prevKeysClean) : new Map();
    const ids = new Set();
    let postingsQueried = 0;
    const collect = tag => {
      const set = idx.postings.get(tag);
      if (!set) return;
      postingsQueried++;
      for (const id of set) ids.add(id);
    };
    for (const k of inputKeysClean) { collect('in:' + k); collect('reply:' + k); }
    for (const bg of this._episodeBigrams(inputKeysClean)) collect('bg:' + bg);
    for (const k of prevKeysClean) collect('ctx:' + k);
    for (const bg of this._episodeBigrams(prevKeysClean)) collect('bgctx:' + bg);
    for (const k of concept.keys()) collect('concept:' + k);
    for (const k of prevConcept.keys()) collect('concept:' + k);
    if (indirect && indirect.size) {
      const targets = [...indirect.keys()].sort((a, b) => (indirect.get(b)?.weight || 0) - (indirect.get(a)?.weight || 0) || a.localeCompare(b));
      for (const k of targets.slice(0, 64)) { collect('in:' + k); collect('reply:' + k); }
    }
    const docs = [...ids].map(id => idx.docById.get(id)).filter(Boolean)
      .sort((a, b) => (idx.docOrder.get(a.id) || 0) - (idx.docOrder.get(b.id) || 0));
    const candidateDocs = docs.length;
    const stats = {
      mode: 'indexed', totalDocs, candidateDocs, evaluatedDocs: candidateDocs,
      skippedDocs: Math.max(0, totalDocs - candidateDocs), postingsQueried,
      reduction: totalDocs ? +(1 - candidateDocs / totalDocs).toFixed(4) : 0,
      updates: idx.updates, conceptUpdates: idx.conceptUpdates,
      retrievedIds: docs.map(d => d.id)
    };
    idx.lastQuery = { ...stats, retrievedIds: undefined, at: Date.now() };
    return { docs, stats };
  }

  episodicQuery(text, { prevText = '', indirect = null } = {}) {
    const inputKeys = Array.isArray(text) ? text : this.keyList(text);
    const prevKeys = Array.isArray(prevText) ? prevText : this.keyList(prevText);
    const inputConcept = this.conceptVector(inputKeys);
    return this.episodicDocs(inputKeys, inputConcept, prevKeys, { indirect });
  }

  episodesForTag(tag) {
    const set = this.episodic.postings.get(tag);
    if (!set) return [];
    return [...set].map(id => this.episodic.docById.get(id)).filter(Boolean)
      .sort((a, b) => (this.episodic.docOrder.get(a.id) || 0) - (this.episodic.docOrder.get(b.id) || 0))
      .map(d => d.id);
  }

  episodicSummary(inputKeys = null, inputConcept = null, prevKeys = []) {
    const idx = this.episodic;
    const categories = { in: 0, reply: 0, ctx: 0, bg: 0, bgctx: 0, concept: 0, src: 0, guide: 0, shape: 0, scope: 0, support: 0, other: 0 };
    for (const tag of idx.postings.keys()) {
      const prefix = tag.slice(0, tag.indexOf(':') >= 0 ? tag.indexOf(':') : tag.length);
      if (categories[prefix] !== undefined) categories[prefix]++; else categories.other++;
    }
    const base = {
      mode: this.features.episodicIndexing ? 'indexed' : 'off',
      totalDocs: this.docs.length, postings: idx.postings.size, tagCategories: categories,
      updates: idx.updates, conceptUpdates: idx.conceptUpdates, conceptDirtyDocs: idx.dirtyConcept.size,
      provenance: [...idx.postings.keys()].filter(t => t.startsWith('src:')).sort(),
      lastQuery: idx.lastQuery
    };
    if (inputKeys) {
      const keys = Array.isArray(inputKeys) ? inputKeys : this.keyList(inputKeys);
      const result = this.episodicDocs(keys, inputConcept || this.conceptVector(keys), prevKeys);
      return { ...base, query: result.stats };
    }
    return base;
  }

  // Feature 16: learned contextual relationship between a previously seen
  // entity key and the current turn's content keys. Evidence is distributional
  // co-occurrence only; no semantic entity type or pronoun list is used.
  contextRelation(entityKey, inputKeys = []) {
    this.ensureConcepts();
    const keys = [...new Set(this.contentKeys(inputKeys).filter(k => k && k !== entityKey))].slice(0, 12);
    let best = { strength: 0, inputKey: null, docIds: [], pmi: 0, cooccurrence: 0 };
    for (const k of keys) {
      const docs = [...(this._edgeDocsFor(entityKey, k) || [])].slice(0, 8);
      const count = (this._conceptRaw.get(entityKey)?.get(k) || 0) + (this._conceptRaw.get(k)?.get(entityKey) || 0);
      const pmi = Math.max(0, this.concepts.get(entityKey)?.get(k) || 0, this.concepts.get(k)?.get(entityKey) || 0);
      if (!docs.length && count <= 0) continue;
      const docSupport = docs.length || Math.min(8, Math.max(1, count));
      const pmiNorm = pmi > 0 ? pmi / (1 + pmi) : 0;
      const strength = Math.min(1, (docSupport / (docSupport + 1)) * (0.5 + 0.5 * pmiNorm));
      if (strength > best.strength || (strength === best.strength && k.localeCompare(best.inputKey || '') < 0)) {
        best = { strength: +strength.toFixed(4), inputKey: k, docIds: docs, pmi: +pmi.toFixed(4), cooccurrence: count };
      }
    }
    return best;
  }

  // Feature 19: semantic consolidation. Repeated cross-episode input→reply
  // key associations are derived with distinct-experience support, purity,
  // confidence and recoverable document provenance. Raw guidance is never an
  // input or reply key here; corrections and withdrawals rebuild the result.
  _buildConsolidations() {
    this.consolidations = [];
    this.consolidationByInput = new Map();
    if (!this.features.semanticConsolidation) return;
    const stats = new Map();
    for (const doc of this.docs) {
      const inKeys = [...new Set((doc.inputKeys || []).filter(k => this._isLexicalKey(k)))].slice(0, 12);
      const outKeys = [...new Set((doc.replyKeys || []).filter(k => this._isLexicalKey(k)))].slice(0, 16);
      if (!inKeys.length || !outKeys.length) continue;
      for (const ik of inKeys) {
        let g = stats.get(ik);
        if (!g) { g = { inputKey: ik, inputDocs: new Set(), variants: new Map() }; stats.set(ik, g); }
        g.inputDocs.add(doc.id);
        for (const rk of outKeys) {
          // Identity copies are not cross-episode associations and would make
          // every reply containing a query word look consolidated.
          if (rk === ik) continue;
          let v = g.variants.get(rk);
          if (!v) { v = { replyKey: rk, docs: new Set(), guided: 0, replies: new Set() }; g.variants.set(rk, v); }
          v.docs.add(doc.id);
          if (doc.guidanceKeys?.length) v.guided++;
          if (v.replies.size < 4) v.replies.add(String(doc.rec.reply || '').slice(0, 120));
        }
      }
    }
    const entries = [];
    for (const g of stats.values()) {
      const total = g.inputDocs.size;
      if (total < 2) continue;
      for (const v of g.variants.values()) {
        const support = v.docs.size;
        if (support < 2) continue;
        const exceptionsCount = Math.max(0, total - support);
        const otherDocs = [...g.inputDocs].filter(id => !v.docs.has(id));
        const confidence = (support + 1) / (support + exceptionsCount + 2);
        entries.push({
          id: g.inputKey + '=>' + v.replyKey, inputKey: g.inputKey, replyKey: v.replyKey,
          support, totalDocs: total, exceptionsCount, exceptionDocIds: otherDocs.slice(0, 6),
          purity: +(support / total).toFixed(4), confidence: +confidence.toFixed(4),
          docIds: [...v.docs].slice(0, 8), guidedDocs: v.guided, replyExamples: [...v.replies]
        });
      }
    }
    entries.sort((a, b) => b.support - a.support || b.confidence - a.confidence || a.inputKey.localeCompare(b.inputKey) || a.replyKey.localeCompare(b.replyKey));
    this.consolidations = entries.slice(0, 400);
    for (const e of this.consolidations) {
      if (!this.consolidationByInput.has(e.inputKey)) this.consolidationByInput.set(e.inputKey, []);
      this.consolidationByInput.get(e.inputKey).push(e);
    }
  }

  consolidationProfile(inputKeys = []) {
    const keys = [...new Set((inputKeys || []).filter(k => this._isLexicalKey(k)))].slice(0, 16);
    if (!this.features.semanticConsolidation) {
      return { mode: 'off', keys: [], entryCount: 0, reason: 'feature-off' };
    }
    const found = [];
    for (const k of keys) {
      for (const e of (this.consolidationByInput.get(k) || []).slice(0, 4)) {
        found.push({ inputKey: k, replyKey: e.replyKey, support: e.support, confidence: e.confidence, purity: e.purity, exceptionsCount: e.exceptionsCount, docIds: e.docIds.slice() });
      }
    }
    found.sort((a, b) => b.confidence - a.confidence || b.support - a.support || a.inputKey.localeCompare(b.inputKey) || a.replyKey.localeCompare(b.replyKey));
    return { mode: 'consolidated', keys: found.slice(0, 12), entryCount: found.length, reason: found.length ? 'consolidated-links' : 'no-consolidated-links' };
  }

  consolidationCandidate(inputKeys = [], replyText = '', { gain = 0.5 } = {}) {
    if (!this.features.semanticConsolidation) return { mode: 'off', factor: 1, score: 0, coverage: 0, matched: [], reason: 'feature-off' };
    const qKeys = [...new Set((inputKeys || []).filter(k => this._isLexicalKey(k)))].slice(0, 12);
    const rKeys = new Set(this.keyList(replyText).filter(k => this._isLexicalKey(k)));
    if (!qKeys.length || !rKeys.size) return { mode: 'consolidated', factor: 1, score: 0, coverage: 0, matched: [], reason: 'no-content-keys' };
    const matched = [];
    for (const k of qKeys) {
      const entries = this.consolidationByInput.get(k) || [];
      let best = null;
      for (const e of entries) {
        if (!rKeys.has(e.replyKey)) continue;
        if (!best || e.support > best.support || (e.support === best.support && e.confidence > best.confidence)) best = e;
      }
      if (best) matched.push({ inputKey: k, replyKey: best.replyKey, support: best.support, confidence: best.confidence, purity: best.purity, exceptionsCount: best.exceptionsCount, docIds: best.docIds.slice() });
    }
    if (!matched.length) return { mode: 'consolidated', factor: 1, score: 0, coverage: 0, matched: [], reason: 'no-consolidated-links' };
    const coverage = matched.length / qKeys.length;
    const meanConfidence = matched.reduce((n, m) => n + m.confidence, 0) / matched.length;
    const score = Math.max(0, Math.min(1, coverage * meanConfidence));
    return { mode: 'consolidated', factor: +(1 + gain * score).toFixed(4), score: +score.toFixed(4), coverage: +coverage.toFixed(4), matched: matched.slice(0, 6), reason: 'consolidated-support' };
  }

  consolidationSummary(inputKeys = null) {
    if (!this.features.semanticConsolidation) return { mode: 'off', entryCount: 0, keyCount: 0, entries: [], profile: null };
    const keys = new Set();
    for (const e of this.consolidations) keys.add(e.inputKey);
    return {
      mode: 'consolidated', entryCount: this.consolidations.length, keyCount: keys.size,
      entries: this.consolidations.slice(0, 12).map(e => ({
        id: e.id, inputKey: e.inputKey, replyKey: e.replyKey, support: e.support, totalDocs: e.totalDocs,
        purity: e.purity, confidence: e.confidence, exceptionsCount: e.exceptionsCount,
        exceptionDocIds: e.exceptionDocIds.slice(), docIds: e.docIds.slice(), guidedDocs: e.guidedDocs
      })),
      profile: inputKeys ? this.consolidationProfile(inputKeys) : null
    };
  }

  // Feature 20: interference management. Group experiences by input and
  // context scope and keep the earliest reply's representative evidence as
  // an anchor. When newer conflicting evidence grows beyond the anchor's
  // support, the anchor reply gets a bounded retention factor; heavily
  // supported newer evidence can still adapt because the factor saturates.
  _interferenceVariantKey(doc) {
    return [...new Set((doc.replyKeys || []).filter(k => this._isLexicalKey(k)))].join(' ');
  }

  _interferenceInputKey(doc) {
    const inKey = [...new Set((doc.inputKeys || []).filter(k => this._isLexicalKey(k)))].join(' ');
    return inKey + '||' + (doc.contextKey || '');
  }

  _buildInterference() {
    this.interference = [];
    this.interferenceByInput = new Map();
    if (!this.features.interferenceManagement) return;
    const groups = new Map();
    for (const doc of this.docs) {
      const key = this._interferenceInputKey(doc);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(doc);
    }
    const out = [];
    for (const [groupKey, docs] of groups.entries()) {
      if (docs.length < 2) continue;
      const variants = new Map();
      for (const doc of docs) {
        const vk = this._interferenceVariantKey(doc);
        if (!vk) continue;
        if (!variants.has(vk)) variants.set(vk, { replyKey: vk, docs: [], support: 0, firstOrder: this.docs.indexOf(doc) });
        const v = variants.get(vk);
        v.docs.push(doc.id);
        v.support += Math.max(1, Number(doc.rec?.support) || 1);
        if (v.replyText == null) v.replyText = doc.rec.reply;
      }
      if (variants.size < 2) continue;
      const ordered = [...variants.values()].sort((a, b) => a.firstOrder - b.firstOrder || a.replyKey.localeCompare(b.replyKey));
      const prior = ordered[0];
      const newer = ordered.slice(1);
      const newSupport = newer.reduce((n, v) => n + v.support, 0);
      const supportRatio = newSupport / Math.max(1, prior.support);
      const rawRisk = Math.max(0, Math.min(1, (newSupport - prior.support) / (newSupport + prior.support)));
      // Retention protection fades once newer evidence is more than 3x the
      // representative anchor support, so strong consistent updates adapt.
      const adaptationFade = supportRatio > 3 ? Math.max(0, 1 - (supportRatio - 3) / 4) : 1;
      const risk = rawRisk * adaptationFade;
      if (!(risk > 0) && !(rawRisk > 0)) continue;
      out.push({
        id: 'interference:' + groupKey, groupKey,
        inputKey: [...new Set((docs[0].inputKeys || []).filter(k => this._isLexicalKey(k)))].join(' '),
        contextKey: docs[0].contextKey || '',
        representativeDocId: prior.docs[0], priorReplyKey: prior.replyKey, priorReplyText: prior.replyText || '',
        priorDocIds: prior.docs.slice(), priorSupport: prior.support,
        newReplies: newer.map(v => ({ replyKey: v.replyKey, replyText: v.replyText || '', docIds: v.docs.slice(), support: v.support })),
        newSupport, supportRatio: +supportRatio.toFixed(4), rawRisk: +rawRisk.toFixed(4), adaptationFade: +adaptationFade.toFixed(4),
        totalDocs: docs.length, risk: +risk.toFixed(4)
      });
      if (out.length >= 64) break;
    }
    out.sort((a, b) => b.risk - a.risk || b.newSupport - a.newSupport || a.id.localeCompare(b.id));
    this.interference = out.slice(0, 64);
    for (const g of this.interference) {
      if (!this.interferenceByInput.has(g.inputKey)) this.interferenceByInput.set(g.inputKey, []);
      this.interferenceByInput.get(g.inputKey).push(g);
    }
  }

  interferenceCandidate(inputKeys = [], replyText = '', { gain = 0.8 } = {}) {
    if (!this.features.interferenceManagement) return { mode: 'off', factor: 1, risk: 0, reason: 'feature-off' };
    const inKey = [...new Set((inputKeys || []).filter(k => this._isLexicalKey(k)))].join(' ');
    const groups = this.interferenceByInput.get(inKey) || [];
    const replyKey = [...new Set(this.keyList(replyText).filter(k => this._isLexicalKey(k)))].join(' ');
    if (!groups.length) return { mode: 'managed', factor: 1, risk: 0, reason: 'no-interference' };
    let best = null;
    for (const g of groups) {
      if (g.priorReplyKey !== replyKey || !(g.risk > 0)) continue;
      if (!best || g.risk > best.risk) best = g;
    }
    if (!best) return { mode: 'managed', factor: 1, risk: 0, reason: 'not-prior-anchor' };
    const factor = +(1 + gain * best.risk).toFixed(4);
    return {
      mode: 'managed', factor, risk: best.risk, reason: 'protect-representative-prior',
      anchorId: best.id, representativeDocId: best.representativeDocId,
      priorSupport: best.priorSupport, newSupport: best.newSupport, priorDocIds: best.priorDocIds.slice(0, 6)
    };
  }

  interferenceSummary(inputKeys = null) {
    if (!this.features.interferenceManagement) return { mode: 'off', groupCount: 0, anchorCount: 0, groups: [], profile: null };
    const keys = inputKeys ? [...new Set((inputKeys || []).filter(k => this._isLexicalKey(k)))] : null;
    const keyStr = keys ? keys.join(' ') : null;
    const groups = keyStr ? (this.interferenceByInput.get(keyStr) || []) : this.interference;
    return {
      mode: 'managed', groupCount: this.interference.length, anchorCount: this.interference.length,
      groups: groups.slice(0, 12).map(g => ({
        id: g.id, inputKey: g.inputKey, contextKey: g.contextKey,
        representativeDocId: g.representativeDocId, priorReplyKey: g.priorReplyKey, priorReplyText: g.priorReplyText,
        priorDocIds: g.priorDocIds.slice(), priorSupport: g.priorSupport,
        newReplies: g.newReplies.map(v => ({ replyKey: v.replyKey, replyText: v.replyText, docIds: v.docIds.slice(), support: v.support })),
        newSupport: g.newSupport, supportRatio: g.supportRatio, rawRisk: g.rawRisk, adaptationFade: g.adaptationFade,
        totalDocs: g.totalDocs, risk: g.risk
      })),
      profile: keyStr ? this.interferenceCandidate(keys, '') : null
    };
  }

  // Feature 22: distributional novelty detection. Key document frequencies
  // and key-pair co-occurrence rates classify an input as known, rare-known,
  // a paraphrase (known keys in a new pairing) or novel (unseen keys).
  _noveltyPairKey(a, b) {
    return a < b ? a + '\u0001' + b : b + '\u0001' + a;
  }

  _buildNoveltyStats() {
    this.keyDocCounts = new Map();
    this.keyPairCounts = new Map();
    if (!this.features.noveltyDetection) return;
    for (const doc of this.docs) {
      const keys = [...new Set([...(doc.inputKeys || []), ...(doc.replyKeys || [])].filter(k => this._isLexicalKey(k)))];
      for (const k of keys) this.keyDocCounts.set(k, (this.keyDocCounts.get(k) || 0) + 1);
      for (let i = 0; i < keys.length; i++) {
        for (let j = i + 1; j < keys.length; j++) {
          const pk = this._noveltyPairKey(keys[i], keys[j]);
          this.keyPairCounts.set(pk, (this.keyPairCounts.get(pk) || 0) + 1);
        }
      }
    }
  }

  noveltyProfile(input) {
    const off = { mode: 'off', active: false, status: 'off', score: 0, familiarity: 1, keys: [], unknownKeys: [], rareKeys: [], unseenPairs: [], keyCount: 0, knownCount: 0, rareCount: 0, unknownCount: 0, pairCount: 0, unseenPairCount: 0, reason: 'feature-off' };
    if (!this.features.noveltyDetection) return off;
    const keyCounts = this.keyDocCounts || new Map();
    const pairCounts = this.keyPairCounts || new Map();
    const rawKeys = Array.isArray(input)
      ? input
      : this.contentKeys(this.keyList(String(input ?? '')));
    const keys = [...new Set(rawKeys.filter(k => typeof k === 'string' && this._isLexicalKey(k)))].slice(0, 16);
    if (!keys.length) {
      return { ...off, mode: 'distributional', active: true, status: 'empty', reason: 'no-content-keys' };
    }
    const keyProfiles = keys.map(k => {
      const count = keyCounts.get(k) || 0;
      return { key: k, count, status: count === 0 ? 'unknown' : (count === 1 ? 'rare' : 'known') };
    });
    const unknown = keyProfiles.filter(k => k.status === 'unknown');
    const rare = keyProfiles.filter(k => k.status === 'rare');
    const known = keyProfiles.filter(k => k.status === 'known');
    const unseenPairs = [];
    let pairCount = 0;
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        pairCount++;
        if (!pairCounts.get(this._noveltyPairKey(keys[i], keys[j]))) unseenPairs.push([keys[i], keys[j]]);
      }
    }
    const pairRatio = pairCount ? unseenPairs.length / pairCount : 0;
    let status, score, reason;
    if (unknown.length) {
      status = 'novel';
      score = Math.min(1, 0.5 + 0.4 * (unknown.length / keys.length) + 0.1 * pairRatio);
      reason = 'unseen-content-keys';
    } else if (rare.length) {
      status = 'rare-known';
      score = Math.min(0.45, 0.2 + 0.25 * (rare.length / keys.length) + 0.1 * pairRatio);
      reason = 'single-document-keys';
    } else if (unseenPairs.length) {
      status = 'paraphrase';
      score = Math.min(0.45, 0.25 + 0.2 * pairRatio);
      reason = 'unseen-key-pairing';
    } else {
      status = 'known';
      score = 0;
      reason = 'seen-keys-and-pairings';
    }
    score = +score.toFixed(4);
    return {
      mode: 'distributional', active: true, status, score: +score.toFixed(4), familiarity: +(1 - score).toFixed(4),
      keys: keyProfiles, unknownKeys: unknown.map(k => k.key), rareKeys: rare.map(k => k.key),
      unseenPairs: unseenPairs.slice(0, 8),
      keyCount: keys.length, knownCount: known.length, rareCount: rare.length, unknownCount: unknown.length,
      pairCount, unseenPairCount: unseenPairs.length, reason
    };
  }

  noveltySummary() {
    if (!this.features.noveltyDetection) {
      return { mode: 'off', totalDocs: 0, keyCount: 0, knownKeyCount: 0, rareKeyCount: 0, pairCount: 0, profile: null };
    }
    const keyCounts = this.keyDocCounts || new Map();
    const pairCounts = this.keyPairCounts || new Map();
    let knownKeyCount = 0, rareKeyCount = 0;
    for (const count of keyCounts.values()) {
      if (count >= 2) knownKeyCount++; else if (count === 1) rareKeyCount++;
    }
    return {
      mode: 'distributional', totalDocs: this.docs.length, keyCount: keyCounts.size,
      knownKeyCount, rareKeyCount, pairCount: pairCounts.size, profile: this.lastNoveltyProfile || null
    };
  }

  // Feature 24: information-seeking behavior. Learn inquiry frames from
  // taught clarification questions whose reply embeds at least two learned
  // answer variants from the same input group. No question strings are
  // authored here: frames come only from learned question examples and are
  // filled with the current input and competing learned candidate replies.
  _inquiryFrameId(template) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < template.length; i++) {
      h ^= template.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return 'inquiry_' + h.toString(16).padStart(8, '0');
  }

  _buildInquiries() {
    this.inquiryFrames = [];
    if (!this.features.informationSeeking) return;
    const byInputKey = new Map();
    for (const doc of this.docs) {
      for (const k of new Set((doc.inputKeys || []).filter(k => this._isLexicalKey(k)))) {
        if (!byInputKey.has(k)) byInputKey.set(k, []);
        byInputKey.get(k).push(doc);
      }
    }
    const frames = [];
    const seen = new Set();
    for (const q of this.docs) {
      const question = String(q.rec?.reply || '');
      if (!question.includes('?')) continue;
      const qKeys = [...new Set((q.inputKeys || []).filter(k => this._isLexicalKey(k)))];
      if (!qKeys.length) continue;
      // Answer variants are learned non-question replies from the same
      // normalized input group (sharing at least one input key with q).
      const variantDocs = new Map();
      for (const key of qKeys) {
        for (const d of byInputKey.get(key) || []) {
          if (d.id === q.id) continue;
          const reply = String(d.rec?.reply || '').trim();
          if (!reply || reply.includes('?')) continue;
          if (!variantDocs.has(reply)) variantDocs.set(reply, d);
        }
      }
      if (variantDocs.size < 2) continue;
      const lower = question.toLowerCase();
      const used = [];
      const matches = [];
      for (const variant of [...variantDocs.keys()].sort((a, b) => b.length - a.length || a.localeCompare(b))) {
        const vlow = variant.toLowerCase();
        if (vlow.length < 2) continue;
        let start = 0;
        while (start <= lower.length - vlow.length) {
          const idx = lower.indexOf(vlow, start);
          if (idx < 0) break;
          const end = idx + vlow.length;
          if (!used.some(([s, e]) => idx < e && end > s)) {
            matches.push({ idx, end, variant, doc: variantDocs.get(variant) });
            used.push([idx, end]);
            break;
          }
          start = idx + 1;
        }
      }
      if (matches.length < 2 || matches.length > 5) continue;
      matches.sort((a, b) => a.idx - b.idx);
      let template = '';
      let pos = 0;
      matches.forEach((m, i) => {
        template += question.slice(pos, m.idx) + '{option' + (i + 1) + '}';
        pos = m.end;
      });
      template += question.slice(pos);
      const topicKeys = qKeys.filter(k => {
        const re = new RegExp('(?<![\\p{L}\\p{N}])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'u');
        return re.test(template);
      });
      for (const k of topicKeys) {
        const re = new RegExp('(?<![\\p{L}\\p{N}])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'gu');
        template = template.replace(re, '{input}');
      }
      template = template.replace(/\s+/g, ' ').trim();
      if (seen.has(template)) continue;
      seen.add(template);
      frames.push({
        id: this._inquiryFrameId(template), template, optionCount: matches.length,
        exampleDocId: q.id, exampleQuestion: question,
        optionDocIds: matches.map(m => m.doc.id), optionReplies: matches.map(m => m.variant),
        inputKeys: topicKeys, createdFrom: 'taught-clarification'
      });
      if (frames.length >= 16) break;
    }
    this.inquiryFrames = frames.slice(0, 16);
  }

  _fillInquiryFrame(frame, inputText, options) {
    let out = frame.template;
    for (let i = 1; i <= frame.optionCount; i++) {
      out = out.replaceAll('{option' + i + '}', options[i - 1].text);
    }
    out = out.replaceAll('{input}', String(inputText ?? '').trim());
    if (/\{option\d+\}|\{input\}/.test(out)) return null;
    return out.replace(/\s+/g, ' ').trim();
  }

  inquirySummary() {
    if (!this.features.informationSeeking) {
      return { mode: 'off', frameCount: 0, frames: [], bounds: { maxFrames: 16, minHelpfulness: 0.4, minInfoGain: 0.25, minEntropy: 0.35, maxAskConfidence: 0.58 } };
    }
    return {
      mode: 'inquiry', frameCount: this.inquiryFrames.length,
      frames: this.inquiryFrames.map(f => ({
        id: f.id, template: f.template, optionCount: f.optionCount,
        exampleDocId: f.exampleDocId, exampleQuestion: f.exampleQuestion,
        optionDocIds: f.optionDocIds.slice(), optionReplies: f.optionReplies.slice(),
        inputKeys: f.inputKeys.slice(), createdFrom: f.createdFrom
      })),
      bounds: { maxFrames: 16, minHelpfulness: 0.4, minInfoGain: 0.25, minEntropy: 0.35, maxAskConfidence: 0.58 }
    };
  }

  inquiryCandidate(inputText, candidateOptions = [], { outcomes = {}, confidence = 0, minHelpfulness = 0.4, minInfoGain = 0.25, minEntropy = 0.35, maxAskConfidence = 0.58 } = {}) {
    const base = {
      mode: 'inquiry', active: true, asked: false, featureOn: true, reason: null,
      frameCount: this.inquiryFrames.length, framesAvailable: this.inquiryFrames.length,
      question: null, frameId: null, template: null, optionTexts: [], optionFinals: [],
      optionCount: 0, entropy: 0, expectedInfoGain: 0, helpfulness: 0
    };
    if (!this.features.informationSeeking) return { ...base, mode: 'off', active: false, reason: 'feature-off' };
    if (!this.inquiryFrames.length) return { ...base, reason: 'no-learned-inquiry-frame' };
    const options = [];
    const seen = new Set();
    const norm = t => ' ' + String(t).toLowerCase().replace(/\s+/g, ' ').trim() + ' ';
    for (const c of candidateOptions || []) {
      const text = String(c.text ?? '').trim();
      const sig = text.toLowerCase().replace(/\s+/g, ' ');
      if (!text || seen.has(sig) || text.includes('?')) continue;
      // A shorter fragment or superstring of an already-kept candidate is not
      // an independent answer alternative.
      const n = norm(text);
      if (options.some(o => { const no = norm(o.text); return no.includes(n) || n.includes(no); })) continue;
      seen.add(sig);
      options.push({ text, final: Number.isFinite(c.final) ? c.final : 0 });
      if (options.length >= 5) break;
    }
    if (options.length < 2) return { ...base, reason: 'no-competing-options' };
    const f1 = Math.max(0, options[0].final), f2 = Math.max(0, options[1].final);
    const p = (f1 + f2) > 0 ? Math.max(0.001, Math.min(0.999, f1 / (f1 + f2))) : 0.5;
    const entropy = +(-(p * Math.log2(p) + (1 - p) * Math.log2(1 - p))).toFixed(4);
    const conf = Math.max(0, Math.min(1, Number(confidence) || 0));
    const expectedInfoGain = +(entropy * (1 - conf)).toFixed(4);
    if (conf > maxAskConfidence) return { ...base, reason: 'confidence-too-high', entropy, expectedInfoGain, optionTexts: options.map(o => o.text), optionFinals: options.map(o => o.final) };
    if (entropy < minEntropy) return { ...base, reason: 'low-entropy', entropy, expectedInfoGain, optionTexts: options.map(o => o.text), optionFinals: options.map(o => o.final) };
    if (expectedInfoGain < minInfoGain) return { ...base, reason: 'low-expected-info-gain', entropy, expectedInfoGain, optionTexts: options.map(o => o.text), optionFinals: options.map(o => o.final) };
    let best = null, skippedNotHelpful = false, skippedOptionCount = 0;
    for (const frame of this.inquiryFrames) {
      if (frame.optionCount > options.length) { skippedOptionCount++; continue; }
      const out = outcomes[frame.id] || { asked: 0, resolved: 0, ignored: 0 };
      const resolved = Math.max(0, Number(out.resolved) || 0);
      const ignored = Math.max(0, Number(out.ignored) || 0);
      const helpfulness = +(((resolved + 1) / (resolved + ignored + 2))).toFixed(4);
      if (helpfulness < minHelpfulness || (ignored > 0 && resolved === 0)) { skippedNotHelpful = true; continue; }
      const question = this._fillInquiryFrame(frame, inputText, options);
      if (!question || question.length > 240) continue;
      const cand = { frame, question, helpfulness };
      if (!best || cand.helpfulness > best.helpfulness || (cand.helpfulness === best.helpfulness && frame.optionCount > best.frame.optionCount)) best = cand;
    }
    if (!best) {
      return { ...base, reason: skippedNotHelpful ? 'asking-not-helpful' : (skippedOptionCount ? 'no-frame-matches-options' : 'no-usable-frame'), entropy, expectedInfoGain, optionTexts: options.map(o => o.text), optionFinals: options.map(o => o.final), helpfulness: skippedNotHelpful ? 0 : base.helpfulness };
    }
    return {
      ...base, asked: true, reason: 'learned-question-expected-info-gain',
      frameId: best.frame.id, template: best.frame.template, question: best.question,
      optionTexts: options.slice(0, best.frame.optionCount).map(o => o.text),
      optionFinals: options.slice(0, best.frame.optionCount).map(o => o.final),
      optionCount: best.frame.optionCount, entropy, expectedInfoGain, helpfulness: best.helpfulness,
      maxAskConfidence
    };
  }

  // Feature 25: goal inference. A learned objective hypothesis is a reply
  // objective observed with a normalized input group. Context keys, corrections
  // and confirmations act as evidence; no word is a built-in goal cue. Competing
  // hypotheses stay listed and only decisive context/outcome evidence boosts a
  // matching candidate.
  _goalInputKey(keys) {
    return [...new Set(this.contentKeys(keys || []).filter(k => this._isLexicalKey(k)))].join(' ');
  }

  _buildGoalHypotheses() {
    this.goalHypotheses = [];
    if (!this.features.goalInference) return;
    const groups = new Map();
    for (const doc of this.docs) {
      const inputKey = this._goalInputKey(doc.inputKeys);
      const replyKey = this._goalInputKey(doc.replyKeys);
      if (!inputKey || !replyKey) continue;
      const id = inputKey + '||' + replyKey;
      let h = groups.get(id);
      if (!h) {
        h = {
          id: 'goal_' + (this.goalHypotheses.length + groups.size), inputKey, replyKey,
          replyText: doc.rec.reply, docIds: [], contextKeys: [], support: 0, confirmations: 0,
          correctedDocs: 0, revisions: 0, baseScore: 0
        };
        groups.set(id, h);
      }
      const rec = doc.rec;
      h.docIds.push(doc.id);
      h.support += Math.max(1, Number(rec.support) || 1);
      h.confirmations += Array.isArray(rec.confirmations) ? rec.confirmations.length : 1;
      const revised = (Array.isArray(rec.revisions) && rec.revisions.length > 1) || rec.kind === 'corrected';
      if (revised) { h.correctedDocs++; h.revisions += Math.max(1, (rec.revisions?.length || 1) - 1); }
      for (const k of doc.contextKeys || []) if (this._isLexicalKey(k) && !h.contextKeys.includes(k)) h.contextKeys.push(k);
      h.replyText = rec.reply;
    }
    for (const h of groups.values()) {
      h.docIds = [...new Set(h.docIds)].slice(0, 16);
      h.contextKeys = h.contextKeys.slice(0, 16);
      // Corrections and confirmations are outcome evidence; context is applied
      // at inference time against the actual preceding turn.
      h.baseScore = +(1 + Math.log1p(h.support) + 0.7 * Math.min(3, h.correctedDocs) + 0.25 * Math.log1p(h.confirmations)).toFixed(4);
    }
    this.goalHypotheses = [...groups.values()]
      .sort((a, b) => b.baseScore - a.baseScore || a.id.localeCompare(b.id))
      .slice(0, 256);
  }

  goalProfile(inputKeys = [], prevKeys = []) {
    const off = { mode: 'off', active: false, reason: 'feature-off', inputKey: '', hypothesisCount: 0, hypotheses: [], top: null, confidence: 0, decisive: false, applied: false, contextMatched: false, matchedContextKeys: [], competing: 0, uncertainty: 'off' };
    if (!this.features.goalInference) return off;
    const inputKey = this._goalInputKey(inputKeys);
    if (!inputKey) return { ...off, mode: 'goals', reason: 'no-content-keys', uncertainty: 'none' };
    const prevSet = new Set((prevKeys || []).filter(k => this._isLexicalKey(k)));
    let candidates = this.goalHypotheses.filter(h => h.inputKey === inputKey);
    if (!candidates.length) {
      const qs = new Set(inputKey.split(' '));
      candidates = this.goalHypotheses.filter(h => {
        const hs = h.inputKey.split(' ');
        const overlap = hs.filter(k => qs.has(k)).length;
        return overlap >= 1 && overlap / Math.max(1, Math.max(hs.length, qs.size)) >= 0.5;
      });
    }
    if (!candidates.length) return { ...off, mode: 'goals', reason: 'no-learned-objectives', inputKey, uncertainty: 'none' };
    const scored = candidates.map(h => {
      const matched = h.contextKeys.filter(k => prevSet.has(k));
      let contextFactor = 1;
      if (h.contextKeys.length && prevSet.size) contextFactor = matched.length ? 1 + 1.5 * matched.length : 0.25;
      else if (h.contextKeys.length) contextFactor = 0.6;
      return {
        id: h.id, inputKey: h.inputKey, replyKey: h.replyKey, replyText: h.replyText,
        docIds: h.docIds.slice(), contextKeys: h.contextKeys.slice(), support: h.support,
        confirmations: h.confirmations, correctedDocs: h.correctedDocs, revisions: h.revisions,
        matchedContextKeys: matched, score: +(h.baseScore * contextFactor).toFixed(4), baseScore: h.baseScore,
        evidence: {
          support: h.support, confirmations: h.confirmations, correctedDocs: h.correctedDocs,
          contextMatched: matched.length, contextSpecific: h.contextKeys.length > 0
        }
      };
    }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    const total = scored.reduce((n, h) => n + h.score, 0);
    const top = scored[0]; const second = scored[1];
    const confidence = +(top.score / (top.score + (second?.score || 0) + 0.5)).toFixed(4);
    const decisive = (!second || top.score > second.score * 1.35) && confidence >= 0.55;
    const contextMatched = top.matchedContextKeys.length > 0;
    const outcomeEvidence = top.correctedDocs > 0;
    const applied = decisive && (contextMatched || outcomeEvidence);
    const hypotheses = scored.slice(0, 6).map(h => ({ ...h, share: +(h.score / Math.max(total, 1e-9)).toFixed(4) }));
    return {
      mode: 'goals', active: true,
      reason: applied ? (contextMatched ? 'context-supported-goal' : 'outcome-supported-goal') : (decisive ? 'goal-without-context-or-outcome' : 'competing-goals-uncertain'),
      inputKey, hypothesisCount: scored.length, hypotheses, top: hypotheses[0],
      confidence, decisive, applied, contextMatched, matchedContextKeys: top.matchedContextKeys.slice(),
      competing: scored.length - 1, uncertainty: decisive ? 'low' : 'high'
    };
  }

  goalCandidate(inputKeys, candidateText, profile = null, { gain = 0.3 } = {}) {
    const base = { mode: 'goals', active: true, applied: false, matched: false, factor: 1, gain, goalId: null, topReplyKey: null, confidence: 0, reason: null };
    if (!this.features.goalInference) return { ...base, mode: 'off', active: false, reason: 'feature-off' };
    const p = profile && profile.mode === 'goals' ? profile : this.goalProfile(inputKeys);
    if (!p.active) return { ...base, active: false, reason: p.reason || 'no-learned-objectives', confidence: p.confidence || 0 };
    const replyKey = this._goalInputKey(this.keyList(String(candidateText ?? '')));
    const matched = !!p.top && replyKey === p.top.replyKey;
    const out = { ...base, active: true, applied: !!p.applied, matched, goalId: p.top.id, topReplyKey: p.top.replyKey, confidence: p.confidence, hypothesisCount: p.hypothesisCount };
    if (!p.applied) return { ...out, reason: p.decisive ? 'goal-without-context-or-outcome' : 'competing-goals-uncertain' };
    if (!matched) return { ...out, reason: 'candidate-differs-from-top-goal' };
    return { ...out, factor: +(1 + gain * p.confidence).toFixed(4), reason: 'matches-inferred-goal' };
  }

  goalSummary() {
    if (!this.features.goalInference) return { mode: 'off', active: false, hypothesisCount: 0, hypotheses: [], bounds: { maxHypotheses: 256, goalGain: 0.3 } };
    return {
      mode: 'goals', active: true, hypothesisCount: this.goalHypotheses.length,
      hypotheses: this.goalHypotheses.slice(0, 32).map(h => ({
        id: h.id, inputKey: h.inputKey, replyKey: h.replyKey, replyText: h.replyText,
        docIds: h.docIds.slice(), contextKeys: h.contextKeys.slice(), support: h.support,
        confirmations: h.confirmations, correctedDocs: h.correctedDocs, revisions: h.revisions, baseScore: h.baseScore
      })),
      bounds: { maxHypotheses: 256, goalGain: 0.3 }
    };
  }

  // Feature 26: subgoal decomposition. A reusable decomposition is induced
  // from observed examples only: a composite reply that contains the complete
  // learned replies of at least two component experiences, with reusable
  // input patterns across examples. No task checklist or action words are
  // built in. Frames keep component provenance, learned reply text and
  // dependency links inferred from shared reply/input keys.
  _subgoalLexical(keys) {
    return (keys || []).filter(k => this._isLexicalKey(k));
  }

  _buildSubgoalFrames() {
    this.subgoalFrames = [];
    if (!this.features.subgoalDecomposition) return;
    const docs = this.docs.slice(0, 512);
    const keyDocs = new Map();
    for (const d of docs) {
      const keys = [...new Set(this._subgoalLexical(d.inputKeys))];
      d._subgoalInputLex = keys;
      d._subgoalReplyLex = [...new Set(this._subgoalLexical(d.replyKeys))];
      for (const k of keys) {
        if (!keyDocs.has(k)) keyDocs.set(k, []);
        const list = keyDocs.get(k);
        if (list.length < 48) list.push(d);
      }
    }
    // 1. Find composite experiences with at least two complete learned
    // component replies contained in the composite reply.
    const composites = [];
    for (const d of docs) {
      const dRep = new Set(d._subgoalReplyLex);
      if (d._subgoalInputLex.length < 2 || dRep.size < 2) continue;
      const seen = new Set();
      const cand = [];
      for (const k of d._subgoalInputLex) {
        for (const c of keyDocs.get(k) || []) {
          if (c.id === d.id || seen.has(c.id)) continue;
          seen.add(c.id);
          const crep = c._subgoalReplyLex;
          if (!crep.length || crep.length >= dRep.size) continue;
          if (!crep.every(x => dRep.has(x))) continue;
          if (!c._subgoalInputLex.some(x => d._subgoalInputLex.includes(x))) continue;
          const firstPos = Math.min(...crep.map(x => this._subgoalLexical(d.replyKeys).indexOf(x)).filter(i => i >= 0));
          cand.push({ doc: c, replySet: crep, size: crep.length, firstPos: Number.isFinite(firstPos) ? firstPos : 999 });
        }
      }
      if (cand.length < 2) continue;
      cand.sort((a, b) => b.size - a.size || a.firstPos - b.firstPos || a.doc.id.localeCompare(b.doc.id));
      const chosen = [];
      const covered = new Set();
      for (const link of cand) {
        // Skip a component whose full reply is already covered by a larger
        // chosen component (sub-replies do not add a separate step).
        if (link.replySet.every(k => covered.has(k))) continue;
        chosen.push(link);
        for (const k of link.replySet) covered.add(k);
        if (chosen.length >= 6) break;
      }
      if (chosen.length < 2) continue;
      chosen.sort((a, b) => a.firstPos - b.firstPos || a.doc.id.localeCompare(b.doc.id));
      composites.push({ doc: d, links: chosen });
      if (composites.length >= 64) break;
    }
    if (composites.length < 2) return;
    // 2. Learn a goal pattern from composites with the same lexical length
    // that differ at exactly one input position (one open slot) and share
    // fixed anchor keys.
    const groups = new Map();
    for (let i = 0; i < composites.length; i++) {
      for (let j = i + 1; j < composites.length; j++) {
        const A = composites[i].doc._subgoalInputLex;
        const B = composites[j].doc._subgoalInputLex;
        if (A.length !== B.length || A.length < 2) continue;
        const diff = [];
        for (let p = 0; p < A.length; p++) if (A[p] !== B[p]) diff.push(p);
        if (diff.length !== 1) continue;
        const slotPos = diff[0];
        const fixed = A.length - 1;
        if (fixed < 1) continue;
        const patternKeys = A.map((k, p) => p === slotPos ? '*' : k);
        const patternId = patternKeys.join('|');
        let g = groups.get(patternId);
        if (!g) { g = { patternKeys, slotPos, compositeIds: new Set(), members: [] }; groups.set(patternId, g); }
        for (const comp of [composites[i], composites[j]]) {
          if (!g.compositeIds.has(comp.doc.id)) {
            g.compositeIds.add(comp.doc.id);
            g.members.push(comp);
          }
        }
      }
    }
    // 3. For each pattern, derive component skeletons by replacing the slot
    // value in component inputs with '*'; keep skeletons observed with at
    // least two composite examples.
    const frameMap = new Map();
    for (const g of groups.values()) {
      if (g.members.length < 2) continue;
      for (const comp of g.members) {
        const slotValue = comp.doc._subgoalInputLex[g.slotPos];
        const comps = [];
        let valid = true;
        for (const link of comp.links) {
          const lex = link.doc._subgoalInputLex;
          const skeleton = lex.map(k => k === slotValue ? '*' : k);
          const replyKey = link.doc._subgoalReplyLex.join(' ');
          if (!replyKey) { valid = false; break; }
          const sig = skeleton.join(' ') + '>' + replyKey;
          const prev = comps.find(c => c.sig === sig);
          if (prev) {
            if (!prev.docIds.includes(link.doc.id)) prev.docIds.push(link.doc.id);
            prev.support += Math.max(1, Number(link.doc.rec.support) || 1);
          } else {
            comps.push({
              sig, skeleton, replyKey, replyKeys: link.doc._subgoalReplyLex.slice(),
              replyText: link.doc.rec.reply, docIds: [link.doc.id],
              support: Math.max(1, Number(link.doc.rec.support) || 1), firstPos: link.firstPos
            });
          }
        }
        if (!valid || comps.length < 2) continue;
        comps.sort((a, b) => a.firstPos - b.firstPos || a.sig.localeCompare(b.sig));
        const frameKey = g.patternKeys.join('|') + '::' + comps.map(c => c.sig).join('||');
        let f = frameMap.get(frameKey);
        if (!f) {
          f = {
            id: 'subgoal_' + (this.subgoalFrames.length + frameMap.size), patternKeys: g.patternKeys.slice(),
            slotPos: g.slotPos, compositeDocIds: [], components: [], support: 0, docIds: []
          };
          frameMap.set(frameKey, f);
        }
        if (!f.compositeDocIds.includes(comp.doc.id)) {
          f.compositeDocIds.push(comp.doc.id);
          f.support += Math.max(1, Number(comp.doc.rec.support) || 1);
        }
        for (const c of comps) {
          let fc = f.components.find(x => x.sig === c.sig);
          if (!fc) {
            fc = { sig: c.sig, skeleton: c.skeleton.slice(), replyKey: c.replyKey, replyKeys: c.replyKeys.slice(), replyText: c.replyText, docIds: [], support: 0 };
            f.components.push(fc);
          }
          fc.support += c.support;
          for (const id of c.docIds) if (!fc.docIds.includes(id)) fc.docIds.push(id);
          if (!f.docIds.includes(comp.doc.id)) f.docIds.push(comp.doc.id);
        }
      }
    }
    for (const f of frameMap.values()) {
      if (f.support < 2 || f.components.length < 2) continue;
      this.subgoalFrames.push(f);
    }
    // Keep the reply-position order established when each frame was built.
    this.subgoalFrames = this.subgoalFrames
      .sort((a, b) => b.support - a.support || a.id.localeCompare(b.id))
      .slice(0, 64)
      .map((f, i) => ({ ...f, id: 'subgoal_' + i, compositeDocIds: f.compositeDocIds.slice(0, 16), components: f.components.slice(0, 8).map(c => ({ ...c, docIds: c.docIds.slice(0, 16) })) }));
  }

  subgoalProfile(inputKeys = [], profile = null) {
    const off = { mode: 'off', active: false, matched: false, reason: 'feature-off', frameCount: 0, frameId: null, goalPattern: [], slotValues: {}, subgoals: [], subgoalCount: 0, confidence: 0, uncertainty: 'off', bounds: { maxFrames: 64, maxSubgoals: 8, subgoalGain: 0.4 } };
    if (!this.features.subgoalDecomposition) return off;
    const keys = this._subgoalLexical(inputKeys);
    const candidates = [];
    for (const f of this.subgoalFrames) {
      if (keys.length !== f.patternKeys.length) continue;
      let ok = true;
      for (let i = 0; i < keys.length; i++) {
        if (f.patternKeys[i] !== '*' && f.patternKeys[i] !== keys[i]) { ok = false; break; }
      }
      if (!ok) continue;
      candidates.push(f);
    }
    if (!candidates.length) return { ...off, mode: 'subgoals', reason: this.subgoalFrames.length ? 'no-matching-decomposition-frame' : 'no-learned-decomposition', frameCount: this.subgoalFrames.length, uncertainty: 'none' };
    candidates.sort((a, b) => b.support - a.support || b.components.length - a.components.length || a.id.localeCompare(b.id));
    const frame = candidates[0];
    const slotValues = { [frame.slotPos]: keys[frame.slotPos] };
    const subgoals = [];
    for (const c of frame.components.slice(0, 8)) {
      const inputKeys = c.skeleton.map(k => k === '*' ? keys[frame.slotPos] : k);
      const inputKey = inputKeys.join(' ');
      const inputText = inputKeys.join(' ');
      const dependsOn = [];
      for (let j = 0; j < subgoals.length; j++) {
        const prev = subgoals[j];
        if (prev.replyKeys.some(k => inputKeys.includes(k))) dependsOn.push(prev.index);
      }
      subgoals.push({
        index: subgoals.length + 1, inputKey, inputText, inputKeys,
        replyKey: c.replyKey, replyKeys: c.replyKeys.slice(), replyText: c.replyText,
        dependsOn, support: c.support, docIds: c.docIds.slice(0, 8),
        learnedFromSkeletons: [c.sig]
      });
    }
    const avgCompSupport = frame.components.reduce((n, c) => n + c.support, 0) / Math.max(1, frame.components.length);
    const confidence = +Math.min(0.92, 0.35 + 0.15 * frame.support + 0.05 * Math.min(4, avgCompSupport)).toFixed(4);
    const fixedAnchors = frame.patternKeys.filter(k => k !== '*').length;
    return {
      mode: 'subgoals', active: true, matched: true, reason: 'learned-decomposition-frame-match',
      frameCount: this.subgoalFrames.length, frameId: frame.id,
      goalPattern: frame.patternKeys.map((k, i) => k === '*' ? keys[i] : k),
      patternKeys: frame.patternKeys.slice(), slotPos: frame.slotPos, slotValues,
      fixedAnchors, subgoals, subgoalCount: subgoals.length,
      compositeDocIds: frame.compositeDocIds.slice(), support: frame.support,
      dependencies: subgoals.flatMap(s => s.dependsOn.map(d => ({ from: d, to: s.index }))),
      confidence, uncertainty: frame.support >= 3 && confidence >= 0.7 ? 'low' : 'moderate',
      bounds: { maxFrames: 64, maxSubgoals: 8, subgoalGain: 0.4 }
    };
  }

  subgoalCandidate(inputKeys, candidateText, profile = null, { gain = 0.4 } = {}) {
    const base = { mode: 'subgoals', active: true, matched: false, factor: 1, gain, frameId: null, coverage: 0, matchedSubgoals: 0, subgoalCount: 0, confidence: 0, reason: null, dependsOn: [] };
    if (!this.features.subgoalDecomposition) return { ...base, mode: 'off', active: false, reason: 'feature-off' };
    const p = profile && profile.mode === 'subgoals' ? profile : this.subgoalProfile(inputKeys);
    if (!p.active) return { ...base, active: false, reason: p.reason || 'no-learned-decomposition' };
    const replyKeys = new Set(this._subgoalLexical(this.keyList(String(candidateText ?? ''))));
    const union = new Set();
    let matchedSubgoals = 0;
    for (const s of p.subgoals) {
      let hit = true;
      for (const k of s.replyKeys) { union.add(k); if (!replyKeys.has(k)) hit = false; }
      if (hit) matchedSubgoals++;
    }
    const coverage = union.size ? [...union].filter(k => replyKeys.has(k)).length / union.size : 0;
    const allCovered = matchedSubgoals === p.subgoals.length && p.subgoals.length > 0;
    const out = { ...base, active: true, matched: coverage > 0, factor: 1, frameId: p.frameId, coverage: +coverage.toFixed(4), matchedSubgoals, subgoalCount: p.subgoals.length, confidence: p.confidence, dependsOn: p.dependencies.map(d => ({ ...d })) };
    if (!(coverage > 0)) return { ...out, reason: 'candidate-does-not-cover-subgoals' };
    const factor = 1 + gain * p.confidence * coverage * (allCovered ? 1.25 : 0.5);
    return { ...out, factor: +factor.toFixed(4), reason: allCovered ? 'covers-all-learned-subgoals' : 'covers-some-learned-subgoals' };
  }

  subgoalSummary() {
    if (!this.features.subgoalDecomposition) return { mode: 'off', active: false, frameCount: 0, frames: [], bounds: { maxFrames: 64, maxSubgoals: 8, subgoalGain: 0.4 } };
    return {
      mode: 'subgoals', active: true, frameCount: this.subgoalFrames.length,
      frames: this.subgoalFrames.slice(0, 16).map(f => ({
        id: f.id, patternKeys: f.patternKeys.slice(), slotPos: f.slotPos, support: f.support,
        compositeDocIds: f.compositeDocIds.slice(),
        components: f.components.map(c => ({ skeleton: c.skeleton.slice(), sig: c.sig, replyKey: c.replyKey, replyText: c.replyText, support: c.support, docIds: c.docIds.slice() }))
      })),
      bounds: { maxFrames: 64, maxSubgoals: 8, subgoalGain: 0.4 }
    };
  }

  // Feature 27: constraint propagation. Constraints are mined from repeated
  // observed input-key pairs that reliably require a learned reply key, and
  // from reply-key co-occurrence implications. Consequences propagate by
  // bounded forward chaining across required keys. Rules with weak support
  // are not invented; conflicting learned requirements are reported instead
  // of enforced.
  _constraintLexical(keys) {
    return (keys || []).filter(k => this._isLexicalKey(k));
  }

  _buildConstraints() {
    this.constraintRules = [];
    this.constraintImplications = [];
    this.constraintCooc = new Map();
    if (!this.features.constraintPropagation) return;
    const docs = this.docs.slice(0, 512);
    const pairStats = new Map();
    const replySingle = new Map();
    const replyCooc = new Map();
    for (const d of docs) {
      const inKeys = [...new Set(this._constraintLexical(d.inputKeys))];
      const inSet = new Set(inKeys);
      const repKeys = [...new Set(this._constraintLexical(d.replyKeys))];
      for (const k of repKeys) replySingle.set(k, (replySingle.get(k) || 0) + 1);
      for (let i = 0; i < repKeys.length; i++) {
        for (let j = i + 1; j < repKeys.length; j++) {
          const pk = repKeys[i] < repKeys[j] ? repKeys[i] + '||' + repKeys[j] : repKeys[j] + '||' + repKeys[i];
          let c = replyCooc.get(pk);
          if (!c) { c = { a: repKeys[i], b: repKeys[j], support: 0, docIds: [] }; replyCooc.set(pk, c); }
          c.support++;
          if (c.docIds.length < 8) c.docIds.push(d.id);
        }
      }
      // Input-key pair observations (unordered, distinct lexical keys).
      for (let i = 0; i < inKeys.length; i++) {
        for (let j = i + 1; j < inKeys.length; j++) {
          const a = inKeys[i], b = inKeys[j];
          const pk = a < b ? a + '||' + b : b + '||' + a;
          let st = pairStats.get(pk);
          if (!st) { st = { a, b, total: 0, maxKeys: 0, replies: new Map() }; pairStats.set(pk, st); }
          st.total++;
          st.maxKeys = Math.max(st.maxKeys, inKeys.length);
          for (const r of repKeys) {
            // Echoed input keys are not learned consequences of a constraint.
            if (r === a || r === b || inSet.has(r)) continue;
            let rv = st.replies.get(r);
            if (!rv) { rv = { support: 0, docIds: [] }; st.replies.set(r, rv); }
            rv.support++;
            if (rv.docIds.length < 8) rv.docIds.push(d.id);
          }
        }
      }
    }
    this.constraintCooc = replyCooc;
    const rules = [];
    for (const st of pairStats.values()) {
      if (st.total < 2) continue;
      // A two-key antecedent must cover at least half of the observed input
      // key set; short cue phrases qualify, incidental pairs inside long
      // sentences are not treated as constraints.
      if (2 / Math.max(1, st.maxKeys) < 0.5) continue;
      for (const [consequent, rv] of st.replies) {
        const confidence = rv.support / st.total;
        if (rv.support < 2 || confidence < 0.8) continue;
        rules.push({
          kind: 'require', antecedent: [st.a, st.b].sort(), consequent,
          support: rv.support, total: st.total, confidence: +confidence.toFixed(4),
          docIds: rv.docIds.slice(0, 8)
        });
      }
    }
    // More specific antecedents (fewer total observations) come first so a
    // bounded rule table keeps discriminative cue constraints over generic
    // word-pair associations.
    rules.sort((a, b) => b.confidence - a.confidence || a.total - b.total || b.support - a.support || a.antecedent.join('|').localeCompare(b.antecedent.join('|')) || a.consequent.localeCompare(b.consequent));
    this.constraintRules = rules.slice(0, 512).map((r, i) => ({ ...r, id: 'cr_' + i }));
    // Reply-key implications: whenever x occurred in learned replies, y also
    // occurred with high observed confidence. These are consistency rules, not
    // claims about the world; propagation uses them only to check candidates.
    const implications = [];
    for (const c of replyCooc.values()) {
      const totalA = replySingle.get(c.a) || 0;
      const totalB = replySingle.get(c.b) || 0;
      if (totalA >= 2 && c.support >= 2 && c.support / totalA >= 0.85) {
        implications.push({ from: c.a, to: c.b, support: c.support, total: totalA, confidence: +(c.support / totalA).toFixed(4), docIds: c.docIds.slice(0, 8) });
      }
      if (totalB >= 2 && c.support >= 2 && c.support / totalB >= 0.85) {
        implications.push({ from: c.b, to: c.a, support: c.support, total: totalB, confidence: +(c.support / totalB).toFixed(4), docIds: c.docIds.slice(0, 8) });
      }
    }
    implications.sort((a, b) => b.confidence - a.confidence || b.support - a.support || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
    this.constraintImplications = implications.slice(0, 512).map((r, i) => ({ ...r, id: 'ci_' + i }));
  }

  constraintProfile(inputKeys = []) {
    const bounds = { maxRules: 512, maxImplications: 512, maxDepth: 4, maxRequired: 12, constraintGain: 0.6 };
    const off = { mode: 'off', active: false, reason: 'feature-off', ruleCount: 0, implicationCount: 0, matchedRules: [], requiredKeys: [], propagated: [], conflicts: [], conflict: false, decisive: false, applied: false, confidence: 0, uncertainty: 'off', bounds };
    if (!this.features.constraintPropagation) return off;
    const q = new Set(this._constraintLexical(inputKeys));
    const matched = this.constraintRules.filter(r => r.antecedent.every(k => q.has(k)));
    const base = { ...off, mode: 'constraints', ruleCount: this.constraintRules.length, implicationCount: this.constraintImplications.length };
    if (!this.constraintRules.length && !this.constraintImplications.length) return { ...base, reason: 'no-learned-constraints', uncertainty: 'none' };
    if (!matched.length) return { ...base, reason: 'no-matching-constraints', uncertainty: 'none' };
    const required = new Map();
    const matchedRules = matched.slice(0, 12).map(r => {
      required.set(r.consequent, { key: r.consequent, confidence: r.confidence, support: r.support, ruleId: r.id, origin: 'require', docIds: r.docIds.slice(0, 4) });
      return { id: r.id, antecedent: r.antecedent.slice(), consequent: r.consequent, support: r.support, total: r.total, confidence: r.confidence, docIds: r.docIds.slice(0, 6) };
    });
    const propagated = [];
    let frontier = [...required.keys()];
    for (let depth = 1; depth <= 4 && frontier.length && required.size < 12; depth++) {
      const next = [];
      const closed = new Set([...q, ...required.keys()]);
      // Forward-chain learned requirements: a rule whose antecedents are now
      // all present in the query plus derived keys derives a new required key.
      for (const r of this.constraintRules) {
        if (required.has(r.consequent) || required.size >= 12) continue;
        if (!r.antecedent.every(k => closed.has(k))) continue;
        if (r.antecedent.every(k => q.has(k))) continue;
        const via = r.antecedent.filter(k => required.has(k));
        required.set(r.consequent, { key: r.consequent, confidence: r.confidence, support: r.support, ruleId: r.id, origin: 'propagated-rule', via: via.slice(), depth, docIds: r.docIds.slice(0, 4) });
        propagated.push({ kind: 'rule', from: via[0] || null, via, antecedent: r.antecedent.slice(), to: r.consequent, ruleId: r.id, support: r.support, confidence: r.confidence, depth });
        next.push(r.consequent);
      }
      for (const from of frontier) {
        const imps = this.constraintImplications.filter(im => im.from === from).slice(0, 4);
        for (const im of imps) {
          if (required.has(im.to) || required.size >= 12) continue;
          required.set(im.to, { key: im.to, confidence: im.confidence, support: im.support, ruleId: im.id, origin: 'implication', from, depth, docIds: im.docIds.slice(0, 4) });
          propagated.push({ kind: 'implication', from, to: im.to, ruleId: im.id, support: im.support, confidence: im.confidence, depth });
          next.push(im.to);
        }
      }
      frontier = next;
    }
    const requiredKeys = [...required.keys()];
    // Conflicting constraints: two directly matched rules require reply keys
    // that never co-occur in any learned reply. Propagated consequences are
    // not treated as contradictions with the requirement that produced them.
    const conflicts = [];
    for (let i = 0; i < matchedRules.length; i++) {
      for (let j = i + 1; j < matchedRules.length; j++) {
        const ra = matchedRules[i], rb = matchedRules[j];
        const a = ra.consequent, b = rb.consequent;
        if (a === b) continue;
        const pk = a < b ? a + '||' + b : b + '||' + a;
        const co = this.constraintCooc.get(pk);
        if (!co || co.support === 0) conflicts.push({ a, b, ruleIds: [ra.id, rb.id], reason: 'matched-requirements-never-co-occur-in-learned-replies' });
      }
    }
    const conflict = conflicts.length > 0;
    const avgConf = matchedRules.length ? matched.reduce((n, r) => n + r.confidence, 0) / matched.length : 0;
    const propagationFactor = propagated.length ? Math.min(1, propagated.reduce((n, p) => n + p.confidence, 0) / propagated.length) : 1;
    const confidence = +Math.max(0, Math.min(1, 0.75 * avgConf * propagationFactor * (conflict ? 0.4 : 1))).toFixed(4);
    const decisive = !conflict && requiredKeys.length > 0 && confidence >= 0.35;
    return {
      mode: 'constraints', active: true,
      reason: conflict ? 'conflicting-learned-constraints' : (decisive ? 'learned-constraints-propagated' : 'constraints-not-decisive'),
      ruleCount: this.constraintRules.length, implicationCount: this.constraintImplications.length,
      matchedRules, requiredKeys, requiredDetail: requiredKeys.map(k => ({ ...required.get(k), docIds: required.get(k).docIds.slice() })),
      propagated, conflicts, conflict, decisive, applied: decisive, confidence,
      uncertainty: conflict ? 'high' : (decisive ? 'low' : 'moderate'), bounds
    };
  }

  constraintCandidate(inputKeys, candidateText, profile = null, { gain = 0.6 } = {}) {
    const base = { mode: 'constraints', active: true, applied: false, compatible: null, factor: 1, gain, requiredCount: 0, satisfiedCount: 0, missingKeys: [], missingCount: 0, confidence: 0, reason: null, conflict: false, ruleIds: [] };
    if (!this.features.constraintPropagation) return { ...base, mode: 'off', active: false, reason: 'feature-off' };
    const p = profile && profile.mode === 'constraints' ? profile : this.constraintProfile(inputKeys);
    if (!p.active) return { ...base, active: false, reason: p.reason || 'no-matching-constraints' };
    const out = { ...base, active: true, applied: !!p.applied, requiredCount: p.requiredKeys.length, confidence: p.confidence, conflict: !!p.conflict, ruleIds: p.matchedRules.map(r => r.id) };
    if (p.conflict) return { ...out, compatible: null, reason: 'conflicting-learned-constraints' };
    if (!p.decisive || !p.requiredKeys.length) return { ...out, reason: 'constraints-not-decisive' };
    const replySet = new Set(this._constraintLexical(this.keyList(String(candidateText ?? ''))));
    const missing = p.requiredKeys.filter(k => !replySet.has(k));
    const satisfied = p.requiredKeys.length - missing.length;
    if (!missing.length) {
      return { ...out, compatible: true, satisfiedCount: satisfied, factor: +(1 + gain * p.confidence).toFixed(4), reason: 'satisfies-propagated-constraints' };
    }
    const penalty = gain * 0.7 * p.confidence * (missing.length / p.requiredKeys.length);
    return { ...out, compatible: false, satisfiedCount: satisfied, missingKeys: missing.slice(0, 8), missingCount: missing.length, factor: +Math.max(0.5, 1 - penalty).toFixed(4), reason: 'violates-propagated-constraints' };
  }

  constraintSummary() {
    const bounds = { maxRules: 512, maxImplications: 512, maxDepth: 4, maxRequired: 12, constraintGain: 0.6 };
    if (!this.features.constraintPropagation) return { mode: 'off', active: false, ruleCount: 0, implicationCount: 0, rules: [], implications: [], bounds };
    return {
      mode: 'constraints', active: true, ruleCount: this.constraintRules.length, implicationCount: this.constraintImplications.length,
      rules: this.constraintRules.slice(0, 16).map(r => ({ id: r.id, antecedent: r.antecedent.slice(), consequent: r.consequent, support: r.support, total: r.total, confidence: r.confidence, docIds: r.docIds.slice() })),
      implications: this.constraintImplications.slice(0, 16).map(r => ({ id: r.id, from: r.from, to: r.to, support: r.support, total: r.total, confidence: r.confidence, docIds: r.docIds.slice() })),
      bounds
    };
  }

  // Feature 29: causal hypothesis learning. Hypotheses come from observed
  // input->reply co-occurrence, ordered sequence evidence, and minimal-pair
  // contrasts where one input key changes. Correlation-only hypotheses stay
  // explicitly correlational (confidence <= 0.35); contrast evidence can raise
  // a hypothesis to possible-cause, still capped and never certain.
  _buildCausalHypotheses() {
    this.causalHypotheses = [];
    if (!this.features.causalHypothesisLearning) return;
    const docs = this.docs.slice(0, 512);
    const lex = d => {
      if (!d._causalLex) d._causalLex = [...new Set(this._constraintLexical(d.inputKeys))];
      return d._causalLex;
    };
    const rep = d => {
      if (!d._causalRep) d._causalRep = [...new Set(this._constraintLexical(d.replyKeys))];
      return d._causalRep;
    };
    const corr = new Map();
    const inputCount = new Map();
    for (const d of docs) {
      const I = lex(d), R = rep(d);
      for (const c of I) inputCount.set(c, (inputCount.get(c) || 0) + 1);
      for (const c of I) for (const e of R) {
        if (c === e) continue;
        const k = c + '||' + e;
        let h = corr.get(k);
        if (!h) { h = { cause: c, effect: e, support: 0, docIds: [] }; corr.set(k, h); }
        h.support++;
        if (h.docIds.length < 8) h.docIds.push(d.id);
      }
    }
    // Minimal input contrast pairs: same lexical length, exactly one varying
    // input position. A changed effect supports the changed-in key; an
    // unchanged effect counts against the varying keys as causes.
    const contrast = new Map();
    const touch = (key, kind, pairId) => {
      let c = contrast.get(key);
      if (!c) { c = { support: 0, against: 0, pairIdsSupport: [], pairIdsAgainst: [] }; contrast.set(key, c); }
      if (kind === 'support') {
        c.support++;
        if (c.pairIdsSupport.length < 6) c.pairIdsSupport.push(pairId);
      } else {
        c.against++;
        if (c.pairIdsAgainst.length < 6) c.pairIdsAgainst.push(pairId);
      }
    };
    for (let i = 0; i < docs.length; i++) {
      const A = lex(docs[i]);
      const rA = new Set(rep(docs[i]));
      for (let j = i + 1; j < docs.length; j++) {
        const B = lex(docs[j]);
        if (A.length !== B.length || !A.length) continue;
        const diff = [];
        for (let p = 0; p < A.length; p++) if (A[p] !== B[p]) diff.push(p);
        if (diff.length !== 1) continue;
        const p = diff[0], x = A[p], y = B[p];
        if (x === y) continue;
        const rB = new Set(rep(docs[j]));
        const pairId = docs[i].id + '>' + docs[j].id;
        const effects = new Set([...rA, ...rB]);
        for (const e of effects) {
          if (e === x || e === y) continue;
          const inA = rA.has(e), inB = rB.has(e);
          if (inA && !inB) touch(x + '||' + e, 'support', pairId);
          else if (!inA && inB) touch(y + '||' + e, 'support', pairId);
          else if (inA && inB) {
            touch(x + '||' + e, 'against', pairId);
            touch(y + '||' + e, 'against', pairId);
          }
        }
      }
    }
    // Observed ordered sequence evidence in a bounded suffix window: an input
    // key in an earlier record followed by a reply key in a later record.
    const seq = new Map();
    const seqDocs = docs.slice(-32);
    for (let i = 0; i < seqDocs.length; i++) {
      const I = lex(seqDocs[i]);
      for (let j = i + 1; j < seqDocs.length; j++) {
        const R = rep(seqDocs[j]);
        for (const c of I) for (const e of R) {
          if (c === e) continue;
          const k = c + '||' + e;
          seq.set(k, (seq.get(k) || 0) + 1);
        }
      }
    }
    const seqKeys = [...seq.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 64).map(([k]) => k);
    const keys = new Set([...corr.keys(), ...contrast.keys(), ...seqKeys]);
    const rank = { 'possible-cause': 3, correlation: 2, 'observed-sequence': 1, 'weakened-correlation': 0 };
    const out = [];
    for (const key of keys) {
      const [cause, effect] = key.split('||');
      if (!cause || !effect || cause === effect) continue;
      const co = corr.get(key);
      const ct = contrast.get(key) || { support: 0, against: 0, pairIdsSupport: [], pairIdsAgainst: [] };
      const seqCount = seq.get(key) || 0;
      const corrSupport = co?.support || 0;
      if (corrSupport < 2 && ct.support < 1 && ct.against < 1 && seqCount < 2) continue;
      const causeTotal = inputCount.get(cause) || 0;
      const corrRatio = causeTotal ? corrSupport / causeTotal : 0;
      let status, evidenceLevel, confidence;
      if (ct.support >= 1 && ct.support > ct.against) {
        status = 'possible-cause'; evidenceLevel = 'contrast-supported';
        confidence = Math.min(0.9, 0.4 + 0.2 * ct.support + 0.08 * Math.min(3, corrSupport) - 0.12 * ct.against);
      } else if (ct.against > ct.support && (corrSupport >= 1 || ct.against >= 1)) {
        status = 'weakened-correlation'; evidenceLevel = 'correlational';
        confidence = Math.min(0.3, 0.1 + 0.05 * corrSupport + 0.05 * Math.min(2, ct.against));
      } else if (corrSupport >= 2) {
        status = 'correlation'; evidenceLevel = 'correlational';
        confidence = Math.min(0.35, 0.2 + 0.05 * corrSupport);
      } else if (seqCount >= 2) {
        status = 'observed-sequence'; evidenceLevel = 'sequence-only';
        confidence = Math.min(0.4, 0.15 + 0.05 * Math.min(4, seqCount));
      } else if (corrSupport >= 1) {
        status = 'correlation'; evidenceLevel = 'correlational';
        confidence = Math.min(0.35, 0.15 + 0.05 * corrSupport);
      } else continue;
      const evidence = [];
      if (corrSupport >= 1) evidence.push('correlation');
      if (ct.support >= 1) evidence.push('contrast');
      if (ct.against >= 1) evidence.push('contrast-against');
      if (seqCount >= 2) evidence.push('sequence');
      out.push({
        cause, effect, status, evidenceLevel, confidence: +Math.max(0, confidence).toFixed(4),
        correlationSupport: corrSupport, causeTotal, correlationRatio: +corrRatio.toFixed(4),
        contrastSupport: ct.support, contrastAgainst: ct.against, sequenceCount: seqCount, evidence,
        docIds: (co?.docIds || []).slice(0, 8), contrastPairIdsSupport: ct.pairIdsSupport.slice(0, 6), contrastPairIdsAgainst: ct.pairIdsAgainst.slice(0, 6)
      });
    }
    out.sort((a, b) => rank[b.status] - rank[a.status] || b.confidence - a.confidence || b.contrastSupport - a.contrastSupport || b.correlationSupport - a.correlationSupport || a.cause.localeCompare(b.cause) || a.effect.localeCompare(b.effect));
    this.causalHypotheses = out.slice(0, 128).map((h, i) => ({ ...h, id: 'causal_' + i }));
  }

  causalProfile(inputKeys = []) {
    const bounds = { maxHypotheses: 128, maxDocs: 512, sequenceWindow: 32, causalGain: 0.35 };
    const off = { mode: 'off', active: false, reason: 'feature-off', hypothesisCount: 0, hypotheses: [], top: null, causeKey: null, effectKey: null, status: null, evidenceLevel: null, confidence: 0, applied: false, correlationOnly: false, contrastSupport: 0, contrastAgainst: 0, correlationSupport: 0, sequenceCount: 0, uncertainty: 'off', bounds };
    if (!this.features.causalHypothesisLearning) return off;
    const q = new Set(this._constraintLexical(inputKeys));
    const matched = this.causalHypotheses.filter(h => q.has(h.cause));
    const base = { ...off, mode: 'causal', hypothesisCount: this.causalHypotheses.length };
    if (!this.causalHypotheses.length) return { ...base, reason: 'no-learned-causal-hypotheses', uncertainty: 'none' };
    if (!matched.length) return { ...base, reason: 'no-matching-causal-hypotheses', uncertainty: 'none' };
    const rank = { 'possible-cause': 3, correlation: 2, 'observed-sequence': 1, 'weakened-correlation': 0 };
    matched.sort((a, b) => rank[b.status] - rank[a.status] || b.confidence - a.confidence || b.correlationSupport - a.correlationSupport || a.cause.localeCompare(b.cause));
    const top = matched[0];
    // A contrast-supported hypothesis drives selection only with at least three
    // supporting co-occurrence observations; thinner evidence stays reported
    // as possible-cause but does not reweight candidates.
    const applied = top.status === 'possible-cause' && top.contrastSupport > top.contrastAgainst && top.correlationSupport >= 3;
    let reason = 'no-causal-hypotheses';
    if (applied) reason = 'contrast-supported-causal-hypothesis';
    else if (top.status === 'possible-cause') reason = 'contrast-supported-below-selection-support';
    else if (top.status === 'correlation') reason = 'correlation-only-not-asserted';
    else if (top.status === 'observed-sequence') reason = 'sequence-only-not-causal';
    else if (top.status === 'weakened-correlation') reason = 'weakened-by-contrast';
    const hypotheses = matched.slice(0, 5);
    return {
      mode: 'causal', active: true, reason, hypothesisCount: this.causalHypotheses.length,
      hypotheses, top,
      causeKey: top.cause, effectKey: top.effect, status: top.status, evidenceLevel: top.evidenceLevel,
      confidence: top.confidence, applied, correlationOnly: top.status !== 'possible-cause',
      contrastSupport: top.contrastSupport, contrastAgainst: top.contrastAgainst,
      correlationSupport: top.correlationSupport, sequenceCount: top.sequenceCount,
      uncertainty: top.status === 'possible-cause' ? 'moderate' : 'high', bounds
    };
  }

  causalCandidate(inputKeys, candidateText, profile = null, { gain = 0.35 } = {}) {
    const base = { mode: 'causal', active: true, applied: false, matched: false, factor: 1, gain, hypothesisId: null, causeKey: null, effectKey: null, status: null, evidenceLevel: null, confidence: 0, correlationOnly: false, reason: null };
    if (!this.features.causalHypothesisLearning) return { ...base, mode: 'off', active: false, reason: 'feature-off' };
    const p = profile && profile.mode === 'causal' ? profile : this.causalProfile(inputKeys);
    if (!p.active) return { ...base, active: false, reason: p.reason || 'no-matching-causal-hypotheses' };
    const replySet = new Set(this._constraintLexical(this.keyList(String(candidateText ?? ''))));
    const matched = replySet.has(p.effectKey);
    const out = { ...base, active: true, applied: !!p.applied, matched, hypothesisId: p.top.id, causeKey: p.causeKey, effectKey: p.effectKey, status: p.status, evidenceLevel: p.evidenceLevel, confidence: p.confidence, correlationOnly: !!p.correlationOnly };
    if (!p.applied) return { ...out, factor: 1, reason: p.reason };
    if (matched) return { ...out, factor: +(1 + gain * p.confidence).toFixed(4), reason: 'matches-contrast-supported-effect' };
    return { ...out, factor: +Math.max(0.7, 1 - gain * 0.5 * p.confidence).toFixed(4), reason: 'lacks-contrast-supported-effect' };
  }

  causalSummary() {
    const bounds = { maxHypotheses: 128, maxDocs: 512, sequenceWindow: 32, causalGain: 0.35 };
    if (!this.features.causalHypothesisLearning) return { mode: 'off', active: false, hypothesisCount: 0, hypotheses: [], bounds };
    return {
      mode: 'causal', active: true, hypothesisCount: this.causalHypotheses.length,
      hypotheses: this.causalHypotheses.slice(0, 32).map(h => ({
        ...h, docIds: h.docIds.slice(), contrastPairIdsSupport: h.contrastPairIdsSupport.slice(), contrastPairIdsAgainst: h.contrastPairIdsAgainst.slice(), evidence: h.evidence.slice()
      })), bounds
    };
  }

  // Feature 30: outcome prediction. State signatures are reply delta keys
  // (reply keys not echoed from the input). Observed document order gives
  // learned state transitions; predictions are top learned successors with
  // explicit support, probability and uncertainty, or an honest abstention
  // when no transition was observed. No real-world outcome is claimed.
  _outcomeStateOfDoc(doc) {
    const inKeys = new Set(this._constraintLexical(doc.inputKeys));
    const repKeys = [...new Set(this._constraintLexical(doc.replyKeys))];
    if (!repKeys.length) return null;
    let keys = repKeys.filter(k => !inKeys.has(k));
    if (!keys.length) keys = repKeys;
    return { stateKey: keys.join('+'), stateKeys: keys };
  }

  _buildOutcomes() {
    this.outcomeTransitions = [];
    this.outcomeStates = [];
    this.outcomeBaseline = null;
    this.outcomeDocCount = 0;
    if (!this.features.outcomePrediction) return;
    const docs = this.docs.slice(-128);
    this.outcomeDocCount = docs.length;
    const seq = [];
    const stateCounts = new Map();
    for (const doc of docs) {
      const st = this._outcomeStateOfDoc(doc);
      if (!st || !st.stateKey) continue;
      seq.push({ doc, stateKey: st.stateKey, stateKeys: st.stateKeys });
      stateCounts.set(st.stateKey, (stateCounts.get(st.stateKey) || 0) + 1);
    }
    const transMap = new Map();
    for (let i = 1; i < seq.length; i++) {
      const prev = seq[i - 1], cur = seq[i];
      const key = prev.stateKey + '->' + cur.stateKey;
      let t = transMap.get(key);
      if (!t) {
        t = { from: prev.stateKey, to: cur.stateKey, count: 0, docIds: [], nextInputs: [], lastSeen: i };
        transMap.set(key, t);
      }
      t.count++;
      t.lastSeen = i;
      const pairId = prev.doc.id + '>' + cur.doc.id;
      if (t.docIds.length < 8 && !t.docIds.includes(pairId)) t.docIds.push(pairId);
      if (t.nextInputs.length < 8) t.nextInputs.push({ docId: cur.doc.id, keys: [...new Set(this._constraintLexical(cur.doc.inputKeys))] });
    }
    const targetCounts = new Map();
    for (const t of transMap.values()) targetCounts.set(t.to, (targetCounts.get(t.to) || 0) + t.count);
    const sortedTargets = [...targetCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    this.outcomeBaseline = sortedTargets.length ? { frequencyStateKey: sortedTargets[0][0], frequencyCount: sortedTargets[0][1], totalTransitions: [...transMap.values()].reduce((n, t) => n + t.count, 0), recencyStrategy: 'previous-state' } : null;
    const transitions = [...transMap.values()].map(t => {
      let shared = t.nextInputs.length ? t.nextInputs[0].keys.slice() : [];
      for (const n of t.nextInputs.slice(1)) shared = shared.filter(k => n.keys.includes(k));
      return {
        from: t.from, to: t.to, count: t.count, lastSeen: t.lastSeen,
        docIds: t.docIds.slice(), nextInputs: t.nextInputs.map(n => ({ docId: n.docId, keys: n.keys.slice() })),
        sharedNextTurnKeys: shared.slice(0, 8), nextTurnDocIds: t.nextInputs.map(n => n.docId).slice(0, 8)
      };
    }).sort((a, b) => b.count - a.count || b.lastSeen - a.lastSeen || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
    this.outcomeTransitions = transitions.slice(0, 128).map((t, i) => ({ ...t, id: 'outcome_' + i }));
    this.outcomeStates = [...stateCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 64).map(([stateKey, count]) => ({ stateKey, stateKeys: stateKey.split('+'), count }));
  }

  outcomeProfileForKey(stateKey = '') {
    const bounds = { maxDocs: 128, maxStates: 64, maxTransitions: 128, minConfidence: 0.45 };
    const off = { mode: 'off', active: false, predicted: false, abstain: true, status: 'off', reason: 'feature-off', source: 'state-key', stateKey: null, stateKeys: [], nextStateKey: null, nextStateKeys: [], nextStateText: null, nextTurnKeys: [], nextTurnHint: null, probability: 0, confidence: 0, support: 0, total: 0, uncertainty: 'off', uncertain: true, alternatives: [], entropy: 0, docIds: [], evidenceBased: false, realWorldClaim: false, note: 'Outcome prediction is off.', bounds };
    if (!this.features.outcomePrediction) return off;
    const key = String(Array.isArray(stateKey) ? stateKey.join('+') : (stateKey ?? '')).trim();
    if (!key) return { ...off, mode: 'outcomes', reason: 'no-state-keys', note: 'No learned state signature was available; abstaining from an outcome prediction.', stateKey: null, stateKeys: [], uncertainty: 'unknown' };
    const succ = this.outcomeTransitions.filter(t => t.from === key).sort((a, b) => b.count - a.count || b.lastSeen - a.lastSeen || a.to.localeCompare(b.to));
    const stateKeys = key.split('+').filter(Boolean);
    if (!succ.length) {
      return { ...off, mode: 'outcomes', active: true, reason: 'no-learned-transition', status: 'no-evidence', stateKey: key, stateKeys, uncertainty: 'unknown', note: 'No learned transition for this state; abstaining from an outcome prediction.', bounds };
    }
    const total = succ.reduce((n, t) => n + t.count, 0);
    const confOf = (t) => +Math.min(0.9, ((t.count + 1) / (total + 2)) * (1 - 1 / (total + 2))).toFixed(4);
    const alternatives = succ.slice(0, 3).map(t => ({
      stateKey: t.to, stateKeys: t.to.split('+'), probability: +(t.count / total).toFixed(4),
      confidence: confOf(t), count: t.count, total, sharedNextTurnKeys: t.sharedNextTurnKeys.slice(), docIds: t.docIds.slice(0, 6)
    }));
    const top = succ[0];
    const probability = top.count / total;
    const confidence = confOf(top);
    const uncertain = confidence < 0.6 || total < 2 || (succ.length > 1 && probability < 0.8);
    const uncertainty = (total < 2 || confidence < bounds.minConfidence) ? 'high' : (confidence < 0.7 || uncertain ? 'moderate' : 'low');
    const nonZero = succ.filter(t => t.count > 0);
    const entropy = +(-nonZero.reduce((n, t) => { const p = t.count / total; return n + p * Math.log2(p); }, 0)).toFixed(4);
    const nextKeys = top.to.split('+');
    return {
      mode: 'outcomes', active: true, predicted: true, abstain: false,
      status: total < 2 ? 'weak-transition' : 'learned-transition',
      reason: total < 2 ? 'single-observed-transition' : 'learned-transition-pattern',
      source: 'state-key', stateKey: key, stateKeys, nextStateKey: top.to, nextStateKeys: nextKeys, nextStateText: nextKeys.join(' '),
      nextTurnKeys: top.sharedNextTurnKeys.slice(), nextTurnHint: top.sharedNextTurnKeys.length ? top.sharedNextTurnKeys.join(' ') : null,
      probability: +probability.toFixed(4), confidence, support: top.count, total,
      uncertainty, uncertain, alternatives, entropy, docIds: top.docIds.slice(0, 8),
      evidenceBased: true, realWorldClaim: false,
      note: 'Prediction from learned transition counts only; not a claim about real-world outcomes.', bounds
    };
  }

  outcomeProfile(inputText = '', replyText = '') {
    const bounds = { maxDocs: 128, maxStates: 64, maxTransitions: 128, minConfidence: 0.45 };
    if (!this.features.outcomePrediction) return { ...this.outcomeProfileForKey(''), mode: 'off', source: replyText ? 'reply' : 'input', bounds };
    let stateKeys = null, source = 'reply';
    if (String(replyText ?? '').trim()) {
      const inKeys = new Set(this._constraintLexical(this.keyList(String(inputText ?? ''))));
      const repKeys = [...new Set(this._constraintLexical(this.keyList(String(replyText))))];
      let delta = repKeys.filter(k => !inKeys.has(k));
      if (!delta.length) delta = repKeys;
      stateKeys = delta;
    } else if (String(inputText ?? '').trim()) {
      source = 'learned-input';
      const q = this._constraintLexical(this.keyList(String(inputText))).join(' ');
      const docs = this.docs.slice(-128);
      let found = null;
      for (let i = docs.length - 1; i >= 0; i--) {
        const d = docs[i];
        if (this._constraintLexical(d.inputKeys).join(' ') !== q) continue;
        const st = this._outcomeStateOfDoc(d);
        if (st && st.stateKey) { found = st; break; }
      }
      if (!found) {
        const offKey = this.outcomeProfileForKey('');
        return { ...offKey, mode: 'outcomes', active: true, source, reason: 'no-learned-state-for-input', status: 'no-evidence', uncertainty: 'unknown', note: 'No learned state for this input; abstaining from an outcome prediction.', bounds };
      }
      stateKeys = found.stateKeys;
    }
    if (!stateKeys || !stateKeys.length) {
      const noKey = this.outcomeProfileForKey('');
      return { ...noKey, mode: 'outcomes', active: true, source, reason: 'no-state-keys', status: 'no-evidence', uncertainty: 'unknown', note: 'No learned state signature was available; abstaining from an outcome prediction.', bounds };
    }
    const prof = this.outcomeProfileForKey(stateKeys.join('+'));
    return { ...prof, source, stateKeys: stateKeys.slice(), stateKey: stateKeys.join('+'), bounds };
  }

  outcomeEvaluate(heldOut = []) {
    const bounds = { maxDocs: 128, maxStates: 64, maxTransitions: 128, minConfidence: 0.45 };
    const emptyMetric = { correct: 0, errors: 0, abstentions: 0, total: 0, accuracy: 0, errorRate: 1 };
    if (!this.features.outcomePrediction) return { mode: 'off', active: false, reason: 'feature-off', totalPairs: 0, summary: { model: emptyMetric, frequency: { ...emptyMetric }, recency: { ...emptyMetric } }, model: emptyMetric, frequency: { ...emptyMetric }, recency: { ...emptyMetric }, items: [], errors: [], errorCount: 0, bounds };
    const norm = x => String(Array.isArray(x) ? x.join('+') : (x ?? '')).trim();
    const pairs = [];
    for (const item of Array.isArray(heldOut) ? heldOut : []) {
      if (Array.isArray(item)) {
        for (let i = 1; i < item.length; i++) pairs.push({ from: norm(item[i - 1]), to: norm(item[i]) });
      } else if (item && typeof item === 'object') {
        pairs.push({ from: norm(item.from ?? item.fromStateKey), to: norm(item.to ?? item.toStateKey ?? item.nextStateKey) });
      }
    }
    const freqKey = this.outcomeBaseline?.frequencyStateKey || null;
    const items = [];
    const metric = (key) => { const c = items.filter(it => it[key].correct).length; const errors = items.length - c; return { correct: c, errors, abstentions: items.filter(it => it[key].abstained).length, total: items.length, accuracy: items.length ? +(c / items.length).toFixed(4) : 0, errorRate: items.length ? +(errors / items.length).toFixed(4) : 1 }; };
    for (const pair of pairs) {
      const prof = this.outcomeProfileForKey(pair.from);
      const modelPred = prof.predicted ? prof.nextStateKey : null;
      const freqPred = freqKey;
      const recPred = pair.from;
      items.push({
        fromStateKey: pair.from, truthStateKey: pair.to,
        model: { predictedStateKey: modelPred, correct: modelPred === pair.to, abstained: !prof.predicted, confidence: prof.confidence, uncertainty: prof.uncertainty, status: prof.status, reason: prof.reason },
        frequency: { predictedStateKey: freqPred, correct: freqPred === pair.to, abstained: !freqPred },
        recency: { predictedStateKey: recPred, correct: recPred === pair.to, abstained: false }
      });
    }
    const model = metric('model'), frequency = metric('frequency'), recency = metric('recency');
    const errors = items.filter(it => !it.model.correct).map(it => ({ index: items.indexOf(it), fromStateKey: it.fromStateKey, truthStateKey: it.truthStateKey, predictedStateKey: it.model.predictedStateKey, abstained: it.model.abstained }));
    return {
      mode: 'outcomes', active: true, reason: 'held-out-transition-evaluation', totalPairs: items.length,
      summary: { model, frequency, recency },
      model: { ...model, accuracy: model.accuracy }, frequency: { ...frequency, accuracy: frequency.accuracy }, recency: { ...recency, accuracy: recency.accuracy },
      baselineFrequencyStateKey: freqKey, items, errors, errorCount: errors.length, bounds,
      note: 'Top-1 accuracy on held-out state pairs; no real-world outcome is claimed.'
    };
  }

  outcomeSummary() {
    const bounds = { maxDocs: 128, maxStates: 64, maxTransitions: 128, minConfidence: 0.45 };
    if (!this.features.outcomePrediction) return { mode: 'off', active: false, docCount: 0, stateCount: 0, transitionCount: 0, totalTransitions: 0, states: [], transitions: [], baseline: null, bounds };
    return {
      mode: 'outcomes', active: true, docCount: this.outcomeDocCount,
      stateCount: this.outcomeStates.length, transitionCount: this.outcomeTransitions.length,
      totalTransitions: this.outcomeTransitions.reduce((n, t) => n + t.count, 0),
      states: this.outcomeStates.slice(0, 16).map(s => ({ stateKey: s.stateKey, stateKeys: s.stateKeys.slice(), count: s.count })),
      transitions: this.outcomeTransitions.slice(0, 32).map(t => ({
        id: t.id, from: t.from, to: t.to, count: t.count, docIds: t.docIds.slice(),
        sharedNextTurnKeys: t.sharedNextTurnKeys.slice(), nextTurnDocIds: t.nextTurnDocIds.slice()
      })),
      baseline: this.outcomeBaseline ? { ...this.outcomeBaseline } : null, bounds,
      note: 'Learned-transition predictions only; not claims about real-world outcomes.'
    };
  }

  sourceSummary() {
    if (!this.features.sourceReliability) return { mode: 'off', sources: [], neutral: 0.65, recordCount: 0 };
    return {
      mode: 'history', neutral: 0.65,
      recordCount: this.sourceOfRecord.size,
      sources: [...this.sources.values()]
        .sort((a, b) => b.reliability - a.reliability || a.source.localeCompare(b.source))
        .map(s => ({
          source: s.source, confirmations: s.confirmations, errors: s.errors,
          reliability: +s.reliability.toFixed(4), uncertainty: +s.uncertainty.toFixed(4),
          experiences: s.experiences.slice(0, 8),
          correctedExperiences: s.correctedExperiences.slice(0, 8),
          withdrawnExperiences: s.withdrawnExperiences.slice(0, 8)
        }))
    };
  }

  // Weighted estimate for the sources that support a candidate. Missing
  // citations or unknown sources produce a neutral factor of exactly 1.
  sourceWeightFor(experienceIds = [], { gain = 0.8, neutral = 0.65, min = 0.55, max = 1.3 } = {}, candidateText = null) {
    if (!this.features.sourceReliability) return { factor: 1, reliability: neutral, sources: [] };
    // A stored reply credits the source(s) that actually taught that reply;
    // composed candidates with no stored exact reply credit their cited docs.
    let cited = (experienceIds || []).filter(id => this.sourceOfRecord.has(id));
    if (candidateText != null) {
      const replyKey = this.keyList(candidateText).join(' ');
      const exact = this.docs
        .filter(d => this.keyList(d.rec.reply).join(' ') === replyKey)
        .map(d => d.id)
        .filter(id => this.sourceOfRecord.has(id));
      if (exact.length) cited = exact;
    }
    const ids = cited;
    if (!ids.length) return { factor: 1, reliability: neutral, sources: [] };
    const labels = [];
    let total = 0;
    for (const id of ids) {
      const label = this.sourceOfRecord.get(id);
      const s = this.sources.get(label);
      if (!s) continue;
      labels.push(label);
      total += s.reliability;
    }
    if (!labels.length) return { factor: 1, reliability: neutral, sources: [] };
    const reliability = total / labels.length;
    // Conservative calibration: confirmation history raises the reliability
    // estimate, but only below-neutral reliability discounts a candidate.
    // Sources without observed errors stay weight 1, so unobserved history does
    // not inflate composed replies relative to uncited ones.
    const factor = reliability < neutral
      ? Math.max(min, Math.min(max, 1 + gain * (reliability - neutral)))
      : 1;
    return { factor: +factor.toFixed(4), reliability: +reliability.toFixed(4), sources: [...new Set(labels)], citedIds: ids.slice(0, 12) };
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
    this._indexEpisodeDoc(doc);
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
        // Bounded document provenance per co-occurrence edge; used to discount
        // shared observations when aggregating multi-hop paths.
        let edgeRow = this._conceptEdgeDocs.get(allKeys[i]);
        if (!edgeRow) { edgeRow = new Map(); this._conceptEdgeDocs.set(allKeys[i], edgeRow); }
        let edgeDocs = edgeRow.get(allKeys[j]);
        if (!edgeDocs) { edgeDocs = new Set(); edgeRow.set(allKeys[j], edgeDocs); }
        if (edgeDocs.size < 32) edgeDocs.add(rec.id);
      }
    }
    this._conceptsDirty = true;
    this._sensesDirty = true;
    this._abstractionsDirty = true;
    this._relationsDirty = true;
    this._phrasesDirty = true;
    this._rolesDirty = true;
    this._agreementDirty = true;
    this._analogiesDirty = true;
    this._contradictionsDirty = true;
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
      paths = top.map(h => ({
        from: h.path[0], to: h.key, path: h.path, hop: h.hop, weight: +h.weight.toFixed(3),
        docIds: (h.docIds || []).slice(0, 6), independentGroups: h.independentGroups ?? 1,
        bestSingle: h.bestSingle ?? null, sharedDocDiscount: h.sharedDocDiscount ?? null
      }));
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
