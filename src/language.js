// Derived learned-language state. Everything here is rebuilt from the
// authoritative experience store plus the tokenizer, so corrections never
// double-count and no second copy of user knowledge exists.

import { BOS_ID, EOS_ID, UNK_ID } from './tokenizer.js';
import { extractRewriteRules, alignmentTokens } from './differential.js';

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
    this._buildEditRules(records);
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
