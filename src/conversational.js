// Conversational learning: bounded, persisted language state learned from
// ordinary owner chat. Pure helpers only; no network access and no fixed reply
// sentence frames. Reply wording for every reply kind is learned from the
// owner or from owner-taught statements; when a kind has no learned wording
// the UI shows SYSTEM_NOTICE_TEXT.

import { extractFactFromStatement, isQuestionLike, hasNegationCue, contentTokens, isTimeModifierWord } from './facts.js';

export const SYSTEM_NOTICE_TEXT = "The system doesn't know how to respond. Double-tap to teach it";

export const REPLY_KINDS = Object.freeze(['answer', 'does-not-know', 'conflicts', 'refused', 'clarified', 'tense-only', 'unparsed', 'explanation', 'acknowledge', 'greeting', 'feeling']);

export const CONVERSATION_BOUNDS = Object.freeze({
  maxWords: 1200,
  maxForms: 512,
  maxPatterns: 160,
  maxFavorites: 8,
  maxCorrections: 32,
  maxEvents: 24,
  maxPhraseSamples: 24,
  minStyleTurns: 3
});

const WORD_RE = /[\p{L}][\p{L}'-]*/gu;
export const FUNCTION_WORDS = new Set([
  'a', 'an', 'the', 'this', 'that', 'these', 'those', 'is', 'are', 'was', 'were', 'be', 'been',
  'being', 'am', 'do', 'does', 'did', 'has', 'have', 'had', 'can', 'could', 'would', 'should',
  'will', 'shall', 'may', 'might', 'must', 'what', 'which', 'who', 'whom', 'whose', 'where',
  'when', 'why', 'how', 'i', 'you', 'he', 'she', 'it', 'we', 'they', 'me', 'him', 'her', 'us',
  'them', 'my', 'your', 'his', 'its', 'our', 'their', 'to', 'of', 'in', 'on', 'at', 'by', 'for',
  'with', 'from', 'and', 'or', 'but', 'not', 'no', 'yes', 'if', 'then', 'so', 'as', 'about',
  'into', 'over', 'under', 'near', 'beside', 'inside', 'outside', 'there', 'here', 'very',
  'really', 'just', 'too', 'also', 'please', 'tell', 'me', 'know', 'let', 's'
]);
const FAVORITE_STOP = new Set([
  ...FUNCTION_WORDS, 'like', 'really', 'thing', 'things', 'have', 'been', 'will', 'would', 'could',
  'should', 'about', 'there', 'their', 'they', 'them', 'this', 'that', 'with', 'from', 'what',
  'when', 'where', 'which', 'just', 'then', 'than', 'some', 'more', 'most', 'very', 'much',
  'many', 'make', 'made', 'does', 'done', 'into', 'onto', 'over', 'also', 'because', 'again'
]);

const DEFAULT_STYLE = Object.freeze({ capitalization: 'sentence', punctuation: '.', learned: false });

function isObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function clampInt(v, min, max, fallback = 0) {
  return Number.isFinite(v) ? Math.max(min, Math.min(max, Math.trunc(v))) : fallback;
}
function cleanText(v, max = 240) {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}
function wordTokens(text) {
  return String(text ?? '').toLowerCase().match(WORD_RE) || [];
}

export function emptyConversationState() {
  return {
    version: 1,
    turns: 0,
    ownerMessages: 0,
    words: {},
    forms: { plural: {}, verb: {} },
    learnedForms: [],
    patterns: { statement: {}, question: {} },
    tone: { periods: 0, exclamations: 0, questions: 0, lowercaseStarts: 0, uppercaseStarts: 0, totalWords: 0, emoji: 0 },
    style: { ...DEFAULT_STYLE },
    favoriteWords: [],
    phraseSamples: [],
    replyKinds: Object.fromEntries(REPLY_KINDS.map(kind => [kind, { wordings: [], taughtCount: 0, shownNotices: 0, used: 0 }])),
    passiveFacts: 0,
    explicitTeachLines: 0,
    corrections: [],
    correctionCount: 0,
    clarifications: { asked: 0, answered: 0, unresolved: 0 },
    pendingClarification: null,
    lastFact: null,
    events: []
  };
}

export function restoreConversationState(raw) {
  const clean = emptyConversationState();
  if (!isObject(raw)) return clean;
  clean.turns = clampInt(raw.turns, 0, 1000000);
  clean.ownerMessages = clampInt(raw.ownerMessages, 0, 1000000);
  const words = isObject(raw.words) ? raw.words : {};
  for (const key of Object.keys(words).slice(0, CONVERSATION_BOUNDS.maxWords)) {
    const w = cleanText(key, 60).toLowerCase();
    if (!w) continue;
    const e = isObject(words[key]) ? words[key] : {};
    clean.words[w] = {
      count: clampInt(e.count, 1, 1000000, 1),
      firstTurn: clampInt(e.firstTurn, 0, 1000000),
      lastTurn: clampInt(e.lastTurn, 0, 1000000)
    };
  }
  const plural = isObject(raw.forms?.plural) ? raw.forms.plural : {};
  for (const key of Object.keys(plural).slice(0, CONVERSATION_BOUNDS.maxForms)) {
    const k = cleanText(key, 60).toLowerCase(), v = cleanText(plural[key], 60).toLowerCase();
    if (k && v) clean.forms.plural[k] = v;
  }
  const verb = isObject(raw.forms?.verb) ? raw.forms.verb : {};
  for (const key of Object.keys(verb).slice(0, CONVERSATION_BOUNDS.maxForms)) {
    const k = cleanText(key, 60).toLowerCase(), v = cleanText(verb[key], 60).toLowerCase();
    if (k && v) clean.forms.verb[k] = v;
  }
  clean.learnedForms = (Array.isArray(raw.learnedForms) ? raw.learnedForms : []).filter(isObject)
    .slice(-CONVERSATION_BOUNDS.maxForms).map(f => ({
      form: cleanText(f.form, 60).toLowerCase(), base: cleanText(f.base, 60).toLowerCase(),
      type: f.type === 'verb' ? 'verb' : 'plural'
    })).filter(f => f.form && f.base);
  for (const type of ['statement', 'question']) {
    const src = isObject(raw.patterns?.[type]) ? raw.patterns[type] : {};
    for (const key of Object.keys(src).slice(0, CONVERSATION_BOUNDS.maxPatterns)) {
      const k = cleanText(key, 160), n = clampInt(src[key], 1, 1000000, 1);
      if (k) clean.patterns[type][k] = n;
    }
  }
  const tone = isObject(raw.tone) ? raw.tone : {};
  for (const key of Object.keys(clean.tone)) clean.tone[key] = clampInt(tone[key], 0, 100000000);
  const style = isObject(raw.style) ? raw.style : {};
  clean.style = {
    capitalization: ['lower', 'upper', 'sentence', 'keep'].includes(style.capitalization) ? style.capitalization : 'sentence',
    punctuation: ['.', '!', '?', ''].includes(style.punctuation) ? style.punctuation : '.',
    learned: !!style.learned
  };
  clean.favoriteWords = (Array.isArray(raw.favoriteWords) ? raw.favoriteWords : [])
    .map(w => cleanText(w, 40).toLowerCase()).filter(Boolean).slice(0, CONVERSATION_BOUNDS.maxFavorites);
  clean.phraseSamples = (Array.isArray(raw.phraseSamples) ? raw.phraseSamples : [])
    .map(s => cleanText(s, 160)).filter(Boolean).slice(-CONVERSATION_BOUNDS.maxPhraseSamples);
  for (const kind of REPLY_KINDS) {
    const src = isObject(raw.replyKinds?.[kind]) ? raw.replyKinds[kind] : {};
    const entry = { wordings: [], taughtCount: clampInt(src.taughtCount, 0, 1000000), shownNotices: clampInt(src.shownNotices, 0, 1000000), used: clampInt(src.used, 0, 1000000) };
    entry.wordings = (Array.isArray(src.wordings) ? src.wordings : []).filter(isObject).slice(-4).map(w => ({
      text: cleanText(w.text), at: typeof w.at === 'string' ? w.at.slice(0, 80) : '',
      turn: clampInt(w.turn, 0, 1000000), source: cleanText(w.source, 40) || 'teach',
      input: cleanText(w.input, 240)
    })).filter(w => w.text);
    clean.replyKinds[kind] = entry;
  }
  clean.passiveFacts = clampInt(raw.passiveFacts, 0, 1000000);
  clean.explicitTeachLines = clampInt(raw.explicitTeachLines, 0, 1000000);
  clean.corrections = (Array.isArray(raw.corrections) ? raw.corrections : []).filter(isObject)
    .slice(-CONVERSATION_BOUNDS.maxCorrections).map(c => JSON.parse(JSON.stringify(c)));
  clean.correctionCount = clampInt(raw.correctionCount, 0, 1000000, clean.corrections.length);
  const clar = isObject(raw.clarifications) ? raw.clarifications : {};
  clean.clarifications = {
    asked: clampInt(clar.asked, 0, 1000000),
    answered: clampInt(clar.answered, 0, 1000000),
    unresolved: clampInt(clar.unresolved, 0, 1000000)
  };
  if (isObject(raw.pendingClarification) && cleanText(raw.pendingClarification.raw)) {
    clean.pendingClarification = {
      raw: cleanText(raw.pendingClarification.raw), reason: cleanText(raw.pendingClarification.reason, 40) || 'ambiguous',
      question: cleanText(raw.pendingClarification.question, 240),
      askedAt: typeof raw.pendingClarification.askedAt === 'string' ? raw.pendingClarification.askedAt.slice(0, 80) : '',
      turn: clampInt(raw.pendingClarification.turn, 0, 1000000)
    };
  }
  if (isObject(raw.lastFact)) {
    const fact = isObject(raw.lastFact.fact) ? raw.lastFact.fact : {};
    if (cleanText(fact.subject) && cleanText(fact.relation) && cleanText(fact.object)) {
      clean.lastFact = {
        fact: {
          subject: cleanText(fact.subject), relation: cleanText(fact.relation, 40), object: cleanText(fact.object),
          wording: cleanText(fact.wording), kind: cleanText(fact.kind, 20) || 'statement',
          ...(fact.polarity === 'negative' ? { polarity: 'negative' } : {}),
          subjectKey: cleanText(fact.subjectKey, 120)
        },
        recordId: cleanText(raw.lastFact.recordId, 60) || null,
        source: cleanText(raw.lastFact.source, 40) || 'passive',
        turn: clampInt(raw.lastFact.turn, 0, 1000000),
        at: typeof raw.lastFact.at === 'string' ? raw.lastFact.at.slice(0, 80) : ''
      };
    }
  }
  clean.events = (Array.isArray(raw.events) ? raw.events : []).filter(isObject).slice(-CONVERSATION_BOUNDS.maxEvents)
    .map(e => ({ type: cleanText(e.type, 40), turn: clampInt(e.turn, 0, 1000000), at: typeof e.at === 'string' ? e.at.slice(0, 80) : '', detail: cleanText(e.detail, 120) }));
  return clean;
}

function addPattern(map, key) {
  if (!key) return;
  map[key] = Math.min(1000000, (map[key] || 0) + 1);
  const keys = Object.keys(map);
  if (keys.length > CONVERSATION_BOUNDS.maxPatterns) {
    let victim = null, victimScore = Infinity;
    for (const k of keys) {
      const score = map[k] * 1e6 + k.length;
      if (score < victimScore) { victimScore = score; victim = k; }
    }
    if (victim) delete map[victim];
  }
}

function patternKey(text) {
  const tokens = wordTokens(text).slice(0, 18);
  if (!tokens.length) return '';
  const out = [];
  let lastName = '';
  for (const t of tokens) {
    const slot = FUNCTION_WORDS.has(t) ? t : '<w>';
    if (slot === '<w>' && lastName === '<w>') continue;
    out.push(slot);
    lastName = slot;
  }
  return out.join(' ');
}

export function recognizedPattern(state, text) {
  const key = patternKey(text);
  if (!key) return { recognized: false, count: 0, type: null, key };
  const q = state?.patterns?.question?.[key] || 0;
  const s = state?.patterns?.statement?.[key] || 0;
  if (q >= s && q > 0) return { recognized: true, count: q, type: 'question', key };
  if (s > 0) return { recognized: true, count: s, type: 'statement', key };
  return { recognized: false, count: 0, type: null, key };
}

function refreshForms(state) {
  const words = state.words || {};
  const plural = {}, verb = {}, learned = [];
  const stems = new Set(Object.keys(words));
  for (const w of Object.keys(words)) {
    if (w.length < 4) continue;
    if (w.endsWith('ies') && w.length > 4) stems.add(w.slice(0, -3) + 'y');
    if (w.endsWith('es') && w.length > 4) { stems.add(w.slice(0, -2)); stems.add(w.slice(0, -1)); }
    else if (w.endsWith('s') && !w.endsWith('ss')) stems.add(w.slice(0, -1));
    if (w.endsWith('ing') && w.length > 5) {
      const stem = w.slice(0, -3);
      stems.add(stem); stems.add(stem + 'e');
      if (/([b-df-hj-np-tv-z])\1$/.test(stem)) stems.add(stem.slice(0, -1));
    }
    if (w.endsWith('ed') && w.length > 4) {
      const stem = w.slice(0, -2);
      stems.add(stem); stems.add(stem + 'e');
      if (/([b-df-hj-np-tv-z])\1$/.test(stem)) stems.add(stem.slice(0, -1));
    }
  }
  const knownBase = base => !!words[base] || stems.has(base) || Object.values(plural).includes(base) || Object.values(verb).includes(base);
  const add = (form, base, type) => {
    if (FUNCTION_WORDS.has(form) || FUNCTION_WORDS.has(base)) return;
    if (form === base || form.length < 3 || base.length < 3) return;
    if (!words[form] || !knownBase(base)) return;
    if (type === 'plural') { plural[form] = base; learned.push({ form, base, type }); }
    else { verb[form] = base; learned.push({ form, base, type }); }
  };
  for (const w of Object.keys(words)) {
    if (w.length < 4) continue;
    if (isTimeModifierWord(w)) continue;
    if (w.endsWith('ies') && w.length > 4) add(w, w.slice(0, -3) + 'y', 'plural');
    else if (w.endsWith('es') && w.length > 4) {
      add(w, w.slice(0, -2), 'plural');
      add(w, w.slice(0, -1), 'plural');
    } else if (w.endsWith('s') && !w.endsWith('ss')) add(w, w.slice(0, -1), 'plural');
  }
  for (const w of Object.keys(words)) {
    if (w.length < 4) continue;
    if (isTimeModifierWord(w)) continue;
    if (w.endsWith('ing') && w.length > 5) {
      const stem = w.slice(0, -3);
      add(w, stem, 'verb');
      if (/([b-df-hj-np-tv-z])\1$/.test(stem)) add(w, stem.slice(0, -1), 'verb');
      add(w, stem + 'e', 'verb');
    }
    if (w.endsWith('ed') && w.length > 4) {
      const stem = w.slice(0, -2);
      add(w, stem, 'verb');
      if (/([b-df-hj-np-tv-z])\1$/.test(stem)) add(w, stem.slice(0, -1), 'verb');
      add(w, stem + 'e', 'verb');
    }
  }
  learned.sort((a, b) => a.form.localeCompare(b.form) || a.type.localeCompare(b.type));
  state.forms = { plural, verb };
  state.learnedForms = learned.slice(-CONVERSATION_BOUNDS.maxForms);
}

// Replace only owner-observed inflected forms with their observed base form.
// Unknown words are never guessed or rewritten.
export function normalizeWithLearnedForms(text, state) {
  const src = String(text ?? '');
  if (!state?.forms) return src;
  const plural = state.forms.plural || {}, verb = state.forms.verb || {};
  return src.replace(WORD_RE, tok => {
    const lower = tok.toLowerCase();
    if (plural[lower] && (tok === lower || tok === tok[0].toUpperCase() + lower.slice(1))) return plural[lower];
    if (verb[lower] && (tok === lower || tok === tok[0].toUpperCase() + lower.slice(1))) return verb[lower];
    return tok;
  });
}

function refreshStyle(state) {
  const t = state.tone;
  const total = Math.max(1, t.periods + t.exclamations + t.questions);
  const words = Object.keys(state.words || {});
  const favorites = words
    .filter(w => w.length >= 4 && !FAVORITE_STOP.has(w) && !/^\d+$/.test(w))
    .map(w => ({ w, count: state.words[w].count || 0 }))
    .filter(x => x.count >= 2)
    .sort((a, b) => b.count - a.count || a.w.localeCompare(b.w))
    .slice(0, CONVERSATION_BOUNDS.maxFavorites)
    .map(x => x.w);
  state.favoriteWords = favorites;
  if (state.ownerMessages < CONVERSATION_BOUNDS.minStyleTurns) {
    state.style = { ...DEFAULT_STYLE };
    return;
  }
  const starts = t.lowercaseStarts + t.uppercaseStarts;
  const capitalization = starts >= 3 && t.lowercaseStarts / starts >= 0.6 ? 'lower'
    : (starts >= 3 && t.uppercaseStarts / starts >= 0.6 ? 'upper' : 'sentence');
  let punctuation = '.';
  const statementPunct = [['.', t.periods], ['!', t.exclamations]].sort((a, b) => b[1] - a[1]);
  if (statementPunct[0][1] > 0) punctuation = statementPunct[0][0];
  state.style = { capitalization, punctuation, learned: true, samples: state.ownerMessages };
}

// Observe one real owner message. Updates words, observed inflections,
// sentence/question skeletons, tone and reply style. Never touches facts.
export function observeOwnerMessage(state, raw, { turn = 0, at = '' } = {}) {
  const next = state || emptyConversationState();
  const text = cleanText(raw, 2000);
  if (!text) return next;
  next.turns += 1;
  next.ownerMessages += 1;
  const tokens = wordTokens(text);
  const unique = new Set(tokens);
  for (const w of unique) {
    if (w.length < 2 && !/^\p{L}$/u.test(w)) continue;
    let entry = next.words[w];
    if (!entry) {
      if (Object.keys(next.words).length >= CONVERSATION_BOUNDS.maxWords) {
        let victim = null, score = Infinity;
        for (const k of Object.keys(next.words)) {
          const e = next.words[k];
          const s = (e.count || 1) * 1e8 + (e.lastTurn || 0);
          if (s < score) { score = s; victim = k; }
        }
        if (victim) delete next.words[victim];
      }
      entry = { count: 0, firstTurn: turn, lastTurn: turn };
      next.words[w] = entry;
    }
    entry.count = Math.min(1000000, entry.count + 1);
    entry.lastTurn = turn;
  }
  refreshForms(next);
  const q = isQuestionLike(text) || /\?\s*$/.test(text) || /^(?:what|which|who|whom|whose|where|when|why|how|is|are|was|were|do|does|did|can|could|would|should|will|has|have|am)\b/i.test(text);
  addPattern(q ? next.patterns.question : next.patterns.statement, patternKey(text));
  next.phraseSamples.push(text);
  if (next.phraseSamples.length > CONVERSATION_BOUNDS.maxPhraseSamples) next.phraseSamples.shift();
  const trimmed = text.replace(/[\s.!?]+$/g, '');
  const tail = text.trim().slice(-1);
  if (tail === '.') next.tone.periods += 1;
  else if (tail === '!') next.tone.exclamations += 1;
  else if (tail === '?') next.tone.questions += 1;
  const firstAlpha = (text.match(/\p{L}/u) || [''])[0];
  if (firstAlpha) {
    if (firstAlpha === firstAlpha.toLowerCase()) next.tone.lowercaseStarts += 1;
    else next.tone.uppercaseStarts += 1;
  }
  next.tone.totalWords += tokens.length;
  next.tone.emoji += (text.match(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/gu) || []).length;
  void trimmed;
  refreshStyle(next);
  next.events.push({ type: q ? 'owner-question' : 'owner-statement', turn, at, detail: text.slice(0, 80) });
  if (next.events.length > CONVERSATION_BOUNDS.maxEvents) next.events.shift();
  return next;
}

export function composeOwnerReply(state, text, { question = false, input = '' } = {}) {
  let base = cleanText(text, 360).replace(/[\s.!?]+$/g, '');
  if (!base) base = '';
  const style = state?.style || DEFAULT_STYLE;
  const learned = !!(style.learned && state?.ownerMessages >= CONVERSATION_BOUNDS.minStyleTurns);
  if (base) {
    if (learned && style.capitalization === 'lower') base = base.toLowerCase();
    else if (learned && style.capitalization === 'upper') base = base.toUpperCase();
    else base = base.charAt(0).toUpperCase() + base.slice(1);
  }
  if (question) return base + '?';
  const tail = learned && typeof style.punctuation === 'string' ? style.punctuation : '.';
  return base + (tail || '.');
}

export function styleCheck(state, replyText) {
  const style = state?.style || DEFAULT_STYLE;
  const text = cleanText(replyText, 400);
  if (!text) return { match: false, punctuation: false, capitalization: false, vocabulary: false };
  const learned = !!(style.learned && state?.ownerMessages >= CONVERSATION_BOUNDS.minStyleTurns);
  const tail = text.slice(-1);
  const punctExpected = learned ? (style.punctuation || '.') : '.';
  const punctuation = tail === punctExpected;
  const first = (text.match(/\p{L}/u) || [''])[0];
  let capitalization = true;
  if (learned && style.capitalization === 'lower') capitalization = first === first.toLowerCase();
  else if (learned && style.capitalization === 'upper') capitalization = first === first.toUpperCase();
  else capitalization = first === first.toUpperCase();
  const favorites = state?.favoriteWords || [];
  const replyWords = new Set(wordTokens(text));
  const vocabulary = favorites.length ? favorites.some(w => replyWords.has(w)) : false;
  return { match: punctuation && capitalization, punctuation, capitalization, vocabulary };
}

export function normalizeReplyKind(kind) {
  const k = String(kind ?? '').toLowerCase().replace(/[^a-z-]+/g, '-').replace(/^-+|-+$/g, '');
  if (REPLY_KINDS.includes(k)) return k;
  if (k === 'answer' || k === 'reply' || k === 'answered') return 'answer';
  if (k === 'doesnt-know' || k === 'does-not-know' || k === 'unknown' || k === 'dont-know' || k === 'abstained') return 'does-not-know';
  if (k === 'conflict' || k === 'conflicts' || k === 'clash' || k === 'clashes') return 'conflicts';
  if (k === 'refuse' || k === 'refusal' || k === 'refused') return 'refused';
  if (k === 'clarify' || k === 'clarification' || k === 'clarified' || k === 'clarifying-question') return 'clarified';
  if (k === 'tense' || k === 'tense-only' || k === 'current-state' || k === 'present-state-only') return 'tense-only';
  if (k === 'unparsed' || k === 'unparsed-question' || k === 'not-understood') return 'unparsed';
  if (k === 'explanation' || k === 'explain' || k === 'why') return 'explanation';
  return null;
}

export function canonicalReplyKind(msg) {
  if (!msg || msg.role !== 'brain') return null;
  if (msg.replyKindCanonical && REPLY_KINDS.includes(msg.replyKindCanonical)) return msg.replyKindCanonical;
  const rk = String(msg.replyKind || '');
  if (msg.kind === 'status') {
    if (msg.conflict || /^(?:fact-conflict|category-conflict|quantifier-conflict|estimate-conflict)$/.test(rk) || /cycle|loop/.test(rk)) return 'conflicts';
    if (msg.refused || /refus/.test(rk)) return 'refused';
    if (msg.tenseOnly || rk === 'present-state-only') return 'tense-only';
    if (msg.pendingClarification || rk === 'clarification-question') return 'clarified';
    // A turn keeps its own reply kind when it is one of the kinds that can be
    // taught through a real correction. Only genuinely unknown or unparsed turns
    // fall back to does-not-know.
    if (rk === 'greeting' || rk === 'feeling' || rk === 'acknowledge') {
      return rk;
    }
    if (msg.abstained || rk === 'unsupported-question' || rk === 'insufficient-language' || rk === 'does-not-know') {
      return (msg.abstentionReason === 'unparsed-question') ? 'unparsed' : 'does-not-know';
    }
    return null;
  }
  if (msg.kind === 'generated') {
    if (msg.explanation || rk === 'explanation') return 'explanation';
    if (msg.conflict) return 'conflicts';
    if (msg.refused) return 'refused';
    if (msg.tenseOnly || rk === 'present-state-only') return 'tense-only';
    if (msg.pendingClarification || rk === 'clarification-question') return 'clarified';
    if (msg.abstained) return (msg.abstentionReason === 'unparsed-question') ? 'unparsed' : 'does-not-know';
    return 'answer';
  }
  return null;
}

export function replyKindWording(state, kind) {
  const k = normalizeReplyKind(kind);
  const list = k ? state?.replyKinds?.[k]?.wordings : null;
  return Array.isArray(list) && list.length ? list[list.length - 1].text : '';
}

export function teachReplyKind(state, kind, text, { at = '', turn = 0, source = 'teach', input = '' } = {}) {
  const k = normalizeReplyKind(kind);
  const wording = cleanText(text, 240);
  if (!k) return { ok: false, reason: 'unknown-reply-kind' };
  if (!wording) return { ok: false, reason: 'empty-wording' };
  const entry = state.replyKinds[k] || (state.replyKinds[k] = { wordings: [], taughtCount: 0, shownNotices: 0, used: 0 });
  entry.wordings.push({ text: wording, at, turn, source: cleanText(source, 40) || 'teach', input: cleanText(input, 240) });
  if (entry.wordings.length > 4) entry.wordings.shift();
  entry.taughtCount += 1;
  state.events.push({ type: 'reply-kind-taught', turn, at, detail: k + ': ' + wording.slice(0, 70) });
  if (state.events.length > CONVERSATION_BOUNDS.maxEvents) state.events.shift();
  return { ok: true, kind: k, wording };
}

export function noteKindNotice(state, kind, raw = '') {
  const k = normalizeReplyKind(kind);
  if (!k) return '';
  if (!state || !state.replyKinds || !state.replyKinds[k]) return '';
  const list = Array.isArray(state.replyKinds[k].wordings) ? state.replyKinds[k].wordings : [];
  const curWords = new Set((String(raw || '').toLowerCase().match(/[a-z]+/g) || []).filter(w => !FUNCTION_WORDS.has(w) && w.length >= 3));
  let wording = '';
  if (k === 'does-not-know') {
    for (let i = list.length - 1; i >= 0; i--) {
      const taughtWords = new Set((String(list[i]?.input || '').toLowerCase().match(/[a-z]+/g) || []).filter(w => !FUNCTION_WORDS.has(w) && w.length >= 3));
      if (taughtWords.size === 0) continue;
      if (![...curWords].some(w => taughtWords.has(w))) continue;
      wording = String(list[i]?.text || '').trim();
      if (wording) break;
    }
  } else {
    wording = replyKindWording(state, k);
  }
  if (wording) {
    state.replyKinds[k].used = Math.min(1000000, (state.replyKinds[k].used || 0) + 1);
    return wording;
  }
  state.replyKinds[k].shownNotices = Math.min(1000000, (state.replyKinds[k].shownNotices || 0) + 1);
  return '';
}

export function isQuestionMessage(text) {
  const raw = cleanText(text, 2000);
  if (!raw) return false;
  if (/\?\s*$/.test(raw)) return true;
  return /^(?:what|which|who|whom|whose|where|when|why|how|is|are|was|were|am|do|does|did|can|could|would|should|will|shall|has|have|had)\b/i.test(raw);
}

export function isCommandMessage(text) {
  const raw = cleanText(text, 2000);
  if (!raw) return true;
  return /^(?:teach|fix|calc|cf|remember|counterfactual)\s*:/i.test(raw) ||
    /^[^=\s]+\s*=\s*[^=\s]+$/.test(raw);
}

export function detectAmbiguousStatement(text) {
  const raw = cleanText(text, 2000);
  if (!raw) return { ambiguous: true, reason: 'empty' };
  if (isCommandMessage(raw)) return null;
  if (/\?\s*$/.test(raw)) return null;
  if (/^(?:what|which|who|whom|whose|where|when|why|how)\b/i.test(raw)) return null;
  if (/\?/.test(raw) && !/\?\s*$/.test(raw)) return { ambiguous: true, reason: 'question-inside' };
  if (/\b(?:or|and\/or|either)\b/i.test(raw) && / is | are | was | were | has | have | feels | seems /i.test(' ' + raw + ' ')) {
    return { ambiguous: true, reason: 'two-meanings' };
  }
  if (/^(?:is|are|was|were|have|has|had|can|could|would|should|will|does|do|did|feels?|seems?|looks?|sounds?|tastes?|weighs?|holds?|contains?)\b(?!\s+(?:the|a|an|my|your|his|her|its|our|their|this|that|these|those|i|you|he|she|it|we|they)\b)/i.test(raw)) {
    return { ambiguous: true, reason: 'no-subject' };
  }
  if (/^(?:very|really|quite|too|so)\s+\w+/i.test(raw) && wordTokens(raw).length <= 3) return { ambiguous: true, reason: 'no-subject' };
  if (extractFactFromStatement(raw) === null && /^(?:the\s+)?[a-z'-]+\s+(?:is|are|was|were)\s*$/i.test(raw)) return { ambiguous: true, reason: 'missing-value' };
  return null;
}

export function detectCorrection(text) {
  const raw = cleanText(text, 2000);
  if (!raw) return null;
  const patterns = [
    /^(?:no|nope|nah|actually|wait|sorry|correction|wrong|fix)[!,.:;\s-]+([\s\S]+)$/i,
    /^(?:that's|thats|that is)\s+wrong[,!.\s-]+([\s\S]+)$/i,
    /^(?:i meant|i mean|rather|it should be|it is actually)\s+([\s\S]+)$/i,
    /^not\s+.+?,\s*(?:but\s+)?([\s\S]+)$/i
  ];
  for (const re of patterns) {
    const m = re.exec(raw);
    if (!m) continue;
    let statement = cleanText(m[1], 1000);
    if (!statement) continue;
    if (/^(?:thanks|thank you|worries|problem|matter|need|really|way)[,!.\s-]*/i.test(statement)) return null;
    if (/\?\s*$/.test(statement)) return null;
    statement = statement.replace(/^(?:actually|wait|sorry|i meant|i mean)[,!.\s-]+/i, '');
    return { cue: raw.slice(0, raw.length - statement.length).trim(), statement };
  }
  return null;
}

export function parseCorrectionFact(text, lastFact, options = {}) {
  const corr = detectCorrection(text);
  if (!corr) return null;
  const statement = corr.statement;
  let fact = extractFactFromStatement(statement, options);
  if (fact) return { ...corr, statement, fact };
  const ref = /^(?:it's|it is|that's|that is|they're|they are|this is)\s+(.+)$/i.exec(statement);
  if (ref && lastFact && isObject(lastFact.fact)) {
    const value = cleanText(ref[1], 160);
    if (!value) return null;
    const prev = lastFact.fact;
    const negated = hasNegationCue(value);
    fact = {
      subject: prev.subject, relation: prev.relation, object: value.replace(/^not\s+/i, ''),
      wording: prev.subject + ' is ' + value, kind: 'statement', subjectKey: prev.subjectKey,
      ...(negated ? { polarity: 'negative' } : {})
    };
    return { ...corr, statement: fact.wording, fact };
  }
  return { ...corr, statement, fact: null };
}

export function resolvePendingFact(pending, answer, options = {}) {
  const raw = cleanText(answer, 1000);
  if (!raw || !pending) return { fact: null, statement: '' };
  const candidates = [];
  const stripped = raw.replace(/^(?:i mean|i meant|i'm talking about|i am talking about|actually|sorry|no|yes)[,!.\s-]+/i, '').trim();
  if (!stripped || /^(?:maybe|not sure|unsure|i don'?t know|dunno|what|which|who|when|where|why|how|yes|no)\b/i.test(stripped)) {
    return { fact: null, statement: stripped || raw };
  }
  candidates.push(stripped, raw);
  if (pending.reason === 'no-subject') candidates.push(stripped + ' ' + pending.raw);
  if (pending.reason === 'missing-value') candidates.push(pending.raw + ' ' + stripped);
  if (pending.reason === 'two-meanings') {
    const resolved = pending.raw.replace(/\b(?:or|and\/or)\b[^.!?]*$/i, '').trim();
    if (stripped.length > 1 && /\b(?:is|are|was|were|has|have)\b/i.test(resolved)) candidates.push(resolved + ' ' + stripped);
  }
  for (const c of candidates) {
    if (!c) continue;
    const fact = extractFactFromStatement(c, options);
    if (fact) return { fact, statement: c };
  }
  return { fact: null, statement: stripped || raw };
}

export function isCancelMessage(text) {
  return /^(?:never\s*mind|forget\s+it|cancel|skip(?:\s+it)?|ignore\s+that|nothing|no\s+thanks)[.!?\s]*$/i.test(cleanText(text, 200));
}

export function factSummary(fact) {
  if (!fact) return null;
  return {
    subject: fact.subject, relation: fact.relation, object: fact.object,
    ...(fact.polarity === 'negative' ? { polarity: 'negative' } : {}),
    ...(fact.subjectKey ? { subjectKey: fact.subjectKey } : {})
  };
}

export function summarizeConversation(state, { active = true } = {}) {
  const s = state || emptyConversationState();
  const words = Object.keys(s.words || {});
  const patterns = { statement: Object.keys(s.patterns?.statement || {}).length, question: Object.keys(s.patterns?.question || {}).length };
  const kinds = {};
  for (const kind of REPLY_KINDS) {
    const entry = s.replyKinds?.[kind] || { wordings: [], taughtCount: 0, shownNotices: 0, used: 0 };
    const wording = replyKindWording(s, kind);
    kinds[kind] = {
      learned: !!wording, wording, taught: entry.taughtCount || 0,
      shownNotices: entry.shownNotices || 0, used: entry.used || 0
    };
  }
  return {
    mode: active ? 'conversation' : 'off',
    active,
    turns: s.turns,
    ownerMessages: s.ownerMessages,
    vocabularySize: words.length,
    newWords: words.length,
    learnedForms: s.learnedForms.slice(),
    forms: { plural: Object.keys(s.forms?.plural || {}).length, verb: Object.keys(s.forms?.verb || {}).length },
    patterns,
    style: { ...s.style },
    favoriteWords: s.favoriteWords.slice(),
    tone: { ...s.tone },
    replyKinds: kinds,
    passiveFacts: s.passiveFacts,
    explicitTeachLines: s.explicitTeachLines,
    correctionCount: s.correctionCount,
    corrections: s.corrections.slice(-8).map(c => ({ ...c })),
    clarifications: { ...s.clarifications },
    pendingClarification: s.pendingClarification ? { ...s.pendingClarification } : null,
    lastFact: s.lastFact ? JSON.parse(JSON.stringify(s.lastFact)) : null,
    strength: { passive: 1, explicitTeach: 3, correction: 5 },
    bounds: { ...CONVERSATION_BOUNDS }
  };
}

// Content words shared with the owner's learned vocabulary; used in tests and
// reports to show replies move toward the owner's vocabulary.
export function vocabularyOverlap(state, replyText) {
  const owner = new Set(Object.keys(state?.words || {}));
  const tokens = [...new Set(contentTokens(replyText))];
  if (!tokens.length || !owner.size) return { overlap: 0, ratio: 0, matched: [] };
  const matched = tokens.filter(t => owner.has(t));
  return { overlap: matched.length, ratio: matched.length / tokens.length, matched };
}
