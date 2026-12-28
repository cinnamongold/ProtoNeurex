// Declarative fact layer.
// Extracts a small, general set of typed facts (subject, relation, object)
// from plain-English statements and from taught question/answer pairs. Facts
// are attached to experience records so the existing store and save format
// keep ownership, provenance, withdrawal and correction history together.

import { parseComparisonStatement } from './comparisons.js';
import { parseCategoryStatement } from './categories.js';
import { parseQuantityStatement } from './quantities.js';
import { parsePercentStatement } from './percent.js';
import { parseQuantifierStatement } from './quantifiers.js';
import { parseEstimateStatement } from './estimates.js';
import { extractTemporalClauses, parseTimeOrderStatement } from './timefacts.js';

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'of', 'on', 'in', 'at', 'to', 'by', 'with', 'from', 'for',
  'that', 'which', 'who', 'whom', 'whose', 'what', 'where', 'when', 'why', 'how',
  'this', 'these', 'those', 'there', 'here', 'it', 'its', 'he', 'she', 'him', 'her',
  'they', 'them', 'their', 'we', 'us', 'our', 'you', 'your', 'i', 'my', 'me',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am', 'do', 'does', 'did',
  'have', 'has', 'had', 'having', 'could', 'would', 'should', 'will', 'shall',
  'may', 'might', 'must', 'and', 'or', 'but', 'so', 'as', 'if', 'than', 'then',
  'not', 'no', 'yes', 'also', 'very', 'some', 'any', 'all', 'each', 'every', 'both',
  'about', 'into', 'onto', 'over', 'under', 'near', 'beside', 'along', 'through',
  'across', 'around', 'above', 'below', 'between', 'among', 'inside', 'outside',
  'up', 'down', 'out', 'off', 'next', 'please', 'tell', 'say', 'know', 'one'
]);

const COLOR_WORDS = new Set([
  'red', 'blue', 'green', 'yellow', 'white', 'black', 'brown', 'gray', 'grey',
  'orange', 'pink', 'purple', 'violet', 'silver', 'gold', 'golden', 'copper',
  'brass', 'tan', 'beige', 'cream', 'dark', 'light'
]);

const MATERIAL_WORDS = new Set([
  'wood', 'wooden', 'metal', 'stone', 'glass', 'paper', 'plastic', 'cloth',
  'leather', 'straw', 'tin', 'copper', 'brass', 'iron', 'steel', 'silver', 'gold',
  'rubber', 'clay', 'brick', 'cotton', 'wool', 'cardboard', 'ceramic'
]);

const SHAPE_WORDS = new Set([
  'round', 'square', 'rectangular', 'oval', 'flat', 'triangular', 'circular', 'curved'
]);

const DIRECTION_RE = /^(north|south|east|west|northeast|northwest|southeast|southwest)\b/i;
const ACTION_VERB_FORMS = {
  eat: ['eat', 'eats', 'ate', 'eaten', 'eating'],
  carry: ['carry', 'carries', 'carried', 'carrying'],
  make: ['make', 'makes', 'made', 'making'],
  see: ['see', 'sees', 'saw', 'seen', 'seeing'],
  bring: ['bring', 'brings', 'brought', 'bringing'],
  buy: ['buy', 'buys', 'bought', 'buying'],
  sell: ['sell', 'sells', 'sold', 'selling'],
  use: ['use', 'uses', 'used', 'using'],
  wear: ['wear', 'wears', 'wore', 'worn', 'wearing'],
  play: ['play', 'plays', 'played', 'playing'],
  hold: ['hold', 'holds', 'held', 'holding'],
  build: ['build', 'builds', 'built', 'building'],
  grow: ['grow', 'grows', 'grew', 'grown', 'growing'],
  produce: ['produce', 'produces', 'produced', 'producing'],
  offer: ['offer', 'offers', 'offered', 'offering'],
  serve: ['serve', 'serves', 'served', 'serving'],
  cut: ['cut', 'cuts', 'cutting'],
  drive: ['drive', 'drives', 'drove', 'driven', 'driving'],
  sleep: ['sleep', 'sleeps', 'slept', 'sleeping'],
  own: ['own', 'owns', 'owned', 'owning'],
  work: ['work', 'works', 'worked', 'working']
};
export const ACTION_VERB_BASE = new Map();
for (const [base, forms] of Object.entries(ACTION_VERB_FORMS)) for (const form of forms) ACTION_VERB_BASE.set(form, base);
const GENERIC_OBJECT_NOUNS = new Set(['object', 'objects', 'thing', 'things', 'item', 'items', 'one', 'ones', 'entity', 'entities']);

// Normalize common negative contractions so one cue check covers "isn't",
// "doesn't" and the plain "is not" spelling.
export function normalizeNegationText(text) {
  const map = {
    "isn't": 'is not', "aren't": 'are not', "wasn't": 'was not', "weren't": 'were not',
    "doesn't": 'does not', "don't": 'do not', "didn't": 'did not', "can't": 'can not',
    'cannot': 'can not', "won't": 'will not', "wouldn't": 'would not', "shouldn't": 'should not',
    "couldn't": 'could not', "hasn't": 'has not', "haven't": 'have not', "hadn't": 'had not'
  };
  return String(text ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b(?:isn't|aren't|wasn't|weren't|doesn't|don't|didn't|can't|cannot|won't|wouldn't|shouldn't|couldn't|hasn't|haven't|hadn't)\b/gi, m => map[m.toLowerCase()] || m);
}

export function hasNegationCue(text) {
  const t = normalizeNegationText(text);
  return /\b(?:not|never)\b/i.test(t);
}

// Remove a negation cue and its auxiliary so the existing positive statement
// and question patterns can extract the underlying subject, relation and value.
function stripNegationCue(text) {
  let t = normalizeNegationText(text);
  t = t.replace(/\b(is|are|was|were|be|been|being|do|does|did|can|could|would|should|will|has|have|had)\s+(?:not|never)\b/gi, '$1');
  t = t.replace(/\b(?:not|never)\b\s*/gi, '');
  return surface(t);
}

export function factPolarity(fact) {
  return fact && fact.polarity === 'negative' ? 'negative' : 'positive';
}

// Detect the simple past/future markers the fact layer does not model. The
// passive phrase "is used to make" is not a past-habit marker.
const USED_TO_HABIT_RE = /(?<!\b(?:is|are|was|were|be|been|being|get|gets|got)\s)\bused to\b/i;

export function detectQuestionTense(text) {
  const raw = surface(text);
  if (!raw || !isQuestionLike(raw)) return null;
  const t = normalizeNegationText(raw);
  if (/\bwas\b|\bwere\b/i.test(t)) return 'past';
  if (/\bdid\b/i.test(t) || USED_TO_HABIT_RE.test(t)) return 'past';
  if (/\bwill\b/i.test(t)) return 'future';
  return null;
}

// Rewrite a simple past/future question into its present-state equivalent so
// the same fact lookup can find the one stored present state.
export function toPresentQuestion(text) {
  let s = surface(text);
  s = s.replace(/^(what|which)\s+will\s+(.+?)\s+be(\?*)$/i, '$1 is $2$3');
  s = s.replace(/^(what|which)\s+(.+?)\s+will\s+(.+?)\s+be(\?*)$/i, '$1 $2 is $3$4');
  s = s.replace(/^(.*?)\bwill\s+(.+?)\s+be\s+((?:made|built)\s+(?:of|from|out of)|like|located|kept|found|situated)(\?*)$/i, '$1is $2 $3$4');
  s = s.replace(/\bused to\b/gi, ' ');
  s = s.replace(/\bwas\b/gi, 'is').replace(/\bwere\b/gi, 'are');
  s = s.replace(/\bwill\b/gi, 'does');
  s = s.replace(/\bdid\b/gi, 'does');
  s = s.replace(/\s+/g, ' ').trim();
  return surface(s);
}

// One plain present-state clause for a stored fact. Polarity is kept, so a
// negative fact is still stated as negative.
function factClause(fact) {
  const s = surface(fact.subject);
  const o = surface(fact.object);
  const neg = factPolarity(fact) === 'negative';
  switch (fact.relation) {
    case 'material': return neg ? s + ' is not made of ' + o : s + ' is made of ' + o;
    case 'capital': return neg ? 'the capital of ' + s + ' is not ' + o : 'the capital of ' + s + ' is ' + o;
    case 'name': return neg ? s + ' is not called ' + o : s + ' is called ' + o;
    case 'owner': return neg ? s + ' does not belong to ' + o : s + ' belongs to ' + o;
    case 'job': return neg ? s + "'s job is not " + o : s + "'s job is " + o;
    case 'location': {
      const direction = DIRECTION_RE.test(o);
      if (neg) return s + ' is not ' + (direction ? o : 'in ' + o);
      return s + ' is ' + (direction ? o : 'in ' + o);
    }
    case 'quantity': return neg ? s + ' does not have ' + o : s + ' has ' + o;
    case 'action': return neg ? s + ' does not ' + (fact.verb || 'do') + ' ' + o : s + ' ' + (fact.verb || '') + (fact.verb ? ' ' : 'is ') + o;
    case 'origin': return neg ? s + ' does not come from ' + o : s + ' comes from ' + o;
    case 'topic': return neg ? s + ' is not about ' + o : s + ' is about ' + o;
    default: return neg ? s + ' is not ' + o : s + ' is ' + o;
  }
}

function factStatement(fact) {
  const clause = factClause(fact);
  return clause.charAt(0).toUpperCase() + clause.slice(1) + '.';
}

export function presentStateReply(fact) {
  // Use the owner's stored wording when it exists; the reply-kind layer decides
  // how a tense-only reply is worded for the user.
  if (fact && fact.wording) return factStatement(fact);
  return factClause(fact);
}

export function factConflictMessage(existing) {
  // The conflicting stored fact is the learned material. How a conflict is
  // worded for the user comes from the learned conflicts reply kind.
  return factStatement(existing);
}

const NUMBER_WORD_RE = /^(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|hundred|many|few|several)\b/i;
const TIME_PERIOD_WORDS = ['season', 'month', 'day', 'year', 'time', 'hour', 'part of the day', 'morning', 'evening', 'night', 'noon'];

// Closed-class prepositions used for a narrow typo rule: a misspelled
// preposition before a determiner ("clouds abov the hill") must act as a
// function word, not become the subject head. Targets shorter than five
// letters are excluded so a content word like "form" is never read as "from".
const PREPOSITION_TARGETS = [
  'above', 'below', 'under', 'beside', 'along', 'through', 'across', 'around',
  'inside', 'outside', 'between', 'among', 'before', 'after', 'against',
  'toward', 'towards', 'upon', 'beneath', 'behind', 'during', 'within'
];
const DETERMINERS = new Set(['the', 'a', 'an', 'this', 'that', 'these', 'those', 'its', 'his', 'her', 'their', 'our', 'my', 'your']);

// Verbs and participles describe a relation or a modifier, not the identity of
// the subject. They are ignored when two subject phrases are compared, while
// the raw subject tokens remain available for reordered predicate questions.
const SUBJECT_NOISE = new Set([
  'begin', 'began', 'beginning', 'start', 'started', 'starting',
  'end', 'ended', 'ending', 'leave', 'left', 'leaving', 'depart', 'departed', 'departing',
  'arrive', 'arrived', 'arriving', 'close', 'closed', 'closing', 'open', 'opened', 'opening',
  'wake', 'woke', 'waking', 'sleep', 'slept', 'sleeping', 'bark', 'barked', 'barking',
  'ring', 'rang', 'ringing', 'fall', 'fell', 'falling', 'sail', 'sailed', 'sailing',
  'last', 'lasted', 'lasting', 'come', 'came', 'coming', 'blow', 'blew', 'blowing',
  'sit', 'sat', 'sitting', 'stand', 'stood', 'standing', 'lie', 'lay', 'lying',
  'live', 'lived', 'living', 'hide', 'hid', 'hiding', 'swim', 'swam', 'swimming',
  'cross', 'crossed', 'crossing', 'crosse', 'hold', 'held', 'holding',
  'contain', 'contained', 'containing', 'keep', 'kept', 'keeping', 'find', 'found', 'finding',
  'locate', 'located', 'situate', 'situated', 'make', 'made', 'making',
  'use', 'used', 'using', 'eat', 'ate', 'eaten', 'eating', 'visit', 'visited', 'visiting',
  'wear', 'wore', 'worn', 'wearing', 'play', 'played', 'playing', 'carry', 'carried', 'carrying',
  'stop', 'stopped', 'stopping', 'fly', 'flew', 'flown', 'flying', 'park', 'parked', 'parking',
  'paint', 'painted', 'painting', 'sell', 'sold', 'selling', 'buy', 'bought', 'buying',
  'show', 'showed', 'shown', 'showing', 'cover', 'covered', 'covering',
  'name', 'named', 'naming', 'call', 'called', 'calling', 'write', 'wrote', 'written', 'writing',
  'put', 'add', 'added', 'adding', 'bring', 'brought', 'brings', 'form', 'formed', 'forming',
  'build', 'built', 'building', 'serve', 'served', 'serving', 'stay', 'stayed', 'staying',
  'taste', 'tasted', 'tasting', 'feel', 'felt', 'feeling', 'look', 'looked', 'looking',
  'sound', 'sounded', 'smell', 'smelled', 'smelt', 'see', 'seen', 'seeing', 'can'
]);

const HEAD_BREAK = new Set([
  'on', 'in', 'at', 'by', 'of', 'for', 'with', 'from', 'to', 'under', 'over', 'above', 'below',
  'near', 'beside', 'along', 'through', 'across', 'around', 'inside', 'outside', 'into', 'onto',
  'that', 'which', 'who', 'whom', 'whose', 'where', 'when', 'is', 'are', 'was', 'were', 'do', 'does',
  'did', 'can', 'could', 'would', 'should', 'will', 'has', 'have', 'had',
  ...SUBJECT_NOISE
]);

export const FACT_RELATIONS = Object.freeze([
  'capital', 'color', 'material', 'shape', 'location', 'employer', 'time', 'quantity',
  'duration', 'owner', 'name', 'property', 'topic', 'origin', 'action', 'job', 'comparison',
  'category', 'category-property', 'percent-base', 'percent-link', 'percent-change', 'quantifier', 'estimate'
]);

function surface(text) {
  return String(text ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s"'`]+|[\s"'`?.!,;:]+$/g, '')
    .trim();
}

function lower(text) {
  return surface(text).toLowerCase();
}

function normalizeFunctionToken(raw, nextRaw) {
  if (!raw || STOP_WORDS.has(raw) || raw.length < 4 || !DETERMINERS.has(nextRaw)) return raw;
  for (const target of PREPOSITION_TARGETS) {
    if (Math.min(raw.length, target.length) < 4) continue;
    if (spellingDistance(raw, target) <= 1) return target;
  }
  return raw;
}

function singular(tok) {
  // A held key can leave a triple letter before the plural s ("egggs");
  // collapse three or more repeats to two before the normal plural rule.
  const t = tok.replace(/([a-z])\1{2,}/g, '$1$1');
  if (t.length > 3 && t.endsWith('ies')) return t.slice(0, -3) + 'y';
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1);
  return t;
}

export function contentTokens(text) {
  const cleaned = lower(text).replace(/'s\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!cleaned) return [];
  const tokens = cleaned.split(' ');
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const raw = normalizeFunctionToken(tokens[i], tokens[i + 1] || '');
    if (!raw || STOP_WORDS.has(raw)) continue;
    const tok = singular(raw);
    if (tok && !STOP_WORDS.has(tok)) out.push(tok);
  }
  return out;
}

export function subjectTokens(text) {
  return contentTokens(text).filter(t => !SUBJECT_NOISE.has(t));
}

// Subject head noun: last content word before a preposition, relative marker,
// auxiliary or participle. When no break appears, the last content word is the
// head of a compound noun phrase ("flower shop", "garden bench").
function subjectHead(text) {
  const cleaned = lower(text).replace(/'s\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!cleaned) return '';
  const tokens = cleaned.split(' ');
  let seenContent = false;
  let before = [];
  let all = [];
  for (let i = 0; i < tokens.length; i++) {
    const raw = normalizeFunctionToken(tokens[i], tokens[i + 1] || '');
    if (!raw) continue;
    if ((raw === 'a' || raw === 'an' || raw === 'the') && seenContent) break;
    if (HEAD_BREAK.has(raw)) break;
    if (STOP_WORDS.has(raw)) continue;
    const tok = singular(raw);
    if (!tok || STOP_WORDS.has(tok) || SUBJECT_NOISE.has(tok)) continue;
    before.push(tok);
    all.push(tok);
    seenContent = true;
  }
  if (before.length) return before[before.length - 1];
  // A phrase that starts with a verb ("starts work") has its noun after the
  // break. Keep that noun as the head without treating the verb as a subject.
  let rawContent = [];
  for (let i = 0; i < tokens.length; i++) {
    const raw = normalizeFunctionToken(tokens[i], tokens[i + 1] || '');
    if (!raw || STOP_WORDS.has(raw)) continue;
    const tok = singular(raw);
    if (!tok || STOP_WORDS.has(tok)) continue;
    rawContent.push(tok);
    if (!SUBJECT_NOISE.has(tok)) all.push(tok);
  }
  if (all.length) return all[all.length - 1];
  return rawContent.length ? rawContent[rawContent.length - 1] : '';
}

// Optimal string alignment distance: adjacent swaps count as one edit.
export function spellingDistance(a, b) {
  const s = String(a ?? ''), t = String(b ?? '');
  const m = s.length, n = t.length;
  if (!m) return n;
  if (!n) return m;
  const d = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) d[i][0] = i;
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[m][n];
}

// Bounded spelling tolerance for fact lookup: exact for short tokens, 1 edit
// for 4-6 character tokens and 2 edits for longer tokens.
export function maxSpellingDistance(a, b) {
  const minLen = Math.min(String(a ?? '').length, String(b ?? '').length);
  if (minLen >= 7) return 2;
  if (minLen >= 4) return 1;
  return 0;
}

// Three-letter tokens are only corrected for a missing/extra letter or an
// adjacent swap (wll->well, hya->hay, mugg->mug). A plain one-letter
// substitution among three-letter words is rejected, so words like fix/fox
// and cow/row stay distinct.
function shortTypoOneEdit(a, b) {
  const m = Math.min(a.length, b.length), M = Math.max(a.length, b.length);
  if (m !== 3 || M > 4) return false;
  if (spellingDistance(a, b) !== 1) return false;
  if (M === 4) return true;
  return [...a].sort().join('') === [...b].sort().join('');
}

function withinTypoLimit(a, b) {
  const limit = maxSpellingDistance(a, b);
  if (limit > 0) return spellingDistance(a, b) <= limit;
  return shortTypoOneEdit(a, b);
}

// Grammar-cue spelling tolerance is used only in fixed cue positions (for
// example the word after "made" or the auxiliary after a wh-word). It never
// rewrites an arbitrary subject noun.
function cueClose(word, target) {
  const w = String(word ?? '').toLowerCase(), t = String(target ?? '').toLowerCase();
  if (w === t) return true;
  const maxLen = Math.max(w.length, t.length);
  const minLen = Math.min(w.length, t.length);
  if (minLen < 2) return false;
  const limit = maxLen >= 7 ? 2 : 1;
  return spellingDistance(w, t) <= limit;
}

function cueIs(word, ...targets) {
  return targets.some(t => cueClose(word, t));
}

function normalizeCoreCues(core) {
  const m = /^(what|which|who|when|where|how|whose)\s+([a-z]+)\b(.*)$/i.exec(core);
  if (!m) return core;
  const wh = m[1].toLowerCase();
  const word = m[2].toLowerCase();
  const rest = m[3];
  if (word !== wh) {
    const auxiliaries = ['is', 'are', 'was', 'were', 'do', 'does', 'did', 'can', 'could', 'would', 'should', 'will', 'has', 'have', 'had'];
    if (!auxiliaries.includes(word)) {
      for (const aux of auxiliaries) {
        if (cueClose(word, aux)) return wh + ' ' + aux + rest;
      }
      if (wh === 'who' && word !== 'owns' && cueIs(word, 'owns', 'own')) return 'who owns' + rest;
    }
  }
  return core;
}

export function entityKey(text) {
  return [...new Set(subjectTokens(text))].sort().join(' ');
}

function makeFact(subject, relation, object, wording, kind, polarity = 'positive') {
  const s = surface(subject);
  const o = surface(stripBareTimeWord(object));
  if (!s || !o || !relation) return null;
  if (STOP_WORDS.has(s.toLowerCase()) || STOP_WORDS.has(o.toLowerCase())) return null;
  return {
    subject: s,
    relation,
    object: o,
    wording: surface(wording),
    kind,
    ...(polarity === 'negative' ? { polarity: 'negative' } : {}),
    subjectKey: entityKey(s)
  };
}

function actionFactFromStatement(w) {
  const tokens = surface(w).split(/\s+/).filter(Boolean);
  for (let i = 1; i < tokens.length - 1; i++) {
    const verb = ACTION_VERB_BASE.get(lower(tokens[i]));
    if (!verb) continue;
    const subjectTokens = tokens.slice(0, i);
    if (!/^(?:the|a|an|my|your|his|her|our|their)$/i.test(subjectTokens[0] || '')) return null;
    if (subjectTokens.some(t => /^(?:is|are|was|were|be|been|being|has|have|had|do|does|did)$/i.test(t))) return null;
    const subject = surface(subjectTokens.join(' '));
    let objTokens = tokens.slice(i + 1);
    if (['a', 'an', 'the', 'some'].includes(lower(objTokens[0] || ''))) objTokens = objTokens.slice(1);
    const object = surface(objTokens.join(' '));
    if (!subject || !object || NUMBER_WORD_RE.test(object) || /^\d/.test(object)) return null;
    const fact = makeFact(subject, 'action', object, w, 'statement');
    if (fact) { fact.verb = verb; return fact; }
  }
  return null;
}

function factFromStatement(text, options = {}) {
  const { negativePolarity = true } = options;
  const w = surface(text);
  if (!w) return null;
  if (/\?\s*$/.test(String(text || '').trim())) return null;
  if (/^(?:what|which|where|when|who|whom|whose|why|how|is|are|was|were|do|does|did|could|would|should|will|has|have)\b/i.test(w)) return null;
  if (options.quantifierReasoning !== false) {
    const quantifier = parseQuantifierStatement(w);
    if (quantifier) return quantifier;
  }
  if (options.estimateReasoning !== false) {
    const estimate = parseEstimateStatement(w);
    if (estimate) return estimate;
  }
  if (options.categoryInference !== false) {
    const category = parseCategoryStatement(w);
    if (category) return category;
  }
  const negated = negativePolarity && hasNegationCue(w);
  const core = negated ? stripNegationCue(w) : w;
  if (!core) return null;
  if (!negated && options.percentReasoning !== false) {
    const percent = parsePercentStatement(w);
    if (percent) return percent;
  }
  if (!negated && options.quantityReasoning !== false) {
    const quantity = parseQuantityStatement(w);
    if (quantity) return quantity;
  }
  if (!negated && options.transitiveComparison !== false) {
    const comparison = parseComparisonStatement(w);
    if (comparison) return comparison;
  }
  if (!negated) {
    const action = actionFactFromStatement(w);
    if (action) return action;
  }
  const rules = [
    [/^(?:the )?capital(?: city)? of (.+?) is (.+)$/i, m => makeFact(m[1], 'capital', m[2], w, 'statement')],
    [/^(.+?)'s capital(?: city)? is (.+)$/i, m => makeFact(m[1], 'capital', m[2], w, 'statement')],
    [/^(.+?) is the capital(?: city)? of (.+)$/i, m => makeFact(m[2], 'capital', m[1], w, 'statement')],
    [/^(?:the )?name of (.+?) is (.+)$/i, m => makeFact(m[1], 'name', m[2], w, 'statement')],
    [/^(.+?)'s name is (.+)$/i, m => makeFact(m[1], 'name', m[2], w, 'statement')],
    [/^(.+?) is called (.+)$/i, m => makeFact(m[1], 'name', m[2], w, 'statement')],
    [/^(?:the )?material of (.+?) is (.+)$/i, m => makeFact(m[1], 'material', m[2], w, 'statement')],
    [/^(.+?)'s material is (.+)$/i, m => makeFact(m[1], 'material', m[2], w, 'statement')],
    [/^(.+?) is made (?:of|from|out of) (.+)$/i, m => makeFact(m[1], 'material', m[2], w, 'statement')],
    [/^(.+?) is built (?:of|from|out of) (.+)$/i, m => makeFact(m[1], 'material', m[2], w, 'statement')],
    [/^(?:the )?colou?r of (.+?) is (.+)$/i, m => makeFact(m[1], 'color', m[2], w, 'statement')],
    [/^(.+?)'s colou?r is (.+)$/i, m => makeFact(m[1], 'color', m[2], w, 'statement')],
    [/^(.+?) is (.+?) in colou?r$/i, m => makeFact(m[1], 'color', m[2], w, 'statement')],
    [/^(?:the )?shape of (.+?) is (.+)$/i, m => makeFact(m[1], 'shape', m[2], w, 'statement')],
    [/^(.+?)'s shape is (.+)$/i, m => makeFact(m[1], 'shape', m[2], w, 'statement')],
    [/^(.+?) is (.+?) in shape$/i, m => makeFact(m[1], 'shape', m[2], w, 'statement')],
    [/^(.+?) belongs to (.+)$/i, m => makeFact(m[1], 'owner', m[2], w, 'statement')],
    [/^(.+?) owns (.+)$/i, m => makeFact(m[2], 'owner', m[1], w, 'statement')],
    [/^(.+?) is (?:the )?owner of (.+)$/i, m => makeFact(m[2], 'owner', m[1], w, 'statement')],
    [/^(.+?) drives (.+)$/i, m => { const f = makeFact(m[1], 'action', m[2].replace(/^(?:a|an|the)\s+/i, ''), w, 'statement'); if (f) f.verb = 'drive'; return f; }],
    [/^(.+?) is owned by (.+)$/i, m => makeFact(m[1], 'owner', m[2], w, 'statement')],
    [/^(?:the )?owner of (.+?) is (.+)$/i, m => makeFact(m[1], 'owner', m[2], w, 'statement')],
    [/^(.+?)'s owner is (.+)$/i, m => makeFact(m[1], 'owner', m[2], w, 'statement')],
    [/^(.+?)'\s*s?\s+(?:job|occupation|profession) is (.+)$/i, m => makeFact(m[1], 'job', m[2], w, 'statement')],
    [/^(.+?) works as (?:a |an |the )?(.+)$/i, m => makeFact(m[1], 'job', m[2], w, 'statement')],
    [/^(.+?) works (?:at|for|in) (.+)$/i, m => makeFact(m[1], 'employer', m[2], w, 'statement')],
    [/^(.+?) is (?:at|in|on) (noon|midnight|morning|afternoon|evening|night|dawn|dusk)$/i, m => makeFact(m[1], 'time', m[2], w, 'statement')],
    [/^(.+?) is (?:in|inside|at|on|near|by|beside|under|outside|next to) (.+)$/i, m => makeFact(m[1], 'location', m[2], w, 'statement')],
    [/^(.+?) (?:is located|is kept|is found|is situated|stands|sits|lives|lies|hides|swims) (?:in|at|on|near|by|beside|under|inside|outside|next to) (.+)$/i, m => makeFact(m[1], 'location', m[2], w, 'statement')],
    [/^(.+?) (?:is|stands|sits|lives|lies|hides|swims) ((?:north|south|east|west|northeast|northwest|southeast|southwest)\b.*)$/i, m => makeFact(m[1], 'location', (DIRECTION_RE.exec(m[2]) || [m[2]])[1], w, 'statement')],
    [/^(?:the )?time of (.+?) is (.+)$/i, m => makeFact(m[1], 'time', m[2], w, 'statement')],
    [/^(.+?) (?:starts|begins|opens|closes|ends|leaves|arrives|wakes|works|barks|rings|falls|sleeps) (?:at|in|on) (.+)$/i, m => makeFact(m[1], 'time', m[2], w, 'statement')],
    [/^(.+?) lasts (?:for )?(\S+)(?: \S+)?$/i, m => makeFact(m[1], 'duration', m[2], w, 'statement')],
    [/^there (?:are|is) (\S+) (.+)$/i, m => /^(?:a|an|the|some|many|few|no)$/i.test(m[1]) ? null : makeFact(m[2], 'quantity', m[1], w, 'statement')],
    [/^(.+?) (?:holds|has|have|contains|carries) (\S+) (\S+)$/i, m => /^(?:a|an|the|some|many|few|no)$/i.test(m[2]) ? null : makeFact(m[1] + ' ' + m[3], 'quantity', m[2], w, 'statement')],
    [/^(.+?) (?:eats|adds|carries|makes|sees|brings|buys|sells) (\S+) (\S+)$/i, m => /^(?:a|an|the|some|many|few|no)$/i.test(m[2]) ? null : makeFact(m[1] + ' ' + m[3], 'quantity', m[2], w, 'statement')],
    [/^(.+?) is (.+)$/i, m => {
      const cleanedObj = stripBareTimeWord(m[2]);
      const objTokens = contentTokens(cleanedObj);
      const last = objTokens[objTokens.length - 1] || '';
      const relation = MATERIAL_WORDS.has(last) ? 'material' : (COLOR_WORDS.has(last) ? 'color' : (SHAPE_WORDS.has(last) ? 'shape' : 'property'));
      return makeFact(m[1], relation, m[2], w, 'statement');
    }]
  ];
  for (const [re, build] of rules) {
    const m = re.exec(core);
    if (m) {
      const fact = build(m);
      if (!fact) continue;
      if (negated) fact.polarity = 'negative';
      return fact;
    }
  }
  return null;
}

// Extract a typed fact from a plain statement such as "the capital of X is Y".
const TIME_MODIFIER_WORDS = new Set([
  'now', 'today', 'yesterday', 'tomorrow', 'tonight', 'morning', 'afternoon',
  'evening', 'night', 'midnight', 'noon', 'dusk', 'dawn', 'lunch', 'day',
  'week', 'month', 'year', 'hour', 'minute', 'second', 'season', 'spring',
  'summer', 'autumn', 'fall', 'winter', 'monday', 'tuesday', 'wednesday',
  'thursday', 'friday', 'saturday', 'sunday'
]);

export function isTimeModifierWord(w) {
  return TIME_MODIFIER_WORDS.has(String(w || '').toLowerCase());
}

export function splitTimeModifier(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return { text: raw, modifier: null };
  // Fronted: "at dusk, what color is the sky?"
  const fm = /^(at|on|in|during)\s+([a-z][a-z'-]*)\s*,\s*(.+)$/i.exec(raw);
  if (fm && isTimeModifierWord(fm[2])) {
    // Keep the time phrase when it is the value being asked about (time relation),
    // e.g. "At noon, who starts work?"; otherwise strip it as a modifier.
    const originalQueries = extractQuestionQueries(raw);
    const isTimeValue = originalQueries.some(q => q.relation === 'time');
    if (!isTimeValue) {
      return { text: fm[3].trim(), modifier: (fm[1] + ' ' + fm[2]).toLowerCase() };
    }
  }
  // Bare trailing time words: "what color is the car now?" -> modifier "now".
  const bareM = /\s+(now|today|tomorrow|yesterday|tonight|this\s+morning|in\s+the\s+morning)\s*\??\.?\s*$/i.exec(raw);
  if (bareM) {
    const isTimeValueQ = /\bwhen\b|\bwhat\s+time\b/i.test(raw);
    if (!isTimeValueQ) {
      const phrase = bareM[1].toLowerCase().replace(/\s+/g, ' ');
      let stripped = raw.slice(0, bareM.index).trim();
      if (/\?/.test(raw) && !/\?$/.test(stripped)) stripped = stripped + '?';
      const strippedWords = stripped.replace(/\?/g, '').trim().split(/\s+/).filter(Boolean).length;
      if (stripped && stripped !== raw && strippedWords >= 2) return { text: stripped, modifier: phrase };
    }
  }
  // Trailing: "what color is the sky at dusk?"
  const tm = /\s+(at|on|in|during)\s+([a-z][a-z'-]*)\s*\??\.?\s*$/i.exec(raw);
  if (tm && isTimeModifierWord(tm[2])) {
    const beforePart = raw.slice(0, tm.index).trim().toLowerCase();
    const VALUE_INDICATORS = new Set(['work', 'works', 'live', 'lives', 'own', 'owns', 'hold', 'holds', 'made', 'contain', 'contains', 'carry', 'carries', 'have', 'has']);
    for (const w of COLOR_WORDS) VALUE_INDICATORS.add(w);
    for (const w of MATERIAL_WORDS) VALUE_INDICATORS.add(w);
    for (const w of SHAPE_WORDS) VALUE_INDICATORS.add(w);
    for (let i = 0; i <= 30; i++) VALUE_INDICATORS.add(String(i));
    const hasValueIndicator = beforePart.split(/\s+/).some(w => VALUE_INDICATORS.has(w.replace(/[^a-z0-9]/g, '')));
    const isWhQuestion = /^(?:what|which|who|whom|whose|where|when|why|how)\b/i.test(raw.trim());
    const locMatch = /\b(?:in|at|on|to|into|onto)\s+([a-z][a-z'-]*)/i.exec(beforePart);
    const hasLocationPrep = !!locMatch && !isTimeModifierWord(locMatch[1]);
    const hasRolePattern = /\bis\s+\S+\s+(?:a|an|the)\s+[a-z]/i.test(beforePart);
    const strippedWords = beforePart.split(/\s+/).filter(Boolean);
    const hasEnoughWords = strippedWords.length >= 4;
    const lastWord = (strippedWords[strippedWords.length - 1] || '').toLowerCase().replace(/[^a-z]/g, '');
    const TIME_VALUE_WORDS = new Set(['is', 'are', 'was', 'were', 'be', 'am', 'happen', 'happens', 'happened', 'occur', 'occurs', 'occurred', 'start', 'starts', 'started', 'begin', 'begins', 'began', 'end', 'ends', 'ended', 'take', 'takes', 'took', 'scheduled']);
    const enoughAndNotTimeValue = hasEnoughWords && !TIME_VALUE_WORDS.has(lastWord);
    if (/\bor\b/i.test(raw)) {
      return { text: raw, modifier: null };
    }
    if (!hasValueIndicator && !isWhQuestion && !hasLocationPrep && !hasRolePattern && !enoughAndNotTimeValue) {
      return { text: raw, modifier: null };
    }
    let stripped = raw.slice(0, tm.index).trim();
    if (/\?/.test(raw) && !/\?$/.test(stripped)) stripped = stripped + '?';
    if (!stripped || stripped === raw) return { text: raw, modifier: null };
    return { text: stripped, modifier: (tm[1] + ' ' + tm[2]).toLowerCase() };
  }
  return { text: raw, modifier: null };
}

const BARE_TIME_PHRASES = ['this morning', 'in the morning'];
const BARE_TIME_SINGLE = new Set(['now', 'today', 'tomorrow', 'yesterday', 'tonight']);

export function stripBareTimeWord(text) {
  const hadQuestion = /\?\s*$/.test(String(text ?? ''));
  let s = surface(text);
  if (!s) return s;
  // Multi-word bare time phrases first (e.g. "this morning").
  for (const phrase of BARE_TIME_PHRASES) {
    const re = new RegExp('\\s+' + phrase.split(/\s+/).join('\\s+') + '\\s*$', 'i');
    if (re.test(s)) { s = s.replace(re, '').trim(); }
  }
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length > 1) {
    const last = words[words.length - 1].toLowerCase().replace(/[^a-z]/g, '');
    const prev = words[words.length - 2].toLowerCase().replace(/[^a-z]/g, '');
    const preps = new Set(['at', 'on', 'in', 'during', 'by', 'near']);
    if (BARE_TIME_SINGLE.has(last) && !preps.has(prev)) {
      s = words.slice(0, -1).join(' ').trim();
    }
  }
  let out = surface(s);
  if (hadQuestion && !/\?$/.test(out)) out = out + '?';
  return out;
}

export function extractFactFromStatement(text, options = {}) {
  if (/\?\s*$/.test(String(text || '').trim())) return null;
  if (/\?\s*$/.test(String(text || '').trim())) return null;
  const rawText = String(text || '').trim();
  const { text: strippedText, modifier } = splitTimeModifier(rawText);
  const w = surface(strippedText);
  if (!w) return null;
  if (options.timeFacts !== false && !parseTimeOrderStatement(rawText)) {
    const clauses = extractTemporalClauses(rawText, {
      ...options,
      parseBase: baseText => extractFactFromStatement(baseText, { ...options, timeFacts: false })
    });
    if (clauses.length) {
      const temporal = clauses[0].fact;
      if (temporal && FACT_RELATIONS.includes(temporal.relation)) {
        if (modifier) temporal.timeModifier = modifier;
        return temporal;
      }
      return null;
    }
  }
  const fact = factFromStatement(w, options);
  if (fact && FACT_RELATIONS.includes(fact.relation)) {
    if (modifier) fact.timeModifier = modifier;
    return fact;
  }
  return null;
}

function addQuery(out, subject, relation, pattern) {
  const s = surface(subject);
  if (!s) return;
  if (!FACT_RELATIONS.includes(relation)) return;
  out.push({ subject: s, relation, subjectKey: entityKey(s), pattern });
}

// Extract one or more (relation, subject) queries from a question. The list is
// ordered from most specific to most general; lookup uses relation + subject
// keys and never edits the wording into a fake taught example.
export function extractQuestionQueries(text) {
  const out = [];
  // Preserve "what kind of X is there in <time>" questions even when the
  // trailing time phrase is a bare time word that would otherwise be stripped.
  const _origKindThere = /^what kind of ([a-z]+) (?:is|are) there (?:in|at|on) (.+)$/i.exec(surface(text));
  if (_origKindThere) {
    addQuery(out, _origKindThere[2] + ' ' + _origKindThere[1], 'property', 'property-kind-there');
  }
  const raw = surface(stripBareTimeWord(text));
  if (!raw && !out.length) return out;
  let core = raw.replace(/^(?:please\s+)?(?:(?:can|could|would|will)\s+you\s+(?:tell\s+me|say)|do\s+you\s+know|tell\s+me)\s+/i, '').trim();
  let context = '';
  const comma = /^([^,]+),\s*(.+)$/.exec(core);
  if (comma) {
    context = comma[1].trim();
    core = comma[2].trim();
  }
  core = normalizeCoreCues(core);
  let m;

  // Reordered leading context patterns. The leading clause can be a time or
  // place phrase, a value, or a quantity phrase. Only general cue words select
  // the relation; the core clause supplies the subject.
  if (context) {
    const contextText = context;
    if (/^(?:at|in|on|by|under|over|from|during|near|beside|above|below|along|inside|outside)\b/i.test(contextText)) {
      if ((m = /^from\s+(.+)$/i.exec(contextText)) && (m = /^what (.+?) (?:comes?|come|is|are)$/i.exec(core))) {
        addQuery(out, m[1], 'origin', 'origin-reordered-from');
      } else if ((m = /^(?:who|what|which)\s+(.+)$/i.exec(core))) {
        const rest = m[1];
        const firstWord = (rest.split(/\s+/)[0] || '').toLowerCase();
        const timeVerb = /^(?:wake|wakes|start|starts|begin|begins|open|opens|close|closes|leave|leaves|depart|departs|ring|rings|fall|falls|sail|sails|bark|barks|end|ends|arrive|arrives)\b/i.test(rest);
        const placeVerb = /^(?:come|comes|blow|blows|stand|stands|lie|lies|sit|sits|live|lives|hide|hides|swim|swims|stay|stays|lie)\b/i.test(rest);
        if (timeVerb || /^(?:at|in|on|during)\b/i.test(contextText) && !placeVerb && /^(?:wake|wakes|start|starts|begin|begins|open|opens|close|closes|leave|leaves|depart|departs|ring|rings|fall|falls|sail|sails|bark|barks|end|ends|arrive|arrives)$/i.test(firstWord)) {
          addQuery(out, rest, 'time', 'time-reordered-clause');
        } else if (placeVerb || /^(?:by|under|over|near|beside|from)\b/i.test(contextText)) {
          addQuery(out, rest, 'location', 'location-reordered-clause');
        }
      }
    }
    if (NUMBER_WORD_RE.test(contextText)) {
      const nounPart = contextText.replace(NUMBER_WORD_RE, '').trim();
      if ((m = /^which (.+?) (?:holds?|has|have|contains|takes?)\s+(?:them|it)$/i.exec(core))) {
        addQuery(out, nounPart + ' ' + m[1], 'quantity', 'quantity-reordered-hold');
      } else if (/^where (?:are|is)\s+(?:they|it|them)$/i.test(core)) {
        addQuery(out, nounPart, 'quantity', 'quantity-reordered-where');
      }
    }
    if ((m = /^from\s+(.+)$/i.exec(contextText)) && (m = /^what (.+?) comes?$/i.exec(core))) {
      addQuery(out, m[1], 'origin', 'origin-reordered-from');
    }
    const firstContext = contentTokens(contextText)[0];
    if (firstContext && COLOR_WORDS.has(firstContext) && /^who\s+/i.test(core)) {
      const noun = contentTokens(contextText).filter(t => !COLOR_WORDS.has(t)).join(' ');
      if (noun) addQuery(out, noun, 'color', 'color-reordered-value');
    }
  }

  // capital
  if ((m = /^(?:what|which)(?: city| town| place)? is the capital(?: city)? of (.+)$/i.exec(core))) addQuery(out, m[1], 'capital', 'capital-of');
  if ((m = /^where is the capital(?: city)? of (.+)$/i.exec(core))) addQuery(out, m[1], 'capital', 'capital-of');
  if ((m = /^(?:what|which)(?: city| town| place)? is (.+?)'s capital(?: city)?$/i.exec(core))) addQuery(out, m[1], 'capital', 'capital-possessive');

  // color
  if ((m = /^(?:painted|colored|coloured|dyed) what colou?r (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'color', 'color-painted');
  if ((m = /^(.+?)\s+of what colou?r$/i.exec(core))) addQuery(out, m[1], 'color', 'color-of-what');
  if ((m = /^what colou?r (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'color', 'color-is');
  if ((m = /^which colou?r (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'color', 'color-is');
  if ((m = /^what colou?r (?:does|do) (.+?) have$/i.exec(core))) addQuery(out, m[1], 'color', 'color-have');
  if ((m = /^which colou?r (?:does|do) (.+?) have$/i.exec(core))) addQuery(out, m[1], 'color', 'color-have');
  if ((m = /^which colou?r (?:does|do) (.+?) show(?: .+)?$/i.exec(core))) addQuery(out, m[1], 'color', 'color-show');
  if ((m = /^(.+?) (?:is|are) what colou?r$/i.exec(core))) addQuery(out, m[1], 'color', 'color-reordered');
  if ((m = /^[^,]+,\s*(?:the )?(.+?) (?:is|are) what colou?r$/i.exec(core))) addQuery(out, m[1], 'color', 'color-reordered');
  if ((m = /^(?:the )?colou?r of (.+)$/i.exec(core))) addQuery(out, m[1], 'color', 'color-of');

  // material
  if ((m = /^(.+?)\s+(?:plays?|uses?|holds?|has|have|carries?|makes?|wears?|buys?|sells?|builds?|forms?)\s+(?:a |an |the )?(.+?)\s+made (?:of|from|off|out of)\s+what$/i.exec(core))) addQuery(out, m[1] + ' ' + m[2], 'material', 'material-reordered-verb');
  if ((m = /^what (?:is|are) (.+?) made (?:of|from|out of)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-made');
  if ((m = /^which (?:material|metal) (?:is|are) (.+?) made (?:of|from|out of)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-made');
  if ((m = /^what (?:material|metal) (?:is|are) (.+?) made (?:of|from|out of)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-made');
  if ((m = /^(?:which|what) (?:material|metal) (?:is used to make|makes|forms) (.+)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-forms');
  if ((m = /^which (?:metal|material) forms (.+)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-forms');
  if ((m = /^(?:which|what) (?:material|metal) (?:does|do) (.+?) use (?:for|to make) (.+)$/i.exec(core))) addQuery(out, m[1] + ' ' + m[2], 'material', 'material-use');
  if ((m = /^what (?:is|are) (.+?) built (?:of|from|out of)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-built');
  if ((m = /^which (?:material|metal) (?:is|are) (.+?) built (?:of|from|out of)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-built');
  if ((m = /^made (?:of|from) what (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-reordered');
  if ((m = /^(.+?) (?:is|are) made (?:of|from) what$/i.exec(core))) addQuery(out, m[1], 'material', 'material-reordered');
  if ((m = /^what (?:is|are) (.+?) made ([a-z]+)$/i.exec(core)) && cueIs(m[2], 'of', 'from')) addQuery(out, m[1], 'material', 'material-made-fuzzy');

  // shape
  if ((m = /^what shape (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'shape', 'shape-is');
  if ((m = /^which shape (?:does|do) (.+?) have$/i.exec(core))) addQuery(out, m[1], 'shape', 'shape-have');
  if ((m = /^what shape (?:does|do) (.+?) have$/i.exec(core))) addQuery(out, m[1], 'shape', 'shape-have');
  if ((m = /^(.+?) (?:is|are) what shape$/i.exec(core))) addQuery(out, m[1], 'shape', 'shape-reordered');

  // origin before generic location
  if ((m = /^what (?:is|are) the name of (?:the )?(?:farm|place|factory|maker|producer|shop|company|country|town|city) that (?:makes?|produces?|sells?|grows?|supplies?) (.+)$/i.exec(core))) addQuery(out, m[1], 'origin', 'origin-name-maker');
  if ((m = /^where (?:does|do) (.+?) come from$/i.exec(core))) addQuery(out, m[1], 'origin', 'origin-come-from');
  if ((m = /^which (?:farm|place|country|town|city|village) (?:does|do) (.+?) come from$/i.exec(core))) addQuery(out, m[1], 'origin', 'origin-come-from');

  // location
  if ((m = /^where (?:is|are) (.+?) (?:kept|located|found|situated)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-is');
  if ((m = /^where (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-is');
  if ((m = /^where (?:does|do) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-does');
  if ((m = /^from which direction (?:from .+? )?(?:does|do|is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-from-direction');
  if ((m = /^in which direction (?:from .+? )?(?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-direction');
  if ((m = /^(?:in|at|on|by|near|beside|under|inside|from)\s+which\s+(?:water|place|building|room|area|country|city|town|storage space)\s+(?:does|do|is|are)\s+(.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-prep-which');
  if ((m = /^in which (?:place|room|building|water|area|country|city|town|storage space) (?:is|are) (.+?) (?:kept|located|found|situated)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-in-which-is');
  if ((m = /^in which (?:place|room|building|water|area|country|city|town|storage space) (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-in-which-is');
  if ((m = /^in which (?:place|room|building|water|area|country|city|town|storage space) (?:does|do) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-in-which-does');
  if ((m = /^which (?:place|building|landmark|room|opening|piece of furniture|water) (?:is|are|lies|stands|sits) (?:near|next to|beside|by|in|at|inside|under|on|to) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-which-near');
  if ((m = /^(?:which|what) (?:place|building|landmark|room|opening|piece of furniture|water) (?:holds|has|contains) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-which-holds');
  if ((m = /^which (?:place|room|building|water|area|country|city|town) (?:does|do) (.+?) (?:in|at|on)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-which-in');
  if ((m = /^(?:which|what) (?:town|city|place|name) (?:does|do) (.+?) show$/i.exec(core))) addQuery(out, m[1], 'name', 'name-shown');
  if ((m = /^(?:which|what) (?:town|city|place|name) is shown (?:on|in) (.+)$/i.exec(core))) addQuery(out, m[1], 'name', 'name-shown');
  if ((m = /^on which (?:piece of furniture|shelf|table|desk|stand|surface) (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-on-which');
  if ((m = /^on what (?:does|do) (.+?) (?:lie|sit|stand)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-on-what');
  if ((m = /^(?:under|in|on|by|near|beside|at|inside) which (?:part of the room|part|place|room|water|side) (?:does|do) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-preposition-which');
  if ((m = /^which (?:water|place) (?:does|do) (.+?) (?:cross|pass|swim|flow through)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-which-water');
  if ((m = /^what does (.+?) cross$/i.exec(core))) addQuery(out, m[1], 'location', 'where-cross');
  if ((m = /^(.+?)\s+(?:crosses?|cross)\s+what$/i.exec(core))) addQuery(out, m[1], 'location', 'where-cross-reordered');
  if ((m = /^(.+?)\s+(?:is|are)\s+(?:by|near|beside|at|in|on|inside|under|next to)\s+what$/i.exec(core))) addQuery(out, m[1], 'location', 'where-is-by-what');
  if ((m = /^what (?:comes?|blows?)(?: (.+))?$/i.exec(core)) && !/which|where|when|how|who/i.test(core)) addQuery(out, m[1] || 'it', 'location', 'where-comes');

  // time
  if ((m = /^(.+?)\s+(?:falls?|happens?|occurs?|takes place)\s+in which ([a-z]+)$/i.exec(core)) && TIME_PERIOD_WORDS.some(t => cueClose(m[2], t.split(' ')[0]))) addQuery(out, m[1], 'time', 'time-falls-in-which');
     if ((m = /^(?:at )?what times?(?: of day)? (?:does|do|is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'time', 'time-what');
  if ((m = /^(?:at )?which hour (?:does|do|is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'time', 'time-hour');
  if ((m = /^when (?:does|do|is|are|did|will) (.+?)(?:\s+(?:happen|occurs?|take place))?$/i.exec(core))) addQuery(out, m[1], 'time', 'time-when');
  if ((m = /^(?:in|at|on) which (?:season|month|day|year|time|part of the day) (?:does|do|is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'time', 'time-which-period');

  // duration before quantity ("for what number of hours")
  if ((m = /^(.+?)\s+lasts?\s+how many\b.*$/i.exec(core))) addQuery(out, m[1], 'duration', 'duration-lasts-how-many');
  if ((m = /^how long (?:does|do|is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'duration', 'duration-how-long');
  if ((m = /^for what number of (?:hours|days|minutes|weeks|months|years) (?:does|do|is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'duration', 'duration-how-many');

  // quantity
  if ((m = /^how many (.+)$/i.exec(core))) addQuery(out, m[1], 'quantity', 'quantity-how-many');
  if ((m = /^(?:for )?what number of (.+)$/i.exec(core))) addQuery(out, m[1], 'quantity', 'quantity-what-number');
  if (!out.length && (m = /^(.+?)\bhow many\b\s*(.+)$/i.exec(core))) addQuery(out, m[1] + ' ' + m[2], 'quantity', 'quantity-how-many-postposed');

  // owner
  if ((m = /^who owns (.+)$/i.exec(core))) addQuery(out, m[1], 'owner', 'owner-who-owns');
  if ((m = /^who does (.+?) belong to$/i.exec(core))) addQuery(out, m[1], 'owner', 'owner-belong');
  if ((m = /^(.+?) belong(?:s)? to (?:who|whom)\??$/i.exec(core))) addQuery(out, m[1], 'owner', 'owner-belongs-to-who');
  if ((m = /^whose (.+?) (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'owner', 'owner-whose');

  // job
  if ((m = /^(.+?)'\s*s?\s+(?:job|occupation|profession) is (?:what|which)\??$/i.exec(core))) addQuery(out, m[1], 'job', 'job-possessive-is-what');
  if ((m = /^what is (.+?)'\s*s?\s+(?:job|occupation|profession)$/i.exec(core))) addQuery(out, m[1], 'job', 'job-possessive');
  if ((m = /^what (?:job|occupation|profession) does (.+) have$/i.exec(core))) addQuery(out, m[1], 'job', 'job-have');
  if ((m = /^what does (.+) do for a living$/i.exec(core))) addQuery(out, m[1], 'job', 'job-living');

  // employer / workplace
  if ((m = /^where (?:does|do) (.+?) work$/i.exec(core))) addQuery(out, m[1], 'employer', 'employer-where-work');

  // name
  if ((m = /^which (.+?) (?:has|have) (?:that|this) name$/i.exec(core))) addQuery(out, m[1], 'name', 'name-has-that');
  if ((m = /^what (?:is|are) (.+?) called$/i.exec(core))) addQuery(out, m[1], 'name', 'name-called');
  if ((m = /^what name (?:does|do) (.+?) have$/i.exec(core))) addQuery(out, m[1], 'name', 'name-have');
  if ((m = /^what (?:is|are) the name of (.+)$/i.exec(core))) addQuery(out, m[1], 'name', 'name-of');
  if ((m = /^what (?:place|name) does (.+?) ([a-z]+)$/i.exec(core)) && cueIs(m[2], 'name', 'named')) addQuery(out, m[1], 'name', 'name-does-name');
  if ((m = /^which (?:place|name) is named in (.+)$/i.exec(core))) addQuery(out, m[1], 'name', 'name-named-in');

  // topic
  if ((m = /^what (?:is|are) (.+?) about$/i.exec(core))) addQuery(out, m[1], 'topic', 'topic-about');
  if ((m = /^which subject (?:does|do) (.+?) cover$/i.exec(core))) addQuery(out, m[1], 'topic', 'topic-cover');

  // action questions: "what/which X does Y <verb>" and buying/selling forms
  if ((m = /^which (.+?) (?:can|could|do|does) (?:you|one|we|they) (?:buy|get|find|sell|eat|order|purchase) (?:at|in|from|on) (.+)$/i.exec(core))) addQuery(out, m[2], 'action', 'action-buy-at');
  if ((m = /^what (?:does|do|did) (.+?)\s+(sell|cut|make|grow|produce|offer|serve|use|buy|carry|wear|play|eat|drive)\b.*$/i.exec(core))) {
    addQuery(out, m[1], 'action', 'action-does');
    if (out.length) out[out.length - 1].verb = lower(m[2]);
  }
  if ((m = /^which [a-z]+ (?:does|do|did) (.+?)\s+(sell|cut|make|grow|produce|offer|serve|use|buy|carry|wear|play|eat|drive)\b.*$/i.exec(core))) {
    addQuery(out, m[1], 'action', 'action-which-does');
    if (out.length) out[out.length - 1].verb = lower(m[2]);
  }

  // property and description
  if ((m = /^what (?:is|are) (.+?) like$/i.exec(core))) addQuery(out, m[1], 'property', 'property-like');
  if ((m = /^how (?:is|are) (.+?) (?:kept|stored|served)$/i.exec(core))) addQuery(out, m[1], 'property', 'property-condition');
  if ((m = /^how (?:is|are) (.+?) ([a-z]+)$/i.exec(core)) && cueIs(m[2], 'kept', 'stored', 'served')) addQuery(out, m[1], 'property', 'property-condition-fuzzy');
  if ((m = /^what condition (?:does|do) (.+?) stay in$/i.exec(core))) addQuery(out, m[1], 'property', 'property-condition');
  if ((m = /^how (?:does|do) (.+?) (?:taste|feel|look|sound|smell)$/i.exec(core))) addQuery(out, m[1], 'property', 'property-taste');
  if ((m = /^how (?:wide|tall|big|small|long|deep|old|far|heavy|fast|slow) (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'property', 'property-measure');
  if ((m = /^how (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'property', 'property-how');
  if ((m = /^how would you describe (.+)$/i.exec(core))) addQuery(out, m[1], 'property', 'property-describe');
  if ((m = /^what kind of ([a-z]+) (?:does|do) (.+?) make$/i.exec(core))) addQuery(out, m[2] + ' ' + m[1], 'property', 'property-kind-make');
  if ((m = /^what kind of ([a-z]+) (?:is|are) there (?:in|at|on) (.+)$/i.exec(core))) addQuery(out, m[2] + ' ' + m[1], 'property', 'property-kind-there');
  // Postposed kind clause: "The hens sleep in what kind of coop?" asks about
  // the kind of coop associated with the clause subject ("the hens" -> hen +
  // coop). Kind can describe material or a property, so both are offered.
  if ((m = /^(.+?)\s+([a-z]+)\s+(?:in|inside|on|at|by|near|under|above|beside)\s+what kind of ([a-z]+)$/i.exec(core))) {
    const head = subjectHead(m[1]);
    if (head) {
      const kindSubject = head + ' ' + m[3].toLowerCase();
      addQuery(out, kindSubject, 'material', 'material-kind-postposed');
      addQuery(out, kindSubject, 'property', 'property-kind-postposed');
    }
  }

  // fuzzy trailing cue forms ("called", "about") after exact patterns
  if (!out.length && (m = /^what (?:is|are) (.+?) ([a-z]+)$/i.exec(core))) {
    if (cueIs(m[2], 'called', 'named')) addQuery(out, m[1], 'name', 'name-called-fuzzy');
    else if (cueIs(m[2], 'about')) addQuery(out, m[1], 'topic', 'topic-about-fuzzy');
  }

  // generic "what is the <relation word> of X"
  if (!out.length) {
    const meta = [
      [/^what (?:is|are) the colou?r of (.+)$/i, 'color'],
      [/^what (?:is|are) the material of (.+)$/i, 'material'],
      [/^what (?:is|are) the shape of (.+)$/i, 'shape'],
      [/^what (?:is|are) the name of (.+)$/i, 'name'],
      [/^what (?:is|are) the time of (.+)$/i, 'time'],
      [/^which (?:place|room|building|water) is (.+)$/i, 'location']
    ];
    for (const [re, relation] of meta) {
      const mm = re.exec(core);
      if (mm) { addQuery(out, mm[1], relation, 'meta-of'); break; }
    }
  }
  for (const q of out) {
    q.context = context;
    const { text: ss, modifier: m1 } = splitTimeModifier(q.subject || '');
    if (m1) { q.subject = ss; q.timeModifier = m1; }
    if (q.relation !== 'time' && !q.timeModifier && q.context && isTimeModifierWord(String(q.context).trim().replace(/^(at|on|in|during)\s+/i, '')) && /^(at|on|in|during)\s+/i.test(String(q.context).trim())) {
      q.timeModifier = String(q.context).trim().toLowerCase();
      q.context = '';
    }
    if (!q.timeModifier) {
      const { text: cs, modifier: m2 } = splitTimeModifier(q.context || '');
      if (m2) { q.context = cs; q.timeModifier = m2; }
    }
    if (q.pattern === 'color-show' && !q.timeModifier) {
      const _tm = /show\s+((?:at|on|in|during)\s+[a-z][a-z'-]*)/i.exec(core);
      if (_tm) q.timeModifier = _tm[1].toLowerCase().trim();
    }
    q.subjectKey = entityKey(q.subject);
  }
  return out;
}

// A question buried in a long friendly message. Short input is returned as
// is. Long input is searched from the right for a question opener whose clause
// parses; only that question clause is used for lookup. The rest of the
// message stays chat filler and does not become a fact.
export function embeddedQuestionText(text, { minWords = 16, maxQuestionWords = 28 } = {}) {
  const raw = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!raw) return raw;
  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length < minWords) return raw;
  const cue = /\b(?:what|which|where|when|who|whom|whose|why|how|is|are|do|does|did|can|could|would|should|will|has|have)\b/gi;
  const positions = [];
  let m;
  while ((m = cue.exec(raw))) positions.push(m.index);
  for (let i = positions.length - 1; i >= 0; i--) {
    const candidate = raw.slice(positions[i]).trim();
    if (!candidate) continue;
    const candidateWords = candidate.split(/\s+/).filter(Boolean);
    if (candidateWords.length > maxQuestionWords) continue;
    if (!/\?\s*$/.test(candidate) && !/^(?:what|which|where|when|who|whom|whose|why|how)\b/i.test(candidate)) continue;
    if (extractQuestionQueries(candidate).length || parseYesNoFactQuestion(candidate)) return candidate;
  }
  return raw;
}

// Yes/no question about a single-valued known fact: "is the car red?".
// It supplies the same subject and relation as an ordinary lookup, plus the
// value the asker proposed so a known different value answers against it.
export function parseYesNoFactQuestion(text) {
  const { text: stripped, modifier } = splitTimeModifier(String(text || '').trim());
  const raw = surface(stripBareTimeWord(stripped));
  if (!raw || !isQuestionLike(raw) || hasNegationCue(raw)) return null;
  const core = raw.replace(/^(?:please\s+)?(?:(?:can|could|would|will)\s+you\s+(?:tell\s+me|say)|do\s+you\s+know|tell\s+me)\s+/i, '').trim();
  let m;
  if ((m = /^(?:is|are)\s+(.+?)\s+made\s+(?:of|from|out of)\s+(.+)$/i.exec(core))) {
    const subject = surface(m[1]);
    if (subject) return { subject, relation: 'material', value: surface(m[2]), lookupText: `what is ${subject} made of?`, pattern: 'yesno-material', ...(modifier ? { timeModifier: modifier } : {}) };
  }
  if ((m = /^(?:is|are)\s+(.+?)\s+(.+?)\s+in\s+colou?r$/i.exec(core))) {
    const subject = surface(m[1]);
    if (subject) return { subject, relation: 'color', value: surface(m[2]), lookupText: `what color is ${subject}?`, pattern: 'yesno-color', ...(modifier ? { timeModifier: modifier } : {}) };
  }
  if ((m = /^(?:is|are)\s+(.+)$/i.exec(core))) {
    const words = surface(m[1]).split(/\s+/).filter(Boolean);
    if (words.length < 2) return null;
    let relation = null;
    let valueCount = 1;
    const last = lower(words[words.length - 1]);
    if (MATERIAL_WORDS.has(last)) {
      relation = 'material';
    } else if (COLOR_WORDS.has(last)) {
      relation = 'color';
      if (words.length >= 3 && /^(?:dark|light)$/i.test(words[words.length - 2])) valueCount = 2;
    } else if (SHAPE_WORDS.has(last)) relation = 'shape';
    if (!relation) return null;
    const subject = surface(words.slice(0, words.length - valueCount).join(' '));
    const value = surface(words.slice(words.length - valueCount).join(' '));
    if (!subject || !value) return null;
    const lookupText = relation === 'color' ? `what color is ${subject}?` : (relation === 'shape' ? `what shape is ${subject}?` : `what is ${subject} made of?`);
    return { subject, relation, value, lookupText, pattern: 'yesno-' + relation, ...(modifier ? { timeModifier: modifier } : {}) };
  }
  return null;
}

// Parse a question that asks about a negative fact, such as "what is not
// red?" or "which object is not a tool?". It returns the underlying relation,
// excluded value and optional subject constraint; the answer is the subject.
function parseNegativeQuestion(text) {
  const raw = surface(text);
  if (!raw || !isQuestionLike(raw) || !hasNegationCue(raw)) return null;
  const core = normalizeNegationText(raw)
    .replace(/^(?:please\s+)?(?:(?:can|could|would|will)\s+you\s+(?:tell\s+me|say)|do\s+you\s+know|tell\s+me)\s+/i, '')
    .trim();
  let m;
  if ((m = /^(?:what|which)(?: ([a-z]+))? (?:is|are) (?:not|never) (?:made|built) (?:of|from|out of) (.+?)\??$/i.exec(core))) {
    const noun = lower(m[1] || '');
    return { relation: 'material', object: surface(m[2]), subjectConstraint: GENERIC_OBJECT_NOUNS.has(noun) ? null : noun, pattern: 'negative-material' };
  }
  if ((m = /^(?:what|which)(?: ([a-z]+))? (?:is|are) (?:not|never) (.+?)\??$/i.exec(core))) {
    const noun = lower(m[1] || '');
    const pred = surface(m[2]);
    const tokens = contentTokens(pred);
    const last = tokens[tokens.length - 1] || '';
    const relation = MATERIAL_WORDS.has(last) ? 'material' : (COLOR_WORDS.has(last) ? 'color' : (SHAPE_WORDS.has(last) ? 'shape' : 'property'));
    return { relation, object: pred, subjectConstraint: GENERIC_OBJECT_NOUNS.has(noun) ? null : noun, pattern: 'negative-predicate' };
  }
  return null;
}

function sameFactObject(a, b) {
  const x = contentTokens(a).join(' '), y = contentTokens(b).join(' ');
  return x && y ? x === y : lower(a) === lower(b);
}

// Look up stored negative facts that support a negative question. Only facts
// explicitly recorded with negative polarity can match.
export function lookupNegativeFacts(facts, text) {
  const query = parseNegativeQuestion(text);
  if (!query) return { query: null, matches: [] };
  const constraintTokens = query.subjectConstraint ? contentTokens(query.subjectConstraint) : [];
  const matches = (facts || []).filter(f => {
    if (!f || factPolarity(f) !== 'negative') return false;
    if (f.relation !== query.relation || !sameFactObject(f.object, query.object)) return false;
    if (constraintTokens.length) {
      const subject = new Set(contentTokens(f.subject));
      if (!constraintTokens.every(t => subject.has(t))) return false;
    }
    return true;
  });
  return { query, matches };
}

// Extract a typed fact from a taught question/answer pair. The question supplies
// the relation and subject; the taught reply supplies the object. This is the
// main path for ordinary question/answer teaching.
export function extractFactFromQuestion(text, answer, options = {}) {
  const negativePolarity = options.negativePolarity !== false;
  let ans = surface(answer);
  if (!ans) return null;
  const negativeQuery = negativePolarity ? parseNegativeQuestion(text) : null;
  if (negativeQuery) {
    const statement = extractFactFromStatement(ans, options);
    if (statement) return statement;
    return makeFact(ans, negativeQuery.relation, negativeQuery.object, text, 'question', 'negative');
  }
  const quotedNegation = negativePolarity && hasNegationCue(ans);
  const answerPolarity = quotedNegation ? 'negative' : 'positive';
  if (quotedNegation) ans = stripNegationCue(ans);
  if (!ans) return null;
  const queries = extractQuestionQueries(text);
  if (!queries.length) return null;
  const q = queries[0];
  const fact = makeFact(q.subject, q.relation, ans, text, 'question', answerPolarity);
  if (fact && q.verb) fact.verb = q.verb;
  return fact;
}

// Extract a typed fact from any taught pair. Statements are parsed directly
// (the stated object wins); otherwise the question wording supplies the
// subject/relation and the reply supplies the object.
export function extractFactFromPair(input, replyText, options = {}) {
  const statement = extractFactFromStatement(input, options);
  if (statement) {
    // A correction that supplies a full statement can replace an original
    // negative statement (the correction path for a polarity conflict).
    if (options.negativePolarity !== false && statement.polarity === 'negative') {
      const correctedStatement = extractFactFromStatement(replyText, options);
      if (correctedStatement) return correctedStatement;
    }
    const ans = surface(replyText);
    if (ans && statement.relation === 'property' && lower(statement.object) !== lower(ans) && lower(statement.object).endsWith(' ' + lower(ans))) {
      return { ...statement, object: ans };
    }
    return statement;
  }
  // A correction to a negative question can be given as a full statement
  // ("the ball is red"); prefer that explicit corrected fact.
  if (options.negativePolarity !== false && hasNegationCue(input) && isQuestionLike(input)) {
    const correctedStatement = extractFactFromStatement(replyText, options);
    if (correctedStatement) return correctedStatement;
  }
  return extractFactFromQuestion(input, replyText, options);
}

export function collectFacts(recordsOrStore, options = {}) {
  const records = Array.isArray(recordsOrStore) ? recordsOrStore : (recordsOrStore?.all ? recordsOrStore.all() : []);
  const out = [];
  for (const rec of records) {
    if (!rec || rec.kind === 'equivalence' || rec.withdrawn) continue;
    let fact = rec.fact || extractFactFromPair(rec.input, rec.reply, options);
    if (options.timeFacts !== false) {
      if (fact && !fact.time) {
        const temporal = extractFactFromPair(rec.input, rec.reply, { ...options, timeFacts: true });
        if (temporal?.time) fact = temporal;
      }
    } else if (fact && fact.time) {
      // Flag off must restore the pre-time-layer fact extraction.
      fact = extractFactFromPair(rec.input, rec.reply, { ...options, timeFacts: false });
    }
    if (!fact || !fact.subject || !fact.relation || !fact.object) continue;
    out.push({
      recordId: rec.id,
      subject: fact.subject,
      relation: fact.relation,
      object: fact.object,
      wording: fact.wording || rec.input,
      kind: fact.kind || 'statement',
      ...(factPolarity(fact) === 'negative' ? { polarity: 'negative' } : {}),
      ...(fact.verb ? { verb: fact.verb } : {}),
      ...(fact.relation === 'comparison' ? {
        scale: fact.scale,
        direction: fact.direction,
        ...(fact.altScales ? { altScales: fact.altScales.slice() } : {}),
        comparative: fact.comparative
      } : {}),
      ...(fact.relation === 'category' ? {
        objectKey: fact.objectKey || categoryKeyFor(fact.object)
      } : {}),
      ...(fact.relation === 'category-property' ? {
        property: fact.property || fact.object,
        form: fact.form || 'can',
        polarity: fact.polarity === 'negative' ? 'negative' : 'positive',
        ...(fact.subjectStyle ? { subjectStyle: fact.subjectStyle } : {}),
        objectKey: categoryKeyFor(fact.property || fact.object)
      } : {}),
      ...(fact.relation === 'estimate' ? {
        estimateMarker: fact.estimateMarker,
        estimateWord: fact.estimateWord,
        estimateCanon: fact.estimateCanon,
        estimateAmount: fact.estimateAmount,
        estimateFamily: fact.estimateFamily,
        estimateUnit: fact.estimateUnit ?? null,
        estimateUnitLabel: fact.estimateUnitLabel ?? null,
        estimateItemKey: fact.estimateItemKey ?? null,
        estimateItemLabel: fact.estimateItemLabel ?? null,
        estimateEventKey: fact.estimateEventKey ?? null
      } : {}),
      ...(fact.relation === 'quantifier' ? {
        quantifier: fact.quantifier,
        quantifierWord: fact.quantifierWord || fact.quantifier,
        quantifierForm: fact.quantifierForm,
        quantifierVerb: fact.quantifierVerb || null,
        quantifierObjectKey: fact.quantifierObjectKey || '',
        quantifierPredicateKey: fact.quantifierPredicateKey,
        quantifierObject: fact.quantifierObject || ''
      } : {}),
      ...(fact.relation === 'percent-base' || fact.relation === 'percent-link' || fact.relation === 'percent-change' ? {
        ...(fact.percentValue !== undefined ? { percentValue: fact.percentValue } : {}),
        ...(fact.percentDirection !== undefined ? { percentDirection: fact.percentDirection } : {}),
        ...(fact.percentKey !== undefined ? { percentKey: fact.percentKey } : {}),
        ...(fact.percentUnit !== undefined ? { percentUnit: fact.percentUnit } : {})
      } : {}),
      ...(fact.relation === 'quantity' && fact.quantityFamily ? {
        quantityKnown: !!fact.quantityKnown,
        quantityValue: fact.quantityValue ?? null,
        quantityRaw: fact.quantityRaw,
        quantityUnit: fact.quantityUnit,
        quantityUnitLabel: fact.quantityUnitLabel,
        quantityFamily: fact.quantityFamily,
        quantityExp: fact.quantityExp ?? null,
        quantityItem: fact.quantityItem ?? null,
        quantityItemLabel: fact.quantityItemLabel ?? null,
        quantityMeasure: fact.quantityMeasure || fact.quantityFamily
      } : {}),
      ...(fact.time ? {
        time: { ...fact.time },
        timeKey: fact.time.key || null
      } : {}),
      ...(fact.timeModifier ? { timeModifier: fact.timeModifier } : {}),
      subjectKey: fact.subjectKey || entityKey(fact.subject),
      support: Math.max(1, Number(rec.support) || 1),
      source: rec.provenance?.origin || 'teach'
    });
  }
  return out;
}

// Single-valued plain facts: an explicit teaching of a new value replaces the
// old value for the same subject and relation instead of keeping both. Only
// relations that hold one value per subject are listed. Time, duration,
// location, generic property, bounds, estimates, comparisons, category links,
// counts with different items and percent links stay multi-valued.
const SINGLE_VALUED_RELATIONS = new Set([
  'capital', 'color', 'material', 'shape', 'name'
]);

export function singleValuedFactKey(fact) {
  if (!fact || !fact.relation) return null;
  if (fact.kind && fact.kind !== 'statement') return null;
  if (factPolarity(fact) !== 'positive') return null;
  if (/^(?:not|never|no)\b/i.test(String(fact.object || '').trim())) return null;
  const subject = fact.subjectKey || entityKey(fact.subject || '');
  const when = fact.time?.key ? '|time:' + fact.time.key : '';
  const mod = fact.timeModifier ? '|mod:' + fact.timeModifier : '';
  if (fact.relation === 'quantity' && fact.quantityFamily) {
    const item = fact.quantityFamily === 'count' ? (fact.quantityItem || fact.quantityItemLabel || '') : '';
    return subject + '|quantity|' + fact.quantityFamily + '|' + item + when + mod;
  }
  if (SINGLE_VALUED_RELATIONS.has(fact.relation)) return subject + '|' + fact.relation + when + mod;
  return null;
}

function categoryKeyFor(label) {
  return String(label || '').toLowerCase().replace(/^(a|an|the)\s+/, '').replace(/\s+/g, ' ').trim();
}

function overlapCount(a, b) {
  let n = 0;
  for (const t of a) if (b.has(t)) n++;
  return n;
}

function factMatchScore(queryTokens, subjectTokens) {
  if (!queryTokens.size || !subjectTokens.size) return 0;
  let shared = 0;
  for (const t of queryTokens) if (subjectTokens.has(t)) shared++;
  if (!shared) return 0;
  const minSize = Math.min(queryTokens.size, subjectTokens.size);
  const containment = shared / minSize;
  if (containment < 0.66) return 0;
  const union = queryTokens.size + subjectTokens.size - shared;
  const jaccard = shared / Math.max(1, union);
  return +(0.75 * containment + 0.25 * jaccard).toFixed(4);
}

// Resolve one query token to stored subject vocabulary. Exact tokens never
// change. Unknown tokens may use bounded edit distance only when the nearest
// stored token is unique; a tie aborts the query.
function resolveQueryToken(token, vocab) {
  if (vocab.has(token)) return { token, fuzzy: false, tie: false };
  let best = null;
  let bestDist = Infinity;
  let tie = false;
  let shortBest = null;
  let shortTie = false;
  for (const candidate of vocab) {
    if (!candidate || !token || candidate[0] !== token[0]) continue;
    const limit = maxSpellingDistance(token, candidate);
    if (limit > 0) {
      const dist = spellingDistance(token, candidate);
      if (dist > limit) continue;
      if (dist < bestDist) { best = candidate; bestDist = dist; tie = false; }
      else if (dist === bestDist && candidate !== best) tie = true;
    } else if (shortTypoOneEdit(token, candidate)) {
      if (!shortBest) shortBest = candidate;
      else if (candidate !== shortBest) shortTie = true;
    }
  }
  if (tie) return { token: null, fuzzy: true, tie: true };
  if (best) return { token: best, fuzzy: true, tie: false };
  // An ambiguous 3-letter insertion/deletion/swap (for example hll -> hall or
  // hill) stays unresolved instead of rewriting the subject. Other subject
  // tokens and the head can still match, and if they do not, lookup abstains.
  if (shortBest && !shortTie) return { token: shortBest, fuzzy: true, tie: false };
  return { token: null, fuzzy: false, tie: false };
}

// Look up active recorded facts for a question. Returns matches ranked by
// subject agreement; multiple matches with the same subject are kept so the
// generator can use its normal candidate selection and confidence path.
// Different subjects that tie are ambiguous and abstain.
export function lookupFacts(facts, text, { polarity = null, timeModifier = null } = {}) {
  // A negative question is never treated as its positive form; callers use
  // lookupNegativeFacts to answer from stored negative facts instead.
  if (hasNegationCue(text)) return [];
  const queries = extractQuestionQueries(text);
  if (!queries.length) return [];
  const matches = [];
  const seen = new Set();
  for (const query of queries) {
    let _rel = query.relation;
    if (_rel === 'color' && !(facts || []).some(f => f && f.relation === 'color')) {
      if ((facts || []).some(f => f && f.relation === 'material' && COLOR_WORDS.has(String(f.object || '').trim().toLowerCase()))) _rel = 'material';
    }
    const sameRel = (facts || []).filter(f => f && f.relation === _rel
      && (polarity === null || factPolarity(f) === polarity)
      && (!query.verb || !f.verb || f.verb === query.verb));
    if (!sameRel.length) continue;
    const qTimeMod = query.timeModifier || timeModifier || null;
    // Per-subject time handling: a time fact on one subject must not affect
    // another subject (e.g. colour facts share one relation across subjects).
    const subjKey = query.subjectKey || null;
    const subjectRel = (subjKey ? sameRel.filter(f => f.subjectKey === subjKey) : sameRel);
    const subjectPool = subjectRel.length ? subjectRel : sameRel;
    let matchPool = sameRel;
    if (qTimeMod) {
      const withMod = subjectPool.filter(f => f.timeModifier === qTimeMod);
      if (withMod.length) matchPool = withMod;
      else if (subjectPool.some(f => f.timeModifier)) matchPool = [];
    } else if (subjectPool.some(f => f.timeModifier)) {
      const hasPlain = subjectPool.some(f => !f.timeModifier);
      if (hasPlain) {
        // A timeless/plain fact settles the plain question; time-modified facts
        // only answer their own modified questions.
        matchPool = subjectPool.filter(f => !f.timeModifier);
      } else {
        const distinct = new Set(subjectPool.filter(f => f.timeModifier).map(f => String(f.object || '').trim().toLowerCase()));
        if (distinct.size > 1) matchPool = [];
      }
    }
    if (!matchPool.length && qTimeMod && subjectPool.some(f => f.timeModifier)) continue;
    const vocab = new Set();
    for (const fact of sameRel) for (const t of contentTokens(fact.subject)) vocab.add(t);
    const objectVocab = new Set();
    for (const fact of sameRel) for (const t of contentTokens(fact.object)) objectVocab.add(t);

    const qRaw = [...new Set(contentTokens(query.subject))];
    const contextTokens = [...new Set(contentTokens(query.context || ''))];
    const resolved = [];
    const unresolved = [];
    let fuzzyUsed = false;
    let fuzzyTie = false;
    for (const token of qRaw) {
      const r = resolveQueryToken(token, vocab);
      if (r.tie) { fuzzyTie = true; break; }
      if (r.token) { resolved.push(r.token); if (r.fuzzy) fuzzyUsed = true; }
      else { unresolved.push(token); resolved.push(token); }
    }
    if (fuzzyTie) continue;
    const qResolved = [...new Set(resolved)];
    const qCore = qResolved.filter(t => !SUBJECT_NOISE.has(t));
    const qHeadRaw = subjectHead(query.subject);
    const qHeadInfo = qHeadRaw ? resolveQueryToken(qHeadRaw, vocab) : { token: '' };
    const qHead = qHeadInfo.token || qHeadRaw;

    const regular = [];
    const contextCandidates = [];
    for (const fact of matchPool) {
      const fRaw = [...new Set(contentTokens(fact.subject))];
      const fRawSet = new Set(fRaw);
      const fCore = subjectTokens(fact.subject);
      const fCoreSet = new Set(fCore);
      const fHead = subjectHead(fact.subject);
      const objectTokens = new Set(contentTokens(fact.object));
      const contextObjectMatch = contextTokens.length > 0 && contextTokens.some(t => objectTokens.has(t));
      const sameHead = !!(qHead && fHead && (qHead === fHead || (subjectTokens(qHead)[0] === subjectTokens(fHead)[0] && qHead === fHead)));
      const headMatches = !!(qHead && fHead && (qHead === fHead || withinTypoLimit(qHead, fHead)));

      if (!qCore.length) {
        // Predicate-only reordered clauses ("who wakes?", "what opens?")
        // need the leading value to match the stored object.
        if (!contextObjectMatch) continue;
        if (!qResolved.some(t => fRawSet.has(t))) continue;
        contextCandidates.push({ fact, score: 0.65, fuzzyUsed, contextObjectMatch, queryTokens: qResolved.filter(t => fRawSet.has(t)) });
        continue;
      }
      const qSet = new Set(qCore);
      const score = factMatchScore(qSet, fCoreSet);
      const shared = overlapCount(qSet, fCoreSet);
      if (score) {
        const strictSubset = qSet.size < fCoreSet.size;
        const headConflict = strictSubset && qHead && fHead && !headMatches && !contextObjectMatch && !['quantity', 'duration'].includes(query.relation);
        if (headConflict) continue;
        const extras = qCore.filter(t => !fRawSet.has(t) && !fCoreSet.has(t));
        // An unseen subject (extra tokens not present in any stored fact)
        // must not attach to a known fact via a shared head noun: that is a
        // guess. Only an exact subject (no extras) or a reordered context
        // match may answer.
        const extrasOk = !extras.length || contextObjectMatch || (qHead && fHead && headMatches) || query.relation === 'quantity';
        if (!extrasOk) continue;
        regular.push({
          fact, score, fuzzyUsed, contextObjectMatch,
          queryTokens: qCore.filter(t => fRawSet.has(t) || fCoreSet.has(t))
        });
        continue;
      }
      if (contextObjectMatch && shared >= 1) {
        contextCandidates.push({
          fact, score: 0.5 + 0.05 * shared, fuzzyUsed, contextObjectMatch,
          queryTokens: qCore.filter(t => fRawSet.has(t) || fCoreSet.has(t))
        });
      }
    }

    let chosen = [];
    if (regular.length) {
      const top = Math.max(...regular.map(c => c.score));
      chosen = regular.filter(c => c.score === top);
      const distinct = new Set(chosen.map(c => c.fact.subjectKey || entityKey(c.fact.subject)));
      if (distinct.size > 1) {
        if (contextTokens.length) {
          const narrowed = chosen.filter(c => c.contextObjectMatch);
          if (narrowed.length) chosen = narrowed;
        }
        const distinctAfter = new Set(chosen.map(c => c.fact.subjectKey || entityKey(c.fact.subject)));
        if (distinctAfter.size > 1 || fuzzyUsed) chosen = [];
      }
    } else if (contextCandidates.length) {
      // Context-selected reordered forms need one unambiguous subject.
      const distinct = new Set(contextCandidates.map(c => c.fact.subjectKey || entityKey(c.fact.subject)));
      if (distinct.size === 1) chosen = contextCandidates;
    }
    for (const c of chosen) {
      const fact = c.fact;
      const key = fact.recordId + '|' + query.relation + '|' + fact.object;
      if (seen.has(key)) continue;
      seen.add(key);
      matches.push({
        ...fact,
        queryPattern: query.pattern,
        querySubject: query.subject,
        queryTokens: c.queryTokens,
        score: c.score
      });
    }
  }
  matches.sort((a, b) => b.score - a.score || b.support - a.support || String(a.recordId).localeCompare(String(b.recordId)));
  return matches;
}

export function isQuestionLike(text) {
  const t = surface(text);
  if (!t) return false;
  if (/\?\s*$/.test(String(text || '').trim())) return true;
  return /^(?:what|which|where|when|who|whom|whose|why|how|is|are|was|were|do|does|did|can|could|would|should|will|has|have)\b/i.test(t);
}

// Candidate fact index: a broader, IDF-weighted finder used by the candidate
// engine. It indexes each taught fact by its subject and object word forms and
// by learned content words weighted so words that appear in few facts count
// more. A reworded or slightly misspelled subject still pulls its fact into
// the candidate set. It never reads held-out data; it only ranks facts already
// in the supplied list.
export function lookupFactCandidates(facts, text, { polarity = null, max = 4 } = {}) {
  if (hasNegationCue(text)) return [];
  const queries = extractQuestionQueries(text);
  if (!queries.length) return [];
  const factList = Array.isArray(facts) ? facts : [];
  const N = Math.max(1, factList.length);
  const df = new Map();
  for (const f of factList) {
    if (!f) continue;
    const words = new Set([
      ...contentTokens(f.subject || ''),
      ...contentTokens(f.object || ''),
      ...contentTokens(f.wording || '')
    ]);
    for (const w of words) df.set(w, (df.get(w) || 0) + 1);
  }
  const idf = w => Math.log((N + 1) / ((df.get(w) || 0) + 1)) + 1;
  const out = [];
  const seen = new Set();
  for (const query of queries) {
    const sameRel = factList.filter(f => f && f.relation === query.relation
      && (polarity === null || factPolarity(f) === polarity)
      && (!query.verb || !f.verb || f.verb === query.verb));
    if (!sameRel.length) continue;
    const qTokens = [...new Set(contentTokens(query.subject || ''))];
    if (!qTokens.length) continue;
    const scored = [];
    for (const f of sameRel) {
      const fTokens = new Set([
        ...contentTokens(f.subject || ''),
        ...contentTokens(f.object || '')
      ]);
      let score = 0;
      let matched = 0;
      const matchedTokens = [];
      for (const qt of qTokens) {
        let best = 0;
        let bestToken = null;
        for (const ft of fTokens) {
          const limit = maxSpellingDistance(qt, ft);
          const close = limit > 0
            ? spellingDistance(qt, ft) <= limit
            : spellingDistance(qt, ft) <= 1 && (qt.length === ft.length || Math.abs(qt.length - ft.length) === 1);
          if (close) {
            const w = idf(ft);
            if (w > best) { best = w; bestToken = ft; }
          }
        }
        if (bestToken) {
          score += best;
          matched += 1;
          matchedTokens.push(bestToken);
        }
      }
      const qWeight = qTokens.reduce((s, t) => s + idf(t), 0) || 1;
      let norm = score / qWeight;
      const ctx = contentTokens(query.context || '');
      if (ctx.length && ctx.some(t => contentTokens(f.object || '').includes(t))) {
        norm = Math.min(1, norm + 0.1);
      }
      if (matched > 0) scored.push({ f, norm, matchedTokens });
    }
    if (!scored.length) continue;
    const top = Math.max(...scored.map(s => s.norm));
    const chosen = scored.filter(s => s.norm >= Math.max(0.3, top - 0.15));
    for (const { f, norm, matchedTokens } of chosen.slice(0, max)) {
      const key = (f.recordId || '') + '|' + query.relation + '|' + (f.object || '');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        ...f,
        queryPattern: 'candidate-index',
        querySubject: query.subject,
        queryTokens: matchedTokens,
        score: norm
      });
    }
  }
  out.sort((a, b) => (b.score || 0) - (a.score || 0) || String(a.recordId || '').localeCompare(String(b.recordId || '')));
  return out.slice(0, max * 2);
}

// Two-hop join over taught facts: a question can name an entity through a
// first fact and ask for a property of the entity found by the second fact.
// Returns synthetic fact matches (final object) or [] when a link is missing
// or ambiguous. Never invents a middle entity.
export function resolveTwoHopQuestion(text, facts) {
  const raw = surface(text);
  if (!raw || !isQuestionLike(raw)) return [];
  const fList = Array.isArray(facts) ? facts : [];
  function factsFor(rel, subjectStr) {
    const key = entityKey(subjectStr);
    return fList.filter(f => f && f.relation === rel && entityKey(f.subject) === key);
  }
  function oneFact(rel, subjectStr) {
    const found = factsFor(rel, subjectStr);
    return found.length === 1 ? found[0] : null;
  }
  const out = [];
  let m;

  // Owner-mediated joins: item -> owner -> (location/job/name).
  // "where is the shop owned by the owner of the violin?" uses the shop's
  // owner, but only when that owner is also the owner of the named item.
  let mOwned = /^where is (?:the )?(.+?) own\w* by (?:the )?owner of (.+?)\??$/i.exec(raw);
  if (mOwned) {
    const item = surface(mOwned[1]);
    const ownerItem = surface(mOwned[2]);
    const ownerFact = oneFact('owner', item);
    const ownerOfOwnerItem = oneFact('owner', ownerItem);
    if (!ownerFact || !ownerOfOwnerItem) return [];
    if (entityKey(ownerFact.object) !== entityKey(ownerOfOwnerItem.object)) return [];
    const intermediate = surface(ownerFact.object);
    const second = oneFact('location', intermediate);
    if (!second) return [];
    if (surface(second.object) === intermediate) return [];
    out.push({
      subject: item,
      relation: 'location',
      object: second.object,
      wording: second.object,
      kind: 'inferred',
      subjectKey: entityKey(item),
      queryPattern: 'two-hop-owner',
      querySubject: item,
      queryTokens: [...new Set(contentTokens(item))],
      score: 1,
      recordId: 'twohop:' + item + ':location'
    });
    return out;
  }

  const ownerPatterns = [
    [/^where does (?:the )?owner of (.+?) live\??$/i, 'location'],
    [/^which (?:city|town|place|country|area|room|building) is (?:the )?owner of (.+?) in\??$/i, 'location'],
    [/^what (?:city|town|place|country|area|room|building) does (?:the )?owner of (.+?) live in\??$/i, 'location'],
    [/^which (?:city|town|place|country|area|room|building) is (?:the )?(.+?)'s owner in\??$/i, 'location'],
    [/^what is the job of (?:the )?(.+?)'s owner\??$/i, 'job'],
    [/^what is the job of (?:the )?owner of (.+?)\??$/i, 'job'],
    [/^what is (?:the )?owner of (?:the )?(.+?) called\??$/i, 'name'],
    [/^what is (?:the )?(.+?)'s owner called\??$/i, 'name']
  ];
  for (const [re, finalRel] of ownerPatterns) {
    m = re.exec(raw);
    if (!m) continue;
    const item = surface(m[1]);
    const ownerFact = oneFact('owner', item);
    if (!ownerFact) return [];
    const intermediate = surface(ownerFact.object);
    const second = oneFact(finalRel, intermediate);
    if (!second) return [];
    if (surface(second.object) === intermediate) return [];
    out.push({
      subject: item,
      relation: finalRel,
      object: second.object,
      wording: second.object,
      kind: 'inferred',
      subjectKey: entityKey(item),
      queryPattern: 'two-hop-owner',
      querySubject: item,
      queryTokens: [...new Set(contentTokens(item))],
      score: 1,
      recordId: 'twohop:' + item + ':' + finalRel
    });
    return out;
  }

  // Location chain: "which country is the mill in?" when mill -> york -> england.
  m = /^which (?:city|town|place|country|area|room|building|water) is (.+?) in\??$/i.exec(raw);
  if (m) {
    const item = surface(m[1]);
    const direct = oneFact('location', item);
    if (!direct) return [];
    const intermediate = surface(direct.object);
    const second = oneFact('location', intermediate);
    if (!second) return [];
    if (surface(second.object) === intermediate) return [];
    out.push({
      subject: item,
      relation: 'location',
      object: second.object,
      wording: second.object,
      kind: 'inferred',
      subjectKey: entityKey(item),
      queryPattern: 'two-hop-location',
      querySubject: item,
      queryTokens: [...new Set(contentTokens(item))],
      score: 1,
      recordId: 'twohop:' + item + ':location'
    });
    return out;
  }

  return [];
}

export { MATERIAL_WORDS, COLOR_WORDS };
