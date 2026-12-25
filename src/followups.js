// Follow-up references over recent turns. A follow-up may carry a subject or
// property forward, or use a pronoun only when exactly one known subject was
// mentioned in the recent turns. Answers still come from taught facts or the
// taught-fact chain; unresolved references abstain instead of guessing.

import { runChainReasoning } from './chain.js';
import { COMPARATIVES } from './comparisons.js';
import { entityKey } from './facts.js';

const DETERMINERS = new Set(['the', 'a', 'an', 'my', 'your', 'his', 'her', 'our', 'their', 'its', 'this', 'that', 'these', 'those', 'some', 'any']);
const FUNCTION_WORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'do', 'does', 'did', 'have', 'has', 'had',
  'what', 'which', 'who', 'whom', 'whose', 'where', 'when', 'why', 'how', 'of', 'on', 'in', 'at', 'to', 'for', 'with',
  'by', 'from', 'and', 'or', 'it', 'its', 'that', 'them', 'they', 'this', 'these', 'those', 'about', 'please', 'tell', 'me'
]);
const PRONOUN_RE = /\b(?:it|its|that|them|they|those)\b/i;
const WINDOW_TURNS = 8;

function clean(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

function tokens(text) {
  return (String(text ?? '').toLowerCase().match(/[a-z0-9]+/g) || []);
}

function contentTokens(text) {
  return tokens(text).filter(w => !FUNCTION_WORDS.has(w) && w.length > 1);
}

function relationCueFor(text) {
  const t = String(text || '').toLowerCase();
  if (/\bcolou?r\b/.test(t)) return { relation: 'color', family: null };
  if (/\bshape\b/.test(t)) return { relation: 'shape', family: null };
  if (/\bmaterial\b|\bmade (?:of|from)\b/.test(t)) return { relation: 'material', family: null };
  if (/\bwhere\b|\blocated\b|\bkept\b|\bplaced\b/.test(t)) return { relation: 'location', family: null };
  if (/\bwho owns\b|\bowner\b|\bbelongs\b/.test(t)) return { relation: 'owner', family: null };
  if (/\bname\b|\bcalled\b/.test(t)) return { relation: 'name', family: null };
  if (/\bhow heavy\b|\bweighs?\b|\bweight\b|\bmass\b/.test(t)) return { relation: 'quantity', family: 'mass' };
  if (/\bhow many\b/.test(t)) return { relation: 'quantity', family: 'count' };
  if (/\bhow much\b/.test(t)) return { relation: 'quantity', family: null };
  if (/\blike what\b|\bwhat .* like\b/.test(t)) return { relation: 'property', family: null };
  return { relation: null, family: null };
}

function isQuestion(text) {
  const raw = clean(text);
  if (!raw) return false;
  if (/\?$/.test(raw)) return true;
  return /^(?:what|which|where|when|who|whom|whose|why|how|is|are|was|were|do|does|did|will|can|could|would|should|has|have)\b/i.test(raw);
}

// Recent chat turns before the current user message, each tagged with its
// 1-based user-turn number.
export function priorChatTurns(chat, currentRaw, limit = WINDOW_TURNS) {
  const list = Array.isArray(chat) ? chat : [];
  let end = list.length;
  const raw = clean(currentRaw);
  if (end > 0 && list[end - 1]?.role === 'user' && clean(list[end - 1].text) === raw) end--;
  const slice = list.slice(Math.max(0, end - limit), end);
  let userTurn = 0;
  const out = [];
  for (let i = 0; i < slice.length; i++) {
    const m = slice[i];
    if (!m || typeof m.text !== 'string') continue;
    if (m.role === 'user') userTurn++;
    out.push({ role: m.role, text: m.text, turn: Math.max(1, userTurn), index: i });
  }
  return out;
}

function buildSubjectIndex(facts) {
  const map = new Map();
  for (const f of facts || []) {
    if (!f || !f.subjectKey || !f.subject) continue;
    if (!map.has(f.subjectKey)) {
      map.set(f.subjectKey, { subjectKey: f.subjectKey, subject: f.subject, words: contentTokens(f.subject), facts: [] });
    }
    map.get(f.subjectKey).facts.push(f);
    // Comparison facts relate two items; treat the object as a known subject too
    // so follow-up questions can refer to either side of the comparison.
    if (f.relation === 'comparison' && f.object) {
      const objectKey = f.objectKey || entityKey(f.object);
      if (objectKey) {
        if (!map.has(objectKey)) {
          map.set(objectKey, { subjectKey: objectKey, subject: f.object, words: contentTokens(f.object), facts: [] });
        }
        map.get(objectKey).facts.push(f);
      }
    }
  }
  return [...map.values()];
}

function findSubjectsInText(text, subjects) {
  const words = new Set(tokens(text));
  if (!words.size) return [];
  const out = [];
  for (const subj of subjects) {
    if (!subj.words.length) continue;
    if (subj.words.every(w => words.has(w))) out.push(subj);
  }
  return out;
}

function resolveSubjectPhrase(phrase, subjects) {
  const pWords = new Set(tokens(phrase));
  let best = null;
  for (const subj of subjects) {
    if (!subj.words.length) continue;
    if (!subj.words.every(w => pWords.has(w))) continue;
    if (!best || subj.words.length > best.words.length) best = subj;
  }
  return best;
}

function pickLastRelevantTurn(prior, subjects) {
  for (let i = prior.length - 1; i >= 0; i--) {
    const turn = prior[i];
    if (turn.role !== 'user') continue;
    const mentioned = findSubjectsInText(turn.text, subjects);
    const cue = relationCueFor(turn.text);
    if (mentioned.length === 1) {
      const subj = mentioned[0];
      let relation = cue.relation || (subj.facts.length === 1 ? subj.facts[0].relation : null);
      let family = cue.family;
      let sourceTurn = turn.turn;
      let sourceText = turn.text;
      if (!relation) {
        // A follow-up turn such as "what about the jar?" carries the property
        // of the earlier relevant turn forward when the subject itself has
        // more than one taught property.
        for (let j = i - 1; j >= 0; j--) {
          const earlier = prior[j];
          if (earlier.role !== 'user') continue;
          const earlierCue = relationCueFor(earlier.text);
          if (earlierCue.relation) {
            relation = earlierCue.relation;
            family = earlierCue.family;
            sourceTurn = earlier.turn;
            sourceText = earlier.text;
            break;
          }
        }
      }
      const fact = relation ? subj.facts.find(f => f.relation === relation) || null : (subj.facts.length === 1 ? subj.facts[0] : null);
      return {
        turn: turn.turn, text: turn.text, subject: subj.subject, subjectKey: subj.subjectKey,
        relation, family, fact: fact || null,
        relationTurn: sourceTurn, relationText: sourceText
      };
    }
    if (mentioned.length === 0 && cue.relation) {
      // A property-only question ("what about the shape?") refers back to the
      // previous subject turn; keep scanning for that subject turn.
      continue;
    }
  }
  return null;
}

function collectCandidates(prior, subjects) {
  const byKey = new Map();
  for (const turn of prior) {
    for (const subj of findSubjectsInText(turn.text, subjects)) {
      const existing = byKey.get(subj.subjectKey);
      if (!existing || turn.turn >= existing.turn) {
        byKey.set(subj.subjectKey, { subjectKey: subj.subjectKey, subject: subj.subject, turn: turn.turn, lastIndex: turn.index });
      }
    }
  }
  return [...byKey.values()].sort((a, b) => b.lastIndex - a.lastIndex);
}

function pickFacts(facts, subjectKey, cue) {
  let pool = (facts || []).filter(f => f && f.subjectKey === subjectKey && f.kind !== 'question');
  if (!pool.length) return { pool: [], reason: 'no-fact' };
  // Prefer positive statements when both polarities exist.
  const positives = pool.filter(f => f.polarity !== 'negative');
  if (positives.length) pool = positives;
  if (cue && cue.relation) {
    pool = pool.filter(f => f.relation === cue.relation);
    if (cue.relation === 'quantity' && cue.family) {
      const familyPool = pool.filter(f => f.quantityFamily === cue.family ||
        (!f.quantityFamily && cue.family === 'mass' && /\b(?:kg|g|mg|lb|oz)\b/i.test(String(f.object || ''))));
      if (familyPool.length) pool = familyPool;
    }
  }
  if (!pool.length) return { pool: [], reason: 'no-fact-for-relation' };
  const values = new Set(pool.map(f => (f.relation || '') + '|' + String(f.object || '').trim().toLowerCase()));
  if (values.size > 1) return { pool, reason: 'ambiguous-fact' };
  return { pool, reason: null, fact: pool[0] };
}

function resolveChain(raw, resolvedText, facts) {
  if (!resolvedText || !/\?$/.test(clean(raw))) return null;
  const result = runChainReasoning(resolvedText, { facts, fullSystem: false });
  if (!result || result.refuse || !result.text) return null;
  return result;
}

// Resolve one follow-up question. Returns:
//   null                      -> not a follow-up (normal reply path runs)
//   { abstain:true, reason }  -> follow-up understood but unresolved/unsupported
//   { answered:true, text, ... } -> answer from taught facts or taught chain
export function resolveFollowup({ raw, chat, facts = [] } = {}) {
  const text = clean(raw);
  if (!text || !isQuestion(text)) return null;
  const prior = priorChatTurns(chat, text);
  if (!prior.length) return null; // pronouns without prior turns are not follow-ups
  const subjects = buildSubjectIndex(facts);
  if (!subjects.length) return null;

  let working = text.replace(/^and\s+/i, '').trim();
  let aboutPhrase = null;
  const about = /^(?:what|how)\s+about\s+(.+?)\??$/i.exec(working);
  if (about) aboutPhrase = about[1].trim();
  const bareAnd = !about && /^and\s+(.+?)\??$/i.test(text) ? /^and\s+(.+?)\??$/i.exec(text)[1].trim() : null;
  // "and the box?" / "and the shape?" only; "and how heavy is it?" stays a
  // normal question with a pronoun below.
  if (!about && bareAnd && !PRONOUN_RE.test(bareAnd) && !/^(?:what|how|where|who|when|why|is|are|was|were|do|does|did)\b/i.test(bareAnd)) {
    aboutPhrase = bareAnd;
  }
  const hasPronoun = PRONOUN_RE.test(working);

  // A bare comparison question with no named items ("which is bigger?") can
  // reuse the two subjects from recent turns and settle them through the
  // comparison chain instead of being treated as an unresolved follow-up.
  const bareComparison = /^(?:which|what)(?:\s+(?:one|item|object|thing))?\s+is\s+(?:the\s+)?(bigger|larger|smaller|heavier|lighter|taller|shorter|older|younger|faster|slower)\??$/i.exec(text);
  if (bareComparison && !aboutPhrase && !hasPronoun) {
    const comparisonCandidates = collectCandidates(prior, subjects);
    if (comparisonCandidates.length >= 2) {
      const comparative = bareComparison[1].toLowerCase();
      const first = comparisonCandidates[0].subject;
      const second = comparisonCandidates[1].subject;
      const cInfo = COMPARATIVES[comparative];
      let chain = resolveChain(text, `is ${first} ${comparative} than ${second}?`, facts);
      // Settle the inverse through the same chain when a taught comparison on
      // the same scale runs in the opposite direction.
      if (!chain && cInfo) {
        const synthetic = [];
        for (const f of facts) {
          if (f?.relation !== 'comparison') continue;
          const fComp = String(f.comparative || '').toLowerCase();
          const fInfo = COMPARATIVES[fComp];
          if (!fInfo || fInfo.direction === cInfo.direction) continue;
          const aScales = [fInfo.scale, ...(fInfo.altScales || [])];
          const bScales = [cInfo.scale, ...(cInfo.altScales || [])];
          if (!aScales.some(s => bScales.includes(s))) continue;
          const samePair = (f.subject === first && f.object === second) || (f.subject === second && f.object === first);
          if (!samePair) continue;
          if (f.subject === first && f.object === second) {
            synthetic.push({ ...f, subject: second, object: first, subjectKey: second.replace(/^the\s+/i, ''), comparative, direction: cInfo.direction, wording: `${second} is ${comparative} than ${first}` });
          } else {
            synthetic.push({ ...f, subject: first, object: second, subjectKey: first.replace(/^the\s+/i, ''), comparative, direction: cInfo.direction, wording: `${first} is ${comparative} than ${second}` });
          }
        }
        if (synthetic.length) {
          const invText = synthetic[0].subject === second && synthetic[0].object === first
            ? `is ${second} ${comparative} than ${first}?`
            : `is ${first} ${comparative} than ${second}?`;
          const res = runChainReasoning(invText, { facts: facts.concat(synthetic), fullSystem: false });
          if (res) chain = res;
        }
      }
      if (chain) {
        return {
          answered: true, text: chain.text,
          factId: chain.factIds?.[0] || null, factIds: [...new Set(chain.factIds || [])],
          resolvedSubject: first, relation: 'comparison', pronoun: null,
          subjectCarry: false, propertyCarry: false,
          sourceFactId: null, priorTurn: comparisonCandidates[0].turn,
          priorText: prior.find(t => t.role === 'user' && t.turn === comparisonCandidates[0].turn)?.text || '',
          chain: { route: chain.route, answer: chain.text }
        };
      }
    }
    if (comparisonCandidates.length >= 2) {
      return { abstain: true, reason: 'no-comparison-chain' };
    }
  }

  if (!aboutPhrase && !hasPronoun) return null;

  const lastRelevant = pickLastRelevantTurn(prior, subjects);
  const candidates = collectCandidates(prior, subjects);

  let resolvedSubjectKey = null;
  let resolvedSubject = null;
  let cue = relationCueFor(aboutPhrase || working);
  let sourceFact = lastRelevant?.fact || null;
  let priorTurn = lastRelevant?.turn || null;
  let pronounUsed = null;
  let subjectCarry = false;
  let propertyCarry = false;

  if (aboutPhrase) {
    if (PRONOUN_RE.test(aboutPhrase)) {
      // "what about it?" / "what about them?" -> pronoun rules apply.
      const p = /\b(?:it|its|that|them|they|those)\b/i.exec(aboutPhrase)?.[0]?.toLowerCase() || 'it';
      if (candidates.length !== 1) {
        return { abstain: true, reason: candidates.length ? 'pronoun-ambiguous' : 'pronoun-no-candidate', candidates: candidates.map(c => c.subject) };
      }
      const cand = candidates[0];
      resolvedSubjectKey = cand.subjectKey;
      resolvedSubject = cand.subject;
      priorTurn = cand.turn;
      pronounUsed = p;
      if (!cue.relation) {
        if (!lastRelevant || lastRelevant.subjectKey !== cand.subjectKey || !lastRelevant.relation) {
          return { abstain: true, reason: 'no-carried-property', candidates: candidates.map(c => c.subject) };
        }
        cue = { relation: lastRelevant.relation, family: lastRelevant.family || null };
        sourceFact = lastRelevant.fact || sourceFact;
        propertyCarry = true;
      }
    } else {
      const named = resolveSubjectPhrase(aboutPhrase, subjects);
      if (named) {
        resolvedSubjectKey = named.subjectKey;
        resolvedSubject = named.subject;
        subjectCarry = true;
        if (!cue.relation) {
          if (!lastRelevant || !lastRelevant.relation) {
            return { abstain: true, reason: 'no-carried-property' };
          }
          cue = { relation: lastRelevant.relation, family: lastRelevant.family || null };
          sourceFact = lastRelevant.fact || sourceFact;
          priorTurn = lastRelevant.turn;
        } else {
          propertyCarry = true;
          if (!lastRelevant) return { abstain: true, reason: 'no-carried-subject' };
          priorTurn = lastRelevant.turn;
          sourceFact = lastRelevant.fact || sourceFact;
        }
      } else if (cue.relation) {
        // Property carry-over: "and the shape?" / "what about the color?"
        propertyCarry = true;
        if (!lastRelevant || !lastRelevant.subjectKey) return { abstain: true, reason: 'no-carried-subject' };
        resolvedSubjectKey = lastRelevant.subjectKey;
        resolvedSubject = lastRelevant.subject;
        priorTurn = lastRelevant.turn;
        sourceFact = lastRelevant.fact || sourceFact;
      } else {
        // Unknown target: abstain rather than answer the old subject.
        return { abstain: true, reason: 'unknown-followup-target' };
      }
    }
  } else {
    // Pronoun inside a full question, e.g. "how heavy is it?".
    const p = PRONOUN_RE.exec(working)?.[0]?.toLowerCase() || 'it';
    if (candidates.length !== 1) {
      return { abstain: true, reason: candidates.length ? 'pronoun-ambiguous' : 'pronoun-no-candidate', candidates: candidates.map(c => c.subject) };
    }
    const cand = candidates[0];
    resolvedSubjectKey = cand.subjectKey;
    resolvedSubject = cand.subject;
    priorTurn = cand.turn;
    pronounUsed = p;
    if (!cue.relation) {
      if (!lastRelevant || lastRelevant.subjectKey !== cand.subjectKey || !lastRelevant.relation) {
        return { abstain: true, reason: 'no-carried-property', candidates: candidates.map(c => c.subject) };
      }
      cue = { relation: lastRelevant.relation, family: lastRelevant.family || null };
      sourceFact = lastRelevant.fact || sourceFact;
      propertyCarry = true;
    }
    // Try the question with the pronoun replaced by the resolved subject; this
    // lets the taught-fact chain answer comparison/quantity follow-ups.
    const replaced = working.replace(/\b(?:it|its|they|them|their|that|those)\b/gi, resolvedSubject);
    const chain = resolveChain(text, replaced, facts);
    if (chain) {
      return {
        answered: true, text: chain.text,
        factId: chain.factIds?.[0] || null, factIds: [...new Set([...(chain.factIds || []), ...(sourceFact ? [sourceFact.recordId] : [])])],
        resolvedSubject, relation: cue.relation, pronoun: pronounUsed, subjectCarry: false, propertyCarry,
        sourceFactId: sourceFact?.recordId || null, priorTurn, priorText: lastRelevant?.text || prior.find(t => t.role === 'user' && t.turn === priorTurn)?.text || '',
        chain: { route: chain.route, answer: chain.text }
      };
    }
  }

  const picked = pickFacts(facts, resolvedSubjectKey, cue);
  if (!picked.fact) return { abstain: true, reason: picked.reason || 'no-fact', resolvedSubject, relation: cue.relation };
  const answer = String(picked.fact.object || '').trim();
  if (!answer) return { abstain: true, reason: 'empty-answer' };
  const sourceTurnText = lastRelevant?.text || prior.find(t => t.role === 'user' && t.turn === priorTurn)?.text || '';
  const factIds = [...new Set([picked.fact.recordId, ...(sourceFact ? [sourceFact.recordId] : [])].filter(Boolean))];
  return {
    answered: true, text: answer,
    factId: picked.fact.recordId, factIds,
    resolvedSubject, resolvedSubjectKey, relation: cue.relation, pronoun: pronounUsed,
    subjectCarry, propertyCarry, sourceFactId: sourceFact?.recordId || null,
    priorTurn, priorText: sourceTurnText,
    previousSubject: sourceFact?.subject || lastRelevant?.subject || null,
    previousRelation: sourceFact?.relation || lastRelevant?.relation || null
  };
}

export function followUpSummaryFrom(chat, active = true) {
  const list = Array.isArray(chat) ? chat : [];
  const resolved = active ? list.filter(m => m && m.role === 'brain' && m.followupContext).length : 0;
  const turns = active ? list.filter(m => m && m.role === 'user').length : 0;
  return {
    mode: active ? 'follow-ups' : 'off',
    active,
    resolved,
    recentTurns: turns
  };
}
