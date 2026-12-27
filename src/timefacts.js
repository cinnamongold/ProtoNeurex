// Time-aware facts and ordering, learned only from owner statements.
// Nothing here knows calendar words: anchors such as "Monday" or "Tuesday"
// are just labels taken from the owner's sentence, and their order comes from
// owner-stated "before/after" sentences, clause order, or teaching order.

const DETERMINERS = new Set([
  'the', 'a', 'an', 'my', 'your', 'his', 'her', 'our', 'their', 'its', 'this', 'that', 'these', 'those',
  'some', 'any', 'each', 'every', 'both', 'all', 'no'
]);
const AUXILIARY_WORDS = new Set([
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'do', 'does', 'did', 'have', 'has', 'had',
  'will', 'would', 'should', 'could', 'can', 'may', 'might', 'must', 'not', 'never', 'used'
]);
const QUESTION_WORDS = new Set(['what', 'which', 'where', 'when', 'who', 'whom', 'whose', 'why', 'how', 'is', 'are', 'was', 'were', 'do', 'does', 'did', 'will', 'has', 'have', 'can', 'could', 'would', 'should']);
const TIME_WORDS = new Set(['now', 'today', 'yesterday', 'tomorrow', 'past', 'future', 'before', 'after', 'since', 'during', 'when', 'then', 'ago', 'later', 'earlier', 'first', 'last']);
const PRONOUNS = new Set(['it', 'its', 'they', 'them', 'their', 'that', 'those', 'this', 'these']);

function clean(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim().replace(/[.!?]+$/g, '').trim();
}

function surface(text) {
  return clean(text).replace(/^[\s"'`]+|[\s"'`]+$/g, '');
}

function lower(text) {
  return surface(text).toLowerCase();
}

export function timeTokens(text) {
  return (String(text ?? '').toLowerCase().match(/[a-z0-9]+/g) || []);
}

export function contentWords(text) {
  return timeTokens(text).filter(w => !DETERMINERS.has(w) && !AUXILIARY_WORDS.has(w) && !QUESTION_WORDS.has(w) && w.length > 1);
}

function capitalLabel(token) {
  return token ? token.charAt(0).toUpperCase() + token.slice(1) : '';
}

// An explicit owner order sentence: "Friday is before Monday" or
// "Monday comes after Friday". Both sides must be single non-article tokens so
// ordinary "the jar is before the box" property sentences are left alone.
export function parseTimeOrderStatement(text) {
  const w = clean(text);
  let m = /^([a-z][a-z'-]{1,24})\s+(?:is|comes?|happens?|falls?)\s+(before|after)\s+([a-z][a-z'-]{1,24})$/i.exec(w);
  if (!m) {
    // "before Monday comes Friday" is also a plain owner ordering sentence.
    m = /^(before|after)\s+([a-z][a-z'-]{1,24})\s+(?:is|comes?|happens?|falls?)\s+([a-z][a-z'-]{1,24})$/i.exec(w);
    if (m) {
      const rel = m[1].toLowerCase(), a = m[2].toLowerCase(), b = m[3].toLowerCase();
      if (rel === 'before') return { before: b, after: a, raw: w };
      return { before: a, after: b, raw: w };
    }
    return null;
  }
  const a = m[1].toLowerCase(), rel = m[2].toLowerCase(), b = m[3].toLowerCase();
  if (DETERMINERS.has(a) || DETERMINERS.has(b)) return null;
  if (QUESTION_WORDS.has(a) || QUESTION_WORDS.has(b) || AUXILIARY_WORDS.has(a) || AUXILIARY_WORDS.has(b)) return null;
  return rel === 'before'
    ? { before: a, after: b, raw: w }
    : { before: b, after: a, raw: w };
}

function makeTime({ kind, anchor = null, label, generic = false }) {
  const scope = kind === 'now' ? 'current' : kind;
  return { scope, kind, anchor: anchor || null, label, generic: !!generic, key: null };
}

function timeKey(time) {
  if (!time) return null;
  if (time.anchor) {
    if (time.scope === 'past') return 'past:' + time.anchor;
    if (time.scope === 'future') return 'future:' + time.anchor;
    if (time.scope === 'ongoing') return 'since:' + time.anchor;
    if (time.scope === 'current') return 'now:' + time.anchor;
  }
  if (time.scope === 'past') return 'past';
  if (time.scope === 'future') return 'future';
  return 'now';
}

function parseSingleClause(text, parseBase) {
  const raw = clean(text);
  if (!raw) return null;
  // Conditional or subordinate clauses are not owner time facts.
  if (/\b(?:if|unless|because|although|though|whereas|while)\b/i.test(raw)) return null;
  let working = raw;
  let anchor = null;
  let prep = null;
  let explicitScope = null;

  // Leading "since Tuesday ..." (or "since the owner said ..." is not a time
  // label because only one owner word is taken).
  const since = /^since\s+([a-z][a-z'-]*)\s+(.+)$/i.exec(working);
  if (since) {
    anchor = since[1].toLowerCase();
    prep = 'since';
    explicitScope = 'ongoing';
    working = since[2].trim();
  }
  if (!anchor) {
    const during = /\s+(?:on|during)\s+([a-z][a-z'-]*)$/i.exec(working);
    if (during) {
      const token = during[1].toLowerCase();
      if (!DETERMINERS.has(token) && !AUXILIARY_WORDS.has(token) && !TIME_WORDS.has(token)) {
        anchor = token;
        prep = during[0].trim().toLowerCase().startsWith('during') ? 'during' : 'on';
        working = working.slice(0, during.index).trim();
      }
    }
  }
  let bareTimeMarker = null;
  if (!anchor) {
    let m = /\s+this\s+morning$/i.exec(working);
    if (m) { bareTimeMarker = 'this morning'; working = working.slice(0, m.index).trim(); }
    else {
      m = /\s+(now|today|tomorrow|yesterday|tonight)$/i.exec(working);
      if (m) { bareTimeMarker = m[1].toLowerCase(); working = working.slice(0, m.index).trim(); }
    }
  }

  let scopeKind = explicitScope;
  let label = anchor ? (prep === 'since' ? 'since ' + capitalLabel(anchor) : prep + ' ' + capitalLabel(anchor)) : null;
  let generic = false;
  let baseText = working;
  let subjectHint = null;
  let auxHint = null;

  // Past habitual: "the car used to be red".
  const used = /^(.+?)\s+used to be\s+(.+)$/i.exec(working);
  if (used) {
    subjectHint = surface(used[1]);
    auxHint = 'was';
    baseText = subjectHint + ' is ' + used[2].trim();
    scopeKind = 'past';
    if (!anchor) { label = 'used to'; generic = true; }
    else label = label + ' (used to)';
  } else {
    // Future: "the gate will be red".
    const will = /^(.+?)\s+will\s+(?:not\s+)?be\s+(.+)$/i.exec(working);
    if (will) {
      subjectHint = surface(will[1]);
      const neg = /\bwill\s+not\b/i.test(working) ? 'not ' : '';
      auxHint = 'will';
      baseText = subjectHint + ' is ' + neg + will[2].trim();
      scopeKind = 'future';
      if (!anchor) { label = 'will be'; generic = true; }
    } else {
      // Past: "the jar was empty".
      const was = /^(.+?)\s+(was|were)\s+(.+)$/i.exec(working);
      if (was) {
        subjectHint = surface(was[1]);
        auxHint = was[2].toLowerCase();
        baseText = subjectHint + ' is ' + was[3].trim();
        scopeKind = 'past';
        if (!anchor) { label = 'past'; generic = true; }
      } else {
        // Present: "the box is in the garage". Only temporal if a time marker
        // was present above.
        const present = /^(.+?)\s+(is|are)\s+(.+)$/i.exec(working);
        if (present) {
          subjectHint = surface(present[1]);
          auxHint = present[2].toLowerCase();
        }
      }
    }
  }
  if (!scopeKind) {
    if (bareTimeMarker) {
      if (bareTimeMarker === 'tomorrow') scopeKind = 'future';
      else if (bareTimeMarker === 'yesterday') scopeKind = 'past';
      else scopeKind = 'now';
    } else if (anchor) scopeKind = 'current';
    else return null;
  }
  if (bareTimeMarker) {
    if (bareTimeMarker === 'tomorrow') scopeKind = 'future';
    else if (bareTimeMarker === 'yesterday') scopeKind = 'past';
    else scopeKind = 'now';
    if (!anchor) { label = bareTimeMarker; generic = false; }
  }
  if (!label) label = scopeKind === 'past' ? 'past' : (scopeKind === 'future' ? 'will be' : 'now');
  if (!subjectHint || !Object.prototype.hasOwnProperty.call({ is: 1, are: 1 }, auxHint)) {
    // parseBase still handles sentences with non-standard auxiliaries once
    // tense markers have been normalised below.
  }
  const fact = parseBase(baseText);
  if (!fact) return null;
  const time = makeTime({ kind: scopeKind, anchor, label, generic });
  time.key = timeKey(time);
  const temporalFact = {
    ...fact,
    wording: raw,
    time,
    _clause: { subjectHint, auxHint, raw }
  };
  return { text: raw, fact: temporalFact, time, subjectHint, auxHint };
}

function isTimeFragment(text) {
  return /\b(?:was|were|is|are|will|used to|now|on|during)\b/i.test(String(text || '')) || /\b[a-z]+$/i.test(String(text || '').trim());
}

function trySplitClauses(raw, parseBase, depth = 0) {
  if (depth > 4) return null;
  const re = /\s+and\s+/gi;
  let m;
  while ((m = re.exec(raw))) {
    const leftText = raw.slice(0, m.index).trim();
    const rightText = raw.slice(m.index + m[0].length).trim();
    if (!leftText || !rightText) continue;
    const left = parseSingleClause(leftText, parseBase);
    if (!left) continue;
    // Right may be a full statement or a shared-subject fragment such as
    // "full on Wednesday" in "the jar was empty on Monday and full on Wednesday".
    let rightClauses = null;
    const wholeRight = parseSingleClause(rightText, parseBase);
    if (wholeRight) {
      rightClauses = [{ ...wholeRight }];
    } else if (left.subjectHint && left.auxHint && /\b(?:on|during|now|will|used to|was|were|is|are)\b/i.test(rightText)) {
      const neg = /\bnot\b/i.test(rightText) ? '' : '';
      let combined = left.subjectHint + ' ' + left.auxHint + ' ' + neg + rightText;
      if (left.auxHint === 'was' || left.auxHint === 'were') {
        // "was" + "full on Wednesday" already forms a past clause.
      } else if (left.auxHint === 'is' || left.auxHint === 'are') {
        combined = left.subjectHint + ' ' + left.auxHint + ' ' + rightText;
      }
      const parsedRight = parseSingleClause(combined, parseBase);
      if (parsedRight) rightClauses = [{ ...parsedRight, fragmentText: rightText }];
    }
    if (!rightClauses) continue;
    const rest = wholeRight ? trySplitClauses(rightText, parseBase, depth + 1) : null;
    const clauses = [left];
    if (rest && rest.length > 1) clauses.push(...rest);
    else clauses.push(...rightClauses);
    if (clauses.length >= 2) return clauses;
  }
  return null;
}

// Split one owner statement into one or more time-tagged clauses and parse
// each into a fact. Returns [] when the statement has no time marker.
export function extractTemporalClauses(text, { parseBase } = {}) {
  if (typeof parseBase !== 'function') return [];
  const raw = clean(text);
  if (!raw || /\?\s*$/.test(String(text || '').trim())) return [];
  if (parseTimeOrderStatement(raw)) return [];
  // Reject question-like and command-like sentences before temporal parsing.
  const first = (raw.match(/^[a-z]+/i) || [''])[0].toLowerCase();
  if (QUESTION_WORDS.has(first)) return [];
  const whole = parseSingleClause(raw, parseBase);
  const split = trySplitClauses(raw, parseBase);
  const rawParts = [];
  // trySplitClauses only returns when both sides are real clauses, so prefer
  // it over a whole-sentence parse that swallowed "and <state> on <day>".
  if (split && split.length >= 2) {
    for (const c of split) rawParts.push({ text: c.text, fact: c.fact, time: c.time });
    return rawParts.map((c, i) => ({ ...c, clauseIndex: i, clauseTotal: rawParts.length }));
  }
  if (!whole) return [];
  return [{ text: whole.text, fact: whole.fact, time: whole.time, clauseIndex: 0, clauseTotal: 1 }];
}

function addEdge(graph, from, to) {
  if (!from || !to || from === to) return;
  if (!graph.has(from)) graph.set(from, new Set());
  graph.get(from).add(to);
}

function reaches(graph, from, to) {
  if (from === to) return true;
  const seen = new Set();
  const stack = [from];
  while (stack.length) {
    const cur = stack.pop();
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const next of graph.get(cur) || []) {
      if (next === to) return true;
      if (!seen.has(next)) stack.push(next);
    }
  }
  return false;
}

// Derive the derived timeline from active experience records. Each clause is
// kept as its own fact entry, so replacing one time does not erase another.
export function collectTimeFacts(records, { parseBase } = {}) {
  const list = Array.isArray(records) ? records : (records?.all ? records.all() : []);
  const facts = [];
  const orderStatements = [];
  const firstSeen = new Map();
  let sequence = 0;
  let statementId = 0;
  for (const rec of list) {
    if (!rec || rec.kind === 'equivalence' || rec.withdrawn) continue;
    statementId++;
    const raw = rec.input;
    const orderStmt = parseTimeOrderStatement(raw);
    if (orderStmt) {
      orderStatements.push({ ...orderStmt, recordId: rec.id, sequence: sequence++ });
      if (!firstSeen.has(orderStmt.before)) firstSeen.set(orderStmt.before, firstSeen.size);
      if (!firstSeen.has(orderStmt.after)) firstSeen.set(orderStmt.after, firstSeen.size);
      continue;
    }
    const clauses = extractTemporalClauses(raw, { parseBase });
    if (!clauses.length) continue;
    for (const clause of clauses) {
      const time = clause.time;
      if (time.anchor && !firstSeen.has(time.anchor)) firstSeen.set(time.anchor, firstSeen.size);
      const fact = {
        ...clause.fact,
        recordId: rec.id,
        support: Math.max(1, Number(rec.support) || 1),
        source: rec.provenance?.origin || 'teach',
        time: { ...time },
        timeKey: time.key || timeKey(time),
        wording: clause.text || rec.input,
        sequence: sequence++,
        clauseGroup: clauses.length > 1 ? statementId + ':' + clause.clauseIndex : null,
        clauseIndex: clause.clauseIndex,
        clauseTotal: clause.clauseTotal
      };
      facts.push(fact);
    }
  }
  // Build ordering constraints: explicit owner order statements outrank
  // within-statement clause order, which outranks plain teaching order.
  const anchors = [...firstSeen.keys()];
  const explicit = new Map();
  for (const stmt of orderStatements) addEdge(explicit, stmt.before, stmt.after);
  const clauseEdges = new Map();
  const byGroup = new Map();
  for (const f of facts) {
    if (!f.time.anchor) continue;
    if (!f.clauseGroup) continue;
    if (!byGroup.has(f.clauseGroup)) byGroup.set(f.clauseGroup, []);
    byGroup.get(f.clauseGroup).push(f);
  }
  for (const group of byGroup.values()) {
    group.sort((a, b) => a.clauseIndex - b.clauseIndex);
    for (let i = 0; i < group.length - 1; i++) {
      const a = group[i].time.anchor, b = group[i + 1].time.anchor;
      if (a && b && !reaches(explicit, b, a)) addEdge(clauseEdges, a, b);
    }
  }
  // If an explicit statement contradicts a clause order, explicit wins.
  for (const [from, set] of explicit) {
    for (const to of set) {
      const back = clauseEdges.get(to);
      if (back) back.delete(from);
    }
  }
  const graph = new Map();
  for (const [from, set] of clauseEdges) for (const to of set) addEdge(graph, from, to);
  for (const [from, set] of explicit) for (const to of set) addEdge(graph, from, to);
  let cycle = false;
  for (const a of anchors) {
    for (const b of anchors) {
      if (a !== b && reaches(graph, a, b) && reaches(graph, b, a)) cycle = true;
    }
  }
  const rank = {};
  const indegree = new Map(anchors.map(a => [a, 0]));
  for (const a of anchors) {
    for (const b of graph.get(a) || []) if (indegree.has(b)) indegree.set(b, (indegree.get(b) || 0) + 1);
  }
  const ready = anchors.filter(a => (indegree.get(a) || 0) === 0)
    .sort((a, b) => (firstSeen.get(a) ?? 0) - (firstSeen.get(b) ?? 0));
  const topo = [];
  while (ready.length) {
    ready.sort((a, b) => (firstSeen.get(a) ?? 0) - (firstSeen.get(b) ?? 0));
    const cur = ready.shift();
    topo.push(cur);
    for (const next of graph.get(cur) || []) {
      if (!indegree.has(next)) continue;
      indegree.set(next, indegree.get(next) - 1);
      if (indegree.get(next) === 0) ready.push(next);
    }
  }
  if (topo.length !== anchors.length) cycle = true;
  topo.forEach((a, i) => { rank[a] = i; });
  const fallback = anchors.slice().sort((a, b) => (firstSeen.get(a) ?? 0) - (firstSeen.get(b) ?? 0));
  for (const a of fallback) if (rank[a] === undefined) rank[a] = fallback.indexOf(a);
  return {
    facts,
    anchors: anchors.map(a => ({ anchor: a, label: capitalLabel(a), rank: rank[a] })),
    anchorRank: rank,
    orderStatements: orderStatements.map(s => ({ before: s.before, after: s.after, recordId: s.recordId, raw: s.raw })),
    orderAmbiguous: cycle,
    statements: statementId
  };
}

export function timeFactsSummaryFrom(timeline, active = true) {
  const facts = active && timeline ? timeline.facts : [];
  const anchors = active && timeline ? timeline.anchors : [];
  return {
    mode: active ? 'time-facts' : 'off',
    active,
    timeFacts: facts.length,
    anchors: anchors.length,
    past: facts.filter(f => f.time?.scope === 'past').length,
    current: facts.filter(f => f.time?.scope === 'current' || f.time?.scope === 'ongoing').length,
    future: facts.filter(f => f.time?.scope === 'future').length,
    orderStatements: active && timeline ? timeline.orderStatements.length : 0,
    orderAmbiguous: !!(active && timeline && timeline.orderAmbiguous)
  };
}

// Describe which facts were asked for: find the timeline subject mentioned in
// the question. Returns the matching subjectKey and facts, or null.
function matchSubjects(timeline, queryText) {
  const qWords = new Set(contentWords(queryText));
  if (!qWords.size) return null;
  const byKey = new Map();
  for (const f of timeline.facts) {
    const subjWords = contentWords(f.subject);
    if (!subjWords.length) continue;
    if (!byKey.has(f.subjectKey)) byKey.set(f.subjectKey, { subjectKey: f.subjectKey, subject: f.subject, words: subjWords, facts: [] });
    byKey.get(f.subjectKey).facts.push(f);
  }
  let best = null;
  for (const candidate of byKey.values()) {
    if (!candidate.words.every(w => qWords.has(w))) continue;
    if (!best || candidate.words.length > best.words.length) best = candidate;
  }
  return best;
}

function relationCueFor(text) {
  const t = String(text || '').toLowerCase();
  if (/\bcolou?r\b/.test(t)) return 'color';
  if (/\bshape\b/.test(t)) return 'shape';
  if (/\bmaterial\b|\bmade (?:of|from)\b/.test(t)) return 'material';
  if (/\bwork\b/.test(t)) return 'employer';
  if (/\bwhere\b|\blocated\b|\bkept\b|\bplaced\b/.test(t)) return 'location';
  if (/\bwhen\b/.test(t)) return 'time';
  if (/\bwhat\s+time\b/.test(t) || /\bat\s+what\s+time\b/.test(t)) return 'time';
  if (/\bwho owns\b|\bowner\b|\bbelongs\b/.test(t)) return 'owner';
  if (/\bname\b|\bcalled\b/.test(t)) return 'name';
  if (/\bhow heavy\b|\bweight\b|\bweighs?\b|\bmass\b/.test(t)) return 'quantity';
  if (/\bhow many\b|\bhow much\b|\bcount\b/.test(t)) return 'quantity';
  if (/\blike what\b|\bwhat .* like\b/.test(t)) return 'property';
  return null;
}

function querySubjectFromQuestion(questionText, subject) {
  // Use the owner's subject words; no question template list is needed.
  return { subject, subjectKey: subject.subjectKey };
}

function matchTimeFacts(facts, query) {
  const rel = query.relation;
  let pool = facts.filter(f => {
    if (rel && !(f.relation === rel || (rel === 'property' && f.relation === 'property'))) return false;
    const scope = f.time?.scope;
    if (query.mode === 'anchor') {
      if (f.time?.anchor !== query.anchor) return false;
      if (query.tense === 'past') return scope === 'past' || scope === 'ongoing';
      if (query.tense === 'future') return scope === 'future';
      if (query.tense === 'present') return scope === 'current' || scope === 'ongoing';
      return true;
    }
    if (query.mode === 'past') return scope === 'past';
    if (query.mode === 'future') return scope === 'future';
    if (query.mode === 'current') return scope === 'current' || scope === 'ongoing' || scope === 'future' || scope === 'past';
    return false;
  });
  if (!pool.length) return [];
  // Prefer the exact time scope over a broader ongoing one when both match:
  // "now" prefers a stated-now fact, and a past question prefers a past fact.
  if (query.mode === 'current') {
    const exact = pool.filter(f => f.time?.scope === 'current');
    if (exact.length) pool = exact;
  } else if (query.mode === 'past') {
    const exact = pool.filter(f => f.time?.scope === 'past');
    if (exact.length) pool = exact;
  }
  // If the question names no relation, only answer when the compatible facts
  // agree on one value; distinct relations or values are ambiguous.
  const values = new Set(pool.map(f => (f.relation || '') + '|' + String(f.object || '').toLowerCase()));
  if (!rel && values.size > 1) return ['AMBIGUOUS'];
  const narrow = new Set(pool.map(f => String(f.object || '').toLowerCase()));
  if (narrow.size > 1) return ['AMBIGUOUS'];
  return [pool[0]];
}

function parseTimeQuery(questionText, timeline) {
  const raw = clean(questionText);
  if (!raw) return null;
  if (!/\?/.test(String(questionText || '')) && !/^(?:what|which|where|when|who|whom|whose|why|how|is|are|was|were|do|does|did|will|has|have|can|could|would|should)\b/i.test(raw)) return null;
  const tokens = timeTokens(raw);
  if (!tokens.length) return null;
  const lowerRaw = raw.toLowerCase();
  let working = raw;
  let anchor = null;
  let mode = null;
  let tense = null;

  // An explicit anchor in the question: "on Tuesday", "during Monday".
  const sinceM = /^since\s+([a-z][a-z'-]*)\s+/i.exec(working);
  if (sinceM) {
    anchor = sinceM[1].toLowerCase();
    working = working.slice(sinceM[0].length);
  } else {
    const onM = /\s+(?:on|during)\s+([a-z][a-z'-]*)\b/i.exec(working);
    if (onM) {
      const tok = onM[1].toLowerCase();
      if (!DETERMINERS.has(tok) && !AUXILIARY_WORDS.has(tok) && !TIME_WORDS.has(tok)) {
        anchor = tok;
        working = working.slice(0, onM.index) + ' ' + working.slice(onM.index + onM[0].length);
      }
    }
  }
  if (/\bnow\b/i.test(working)) mode = 'now';
  else if (/\btoday\b/i.test(working)) mode = 'now';
  else if (/\btomorrow\b/i.test(working)) mode = 'future';
  else if (/\byesterday\b/i.test(working)) mode = 'past';
  else if (/\btonight\b/i.test(working)) mode = 'now';
  else if (/\bthis\s+morning\b/i.test(working)) mode = 'now';
  const hasWas = /\b(?:was|were)\b/i.test(raw);
  const hasWill = /\bwill\b/i.test(raw);
  const hasPresent = /\b(?:is|are|does|do|has|have)\b/i.test(raw);
  if (hasWas) tense = 'past';
  else if (hasWill) tense = 'future';
  else if (hasPresent) tense = 'present';
  if (anchor) mode = 'anchor';
  else if (mode === 'now') mode = 'current';
  else if (mode === 'future') { /* keep */ }
  else if (mode === 'past') { /* keep */ }
  else if (tense === 'past' || /\bused to\b/i.test(raw)) mode = 'past';
  else if (tense === 'future') mode = 'future';
  else if (tense === 'present') mode = 'current';
  else return null;
  if (/\bused to\b/i.test(raw) && !anchor) { mode = 'past'; tense = 'past'; }
  if (mode === 'anchor' && !tense) tense = 'present';
  const subject = matchSubjects(timeline, working) || matchSubjects(timeline, raw);
  if (!subject) return null;
  return {
    raw, mode, anchor, tense,
    relation: relationCueFor(raw),
    subject: subject.subject,
    subjectKey: subject.subjectKey,
    subjectFacts: subject.facts
  };
}

function factOrderKey(fact, timeline) {
  const anchor = fact.time?.anchor;
  if (anchor && timeline.anchorRank && timeline.anchorRank[anchor] !== undefined) {
    return { anchored: true, rank: timeline.anchorRank[anchor], sequence: fact.sequence };
  }
  return { anchored: false, rank: null, sequence: fact.sequence };
}

function compareTimelineFacts(a, b, timeline) {
  if (!a || !b || a === b) return null;
  if (timeline.orderAmbiguous) return null;
  const ka = factOrderKey(a, timeline), kb = factOrderKey(b, timeline);
  if (ka.anchored && kb.anchored) {
    if (ka.rank !== kb.rank) return ka.rank < kb.rank ? -1 : 1;
    if (ka.sequence === kb.sequence) return 0;
    // Same time anchor: newer statement for the same fact replaced the old
    // one already; different facts at the same moment have no stated order.
    return null;
  }
  if (ka.sequence === kb.sequence) return 0;
  return ka.sequence < kb.sequence ? -1 : 1;
}

function scoreDescription(desc, fact, timeline) {
  const dWords = new Set(contentWords(desc));
  if (!dWords.size) return 0;
  const subjWords = contentWords(fact.subject);
  const objWords = contentWords(fact.object);
  const anchorWords = fact.time?.anchor ? [fact.time.anchor] : [];
  let score = 0;
  if (anchorWords.length && anchorWords.every(w => dWords.has(w))) score += 4;
  if (anchorWords.length && !anchorWords.every(w => dWords.has(w))) score -= 2;
  if (objWords.length && objWords.every(w => dWords.has(w))) score += 4;
  else {
    const hits = objWords.filter(w => dWords.has(w)).length;
    if (objWords.length) score += (hits / objWords.length) * 2;
  }
  if (subjWords.length && subjWords.every(w => dWords.has(w))) score += 2;
  else {
    const hits = subjWords.filter(w => dWords.has(w)).length;
    if (subjWords.length) score += (hits / subjWords.length);
  }
  return score;
}

function matchDescription(desc, timeline, { subjectHint = null } = {}) {
  const works = timeline.facts.filter(f => {
    if (subjectHint && f.subjectKey !== subjectHint) return false;
    return true;
  });
  const scored = works.map(f => ({ fact: f, score: scoreDescription(desc, f, timeline) }))
    .sort((a, b) => b.score - a.score || b.fact.sequence - a.fact.sequence);
  if (!scored.length || scored[0].score <= 0) return null;
  if (scored.length > 1 && Math.abs(scored[0].score - scored[1].score) < 0.0001) return null;
  return scored[0].fact;
}

function parseOrderQuestion(raw, timeline) {
  if (!timeline || timeline.facts.length < 2) return null;
  const text = clean(raw);
  const lowerText = text.toLowerCase();
  // "what happened first, A or B?"
  let m = /^(?:what|which)\s+(?:happened|came|was)\s+(first|last)\b[\s,:-]*(.*)$/i.exec(text);
  if (m) {
    const which = m[1].toLowerCase();
    const rest = m[2].trim();
    let parts = rest.split(/\s+or\s+/i).map(s => s.trim()).filter(Boolean);
    if (parts.length < 2) parts = rest.split(/\s*,\s*/).map(s => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const a = matchDescription(parts[0], timeline);
      const b = matchDescription(parts[1], timeline);
      if (a && b) return { type: 'choice', which, a, b };
    }
  }
  // "what happened before/after X?"
  m = /^(?:what|which)\s+(?:happened|came)\s+(before|after|earlier than|later than)\s+(.+?)\??$/i.exec(text);
  if (m) {
    const side = m[1].toLowerCase();
    const anchorFact = matchDescription(m[2], timeline);
    if (anchorFact) {
      const dir = /before|earlier/.test(side) ? -1 : 1;
      const candidates = timeline.facts
        .filter(f => f !== anchorFact && f.subjectKey === anchorFact.subjectKey)
        .map(f => ({ fact: f, cmp: compareTimelineFacts(f, anchorFact, timeline) }))
        .filter(x => x.cmp === dir)
        .sort((x, y) => Math.abs(x.fact.sequence - anchorFact.sequence) - Math.abs(y.fact.sequence - anchorFact.sequence));
      if (candidates.length) {
        const nearest = candidates.filter(c => compareTimelineFacts(c.fact, candidates[0].fact, timeline) === 0);
        if (nearest.length === 1 || nearest.every(c => c.fact.object.toLowerCase() === candidates[0].fact.object.toLowerCase())) {
          return { type: 'side', side, anchorFact, fact: candidates[0].fact };
        }
      }
    }
  }
  // "was A before B?" / "did A come before B?" -> evidence order of both.
  m = /^(?:was|were|is|did|does|does)\s+(.+?)\s+(?:before|after|earlier than|later than)\s+(.+?)\??$/i.exec(text);
  if (m) {
    const side = /after|later than/.test(lowerText) ? 1 : -1;
    const a = matchDescription(m[1], timeline);
    const b = matchDescription(m[2], timeline);
    if (a && b) return { type: 'compare', a, b, side };
  }
  return null;
}

// Answer a time-fact or ordering question from the learned timeline only.
// Returns null when the question is not temporal at all (so normal reply
// paths stay in charge). When temporal and the subject/timeline matches, an
// unmatched time or ambiguous order returns { abstain: true }.
export function answerTimeQuestion(questionText, timeline) {
  if (!timeline || !timeline.facts.length) return null;
  const orderQ = parseOrderQuestion(questionText, timeline);
  if (orderQ) {
    if (orderQ.type === 'choice') {
      const cmp = compareTimelineFacts(orderQ.a, orderQ.b, timeline);
      if (cmp === null || cmp === 0) return { abstain: true, reason: 'order-unknown' };
      const chosen = orderQ.which === 'first' ? (cmp < 0 ? orderQ.a : orderQ.b) : (cmp < 0 ? orderQ.b : orderQ.a);
      return {
        answered: true, text: chosen.wording, factIds: [chosen.recordId],
        facts: [chosen], order: { kind: 'choice', which: orderQ.which, winner: chosen.recordId },
        evidence: { kind: 'order', time: chosen.time.label, orderBasis: 'stated-times-or-owner-order' }
      };
    }
    if (orderQ.type === 'side') {
      const fact = orderQ.fact;
      return {
        answered: true, text: fact.wording, factIds: [fact.recordId],
        facts: [fact, orderQ.anchorFact], order: { kind: 'side', side: orderQ.side, anchor: orderQ.anchorFact.recordId },
        evidence: { kind: 'order', time: fact.time.label, orderBasis: 'stated-times-or-owner-order' }
      };
    }
    if (orderQ.type === 'compare') {
      const cmp = compareTimelineFacts(orderQ.a, orderQ.b, timeline);
      if (cmp === null || cmp === 0) return { abstain: true, reason: 'order-unknown' };
      const ordered = cmp < 0 ? [orderQ.a, orderQ.b] : [orderQ.b, orderQ.a];
      return {
        answered: true, text: ordered.map(f => f.wording).join('\n'),
        factIds: ordered.map(f => f.recordId), facts: ordered,
        order: { kind: 'compare', side: orderQ.side, before: ordered[0].recordId, after: ordered[1].recordId },
        evidence: { kind: 'order', time: ordered.map(f => f.time.label).join(' then '), orderBasis: 'stated-times-or-owner-order' }
      };
    }
  }
  const query = parseTimeQuery(questionText, timeline);
  if (!query) return null;
  const matched = matchTimeFacts(query.subjectFacts, query);
  if (matched === null || !matched.length || matched[0] === 'AMBIGUOUS') {
    return { abstain: true, reason: 'no-time-match', query };
  }
  const fact = matched[0];
  let _mod = null;
  const _bareM = /\s+(now|today|tomorrow|yesterday|tonight|this\s+morning|in\s+the\s+morning)\s*\??\s*$/i.exec(questionText);
  if (_bareM) _mod = _bareM[1].toLowerCase().replace(/\s+/g, ' ');
  else {
    const _prepM = /\s+(at|on|in|during)\s+([a-z][a-z'-]*(?:\s+the\s+[a-z][a-z'-]*)?)\s*\??\s*$/i.exec(questionText);
    if (_prepM) _mod = (_prepM[1] + ' ' + _prepM[2]).toLowerCase().replace(/\s+/g, ' ');
  }
  const qHasTimeWord = !!_mod;
  let _replyText;
  if (query.relation === 'time' && qHasTimeWord) {
    _replyText = String(fact.object || '').trim() + ' ' + String(_mod).trim();
  } else if (query.mode === 'current' && !qHasTimeWord) {
    _replyText = String(fact.object || '').trim();
  } else {
    _replyText = fact.wording;
  }
  return {
    answered: true, text: _replyText, factIds: [fact.recordId], facts: [fact],
    time: { kind: query.mode, anchor: query.anchor || fact.time?.anchor || null, label: fact.time.label },
    evidence: { kind: 'time', time: fact.time.label, questionMode: query.mode, anchor: query.anchor || null, subject: fact.subject, relation: fact.relation }
  };
}

export function timeQuestionKind(questionText, timeline) {
  if (!timeline || !timeline.facts.length) return null;
  const orderQ = parseOrderQuestion(questionText, timeline);
  if (orderQ) return { kind: 'order', orderType: orderQ.type };
  const q = parseTimeQuery(questionText, timeline);
  if (!q) return null;
  return { kind: 'time', mode: q.mode, anchor: q.anchor, relation: q.relation, subjectKey: q.subjectKey };
}

export function describeTimeEvidence(fact) {
  if (!fact?.time) return '';
  const label = fact.time.label || fact.time.anchor || fact.time.scope || 'time';
  return String(label);
}
