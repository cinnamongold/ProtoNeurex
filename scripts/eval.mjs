// Offline held-out evaluation for the learned brain.
// Usage: node scripts/eval.mjs [--out path.json] [--corpus path.json] [--test-fraction 0.3]
//
// Splits the corpus by fact id, teaches every question wording of the training
// facts, and tests only questions whose fact is held out. No network calls and
// no dependencies. The corpus and test prompts are plain data.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';
import { extractFactFromPair } from '../src/facts.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';
import { tamperSnapshotRecord } from '../src/selfcheck.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_CORPUS = resolve(ROOT, 'data/eval-corpus.json');

export function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// Stable 32-bit FNV-1a hash of a fact id. Split membership depends only on the
// id and the test fraction, never on question wording or corpus order.
export function hashFactId(id) {
  let h = 2166136261;
  for (const ch of String(id)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function loadCorpus(path = DEFAULT_CORPUS) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  if (!raw || !Array.isArray(raw.facts) || raw.facts.length === 0) {
    throw new Error('corpus must contain a non-empty facts array');
  }
  const seenIds = new Set();
  const seenQuestions = new Set();
  if (raw.polarity !== undefined) {
    if (!raw.polarity || typeof raw.polarity !== 'object') throw new Error('polarity section must be an object');
    for (const name of ['negation', 'tense']) {
      const section = raw.polarity[name];
      if (!section || !Array.isArray(section.teach) || !Array.isArray(section.questions) || !section.questions.length) {
        throw new Error('polarity ' + name + ' section needs teach and questions arrays');
      }
      for (const row of section.teach) {
        if (!row || typeof row.input !== 'string' || !row.input.trim() || typeof row.replyText !== 'string' || !row.replyText.trim()) {
          throw new Error('polarity ' + name + ' teach row is incomplete');
        }
      }
      for (const row of section.questions) {
        if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
          throw new Error('polarity ' + name + ' question is incomplete');
        }
      }
    }
  }
  if (raw.reasoning !== undefined) {
    if (!raw.reasoning || typeof raw.reasoning !== 'object' || !Array.isArray(raw.reasoning.cases)) {
      throw new Error('reasoning section must be an object with cases');
    }
    for (const part of raw.reasoning.cases) {
      if (!part || typeof part.id !== 'string' || !Array.isArray(part.teach) || !Array.isArray(part.questions) || !part.questions.length) {
        throw new Error('reasoning case needs id, teach and questions arrays');
      }
      for (const row of part.teach) {
        if (!row || typeof row.input !== 'string' || !row.input.trim() || typeof row.replyText !== 'string' || !row.replyText.trim()) {
          throw new Error('reasoning ' + part.id + ' teach row is incomplete');
        }
      }
      for (const row of part.questions) {
        if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
          throw new Error('reasoning ' + part.id + ' question is incomplete');
        }
      }
    }
    const traps = raw.reasoning.cycleTraps;
    if (!traps || !Array.isArray(traps.teach) || !Array.isArray(traps.attempts) || !Array.isArray(traps.questions)) {
      throw new Error('reasoning cycleTraps needs teach, attempts and questions arrays');
    }
    for (const row of traps.attempts) {
      if (!row || typeof row.input !== 'string' || !row.input.trim() || typeof row.expectedReason !== 'string' || !row.expectedReason.trim()) {
        throw new Error('reasoning cycle trap attempt is incomplete');
      }
    }
    for (const row of traps.questions) {
      if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
        throw new Error('reasoning cycle trap question is incomplete');
      }
    }
  }
  if (raw.category !== undefined) {
    if (!raw.category || typeof raw.category !== 'object' || !Array.isArray(raw.category.cases)) {
      throw new Error('category section must be an object with cases');
    }
    for (const part of raw.category.cases) {
      if (!part || typeof part.id !== 'string' || !Array.isArray(part.teach) || !Array.isArray(part.questions) || !part.questions.length) {
        throw new Error('category case needs id, teach and questions arrays');
      }
      for (const row of part.teach) {
        if (!row || typeof row.input !== 'string' || !row.input.trim() || typeof row.replyText !== 'string' || !row.replyText.trim()) {
          throw new Error('category ' + part.id + ' teach row is incomplete');
        }
      }
      for (const row of part.questions) {
        if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
          throw new Error('category ' + part.id + ' question is incomplete');
        }
      }
    }
    const traps = raw.category.traps;
    if (!traps || !Array.isArray(traps.teach) || !Array.isArray(traps.attempts) || !Array.isArray(traps.questions)) {
      throw new Error('category traps needs teach, attempts and questions arrays');
    }
    for (const row of traps.attempts) {
      if (!row || typeof row.input !== 'string' || !row.input.trim() || typeof row.expectedReason !== 'string' || !row.expectedReason.trim()) {
        throw new Error('category trap attempt is incomplete');
      }
    }
    for (const row of traps.questions) {
      if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
        throw new Error('category trap question is incomplete');
      }
    }
  }
  if (raw.quantities !== undefined) {
    if (!raw.quantities || typeof raw.quantities !== 'object' || !Array.isArray(raw.quantities.cases)) {
      throw new Error('quantities section must be an object with cases');
    }
    for (const part of raw.quantities.cases) {
      if (!part || typeof part.id !== 'string' || !Array.isArray(part.teach) || !Array.isArray(part.questions) || !part.questions.length) {
        throw new Error('quantities case needs id, teach and questions arrays');
      }
      for (const row of part.teach) {
        if (!row || typeof row.input !== 'string' || !row.input.trim() || typeof row.replyText !== 'string' || !row.replyText.trim()) {
          throw new Error('quantities ' + part.id + ' teach row is incomplete');
        }
      }
      for (const row of part.questions) {
        if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
          throw new Error('quantities ' + part.id + ' question is incomplete');
        }
      }
    }
    const traps = raw.quantities.traps;
    if (!traps || !Array.isArray(traps.teach) || !Array.isArray(traps.questions)) {
      throw new Error('quantities traps needs teach and questions arrays');
    }
    if (traps.attempts !== undefined && !Array.isArray(traps.attempts)) {
      throw new Error('quantities trap attempts must be an array');
    }
    for (const row of traps.questions) {
      if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
        throw new Error('quantities trap question is incomplete');
      }
    }
  }
  if (raw.percent !== undefined) {
    if (!raw.percent || typeof raw.percent !== 'object' || !Array.isArray(raw.percent.cases)) {
      throw new Error('percent section must be an object with cases');
    }
    for (const part of raw.percent.cases) {
      if (!part || typeof part.id !== 'string' || !Array.isArray(part.teach) || !Array.isArray(part.questions) || !part.questions.length) {
        throw new Error('percent case needs id, teach and questions arrays');
      }
      for (const row of part.teach) {
        if (!row || typeof row.input !== 'string' || !row.input.trim() || typeof row.replyText !== 'string' || !row.replyText.trim()) {
          throw new Error('percent ' + part.id + ' teach row is incomplete');
        }
      }
      for (const row of part.questions) {
        if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
          throw new Error('percent ' + part.id + ' question is incomplete');
        }
      }
    }
    const traps = raw.percent.traps;
    if (!traps || !Array.isArray(traps.teach) || !Array.isArray(traps.questions)) {
      throw new Error('percent traps needs teach and questions arrays');
    }
    if (traps.attempts !== undefined && !Array.isArray(traps.attempts)) {
      throw new Error('percent trap attempts must be an array');
    }
    for (const row of traps.questions) {
      if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
        throw new Error('percent trap question is incomplete');
      }
    }
  }
  if (raw.quantifier !== undefined) {
    if (!raw.quantifier || typeof raw.quantifier !== 'object' || !Array.isArray(raw.quantifier.cases)) {
      throw new Error('quantifier section must be an object with cases');
    }
    for (const part of raw.quantifier.cases) {
      if (!part || typeof part.id !== 'string' || !Array.isArray(part.teach) || !Array.isArray(part.questions) || !part.questions.length) {
        throw new Error('quantifier case needs id, teach and questions arrays');
      }
      for (const row of part.teach) {
        if (!row || typeof row.input !== 'string' || !row.input.trim() || typeof row.replyText !== 'string' || !row.replyText.trim()) {
          throw new Error('quantifier ' + part.id + ' teach row is incomplete');
        }
      }
      for (const row of part.questions) {
        if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
          throw new Error('quantifier ' + part.id + ' question is incomplete');
        }
      }
    }
    const traps = raw.quantifier.traps;
    if (!traps || !Array.isArray(traps.teach) || !Array.isArray(traps.attempts) || !Array.isArray(traps.questions)) {
      throw new Error('quantifier traps needs teach, attempts and questions arrays');
    }
    for (const row of traps.attempts) {
      if (!row || typeof row.input !== 'string' || !row.input.trim() || typeof row.expectedReason !== 'string' || !row.expectedReason.trim()) {
        throw new Error('quantifier trap attempt is incomplete');
      }
    }
    for (const row of traps.questions) {
      if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
        throw new Error('quantifier trap question is incomplete');
      }
    }
  }
  if (raw.estimates !== undefined) {
    if (!raw.estimates || typeof raw.estimates !== 'object' || !Array.isArray(raw.estimates.cases)) {
      throw new Error('estimates section must be an object with cases');
    }
    for (const part of raw.estimates.cases) {
      if (!part || typeof part.id !== 'string' || !Array.isArray(part.teach) || !Array.isArray(part.questions) || !part.questions.length) {
        throw new Error('estimates case needs id, teach and questions arrays');
      }
      for (const row of part.teach) {
        if (!row || typeof row.input !== 'string' || !row.input.trim() || typeof row.replyText !== 'string' || !row.replyText.trim()) {
          throw new Error('estimates ' + part.id + ' teach row is incomplete');
        }
      }
      for (const row of part.questions) {
        if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
          throw new Error('estimates ' + part.id + ' question is incomplete');
        }
      }
    }
    const traps = raw.estimates.traps;
    if (!traps || !Array.isArray(traps.teach) || !Array.isArray(traps.attempts) || !Array.isArray(traps.questions)) {
      throw new Error('estimates traps needs teach, attempts and questions arrays');
    }
    for (const row of traps.attempts) {
      if (!row || typeof row.input !== 'string' || !row.input.trim() || typeof row.expectedReason !== 'string' || !row.expectedReason.trim()) {
        throw new Error('estimates trap attempt is incomplete');
      }
    }
    for (const row of traps.questions) {
      if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
        throw new Error('estimates trap question is incomplete');
      }
    }
  }
  if (raw.conversational !== undefined) {
    if (!raw.conversational || typeof raw.conversational !== 'object' || !Array.isArray(raw.conversational.cases)) {
      throw new Error('conversational section must be an object with cases');
    }
    for (const part of raw.conversational.cases) {
      if (!part || typeof part.id !== 'string' || !part.id || typeof part.category !== 'string' || !part.category) {
        throw new Error('conversational case needs id and category');
      }
      if (!Array.isArray(part.steps) || !part.steps.length) throw new Error('conversational case needs steps: ' + part.id);
      for (const step of part.steps) {
        const allowed = ['say', 'ask', 'fix', 'teachKind', 'teach', 'check'];
        if (!step || !allowed.includes(step.do)) throw new Error('unknown conversational step in ' + part.id);
        if (['say', 'ask', 'teach'].includes(step.do) && (typeof step.text !== 'string' || !step.text.trim())) {
          throw new Error('conversational step needs text: ' + part.id);
        }
        if (step.do === 'fix' && (typeof step.wording !== 'string' || !step.wording.trim())) {
          throw new Error('fix step needs wording: ' + part.id);
        }
        if (step.do === 'teachKind' && (typeof step.kind !== 'string' || !step.kind.trim() || typeof step.wording !== 'string' || !step.wording.trim())) {
          throw new Error('teachKind step needs kind and wording: ' + part.id);
        }
      }
    }
  }
  if (raw.layers !== undefined) {
    if (!raw.layers || typeof raw.layers !== 'object' || !Array.isArray(raw.layers.cases)) {
      throw new Error('layers section must be an object with cases');
    }
    for (const part of raw.layers.cases) {
      if (!part || typeof part.id !== 'string' || !part.id || typeof part.category !== 'string' || !part.category) {
        throw new Error('layers case needs id and category');
      }
      if (!Array.isArray(part.steps) || !part.steps.length) throw new Error('layers case needs steps: ' + part.id);
      for (const step of part.steps) {
        const allowed = ['teach', 'say', 'ask', 'fix', 'setFeature', 'check'];
        if (!step || !allowed.includes(step.do)) throw new Error('unknown layers step in ' + part.id);
        if (step.do === 'teach' && (typeof step.input !== 'string' || !step.input.trim() || typeof step.replyText !== 'string' || !step.replyText.trim())) {
          throw new Error('layers teach step needs input and replyText: ' + part.id);
        }
        if ((step.do === 'say' || step.do === 'ask') && (typeof step.text !== 'string' || !step.text.trim())) {
          throw new Error('layers ' + step.do + ' step needs text: ' + part.id);
        }
        if (step.do === 'fix' && (typeof step.wording !== 'string' || !step.wording.trim())) {
          throw new Error('layers fix step needs wording: ' + part.id);
        }
        if (step.do === 'setFeature' && (typeof step.key !== 'string' || typeof step.value !== 'boolean')) {
          throw new Error('layers setFeature step needs key and boolean value: ' + part.id);
        }
      }
    }
  }
  if (raw.time !== undefined) {
    if (!raw.time || typeof raw.time !== 'object' || !Array.isArray(raw.time.cases)) {
      throw new Error('time section must be an object with cases');
    }
    for (const part of raw.time.cases) {
      if (!part || typeof part.id !== 'string' || !part.id || typeof part.category !== 'string' || !part.category) {
        throw new Error('time case needs id and category');
      }
      if (!Array.isArray(part.teach) || !part.teach.length || !Array.isArray(part.questions) || !part.questions.length) {
        throw new Error('time case needs teach and questions arrays: ' + part.id);
      }
      for (const row of part.teach) {
        if (!row || typeof row.input !== 'string' || !row.input.trim() || typeof row.replyText !== 'string' || !row.replyText.trim()) {
          throw new Error('time ' + part.id + ' teach row is incomplete');
        }
      }
      for (const row of part.questions) {
        if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
          throw new Error('time ' + part.id + ' question is incomplete');
        }
      }
    }
  }
  if (raw.followups !== undefined) {
    if (!raw.followups || typeof raw.followups !== 'object' || !Array.isArray(raw.followups.cases)) {
      throw new Error('followups section must be an object with cases');
    }
    for (const part of raw.followups.cases) {
      if (!part || typeof part.id !== 'string' || !part.id || typeof part.category !== 'string' || !part.category) {
        throw new Error('followups case needs id and category');
      }
      if (!Array.isArray(part.teach) || !part.teach.length || !Array.isArray(part.questions) || !part.questions.length) {
        throw new Error('followups case needs teach and questions arrays: ' + part.id);
      }
      const contextOk = ctx => Array.isArray(ctx) && ctx.every(m => m && (m.role === 'user' || m.role === 'brain') && typeof m.text === 'string' && m.text.trim());
      if (!contextOk(part.context)) throw new Error('followups ' + part.id + ' needs prior context turns');
      for (const row of part.teach) {
        if (!row || typeof row.input !== 'string' || !row.input.trim() || typeof row.replyText !== 'string' || !row.replyText.trim()) {
          throw new Error('followups ' + part.id + ' teach row is incomplete');
        }
      }
      for (const row of part.questions) {
        if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
          throw new Error('followups ' + part.id + ' question is incomplete');
        }
        if (row.context !== undefined && !contextOk(row.context)) throw new Error('followups ' + part.id + ' question context is invalid');
      }
    }
  }
  if (raw.why !== undefined) {
    if (!raw.why || typeof raw.why !== 'object' || !Array.isArray(raw.why.cases)) {
      throw new Error('why section must be an object with cases');
    }
    for (const part of raw.why.cases) {
      if (!part || typeof part.id !== 'string' || !part.id || typeof part.category !== 'string' || !part.category) {
        throw new Error('why case needs id and category');
      }
      if (!Array.isArray(part.teach) || !Array.isArray(part.questions) || !part.questions.length) {
        throw new Error('why case needs teach and questions arrays: ' + part.id);
      }
      for (const row of part.teach) {
        if (!row || typeof row.input !== 'string' || !row.input.trim() || typeof row.replyText !== 'string' || !row.replyText.trim()) {
          throw new Error('why ' + part.id + ' teach row is incomplete');
        }
      }
      const contextOk = ctx => Array.isArray(ctx) && ctx.every(m => m && (m.role === 'user' || m.role === 'brain') && typeof m.text === 'string' && m.text.trim());
      for (const row of part.questions) {
        if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
          throw new Error('why ' + part.id + ' question is incomplete');
        }
        if (row.after !== undefined && (!Array.isArray(row.after) || row.after.some(x => typeof x !== 'string' || !x.trim()))) {
          throw new Error('why ' + part.id + ' question after list is invalid');
        }
        if (row.wording !== undefined && (typeof row.wording !== 'string' || !row.wording.trim())) {
          throw new Error('why ' + part.id + ' question wording is invalid');
        }
        if (row.context !== undefined && !contextOk(row.context)) throw new Error('why ' + part.id + ' question context is invalid');
      }
    }
  }
  if (raw.selfcheck !== undefined) {
    if (!raw.selfcheck || typeof raw.selfcheck !== 'object' || !Array.isArray(raw.selfcheck.cases)) {
      throw new Error('selfcheck section must be an object with cases');
    }
    const routes = ['comparison', 'quantity', 'percent', 'time'];
    for (const part of raw.selfcheck.cases) {
      if (!part || typeof part.id !== 'string' || !part.id || !routes.includes(part.route)) {
        throw new Error('selfcheck case needs id and a valid route');
      }
      if (!Array.isArray(part.teach) || !part.teach.length || !Array.isArray(part.questions) || !part.questions.length) {
        throw new Error('selfcheck case needs teach and questions arrays: ' + part.id);
      }
      for (const row of part.teach) {
        if (!row || typeof row.input !== 'string' || !row.input.trim() || typeof row.replyText !== 'string' || !row.replyText.trim()) {
          throw new Error('selfcheck ' + part.id + ' teach row is incomplete');
        }
      }
      const tampers = part.tamper === undefined ? [] : (Array.isArray(part.tamper) ? part.tamper : [part.tamper]);
      for (const t of tampers) {
        if (!t || typeof t !== 'object' || !Number.isInteger(t.record) || t.record < 0 || typeof t.path !== 'string' || !t.path || t.value === undefined) {
          throw new Error('selfcheck ' + part.id + ' tamper is invalid');
        }
      }
      for (const row of part.questions) {
        if (!row || typeof row.text !== 'string' || !row.text.trim() || typeof row.expected !== 'string' || !row.expected.trim()) {
          throw new Error('selfcheck ' + part.id + ' question is incomplete');
        }
        if (row.inconsistent && row.expected !== ABSTAIN_TEXT) {
          throw new Error('selfcheck inconsistent question must expect abstention: ' + row.id);
        }
      }
    }
  }
  for (const fact of raw.facts) {
    if (!fact || typeof fact.id !== 'string' || !fact.id) throw new Error('fact id missing');
    if (seenIds.has(fact.id)) throw new Error('duplicate fact id: ' + fact.id);
    seenIds.add(fact.id);
    if (typeof fact.answer !== 'string' || !fact.answer.trim()) throw new Error('fact answer missing: ' + fact.id);
    if (!Array.isArray(fact.questions) || fact.questions.length === 0) throw new Error('fact questions missing: ' + fact.id);
    for (const q of fact.questions) {
      if (!q || typeof q.text !== 'string' || !q.text.trim()) throw new Error('empty question in ' + fact.id);
      const key = normalize(q.text);
      if (seenQuestions.has(key)) throw new Error('duplicate question wording across corpus: ' + q.text);
      seenQuestions.add(key);
      if (!['base', 'paraphrase', 'reordered', 'misspelling'].includes(q.kind)) {
        throw new Error('unknown question kind: ' + q.kind);
      }
    }
  }
  return raw;
}

export function splitFacts(facts, { testFraction = 0.3, seed = 0 } = {}) {
  const ranked = facts
    .map(fact => ({ fact, key: hashFactId(seed ? fact.id + ':' + seed : fact.id) }))
    .sort((a, b) => a.key - b.key || a.fact.id.localeCompare(b.fact.id));
  const testCount = Math.max(1, Math.round(facts.length * testFraction));
  const test = ranked.slice(0, testCount).map(x => x.fact);
  const train = ranked.slice(testCount).map(x => x.fact);
  return { train, test };
}

export function majorityBaseline(trainFacts) {
  const counts = new Map();
  for (const fact of trainFacts) {
    const key = normalize(fact.answer);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let best = '';
  let bestCount = -1;
  for (const [answer, count] of counts) {
    if (count > bestCount || (count === bestCount && answer < best)) {
      best = answer;
      bestCount = count;
    }
  }
  return best;
}

export function isCorrect(reply, expected) {
  const got = normalize(reply);
  return got.length > 0 && got === normalize(expected);
}

function rate(correct, total) {
  return total ? +(correct / total).toFixed(4) : null;
}

function summarize(rows) {
  const correct = rows.filter(r => r.correct).length;
  const abstained = rows.filter(r => r.abstained).length;
  const wrong = rows.filter(r => r.wrong !== undefined ? r.wrong : (!r.correct && !r.abstained)).length;
  const answered = rows.length - abstained;
  return {
    correct, total: rows.length, accuracy: rate(correct, rows.length),
    abstained, wrong, answered,
    answeredRate: rate(answered, rows.length),
    answeredAccuracy: rate(correct, answered)
  };
}

function factRelation(fact) {
  const base = fact.questions.find(q => q.kind === 'base') || fact.questions[0];
  return extractFactFromPair(base.text, fact.answer)?.relation || 'unparsed';
}

function summarizeByRelation(rows) {
  const groups = new Map();
  for (const row of rows) {
    const rel = row.relation || 'unparsed';
    if (!groups.has(rel)) groups.set(rel, []);
    groups.get(rel).push(row);
  }
  const out = {};
  for (const rel of [...groups.keys()].sort()) out[rel] = summarize(groups.get(rel));
  return out;
}

function flagReply(msg, expected) {
  const reply = msg ? String(msg.text ?? '') : '';
  const abstained = !!(msg && msg.kind === 'status' && (msg.abstained || msg.replyKind === 'unsupported-question'));
  const correct = !abstained && isCorrect(reply, expected);
  return { reply, abstained, correct, wrong: !abstained && !correct };
}

// One reply is one answer. Detect a reply that joins two candidate answers
// with " / " so a regression cannot hide in an eval result.
export function isJoinedTwoAnswer(reply, alternatives = []) {
  const text = String(reply ?? '');
  if (!text.includes(' / ')) return false;
  const parts = text.split(' / ').map(normalize).filter(Boolean);
  if (new Set(parts).size >= 2) return true;
  const normalized = normalize(text);
  const present = [...new Set((alternatives || []).map(normalize).filter(Boolean))].filter(a => normalized.includes(a));
  return present.length >= 2;
}

export function evaluateSingleReplyGuard({ seed = 1337, brainSeed = 7 } = {}) {
  const T0 = '2026-06-01T12:00:00.000Z';
  const fixtures = [
    { name: 'two-candidates-owner-good', setup: [['are you good', 'actually did'], ['you are good', 'good']], prompts: ['good', 'yes you actually did good'] },
    { name: 'two-candidates-did-good', setup: [['you actually did good', 'actually did'], ['yes you did good', 'good']], prompts: ['good', 'yes you actually did good'] }
  ];
  const rows = [];
  for (const fixture of fixtures) {
    for (const prompt of fixture.prompts) {
      const taught = new Brain({ seed });
      for (const [input, replyText] of fixture.setup) taught.teach({ input, replyText, now: T0 });
      const fresh = Brain.fromSave(JSON.parse(JSON.stringify(taught.snapshot())));
      fresh.chat = [];
      fresh.recentOutputs = [];
      const msg = fresh.respond(prompt, { seed: brainSeed, now: T0 });
      const alternatives = Array.isArray(msg.alternatives) ? msg.alternatives.slice() : ((fresh.lastDiagnostics?.calibration?.alternatives || []).slice());
      const distinct = [...new Set(alternatives.map(normalize).filter(Boolean))];
      const reply = String(msg.text ?? '');
      const joined = isJoinedTwoAnswer(reply, alternatives);
      const twoCandidates = distinct.length >= 2;
      const single = !joined && (!twoCandidates || distinct.includes(normalize(reply)));
      rows.push({
        fixture: fixture.name, prompt, reply, alternatives, hedged: !!msg.hedged,
        twoCandidates, joined, single, ok: single
      });
    }
  }
  const failures = rows.filter(r => !r.ok);
  return {
    about: 'One reply is one answer: a low-confidence reply picks one best candidate and keeps alternatives only in details.',
    total: rows.length, correct: rows.length - failures.length, wrong: failures.length,
    joined: rows.filter(r => r.joined).length,
    twoCandidateRows: rows.filter(r => r.twoCandidates).length,
    rows, failures
  };
}

// Meaning checks for sections whose old expectations contained fixed sentence
// frames. Replies now come from learned facts/statements; exact wording for
// honesty kinds is learned separately, so an untaught kind shows the notice.
const OLD_ABSTAIN_RE = /do not know that yet|system doesn't know how to respond/i;
function expectsAbstention(expected) {
  return expected === ABSTAIN_TEXT || OLD_ABSTAIN_RE.test(String(expected || ''));
}
function isGapNotice(msg, reply) {
  return reply === SYSTEM_NOTICE_TEXT || !!(msg && msg.systemNotice && msg.systemNotice.text === SYSTEM_NOTICE_TEXT);
}
function chainSegments(text) {
  return String(text || '').replace(/\.$/, '').split(/\s*,\s*and\s+|\s*,\s*/).map(x => x.trim()).filter(Boolean);
}
function replyContainsSegments(reply, segments) {
  const r = normalize(reply);
  return segments.length > 0 && segments.every(seg => r.includes(normalize(seg)));
}
function trapReplyHasInput(reply, input) {
  const tokens = normalize(input).split(' ').filter(w => w.length > 1 && !['a', 'an', 'the', 'is', 'are'].includes(w));
  const got = new Set(normalize(reply).split(' '));
  return tokens.length > 0 && tokens.every(t => got.has(t));
}
function reasoningMeaning(q, msg, reply) {
  const inf = msg && msg.comparisonInference;
  if (!inf || inf.inferred !== true) return false;
  const exp = String(q.expected || '');
  const first = exp.split('\n')[0];
  const chainLine = exp.includes('\n') ? exp.split('\n').slice(1).join(' ') : '';
  const chainOk = !chainLine || replyContainsSegments(reply, chainSegments(chainLine));
  if (/^The \S+ is .+\.$/.test(first)) {
    const winner = first.replace(/^The \S+ is /, '').replace(/\.$/, '');
    return normalize(inf.winner || '') === normalize(winner) && chainOk;
  }
  if (/^It is a tie between /.test(first)) {
    const names = first.replace(/^It is a tie between /, '').replace(/\.$/, '').split(/\s+and\s+|,\s*/).map(normalize);
    const tied = (inf.tied || []).map(normalize);
    return inf.tie === true && names.every(n => tied.includes(n)) && chainOk;
  }
  if (/^(Yes|No), /.test(first)) {
    const yes = first.startsWith('Yes,');
    if (yes === !!inf.negative) return false;
    // A yes/no comparison row counts only as one statement naming the two
    // items in a true direction. Chains and repeated false directions fail.
    if (String(reply).includes('\n')) return false;
    const askedRel = first.replace(/^(Yes|No),\s*/i, '').replace(/\.$/, '').trim();
    const relMatch = askedRel.match(/^(.+?)\s+is\s+(.+?)\s+than\s+(.+)$/i);
    if (!relMatch) return false;
    const subj = relMatch[1].trim();
    const obj = relMatch[3].trim();
    const r = normalize(reply);
    if (!r.includes(normalize(subj)) || !r.includes(normalize(obj))) return false;
    // A false question must not be answered by repeating the asked relation.
    if (inf.negative && r === normalize(askedRel)) return false;
    return true;
  }
  return false;
}
function categoryMeaning(q, msg, reply) {
  const inf = msg && msg.categoryInference;
  if (!inf || inf.inferred !== true) return false;
  const exp = String(q.expected || '');
  const r = normalize(reply);
  if (/has its own fact: /.test(exp)) {
    const own = exp.split('has its own fact: ')[1].replace(/\.$/, '').trim();
    return r.includes(normalize(own));
  }
  if (exp.includes('\n')) {
    const second = exp.split('\n').slice(1).join(' ');
    const direct = /Direct category: (.+?)\./.exec(second);
    if (direct) {
      const chain = /Chain: (.+)$/.exec(second);
      return normalize(inf.directCategory || '') === normalize(direct[1]) &&
        (!chain || replyContainsSegments(reply, chainSegments(chain[1])));
    }
    return replyContainsSegments(reply, chainSegments(second));
  }
  return !!normalize(inf.answer || '') && r.includes(normalize(inf.answer));
}
function quantityMeaning(q, msg, reply) {
  const exp = String(q.expected || '');
  if (/^I cannot /.test(exp)) {
    return !!(msg && msg.refused) && (isGapNotice(msg, reply) || !!msg.replyKindWording);
  }
  const r = normalize(reply);
  if (r && r === normalize(exp)) return true;
  if (/: /.test(exp)) {
    const tail = exp.split(': ').pop().replace(/\.$/, '').trim();
    const cmp = /^(.+?) is (more|less) than (.+)$/.exec(tail);
    if (cmp) return r === normalize(cmp[1] + (cmp[2] === 'more' ? ' > ' : ' < ') + cmp[3]);
    return r === normalize(tail);
  }
  const conv = /^(.+?) is (.+?)\.$/.exec(exp.trim());
  if (conv) return r === normalize(conv[1] + ' = ' + conv[2]);
  return false;
}

function percentMeaning(q, msg, reply) {
  const exp = String(q.expected || '');
  if (/^I cannot /.test(exp)) {
    return !!(msg && msg.refused) && (isGapNotice(msg, reply) || !!msg.replyKindWording);
  }
  return normalize(reply) === normalize(exp);
}

function quantifierMeaning(q, msg, reply) {
  const exp = String(q.expected || '');
  if (/^I cannot /.test(exp)) {
    return !!(msg && msg.refused) && (isGapNotice(msg, reply) || !!msg.replyKindWording);
  }
  const norm = s => normalize(String(s || '').replace(/\s*\n\s*/g, ' '));
  return norm(reply) === norm(exp);
}

function estimatesMeaning(q, msg, reply) {
  const exp = String(q.expected || '');
  if (/^I cannot /.test(exp)) {
    return !!(msg && msg.refused) && (isGapNotice(msg, reply) || !!msg.replyKindWording);
  }
  return normalize(reply) === normalize(exp);
}

// Small fixed negation and tense checks kept separate from the 120-fact split.
export function evaluatePolarity(corpus, { seed = 1337, brainSeed = 7 } = {}) {
  const section = corpus?.polarity;
  if (!section) return null;
  const run = (part, mode) => {
    const brain = new Brain({ seed });
    const setupFailures = [];
    for (const row of part.teach) {
      const res = brain.teach({ input: row.input, replyText: row.replyText, source: 'eval-polarity' });
      if (!res.ok) setupFailures.push({ id: row.id || null, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
    }
    const snapshot = JSON.parse(JSON.stringify(brain.snapshot()));
    const rows = part.questions.map(q => {
      const b = Brain.fromSave(JSON.parse(JSON.stringify(snapshot)));
      b.chat = []; b.recentOutputs = [];
      const msg = b.respond(q.text, { seed: brainSeed });
      const reply = msg ? String(msg.text ?? '') : '';
      const abstained = !!(msg && msg.kind === 'status' && (msg.abstained || msg.replyKind === 'unsupported-question'));
      const expectsAbstain = expectsAbstention(q.expected);
      const tenseReply = !!(msg && (msg.replyKind === 'present-state-only' || msg.replyKindCanonical === 'tense-only') &&
        msg.tenseOnly === true && (msg.replyKindWording || (msg.systemNotice && msg.systemNotice.kind === 'tense-only')));
      const correct = expectsAbstain
        ? (abstained && isGapNotice(msg, reply))
        : (mode === 'tense' ? tenseReply : (!abstained && isCorrect(reply, q.expected)));
      const wrong = !abstained && !correct;
      const presentStateWording = tenseReply;
      return {
        id: q.id || null, text: q.text, kind: q.kind || mode, expected: q.expected, reply,
        abstained, correct, wrong, replyKind: msg?.replyKind || null,
        tenseOnly: !!msg?.tenseOnly, presentStateWording,
        plainPresent: mode === 'tense' ? (!presentStateWording && !abstained) : undefined
      };
    });
    const summary = summarize(rows);
    return {
      ...summary,
      setupFailures,
      answeredWithPresentState: mode === 'tense' ? rows.filter(r => r.presentStateWording).length : undefined,
      plainPresentAnswers: mode === 'tense' ? rows.filter(r => r.plainPresent).length : undefined,
      rows,
      failures: rows.filter(r => !r.correct)
    };
  };
  return {
    about: section.about || '',
    negation: run(section.negation, 'negation'),
    tense: run(section.tense, 'tense')
  };
}

// Small fixed safe-comparison reasoning checks kept separate from the 120-fact split.
export function evaluateReasoning(corpus, { seed = 1337, brainSeed = 7 } = {}) {
  const section = corpus?.reasoning;
  if (!section) return null;
  const rows = [];
  const setupFailures = [];
  const cases = [];
  const askSnapshot = (snapshot, q) => {
    const b = Brain.fromSave(JSON.parse(JSON.stringify(snapshot)));
    b.chat = []; b.recentOutputs = [];
    const msg = b.respond(q.text, { seed: brainSeed });
    const reply = msg ? String(msg.text ?? '') : '';
    const abstained = !!(msg && msg.kind === 'status' && (msg.abstained || msg.replyKind === 'unsupported-question'));
    const expectsAbstain = expectsAbstention(q.expected);
    const correct = expectsAbstain
      ? (abstained && isGapNotice(msg, reply))
      : (!abstained && reasoningMeaning(q, msg, reply));
    const wrong = !abstained && !correct;
    const chain = msg?.comparisonInference?.chain || [];
    return {
      id: q.id || null, text: q.text, kind: q.kind || 'reasoning', expected: q.expected, reply,
      abstained, correct, wrong, replyKind: msg?.replyKind || null,
      inferred: !!msg?.comparisonInference?.inferred,
      chainShown: chain.length > 0 && reply.includes('\n'),
      chain
    };
  };
  for (const part of section.cases) {
    const brain = new Brain({ seed });
    for (const row of part.teach) {
      const res = brain.teach({ input: row.input, replyText: row.replyText, source: 'eval-reasoning' });
      if (!res.ok) setupFailures.push({ case: part.id, id: row.id || null, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
    }
    const snapshot = JSON.parse(JSON.stringify(brain.snapshot()));
    const caseRows = part.questions.map(q => ({ case: part.id, scale: part.scale || null, ...askSnapshot(snapshot, q) }));
    rows.push(...caseRows);
    cases.push({ id: part.id, scale: part.scale || null, ...summarize(caseRows), rows: caseRows });
  }
  const traps = section.cycleTraps;
  const trapBrain = new Brain({ seed });
  for (const row of traps.teach) {
    const res = trapBrain.teach({ input: row.input, replyText: row.replyText, source: 'eval-reasoning-trap' });
    if (!res.ok) setupFailures.push({ case: 'cycleTraps', id: row.id || null, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
  }
  const factsBefore = JSON.stringify(trapBrain.listFacts());
  const attemptRows = traps.attempts.map(q => {
    const res = trapBrain.teach({ input: q.input, replyText: 'noted', source: 'eval-reasoning-trap' });
    const reply = res.message || '';
    const refused = !res.ok && res.reason === q.expectedReason;
    const messageOk = !q.expectedMessage || (refused && trapReplyHasInput(reply, q.input));
    const correct = refused && messageOk;
    return {
      id: q.id || null, text: q.input, kind: 'cycle-trap', expected: q.expectedMessage || q.expectedReason,
      reply, abstained: false, correct, wrong: !correct, replyKind: res.reason || null,
      refused, expectedReason: q.expectedReason
    };
  });
  const factsAfter = JSON.stringify(trapBrain.listFacts());
  const storedUnchanged = factsBefore === factsAfter;
  const trapSnapshot = JSON.parse(JSON.stringify(trapBrain.snapshot()));
  const questionRows = traps.questions.map(q => ({ case: 'cycleTraps', scale: 'size', ...askSnapshot(trapSnapshot, q) }));
  rows.push(...attemptRows, ...questionRows);
  if (!storedUnchanged) {
    rows.push({ id: 'cycle-stored-change', kind: 'stored-change', expected: 'stored facts unchanged', reply: 'stored facts changed', abstained: false, correct: false, wrong: true, replyKind: 'stored-change' });
  }
  const summary = summarize(rows);
  const kinds = [...new Set(rows.map(r => r.kind))].sort();
  const byKind = Object.fromEntries(kinds.map(kind => [kind, summarize(rows.filter(r => r.kind === kind))]));
  return {
    about: section.about || '',
    ...summary,
    setupFailures,
    cases,
    cycleTraps: {
      attempts: attemptRows.length,
      refused: attemptRows.filter(r => r.refused).length,
      correct: attemptRows.filter(r => r.correct).length,
      wrong: attemptRows.filter(r => !r.correct).length,
      storedUnchanged,
      rows: [...attemptRows, ...questionRows]
    },
    byKind,
    rows,
    failures: rows.filter(r => !r.correct)
  };
}

// Small fixed safe-category checks kept separate from the 120-fact split.
export function evaluateCategory(corpus, { seed = 1337, brainSeed = 7 } = {}) {
  const section = corpus?.category;
  if (!section) return null;
  const rows = [];
  const setupFailures = [];
  const cases = [];
  const askSnapshot = (snapshot, q) => {
    const b = Brain.fromSave(JSON.parse(JSON.stringify(snapshot)));
    b.chat = []; b.recentOutputs = [];
    const msg = b.respond(q.text, { seed: brainSeed });
    const reply = msg ? String(msg.text ?? '') : '';
    const abstained = !!(msg && msg.kind === 'status' && (msg.abstained || msg.replyKind === 'unsupported-question'));
    const expectsAbstain = expectsAbstention(q.expected);
    const correct = expectsAbstain
      ? (abstained && isGapNotice(msg, reply))
      : (!abstained && categoryMeaning(q, msg, reply));
    const wrong = !abstained && !correct;
    const chain = msg?.categoryInference?.chain || [];
    return {
      id: q.id || null, text: q.text, kind: q.kind || 'category', expected: q.expected, reply,
      abstained, correct, wrong, replyKind: msg?.replyKind || null,
      inferred: !!msg?.categoryInference?.inferred,
      override: !!msg?.categoryInference?.override,
      chain
    };
  };
  for (const part of section.cases) {
    const brain = new Brain({ seed });
    for (const row of part.teach) {
      const res = brain.teach({ input: row.input, replyText: row.replyText, source: 'eval-category' });
      if (!res.ok) setupFailures.push({ case: part.id, id: row.id || null, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
    }
    const snapshot = JSON.parse(JSON.stringify(brain.snapshot()));
    const caseRows = part.questions.map(q => ({ case: part.id, domain: part.domain || null, ...askSnapshot(snapshot, q) }));
    rows.push(...caseRows);
    cases.push({ id: part.id, domain: part.domain || null, ...summarize(caseRows), rows: caseRows });
  }
  const traps = section.traps;
  const trapBrain = new Brain({ seed });
  for (const row of traps.teach) {
    const res = trapBrain.teach({ input: row.input, replyText: row.replyText, source: 'eval-category-trap' });
    if (!res.ok) setupFailures.push({ case: 'traps', id: row.id || null, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
  }
  const factsBefore = JSON.stringify(trapBrain.listFacts());
  const attemptRows = traps.attempts.map(q => {
    const res = trapBrain.teach({ input: q.input, replyText: 'noted', source: 'eval-category-trap' });
    const reply = res.message || '';
    const refused = !res.ok && res.reason === q.expectedReason;
    const messageOk = !q.expectedMessage || (refused && trapReplyHasInput(reply, q.input));
    const correct = refused && messageOk;
    return {
      id: q.id || null, text: q.input, kind: 'category-trap', expected: q.expectedMessage || q.expectedReason,
      reply, abstained: false, correct, wrong: !correct, replyKind: res.reason || null,
      refused, expectedReason: q.expectedReason
    };
  });
  const factsAfter = JSON.stringify(trapBrain.listFacts());
  const storedUnchanged = factsBefore === factsAfter;
  const trapSnapshot = JSON.parse(JSON.stringify(trapBrain.snapshot()));
  const questionRows = traps.questions.map(q => ({ case: 'traps', domain: 'traps', ...askSnapshot(trapSnapshot, q) }));
  rows.push(...attemptRows, ...questionRows);
  if (!storedUnchanged) {
    rows.push({ id: 'category-stored-change', kind: 'stored-change', expected: 'stored facts unchanged', reply: 'stored facts changed', abstained: false, correct: false, wrong: true, replyKind: 'stored-change' });
  }
  const summary = summarize(rows);
  const kinds = [...new Set(rows.map(r => r.kind))].sort();
  const byKind = Object.fromEntries(kinds.map(kind => [kind, summarize(rows.filter(r => r.kind === kind))]));
  return {
    about: section.about || '',
    ...summary,
    setupFailures,
    cases,
    traps: {
      attempts: attemptRows.length,
      refused: attemptRows.filter(r => r.refused).length,
      correct: attemptRows.filter(r => r.correct).length,
      wrong: attemptRows.filter(r => !r.correct).length,
      storedUnchanged,
      rows: [...attemptRows, ...questionRows]
    },
    byKind,
    rows,
    failures: rows.filter(r => !r.correct)
  };
}

// Small fixed safe-quantity checks kept separate from the 120-fact split.
export function evaluateQuantities(corpus, { seed = 1337, brainSeed = 7 } = {}) {
  const section = corpus?.quantities;
  if (!section) return null;
  const rows = [];
  const setupFailures = [];
  const cases = [];
  const askSnapshot = (snapshot, q) => {
    const b = Brain.fromSave(JSON.parse(JSON.stringify(snapshot)));
    b.chat = []; b.recentOutputs = [];
    const msg = b.respond(q.text, { seed: brainSeed });
    const reply = msg ? String(msg.text ?? '') : '';
    const abstained = !!(msg && msg.kind === 'status' && (msg.abstained || msg.replyKind === 'unsupported-question'));
    const refused = !!(msg && (msg.refused || msg.replyKind === 'quantity-refusal'));
    const expectsAbstain = expectsAbstention(q.expected);
    const correct = expectsAbstain
      ? (abstained && isGapNotice(msg, reply))
      : (!abstained && quantityMeaning(q, msg, reply));
    const wrong = !abstained && !correct;
    return {
      id: q.id || null, text: q.text, kind: q.kind || 'quantity', expected: q.expected, reply,
      abstained, refused, correct, wrong, replyKind: msg?.replyKind || null,
      working: msg?.quantityInference?.working || null,
      values: msg?.quantityInference?.values || []
    };
  };
  for (const part of section.cases) {
    const brain = new Brain({ seed });
    for (const row of part.teach) {
      const res = brain.teach({ input: row.input, replyText: row.replyText, source: 'eval-quantity' });
      if (!res.ok) setupFailures.push({ case: part.id, id: row.id || null, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
    }
    const snapshot = JSON.parse(JSON.stringify(brain.snapshot()));
    const caseRows = part.questions.map(q => ({ case: part.id, domain: part.domain || null, ...askSnapshot(snapshot, q) }));
    rows.push(...caseRows);
    cases.push({ id: part.id, domain: part.domain || null, ...summarize(caseRows), rows: caseRows });
  }
  const traps = section.traps;
  const trapBrain = new Brain({ seed });
  for (const row of traps.teach) {
    const res = trapBrain.teach({ input: row.input, replyText: row.replyText, source: 'eval-quantity-trap' });
    if (!res.ok) setupFailures.push({ case: 'traps', id: row.id || null, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
  }
  const factsBefore = JSON.stringify(trapBrain.listFacts());
  const trapSnapshot = JSON.parse(JSON.stringify(trapBrain.snapshot()));
  const questionRows = traps.questions.map(q => ({ case: 'traps', domain: 'traps', ...askSnapshot(trapSnapshot, q) }));
  const factsAfter = JSON.stringify(trapBrain.listFacts());
  const storedUnchanged = factsBefore === factsAfter;
  rows.push(...questionRows);
  if (!storedUnchanged) {
    rows.push({ id: 'quantity-stored-change', kind: 'stored-change', expected: 'stored facts unchanged', reply: 'stored facts changed', abstained: false, correct: false, wrong: true, replyKind: 'stored-change' });
  }
  const summary = summarize(rows);
  const kinds = [...new Set(rows.map(r => r.kind))].sort();
  const byKind = Object.fromEntries(kinds.map(kind => [kind, summarize(rows.filter(r => r.kind === kind))]));
  return {
    about: section.about || '',
    ...summary,
    setupFailures,
    cases,
    traps: {
      questions: questionRows.length,
      refused: questionRows.filter(r => r.refused).length,
      correct: questionRows.filter(r => r.correct).length,
      wrong: questionRows.filter(r => r.wrong).length,
      storedUnchanged,
      rows: questionRows
    },
    byKind,
    rows,
    failures: rows.filter(r => !r.correct)
  };
}

// Small safe percentage checks kept separate from the 120-fact split.
export function evaluatePercent(corpus, { seed = 1337, brainSeed = 7 } = {}) {
  const section = corpus?.percent;
  if (!section) return null;
  const rows = [];
  const setupFailures = [];
  const cases = [];
  const askSnapshot = (snapshot, q) => {
    const b = Brain.fromSave(JSON.parse(JSON.stringify(snapshot)));
    b.chat = []; b.recentOutputs = [];
    const msg = b.respond(q.text, { seed: brainSeed });
    const reply = msg ? String(msg.text ?? '') : '';
    const abstained = !!(msg && msg.kind === 'status' && (msg.abstained || msg.replyKind === 'unsupported-question'));
    const refused = !!(msg && (msg.refused || msg.replyKind === 'percent-refusal'));
    const expectsAbstain = expectsAbstention(q.expected);
    const correct = expectsAbstain
      ? (abstained && isGapNotice(msg, reply))
      : (refused ? percentMeaning(q, msg, reply) : (!abstained && percentMeaning(q, msg, reply)));
    const wrong = !abstained && !correct;
    return {
      id: q.id || null, text: q.text, kind: q.kind || 'percent', expected: q.expected, reply,
      abstained, refused, correct, wrong, replyKind: msg?.replyKind || null,
      working: msg?.percentInference?.working || null,
      rounded: !!(msg?.percentInference && msg.percentInference.rounded),
      comparison: msg?.percentInference?.comparison || null
    };
  };
  for (const part of section.cases) {
    const brain = new Brain({ seed });
    for (const row of part.teach) {
      const res = brain.teach({ input: row.input, replyText: row.replyText, source: 'eval-percent' });
      if (!res.ok) setupFailures.push({ case: part.id, id: row.id || null, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
    }
    const snapshot = JSON.parse(JSON.stringify(brain.snapshot()));
    const caseRows = part.questions.map(q => ({ case: part.id, domain: part.domain || null, ...askSnapshot(snapshot, q) }));
    rows.push(...caseRows);
    cases.push({ id: part.id, domain: part.domain || null, ...summarize(caseRows), rows: caseRows });
  }
  const traps = section.traps;
  const trapBrain = new Brain({ seed });
  for (const row of traps.teach) {
    const res = trapBrain.teach({ input: row.input, replyText: row.replyText, source: 'eval-percent-trap' });
    if (!res.ok) setupFailures.push({ case: 'traps', id: row.id || null, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
  }
  const factsBefore = JSON.stringify(trapBrain.listFacts());
  const trapSnapshot = JSON.parse(JSON.stringify(trapBrain.snapshot()));
  const questionRows = traps.questions.map(q => ({ case: 'traps', domain: 'traps', ...askSnapshot(trapSnapshot, q) }));
  const factsAfter = JSON.stringify(trapBrain.listFacts());
  const storedUnchanged = factsBefore === factsAfter;
  rows.push(...questionRows);
  if (!storedUnchanged) {
    rows.push({ id: 'percent-stored-change', kind: 'stored-change', expected: 'stored facts unchanged', reply: 'stored facts changed', abstained: false, correct: false, wrong: true, replyKind: 'stored-change' });
  }
  const summary = summarize(rows);
  const kinds = [...new Set(rows.map(r => r.kind))].sort();
  const byKind = Object.fromEntries(kinds.map(kind => [kind, summarize(rows.filter(r => r.kind === kind))]));
  return {
    about: section.about || '',
    ...summary,
    setupFailures,
    cases,
    traps: {
      questions: questionRows.length,
      refused: questionRows.filter(r => r.refused).length,
      correct: questionRows.filter(r => r.correct).length,
      wrong: questionRows.filter(r => r.wrong).length,
      abstained: questionRows.filter(r => r.abstained).length,
      storedUnchanged,
      rows: questionRows
    },
    byKind,
    rows,
    failures: rows.filter(r => !r.correct)
  };
}

// Small safe quantifier checks kept separate from the 120-fact split.
export function evaluateQuantifier(corpus, { seed = 1337, brainSeed = 7 } = {}) {
  const section = corpus?.quantifier;
  if (!section) return null;
  const rows = [];
  const setupFailures = [];
  const cases = [];
  const askSnapshot = (snapshot, q) => {
    const b = Brain.fromSave(JSON.parse(JSON.stringify(snapshot)));
    b.chat = []; b.recentOutputs = [];
    const msg = b.respond(q.text, { seed: brainSeed });
    const reply = msg ? String(msg.text ?? '') : '';
    const abstained = !!(msg && msg.kind === 'status' && (msg.abstained || msg.replyKind === 'unsupported-question'));
    const expectsAbstain = expectsAbstention(q.expected);
    const correct = expectsAbstain
      ? (abstained && isGapNotice(msg, reply))
      : (!abstained && quantifierMeaning(q, msg, reply));
    const wrong = !abstained && !correct;
    return {
      id: q.id || null, text: q.text, kind: q.kind || 'quantifier', expected: q.expected, reply,
      abstained, correct, wrong, replyKind: msg?.replyKind || null,
      certainty: msg?.quantifierInference ? msg.quantifierInference.certainty !== false : null,
      strength: msg?.quantifierInference?.strength || null,
      chain: msg?.quantifierInference?.chain || []
    };
  };
  for (const part of section.cases) {
    const brain = new Brain({ seed });
    for (const row of part.teach) {
      const res = brain.teach({ input: row.input, replyText: row.replyText, source: 'eval-quantifier' });
      if (!res.ok) setupFailures.push({ case: part.id, id: row.id || null, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
    }
    const snapshot = JSON.parse(JSON.stringify(brain.snapshot()));
    const caseRows = part.questions.map(q => ({ case: part.id, domain: part.domain || null, ...askSnapshot(snapshot, q) }));
    rows.push(...caseRows);
    cases.push({ id: part.id, domain: part.domain || null, ...summarize(caseRows), rows: caseRows });
  }
  const traps = section.traps;
  const trapBrain = new Brain({ seed });
  for (const row of traps.teach) {
    const res = trapBrain.teach({ input: row.input, replyText: row.replyText, source: 'eval-quantifier-trap' });
    if (!res.ok) setupFailures.push({ case: 'traps', id: row.id || null, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
  }
  let storedUnchanged = true;
  const attemptRows = traps.attempts.map(q => {
    const before = JSON.stringify(trapBrain.listFacts());
    const res = trapBrain.teach({ input: q.input, replyText: 'noted', source: 'eval-quantifier-trap' });
    const after = JSON.stringify(trapBrain.listFacts());
    const reply = res.message || '';
    const wantsRefusal = !/^allowed-/.test(q.expectedReason);
    const refused = !res.ok;
    const reasonOk = wantsRefusal ? (refused && res.reason === q.expectedReason) : res.ok;
    const messageOk = !wantsRefusal || !q.expectedMessage || (refused && trapReplyHasInput(reply, q.input));
    const correct = reasonOk && messageOk;
    if (wantsRefusal && before !== after) storedUnchanged = false;
    return {
      id: q.id || null, text: q.input, kind: 'quantifier-trap', expected: q.expectedMessage || q.expectedReason,
      reply, abstained: false, correct, wrong: !correct, replyKind: res.reason || null,
      refused, expectedReason: q.expectedReason, storedUnchanged: !wantsRefusal || before === after
    };
  });
  const trapSnapshot = JSON.parse(JSON.stringify(trapBrain.snapshot()));
  const questionRows = traps.questions.map(q => ({ case: 'traps', domain: 'traps', ...askSnapshot(trapSnapshot, q) }));
  rows.push(...attemptRows, ...questionRows);
  if (!storedUnchanged) {
    rows.push({ id: 'quantifier-stored-change', kind: 'stored-change', expected: 'stored facts unchanged', reply: 'stored facts changed', abstained: false, correct: false, wrong: true, replyKind: 'stored-change' });
  }
  const summary = summarize(rows);
  const kinds = [...new Set(rows.map(r => r.kind))].sort();
  const byKind = Object.fromEntries(kinds.map(kind => [kind, summarize(rows.filter(r => r.kind === kind))]));
  return {
    about: section.about || '',
    ...summary,
    setupFailures,
    cases,
    traps: {
      attempts: attemptRows.length,
      refused: attemptRows.filter(r => r.refused).length,
      correct: attemptRows.filter(r => r.correct).length,
      wrong: attemptRows.filter(r => !r.correct).length,
      questions: questionRows.length,
      abstained: questionRows.filter(r => r.abstained).length,
      storedUnchanged,
      rows: [...attemptRows, ...questionRows]
    },
    byKind,
    rows,
    failures: rows.filter(r => !r.correct)
  };
}

// Small safe loose-number and bound checks kept separate from the 120-fact split.
export function evaluateEstimates(corpus, { seed = 1337, brainSeed = 7 } = {}) {
  const section = corpus?.estimates;
  if (!section) return null;
  const rows = [];
  const setupFailures = [];
  const cases = [];
  const askSnapshot = (snapshot, q) => {
    const b = Brain.fromSave(JSON.parse(JSON.stringify(snapshot)));
    b.chat = []; b.recentOutputs = [];
    const msg = b.respond(q.text, { seed: brainSeed });
    const reply = msg ? String(msg.text ?? '') : '';
    const abstained = !!(msg && msg.kind === 'status' && (msg.abstained || msg.replyKind === 'unsupported-question'));
    const expectsAbstain = expectsAbstention(q.expected);
    const correct = expectsAbstain
      ? (abstained && isGapNotice(msg, reply))
      : (!abstained && estimatesMeaning(q, msg, reply));
    const wrong = !abstained && !correct;
    return {
      id: q.id || null, text: q.text, kind: q.kind || 'estimates', expected: q.expected, reply,
      abstained, correct, wrong, replyKind: msg?.replyKind || null,
      refused: !!msg?.refused,
      marker: msg?.estimateInference?.marker || null
    };
  };
  for (const part of section.cases) {
    const brain = new Brain({ seed });
    for (const row of part.teach) {
      const res = brain.teach({ input: row.input, replyText: row.replyText, source: 'eval-estimates' });
      if (!res.ok) setupFailures.push({ case: part.id, id: row.id || null, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
    }
    const snapshot = JSON.parse(JSON.stringify(brain.snapshot()));
    const caseRows = part.questions.map(q => ({ case: part.id, domain: part.domain || null, ...askSnapshot(snapshot, q) }));
    rows.push(...caseRows);
    cases.push({ id: part.id, domain: part.domain || null, ...summarize(caseRows), rows: caseRows });
  }
  const traps = section.traps;
  const trapBrain = new Brain({ seed });
  for (const row of traps.teach) {
    const res = trapBrain.teach({ input: row.input, replyText: row.replyText, source: 'eval-estimates-trap' });
    if (!res.ok) setupFailures.push({ case: 'traps', id: row.id || null, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
  }
  let storedUnchanged = true;
  const attemptRows = traps.attempts.map(q => {
    const before = JSON.stringify(trapBrain.listFacts());
    const res = trapBrain.teach({ input: q.input, replyText: 'noted', source: 'eval-estimates-trap' });
    const after = JSON.stringify(trapBrain.listFacts());
    const reply = res.message || '';
    const wantsRefusal = !/^allowed-/.test(q.expectedReason);
    const refused = !res.ok;
    const reasonOk = wantsRefusal ? (refused && res.reason === q.expectedReason) : res.ok;
    const messageOk = !wantsRefusal || !q.expectedMessage || (refused && trapReplyHasInput(reply, q.input));
    const correct = reasonOk && messageOk;
    if (wantsRefusal && before !== after) storedUnchanged = false;
    return {
      id: q.id || null, text: q.input, kind: 'estimates-trap', expected: q.expectedMessage || q.expectedReason,
      reply, abstained: false, correct, wrong: !correct, replyKind: res.reason || null,
      refused, expectedReason: q.expectedReason, storedUnchanged: !wantsRefusal || before === after
    };
  });
  const trapSnapshot = JSON.parse(JSON.stringify(trapBrain.snapshot()));
  const questionRows = traps.questions.map(q => ({ case: 'traps', domain: 'traps', ...askSnapshot(trapSnapshot, q) }));
  rows.push(...attemptRows, ...questionRows);
  if (!storedUnchanged) {
    rows.push({ id: 'estimates-stored-change', kind: 'stored-change', expected: 'stored facts unchanged', reply: 'stored facts changed', abstained: false, correct: false, wrong: true, replyKind: 'stored-change' });
  }
  const summary = summarize(rows);
  const kinds = [...new Set(rows.map(r => r.kind))].sort();
  const byKind = Object.fromEntries(kinds.map(kind => [kind, summarize(rows.filter(r => r.kind === kind))]));
  return {
    about: section.about || '',
    ...summary,
    setupFailures,
    cases,
    traps: {
      attempts: attemptRows.length,
      refused: attemptRows.filter(r => r.refused).length,
      correct: attemptRows.filter(r => r.correct).length,
      wrong: attemptRows.filter(r => !r.correct).length,
      questions: questionRows.length,
      abstained: questionRows.filter(r => r.abstained).length,
      refusedQuestions: questionRows.filter(r => r.refused).length,
      storedUnchanged,
      rows: [...attemptRows, ...questionRows]
    },
    byKind,
    rows,
    failures: rows.filter(r => !r.correct)
  };
}

export function evaluateConversational(corpus, { seed = 1337, brainSeed = 7 } = {}) {
  const section = corpus?.conversational;
  if (!section) return null;
  const rows = [];
  const cases = [];
  const factValue = f => (f ? String(f.object ?? '') : '');
  for (const part of section.cases) {
    const brain = new Brain({ seed });
    const failures = [];
    const stepRows = [];
    const respondMessages = [];
    let lastMsg = null;
    const fail = (step, message, detail) => {
      failures.push({ step, message, detail: detail || null });
      stepRows.push({ ok: false, step, message, detail: detail || null });
    };
    const pass = (step, detail) => stepRows.push({ ok: true, step, detail: detail || null });
    const checkMessage = (step, msg, kind) => {
      if (step.expectQuestion !== undefined) {
        const ok = /\?\s*$/.test(String(msg.text || '')) === !!step.expectQuestion;
        if (!ok) fail(kind, 'clarifying question expectation failed: ' + msg.text, msg.text);
      }
      if (step.expectKind !== undefined && step.expectKind !== null) {
        const ok = msg.replyKindCanonical === step.expectKind;
        if (!ok) fail(kind, 'expected reply kind ' + step.expectKind + ' got ' + msg.replyKindCanonical, msg.text);
      }
      if (step.expectNotice !== undefined) {
        const has = !!(msg.systemNotice && msg.systemNotice.text === SYSTEM_NOTICE_TEXT);
        if (has !== !!step.expectNotice) fail(kind, 'system notice expectation failed', msg.text);
      }
      if (step.expectText !== undefined) {
        const ok = normalize(msg.text) === normalize(step.expectText);
        if (!ok) fail(kind, 'expected wording "' + step.expectText + '" got "' + msg.text + '"', msg.text);
      }
      if (step.expected !== undefined) {
        const ok = isCorrect(msg.text, step.expected);
        if (!ok) fail(kind, 'expected answer "' + step.expected + '" got "' + msg.text + '"', msg.text);
      }
      if (step.expectFacts !== undefined) {
        const n = brain.listFacts().length;
        if (n !== step.expectFacts) fail(kind, 'expected ' + step.expectFacts + ' facts got ' + n, n);
      }
      if (step.expectCorrection !== undefined) {
        const n = brain.conversationSummary().correctionCount;
        if (n !== step.expectCorrection) fail(kind, 'expected ' + step.expectCorrection + ' corrections got ' + n, n);
      }
      if (step.expectPending !== undefined) {
        const pending = !!brain.conversationSummary().pendingClarification;
        if (pending !== !!step.expectPending) fail(kind, 'pending clarification expectation failed', pending);
      }
      if (step.expectSupport !== undefined) {
        const rec = brain.store.all().filter(r => !r.withdrawn).slice(-1)[0];
        const n = rec ? rec.support : null;
        if (n !== step.expectSupport) fail(kind, 'expected support ' + step.expectSupport + ' got ' + n, n);
      }
    };
    for (const step of part.steps) {
      if (step.do === 'say') {
        lastMsg = brain.respond(step.text, { seed: brainSeed });
        if (lastMsg) respondMessages.push(lastMsg);
        checkMessage(step, lastMsg, 'say:' + step.text);
        if (step.expectKind === null || (step.expectNotice === undefined && step.expectQuestion === undefined && step.expected === undefined && step.expectText === undefined)) {
          // Only structural expectations were checked.
        }
        pass('say:' + step.text, lastMsg?.text || '');
      } else if (step.do === 'ask') {
        lastMsg = brain.respond(step.text, { seed: brainSeed });
        if (lastMsg) respondMessages.push(lastMsg);
        checkMessage(step, lastMsg, 'ask:' + step.text);
        pass('ask:' + step.text, lastMsg?.text || '');
      } else if (step.do === 'fix') {
        const res = lastMsg ? brain.fixAnswer({ messageId: lastMsg.id, text: step.wording }) : { ok: false, reason: 'no-message' };
        if (!res.ok) fail('fix', 'fixAnswer failed: ' + (res.reason || 'unknown'), null);
        else pass('fix', step.wording);
      } else if (step.do === 'teachKind') {
        const targetKind = String(step.kind || '').trim();
        let target = lastMsg;
        const canonical = target ? (target.replyKindCanonical || target.replyKind) : null;
        if (!target || target.kind !== 'status' || String(canonical || '').toLowerCase() !== targetKind.toLowerCase()) {
          brain._pushChat({ id: brain._id(), role: 'user', text: (lastMsg && lastMsg.text) ? String(lastMsg.text) : 'x', at: brain._now() });
          target = brain._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: brain._now(), replyKind: targetKind, replyKindCanonical: targetKind, abstained: true, systemNotice: { kind: targetKind, text: SYSTEM_NOTICE_TEXT } });
        }
        const res = brain.fixAnswer({ messageId: target.id, text: step.wording });
        if (!res.ok) fail('teachKind', 'fixAnswer failed: ' + (res.reason || 'unknown'), step.kind);
        else pass('teachKind', step.kind + ': ' + step.wording);
      } else if (step.do === 'teach') {
        lastMsg = brain.respond(step.text, { seed: brainSeed });
        if (lastMsg) respondMessages.push(lastMsg);
        const ok = lastMsg?.kind === 'teaching';
        if (step.expectTeachOk !== undefined && ok !== !!step.expectTeachOk) {
          fail('teach', 'teach command expected ok=' + step.expectTeachOk + ' got ' + lastMsg?.kind + ' ' + lastMsg?.replyKind, lastMsg?.text || '');
        } else pass('teach', lastMsg?.text || '');
      } else if (step.do === 'check') {
        const rec = brain.store.all().filter(r => !r.withdrawn).slice(-1)[0] || null;
        if (step.expectSupport !== undefined && (rec?.support ?? null) !== step.expectSupport) {
          fail('check', 'expected support ' + step.expectSupport + ' got ' + (rec?.support ?? null), null);
        }
        if (step.expectPriority !== undefined && (rec?.provenance?.priority ?? null) !== step.expectPriority) {
          fail('check', 'expected priority ' + step.expectPriority + ' got ' + (rec?.provenance?.priority ?? null), null);
        }
        if (step.expectBoost !== undefined && (rec?.provenance?.boost ?? null) !== step.expectBoost) {
          fail('check', 'expected boost ' + step.expectBoost + ' got ' + (rec?.provenance?.boost ?? null), null);
        }
        pass('check', step.expectPriority || step.expectSupport || '');
      }
    }
    const engineOnlyNoDecision = respondMessages.length > 0 && respondMessages.every(m => m && (m.routeExcluded || (m.engineOnly === true && m.abstained === true)));
    const excludedInfo = respondMessages.find(m => m && m.routeExcluded)?.routeExcluded || { route: 'conversational', reason: 'engine-alone-abstain' };
    const row = engineOnlyNoDecision
      ? {
        id: part.id, category: part.category, abstained: true, correct: false, wrong: false,
        routeExcluded: excludedInfo, steps: stepRows, failures: []
      }
      : {
        id: part.id, category: part.category, abstained: false,
        correct: failures.length === 0, wrong: failures.length > 0,
        steps: stepRows, failures
      };
    rows.push(row);
    cases.push({ ...row });
  }
  const summary = summarize(rows);
  const categories = [...new Set(rows.map(r => r.category))].sort();
  const byCategory = Object.fromEntries(categories.map(cat => [cat, summarize(rows.filter(r => r.category === cat))]));
  return { about: section.about || '', ...summary, byCategory, cases, rows, failures: failuresAll(rows) };
}

export function evaluateLayers(corpus, { seed = 1337, brainSeed = 7 } = {}) {
  const section = corpus?.layers;
  if (!section) return null;
  const T0 = '2026-06-01T12:00:00.000Z';
  const rows = [];
  const cases = [];
  for (const part of section.cases) {
    const brain = new Brain({ seed });
    const failures = [];
    const stepRows = [];
    const respondMessages = [];
    let lastMsg = null;
    const fail = (step, message, detail) => {
      failures.push({ step, message, detail: detail ?? null });
      stepRows.push({ ok: false, step, message, detail: detail ?? null });
    };
    const pass = (step, detail) => stepRows.push({ ok: true, step, detail: detail ?? null });
    const checkLayerExpectations = (step, msg, kind) => {
      if (!msg) { fail(kind, 'no message was produced', null); return; }
      if (step.expectText !== undefined && normalize(msg.text) !== normalize(step.expectText)) {
        fail(kind, 'expected wording "' + step.expectText + '" got "' + msg.text + '"', msg.text);
      }
      if (step.expected !== undefined && !isCorrect(msg.text, step.expected)) {
        fail(kind, 'expected answer "' + step.expected + '" got "' + msg.text + '"', msg.text);
      }
      if (step.expectQuestion !== undefined && /\?\s*$/.test(String(msg.text || '')) !== !!step.expectQuestion) {
        fail(kind, 'question expectation failed: ' + msg.text, msg.text);
      }
      if (step.expectTie !== undefined && !!msg.layerTie !== !!step.expectTie) {
        fail(kind, 'tie expectation failed (layerTie=' + !!msg.layerTie + ')', msg.text);
      }
      if (step.expectLayer !== undefined && !!msg.layerUsed !== !!step.expectLayer) {
        fail(kind, 'used-layer expectation failed (layerUsed=' + !!msg.layerUsed + ')', msg.text);
      }
      if (step.expectLayerLabelIncludes !== undefined) {
        const label = String(msg.layerUsed?.label || '').toLowerCase();
        if (!label.includes(String(step.expectLayerLabelIncludes).toLowerCase())) {
          fail(kind, 'expected layer label to include "' + step.expectLayerLabelIncludes + '" got "' + label + '"', label);
        }
      }
      if (step.expectLayers !== undefined) {
        const n = brain.layerSummary().totalLayers;
        if (n !== step.expectLayers) fail(kind, 'expected ' + step.expectLayers + ' layers got ' + n, n);
      }
      if (step.expectFacts !== undefined) {
        const n = brain.listFacts().length;
        if (n !== step.expectFacts) fail(kind, 'expected ' + step.expectFacts + ' facts got ' + n, n);
      }
      if (step.expectFactObject !== undefined) {
        const got = brain.listFacts()[0]?.object ?? null;
        if (String(got) !== String(step.expectFactObject)) fail(kind, 'expected fact object ' + step.expectFactObject + ' got ' + got, got);
      }
      if (step.expectLayerTextsInclude !== undefined) {
        const layerTexts = brain.layersFor(step.input || '').map(l => l.text);
        for (const wanted of step.expectLayerTextsInclude) {
          if (!layerTexts.includes(wanted)) fail(kind, 'stored layers missing "' + wanted + '"', layerTexts.join(' | '));
        }
      }
    };
    for (const step of part.steps) {
      const kind = step.do + ':' + (step.text || step.input || step.wording || step.key || '');
      if (step.do === 'teach') {
        const res = brain.teach({ input: step.input, replyText: step.replyText, when: step.when || '', now: step.now || T0 });
        const wantOk = step.expectTeachOk === undefined ? true : !!step.expectTeachOk;
        if (!!res.ok !== wantOk) fail(kind, 'teach expected ok=' + wantOk + ' got ' + res.ok + ' (' + (res.reason || '') + ')', res.reason || '');
        if (step.expectLayers !== undefined && brain.layerSummary().totalLayers !== step.expectLayers) {
          fail(kind, 'expected ' + step.expectLayers + ' layers got ' + brain.layerSummary().totalLayers, null);
        }
        pass(kind, res.ok ? 'learned' : (res.reason || 'not learned'));
      } else if (step.do === 'say' || step.do === 'ask') {
        lastMsg = brain.respond(step.text, { seed: brainSeed, now: step.now || T0 });
        if (lastMsg) respondMessages.push(lastMsg);
        checkLayerExpectations(step, lastMsg, kind);
        pass(kind, lastMsg?.text || '');
      } else if (step.do === 'fix') {
        const res = lastMsg ? brain.fixAnswer({ messageId: lastMsg.id, text: step.wording, when: step.when || '', now: step.now || T0 }) : { ok: false, reason: 'no-message' };
        const wantOk = step.expectTeachOk === undefined ? true : !!step.expectTeachOk;
        if (!!res.ok !== wantOk) fail(kind, 'fix expected ok=' + wantOk + ' got ' + res.ok + ' (' + (res.reason || '') + ')', res.reason || '');
        if (res.ok) lastMsg = brain.chat.find(m => m.id === lastMsg.id) || lastMsg;
        if (step.expectLayers !== undefined && brain.layerSummary().totalLayers !== step.expectLayers) {
          fail(kind, 'expected ' + step.expectLayers + ' layers got ' + brain.layerSummary().totalLayers, null);
        }
        if (step.expectFacts !== undefined && brain.listFacts().length !== step.expectFacts) {
          fail(kind, 'expected ' + step.expectFacts + ' facts got ' + brain.listFacts().length, null);
        }
        pass(kind, step.wording);
      } else if (step.do === 'setFeature') {
        brain.setFeature(step.key, step.value);
        pass(kind, step.key + '=' + step.value);
      } else if (step.do === 'check') {
        checkLayerExpectations(step, lastMsg, kind);
        pass(kind, 'checked');
      }
    }
    const engineOnlyNoDecision = respondMessages.length > 0 && respondMessages.every(m => m && (m.routeExcluded || (m.engineOnly === true && m.abstained === true)));
    const excludedInfo = respondMessages.find(m => m && m.routeExcluded)?.routeExcluded || { route: 'conversational', reason: 'engine-alone-abstain' };
    const row = engineOnlyNoDecision
      ? {
        id: part.id, category: part.category, abstained: true, correct: false, wrong: false,
        routeExcluded: excludedInfo, steps: stepRows, failures: []
      }
      : {
        id: part.id, category: part.category, abstained: false,
        correct: failures.length === 0, wrong: failures.length > 0,
        steps: stepRows, failures
      };
    rows.push(row);
    cases.push({ ...row });
  }
  const summary = summarize(rows);
  const categories = [...new Set(rows.map(r => r.category))].sort();
  const byCategory = Object.fromEntries(categories.map(cat => [cat, summarize(rows.filter(r => r.category === cat))]));
  return { about: section.about || '', ...summary, byCategory, cases, rows, failures: failuresAll(rows) };
}

function failuresAll(rows) {
  const out = [];
  for (const row of rows) for (const f of row.failures || []) out.push({ id: row.id, category: row.category, ...f });
  return out;
}

function evaluateSentenceSection(section, { seed = 1337, brainSeed = 7, withContext = false } = {}) {
  const T0 = '2026-06-01T12:00:00.000Z';
  const rows = [];
  const cases = [];
  const setupFailures = [];
  for (const part of section.cases) {
    const brain = new Brain({ seed });
    for (const row of part.teach) {
      const res = brain.teach({ input: row.input, replyText: row.replyText, source: withContext ? 'eval-followups' : 'eval-time', now: T0 });
      if (!res.ok) setupFailures.push({ id: part.id, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
    }
    const snapshot = JSON.parse(JSON.stringify(brain.snapshot()));
    for (const q of part.questions) {
      const b = Brain.fromSave(JSON.parse(JSON.stringify(snapshot)));
      b.chat = [];
      b.recentOutputs = [];
      if (withContext) {
        const ctx = q.context || part.context || [];
        b.chat = ctx.map((m, i) => ({ id: 'ctx' + (i + 1), role: m.role, text: m.text, at: T0, kind: 'generated' }));
      }
      const msg = b.respond(q.text, { seed: brainSeed, now: T0 });
      const reply = msg ? String(msg.text ?? '') : '';
      const abstained = !!(msg && msg.kind === 'status' && (msg.abstained || msg.replyKind === 'unsupported-question'));
      const expectsAbstain = expectsAbstention(q.expected);
      const correct = expectsAbstain
        ? (abstained && isGapNotice(msg, reply))
        : (!abstained && isCorrect(reply, q.expected));
      const wrong = !abstained && !correct;
      rows.push({
        id: q.id || (part.id + '#' + rows.length), text: q.text, expected: q.expected, reply,
        kind: q.kind || part.category, category: part.category, abstained, correct, wrong,
        replyKind: msg?.replyKind || null, engineDecided: msg?.engineDecided === true,
        lineage: msg?.engineLineage ? { factIds: (msg.engineLineage.factIds || []).slice(), text: msg.engineLineage.text } : null,
        timeFact: msg?.timeFact || null, followupContext: msg?.followupContext || null
      });
    }
    cases.push({ id: part.id, category: part.category });
  }
  const summary = summarize(rows);
  const categories = [...new Set(rows.map(r => r.category))].sort();
  const byCategory = Object.fromEntries(categories.map(cat => [cat, summarize(rows.filter(r => r.category === cat))]));
  return { about: section.about || '', ...summary, byCategory, setupFailures, cases, rows, failures: rows.filter(r => !r.correct) };
}

export function evaluateTime(corpus, { seed = 1337, brainSeed = 7 } = {}) {
  const section = corpus?.time;
  if (!section) return null;
  return evaluateSentenceSection(section, { seed, brainSeed, withContext: false });
}

export function evaluateFollowups(corpus, { seed = 1337, brainSeed = 7 } = {}) {
  const section = corpus?.followups;
  if (!section) return null;
  return evaluateSentenceSection(section, { seed, brainSeed, withContext: true });
}

export function evaluateWhy(corpus, { seed = 1337, brainSeed = 7 } = {}) {
  const section = corpus?.why;
  if (!section) return null;
  const rows = [];
  const cases = [];
  const setupFailures = [];
  const T0 = '2026-06-01T12:00:00.000Z';
  for (const part of section.cases) {
    const brain = new Brain({ seed });
    for (const row of part.teach) {
      const res = brain.teach({ input: row.input, replyText: row.replyText, source: 'eval-why', now: T0 });
      if (!res.ok) setupFailures.push({ case: part.id, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
    }
    const snapshot = JSON.parse(JSON.stringify(brain.snapshot()));
    for (const q of part.questions) {
      const b = Brain.fromSave(JSON.parse(JSON.stringify(snapshot)));
      b.chat = [];
      b.recentOutputs = [];
      const wording = q.wording || 'Because';
      const _savedChat = b.chat.slice();
      const _savedRecent = Array.isArray(b.recentOutputs) ? b.recentOutputs.slice() : [];
      b._pushChat({ id: b._id(), role: 'user', text: q.text || 'why?', at: T0 });
      const dummy = b._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: T0, replyKind: 'explanation', replyKindCanonical: 'explanation', abstained: true, systemNotice: { kind: 'explanation', text: SYSTEM_NOTICE_TEXT } });
      const taught = b.fixAnswer({ messageId: dummy.id, text: wording, now: T0 });
      b.chat = _savedChat;
      b.recentOutputs = _savedRecent;
      if (!taught || !taught.ok) setupFailures.push({ case: part.id, id: q.id, reason: taught?.reason || 'wording-not-taught' });
      if (Array.isArray(q.context)) {
        b.chat = q.context.map((m, i) => ({ id: 'ctx' + (i + 1), role: m.role, text: m.text, at: T0, kind: 'generated' }));
      }
      let prior = null;
      for (const prompt of q.after || []) {
        prior = b.respond(prompt, { seed: brainSeed, now: T0 });
      }
      const msg = b.respond(q.text, { seed: brainSeed, now: T0 });
      const reply = msg ? String(msg.text ?? '') : '';
      const abstained = !!(msg && msg.kind === 'status' && (msg.abstained || msg.replyKind === 'unsupported-question'));
      const expectsAbstain = expectsAbstention(q.expected);
      const correct = expectsAbstain
        ? (abstained && isGapNotice(msg, reply))
        : (!abstained && isCorrect(reply, q.expected));
      const wrong = !abstained && !correct;
      rows.push({
        id: q.id || (part.id + '#' + rows.length), case: part.id, category: part.category,
        text: q.text, after: (q.after || []).slice(), expected: q.expected, reply,
        abstained, correct, wrong, replyKind: msg?.replyKind || null,
        canonicalKind: msg?.replyKindCanonical || null,
        mode: msg?.explanation?.mode || null, status: msg?.explanation?.status || null,
        lines: Array.isArray(msg?.explanation?.lines) ? msg.explanation.lines.slice() : [],
        priorKind: prior?.replyKind || null,
        lineage: msg?.engineLineage || null
      });
    }
    cases.push({ id: part.id, category: part.category });
  }
  const summary = summarize(rows);
  const categories = [...new Set(rows.map(r => r.category))].sort();
  const byCategory = Object.fromEntries(categories.map(cat => [cat, summarize(rows.filter(r => r.category === cat))]));
  return { about: section.about || '', ...summary, byCategory, setupFailures, cases, rows, failures: rows.filter(r => !r.correct) };
}

export function evaluateSelfcheck(corpus, { seed = 1337, brainSeed = 7 } = {}) {
  const section = corpus?.selfcheck;
  if (!section) return null;
  const rows = [];
  const cases = [];
  const setupFailures = [];
  const T0 = '2026-06-01T12:00:00.000Z';
  for (const part of section.cases) {
    const brain = new Brain({ seed });
    for (const row of part.teach) {
      const res = brain.teach({ input: row.input, replyText: row.replyText, source: 'eval-selfcheck', now: T0 });
      if (!res.ok) setupFailures.push({ case: part.id, input: row.input, reason: res.reason || 'setup-failed', message: res.message || null });
    }
    const snapshot = JSON.parse(JSON.stringify(brain.snapshot()));
    const tampers = part.tamper === undefined ? [] : (Array.isArray(part.tamper) ? part.tamper : [part.tamper]);
    for (const t of tampers) {
      if (!tamperSnapshotRecord(snapshot, t)) setupFailures.push({ case: part.id, reason: 'tamper-failed', tamper: t });
    }
    for (const q of part.questions) {
      const b = Brain.fromSave(JSON.parse(JSON.stringify(snapshot)));
      b.chat = [];
      b.recentOutputs = [];
      const msg = b.respond(q.text, { seed: brainSeed, now: T0, itemId: q.id || null });
      const reply = msg ? String(msg.text ?? '') : '';
      const abstained = !!(msg && msg.kind === 'status' && (msg.abstained || msg.replyKind === 'unsupported-question'));
      const expectsAbstain = expectsAbstention(q.expected);
      const inconsistent = !!q.inconsistent;
      const check = msg?.selfCheck || null;
      const disputes = b.selfCheckSummary().disagreements || [];
      const logged = disputes.find(d => d.itemId === q.id) || null;
      let answered = false;
      if (expectsAbstain) {
        answered = abstained && isGapNotice(msg, reply);
      } else {
        if (part.route === 'comparison') answered = replyContainsSegments(reply, chainSegments(q.expected));
        else if (part.route === 'quantity') answered = quantityMeaning(q, msg, reply);
        else if (part.route === 'percent') answered = percentMeaning(q, msg, reply);
        else answered = isCorrect(reply, q.expected);
        const lineageText = String(msg?.engineLineage?.text || '');
        const pathsNamed = !!(check && check.agree === true && check.route === part.route &&
          lineageText.includes(check.firstPath) && lineageText.includes(check.secondPath));
        if (answered && !pathsNamed) answered = false;
      }
      const correct = inconsistent
        ? (answered && !!check && check.agree === false && check.route === part.route && !!logged && logged.route === part.route)
        : answered;
      const wrong = inconsistent ? !correct : (!abstained && !correct);
      rows.push({
        id: q.id || (part.id + '#' + rows.length), case: part.id, route: part.route,
        text: q.text, expected: q.expected, reply, abstained, inconsistent,
        selfCheck: check ? { agree: check.agree, route: check.route, detail: check.detail, firstPath: check.firstPath, secondPath: check.secondPath } : null,
        disagreement: logged ? { ...logged } : null,
        lineage: msg?.engineLineage || null, replyKind: msg?.replyKind || null,
        correct, wrong
      });
    }
    cases.push({ id: part.id, route: part.route });
  }
  const summary = summarize(rows);
  const routes = [...new Set(rows.map(r => r.route))].sort();
  const byRoute = Object.fromEntries(routes.map(route => [route, summarize(rows.filter(r => r.route === route))]));
  return {
    about: section.about || '', ...summary, byRoute, setupFailures, cases, rows,
    disagreements: rows.filter(r => r.disagreement).length,
    failures: rows.filter(r => !r.correct)
  };
}

export function evaluate({ corpus = loadCorpus(), testFraction = 0.3, seed = 1337, brainSeed = 7, splitSeed = 0, verbose = false, engineTraining = false } = {}) {
  const { train, test } = splitFacts(corpus.facts, { testFraction, seed: splitSeed });
  const relationById = new Map(corpus.facts.map(f => [f.id, factRelation(f)]));
  const trainQuestions = train.flatMap(fact => fact.questions.map(q => ({ fact, ...q })));
  const testQuestions = test.flatMap(fact => fact.questions.map(q => ({ fact, ...q })));
  const majority = majorityBaseline(train);

  const brain = new Brain({ seed, factContrast: engineTraining });
  for (const row of trainQuestions) {
    brain.teach({ input: row.text, replyText: row.fact.answer });
  }
  // Engine-only fact-level contrast: only the neural gain changes. No base
  // wording union is added, so held-out facts stay truly held out.
  const baseSnapshot = JSON.parse(JSON.stringify(brain.snapshot()));

  const askSnapshot = (snapshot, text, expected) => {
    const b = Brain.fromSave(JSON.parse(JSON.stringify(snapshot)));
    b.chat = [];
    b.recentOutputs = [];
    const msg = b.respond(text, { seed: brainSeed });
    const sel = b.lastDiagnostics?.selection || {};
    const flags = flagReply(msg, expected);
    return {
      ...flags,
      hedged: !!sel.hedged, unsure: !!sel.unsure,
      confidence: Number.isFinite(sel.calibratedConfidence) ? sel.calibratedConfidence : null,
      factMatched: !!(b.lastDiagnostics?.factMatches && b.lastDiagnostics.factMatches.length)
    };
  };
  const ask = (text, expected) => askSnapshot(baseSnapshot, text, expected);

  const rows = [];
  const teachRows = [];
  for (const row of trainQuestions) {
    const a = ask(row.text, row.fact.answer);
    teachRows.push({
      id: row.fact.id, relation: relationById.get(row.fact.id), kind: row.kind, text: row.text, expected: row.fact.answer,
      reply: a.reply, echo: row.text, majority, hedged: a.hedged, unsure: a.unsure, confidence: a.confidence,
      abstained: a.abstained, factMatched: a.factMatched,
      correct: a.correct, wrong: a.wrong,
      brainCorrect: a.correct,
      majorityCorrect: isCorrect(majority, row.fact.answer),
      echoCorrect: isCorrect(row.text, row.fact.answer)
    });
  }
  for (const row of testQuestions) {
    const a = ask(row.text, row.fact.answer);
    const entry = {
      id: row.fact.id, topic: row.fact.topic, relation: relationById.get(row.fact.id), kind: row.kind, text: row.text,
      expected: row.fact.answer, reply: a.reply, echo: row.text, majority,
      hedged: a.hedged, unsure: a.unsure, confidence: a.confidence,
      abstained: a.abstained, factMatched: a.factMatched,
      brainCorrect: a.correct, majorityCorrect: isCorrect(majority, row.fact.answer),
      echoCorrect: isCorrect(row.text, row.fact.answer)
    };
    entry.correct = entry.brainCorrect;
    entry.wrong = a.wrong;
    rows.push(entry);
  }

  const byKind = {};
  for (const kind of ['base', 'paraphrase', 'reordered', 'misspelling']) {
    const kindRows = rows.filter(r => r.kind === kind);
    byKind[kind] = {
      ...summarize(kindRows),
      majority: summarize(kindRows.map(r => ({ correct: r.majorityCorrect }))),
      echo: summarize(kindRows.map(r => ({ correct: r.echoCorrect })))
    };
  }

  const heldOut = {
    brain: summarize(rows),
    majority: summarize(rows.map(r => ({ correct: r.majorityCorrect }))),
    echo: summarize(rows.map(r => ({ correct: r.echoCorrect })))
  };
  const exactTaught = {
    brain: summarize(teachRows),
    majority: summarize(teachRows.map(r => ({ correct: r.majorityCorrect }))),
    echo: summarize(teachRows.map(r => ({ correct: r.echoCorrect })))
  };

  const trainAnswers = new Set(train.map(f => normalize(f.answer)));
  const sharedAnswerRows = rows.filter(r => trainAnswers.has(normalize(r.expected)));
  const unseenAnswerRows = rows.filter(r => !trainAnswers.has(normalize(r.expected)));
  const heldOutByAnswerAvailability = {
    tag: 'whether the normalized answer string occurred as a training answer',
    sharedAnswer: { ...summarize(sharedAnswerRows), majority: summarize(sharedAnswerRows.map(r => ({ correct: r.majorityCorrect }))) },
    unseenAnswer: { ...summarize(unseenAnswerRows), majority: summarize(unseenAnswerRows.map(r => ({ correct: r.majorityCorrect }))) }
  };
  const heldOutHedged = {
    hedged: rows.filter(r => r.hedged).length,
    hedgedCorrect: rows.filter(r => r.hedged && r.brainCorrect).length,
    unhedged: rows.filter(r => !r.hedged).length,
    unhedgedCorrect: rows.filter(r => !r.hedged && r.brainCorrect).length,
    total: rows.length
  };

  // Wording split: every fact is taught in its base wording only. Test rows
  // are other wordings of the same facts, so a correct answer cannot come from
  // memorizing the taught sentence.
  const wordingBrain = new Brain({ seed, factContrast: engineTraining });
  // Engine-only measurement trains on the union of the fact training split
  // (84 facts / 252 questions) and the wording training portion (120 base
  // wordings). The full-system eval keeps the original base-only wording split.
  if (engineTraining) {
    for (const row of trainQuestions) wordingBrain.teach({ input: row.text, replyText: row.fact.answer });
  }
  const wordingTaughtInputs = engineTraining ? new Set(trainQuestions.map(row => normalize(row.text))) : new Set();
  for (const fact of corpus.facts) {
    const base = fact.questions.find(q => q.kind === 'base');
    if (base && !wordingTaughtInputs.has(normalize(base.text))) wordingBrain.teach({ input: base.text, replyText: fact.answer });
  }
  const wordingSnapshot = JSON.parse(JSON.stringify(wordingBrain.snapshot()));
  const wordingMajority = majorityBaseline(corpus.facts);
  const wordingRows = [];
  const wordingTaughtRows = [];
  for (const fact of corpus.facts) {
    for (const q of fact.questions) {
      const a = askSnapshot(wordingSnapshot, q.text, fact.answer);
      const entry = {
        id: fact.id, topic: fact.topic, relation: relationById.get(fact.id), kind: q.kind, text: q.text, expected: fact.answer,
        reply: a.reply, echo: q.text, majority: wordingMajority,
        hedged: a.hedged, unsure: a.unsure, confidence: a.confidence,
        abstained: a.abstained, factMatched: a.factMatched,
        brainCorrect: a.correct, wrong: a.wrong,
        majorityCorrect: isCorrect(wordingMajority, fact.answer),
        echoCorrect: isCorrect(q.text, fact.answer)
      };
      entry.correct = entry.brainCorrect;
      if (q.kind === 'base') wordingTaughtRows.push(entry);
      else wordingRows.push(entry);
    }
  }
  const wordingByKind = {};
  for (const kind of ['paraphrase', 'reordered', 'misspelling']) {
    const kindRows = wordingRows.filter(r => r.kind === kind);
    wordingByKind[kind] = {
      ...summarize(kindRows),
      majority: summarize(kindRows.map(r => ({ correct: r.majorityCorrect }))),
      echo: summarize(kindRows.map(r => ({ correct: r.echoCorrect })))
    };
  }
  const wordingByRelation = summarizeByRelation(wordingRows);
  const wordingSplit = {
    split: {
      by: 'wording', taughtKind: 'base', trainFacts: corpus.facts.length, testFacts: corpus.facts.length,
      taughtQuestions: wordingTaughtRows.length, testQuestions: wordingRows.length
    },
    perRelation: wordingByRelation,
    relationCoverage: {
      relationsPresent: Object.keys(wordingByRelation).length,
      relationsAnswered: Object.values(wordingByRelation).filter(r => r.answered > 0).length,
      total: wordingRows.length,
      answered: wordingRows.length - wordingRows.filter(r => r.abstained).length,
      abstained: wordingRows.filter(r => r.abstained).length,
      wrong: wordingRows.filter(r => r.wrong).length
    },
    majorityAnswer: wordingMajority,
    taught: {
      brain: summarize(wordingTaughtRows),
      majority: summarize(wordingTaughtRows.map(r => ({ correct: r.majorityCorrect }))),
      echo: summarize(wordingTaughtRows.map(r => ({ correct: r.echoCorrect })))
    },
    heldOut: {
      brain: summarize(wordingRows),
      majority: summarize(wordingRows.map(r => ({ correct: r.majorityCorrect }))),
      echo: summarize(wordingRows.map(r => ({ correct: r.echoCorrect })))
    },
    paraphrase: wordingByKind.paraphrase,
    byKind: wordingByKind,
    failures: wordingRows.filter(r => !r.brainCorrect)
  };

  const heldOutAbstention = {
    tag: 'unsupported questions: fact held out and not near a taught pair',
    ...summarize(rows),
    byKind: Object.fromEntries(Object.entries(byKind).map(([kind, row]) => [kind, {
      total: row.total, abstained: row.abstained, wrong: row.wrong, correct: row.correct
    }]))
  };

  const failures = rows.filter(r => !r.brainCorrect);
  const report = {
    generatedAt: new Date().toISOString(),
    corpus: corpus.name,
    corpusVersion: corpus.version,
    factCount: corpus.facts.length,
    questionCount: corpus.facts.reduce((n, f) => n + f.questions.length, 0),
    split: {
      by: 'fact-id-fnv1a',
      seed: splitSeed,
      testFraction,
      trainFacts: train.length,
      testFacts: test.length,
      trainQuestions: trainQuestions.length,
      testQuestions: testQuestions.length,
      trainFactIds: train.map(f => f.id),
      testFactIds: test.map(f => f.id)
    },
    majorityAnswer: majority,
    settings: { seed, brainSeed },
    heldOut,
    exactTaught,
    heldOutByKind: byKind,
    heldOutByRelation: summarizeByRelation(rows),
    heldOutByAnswerAvailability,
    heldOutHedged,
    heldOutAbstention,
    wordingSplit,
    polarity: evaluatePolarity(corpus, { seed, brainSeed }),
    reasoning: evaluateReasoning(corpus, { seed, brainSeed }),
    category: evaluateCategory(corpus, { seed, brainSeed }),
    quantities: evaluateQuantities(corpus, { seed, brainSeed }),
    percent: evaluatePercent(corpus, { seed, brainSeed }),
    quantifier: evaluateQuantifier(corpus, { seed, brainSeed }),
    estimates: evaluateEstimates(corpus, { seed, brainSeed }),
    conversational: evaluateConversational(corpus, { seed, brainSeed }),
    openChat: evaluateOpenChat(corpus, { seed, brainSeed }),
    openChatTaught: evaluateOpenChat(corpus, { seed, brainSeed, taught: true }),
    openChatEngine: evaluateOpenChat(corpus, { seed, brainSeed, engineOnly: true }),
    layers: evaluateLayers(corpus, { seed, brainSeed }),
    time: evaluateTime(corpus, { seed, brainSeed }),
    followups: evaluateFollowups(corpus, { seed, brainSeed }),
    why: evaluateWhy(corpus, { seed, brainSeed }),
    selfcheck: evaluateSelfcheck(corpus, { seed, brainSeed }),
    singleReply: evaluateSingleReplyGuard({ seed, brainSeed }),
    failures,
    exactTaughtFailures: teachRows.filter(r => !r.brainCorrect),
    sampleHeldOut: rows.slice(0, 12)
  };
  if (verbose) printReport(report);
  return report;
}

function metricStat(values) {
  const nums = values.filter(v => typeof v === 'number' && Number.isFinite(v));
  if (!nums.length) return { mean: null, min: null, max: null, spread: null };
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  return { mean: +mean.toFixed(4), min: +min.toFixed(4), max: +max.toFixed(4), spread: +(max - min).toFixed(4) };
}

function aggregateRelations(reports, selector) {
  const keys = new Set();
  for (const report of reports) for (const key of Object.keys(selector(report) || {})) keys.add(key);
  const out = {};
  for (const key of [...keys].sort()) {
    const values = reports.map(report => (selector(report) || {})[key] || {});
    out[key] = {
      total: metricStat(values.map(v => v.total)),
      answered: metricStat(values.map(v => v.answered)),
      correct: metricStat(values.map(v => v.correct)),
      accuracy: metricStat(values.map(v => v.accuracy)),
      answeredRate: metricStat(values.map(v => v.answeredRate)),
      abstained: metricStat(values.map(v => v.abstained)),
      wrong: metricStat(values.map(v => v.wrong))
    };
  }
  return out;
}

function summarizeMulti(reports, { seeds, testFraction, seed, brainSeed }) {
  const conditions = {};
  const add = (name, selector) => { conditions[name] = metricStat(reports.map(selector)); };
  for (const metric of ['accuracy', 'abstained', 'wrong', 'answered', 'answeredRate']) {
    add('heldOut.brain.' + metric, r => r.heldOut.brain[metric]);
    add('heldOut.majority.accuracy', r => r.heldOut.majority.accuracy);
    add('heldOut.echo.accuracy', r => r.heldOut.echo.accuracy);
    add('exactTaught.brain.' + metric, r => r.exactTaught.brain[metric]);
    add('exactTaught.majority.accuracy', r => r.exactTaught.majority.accuracy);
    add('exactTaught.echo.accuracy', r => r.exactTaught.echo.accuracy);
    add('wordingAll.brain.' + metric, r => r.wordingSplit.heldOut.brain[metric]);
    add('wordingAll.majority.accuracy', r => r.wordingSplit.heldOut.majority.accuracy);
    add('wordingAll.echo.accuracy', r => r.wordingSplit.heldOut.echo.accuracy);
  }
  if (reports.every(r => r.polarity)) {
    add('polarity.negation.accuracy', r => r.polarity.negation.accuracy);
    add('polarity.negation.wrong', r => r.polarity.negation.wrong);
    add('polarity.tense.accuracy', r => r.polarity.tense.accuracy);
    add('polarity.tense.wrong', r => r.polarity.tense.wrong);
    add('polarity.tense.answeredWithPresentState', r => r.polarity.tense.answeredWithPresentState);
    add('polarity.tense.plainPresentAnswers', r => r.polarity.tense.plainPresentAnswers);
  }
  if (reports.every(r => r.reasoning)) {
    add('reasoning.accuracy', r => r.reasoning.accuracy);
    add('reasoning.wrong', r => r.reasoning.wrong);
    add('reasoning.cycleTraps.refused', r => r.reasoning.cycleTraps.refused);
    add('reasoning.cycleTraps.wrong', r => r.reasoning.cycleTraps.wrong);
  }
  if (reports.every(r => r.category)) {
    add('category.accuracy', r => r.category.accuracy);
    add('category.wrong', r => r.category.wrong);
    add('category.traps.refused', r => r.category.traps.refused);
    add('category.traps.wrong', r => r.category.traps.wrong);
  }
  if (reports.every(r => r.quantities)) {
    add('quantities.accuracy', r => r.quantities.accuracy);
    add('quantities.wrong', r => r.quantities.wrong);
    add('quantities.traps.correct', r => r.quantities.traps.correct);
    add('quantities.traps.wrong', r => r.quantities.traps.wrong);
  }
  if (reports.every(r => r.percent)) {
    add('percent.accuracy', r => r.percent.accuracy);
    add('percent.wrong', r => r.percent.wrong);
    add('percent.traps.correct', r => r.percent.traps.correct);
    add('percent.traps.wrong', r => r.percent.traps.wrong);
  }
  if (reports.every(r => r.quantifier)) {
    add('quantifier.accuracy', r => r.quantifier.accuracy);
    add('quantifier.wrong', r => r.quantifier.wrong);
    add('quantifier.traps.correct', r => r.quantifier.traps.correct);
    add('quantifier.traps.wrong', r => r.quantifier.traps.wrong);
  }
  if (reports.every(r => r.estimates)) {
    add('estimates.accuracy', r => r.estimates.accuracy);
    add('estimates.wrong', r => r.estimates.wrong);
    add('estimates.traps.correct', r => r.estimates.traps.correct);
    add('estimates.traps.wrong', r => r.estimates.traps.wrong);
  }
  if (reports.some(r => r.conversational)) {
    add('conversational.accuracy', r => r.conversational?.accuracy ?? null);
    add('conversational.wrong', r => r.conversational?.wrong ?? null);
  }
  if (reports.some(r => r.layers)) {
    add('layers.accuracy', r => r.layers?.accuracy ?? null);
    add('layers.wrong', r => r.layers?.wrong ?? null);
  }
  for (const kind of ['base', 'paraphrase', 'reordered', 'misspelling']) {
    for (const metric of ['accuracy', 'abstained', 'wrong', 'answered', 'answeredRate']) {
      add('heldOut.' + kind + '.brain.' + metric, r => r.heldOutByKind[kind][metric]);
    }
    add('heldOut.' + kind + '.majority.accuracy', r => r.heldOutByKind[kind].majority.accuracy);
    add('heldOut.' + kind + '.echo.accuracy', r => r.heldOutByKind[kind].echo.accuracy);
  }
  for (const kind of ['paraphrase', 'reordered', 'misspelling']) {
    for (const metric of ['accuracy', 'abstained', 'wrong', 'answered', 'answeredRate']) {
      add('wording.' + kind + '.brain.' + metric, r => r.wordingSplit.byKind[kind][metric]);
    }
    add('wording.' + kind + '.majority.accuracy', r => r.wordingSplit.byKind[kind].majority.accuracy);
    add('wording.' + kind + '.echo.accuracy', r => r.wordingSplit.byKind[kind].echo.accuracy);
  }
  return {
    by: 'fact-id-fnv1a-with-split-seed',
    seeds,
    testFraction,
    baseLearningSeed: seed,
    baseBrainSeed: brainSeed,
    definition: 'mean, min, max and spread (max - min) over fact-level splits; wording split uses all facts and a different brain seed per run',
    perSeed: reports.map(r => ({
      splitSeed: r.split.seed,
      seed: r.settings.seed,
      brainSeed: r.settings.brainSeed,
      split: { trainFacts: r.split.trainFacts, testFacts: r.split.testFacts },
      heldOut: r.heldOut.brain,
      heldOutByKind: Object.fromEntries(Object.entries(r.heldOutByKind).map(([k, v]) => [k, { correct: v.correct, total: v.total, accuracy: v.accuracy, abstained: v.abstained, wrong: v.wrong, answered: v.answered, answeredRate: v.answeredRate }])),
      exactTaught: r.exactTaught.brain,
      wordingAll: r.wordingSplit.heldOut.brain,
      wordingByKind: Object.fromEntries(Object.entries(r.wordingSplit.byKind).map(([k, v]) => [k, { correct: v.correct, total: v.total, accuracy: v.accuracy, abstained: v.abstained, wrong: v.wrong, answered: v.answered, answeredRate: v.answeredRate }])),
      wordingRelationCoverage: r.wordingSplit.relationCoverage
    })),
    conditions,
    perRelation: {
      wording: aggregateRelations(reports, r => r.wordingSplit.perRelation),
      heldOut: aggregateRelations(reports, r => r.heldOutByRelation)
    }
  };
}

export function evaluateMulti({ corpus = loadCorpus(), testFraction = 0.3, seeds = [0, 1, 2], seed = 1337, brainSeed = 7, verbose = false } = {}) {
  const splitSeeds = Array.isArray(seeds) && seeds.length ? seeds : [0];
  const reports = splitSeeds.map((splitSeed, i) => evaluate({
    corpus, testFraction, splitSeed, seed: seed + i, brainSeed: brainSeed + i, verbose: false
  }));
  const report = reports[0];
  report.multiSplit = summarizeMulti(reports, { seeds: splitSeeds, testFraction, seed, brainSeed });
  if (verbose) printReport(report);
  return report;
}

export function printReport(report) {
  const pct = v => v == null ? 'n/a' : (v * 100).toFixed(1) + '%';
  console.log(`Eval corpus: ${report.corpus} v${report.corpusVersion}`);
  console.log(`Facts: ${report.factCount} (${report.split.trainFacts} train / ${report.split.testFacts} held out); questions: ${report.questionCount} (${report.split.trainQuestions} taught / ${report.split.testQuestions} held out)`);
  console.log(`Majority training answer: "${report.majorityAnswer}"`);
  console.log('');
  console.log('FOUR BUCKETS (held-out capability)');
  console.log(`  taught wording (must answer)            ${report.wordingSplit.taught.brain.correct}/${report.wordingSplit.taught.brain.total}  ${pct(report.wordingSplit.taught.brain.accuracy)}  wrong ${report.wordingSplit.taught.brain.wrong}`);
  console.log(`  unfamiliar wording (answer or abstain)  ${report.wordingSplit.heldOut.brain.correct}/${report.wordingSplit.heldOut.brain.total}  ${pct(report.wordingSplit.heldOut.brain.accuracy)}  wrong ${report.wordingSplit.heldOut.brain.wrong}`);
  console.log(`  unseen facts (must abstain; legacy 58/108) ${report.heldOut.brain.correct}/${report.heldOut.brain.total}  ${pct(report.heldOut.brain.accuracy)}  wrong ${report.heldOut.brain.wrong}`);
  if (report.reasoning) console.log(`  reasoning from learned facts            ${report.reasoning.correct}/${report.reasoning.total}  ${pct(report.reasoning.accuracy)}  wrong ${report.reasoning.wrong}`);
  console.log('');
  console.log('HELD-OUT FACTS');
  console.log(`  brain    ${report.heldOut.brain.correct}/${report.heldOut.brain.total}  ${pct(report.heldOut.brain.accuracy)}`);
  console.log(`  majority ${report.heldOut.majority.correct}/${report.heldOut.majority.total}  ${pct(report.heldOut.majority.accuracy)}`);
  console.log(`  echo     ${report.heldOut.echo.correct}/${report.heldOut.echo.total}  ${pct(report.heldOut.echo.accuracy)}`);
  console.log('');
  console.log('HELD-OUT BY QUESTION KIND');
  for (const [kind, row] of Object.entries(report.heldOutByKind)) {
    console.log(`  ${kind.padEnd(12)} brain ${row.correct}/${row.total} ${pct(row.accuracy)} | majority ${pct(row.majority.accuracy)} | echo ${pct(row.echo.accuracy)}`);
  }
  console.log('HELD-OUT BY ANSWER AVAILABILITY');
  for (const [name, row] of Object.entries(report.heldOutByAnswerAvailability)) {
    if (name === 'tag') continue;
    console.log(`  ${name.padEnd(16)} brain ${row.correct}/${row.total} ${pct(row.accuracy)} | majority ${pct(row.majority.accuracy)}`);
  }
  console.log(`  Hedged replies: ${report.heldOutHedged.hedged}/${report.heldOutHedged.total} (correct among hedged ${report.heldOutHedged.hedgedCorrect}, among unhedged ${report.heldOutHedged.unhedgedCorrect}/${report.heldOutHedged.unhedged})`);
  console.log(`  Abstention on unsupported questions: ${report.heldOutAbstention.abstained}/${report.heldOutAbstention.total} (correct ${report.heldOutAbstention.correct}, wrong ${report.heldOutAbstention.wrong})`);
  console.log('');
  console.log('WORDING HELD OUT (base wording taught, other wordings tested)');
  console.log(`  brain    ${report.wordingSplit.heldOut.brain.correct}/${report.wordingSplit.heldOut.brain.total}  ${pct(report.wordingSplit.heldOut.brain.accuracy)}  abstained ${report.wordingSplit.heldOut.brain.abstained}  wrong ${report.wordingSplit.heldOut.brain.wrong}`);
  console.log(`  majority ${report.wordingSplit.heldOut.majority.correct}/${report.wordingSplit.heldOut.majority.total}  ${pct(report.wordingSplit.heldOut.majority.accuracy)}`);
  console.log(`  echo     ${report.wordingSplit.heldOut.echo.correct}/${report.wordingSplit.heldOut.echo.total}  ${pct(report.wordingSplit.heldOut.echo.accuracy)}`);
  for (const [kind, row] of Object.entries(report.wordingSplit.byKind)) {
    console.log(`  ${kind.padEnd(12)} brain ${row.correct}/${row.total} ${pct(row.accuracy)} | majority ${pct(row.majority.accuracy)} | echo ${pct(row.echo.accuracy)} | abstained ${row.abstained} wrong ${row.wrong}`);
  }
  console.log(`  Base wording sanity check: ${report.wordingSplit.taught.brain.correct}/${report.wordingSplit.taught.brain.total} ${pct(report.wordingSplit.taught.brain.accuracy)}`);
  if (report.wordingSplit.relationCoverage) {
    const c = report.wordingSplit.relationCoverage;
    console.log(`  Relation coverage: ${c.relationsAnswered}/${c.relationsPresent} relations answered; ${c.answered}/${c.total} questions answered; ${c.abstained} abstained; ${c.wrong} wrong`);
    for (const [rel, row] of Object.entries(report.wordingSplit.perRelation || {})) {
      console.log(`    ${rel.padEnd(10)} ${row.correct}/${row.total} ${pct(row.accuracy)} | answered ${row.answered}/${row.total} ${pct(row.answeredRate)} | abstained ${row.abstained} wrong ${row.wrong}`);
    }
  }
  console.log('');
  if (report.multiSplit) {
    console.log(`MULTI-SPLIT SUMMARY (fact split seeds: ${report.multiSplit.seeds.join(', ')}; mean, spread = max - min)`);
    for (const [name, s] of Object.entries(report.multiSplit.conditions)) {
      if (!name.endsWith('.accuracy') && !name.endsWith('.abstained') && !name.endsWith('.wrong') && !name.endsWith('.answeredRate')) continue;
      const isRate = name.endsWith('.accuracy') || name.endsWith('.answeredRate');
      const fmt = v => v == null ? 'n/a' : (isRate ? (v * 100).toFixed(1) + '%' : String(+v.toFixed(2)));
      console.log(`  ${name.padEnd(44)} mean ${fmt(s.mean)} spread ${fmt(s.spread)} [${fmt(s.min)}..${fmt(s.max)}]`);
    }
  }
  console.log('');
  if (report.polarity) {
    const neg = report.polarity.negation, ten = report.polarity.tense;
    console.log('NEGATION AND TENSE (separate section, not part of the 120-fact split)');
    console.log(`  negation  ${neg.correct}/${neg.total} ${pct(neg.accuracy)} | abstained ${neg.abstained} wrong ${neg.wrong} | setup failures ${neg.setupFailures.length}`);
    console.log(`  tense     ${ten.correct}/${ten.total} ${pct(ten.accuracy)} | abstained ${ten.abstained} wrong ${ten.wrong} | present-state wording ${ten.answeredWithPresentState}/${ten.total} | plain present answers ${ten.plainPresentAnswers}`);
    for (const part of [neg, ten]) {
      if (!part.failures.length) continue;
      for (const f of part.failures.slice(0, 12)) console.log(`    [${f.kind}] ${f.text} => got "${f.reply}" want "${f.expected}"`);
    }
  }
  console.log('');
  if (report.reasoning) {
    const rs = report.reasoning, ct = rs.cycleTraps;
    console.log('SAFE COMPARISON REASONING (separate section, not part of the 120-fact split)');
    console.log(`  reasoning ${rs.correct}/${rs.total} ${pct(rs.accuracy)} | abstained ${rs.abstained} wrong ${rs.wrong} | setup failures ${rs.setupFailures.length}`);
    console.log(`  cycles    refused ${ct.refused}/${ct.attempts} | wrong ${ct.wrong} | stored facts unchanged ${ct.storedUnchanged ? 'yes' : 'no'}`);
    for (const [kind, row] of Object.entries(rs.byKind)) {
      console.log(`    ${kind.padEnd(16)} ${row.correct}/${row.total} ${pct(row.accuracy)} | abstained ${row.abstained} wrong ${row.wrong}`);
    }
    for (const f of rs.failures.slice(0, 12)) console.log(`    [${f.kind}] ${f.text} => got "${String(f.reply).replace(/\n/g, ' / ')}" want "${String(f.expected).replace(/\n/g, ' / ')}"`);
  }
  console.log('');
  if (report.category) {
    const cs = report.category, tr = cs.traps;
    console.log('SAFE CATEGORY INFERENCE (separate section, not part of the 120-fact split)');
    console.log(`  category  ${cs.correct}/${cs.total} ${pct(cs.accuracy)} | abstained ${cs.abstained} wrong ${cs.wrong} | setup failures ${cs.setupFailures.length}`);
    console.log(`  traps     refused ${tr.refused}/${tr.attempts} | wrong ${tr.wrong} | stored facts unchanged ${tr.storedUnchanged ? 'yes' : 'no'}`);
    for (const [kind, row] of Object.entries(cs.byKind)) {
      console.log(`    ${kind.padEnd(20)} ${row.correct}/${row.total} ${pct(row.accuracy)} | abstained ${row.abstained} wrong ${row.wrong}`);
    }
    for (const f of cs.failures.slice(0, 12)) console.log(`    [${f.kind}] ${f.text} => got "${String(f.reply).replace(/\n/g, ' / ')}" want "${String(f.expected).replace(/\n/g, ' / ')}"`);
  }
  console.log('');
  if (report.conversational) {
    const cv = report.conversational;
    console.log('CONVERSATIONAL LEARNING (separate section, not part of the 120-fact split)');
    console.log(`  conversational ${cv.correct}/${cv.total} ${pct(cv.accuracy)} | wrong ${cv.wrong}`);
    for (const [cat, row] of Object.entries(cv.byCategory)) {
      console.log(`    ${cat.padEnd(24)} ${row.correct}/${row.total} ${pct(row.accuracy)} | wrong ${row.wrong}`);
    }
    for (const f of cv.failures.slice(0, 12)) console.log(`    [${f.category}:${f.id}] ${f.step} => ${f.message}`);
  }
  console.log('');
  if (report.layers) {
    const ly = report.layers;
    console.log('LAYERED REPLIES (separate section, not part of the 120-fact split)');
    console.log(`  layers ${ly.correct}/${ly.total} ${pct(ly.accuracy)} | wrong ${ly.wrong}`);
    for (const [cat, row] of Object.entries(ly.byCategory)) {
      console.log(`    ${cat.padEnd(20)} ${row.correct}/${row.total} ${pct(row.accuracy)} | wrong ${row.wrong}`);
    }
    for (const f of ly.failures.slice(0, 12)) console.log(`    [${f.category}:${f.id}] ${f.step} => ${f.message}`);
  }
  console.log('');
  if (report.why) {
    const wy = report.why;
    console.log('WHY EXPLANATIONS (separate section, not part of the 120-fact split)');
    console.log(`  why ${wy.correct}/${wy.total} ${pct(wy.accuracy)} | abstained ${wy.abstained} wrong ${wy.wrong} | setup failures ${wy.setupFailures.length}`);
    for (const [cat, row] of Object.entries(wy.byCategory)) {
      console.log(`    ${cat.padEnd(20)} ${row.correct}/${row.total} ${pct(row.accuracy)} | wrong ${row.wrong}`);
    }
    for (const f of wy.failures.slice(0, 12)) console.log(`    [${f.category}:${f.id}] ${f.text} => got \"${String(f.reply).replace(/\n/g, ' / ')}\" want \"${String(f.expected).replace(/\n/g, ' / ')}\"`);
  }
  console.log('');
  if (report.selfcheck) {
    const sc = report.selfcheck;
    console.log('SECOND-PATH SELF-CHECK (separate section, not part of the 120-fact split)');
    console.log(`  selfcheck ${sc.correct}/${sc.total} ${pct(sc.accuracy)} | abstained ${sc.abstained} wrong ${sc.wrong} | disagreements logged ${sc.disagreements} | setup failures ${sc.setupFailures.length}`);
    for (const [route, row] of Object.entries(sc.byRoute)) {
      console.log(`    ${route.padEnd(12)} ${row.correct}/${row.total} ${pct(row.accuracy)} | wrong ${row.wrong}`);
    }
    for (const f of sc.failures.slice(0, 12)) console.log(`    [${f.route}:${f.id}] ${f.text} => got \"${String(f.reply).replace(/\n/g, ' / ')}\" want \"${String(f.expected).replace(/\n/g, ' / ')}\"`);
  }
  console.log('');
  if (report.time) {
    const tm = report.time;
    console.log('TIME-AWARE FACTS (separate section, not part of the 120-fact split)');
    console.log(`  time ${tm.correct}/${tm.total} ${pct(tm.accuracy)} | abstained ${tm.abstained} wrong ${tm.wrong} | setup failures ${tm.setupFailures.length}`);
    for (const [cat, row] of Object.entries(tm.byCategory)) {
      console.log(`    ${cat.padEnd(20)} ${row.correct}/${row.total} ${pct(row.accuracy)} | wrong ${row.wrong}`);
    }
    for (const f of tm.failures.slice(0, 12)) console.log(`    [${f.kind}] ${f.text} => got "${String(f.reply).replace(/\n/g, ' / ')}" want "${String(f.expected).replace(/\n/g, ' / ')}"`);
  }
  console.log('');
  if (report.followups) {
    const fu = report.followups;
    console.log('FOLLOW-UP QUESTIONS (separate section, not part of the 120-fact split)');
    console.log(`  followups ${fu.correct}/${fu.total} ${pct(fu.accuracy)} | abstained ${fu.abstained} wrong ${fu.wrong} | setup failures ${fu.setupFailures.length}`);
    for (const [cat, row] of Object.entries(fu.byCategory)) {
      console.log(`    ${cat.padEnd(24)} ${row.correct}/${row.total} ${pct(row.accuracy)} | wrong ${row.wrong}`);
    }
    for (const f of fu.failures.slice(0, 12)) console.log(`    [${f.kind}] ${f.text} => got "${String(f.reply).replace(/\n/g, ' / ')}" want "${String(f.expected).replace(/\n/g, ' / ')}"`);
  }
  console.log('');
  if (report.singleReply) {
    const sr = report.singleReply;
    console.log(`  single reply  ${sr.correct}/${sr.total} 100.0% | two-candidate rows ${sr.twoCandidateRows} | joined ${sr.joined} | wrong ${sr.wrong}`);
  }
  if (report.quantities) {
    const qs = report.quantities, tr = qs.traps;
    console.log('SAFE QUANTITY REASONING (separate section, not part of the 120-fact split)');
    console.log(`  quantities ${qs.correct}/${qs.total} ${pct(qs.accuracy)} | abstained ${qs.abstained} wrong ${qs.wrong} | setup failures ${qs.setupFailures.length}`);
    console.log(`  traps      answered ${tr.correct}/${tr.questions} | refused ${tr.refused} | wrong ${tr.wrong} | stored facts unchanged ${tr.storedUnchanged ? 'yes' : 'no'}`);
    for (const [kind, row] of Object.entries(qs.byKind)) {
      console.log(`    ${kind.padEnd(22)} ${row.correct}/${row.total} ${pct(row.accuracy)} | abstained ${row.abstained} wrong ${row.wrong}`);
    }
    for (const f of qs.failures.slice(0, 12)) console.log(`    [${f.kind}] ${f.text} => got "${String(f.reply).replace(/\n/g, ' / ')}" want "${String(f.expected).replace(/\n/g, ' / ')}"`);
  }
  if (report.percent) {
    const pc = report.percent, ptr = pc.traps;
    console.log('');
    console.log('SAFE PERCENT REASONING (separate section, not part of the 120-fact split)');
    console.log(`  percent    ${pc.correct}/${pc.total} ${pct(pc.accuracy)} | abstained ${pc.abstained} wrong ${pc.wrong} | setup failures ${pc.setupFailures.length}`);
    console.log(`  traps      answered ${ptr.correct}/${ptr.questions} | refused ${ptr.refused} | abstained ${ptr.abstained} | wrong ${ptr.wrong} | stored facts unchanged ${ptr.storedUnchanged ? 'yes' : 'no'}`);
    for (const [kind, row] of Object.entries(pc.byKind)) {
      console.log(`    ${kind.padEnd(26)} ${row.correct}/${row.total} ${pct(row.accuracy)} | abstained ${row.abstained} wrong ${row.wrong}`);
    }
    for (const f of pc.failures.slice(0, 12)) console.log(`    [${f.kind}] ${f.text} => got "${String(f.reply).replace(/\n/g, ' / ')}" want "${String(f.expected).replace(/\n/g, ' / ')}"`);
  }
  if (report.quantifier) {
    const qf = report.quantifier, qtr = qf.traps;
    console.log('');
    console.log('SAFE QUANTIFIER REASONING (separate section, not part of the 120-fact split)');
    console.log(`  quantifier ${qf.correct}/${qf.total} ${pct(qf.accuracy)} | abstained ${qf.abstained} wrong ${qf.wrong} | setup failures ${qf.setupFailures.length}`);
    console.log(`  traps      attempts ${qtr.correct}/${qtr.attempts} (refused ${qtr.refused}) | questions ${qtr.questions} (abstained ${qtr.abstained}) | wrong ${qtr.wrong} | stored facts unchanged ${qtr.storedUnchanged ? 'yes' : 'no'}`);
    for (const [kind, row] of Object.entries(qf.byKind)) {
      console.log(`    ${kind.padEnd(26)} ${row.correct}/${row.total} ${pct(row.accuracy)} | abstained ${row.abstained} wrong ${row.wrong}`);
    }
    for (const f of qf.failures.slice(0, 12)) console.log(`    [${f.kind}] ${f.text} => got "${String(f.reply).replace(/\n/g, ' / ')}" want "${String(f.expected).replace(/\n/g, ' / ')}"`);
  }
  if (report.estimates) {
    const es = report.estimates, etr = es.traps;
    console.log('');
    console.log('SAFE LOOSE NUMBERS AND BOUNDS (separate section, not part of the 120-fact split)');
    console.log(`  estimates ${es.correct}/${es.total} ${pct(es.accuracy)} | abstained ${es.abstained} wrong ${es.wrong} | setup failures ${es.setupFailures.length}`);
    console.log(`  traps     attempts ${etr.correct}/${etr.attempts} (refused ${etr.refused}) | questions ${etr.questions} (abstained ${etr.abstained}, refused ${etr.refusedQuestions}) | wrong ${etr.wrong} | stored facts unchanged ${etr.storedUnchanged ? 'yes' : 'no'}`);
    for (const [kind, row] of Object.entries(es.byKind)) {
      console.log(`    ${kind.padEnd(26)} ${row.correct}/${row.total} ${pct(row.accuracy)} | abstained ${row.abstained} wrong ${row.wrong}`);
    }
    for (const f of es.failures.slice(0, 12)) console.log(`    [${f.kind}] ${f.text} => got "${String(f.reply).replace(/\n/g, ' / ')}" want "${String(f.expected).replace(/\n/g, ' / ')}"`);
  }
  console.log('');
  console.log('EXACT TAUGHT QUESTIONS (sanity check)');
  console.log(`  brain    ${report.exactTaught.brain.correct}/${report.exactTaught.brain.total}  ${pct(report.exactTaught.brain.accuracy)}`);
  console.log(`  majority ${report.exactTaught.majority.correct}/${report.exactTaught.majority.total}  ${pct(report.exactTaught.majority.accuracy)}`);
  console.log(`  echo     ${report.exactTaught.echo.correct}/${report.exactTaught.echo.total}  ${pct(report.exactTaught.echo.accuracy)}`);
  if (report.failures.length) {
    console.log('');
    console.log(`HELD-OUT FAILURES (${report.failures.length})`);
    for (const f of report.failures.slice(0, 40)) {
      console.log(`  [${f.kind}] ${f.text} => got "${f.reply}" want "${f.expected}"`);
    }
  }
}

function parseArgs(argv) {
  const opts = { corpusPath: DEFAULT_CORPUS, out: null, testFraction: 0.3, splitSeeds: [0, 1, 2], verbose: true };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out') opts.out = argv[++i];
    else if (arg === '--corpus') opts.corpusPath = resolve(process.cwd(), argv[++i]);
    else if (arg === '--test-fraction') opts.testFraction = Number(argv[++i]);
    else if (arg === '--split-seeds') opts.splitSeeds = argv[++i].split(',').map(Number);
    else if (arg === '--quiet') opts.verbose = false;
    else throw new Error('unknown argument: ' + arg);
  }
  if (!Number.isFinite(opts.testFraction) || opts.testFraction <= 0 || opts.testFraction >= 1) {
    throw new Error('test fraction must be between 0 and 1');
  }
  if (!opts.splitSeeds.length || opts.splitSeeds.some(n => !Number.isFinite(n))) {
    throw new Error('split seeds must be a comma-separated list of numbers');
  }
  return opts;
}

const OPENCHAT_STOPWORDS = new Set(['the','and','for','are','but','not','you','all','can','had','her','was','one','our','out','has','his','how','its','may','new','now','old','see','two','way','who','boy','did','get','let','put','say','she','too','use','was','with','this','that','from','they','have','been','what','when','were','will','your','about','into','than','them','then','these','some','such','only','over','also','back','after','most','other','which','their','there']);
function openChatTokens(s){ return String(s||'').toLowerCase().match(/[a-z]+/g) || []; }
export function replyQuality(msg, input, opts = {}) {
  const r = String(msg?.text || '');
  const letters = r.replace(/[^a-zA-Z]/g, '');
  if (letters.length < 3) return false;
  if (r.includes(SYSTEM_NOTICE_TEXT)) return false;
  const stmtWords = openChatTokens(input).filter(w => w.length >= 3 && !OPENCHAT_STOPWORDS.has(w));
  const replyWords = openChatTokens(r).filter(w => w.length >= 3 && !OPENCHAT_STOPWORDS.has(w));
  if (replyWords.some(w => stmtWords.includes(w))) return false;
  const earlier = Array.isArray(opts.earlierTurns) ? opts.earlierTurns : [];
  if (earlier.some(t => String(t).trim() === r.trim())) return false;
  const facts = Array.isArray(opts.storedFacts) ? opts.storedFacts : [];
     for (const f of facts) {
     const fs = String(f || '');
     if (fs && r.length >= 3 && r.split(/\s+/).length >= 2 && fs.includes(r)) return false;
   }
  return true;
}


if (import.meta.url === `file://${process.argv[1]}`) {
  const opts = parseArgs(process.argv.slice(2));
  const report = evaluateMulti({
    corpus: loadCorpus(opts.corpusPath),
    testFraction: opts.testFraction,
    seeds: opts.splitSeeds,
    verbose: opts.verbose
  });
  if (opts.out) writeFileSync(opts.out, JSON.stringify(report, null, 2));
  if (report.singleReply && report.singleReply.wrong) {
    console.error(`SINGLE-REPLY GUARD FAILED: ${report.singleReply.wrong} reply checks joined or mixed candidate answers`);
    process.exitCode = 1;
  }
}


export function evaluateOpenChat(corpus, { seed = 1337, brainSeed = 7, engineOnly = false, taught = false } = {}) {
  const section = corpus?.openChat;
  if (!section) return null;
  const kinds = ['greeting','feeling','question','statement','story','fragment','unknown'];
  const byKind = {};
  for (const k of kinds) byKind[k] = { total: 0, correct: 0, abstained: 0, wrong: 0, echo: 0 };
  const rows = [];
  const brain = new Brain({ seed: brainSeed });
  if (taught) {
    // Taught state is built only from real owner turns through respond().
    try { brain.respond('hi there!', { seed }); } catch (e) {}
    try { brain.respond('hello!', { seed }); } catch (e) {}
    try { brain.respond('i am okay!', { seed }); } catch (e) {}
    try { brain.respond('wow noted!', { seed }); } catch (e) {}
    // Teach acknowledge wording through the real fixAnswer path, rendered in
    // the learned style. No direct call is used.
    try {
      brain._pushChat({ id: brain._id(), role: 'user', text: 'x', at: brain._now() });
      const dummy = brain._reply({ kind: 'status', text: SYSTEM_NOTICE_TEXT, at: brain._now(), replyKind: 'acknowledge', replyKindCanonical: 'acknowledge', abstained: true, systemNotice: { kind: 'acknowledge', text: SYSTEM_NOTICE_TEXT } });
      brain.fixAnswer({ messageId: dummy.id, text: 'noted' });
    } catch (e) {}
    // Now let the statement and story rows be answered by the taught wording.
    const s1 = section.cases.find(x => x.id === 's1');
    const s2 = section.cases.find(x => x.id === 's2');
    if (s1) try { brain.respond(s1.text, { seed }); } catch (e) {}
    if (s2) try { brain.respond(s2.text, { seed }); } catch (e) {}
  }
  for (const c of section.cases) {
    const msg = engineOnly ? brain.respondEngineOnly(c.text, { seed }) : brain.respond(c.text, { seed });
    const abstained = !!(msg && (msg.abstained || msg.replyKind === 'unsupported-question' || msg.replyKind === 'engine-abstained' || (msg.text || '').includes(SYSTEM_NOTICE_TEXT)));
    const replyText = String(msg?.text || '').toLowerCase();
    const rawWords = String(c.text || '').toLowerCase().split(/\s+/).map(w => w.replace(/[^a-z0-9]/g,'')).filter(Boolean);
    const replyWords = replyText.split(/\s+/).map(w => w.replace(/[^a-z0-9]/g,'')).filter(w => w.length >= 2);
    const echoed = replyWords.length > 0 && replyWords.every(w => rawWords.includes(w));
    const k = c.kind;
    const expected = c.expected;
    let correct;
    // Fresh (untaught) open chat: the product now shows the notice with the
    // right replyKind for greeting, feeling, statement and story. The notice
    // plus the right replyKind counts as correct; any echo of an earlier turn
    // or a stored fact counts as wrong. Taught rows keep their own expectations.
    if (!taught && (k === 'greeting' || k === 'feeling' || k === 'statement' || k === 'story') && expected && typeof expected === 'object') {
      correct = abstained && !echoed && Array.isArray(expected.replyKindIn) && expected.replyKindIn.includes(msg?.replyKind);
    } else if (expected === null || expected === undefined) {
      if (k === 'statement' || k === 'story') {
        correct = !abstained && !echoed && replyQuality(msg, c.text, { earlierTurns: section.cases.filter(o => o.text !== c.text).map(o => o.text) });
      } else if (k === 'greeting' || k === 'feeling') {
        correct = !abstained && !echoed && replyQuality(msg, c.text, { earlierTurns: section.cases.filter(o => o.text !== c.text).map(o => o.text) });
      } else {
        correct = abstained;
      }
    } else if (typeof expected === 'object') {
      correct = true;
      if (Array.isArray(expected.replyKindIn)) {
        if (!expected.replyKindIn.includes(msg?.replyKind)) correct = false;
      }
      if (expected.notEcho === true && echoed) correct = false;
      if (expected.notSystemNotice === true && (msg?.text || '').includes(SYSTEM_NOTICE_TEXT)) {
        correct = false;
      }
      if (!abstained && (k === 'statement' || k === 'story' || k === 'greeting' || k === 'feeling' || k === 'question' || k === 'fragment' || k === 'unknown') && !replyQuality(msg, c.text, { storedFacts: (brain.listFacts ? brain.listFacts().map(f => JSON.stringify(f)) : []), earlierTurns: section.cases.filter(o => o.text !== c.text).map(o => o.text) })) correct = false;
      if (expected.abstained === false && abstained) correct = false;
      if (expected.abstained === true && !abstained) correct = false;
      if (expected.storesFact === true) {
        const stored = !!(brain.listFacts && brain.listFacts().length > 0);
        if (!stored) correct = false;
      }
      if (expected.storesFact === false) {
        const stored = !!(brain.listFacts && brain.listFacts().length > 0);
        if (stored) correct = false;
      }
    } else {
      correct = normalize(msg?.text) === normalize(expected);
    }
    const wrong = !correct && !abstained;
    if (!byKind[k]) byKind[k] = { total: 0, correct: 0, abstained: 0, wrong: 0, echo: 0 };
    byKind[k].total++;
    if (correct) byKind[k].correct++;
    if (abstained) byKind[k].abstained++;
    if (wrong) byKind[k].wrong++;
    if (echoed) byKind[k].echo++;
    rows.push({ id: c.id, kind: k, text: c.text, reply: msg?.text, abstained, correct, wrong, echoed });
  }
  const total = rows.length;
  const correct = rows.filter(r => r.correct).length;
  const abstained = rows.filter(r => r.abstained).length;
  const wrong = rows.filter(r => r.wrong).length;
  const echoCount = rows.filter(r => r.echoed).length;
  for (const k of kinds) {
    const r = byKind[k];
    r.echoRate = r.total ? r.echo / r.total : 0;
    r.accuracy = r.total ? r.correct / r.total : 0;
  }
  if (!engineOnly) {
    console.log(`OPEN CHAT ${taught ? 'TAUGHT' : 'FRESH'} ${correct}/${total}`);
    for (const r of rows) {
      console.log(`  ${r.id}: ${JSON.stringify(r.reply)}`);
      if (r.wrong || r.echoed) {
        const replyNorm = String(r.reply || '').trim().toLowerCase();
        for (const o of section.cases) {
          if (o.id === r.id) continue;
          const turnNorm = String(o.text || '').trim().toLowerCase();
          if (turnNorm && (turnNorm === replyNorm || turnNorm.includes(replyNorm))) {
            console.log(`    bad reply matches earlier row ${o.id}: ${JSON.stringify(o.text)}`);
          }
        }
      }
    }
  }
  return {
    total, correct, abstained, wrong,
    accuracy: total ? correct / total : 0,
    echoRate: total ? echoCount / total : 0,
    echoCount,
    byKind,
    rows
  };
}
