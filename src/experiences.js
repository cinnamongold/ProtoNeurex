// Authoritative experience store.
// Holds taught examples, corrections (original reply + revision lineage),
// contextual restrictions and guidance records. Guidance is parsed out before
// storage and never becomes dialogue or a retrievable reply.

import { parseGuidance, guidanceText } from './guidance.js';
import { analyzeCorrection } from './differential.js';
import { extractFactFromPair, FACT_RELATIONS } from './facts.js';

const EXPERIENCE_SCHEMA = 1;
const EXPERIENCE_LIMIT = 4096;

function normalizeKey(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

export class ExperienceStore {
  constructor() {
    this.records = new Map();
    this.order = [];
    this.nextId = 1;
  }

  _id() {
    return 'exp_' + (this.nextId++);
  }

  get size() { return this.order.length; }

  all() { return this.order.map(id => this.records.get(id)); }

  get(id) { return this.records.get(id) || null; }

  _push(rec) {
    this.records.set(rec.id, rec);
    this.order.push(rec.id);
    return rec;
  }

  // Teach a new example. Guidance lines are parsed out before storage.
  // A guidance-only submission creates no dialogue target.
  teach({ input, replyText, context = '', source = 'teach', now = new Date().toISOString(), negativePolarity = true, transitiveComparison = true, categoryInference = true, quantityReasoning = true, percentReasoning = true, quantifierReasoning = true, estimateReasoning = true, timeFacts = true }) {
    const parsed = parseGuidance(replyText);
    if (parsed.guidanceOnly) return { ok: false, reason: 'guidance-only', guidance: parsed.guidance };
    const dialogue = parsed.dialogue.trim();
    if (!dialogue) return { ok: false, reason: 'empty-dialogue' };
    const key = normalizeKey(input);
    if (!key) return { ok: false, reason: 'empty-input' };
    const existing = this.all().find(r => r.kind !== 'equivalence' && !r.withdrawn &&
      normalizeKey(r.input) === key && normalizeKey(r.reply) === normalizeKey(dialogue) &&
      normalizeKey(r.context?.after || '') === normalizeKey(context) && sameGuidance(r.guidance, parsed.guidance));
    if (existing) {
      existing.support = Math.min(10000, existing.support + 1);
      existing.confirmations.push(now);
      existing.provenance.updatedAt = now;
      return { ok: true, record: existing, deduped: true };
    }
    if (this.size >= EXPERIENCE_LIMIT) return { ok: false, reason: 'storage-full' };
    const fact = extractFactFromPair(input, dialogue, { negativePolarity, transitiveComparison, categoryInference, quantityReasoning, percentReasoning, quantifierReasoning, estimateReasoning, timeFacts });
    const rec = {
      id: this._id(),
      kind: source === 'seed' ? 'taught' : 'taught',
      input: String(input),
      reply: dialogue,
      originalReply: dialogue,
      ...(fact ? { fact } : {}),
      guidance: parsed.guidance,
      guidanceSource: guidanceText(parsed.guidance),
      context: { after: String(context || '') },
      revisions: [{ at: now, reply: dialogue, guidance: parsed.guidance, reason: 'taught' }],
      corrections: [],
      provenance: { origin: source, createdAt: now, updatedAt: now },
      support: 1,
      confirmations: [now]
    };
    this._push(rec);
    return { ok: true, record: rec, deduped: false };
  }

  // Record a learned equivalence (from "a = b").
  addEquivalence(a, b, now = new Date().toISOString()) {
    const A = normalizeKey(a), B = normalizeKey(b);
    if (!A || !B || A === B) return null;
    const existing = this.all().find(r => r.kind === 'equivalence' &&
      ((r.a === A && r.b === B) || (r.a === B && r.b === A)));
    if (existing) { existing.support = Math.min(10000, existing.support + 1); return existing; }
    const rec = {
      id: this._id(), kind: 'equivalence', a: A, b: B, input: A, reply: B, originalReply: B,
      guidance: [], context: { after: '' }, revisions: [],
      provenance: { origin: 'equivalence', createdAt: now, updatedAt: now },
      support: 1, confirmations: [now]
    };
    return this._push(rec);
  }

  // Correct a displayed answer. Keeps the original reply and revision lineage.
  // An already-corrected displayed answer updated again does not add support.
  // Each real text change stores a differential analysis (spans with context)
  // so the language model can learn transferable edits and their scope.
  correct({ experienceId = null, input, displayedReply, correctionText, context = '', scopeAfter = false, prevText = '', tokenize = null, now = new Date().toISOString(), negativePolarity = true, transitiveComparison = true, categoryInference = true, quantityReasoning = true, percentReasoning = true, quantifierReasoning = true, estimateReasoning = true, timeFacts = true }) {
    const parsed = parseGuidance(correctionText);
    if (parsed.guidanceOnly) return { ok: false, reason: 'guidance-only', guidance: parsed.guidance };
    const dialogue = parsed.dialogue.trim();
    if (!dialogue) return { ok: false, reason: 'empty-dialogue' };
    let rec = experienceId ? this.get(experienceId) : null;
    if (!rec) {
      const key = normalizeKey(input);
      rec = this.all().find(r => r.kind !== 'equivalence' && !r.withdrawn && normalizeKey(r.input) === key &&
        normalizeKey(r.reply) === normalizeKey(displayedReply) &&
        !r.context?.after) || null;
    }
    if (!rec) {
      const ctxAfter = scopeAfter ? String(context || '') : '';
      const analysis = analyzeCorrection(String(displayedReply || ''), dialogue, {
        input: String(input || ''), context: ctxAfter, prevText, tokenize
      });
      analysis.at = now;
      const createdFact = extractFactFromPair(String(input || ''), dialogue, { negativePolarity, transitiveComparison, categoryInference, quantityReasoning, percentReasoning, quantifierReasoning, estimateReasoning, timeFacts });
      rec = {
        id: this._id(),
        kind: 'corrected',
        input: String(input || ''),
        reply: dialogue,
        originalReply: String(displayedReply || ''),
        ...(createdFact ? { fact: createdFact } : {}),
        guidance: parsed.guidance,
        guidanceSource: guidanceText(parsed.guidance),
        context: { after: ctxAfter },
        revisions: [{
          at: now, reply: String(displayedReply || ''), guidance: [],
          reason: 'original-displayed'
        }, { at: now, reply: dialogue, guidance: parsed.guidance, reason: 'correction' }],
        corrections: analysis.changed ? [{ at: now, revisionIndex: 1, analysis }] : [],
        provenance: { origin: 'correction', createdAt: now, updatedAt: now },
        support: 1,
        confirmations: [now]
      };
      if (this.size >= EXPERIENCE_LIMIT) return { ok: false, reason: 'storage-full' };
      this._push(rec);
      return { ok: true, record: rec, created: true, changed: true, analysis };
    }
    const last = rec.revisions[rec.revisions.length - 1];
    const changed = normalizeKey(rec.reply) !== normalizeKey(dialogue) ||
      !sameGuidance(rec.guidance, parsed.guidance) ||
      (scopeAfter && normalizeKey(rec.context?.after || '') !== normalizeKey(context));
    if (!changed) return { ok: true, record: rec, created: false, changed: false };
    const prevReply = rec.reply;
    const nextContext = scopeAfter ? String(context || '') : (rec.context?.after || '');
    const analysis = analyzeCorrection(prevReply, dialogue, {
      input: String(rec.input || input || ''), context: nextContext, prevText, tokenize
    });
    const revisionIndex = rec.revisions.length;
    rec.revisions.push({ at: now, reply: dialogue, guidance: parsed.guidance, reason: 'correction' });
    if (!Array.isArray(rec.corrections)) rec.corrections = [];
    if (analysis.changed) {
      analysis.at = now;
      rec.corrections.push({ at: now, revisionIndex, analysis });
      if (rec.corrections.length > 32) rec.corrections.shift();
    }
    rec.reply = dialogue;
    rec.guidance = parsed.guidance;
    rec.guidanceSource = guidanceText(parsed.guidance);
    const nextFact = extractFactFromPair(rec.input, dialogue, { negativePolarity, transitiveComparison, categoryInference, quantityReasoning, percentReasoning, quantifierReasoning, estimateReasoning });
    if (nextFact) rec.fact = nextFact; else delete rec.fact;
    if (scopeAfter) rec.context = { after: String(context || '') };
    rec.provenance.updatedAt = now;
    // Support counts independent confirmations of the example, not edits.
    return { ok: true, record: rec, created: false, changed: true, analysis };
  }

  // Withdraw an experience from current evidence while keeping its record and
  // revision lineage for belief audit. Withdrawn records no longer teach or
  // generate replies; a later correction rebuilds derived state from active
  // records only.
  withdraw(experienceId, { reason = 'withdrawn', now = new Date().toISOString() } = {}) {
    const rec = this.get(experienceId);
    if (!rec) return { ok: false, reason: 'missing' };
    if (rec.kind === 'equivalence') return { ok: false, reason: 'not-withdrawable' };
    if (rec.withdrawn) return { ok: true, changed: false, record: rec };
    rec.withdrawn = true;
    rec.withdrawnAt = now;
    rec.withdrawnReason = String(reason || 'withdrawn');
    rec.provenance.updatedAt = now;
    return { ok: true, changed: true, record: rec };
  }

  // Apply a guidance-only change to an existing experience (no new dialogue).
  attachGuidance(experienceId, guidanceTextRaw, now = new Date().toISOString()) {
    const rec = this.get(experienceId);
    if (!rec) return { ok: false, reason: 'missing' };
    const parsed = parseGuidance(guidanceTextRaw);
    rec.guidance = parsed.guidance;
    rec.guidanceSource = guidanceText(parsed.guidance);
    rec.provenance.updatedAt = now;
    const last = rec.revisions[rec.revisions.length - 1];
    if (last) { last.guidance = parsed.guidance; last.at = now; }
    return { ok: true, record: rec };
  }

  snapshot() {
    return {
      schema: EXPERIENCE_SCHEMA,
      nextId: this.nextId,
      order: this.order.slice(),
      records: this.order.map(id => JSON.parse(JSON.stringify(this.records.get(id))))
    };
  }

  static validate(raw) {
    if (!raw || raw.schema !== EXPERIENCE_SCHEMA) return false;
    if (!Array.isArray(raw.order) || !Array.isArray(raw.records)) return false;
    if (!Number.isInteger(raw.nextId) || raw.nextId < 1) return false;
    if (raw.order.length !== raw.records.length || raw.order.length > EXPERIENCE_LIMIT) return false;
    const ids = new Set();
    for (const r of raw.records) {
      if (!r || typeof r.id !== 'string' || ids.has(r.id)) return false;
      ids.add(r.id);
      if (!['taught', 'corrected', 'equivalence'].includes(r.kind)) return false;
      if (typeof r.input !== 'string' || typeof r.reply !== 'string' || typeof r.originalReply !== 'string') return false;
      if (!Array.isArray(r.revisions) || !Array.isArray(r.guidance)) return false;
      if (r.corrections !== undefined) {
        if (!Array.isArray(r.corrections) || r.corrections.length > 32) return false;
        if (r.corrections.some(c => !c || typeof c !== 'object' ||
          (c.analysis !== undefined && (typeof c.analysis !== 'object' || !Array.isArray(c.analysis.spans))))) return false;
      }
      if (!Array.isArray(r.confirmations) || typeof r.support !== 'number') return false;
      if (!r.context || typeof r.context.after !== 'string') return false;
      if (r.withdrawn !== undefined && typeof r.withdrawn !== 'boolean') return false;
      if (r.withdrawnAt !== undefined && typeof r.withdrawnAt !== 'string') return false;
      if (r.withdrawnReason !== undefined && typeof r.withdrawnReason !== 'string') return false;
      if (r.fact !== undefined) {
        const f = r.fact;
        if (!f || typeof f !== 'object' || Array.isArray(f) ||
          typeof f.subject !== 'string' || !f.subject || typeof f.relation !== 'string' || !FACT_RELATIONS.includes(f.relation) ||
          typeof f.object !== 'string' || !f.object || typeof f.wording !== 'string' || !f.wording ||
          !['statement', 'question'].includes(f.kind) ||
          (f.polarity !== undefined && !['positive', 'negative'].includes(f.polarity)) ||
          (f.relation === 'comparison' && (typeof f.scale !== 'string' || !f.scale || !['more', 'less'].includes(f.direction) ||
            (f.altScales !== undefined && (!Array.isArray(f.altScales) || f.altScales.some(s => typeof s !== 'string' || !s))))) ||
          (f.relation === 'category' && f.objectKey !== undefined && (typeof f.objectKey !== 'string' || !f.objectKey)) ||
          (f.relation === 'category-property' && (typeof (f.property || f.object) !== 'string' || !(f.property || f.object) ||
            (f.form !== undefined && !['can', 'have'].includes(f.form)) ||
            (f.polarity !== undefined && !['positive', 'negative'].includes(f.polarity)))) ||
          (f.relation === 'estimate' &&
            (!['about', 'lower', 'upper'].includes(f.estimateMarker) ||
             typeof f.estimateWord !== 'string' || !f.estimateWord ||
             typeof f.estimateAmount !== 'string' || !/^\d+(?:\.\d+)?$/.test(f.estimateAmount) ||
             !['mass', 'length', 'volume', 'count', 'duration', 'number'].includes(f.estimateFamily) ||
             (f.estimateUnit !== null && f.estimateUnit !== undefined && typeof f.estimateUnit !== 'string') ||
             (f.estimateUnitLabel !== null && f.estimateUnitLabel !== undefined && typeof f.estimateUnitLabel !== 'string') ||
             (f.estimateItemKey !== null && f.estimateItemKey !== undefined && typeof f.estimateItemKey !== 'string') ||
             (f.estimateItemLabel !== null && f.estimateItemLabel !== undefined && typeof f.estimateItemLabel !== 'string') ||
             (f.estimateEventKey !== null && f.estimateEventKey !== undefined && typeof f.estimateEventKey !== 'string'))) ||
          (f.relation === 'quantifier' &&
            (!['all', 'most', 'some', 'no', 'not-all'].includes(f.quantifier) ||
             typeof f.quantifierWord !== 'string' || !f.quantifierWord ||
             !['are', 'can', 'have', 'verb'].includes(f.quantifierForm) ||
             typeof f.quantifierPredicateKey !== 'string' || !f.quantifierPredicateKey ||
             (f.quantifierVerb !== null && f.quantifierVerb !== undefined && typeof f.quantifierVerb !== 'string') ||
             (f.quantifierObjectKey !== undefined && typeof f.quantifierObjectKey !== 'string') ||
             (f.quantifierObject !== undefined && typeof f.quantifierObject !== 'string'))) ||
          ((f.relation === 'percent-base' || f.relation === 'percent-link' || f.relation === 'percent-change') &&
            (typeof f.percentValue !== 'string' || !f.percentValue ||
             (f.percentDirection !== undefined && !['more', 'less', 'up', 'down'].includes(f.percentDirection)) ||
             (f.percentKey !== undefined && typeof f.percentKey !== 'string') ||
             (f.percentUnit !== undefined && f.percentUnit !== null && typeof f.percentUnit !== 'string'))) ||
          (f.relation === 'quantity' && f.quantityFamily !== undefined && (
            !['mass', 'length', 'volume', 'count'].includes(f.quantityFamily) ||
            typeof f.quantityKnown !== 'boolean' ||
            (f.quantityValue !== null && typeof f.quantityValue !== 'string') ||
            (f.quantityUnit !== null && typeof f.quantityUnit !== 'string') ||
            (f.quantityUnitLabel !== null && typeof f.quantityUnitLabel !== 'string') ||
            (f.quantityItem !== null && f.quantityItem !== undefined && typeof f.quantityItem !== 'string') ||
            (f.quantityExp !== null && f.quantityExp !== undefined && !Number.isInteger(f.quantityExp))))) return false;
      }
    }
    return raw.order.every(id => ids.has(id));
  }

  static from(raw) {
    if (!ExperienceStore.validate(raw)) throw new Error('Invalid experience store');
    const store = new ExperienceStore();
    store.nextId = raw.nextId;
    store.order = raw.order.slice();
    store.records = new Map();
    for (const rec of raw.records) {
      const copy = JSON.parse(JSON.stringify(rec));
      if (!Array.isArray(copy.corrections)) copy.corrections = [];
      copy.corrections = copy.corrections.slice(-32);
      if (copy.kind !== 'equivalence' && copy.fact === undefined) {
        const fact = extractFactFromPair(copy.input, copy.reply);
        if (fact) copy.fact = fact;
      }
      store.records.set(rec.id, copy);
    }
    return store;
  }
}

function sameGuidance(a, b) {
  const x = (a || []).map(g => g.text);
  const y = (b || []).map(g => g.text);
  return x.length === y.length && x.every((t, i) => t === y[i]);
}
