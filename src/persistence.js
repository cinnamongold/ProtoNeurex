// Versioned persistence, backups and safe migration.
// Save versions: 1 (character tokenizer, flat experiences), 2 (experience
// store + neural snapshot), 3 (guidance/revisions + readout), 4 (current:
// differential correction analyses, unfamiliar-term observations, and the
// self-generated turn counter). Upstream .pnb files ("ProtoNeuronzBrain"
// schema 1) are adapted to v1 first.

import { Tokenizer } from './tokenizer.js';
import { ExperienceStore } from './experiences.js';
import { NeuralNetwork, SNN } from './neural.js';
import { parseGuidance } from './guidance.js';
import { analyzeCorrection } from './differential.js';
import { FEATURE_DEFAULTS, normalizeFeatureFlags } from './features.js';
import { CREDIT_BOUNDS } from './credit.js';
import { validateHistoryState } from './history.js';
import { validateKnowledgeState } from './knowledge.js';
import { validateDreamState } from './dreams.js';

export const SAVE_FORMAT = 'PNZNextBrain';
export const SAVE_VERSION = 4;
const LEGACY_UPSTREAM_FORMAT = 'ProtoNeuronzBrain';

export const DEFAULT_SETTINGS = Object.freeze({
  neuralMode: 'on',
  neuralGain: 0.6,
  guidanceGain: 0.5,
  features: FEATURE_DEFAULTS
});

const clone = value => JSON.parse(JSON.stringify(value));

function migrateTokenizer(raw, words = []) {
  let state = Tokenizer.migrate(raw || { version: 1, chars: [] });
  const tk = Tokenizer.from(state);
  for (const w of words) if (typeof w === 'string' && w) tk.addWord(w);
  return tk;
}

// Adapter for upstream ProtoNeuronz v0.8.x .pnb backups. It keeps taught
// exchanges, anchors, chat and vocabulary text. Upstream binary neural state
// uses a different engine and cannot be loaded; it is not deleted silently:
// the returned save records that it was dropped in `migration.dropped`.
function adaptUpstream(raw) {
  const snap = raw.snapshot || {};
  const pairs = [];
  const lang = snap.language || {};
  for (const p of Array.isArray(lang.pairs) ? lang.pairs : []) {
    if (p && typeof p.q === 'string' && typeof p.a === 'string' && p.q.trim() && p.a.trim()) {
      pairs.push({ input: p.q, reply: p.a, context: typeof p.prev === 'string' ? p.prev : '', count: 1 });
    }
  }
  for (const a of Array.isArray(snap.anchors) ? snap.anchors : []) {
    if (a && typeof a.q === 'string' && typeof a.a === 'string' && a.q.trim() && a.a.trim()) {
      pairs.push({ input: a.q, reply: a.a, context: typeof a.prev === 'string' ? a.prev : '', count: Math.max(1, a.count | 0) });
    }
  }
  const seen = new Set();
  const experiences = [];
  for (const p of pairs) {
    const key = (p.input + '\u0000' + p.reply + '\u0000' + p.context).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    experiences.push(p);
  }
  const words = [];
  for (const v of Array.isArray(snap.vocab) ? snap.vocab : []) {
    if (v && typeof v.t === 'string' && v.t && !v.t.startsWith('<') && v.t.length <= 40) words.push(v.t);
  }
  const chars = [...new Set(words.join(''))];
  const chat = [];
  for (const m of Array.isArray(snap.chat) ? snap.chat.slice(-150) : []) {
    if (!m || typeof m.text !== 'string') continue;
    chat.push({
      role: m.role === 'user' ? 'user' : 'brain',
      text: m.text.slice(0, 1500),
      kind: m.kind === 'locked' ? 'corrected' : (m.kind || 'generated')
    });
  }
  return {
    format: SAVE_FORMAT,
    version: 1,
    created: raw.created || new Date().toISOString(),
    tokenizer: { version: 1, chars },
    legacyWords: words,
    experiences,
    chat,
    settings: { neuralMode: 'on', neuralGain: 0.6, guidanceGain: 0.5 },
    migration: {
      from: 'upstream-pnb',
      dropped: ['upstream spiking binary state (different engine)', 'excluded-output history (not required by this build)']
    }
  };
}

function v1to2(v1) {
  const words = Array.isArray(v1.legacyWords) ? v1.legacyWords : [];
  const tk = migrateTokenizer(v1.tokenizer, words);
  const store = new ExperienceStore();
  const now = v1.created || new Date().toISOString();
  for (const item of Array.isArray(v1.experiences) ? v1.experiences : []) {
    if (!item || typeof item.input !== 'string' || typeof item.reply !== 'string' || !item.input.trim() || !item.reply.trim()) continue;
    tk.observe(item.input);
    tk.observe(item.reply);
    const res = store.teach({ input: item.input, replyText: item.reply, context: item.context || '', source: 'migrated-v1', now });
    if (res.ok) {
      const rec = res.record;
      if (Number.isFinite(item.count) && item.count > 1) {
        rec.support = Math.min(10000, Math.floor(item.count));
        rec.confirmations = [now];
      }
      if (item.guidance && Array.isArray(item.guidance)) rec.guidance = item.guidance;
    }
  }
  return {
    format: SAVE_FORMAT,
    version: 2,
    created: now,
    tokenizer: tk.serialize(),
    experiences: store.snapshot(),
    neural: new NeuralNetwork(1337, 512).snapshot(),
    settings: { ...DEFAULT_SETTINGS, ...(v1.settings || {}) },
    chat: Array.isArray(v1.chat) ? v1.chat.filter(m => m && typeof m.text === 'string').map((m, i) => ({
      id: m.id || 'm' + (i + 1), role: m.role === 'user' ? 'user' : 'brain', text: m.text,
      kind: m.kind || 'generated', at: m.at || now
    })) : [],
    recentOutputs: [],
    migration: { ...(v1.migration || {}), steps: [...(v1.migration?.steps || []), 'v1->v2'] }
  };
}

// v3 -> v4: rebuild differential analyses from existing revision lineage,
// normalize corrections arrays, and add the new observational fields.
// No learned token id, record id or reply text is changed.
function v3to4(v3) {
  const tokenizer = Tokenizer.from(v3.tokenizer);
  const store = ExperienceStore.from(v3.experiences);
  const now = v3.created || new Date().toISOString();
  for (const rec of store.all()) {
    if (rec.kind === 'equivalence') {
      if (!Array.isArray(rec.corrections)) rec.corrections = [];
      continue;
    }
    tokenizer.observe(rec.input);
    tokenizer.observe(rec.reply);
    if (rec.guidance?.length) tokenizer.learn(rec.guidance.map(g => g.text).join(' '));
    if (!Array.isArray(rec.corrections)) rec.corrections = [];
    if (!rec.corrections.length) {
      const revs = Array.isArray(rec.revisions) ? rec.revisions : [];
      let prevReply = rec.originalReply ?? rec.reply;
      for (let i = 1; i < revs.length; i++) {
        const next = revs[i];
        if (!next || typeof next.reply !== 'string' || next.reply === prevReply) continue;
        const analysis = analyzeCorrection(prevReply, next.reply, {
          input: rec.input, context: rec.context?.after || ''
        });
        if (analysis.changed) {
          analysis.at = next.at || now;
          rec.corrections.push({ at: next.at || now, revisionIndex: i, analysis });
        }
        prevReply = next.reply;
      }
      if (rec.corrections.length > 32) rec.corrections = rec.corrections.slice(-32);
    }
  }
  const unfamiliar = Array.isArray(v3.unfamiliar)
    ? v3.unfamiliar.filter(e => e && typeof e.key === 'string' && e.key).slice(0, 512).map(e => ({
      key: e.key,
      surface: typeof e.surface === 'string' ? e.surface : e.key,
      count: Number.isFinite(e.count) && e.count > 0 ? e.count : 1,
      firstSeen: typeof e.firstSeen === 'string' ? e.firstSeen : '',
      lastSeen: typeof e.lastSeen === 'string' ? e.lastSeen : '',
      contexts: Array.isArray(e.contexts) ? e.contexts.filter(x => typeof x === 'string').slice(0, 4) : []
    }))
    : [];
  const selfGeneratedTurns = Number.isInteger(v3.selfGeneratedTurns) && v3.selfGeneratedTurns >= 0 ? v3.selfGeneratedTurns : 0;
  const chat = Array.isArray(v3.chat) ? v3.chat : [];
  return {
    format: SAVE_FORMAT,
    version: 4,
    created: now,
    tokenizer: tokenizer.serialize(),
    experiences: store.snapshot(),
    neural: v3.neural,
    settings: { ...DEFAULT_SETTINGS, ...(v3.settings || {}) },
    chat,
    recentOutputs: Array.isArray(v3.recentOutputs) ? v3.recentOutputs.filter(x => typeof x === 'string').slice(-12) : [],
    unfamiliar,
    selfGeneratedTurns,
    seq: Number.isInteger(v3.seq) && v3.seq >= 1 ? v3.seq : Math.max(1, chat.length + 1),
    migration: { ...(v3.migration || {}), steps: [...(v3.migration?.steps || []), 'v3->v4'] }
  };
}

function v2to3(v2) {
  const tk = Tokenizer.migrate(v2.tokenizer);
  // Ensure all stored words are tokenized; IDs of existing tokens never change.
  const store = ExperienceStore.from(v2.experiences);
  const tokenizer = Tokenizer.from(tk);
  for (const rec of store.all()) {
    if (rec.kind === 'equivalence') continue;
    tokenizer.observe(rec.input);
    tokenizer.observe(rec.reply);
    if (rec.guidance?.length) tokenizer.learn(rec.guidance.map(g => g.text).join(' '));
  }
  const neural = NeuralNetwork.validate(v2.neural) ? NeuralNetwork.from(v2.neural).snapshot() : new NeuralNetwork(1337, 512).snapshot();
  const chat = Array.isArray(v2.chat) ? v2.chat.map((m, i) => ({
    id: m.id || 'm' + (i + 1), role: m.role === 'user' ? 'user' : 'brain', text: String(m.text ?? ''),
    kind: m.kind || 'generated', at: m.at || v2.created || new Date().toISOString(),
    ...(m.experienceId ? { experienceId: m.experienceId } : {}), ...(m.replyKind ? { replyKind: m.replyKind } : {})
  })) : [];
  return {
    format: SAVE_FORMAT,
    version: 3,
    created: v2.created || new Date().toISOString(),
    tokenizer: tokenizer.serialize(),
    experiences: store.snapshot(),
    neural,
    settings: { ...DEFAULT_SETTINGS, ...(v2.settings || {}) },
    chat,
    recentOutputs: Array.isArray(v2.recentOutputs) ? v2.recentOutputs.filter(x => typeof x === 'string').slice(-12) : [],
    migration: { ...(v2.migration || {}), steps: [...(v2.migration?.steps || []), 'v2->v3'] }
  };
}

export function validateSave(save) {
  if (!save || typeof save !== 'object') return { ok: false, error: 'Save is not an object' };
  if (save.format !== SAVE_FORMAT) return { ok: false, error: 'Unknown save format' };
  if (save.version !== SAVE_VERSION) return { ok: false, error: 'Save version was not migrated' };
  try {
    Tokenizer.migrate(save.tokenizer);
  } catch (e) { return { ok: false, error: 'Tokenizer: ' + e.message }; }
  if (!ExperienceStore.validate(save.experiences)) return { ok: false, error: 'Experience store is invalid' };
  if (!NeuralNetwork.validate(save.neural)) return { ok: false, error: 'Neural state is invalid' };
  if (!Array.isArray(save.chat) || save.chat.some(m => !m || !['user', 'brain'].includes(m.role) || typeof m.text !== 'string')) {
    return { ok: false, error: 'Chat history is invalid' };
  }
  if (!Array.isArray(save.recentOutputs) || save.recentOutputs.length > 32 || save.recentOutputs.some(x => typeof x !== 'string')) {
    return { ok: false, error: 'Recent output history is invalid' };
  }
  if (!Array.isArray(save.unfamiliar) || save.unfamiliar.length > 512) {
    return { ok: false, error: 'Unfamiliar term log is invalid' };
  }
  if (save.unfamiliar.some(e => !e || typeof e !== 'object' || typeof e.key !== 'string' || !e.key ||
    !Number.isFinite(e.count) || e.count <= 0 || (e.contexts !== undefined && !Array.isArray(e.contexts)))) {
    return { ok: false, error: 'Unfamiliar term entry is invalid' };
  }
  if (!Number.isInteger(save.selfGeneratedTurns) || save.selfGeneratedTurns < 0) {
    return { ok: false, error: 'Self-generated turn counter is invalid' };
  }
  if (!Number.isInteger(save.seq) || save.seq < 1) return { ok: false, error: 'Sequence counter is invalid' };
  if (save.entityContinuity !== undefined) {
    const ec = save.entityContinuity;
    if (!ec || typeof ec !== 'object' || !Array.isArray(ec.turns) || ec.turns.length > 16 ||
      ec.turns.some(t => !t || typeof t !== 'object' || typeof t.turn !== 'number' || !Array.isArray(t.keys))) {
      return { ok: false, error: 'Entity continuity state is invalid' };
    }
  }
  if (save.workingMemory !== undefined) {
    const wm = save.workingMemory;
    if (!wm || typeof wm !== 'object' || !Array.isArray(wm.goals) || wm.goals.length > 16 ||
      (wm.unresolved !== undefined && (!Array.isArray(wm.unresolved) || wm.unresolved.length > 16)) ||
      wm.goals.some(g => !g || typeof g !== 'object' || typeof g.turn !== 'number' || !Array.isArray(g.keys))) {
      return { ok: false, error: 'Working memory state is invalid' };
    }
  }
  if (save.replay !== undefined) {
    const rp = save.replay;
    if (!rp || typeof rp !== 'object' || !Number.isInteger(rp.turnCounter) || rp.turnCounter < 0 ||
      !Array.isArray(rp.entries) || rp.entries.length > 64 ||
      rp.entries.some(e => !e || typeof e !== 'object' || typeof e.docId !== 'string' || !e.docId ||
        !Number.isFinite(e.reps) || e.reps < 0 || e.reps > 4 || !Number.isFinite(e.interval) || e.interval < 1 ||
        !Number.isFinite(e.nextTurn) || e.nextTurn < 0 || !Number.isFinite(e.strength) || e.strength < 0 || e.strength > 1)) {
      return { ok: false, error: 'Spaced replay state is invalid' };
    }
  }
  if (save.calibration !== undefined) {
    const cal = save.calibration;
    if (!cal || typeof cal !== 'object' || !Array.isArray(cal.predictions) || cal.predictions.length > 24 ||
      !Number.isInteger(cal.correct) || cal.correct < 0 || !Number.isInteger(cal.errors) || cal.errors < 0 ||
      !Number.isFinite(cal.brierSum) || cal.brierSum < 0 ||
      cal.predictions.some(p => !p || typeof p !== 'object' || typeof p.inputKey !== 'string' || typeof p.replySig !== 'string' ||
        !Number.isFinite(p.confidence) || p.confidence < 0 || p.confidence > 1 ||
        (p.outcome !== null && p.outcome !== 0 && p.outcome !== 1))) {
      return { ok: false, error: 'Calibration state is invalid' };
    }
  }
  if (save.inquiry !== undefined) {
    const iq = save.inquiry;
    const nonNegInt = v => Number.isInteger(v) && v >= 0;
    if (!iq || typeof iq !== 'object' || !iq.outcomes || typeof iq.outcomes !== 'object' || Array.isArray(iq.outcomes) ||
      Object.keys(iq.outcomes).length > 32 ||
      Object.values(iq.outcomes).some(o => !o || typeof o !== 'object' || !nonNegInt(o.asked) || !nonNegInt(o.resolved) || !nonNegInt(o.ignored)) ||
      !nonNegInt(iq.totalAsked) || !nonNegInt(iq.totalResolved) || !nonNegInt(iq.totalIgnored) ||
      (iq.pending !== null && iq.pending !== undefined && (!iq.pending || typeof iq.pending !== 'object' || typeof iq.pending.frameId !== 'string' || !Array.isArray(iq.pending.meaningfulKeys) ||
        (iq.pending.options !== undefined && (!Array.isArray(iq.pending.options) || iq.pending.options.length > 5 || iq.pending.options.some(o => !o || typeof o !== 'object' || typeof o.text !== 'string' || !Array.isArray(o.keys)))))) ||
      (iq.lastOutcome !== null && iq.lastOutcome !== undefined && (!iq.lastOutcome || typeof iq.lastOutcome !== 'object' || typeof iq.lastOutcome.frameId !== 'string'))) {
      return { ok: false, error: 'Inquiry state is invalid' };
    }
  }
  if (save.attribution !== undefined) {
    const at = save.attribution;
    const nonNegInt = v => Number.isInteger(v) && v >= 0;
    const mapOk = (m, max) => m && typeof m === 'object' && !Array.isArray(m) && Object.keys(m).length <= max &&
      Object.values(m).every(v => v && typeof v === 'object' && !Array.isArray(v) && Number.isInteger(v.wrong) && v.wrong > 0);
    if (!at || typeof at !== 'object' || Array.isArray(at) ||
      !at.totals || typeof at.totals !== 'object' ||
      ['corrections', 'attributed', 'keyAttributions', 'originAttributions', 'noReliable'].some(k => !nonNegInt(at.totals[k])) ||
      !mapOk(at.keys, 64) || !mapOk(at.origins, 16) ||
      !Array.isArray(at.events) || at.events.length > 24 ||
      at.events.some(e => !e || typeof e !== 'object' || !e.provenance || typeof e.provenance !== 'object' ||
        (e.provenance.eventId !== null && typeof e.provenance.eventId !== 'string') ||
        !Array.isArray(e.wrongKeys) || e.wrongKeys.length > 8 || !Array.isArray(e.rightKeys) || e.rightKeys.length > 8) ||
      (at.last !== null && at.last !== undefined && (typeof at.last !== 'object' || !Array.isArray(at.last.wrongKeys) || !Array.isArray(at.last.rightKeys)))) {
      return { ok: false, error: 'Attribution state is invalid' };
    }
  }
  if (save.creditAssignment !== undefined) {
    const cr = save.creditAssignment;
    const nonNegInt = v => Number.isInteger(v) && v >= 0;
    const totals = cr && cr.totals;
    const eventOk = e => e && typeof e === 'object' && !Array.isArray(e) && typeof e.reason === 'string' &&
      Array.isArray(e.keysApplied) && e.keysApplied.length <= CREDIT_BOUNDS.maxKeysPerEvent &&
      e.keysApplied.every(k => typeof k === 'string' && k) &&
      Array.isArray(e.assignments) && e.assignments.length <= CREDIT_BOUNDS.maxDecisions &&
      e.assignments.every(a => a && typeof a === 'object' && !Array.isArray(a));
    if (!cr || typeof cr !== 'object' || Array.isArray(cr) ||
      !totals || typeof totals !== 'object' || Array.isArray(totals) ||
      ['corrections', 'assignments', 'credited', 'uncredited', 'keysApplied', 'noReliable'].some(k => !nonNegInt(totals[k])) ||
      !cr.keys || typeof cr.keys !== 'object' || Array.isArray(cr.keys) || Object.keys(cr.keys).length > CREDIT_BOUNDS.maxKeys ||
      Object.values(cr.keys).some(v => !v || typeof v !== 'object' || Array.isArray(v) || !Number.isFinite(v.negative) || v.negative <= 0 ||
        !Number.isInteger(v.count) || v.count <= 0) ||
      !Array.isArray(cr.events) || cr.events.length > CREDIT_BOUNDS.maxEvents || !cr.events.every(eventOk) ||
      (cr.last !== null && cr.last !== undefined && !eventOk(cr.last))) {
      return { ok: false, error: 'Credit assignment state is invalid' };
    }
  }
  if (save.strategySelection !== undefined) {
    const st = save.strategySelection;
    const nonNegInt = v => Number.isInteger(v) && v >= 0;
    const recOk = r => r && typeof r === 'object' && !Array.isArray(r) && nonNegInt(r.success) && nonNegInt(r.failure) &&
      (r.lastTurn === null || r.lastTurn === undefined || Number.isFinite(r.lastTurn)) &&
      (r.lastAt === null || r.lastAt === undefined || typeof r.lastAt === 'string') &&
      (r.lastEvent === null || r.lastEvent === undefined || Number.isFinite(r.lastEvent));
    const globalOk = st && st.global && typeof st.global === 'object' && !Array.isArray(st.global) &&
      Object.keys(st.global).length <= 12 &&
      Object.entries(st.global).every(([k, v]) => typeof k === 'string' && k.length > 0 && k.length <= 40 && recOk(v));
    const contextsOk = st && st.contexts && typeof st.contexts === 'object' && !Array.isArray(st.contexts) &&
      Object.keys(st.contexts).length <= 32 &&
      Object.entries(st.contexts).every(([k, v]) => typeof k === 'string' && k.length > 0 && k.length <= 240 && v && typeof v === 'object' && !Array.isArray(v) &&
        v.strategies && typeof v.strategies === 'object' && !Array.isArray(v.strategies) && Object.keys(v.strategies).length <= 12 &&
        Object.entries(v.strategies).every(([f, r]) => typeof f === 'string' && f.length > 0 && f.length <= 40 && recOk(r)));
    const totals = st && st.totals;
    const totalsOk = totals && typeof totals === 'object' && !Array.isArray(totals) &&
      ['corrections', 'confirmations', 'successes', 'failures', 'noReliable'].every(k => nonNegInt(totals[k]));
    const eventOk = e => e && typeof e === 'object' && !Array.isArray(e) &&
      (e.mode === 'off' || e.mode === 'learned') && typeof e.reason === 'string' &&
      (e.family === null || e.family === undefined || typeof e.family === 'string') &&
      (e.bucket === null || e.bucket === undefined || typeof e.bucket === 'string') &&
      (e.outcome === null || e.outcome === undefined || e.outcome === 'success' || e.outcome === 'failure') &&
      Number.isFinite(e.confidence);
    const eventsOk = st && Array.isArray(st.events) && st.events.length <= 24 && st.events.every(eventOk) &&
      (st.last === null || st.last === undefined || eventOk(st.last));
    if (!st || typeof st !== 'object' || Array.isArray(st) || !totalsOk || !globalOk || !contextsOk || !eventsOk) {
      return { ok: false, error: 'Strategy selection state is invalid' };
    }
  }
  if (save.adaptiveExploration !== undefined) {
    const ex = save.adaptiveExploration;
    const nonNegInt = v => Number.isInteger(v) && v >= 0;
    const totals = ex && ex.totals;
    const totalsOk = totals && typeof totals === 'object' && !Array.isArray(totals) &&
      ['successes', 'failures', 'corrections', 'confirmations', 'noReliable'].every(k => nonNegInt(totals[k]));
    const eventOk = e => e && typeof e === 'object' && !Array.isArray(e) &&
      (e.mode === 'off' || e.mode === 'adaptive') && typeof e.reason === 'string' &&
      (e.outcome === null || e.outcome === undefined || e.outcome === 'success' || e.outcome === 'failure') &&
      Number.isFinite(e.confidence);
    const eventsOk = ex && Array.isArray(ex.events) && ex.events.length <= 24 && ex.events.every(eventOk) &&
      (ex.last === null || ex.last === undefined || eventOk(ex.last));
    if (!ex || typeof ex !== 'object' || Array.isArray(ex) || !totalsOk || !eventsOk) {
      return { ok: false, error: 'Adaptive exploration state is invalid' };
    }
  }
  if (save.metacognition !== undefined) {
    const mc = save.metacognition;
    const nonNegInt = v => Number.isInteger(v) && v >= 0;
    const totalsOk = mc && mc.totals && typeof mc.totals === 'object' && !Array.isArray(mc.totals) &&
      ['turns', 'detected', 'clean', 'flags', 'noReliable'].every(k => nonNegInt(mc.totals[k]));
    const eventOk = e => e && typeof e === 'object' && !Array.isArray(e) && typeof e.reason === 'string' &&
      Array.isArray(e.flags) && e.flags.length <= 8 && e.flags.every(f => f && typeof f === 'object' && typeof f.code === 'string') &&
      Number.isFinite(e.confidence) && Number.isFinite(e.severity);
    if (!mc || typeof mc !== 'object' || Array.isArray(mc) || !totalsOk ||
      !Array.isArray(mc.events) || mc.events.length > 24 || !mc.events.every(eventOk) ||
      (mc.last !== null && mc.last !== undefined && !eventOk(mc.last))) {
      return { ok: false, error: 'Metacognition state is invalid' };
    }
  }
  if (save.selfSupervised !== undefined) {
    const ss = save.selfSupervised;
    const nonNegInt = v => Number.isInteger(v) && v >= 0;
    const totalsOk = ss && ss.totals && typeof ss.totals === 'object' && !Array.isArray(ss.totals) &&
      ['observations', 'labeled', 'unlabeled', 'pairsObserved', 'guidance', 'corrections', 'ignoredGenerated', 'noReliable'].every(k => nonNegInt(ss.totals[k]));
    const relationsOk = ss && Array.isArray(ss.relations) && ss.relations.length <= 128 && ss.relations.every(r =>
      r && typeof r === 'object' && !Array.isArray(r) && typeof r.from === 'string' && r.from.length > 0 && r.from.length <= 40 &&
      typeof r.to === 'string' && r.to.length > 0 && r.to.length <= 40 && nonNegInt(r.count) && r.count > 0 &&
      r.sources && typeof r.sources === 'object' && !Array.isArray(r.sources));
    const observationsOk = ss && Array.isArray(ss.observations) && ss.observations.length <= 32 && ss.observations.every(o =>
      o && typeof o === 'object' && !Array.isArray(o) && typeof o.reason === 'string' && Number.isInteger(o.keyCount) && o.keyCount >= 0);
    if (!ss || typeof ss !== 'object' || Array.isArray(ss) || !totalsOk || !relationsOk || !observationsOk ||
      (ss.last !== null && ss.last !== undefined && (typeof ss.last !== 'object' || Array.isArray(ss.last)))) {
      return { ok: false, error: 'Self-supervised state is invalid' };
    }
  }
  if (save.resourceScheduler !== undefined) {
    const sc = save.resourceScheduler;
    const nonNegInt = v => Number.isInteger(v) && v >= 0;
    const totalsOk = sc && sc.totals && typeof sc.totals === 'object' && !Array.isArray(sc.totals) &&
      ['turns', 'cancelled', 'skippedStages', 'noReliable'].every(k => nonNegInt(sc.totals[k]));
    const stageOk = (r, k) => r && typeof r === 'object' && !Array.isArray(r) &&
      ['runs', 'skipped', 'successes', 'failures', 'totalWorkUnits'].every(x => nonNegInt(r[x])) && Number.isFinite(r.totalMs) && r.totalMs >= 0;
    const stagesOk = sc && sc.stages && typeof sc.stages === 'object' && !Array.isArray(sc.stages) &&
      ['retrieval', 'exploration', 'refinement', 'consolidation'].every(k => stageOk(sc.stages[k], k));
    const eventsOk = sc && Array.isArray(sc.events) && sc.events.length <= 24 && sc.events.every(e =>
      e && typeof e === 'object' && !Array.isArray(e) && typeof e.reason === 'string' && Number.isFinite(e.workUnits));
    if (!sc || typeof sc !== 'object' || Array.isArray(sc) || !totalsOk || !stagesOk || !eventsOk ||
      !['constrained', 'balanced', 'generous'].includes(sc.budgetLevel) ||
      (sc.maxWorkUnits !== null && sc.maxWorkUnits !== undefined && (!Number.isInteger(sc.maxWorkUnits) || sc.maxWorkUnits < 1 || sc.maxWorkUnits > 64))) {
      return { ok: false, error: 'Resource scheduler state is invalid' };
    }
  }
  if (save.continualEvaluation !== undefined) {
    const ce = save.continualEvaluation;
    const nonNegInt = v => Number.isInteger(v) && v >= 0;
    const totalsOk = ce && ce.totals && typeof ce.totals === 'object' && !Array.isArray(ce.totals) &&
      ['checkpoints', 'evaluations', 'regressions', 'rollbacks', 'autoCheckpoints', 'autoEvaluations', 'noReliable'].every(k => nonNegInt(ce.totals[k]));
    const checkpointOk = c => c && typeof c === 'object' && !Array.isArray(c) &&
      typeof c.checkpointId === 'string' && c.checkpointId.length > 0 && c.checkpointId.length <= 80 &&
      typeof c.label === 'string' && typeof c.createdAt === 'string' && c.payload && typeof c.payload === 'object' && !Array.isArray(c.payload) &&
      c.summary && typeof c.summary === 'object' && Array.isArray(c.tasks) && c.tasks.length <= 6 &&
      c.tasks.every(t => t && typeof t === 'object' && typeof t.input === 'string' && typeof t.expectedReply === 'string' && t.input.length <= 200 && t.expectedReply.length <= 200);
    const evaluationOk = e => e && typeof e === 'object' && !Array.isArray(e) &&
      typeof e.reason === 'string' && (e.checkpointId === null || e.checkpointId === undefined || typeof e.checkpointId === 'string') &&
      Number.isFinite(e.delta ?? 0) && (e.current === undefined || typeof e.current === 'object') && (e.baseline === undefined || typeof e.baseline === 'object');
    const checkpoints = Array.isArray(ce?.checkpoints) ? ce.checkpoints : null;
    if (!ce || typeof ce !== 'object' || Array.isArray(ce) || !totalsOk || !nonNegInt(ce.updates) ||
      !Array.isArray(checkpoints) || checkpoints.length > 3 || !checkpoints.every(checkpointOk) ||
      !Array.isArray(ce.evaluations) || ce.evaluations.length > 16 || !ce.evaluations.every(evaluationOk) ||
      (ce.lastEvaluation !== null && ce.lastEvaluation !== undefined && !evaluationOk(ce.lastEvaluation)) ||
      (ce.lastRollback !== null && ce.lastRollback !== undefined && typeof ce.lastRollback !== 'object') ||
      (ce.lastCheckpoint !== null && ce.lastCheckpoint !== undefined && typeof ce.lastCheckpoint !== 'object')) {
      return { ok: false, error: 'Continual evaluation state is invalid' };
    }
  }
  if (save.neurochemistry !== undefined) {
    const nc = save.neurochemistry;
    const plain = v => v && typeof v === 'object' && !Array.isArray(v);
    const inRange = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
    const nonNegInt = v => Number.isInteger(v) && v >= 0;
    const levelsOk = nc && plain(nc.tonic) && plain(nc.phasic) &&
      inRange(nc.tonic.dopamine, 0, 1) && inRange(nc.tonic.serotonin, 0, 1) &&
      inRange(nc.tonic.acetylcholine, 0, 1) && inRange(nc.tonic.norepinephrine, 0, 1) &&
      inRange(nc.phasic.dopamine, -1, 1) && inRange(nc.phasic.norepinephrine, 0, 1) &&
      inRange(nc.expectedReward, -1, 1) && inRange(nc.learningRate, 0, 1);
    const totalsOk = plain(nc?.totals) && ['ticks', 'updates', 'encodings', 'confirmations', 'corrections', 'resets', 'ignored'].every(k => nonNegInt(nc.totals[k]));
    const eventsOk = Array.isArray(nc?.events) && nc.events.length <= 24 && nc.events.every(e => plain(e) && typeof e.type === 'string' && e.type.length <= 32);
    if (!plain(nc) || !levelsOk || !totalsOk || !eventsOk || (nc.last !== null && nc.last !== undefined && !plain(nc.last))) {
      return { ok: false, error: 'Neurochemistry state is invalid' };
    }
  }
  if (save.history !== undefined) {
    const historyError = validateHistoryState(save.history);
    if (historyError) return { ok: false, error: historyError };
  }
  if (save.knowledge !== undefined) {
    const knowledgeError = validateKnowledgeState(save.knowledge);
    if (knowledgeError) return { ok: false, error: knowledgeError };
  }
  if (save.dreams !== undefined) {
    const dreamError = validateDreamState(save.dreams);
    if (dreamError) return { ok: false, error: dreamError };
  }
  if (!save.settings || typeof save.settings !== 'object') return { ok: false, error: 'Settings are invalid' };
  const modes = ['on', 'off', 'frozen', 'shuffled'];
  if (!modes.includes(save.settings.neuralMode)) save.settings.neuralMode = 'on';
  save.settings.features = normalizeFeatureFlags(save.settings.features);
  return { ok: true };
}

// Idempotent migration. Returns a new object; the input is never mutated.
export function migrateSave(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Cannot migrate: save is not an object');
  let originalVersion = raw.version ?? null;
  let working;
  const steps = [];
  if (raw.format === LEGACY_UPSTREAM_FORMAT) {
    working = adaptUpstream(clone(raw));
    steps.push('upstream-pnb->v1');
    originalVersion = 'upstream';
  } else if (raw.format === SAVE_FORMAT) {
    working = clone(raw);
  } else {
    throw new Error('Unknown save format');
  }
  if (working.version === 1) { working = v1to2(working); steps.push('v1->v2'); }
  if (working.version === 2) { working = v2to3(working); steps.push('v2->v3'); }
  if (working.version === 3) { working = v3to4(working); steps.push('v3->v4'); }
  if (working.version !== SAVE_VERSION) throw new Error('Unsupported save version ' + working.version);
  // Merge migration steps without duplicating them on repeated calls.
  const priorSteps = Array.isArray(working.migration?.steps) ? working.migration.steps : [];
  const mergedSteps = [...new Set([...priorSteps, ...steps])];
  working.migration = { ...(working.migration || {}), steps: mergedSteps, migrated: mergedSteps.length > 0 };
  const check = validateSave(working);
  if (!check.ok) throw new Error('Migrated save is invalid: ' + check.error);
  if (!working.created) working.created = new Date().toISOString();
  return { save: working, migrated: steps.length > 0, originalVersion, steps };
}

// Migration with explicit rollback to the untouched original save.
export function migrateWithRollback(raw) {
  const original = clone(raw);
  try {
    const result = migrateSave(raw);
    return { ...result, original, rollback: () => clone(original) };
  } catch (error) {
    return { save: null, migrated: false, error: error.message, original, rollback: () => clone(original) };
  }
}

// Richness score used to stop a less-developed save from replacing a richer one.
export function developmentScore(save) {
  if (!save || typeof save !== 'object') return 0;
  const records = save.experiences?.records || [];
  let score = 0;
  for (const r of records) {
    score += 1000;
    score += Math.min(200, (r.support || 1) * 10);
    score += Math.max(0, (r.revisions?.length || 1) - 1) * 25;
    score += (r.guidance?.length || 0) * 15;
    score += (r.corrections?.length || 0) * 30;
  }
  score += (save.unfamiliar?.length || 0) * 5;
  score += Math.min(200, Math.max(0, save.selfGeneratedTurns || 0));
  const tk = save.tokenizer || {};
  score += (tk.tokens?.length || 0) * 2;
  score += (tk.merges?.length || 0) * 5;
  const neural = save.neural || {};
  score += (neural.readout?.length || 0) * 20;
  score += Math.min(500, Math.floor((neural.spikes || 0) / 50));
  score += (save.chat?.length || 0);
  return score;
}

export function shouldReplace(existing, incoming) {
  if (!existing) return { allow: true, reason: 'no-existing-save', existingScore: 0, incomingScore: developmentScore(incoming) };
  const e = developmentScore(existing), i = developmentScore(incoming);
  if (i < e) return { allow: false, reason: 'less-developed', existingScore: e, incomingScore: i };
  return { allow: true, reason: i > e ? 'richer' : 'equal', existingScore: e, incomingScore: i };
}

export function exportBackup(save, options = {}) {
  const check = validateSave(save);
  if (!check.ok) throw new Error('Cannot export invalid save: ' + check.error);
  const rawNow = options && options.now !== undefined ? options.now : new Date().toISOString();
  const savedAt = rawNow instanceof Date ? rawNow.toISOString() : String(rawNow);
  return JSON.stringify({ ...save, savedAt }, null, 1);
}

// Parse + migrate + validate. Throws on corrupt data; callers keep old state.
export function importBackup(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { throw new Error('Backup is not valid JSON'); }
  return migrateSave(raw);
}

export class MemoryBackend {
  constructor() { this.map = new Map(); this.failNextSet = false; }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { if (this.failNextSet) { this.failNextSet = false; throw new Error('Simulated write failure'); } this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}

// Durable save slot with rollback and richness protection.
export class BrainStorage {
  constructor(backend = MemoryBackend()) {
    this.backend = backend;
    this.currentKey = 'pnznext.current';
    this.previousKey = 'pnznext.previous';
    // Cache the score and raw text of the save we last wrote or loaded. The
    // next save can reuse it instead of parsing and migrating the old save
    // again just to compare richness.
    this._lastRaw = null;
    this._lastScore = null;
  }

  load() {
    const currentRaw = this.backend.getItem(this.currentKey);
    if (!currentRaw) return { ok: false, reason: 'empty', save: null };
    try {
      const res = migrateSave(JSON.parse(currentRaw));
      this._lastRaw = currentRaw;
      this._lastScore = developmentScore(res.save);
      return { ok: true, save: res.save, migrated: res.migrated, steps: res.steps, fromBackup: false };
    } catch (error) {
      const prevRaw = this.backend.getItem(this.previousKey);
      if (prevRaw) {
        try {
          const res = migrateSave(JSON.parse(prevRaw));
          return { ok: true, save: res.save, migrated: true, steps: res.steps, fromBackup: true, warning: 'Current save was unreadable; previous save restored: ' + error.message };
        } catch { /* fall through */ }
      }
      return { ok: false, reason: 'corrupt', error: error.message, save: null };
    }
  }

  // Save with richness guard and atomic rollback on write failure.
  save(save, { force = false } = {}) {
    const check = validateSave(save);
    if (!check.ok) return { ok: false, reason: 'invalid', error: check.error };
    const oldRaw = this.backend.getItem(this.currentKey);
    let existing = null;
    let existingScore = null;
    if (oldRaw) {
      if (oldRaw === this._lastRaw && this._lastScore !== null) {
        existingScore = this._lastScore;
      } else {
        try { existing = migrateSave(JSON.parse(oldRaw)).save; } catch { existing = null; }
        if (existing) existingScore = developmentScore(existing);
      }
    }
    const currentScore = developmentScore(save);
    if (!force && existingScore !== null && currentScore < existingScore) {
      return { ok: false, reason: 'less-developed', existingScore, incomingScore: currentScore };
    }
    const payload = JSON.stringify(save);
    try {
      if (oldRaw) this.backend.setItem(this.previousKey, oldRaw);
      this.backend.setItem(this.currentKey, payload);
    } catch (error) {
      // Roll back the current slot to its previous contents.
      try {
        if (oldRaw) this.backend.setItem(this.currentKey, oldRaw);
        else this.backend.removeItem(this.currentKey);
      } catch { /* backend is unusable */ }
      return { ok: false, reason: 'write-failed', error: error.message };
    }
    this._lastRaw = payload;
    this._lastScore = currentScore;
    return { ok: true, previous: existingScore, current: currentScore };
  }

  // Import a backup through the same richness guard.
  importText(text, existingSave = null, { force = false } = {}) {
    const res = migrateSave(JSON.parse(text));
    if (existingSave && !force) {
      const guard = shouldReplace(existingSave, res.save);
      if (!guard.allow) return { ok: false, reason: guard.reason, ...guard, save: res.save };
    }
    return { ok: true, save: res.save, steps: res.steps, migrated: res.migrated };
  }
}

export { SNN };
