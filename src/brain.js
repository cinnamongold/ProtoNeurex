// Brain orchestrator: single entry point for learning, correction, generation,
// deterministic commands and snapshots. Each kind of learned state has one
// owner: Tokenizer (vocabulary), ExperienceStore (experiences, revisions,
// guidance), NeuralNetwork+readout (synapses, activity, readout weights),
// LanguageModel (derived structure, always rebuilt from the store).

import { Tokenizer, UNK_ID } from './tokenizer.js';
import { ExperienceStore } from './experiences.js';
import { LanguageModel } from './language.js';
import { NeuralNetwork } from './neural.js';
import { buildCandidates, GENERATOR_DEFAULTS, signature } from './generator.js';
import { guidanceText } from './guidance.js';
import { parseGuidance } from './guidance.js';
import {
  SAVE_FORMAT, SAVE_VERSION, DEFAULT_SETTINGS, migrateSave, validateSave,
  developmentScore, exportBackup
} from './persistence.js';
import { freshSeed } from './prng.js';
import { FEATURE_KEYS, normalizeFeatureFlags } from './features.js';

const MAX_CHAT = 150;
const MAX_RECENT = 12;

// Explicit arithmetic command. Pure numeric evaluator; no word knowledge.
export function evaluateArithmetic(raw) {
  let s = String(raw ?? '').trim();
  s = s.replace(/^(?:calc|compute)\s*:\s*/i, '').replace(/\s*=\s*$/, '').replace(/\?+\s*$/, '').trim();
  if (!s || !/^[\d\s+\-*/^%().]+$/.test(s)) return null;
  if (!/\d/.test(s) || !/[+\-*/^%]/.test(s)) return null;
  let pos = 0;
  const peek = () => s[pos];
  const skip = () => { while (pos < s.length && /\s/.test(s[pos])) pos++; };
  const parseExpr = () => {
    let v = parseTerm();
    for (;;) {
      skip();
      if (peek() === '+') { pos++; v += parseTerm(); }
      else if (peek() === '-') { pos++; v -= parseTerm(); }
      else return v;
    }
  };
  const parseTerm = () => {
    let v = parsePower();
    for (;;) {
      skip();
      if (peek() === '*') { pos++; v *= parsePower(); }
      else if (peek() === '/') {
        pos++; const d = parsePower();
        if (d === 0) throw new Error('division by zero');
        v /= d;
      } else if (peek() === '%') {
        pos++; const d = parsePower();
        if (d === 0) throw new Error('division by zero');
        v %= d;
      } else return v;
    }
  };
  const parsePower = () => {
    const base = parseUnary();
    skip();
    if (peek() === '^') { pos++; return Math.pow(base, parsePower()); }
    return base;
  };
  const parseUnary = () => {
    skip();
    if (peek() === '-') { pos++; return -parseUnary(); }
    if (peek() === '+') { pos++; return parseUnary(); }
    return parsePrimary();
  };
  const parsePrimary = () => {
    skip();
    if (peek() === '(') {
      pos++;
      const v = parseExpr();
      skip();
      if (peek() !== ')') throw new Error('missing parenthesis');
      pos++;
      return v;
    }
    const start = pos;
    while (pos < s.length && /[\d.]/.test(s[pos])) pos++;
    if (start === pos) throw new Error('expected number');
    const num = Number(s.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('bad number');
    return num;
  };
  try {
    const value = parseExpr();
    skip();
    if (pos !== s.length || !Number.isFinite(value)) return null;
    const rounded = Math.abs(value) < 1e-12 ? 0 : Number(value.toPrecision(12));
    return { expression: s, value: rounded, text: '= ' + rounded };
  } catch (e) {
    return { expression: s, error: e.message, text: 'Cannot compute: ' + e.message + '.' };
  }
}

const EQUIV_RE = /^([\p{L}][\p{L}'-]{0,36})\s*=\s*([\p{L}][\p{L}'-]{0,36})$/u;

export class Brain {
  constructor({ seed = 1337, cap = 512 } = {}) {
    this.seed = seed >>> 0;
    this.created = new Date().toISOString();
    this.tokenizer = new Tokenizer();
    this.store = new ExperienceStore();
    this.settings = { ...DEFAULT_SETTINGS, features: normalizeFeatureFlags(DEFAULT_SETTINGS.features) };
    this.language = new LanguageModel(this.tokenizer, this.settings.features);
    this.neural = new NeuralNetwork(this.seed, cap);
    this.chat = [];
    this.recentOutputs = [];
    this.seq = 1;
    this.lastDiagnostics = null;
    this.lastNeuralFeedback = null;
    // Unfamiliar terms seen in conversation: contextual observations only,
    // never definitions. Bounded; oldest least-seen entries are evicted.
    this.unfamiliar = new Map();
    this.hypotheses = [];
    this.selfGeneratedTurns = 0;
    this.entityState = this._emptyEntityState();
    this.lastEntityProfile = null;
  }

  // --- feature 16: entity continuity ------------------------------------
  // Conversation-local candidate referents derived from prior user turns and
  // learned contextual co-occurrence. Missing or equally plausible evidence
  // stays unresolved; no semantic entity classes or pronouns are built in.
  _emptyEntityState() {
    return { turnCounter: 0, turns: [], entities: new Map() };
  }

  _entityKeys(text) {
    const raw = String(text ?? '');
    if (!raw.trim()) return [];
    const keys = [];
    for (const k of this.language.contentKeys(this.language.keyList(raw))) {
      if (!k || keys.includes(k)) continue;
      if (typeof this.language._isLexicalKey === 'function' && !this.language._isLexicalKey(k)) continue;
      keys.push(k);
      if (keys.length >= 8) break;
    }
    return keys;
  }

  _entityProfile(rawInput) {
    const base = {
      mode: 'continuity', active: true, resolved: false, ambiguous: false, referent: null,
      referents: [], reason: 'no-prior-entities', priorTurns: 0,
      currentTurn: this.entityState.turnCounter + 1, minConfidence: 0.12
    };
    if (!this.settings.features.entityContinuity) return { ...base, mode: 'off', active: false, reason: 'feature-off' };
    const prior = this.entityState.turns.slice(-3);
    if (!prior.length) return base;
    const currentKeys = this._entityKeys(rawInput);
    const meta = new Map();
    for (let i = 0; i < prior.length; i++) {
      const age = prior.length - 1 - i;
      const recency = Math.pow(0.65, age);
      for (const key of prior[i].keys || []) {
        let e = meta.get(key);
        if (!e) { e = { key, recency: 0, mentions: 0, sourceTurns: [] }; meta.set(key, e); }
        if (recency > e.recency) e.recency = recency;
        e.mentions++;
        if (!e.sourceTurns.includes(prior[i].turn)) e.sourceTurns.push(prior[i].turn);
      }
    }
    const out = { ...base, priorTurns: prior.length };
    if (!meta.size) return { ...out, reason: 'no-prior-entities' };
    if (currentKeys.some(k => meta.has(k))) {
      return { ...out, reason: 'explicit-entity-in-current-turn', priorEntities: [...meta.keys()].slice(0, 12) };
    }
    const referents = [];
    for (const e of meta.values()) {
      const rel = this.language.contextRelation(e.key, currentKeys);
      const confidence = Math.max(0, Math.min(1, e.recency * (rel.strength || 0)));
      referents.push({
        key: e.key, confidence: +confidence.toFixed(4), recency: +e.recency.toFixed(3), mentions: e.mentions,
        relation: rel.strength, relationInput: rel.inputKey, docIds: (rel.docIds || []).slice(0, 6),
        cooccurrence: rel.cooccurrence, sourceTurns: e.sourceTurns.slice(-3)
      });
    }
    referents.sort((a, b) => b.confidence - a.confidence || a.key.localeCompare(b.key));
    out.referents = referents.slice(0, 8);
    const positive = out.referents.filter(r => r.confidence >= out.minConfidence);
    if (!positive.length) return { ...out, reason: 'no-learned-relation' };
    const top = positive[0];
    const second = positive[1] || null;
    const clear = !second || (top.confidence >= second.confidence * 1.5 && top.confidence - second.confidence >= 0.12);
    if (!clear) {
      return { ...out, ambiguous: true, reason: 'ambiguous-referents', ambiguityGap: +(top.confidence - second.confidence).toFixed(4) };
    }
    return { ...out, resolved: true, reason: 'resolved-by-learned-context', referent: top };
  }

  _recordEntityTurn(rawInput, replyText, now = this._now()) {
    if (!this.settings.features.entityContinuity) return;
    const keys = this._entityKeys(rawInput);
    if (!keys.length) return;
    this.entityState.turnCounter++;
    this.entityState.turns.push({
      turn: this.entityState.turnCounter, keys, at: now,
      replyKeys: this._entityKeys(replyText).slice(0, 8)
    });
    while (this.entityState.turns.length > 4) this.entityState.turns.shift();
    const entities = new Map();
    const len = this.entityState.turns.length;
    for (let i = 0; i < len; i++) {
      const recency = Math.pow(0.65, len - 1 - i);
      if (recency < 0.2) continue;
      for (const key of this.entityState.turns[i].keys || []) {
        let e = entities.get(key);
        if (!e) { e = { key, weight: 0, mentions: 0, lastTurn: 0 }; entities.set(key, e); }
        if (recency > e.weight) e.weight = recency;
        e.mentions++;
        e.lastTurn = this.entityState.turns[i].turn;
      }
    }
    this.entityState.entities = new Map([...entities.values()]
      .sort((a, b) => b.weight - a.weight || b.lastTurn - a.lastTurn || a.key.localeCompare(b.key))
      .slice(0, 12).map(e => [e.key, e]));
  }

  _entitySnapshot() {
    return {
      turnCounter: this.entityState.turnCounter,
      turns: this.entityState.turns.map(t => ({ turn: t.turn, keys: t.keys.slice(), at: t.at || '', replyKeys: (t.replyKeys || []).slice(), ...(t.correctedAt ? { correctedAt: t.correctedAt } : {}) })),
      entities: [...this.entityState.entities.values()].map(e => ({ key: e.key, weight: +e.weight.toFixed(4), mentions: e.mentions, lastTurn: e.lastTurn }))
    };
  }

  _restoreEntityState(raw) {
    const state = this._emptyEntityState();
    if (!raw || typeof raw !== 'object') { this.entityState = state; return; }
    const turnCounter = Number.isInteger(raw.turnCounter) && raw.turnCounter >= 0 ? raw.turnCounter : 0;
    state.turnCounter = turnCounter;
    if (Array.isArray(raw.turns)) {
      state.turns = raw.turns.filter(t => t && typeof t === 'object' && Array.isArray(t.keys))
        .slice(-4).map((t, i) => ({
          turn: Number.isFinite(t.turn) ? t.turn : i + 1,
          keys: t.keys.filter(k => typeof k === 'string' && k.trim()).slice(0, 8),
          at: typeof t.at === 'string' ? t.at : '',
          replyKeys: Array.isArray(t.replyKeys) ? t.replyKeys.filter(k => typeof k === 'string').slice(0, 8) : [],
          ...(typeof t.correctedAt === 'string' && t.correctedAt ? { correctedAt: t.correctedAt } : {})
        }));
    }
    this.entityState = state;
    const saved = this.entityState;
    this.entityState = this._emptyEntityState();
    this.entityState.turnCounter = turnCounter;
    this.entityState.turns = saved.turns;
    const entities = new Map();
    const len = this.entityState.turns.length;
    for (let i = 0; i < len; i++) {
      const recency = Math.pow(0.65, len - 1 - i);
      if (recency < 0.2) continue;
      for (const key of this.entityState.turns[i].keys) {
        let e = entities.get(key);
        if (!e) { e = { key, weight: 0, mentions: 0, lastTurn: 0 }; entities.set(key, e); }
        if (recency > e.weight) e.weight = recency;
        e.mentions++;
        e.lastTurn = this.entityState.turns[i].turn;
      }
    }
    this.entityState.entities = new Map([...entities.values()]
      .sort((a, b) => b.weight - a.weight || b.lastTurn - a.lastTurn || a.key.localeCompare(b.key))
      .slice(0, 12).map(e => [e.key, e]));
  }

  entityContinuitySummary() {
    const base = {
      mode: this.settings.features.entityContinuity ? 'continuity' : 'off',
      active: !!this.settings.features.entityContinuity,
      turnCounter: this.entityState.turnCounter,
      turns: this.entityState.turns.map(t => ({ turn: t.turn, keys: t.keys.slice(), replyKeys: (t.replyKeys || []).slice(), at: t.at || '', ...(t.correctedAt ? { correctedAt: t.correctedAt } : {}) })),
      entities: [...this.entityState.entities.values()].map(e => ({ key: e.key, weight: +e.weight.toFixed(4), mentions: e.mentions, lastTurn: e.lastTurn })),
      profile: this.lastEntityProfile
    };
    return base;
  }

  _observeUnfamiliar(text, prevText, now) {
    const observed = [];
    for (const t of this.language.tokens(text)) {
      if (!/^[\p{L}\p{N}]/u.test(t.text) || t.text.length < 2) continue;
      const key = t.key;
      if (this.language.vocabKeys.has(key)) continue;
      if (this.language.canonKey(key) !== key) continue;
      let entry = this.unfamiliar.get(key);
      if (!entry) {
        if (this.unfamiliar.size >= 512) {
          let victim = null, victimScore = Infinity;
          for (const [k, v] of this.unfamiliar) {
            const score = (v.count || 1) * 1e13 + (Date.parse(v.lastSeen || '') || 0);
            if (score < victimScore) { victimScore = score; victim = k; }
          }
          if (victim) this.unfamiliar.delete(victim);
        }
        entry = { key, surface: t.text, count: 0, firstSeen: now, lastSeen: now, contexts: [] };
        this.unfamiliar.set(key, entry);
      }
      entry.count++;
      entry.lastSeen = now;
      const ctx = String(prevText || '').trim().slice(0, 80);
      if (ctx && !entry.contexts.includes(ctx) && entry.contexts.length < 4) entry.contexts.push(ctx);
      observed.push(key);
    }
    return observed;
  }

  _id() { return 'm' + (this.seq++); }
  _now() { return new Date().toISOString(); }

  rebuild() {
    this.language.setFeatures(this.settings.features);
    this.language.rebuild(this.store);
    if (this.tokenizer && typeof this.tokenizer.setAutoSubwords === 'function') {
      this.tokenizer.setAutoSubwords(!!this.settings.features.subwordInduction);
    }
    return this;
  }

  setFeature(name, value) {
    if (!FEATURE_KEYS.includes(name)) return this;
    this.settings.features[name] = !!value;
    this.rebuild();
    return this;
  }

  setNeuralMode(mode) {
    if (!['on', 'off', 'frozen', 'shuffled'].includes(mode)) throw new Error('Unknown neural mode');
    this.settings.neuralMode = mode;
    return this;
  }

  setSetting(key, value) {
    if (key === 'neuralMode') return this.setNeuralMode(value);
    if (key === 'neuralGain' || key === 'guidanceGain') {
      const v = Number(value);
      if (Number.isFinite(v)) this.settings[key] = Math.max(0, Math.min(2, v));
    }
    if (key === 'features' && value && typeof value === 'object') {
      for (const f of FEATURE_KEYS) if (typeof value[f] === 'boolean') this.settings.features[f] = value[f];
      this.rebuild();
    }
    return this;
  }

  // Content token ids only: spaces carry no token identity, so they are left
  // out of neural prompt and reply codes and out of readout alignment.
  _tokenIds(text) {
    return this.tokenizer.segment(text, { learn: false })
      .filter(t => t.id !== UNK_ID && t.text.trim())
      .map(t => t.id);
  }

  // Send confirmed learning back into the spiking network and readout.
  _feedback(input, reply, { reward = 0.8 } = {}) {
    const mode = this.settings.neuralMode;
    if (mode === 'off') return { mode, skipped: true };
    const promptIds = this._tokenIds(input);
    const replyIds = this._tokenIds(reply);
    if (mode === 'frozen') {
      this.neural.stimulateIds([...promptIds, ...replyIds], 1);
      this.neural.step(4, { plastic: false });
      return { mode, trained: false, energy: this.neural.activityEnergy() };
    }
    // Confirmed vocabulary tokens serve as a deterministic negative pool for
    // the prompt-to-reply readout, keeping unrelated readouts from drifting up.
    const negativeIds = this.tokenizer.tokens
      .filter(t => t.kind !== 'special' && t.text.trim() && Number.isInteger(t.id))
      .map(t => t.id).slice(0, 2048);
    return { mode, trained: true, ...this.neural.learnSequence(promptIds, replyIds, { rewardValue: reward, negativeIds }) };
  }

  // Learn one taught experience (Teach panel, seeds, teach: command).
  teach({ input, replyText, context = '', source = 'teach', now = this._now() }) {
    const res = this.store.teach({ input, replyText, context, source, now });
    if (!res.ok) return res;
    // Tokenizer learns dialogue only; guidance text is learned as tokens for
    // guidance features but never enters dialogue corpus rebuilds.
    this.tokenizer.observe(input);
    this.tokenizer.observe(res.record.reply);
    for (const g of res.record.guidance) this.tokenizer.learn(g.text);
    // New examples append incrementally. A deduped confirmation changes an
    // existing record's weight, so that case rebuilds from the store.
    if (!res.deduped) this.language.appendExperience(res.record);
    else this.rebuild();
    if (!res.deduped) this.lastNeuralFeedback = this._feedback(input, res.record.reply, { reward: 0.8 });
    return { ...res, neural: this.lastNeuralFeedback };
  }

  learnEquivalence(a, b, now = this._now()) {
    const rec = this.store.addEquivalence(a, b, now);
    if (!rec) return { ok: false, reason: 'invalid-equivalence' };
    this.tokenizer.learn(a);
    this.tokenizer.learn(b);
    this.rebuild();
    return { ok: true, record: rec, text: rec.a + ' ↔ ' + rec.b };
  }

  induceSubwords(options) {
    const created = this.tokenizer.induceSubwords(options);
    this.rebuild();
    return created;
  }

  _pushChat(message) {
    this.chat.push(message);
    while (this.chat.length > MAX_CHAT) this.chat.shift();
    return message;
  }

  _rememberOutput(text) {
    const sig = signature(text);
    if (!sig) return;
    this.recentOutputs.push(sig);
    while (this.recentOutputs.length > MAX_RECENT) this.recentOutputs.shift();
  }

  // Main chat turn. Commands are deterministic; conversation is generated.
  respond(text, { seed = null, now = this._now() } = {}) {
    const raw = String(text ?? '').trim();
    if (!raw) return null;
    // Preceding user turns (up to two) are contextual evidence for this turn.
    const priorUsers = [];
    for (let i = this.chat.length - 1; i >= 0 && priorUsers.length < 2; i--) {
      if (this.chat[i].role === 'user') priorUsers.push(this.chat[i].text);
    }
    const priorUser = priorUsers[0] || '';
    const prevPrevUser = priorUsers[1] || '';
    this._pushChat({ id: this._id(), role: 'user', text: raw, at: now });

    // 1. Explicit equivalence command.
    const eq = raw.match(EQUIV_RE);
    if (eq && eq[1] !== eq[2]) {
      const res = this.learnEquivalence(eq[1], eq[2], now);
      return this._reply({ kind: 'teaching', text: res.text, at: now, replyKind: 'equivalence', provenance: [res.record.id] });
    }

    // 2. Explicit teach command: teach: input => reply (multiline allowed).
    const teachCmd = raw.match(/^teach:\s*([\s\S]+?)\s*=>\s*([\s\S]+)$/i);
    if (teachCmd) {
      const res = this.teach({ input: teachCmd[1].trim(), replyText: teachCmd[2], source: 'teach-command', now });
      if (!res.ok) {
        const message = res.reason === 'guidance-only'
          ? 'Guidance lines were kept separate, but no dialogue target was given.'
          : 'Nothing was learned: the example was empty or storage is full.';
        return this._reply({ kind: 'status', text: message, at: now, replyKind: res.reason || 'empty' });
      }
      return this._reply({
        kind: 'teaching', text: 'Learned · ' + teachCmd[1].trim() + ' → ' + res.record.reply,
        at: now, replyKind: 'taught', experienceId: res.record.id, provenance: [res.record.id],
        guidanceCount: res.record.guidance.length
      });
    }

    // 3. Explicit arithmetic command (deterministic, exempt from randomness).
    const math = evaluateArithmetic(raw);
    if (math) {
      return this._reply({ kind: 'tool', text: math.text, at: now, replyKind: 'calculation', deterministic: true });
    }

    // 4. Generative reply from learned language.
    this._observeUnfamiliar(raw, priorUser, now);
    const useSeed = Number.isFinite(seed) ? (seed >>> 0) : freshSeed();
    const entityProfile = this._entityProfile(raw);
    this.lastEntityProfile = entityProfile;
    const result = buildCandidates({
      language: this.language, tokenizer: this.tokenizer, neural: this.neural,
      inputText: raw, prevText: priorUser, prevPrevText: prevPrevUser, seed: useSeed, recentOutputs: this.recentOutputs,
      neuralMode: this.settings.neuralMode, entityProfile,
      options: { neuralGain: this.settings.neuralGain, guidanceGain: this.settings.guidanceGain }
    });
    this._recordEntityTurn(raw, result.status === 'ok' && result.chosen ? result.chosen.text : '', now);
    this.lastDiagnostics = {
      turn: this.seq, seed: useSeed, status: result.status,
      candidates: (result.candidates || []).map(c => ({
        text: c.text, kind: c.kind, origins: c.origins, base: +c.base.toFixed(4),
        relevance: +(c.relevanceScore ?? 0).toFixed(4),
        neural: +c.neuralAlignment.toFixed(4), guidance: +c.guidance.toFixed(4),
        assoc: +(c.assoc ?? 0).toFixed(4), coverage: c.coverage ?? 0, sense: +(c.sense ?? 0).toFixed(4),
        abstraction: +(c.abstractionFit ?? 0).toFixed(2), bindings: c.bindings || [],
        relation: c.relation || null, phrase: c.phrase || null, role: c.role || null, agreement: c.agreement || null, analogy: c.analogy || null, contradiction: c.contradiction || null,
        belief: c.belief || null, beliefFactor: c.beliefFactor ?? 1,
        sourceFactor: c.sourceFactor ?? 1, sourceReliability: +(c.sourceReliability ?? 0.65).toFixed(4), sources: c.sources || [],
        temporal: c.temporal || null, temporalFactor: c.temporalFactor ?? 1,
        entityContinuity: c.entityContinuity || null, entityFactor: c.entityFactor ?? 1,
        correction: +(c.correction ?? 0).toFixed(4), context: +(c.context ?? 0).toFixed(4),
        correctionEvidence: c.correctionEvidence ? {
          applied: (c.correctionEvidence.applied || []).map(a => ({ id: a.id, kind: a.kind, from: a.oldText, to: a.newText, count: a.count, confidence: a.confidence })),
          matches: (c.correctionEvidence.matches || []).map(m => ({ id: m.id, from: m.from, to: m.to, count: m.count, confidence: m.confidence })),
          mistakes: (c.correctionEvidence.mistakes || []).map(m => ({ id: m.id, from: m.from, to: m.to, count: m.count, confidence: m.confidence }))
        } : { applied: [], matches: [], mistakes: [] },
        repetition: +c.repetition.toFixed(4), final: +c.final.toFixed(4),
        verbatim: c.verbatim, experiences: c.experienceIds,
        approximations: c.approximations || [], paths: c.paths || [],
        indirectExplain: +(c.indirectExplain ?? 0).toFixed(4), indirectPaths: c.indirectPaths || [], indirectBoosted: !!c.indirectBoosted
      })),
      guidanceKeys: result.guidanceKeys || [],
      guidance: result.guidance || null,
      retrieval: result.retrieval || { broadened: 0, indirect: [], scoredDocs: 0 },
      concepts: result.concepts || null,
      senses: result.senses || null,
      senseSummary: result.senseSummary || null,
      abstractions: result.abstractions || null,
      relations: result.relations || null,
      bindings: result.bindings || null,
      phrases: result.phrases || null,
      roles: result.roles || null,
      agreements: result.agreements || null,
      analogies: result.analogies || null,
      paths: result.paths || null,
      contradictions: result.contradictions || null,
      beliefs: result.beliefs || null,
      sources: result.sources || null,
      temporal: result.temporal || null,
      entities: result.entities || entityProfile || null,
      entityContinuity: this.entityContinuitySummary(),
      correctionRules: (this.language.editRules || []).map(r => ({
        id: r.id, kind: r.kind, from: r.oldText, to: r.newText, left: r.left, right: r.right,
        count: r.count, confidence: +r.confidence.toFixed(3), conflicted: r.conflicted, experiences: r.experiences
      })),
      unfamiliar: (result.unfamiliar || []).map(u => ({
        ...u, observations: this.unfamiliar.get(u.key)?.count || 0
      })),
      selection: result.selection || null,
      neural: result.neural || { mode: this.settings.neuralMode }
    };
    if (result.status !== 'ok' || !result.chosen) {
      return this._reply({ kind: 'status', text: result.statusText, at: now, replyKind: result.status || 'insufficient-language' });
    }
    const chosen = result.chosen;
    // Map displayed reply to an experience for correction lineage.
    let experienceId = null;
    if (chosen.experienceIds.length === 1 && (chosen.kind === 'reuse' || chosen.kind === 'analogy')) {
      experienceId = chosen.experienceIds[0];
    } else if (chosen.verbatim) {
      const match = this.language.docs.find(d => signature(d.rec.reply) === signature(chosen.text));
      if (match) experienceId = match.id;
    }
    this._rememberOutput(chosen.text);
    // A generated reply is a hypothesis, not evidence: it is recorded in a
    // transient list and never added to the store, support counts or learning.
    this.selfGeneratedTurns = (this.selfGeneratedTurns || 0) + 1;
    this.hypotheses.push({ text: chosen.text, kind: chosen.kind, seed: useSeed, at: now });
    while (this.hypotheses.length > 24) this.hypotheses.shift();
    return this._reply({
      kind: 'generated', subtype: chosen.kind, text: chosen.text, at: now, replyKind: chosen.kind,
      experienceId, provenance: chosen.experienceIds, seed: useSeed,
      neural: { mode: this.settings.neuralMode, alignment: +chosen.neuralAlignment.toFixed(4) },
      guidance: +chosen.guidance.toFixed(4), correction: +(chosen.correction ?? 0).toFixed(4),
      repetition: +chosen.repetition.toFixed(4)
    });
  }

  _reply(fields) {
    const msg = { id: this._id(), role: 'brain', at: this._now(), ...fields };
    this._pushChat(msg);
    return msg;
  }

  // Withdraw a stored experience from active evidence. Its record, original
  // reply and revision lineage stay in the store for belief audit.
  withdrawExperience(experienceId, { reason = 'withdrawn', now = this._now() } = {}) {
    const res = this.store.withdraw(experienceId, { reason, now });
    if (!res.ok) return res;
    if (res.changed) this.rebuild();
    return { ...res, beliefs: this.language.beliefSummary ? this.language.beliefSummary() : null };
  }

  // Apply the "Fix this answer" modal result. The original stays in history.
  fixAnswer({ messageId, text, scopeToPrevious = false, now = this._now() }) {
    const index = this.chat.findIndex(m => m.id === messageId);
    if (index < 1) return { ok: false, reason: 'message-not-found' };
    const msg = this.chat[index];
    if (msg.role !== 'brain') return { ok: false, reason: 'not-a-reply' };
    if (['status', 'tool', 'teaching'].includes(msg.kind)) return { ok: false, reason: 'not-correctable' };
    let promptIndex = -1;
    for (let i = index - 1; i >= 0; i--) { if (this.chat[i].role === 'user') { promptIndex = i; break; } }
    if (promptIndex < 0) return { ok: false, reason: 'no-prompt' };
    let priorUser = '';
    for (let i = promptIndex - 1; i >= 0; i--) { if (this.chat[i].role === 'user') { priorUser = this.chat[i].text; break; } }
    const prompt = this.chat[promptIndex].text;
    const parsed = parseGuidance(text);
    const res = this.store.correct({
      experienceId: msg.experienceId || null,
      input: prompt,
      displayedReply: msg.text,
      correctionText: text,
      context: scopeToPrevious ? priorUser : '',
      scopeAfter: !!scopeToPrevious && !!priorUser,
      prevText: priorUser,
      tokenize: t => this.language.tokensWithOffsets(t),
      now
    });
    if (!res.ok) return res;
    if (!res.changed) return { ok: true, changed: false, record: res.record };
    this.tokenizer.observe(prompt);
    this.tokenizer.observe(res.record.reply);
    for (const g of res.record.guidance) this.tokenizer.learn(g.text);
    this.rebuild();
    this.lastNeuralFeedback = this._feedback(prompt, res.record.reply, { reward: 1.0 });
    msg.originalText = msg.originalText || msg.text;
    msg.text = res.record.reply;
    msg.kind = 'corrected';
    msg.replyKind = 'corrected';
    msg.experienceId = res.record.id;
    msg.revisionCount = res.record.revisions.length;
    msg.guidanceCount = res.record.guidance.length;
    msg.scoped = !!res.record.context.after;
    if (this.settings.features.entityContinuity && this.entityState.turns.length) {
      const lastTurn = this.entityState.turns[this.entityState.turns.length - 1];
      lastTurn.replyKeys = this._entityKeys(res.record.reply).slice(0, 8);
      lastTurn.correctedAt = now;
    }
    this._rememberOutput(res.record.reply);
    void parsed;
    return { ok: true, changed: true, record: res.record, neural: this.lastNeuralFeedback };
  }

  // --- persistence --------------------------------------------------------
  snapshot() {
    this.rebuild();
    return {
      format: SAVE_FORMAT,
      version: SAVE_VERSION,
      created: this.created,
      tokenizer: this.tokenizer.serialize(),
      experiences: this.store.snapshot(),
      neural: this.neural.snapshot(),
      settings: { ...this.settings, features: { ...this.settings.features } },
      chat: this.chat.map(m => ({ ...m })),
      recentOutputs: this.recentOutputs.slice(),
      unfamiliar: [...this.unfamiliar.values()].map(e => ({ ...e, contexts: e.contexts.slice() })),
      selfGeneratedTurns: this.selfGeneratedTurns || 0,
      seq: this.seq,
      entityContinuity: this._entitySnapshot(),
      migration: this.migration ? { ...this.migration } : { steps: [], migrated: false }
    };
  }

  toBackupJSON() { return exportBackup(this.snapshot()); }

  static fromSave(raw) {
    const { save } = migrateSave(raw);
    const check = validateSave(save);
    if (!check.ok) throw new Error('Invalid save: ' + check.error);
    const brain = new Brain({ seed: save.neural.seed || 1337, cap: save.neural.cap || 512 });
    brain.tokenizer = Tokenizer.from(save.tokenizer);
    brain.store = ExperienceStore.from(save.experiences);
    brain.neural = NeuralNetwork.from(save.neural, save.neural.seed || 1337);
    brain.settings = { ...DEFAULT_SETTINGS, ...save.settings, features: normalizeFeatureFlags(save.settings?.features) };
    brain.language = new LanguageModel(brain.tokenizer, brain.settings.features);
    brain.rebuild();
    brain.created = save.created || brain.created;
    brain.chat = save.chat.map(m => ({ ...m }));
    brain.recentOutputs = save.recentOutputs.slice();
    brain.selfGeneratedTurns = Number.isInteger(save.selfGeneratedTurns) ? save.selfGeneratedTurns : 0;
    brain.unfamiliar = new Map();
    for (const e of Array.isArray(save.unfamiliar) ? save.unfamiliar : []) {
      if (!e || typeof e.key !== 'string' || !e.key) continue;
      brain.unfamiliar.set(e.key, {
        key: e.key, surface: typeof e.surface === 'string' ? e.surface : e.key,
        count: Number.isFinite(e.count) ? e.count : 1,
        firstSeen: typeof e.firstSeen === 'string' ? e.firstSeen : '',
        lastSeen: typeof e.lastSeen === 'string' ? e.lastSeen : '',
        contexts: Array.isArray(e.contexts) ? e.contexts.filter(x => typeof x === 'string').slice(0, 4) : []
      });
    }
    brain.seq = Math.max(Number.isInteger(save.seq) ? save.seq : 1, brain.chat.length + 1);
    brain._restoreEntityState(save.entityContinuity);
    brain.migration = save.migration || { steps: [], migrated: false };
    return brain;
  }

  stats() {
    const active = this.store.all().filter(r => r.kind !== 'equivalence');
    const corrections = active.filter(r => r.kind === 'corrected' || r.revisions.length > 1);
    const guidanceRecords = active.filter(r => r.guidance.length > 0);
    // Contradictory inputs: the same input has two or more distinct learned
    // replies. Both are kept; the count is reported as ambiguity, not error.
    const byInput = new Map();
    for (const doc of this.language.docs) {
      const key = doc.inputKeys.join(' ');
      if (!byInput.has(key)) byInput.set(key, new Set());
      byInput.get(key).add(doc.replyKeys.join(' '));
    }
    let contradictoryInputs = 0;
    for (const set of byInput.values()) if (set.size > 1) contradictoryInputs++;
    return {
      experiences: active.length,
      equivalences: this.store.all().length - active.length,
      corrections: corrections.length,
      guidanceRecords: guidanceRecords.length,
      guideLines: guidanceRecords.reduce((n, r) => n + r.guidance.length, 0),
      correctionsAnalyzed: this.language.correctionStats?.corrections || 0,
      beliefs: this.language.beliefSummary ? this.language.beliefSummary() : null,
      sources: this.language.sourceSummary ? this.language.sourceSummary() : null,
      temporal: this.language.temporalSummary ? this.language.temporalSummary() : null,
      entityContinuity: this.entityContinuitySummary(),
      editRules: (this.language.editRules || []).length,
      frames: (this.language.frames || []).length,
      contradictoryInputs,
      selfGeneratedTurns: this.selfGeneratedTurns || 0,
      unfamiliarTerms: this.unfamiliar.size,
      unfamiliarObservations: [...this.unfamiliar.values()].reduce((n, e) => n + e.count, 0),
      chatTurns: this.chat.length,
      vocabulary: this.tokenizer.tokens.filter(t => t.kind !== 'special').length,
      merges: this.tokenizer.merges.length,
      autoMerges: this.tokenizer.merges.filter(m => m.trigger === 'auto').length,
      features: { ...this.settings.features },
      neural: this.neural.summarize(),
      settings: { ...this.settings },
      developmentScore: developmentScore(this.snapshot())
    };
  }
}

export { GENERATOR_DEFAULTS, guidanceText };
