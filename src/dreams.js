// Phase 44: dream topics and bounded dream threads.
// A topic is assembled only from learned words and owner-taught sentence
// shapes. No sentence text is authored here. A topic always ends as a
// question so a mix of two learned pieces never reads as a claim.
import { makeRng } from './prng.js';
import { SYSTEM_NOTICE_TEXT, FUNCTION_WORDS } from './conversational.js';
export { SYSTEM_NOTICE_TEXT };

export const DREAM_BOUNDS = Object.freeze({
  maxDreams: 12,
  maxMessagesPerDream: 150,
  maxTotalMessages: 600,
  maxTitleLength: 60,
  maxTopicLength: 240,
  maxMessageLength: 600,
  maxSources: 3,
  maxSourceLabelLength: 200,
  maxSourceKindLength: 20,
  maxWordingLength: 240,
  maxIdLength: 40,
  maxTimeLength: 40
});

export const DREAM_SOURCE_KINDS = Object.freeze([
  'taught', 'fact', 'category', 'quantity', 'comparison', 'layer', 'turn', 'word', 'wording'
]);

const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
const cleanText = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const wordTokens = text => String(text ?? '').match(/[\p{L}][\p{L}'-]*/gu) || [];
const DREAM_ID_RE = /^dream_\d+$/;
const MESSAGE_ID_RE = /^[A-Za-z0-9_.:-]+$/;
const SOURCE_KIND_SET = new Set(DREAM_SOURCE_KINDS);
const DREAM_KEYS = ['id', 'title', 'topic', 'createdAt', 'updatedAt', 'notice', 'sources', 'messages'];
const STATE_KEYS = ['version', 'nextId', 'wording', 'dreams'];
const SOURCE_KEYS = ['kind', 'label'];

export function emptyDreamState() {
  return { version: 1, nextId: 1, wording: '', dreams: [] };
}

function cleanTitle(value) {
  return cleanText(value, DREAM_BOUNDS.maxTitleLength);
}

function cleanTopic(value) {
  return cleanText(value, DREAM_BOUNDS.maxTopicLength);
}

function cleanWording(value) {
  return cleanText(value, DREAM_BOUNDS.maxWordingLength);
}

function cleanSource(raw) {
  if (!plain(raw)) return null;
  const kind = String(raw.kind ?? '');
  const label = cleanText(raw.label, DREAM_BOUNDS.maxSourceLabelLength);
  if (!SOURCE_KIND_SET.has(kind) || !label) return null;
  return { kind, label };
}

function cleanMessage(raw, bounds) {
  if (!plain(raw)) return null;
  const id = String(raw.id ?? '');
  const role = raw.role === 'user' ? 'user' : raw.role === 'brain' ? 'brain' : '';
  const text = cleanText(raw.text, bounds.maxMessageLength);
  if (!id || id.length > bounds.maxIdLength || !MESSAGE_ID_RE.test(id) || !role || !text) return null;
  const out = { ...raw, id, role, text };
  out.at = raw.at === undefined ? '' : cleanText(raw.at, bounds.maxTimeLength);
  if (raw.kind !== undefined) out.kind = cleanText(raw.kind, 40);
  if (raw.dream !== undefined) out.dream = !!raw.dream;
  if (raw.dreamTopic !== undefined) out.dreamTopic = !!raw.dreamTopic;
  if (raw.systemNotice !== undefined) {
    if (plain(raw.systemNotice) && raw.systemNotice.kind === 'dream') {
      out.systemNotice = { kind: 'dream', text: cleanText(raw.systemNotice.text, bounds.maxMessageLength) || SYSTEM_NOTICE_TEXT };
    } else {
      delete out.systemNotice;
    }
  }
  return out;
}

function cleanDream(raw, bounds, budget) {
  if (!plain(raw)) return null;
  const id = String(raw.id ?? '');
  if (!id || id.length > bounds.maxIdLength || !DREAM_ID_RE.test(id)) return null;
  const notice = !!raw.notice;
  const title = notice ? '' : cleanTitle(raw.title);
  const topic = notice ? '' : cleanTopic(raw.topic);
  if (!notice && (!title || !topic)) return null;
  const sources = [];
  if (Array.isArray(raw.sources)) {
    for (const source of raw.sources) {
      const cleaned = cleanSource(source);
      if (cleaned) sources.push(cleaned);
      if (sources.length >= bounds.maxSources) break;
    }
  }
  if (!notice && !sources.length) return null;
  const rawMessages = Array.isArray(raw.messages) ? raw.messages : [];
  const messages = [];
  const limit = Math.min(bounds.maxMessagesPerDream, Math.max(0, budget));
  if (limit > 0 && rawMessages.length > limit) {
    const first = cleanMessage(rawMessages[0], bounds);
    if (first) messages.push(first);
    const tail = [];
    for (let i = rawMessages.length - 1; i >= 1 && messages.length + tail.length < limit; i--) {
      const cleaned = cleanMessage(rawMessages[i], bounds);
      if (cleaned) tail.push(cleaned);
    }
    tail.reverse();
    messages.push(...tail);
  } else {
    for (let i = 0; i < rawMessages.length; i++) {
      const cleaned = cleanMessage(rawMessages[i], bounds);
      if (cleaned) messages.push(cleaned);
    }
  }
  if (!messages.length) return null;
  if (notice) {
    const first = messages[0];
    if (!first.systemNotice || first.systemNotice.kind !== 'dream') return null;
  }
  return {
    id, title, topic,
    createdAt: cleanText(raw.createdAt, bounds.maxTimeLength),
    updatedAt: cleanText(raw.updatedAt, bounds.maxTimeLength),
    notice, sources, messages
  };
}

export function sanitizeDreamState(raw, bounds = DREAM_BOUNDS) {
  if (!plain(raw)) return emptyDreamState();
  const out = emptyDreamState();
  out.wording = cleanWording(raw.wording);
  const rawDreams = Array.isArray(raw.dreams) ? raw.dreams : [];
  let budget = bounds.maxTotalMessages;
  const seen = new Set();
  for (const item of rawDreams) {
    if (out.dreams.length >= bounds.maxDreams || budget <= 0) break;
    const dream = cleanDream(item, bounds, budget);
    if (!dream || seen.has(dream.id)) continue;
    seen.add(dream.id);
    out.dreams.push(dream);
    budget -= dream.messages.length;
  }
  let nextId = Number.isInteger(raw.nextId) && raw.nextId >= 1 ? raw.nextId : 1;
  for (const dream of out.dreams) {
    const n = Number(dream.id.slice('dream_'.length));
    if (Number.isFinite(n) && n >= nextId) nextId = n + 1;
  }
  out.nextId = nextId;
  return out;
}

export function validateDreamState(raw, bounds = DREAM_BOUNDS) {
  if (!plain(raw)) return 'Dream state is invalid';
  const keys = Object.keys(raw);
  if (keys.length !== STATE_KEYS.length || !STATE_KEYS.every(k => Object.prototype.hasOwnProperty.call(raw, k))) {
    return 'Dream state has unknown or missing fields';
  }
  if (raw.version !== 1) return 'Dream state version is invalid';
  if (!Number.isInteger(raw.nextId) || raw.nextId < 1) return 'Dream state next id is invalid';
  if (typeof raw.wording !== 'string' || raw.wording.length > bounds.maxWordingLength) return 'Dream wording is invalid';
  if (!Array.isArray(raw.dreams) || raw.dreams.length > bounds.maxDreams) return 'Too many dreams';
  let total = 0;
  const seenDreams = new Set();
  for (const dream of raw.dreams) {
    if (!plain(dream)) return 'Dream entry is invalid';
    const dreamKeys = Object.keys(dream);
    if (dreamKeys.length !== DREAM_KEYS.length || !DREAM_KEYS.every(k => Object.prototype.hasOwnProperty.call(dream, k))) {
      return 'Dream entry has unknown or missing fields';
    }
    if (typeof dream.id !== 'string' || dream.id.length > bounds.maxIdLength || !DREAM_ID_RE.test(dream.id) || seenDreams.has(dream.id)) {
      return 'Dream id is invalid';
    }
    seenDreams.add(dream.id);
    if (typeof dream.notice !== 'boolean') return 'Dream notice flag is invalid';
    if (typeof dream.title !== 'string' || dream.title.length > bounds.maxTitleLength || dream.title !== dream.title.trim()) {
      return 'Dream title is invalid';
    }
    if (typeof dream.topic !== 'string' || dream.topic.length > bounds.maxTopicLength || dream.topic !== dream.topic.trim()) {
      return 'Dream topic is invalid';
    }
    if (dream.notice && (dream.title !== '' || dream.topic !== '')) return 'Notice dream cannot carry a topic';
    if (!dream.notice && (!dream.title || !dream.topic)) return 'Dream title and topic are required';
    if (typeof dream.createdAt !== 'string' || dream.createdAt.length > bounds.maxTimeLength ||
      typeof dream.updatedAt !== 'string' || dream.updatedAt.length > bounds.maxTimeLength) {
      return 'Dream timestamps are invalid';
    }
    if (!Array.isArray(dream.sources) || dream.sources.length > bounds.maxSources) return 'Dream sources are invalid';
    if (!dream.notice && !dream.sources.length) return 'Dream sources are required';
    for (const source of dream.sources) {
      if (!plain(source)) return 'Dream source is invalid';
      const sourceKeys = Object.keys(source);
      if (sourceKeys.length !== SOURCE_KEYS.length || !SOURCE_KEYS.every(k => Object.prototype.hasOwnProperty.call(source, k))) {
        return 'Dream source has unknown or missing fields';
      }
      if (typeof source.kind !== 'string' || !SOURCE_KIND_SET.has(source.kind) || source.kind.length > bounds.maxSourceKindLength) {
        return 'Dream source kind is invalid';
      }
      if (typeof source.label !== 'string' || !source.label || source.label.length > bounds.maxSourceLabelLength) {
        return 'Dream source label is invalid';
      }
    }
    if (!Array.isArray(dream.messages) || !dream.messages.length || dream.messages.length > bounds.maxMessagesPerDream) {
      return 'Dream thread length is invalid';
    }
    total += dream.messages.length;
    if (total > bounds.maxTotalMessages) return 'Dream messages exceed the shared bound';
    const seenMessages = new Set();
    for (const message of dream.messages) {
      if (!plain(message)) return 'Dream message is invalid';
      if (typeof message.id !== 'string' || !message.id || message.id.length > bounds.maxIdLength ||
        !MESSAGE_ID_RE.test(message.id) || seenMessages.has(message.id)) return 'Dream message id is invalid';
      seenMessages.add(message.id);
      if (message.role !== 'user' && message.role !== 'brain') return 'Dream message role is invalid';
      if (typeof message.text !== 'string' || !message.text.trim() || message.text.length > bounds.maxMessageLength) {
        return 'Dream message text is invalid';
      }
      if (typeof message.at !== 'string' || message.at.length > bounds.maxTimeLength) return 'Dream message time is invalid';
      if (message.kind !== undefined && (typeof message.kind !== 'string' || message.kind.length > 40)) {
        return 'Dream message kind is invalid';
      }
      for (const flag of ['dream', 'dreamTopic']) {
        if (message[flag] !== undefined && typeof message[flag] !== 'boolean') return 'Dream message flag is invalid';
      }
      if (message.systemNotice !== undefined) {
        if (!plain(message.systemNotice) || message.systemNotice.kind !== 'dream' ||
          typeof message.systemNotice.text !== 'string' || !message.systemNotice.text ||
          message.systemNotice.text.length > bounds.maxMessageLength) return 'Dream notice is invalid';
      }
    }
    const first = dream.messages[0];
    if (dream.notice && (!first.systemNotice || first.systemNotice.kind !== 'dream')) return 'Notice dream must start with a dream notice';
    if (!dream.notice && !first.dreamTopic) return 'Dream must start with its topic message';
  }
  return null;
}

export function dreamTitleFromTopic(topic, bounds = DREAM_BOUNDS) {
  const picked = [];
  const seen = new Set();
  for (const word of wordTokens(topic)) {
    const lower = word.toLowerCase();
    if (FUNCTION_WORDS.has(lower) || lower.length < 2 || seen.has(lower)) continue;
    seen.add(lower);
    picked.push(lower === 'i' ? 'I' : word.charAt(0).toUpperCase() + word.slice(1));
    if (picked.length >= 4) break;
  }
  let title = picked.join(' ');
  if (title.length > bounds.maxTitleLength) title = title.slice(0, bounds.maxTitleLength).trim();
  return title;
}

function slotInfo(sentence) {
  const tokens = wordTokens(sentence);
  const fixed = [];
  const slots = [];
  const layout = [];
  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (FUNCTION_WORDS.has(lower)) {
      fixed.push(lower);
      layout.push({ fixed: token });
    } else {
      slots.push(token);
      layout.push({ slot: slots.length - 1 });
    }
  }
  return { tokens, fixed, slots, layout };
}

function contentWordsFor(text) {
  const out = [];
  const seen = new Set();
  for (const word of wordTokens(text)) {
    const lower = word.toLowerCase();
    if (FUNCTION_WORDS.has(lower) || lower.length < 2 || seen.has(lower)) continue;
    seen.add(lower);
    out.push(word);
  }
  return out;
}

function addWords(vocab, display, text) {
  for (const word of wordTokens(text)) {
    const lower = word.toLowerCase();
    if (lower.length < 2) continue;
    if (!vocab.has(lower)) {
      vocab.add(lower);
      display.set(lower, word);
    }
  }
}

function factPiece(fact) {
  const relation = String(fact.relation ?? '');
  const kind = relation === 'comparison' ? 'comparison'
    : (relation === 'category' || relation === 'category-property') ? 'category'
      : relation === 'quantity' ? 'quantity' : 'fact';
  const wording = cleanText(fact.wording, DREAM_BOUNDS.maxSourceLabelLength) ||
    [fact.subject, fact.property, fact.relation, fact.object, fact.value, fact.unit].map(v => String(v ?? '').trim()).filter(Boolean).join(' ');
  const label = cleanText(wording, DREAM_BOUNDS.maxSourceLabelLength);
  if (!label) return null;
  const text = wording || [fact.subject, fact.object, fact.value, fact.unit]
    .map(v => String(v ?? '').trim()).filter(Boolean).join(' ');
  return { id: 'fact:' + kind + ':' + label.toLowerCase(), kind, label, text };
}

function layerPieces(brain) {
  const state = brain.layerState;
  const buckets = [];
  const messages = state?.messages;
  if (Array.isArray(messages)) buckets.push(...messages);
  else if (plain(messages)) {
    for (const key of Object.keys(messages)) {
      const entry = messages[key];
      if (Array.isArray(entry?.layers)) buckets.push(...entry.layers);
      else if (entry && typeof entry === 'object') buckets.push(entry);
    }
  }
  const seen = new Set();
  const out = [];
  for (const layer of buckets) {
    if (!layer || typeof layer !== 'object' || layer.withdrawn) continue;
    const text = cleanText([layer.input, layer.text, layer.when].filter(Boolean).join(' '), DREAM_BOUNDS.maxSourceLabelLength);
    const label = cleanText([layer.text, layer.input].filter(Boolean).join(' '), DREAM_BOUNDS.maxSourceLabelLength);
    if (!text || !label) continue;
    const key = (layer.id || label).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: 'layer:' + key, kind: 'layer', label, text });
  }
  return out;
}

function buildDreamMaterial(brain) {
  const bounds = DREAM_BOUNDS;
  const vocab = new Set();
  const display = new Map();
  const pieces = [];
  const pieceKeys = new Set();
  const addPiece = piece => {
    if (!piece || !piece.text || !piece.label) return;
    const key = piece.id + '|' + piece.text.toLowerCase();
    if (pieceKeys.has(key)) return;
    pieceKeys.add(key);
    pieces.push(piece);
    addWords(vocab, display, piece.text);
  };

  const records = typeof brain.store?.all === 'function' ? brain.store.all() : [];
  for (const rec of records) {
    if (!rec || rec.kind === 'equivalence' || rec.withdrawn) continue;
    const input = cleanText(rec.input, bounds.maxSourceLabelLength);
    const reply = cleanText(rec.reply, bounds.maxSourceLabelLength);
    if (!input) continue;
    addPiece({
      id: 'taught:' + (rec.id || input.toLowerCase()), kind: 'taught',
      label: cleanText([input, reply].filter(Boolean).join(' -> '), bounds.maxSourceLabelLength),
      text: [input, reply].filter(Boolean).join(' ')
    });
  }

  const seenFacts = new Set();
  for (const fact of Array.isArray(brain.factEntries) ? brain.factEntries : []) {
    if (!fact || fact.active === false) continue;
    const piece = factPiece(fact);
    if (!piece) continue;
    const key = piece.id + '|' + piece.text.toLowerCase();
    if (seenFacts.has(key)) continue;
    seenFacts.add(key);
    addPiece(piece);
  }

  for (const piece of layerPieces(brain)) addPiece(piece);

  const turns = [];
  if (Array.isArray(brain.chat)) {
    for (const msg of brain.chat.slice(-24)) {
      if (msg && typeof msg.text === 'string') turns.push({ id: msg.id, text: msg.text });
    }
  } else if (typeof brain.chat?.all === 'function') {
    for (const msg of brain.chat.all().slice(-24)) {
      if (msg && typeof msg.text === 'string') turns.push({ id: msg.id, text: msg.text });
    }
  }
  for (const sample of Array.isArray(brain.conversationState?.phraseSamples) ? brain.conversationState.phraseSamples.slice(-24) : []) {
    const text = typeof sample === 'string' ? sample : sample?.text;
    if (typeof text === 'string' && text.trim()) turns.push({ id: 'sample:' + text.toLowerCase().slice(0, 40), text });
  }
  for (const turn of turns) {
    const text = cleanText(turn.text, bounds.maxSourceLabelLength);
    if (!text) continue;
    addPiece({ id: 'turn:' + String(turn.id || text.toLowerCase()).slice(0, 60), kind: 'turn', label: text, text });
  }

  for (const word of Object.keys(brain.conversationState?.words || {})) {
    const text = cleanText(word, 60);
    if (!text) continue;
    addWords(vocab, display, text);
  }
  const tokenList = Array.isArray(brain.tokenizer?.tokens) ? brain.tokenizer.tokens : [];
  for (const token of tokenList) {
    if (!token || token.kind !== 'word') continue;
    const text = cleanText(token.text, 60);
    if (text && /^[\p{L}][\p{L}'-]*$/u.test(text)) addWords(vocab, display, text);
  }

  const preferred = cleanWording(brain.dreamState?.wording);
  if (preferred) {
    addPiece({
      id: 'wording', kind: 'wording',
      label: preferred,
      text: preferred
    });
    addWords(vocab, display, preferred);
  }

  for (const lower of vocab) {
    const word = display.get(lower) || lower;
    if (FUNCTION_WORDS.has(lower) || lower.length < 2) continue;
    addPiece({ id: 'word:' + lower, kind: 'word', label: word, text: word });
  }

  const patternMap = new Map();
  const addPattern = (sentence, source) => {
    const text = cleanText(sentence, 160);
    if (!text) return;
    const key = text.toLowerCase();
    if (patternMap.has(key)) return;
    const info = slotInfo(text);
    if (!info.fixed.length || !info.slots.length) return;
    if (!info.tokens.every(token => vocab.has(token.toLowerCase()))) return;
    patternMap.set(key, { text, source, info, contentWords: new Set(info.slots.map(w => w.toLowerCase())) });
  };
  for (const piece of pieces) {
    if (piece.kind === 'word') continue;
    if (piece.kind === 'wording') {
      addPattern(piece.text, piece);
      continue;
    }
    if (piece.kind === 'turn') {
      addPattern(piece.text, piece);
      continue;
    }
    const segments = piece.kind === 'taught'
      ? piece.label.split(' -> ')
      : [piece.label];
    for (const segment of segments) addPattern(segment, piece);
  }
  const patterns = [];
  const ordered = [];
  for (const pattern of patternMap.values()) {
    if (pattern.source.id === 'wording') ordered.unshift(pattern);
    else ordered.push(pattern);
  }
  const seenPattern = new Set();
  for (const pattern of ordered) {
    const key = pattern.source.id + '|' + pattern.text.toLowerCase();
    if (seenPattern.has(key)) continue;
    seenPattern.add(key);
    patterns.push(pattern);
    if (patterns.length >= 120) break;
  }
  return { vocab, display, pieces, patterns };
}

function rebuildTopic(pattern, fills) {
  const words = [];
  for (const part of pattern.info.layout) {
    if (part.fixed !== undefined) words.push(part.fixed);
    else words.push(fills[part.slot % fills.length]);
  }
  if (!words.length) return '';
  let text = words.join(' ').replace(/\s+/g, ' ').trim();
  text = text.charAt(0).toUpperCase() + text.slice(1);
  return (text + '?').slice(0, DREAM_BOUNDS.maxTopicLength);
}

export function generateDreamTopic(brain, { seed = 1 } = {}) {
  const material = buildDreamMaterial(brain);
  if (!material.vocab.size || !material.pieces.length) {
    return { ok: false, reason: 'no-dream-material', message: SYSTEM_NOTICE_TEXT };
  }
  if (!material.patterns.length) {
    return { ok: false, reason: 'no-dream-pattern', message: SYSTEM_NOTICE_TEXT };
  }
  const rng = makeRng((Number(seed) >>> 0) || 1);
  const allPieces = material.pieces;
  const tryPattern = pattern => {
    const info = pattern.info;
    if (!info.slots.length || !info.fixed.length) return null;
    const pool = allPieces.filter(piece =>
      piece.id !== pattern.source.id &&
      piece.text.toLowerCase() !== pattern.text.toLowerCase() &&
      contentWordsFor(piece.text).some(word => !pattern.contentWords.has(word.toLowerCase()))
    );
    if (!pool.length) return null;
    const unrelated = pool.filter(piece => !contentWordsFor(piece.text).some(word => pattern.contentWords.has(word.toLowerCase())));
    const basePool = unrelated.length ? unrelated : pool;
    const shuffled = [];
    const copy = basePool.slice();
    while (copy.length) shuffled.push(copy.splice(rng.int(copy.length), 1)[0]);
    const maxOthers = Math.min(2, info.slots.length);
    const wantOthers = maxOthers;
    const chosen = [];
    const used = new Set(pattern.contentWords);
    for (const piece of shuffled) {
      const options = contentWordsFor(piece.text).filter(word => !used.has(word.toLowerCase()));
      if (!options.length) continue;
      const word = rng.pick(options);
      const lower = word.toLowerCase();
      if (used.has(lower)) continue;
      used.add(lower);
      chosen.push({ piece, word });
      if (chosen.length >= wantOthers) break;
    }
    if (!chosen.length) return null;
    const fills = chosen.map(entry => entry.word);
    const topic = rebuildTopic(pattern, fills);
    if (!topic || topic.length > DREAM_BOUNDS.maxTopicLength) return null;
    if (!topic.endsWith('?')) return null;
    const topicWords = wordTokens(topic);
    if (!topicWords.length || !topicWords.every(word => material.vocab.has(word.toLowerCase()))) return null;
    if (topic.toLowerCase() === pattern.text.toLowerCase()) return null;
    const title = dreamTitleFromTopic(topic);
    if (!title) return null;
    const sources = [];
    const sourceKeys = new Set();
    for (const source of [pattern.source, ...chosen.map(entry => entry.piece)]) {
      if (sources.length >= DREAM_BOUNDS.maxSources) break;
      const kind = DREAM_SOURCE_KINDS.includes(source.kind) ? source.kind : 'turn';
      const label = cleanText(source.label, DREAM_BOUNDS.maxSourceLabelLength);
      if (!label) continue;
      const key = kind + '|' + label;
      if (sourceKeys.has(key)) continue;
      sourceKeys.add(key);
      sources.push({ kind, label });
    }
    if (sources.length < 2) return null;
    return { ok: true, topic, title, sources, pattern: pattern.text, seed: (Number(seed) >>> 0) || 1 };
  };

  const attempts = Math.min(material.patterns.length, 16);
  for (let i = 0; i < attempts; i++) {
    const pattern = material.patterns[rng.int(material.patterns.length)];
    const made = tryPattern(pattern);
    if (made) return made;
  }
  const preferred = material.patterns[0];
  if (preferred) {
    const made = tryPattern(preferred);
    if (made) return made;
  }
  return { ok: false, reason: 'no-dream-pattern', message: SYSTEM_NOTICE_TEXT };
}

export function restoreDreamState(raw, bounds = DREAM_BOUNDS) {
  const error = validateDreamState(raw, bounds);
  if (error) return null;
  return sanitizeDreamState(raw, bounds);
}
