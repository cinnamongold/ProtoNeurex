// Safe category inference: "is a" links on member -> category edges, plus
// category and member properties. No general rules ("all", "most"), no numeric
// reasoning and no guessing. Every inferred answer is backed by a shown chain.

const ARTICLES_RE = /^(a|an|the)\s+/i;
const NUMBER_WORDS_RE = /^(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|thousand)\b/i;
const COPULA_START_RE = /^(?:is|are|was|were|be|been|being|made|of|in|on|at|by|with|for|from|about|like)\b/i;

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

function lowerFirst(text) {
  const s = surface(text);
  return s ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

function upperFirst(text) {
  const s = surface(text);
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function singularizeWord(word) {
  if (word.endsWith('ies') && word.length > 3) return word.slice(0, -3) + 'y';
  if (/(?:ses|xes|zes|ches|shes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !/(?:ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

export function categoryKey(label) {
  const s = lower(label).replace(ARTICLES_RE, '').trim();
  if (!s) return '';
  const words = s.split(/\s+/);
  if (words.length === 1) return singularizeWord(words[0]);
  return words.map((word, i) => i === words.length - 1 ? singularizeWord(word) : word).join(' ');
}

function cleanSubjectLabel(raw) {
  let s = lower(raw);
  if (!s) return '';
  if (ARTICLES_RE.test(s)) return s;
  if (!/\s/.test(s)) return s;
  if (/s$/.test(s) && !/(?:ss|us|is)$/.test(s)) return s;
  return (/^[aeiou]/i.test(s) ? 'an ' : 'a ') + s;
}

function withArticle(raw) {
  const s = lower(raw);
  if (!s) return '';
  if (ARTICLES_RE.test(s)) return s;
  return (/^[aeiou]/i.test(s) ? 'an ' : 'a ') + s;
}

function subjectStyle(label) {
  const s = lower(label);
  if (/^the\s+/.test(s)) return 'definite';
  if (/^(a|an)\s+/.test(s)) return 'indefinite';
  return 'plural';
}

function isPluralPhrase(label) {
  const s = lower(label).replace(ARTICLES_RE, '').trim();
  if (!s) return false;
  const last = s.split(/\s+/).pop();
  return /s$/.test(last) && !/(?:ss|us|is)$/.test(last);
}

function formatChain(texts) {
  const list = texts.filter(Boolean);
  if (!list.length) return '';
  if (list.length === 1) return list[0];
  if (list.length === 2) return list[0] + ', and ' + list[1];
  return list.slice(0, -1).join(', ') + ', and ' + list[list.length - 1];
}

function statementForProperty(fact) {
  if (fact.wording) return lowerFirst(fact.wording);
  const subject = lowerFirst(fact.subject);
  const prop = fact.property || fact.object;
  if ((fact.form || 'can') === 'can') {
    return subject + (fact.polarity === 'negative' ? ' cannot ' : ' can ') + prop;
  }
  if (fact.polarity === 'negative') {
    return subject + (isPluralPhrase(fact.subject) ? ' do not have ' : ' does not have ') + prop;
  }
  return subject + (isPluralPhrase(fact.subject) ? ' have ' : ' has ') + prop;
}

function predicateFor(subject, form, polarity, property) {
  if (form === 'can') return (polarity === 'negative' ? 'cannot ' : 'can ') + property;
  if (isPluralPhrase(subject)) {
    return (polarity === 'negative' ? 'do not have ' : 'have ') + property;
  }
  return (polarity === 'negative' ? 'does not have ' : 'has ') + property;
}

function polarityOf(fact) {
  return fact.polarity === 'negative' ? 'negative' : 'positive';
}

function isQuestionText(text) {
  const raw = String(text ?? '').trim();
  if (/\?\s*$/.test(raw)) return true;
  return /^(?:what|which|where|when|who|whom|whose|why|how|is|are|was|were|do|does|did|could|would|should|will|can|has|have)\b/i.test(surface(raw));
}

export function parseCategoryStatement(text) {
  const wording = surface(text);
  if (!wording || /\?\s*$/.test(String(text ?? '').trim())) return null;
  if (isQuestionText(text)) return null;

  let m;
  // Category links with a kind/type/sort phrase.
  if ((m = /^(.+?)\s+(?:is|are)\s+(?:a\s+(?:kind|type|sort)\s+of)\s+(.+)$/i.exec(wording))) {
    const subject = cleanSubjectLabel(m[1]);
    const object = withArticle(m[2]);
    if (!subject || !object) return null;
    const subjectKey = categoryKey(subject);
    const objectKey = categoryKey(object);
    if (!subjectKey || !objectKey) return null;
    return {
      subject, relation: 'category', object, subjectKey, objectKey,
      wording, kind: 'statement'
    };
  }
  // Category links where the category itself is the word "a" or "an".
  if ((m = /^(.+?)\s+(?:is|are)\s+(a|an)$/i.exec(wording))) {
    const subject = cleanSubjectLabel(m[1]);
    const object = lower(m[2]);
    const subjectKey = categoryKey(subject);
    const objectKey = categoryKey(object);
    if (!subject || !object || !subjectKey || !objectKey) return null;
    return { subject, relation: 'category', object, subjectKey, objectKey, wording, kind: 'statement' };
  }
  // Category links with an article before the category.
  if ((m = /^(.+?)\s+(?:is|are)\s+(a|an|the)\s+([a-z][a-z\s-]*?)$/i.exec(wording))) {
    const subject = cleanSubjectLabel(m[1]);
    const object = lower(m[2] + ' ' + m[3]);
    if (!subject || !object) return null;
    if (/\b(?:kind|type|sort)\s+of\b/i.test(object)) return null;
    if (/\bof\b/i.test(m[3]) || /^(?:capital|city)\b/i.test(m[3])) return null;
    const subjectKey = categoryKey(subject);
    const objectKey = categoryKey(object);
    if (!subjectKey || !objectKey) return null;
    return {
      subject, relation: 'category', object, subjectKey, objectKey,
      wording, kind: 'statement'
    };
  }

  const propertyFact = (subjectRaw, propertyRaw, form, polarity, original) => {
    const subject = lower(subjectRaw);
    const property = lower(propertyRaw);
    if (!subject || !property) return null;
    if (COPULA_START_RE.test(property)) return null;
    if (form === 'have') {
      if (ARTICLES_RE.test(property) || NUMBER_WORDS_RE.test(property)) return null;
    }
    if (/\b(?:kind|type|sort)\s+of\b/i.test(property)) return null;
    const key = categoryKey(subject);
    if (!key) return null;
    return {
      subject, relation: 'category-property', object: property,
      property, form, polarity, subjectStyle: subjectStyle(subject),
      subjectKey: key, wording: lowerFirst(original), kind: 'statement'
    };
  };

  // Negative and positive can properties.
  if ((m = /^(.+?)\s+(cannot|can't|can\s+not)\s+([a-z][a-z\s-]*?)$/i.exec(wording))) {
    return propertyFact(m[1], m[3], 'can', 'negative', wording);
  }
  if ((m = /^(.+?)\s+can\s+([a-z][a-z\s-]*?)$/i.exec(wording))) {
    return propertyFact(m[1], m[2], 'can', 'positive', wording);
  }
  // Negative and positive have properties.
  if ((m = /^(.+?)\s+(?:does\s+not|doesn't|do\s+not|don't)\s+have\s+([a-z][a-z\s-]*?)$/i.exec(wording))) {
    return propertyFact(m[1], m[2], 'have', 'negative', wording);
  }
  if ((m = /^(.+?)\s+has\s+no\s+([a-z][a-z\s-]*?)$/i.exec(wording))) {
    return propertyFact(m[1], m[2], 'have', 'negative', wording);
  }
  if ((m = /^(.+?)\s+(?:has|have)\s+([a-z][a-z\s-]*?)$/i.exec(wording))) {
    return propertyFact(m[1], m[2], 'have', 'positive', wording);
  }
  return null;
}

export function parseCategoryQuestion(text) {
  const wording = surface(text);
  if (!wording) return null;
  let m;
  // Definition question: what is <category noun>?
  if ((m = /^what\s+is\s+((?:a|an|the)\s+[a-z][a-z-]*)$/i.exec(wording))) {
    const subject = lower(m[1]);
    if (/\b(?:made|called|like|about|for|from|of|in|on|at|by|with|doing)\b/.test(subject)) return null;
    const key = categoryKey(subject);
    if (!key) return null;
    return { type: 'what-is', subject, subjectKey: key, wording };
  }
  // Kind-of is-a question.
  if ((m = /^is\s+(.+?)\s+a\s+(?:kind|type|sort)\s+of\s+(.+?)$/i.exec(wording))) {
    const subject = cleanSubjectLabel(m[1]);
    const object = withArticle(m[2]);
    const subjectKey = categoryKey(subject);
    const objectKey = categoryKey(object);
    if (!subject || !object || !subjectKey || !objectKey) return null;
    return { type: 'is-a', subject, subjectKey, object, objectKey, wording };
  }
  // Plain is-a question.
  if ((m = /^is\s+(.+)\s+(a|an)\s+([a-z][a-z\s-]*?)$/i.exec(wording))) {
    const subject = cleanSubjectLabel(m[1]);
    const object = lower(m[2] + ' ' + m[3]);
    const subjectKey = categoryKey(subject);
    const objectKey = categoryKey(object);
    if (!subject || !object || !subjectKey || !objectKey) return null;
    if (/\b(?:made|called|like|about|for|from|of|in|on|at|by|with)\b/.test(m[3])) return null;
    return { type: 'is-a', subject, subjectKey, object, objectKey, wording };
  }
  // Can property question, positive or negative. The subject must look like a
  // noun phrase (article + up to three words, or a bare plural), not a request.
  const canSubject = '((?:a|an|the)\\s+[a-z][a-z-]*(?:\\s+[a-z][a-z-]*){0,2}|[a-z]+s)';
  if ((m = new RegExp('^can\\s+' + canSubject + '\\s+not\\s+([a-z][a-z-]*)$', 'i').exec(wording))) {
    return propertyQuestion(m[1], m[2], 'can', 'negative', wording);
  }
  if ((m = new RegExp('^can\\s+' + canSubject + '\\s+([a-z][a-z-]*)$', 'i').exec(wording))) {
    return propertyQuestion(m[1], m[2], 'can', 'positive', wording);
  }
  // Have property question, positive or negative.
  if ((m = /^(?:does|do)\s+(.+?)\s+not\s+have\s+([a-z][a-z-]*)$/i.exec(wording))) {
    return propertyQuestion(m[1], m[2], 'have', 'negative', wording);
  }
  if ((m = /^(?:doesn't|don't)\s+(.+?)\s+have\s+([a-z][a-z-]*)$/i.exec(wording))) {
    return propertyQuestion(m[1], m[2], 'have', 'negative', wording);
  }
  if ((m = /^(?:does|do)\s+(.+)\s+have\s+([a-z][a-z-]*)$/i.exec(wording))) {
    return propertyQuestion(m[1], m[2], 'have', 'positive', wording);
  }
  return null;
}

function propertyQuestion(subjectRaw, propertyRaw, form, polarity, wording) {
  const subject = cleanSubjectLabel(subjectRaw);
  const property = lower(propertyRaw);
  const key = categoryKey(subject);
  if (!subject || !property || !key) return null;
  return { type: 'property', subject, subjectKey: key, property, form, polarity, wording };
}

function buildCategoryGraph(facts) {
  const graph = { adj: new Map(), nodes: new Map() };
  const addNode = (key, label) => { if (key && !graph.nodes.has(key)) graph.nodes.set(key, lower(label)); };
  for (const fact of facts || []) {
    if (!fact || fact.relation !== 'category') continue;
    const fromKey = fact.subjectKey || categoryKey(fact.subject);
    const toKey = fact.objectKey || categoryKey(fact.object);
    if (!fromKey || !toKey) continue;
    const fromLabel = lower(fact.subject);
    const toLabel = lower(fact.object);
    addNode(fromKey, fromLabel);
    addNode(toKey, toLabel);
    if (!graph.adj.has(fromKey)) graph.adj.set(fromKey, []);
    graph.adj.get(fromKey).push({
      fromKey, toKey, fromLabel, toLabel,
      text: lowerFirst(fromLabel) + ' is ' + lowerFirst(toLabel),
      fact
    });
  }
  return graph;
}

function shortestPath(graph, fromKey, toKey) {
  if (fromKey === toKey) return { edges: [] };
  if (!graph.adj.has(fromKey)) return null;
  const queue = [{ key: fromKey, edges: [] }];
  const seen = new Set([fromKey]);
  while (queue.length) {
    const cur = queue.shift();
    for (const edge of graph.adj.get(cur.key) || []) {
      if (seen.has(edge.toKey)) continue;
      const edges = cur.edges.concat(edge);
      if (edge.toKey === toKey) return { edges };
      seen.add(edge.toKey);
      queue.push({ key: edge.toKey, edges });
    }
  }
  return null;
}

function directEdgesFor(graph, key) {
  const outs = graph.adj.get(key) || [];
  return outs.filter(edge => !outs.some(other => other !== edge && shortestPath(graph, other.toKey, edge.toKey)));
}

function chainToRoot(graph, key) {
  const edges = [];
  const seen = new Set([key]);
  let cur = key;
  while (true) {
    const direct = directEdgesFor(graph, cur);
    if (!direct.length) break;
    const edge = direct[0];
    if (seen.has(edge.toKey)) break;
    edges.push(edge);
    seen.add(edge.toKey);
    cur = edge.toKey;
  }
  return edges;
}

function edgeChainTexts(edges) {
  return edges.map(edge => edge.text);
}

export function categoryLoop(facts, candidate) {
  if (!candidate || candidate.relation !== 'category') return null;
  const graph = buildCategoryGraph(facts);
  const fromKey = candidate.subjectKey || categoryKey(candidate.subject);
  const toKey = candidate.objectKey || categoryKey(candidate.object);
  if (!fromKey || !toKey) return null;
  if (fromKey === toKey) return { self: true, path: [] };
  const path = shortestPath(graph, toKey, fromKey);
  if (path && path.edges.length) return { self: false, path: path.edges };
  return null;
}

export function categoryLoopMessage(candidate, loop) {
  const subject = lower(candidate.subject);
  const object = withArticle(candidate.object);
  if (loop.self) {
    return 'That conflicts with what I know. ' + upperFirst(subject) + ' cannot be ' + object + '.';
  }
  const chain = formatChain(loop.path.map(edge => edge.text));
  return 'That conflicts with what I know. ' + upperFirst(chain) + ', so ' + subject + ' cannot be ' + object + '.';
}

export function categoryConflict(facts, candidate) {
  if (!candidate || candidate.relation !== 'category') return null;
  const graph = buildCategoryGraph(facts);
  const fromKey = candidate.subjectKey || categoryKey(candidate.subject);
  const toKey = candidate.objectKey || categoryKey(candidate.object);
  if (!fromKey || !toKey) return null;
  for (const existing of directEdgesFor(graph, fromKey)) {
    if (existing.toKey === toKey) continue;
    const comparable = !!shortestPath(graph, existing.toKey, toKey) || !!shortestPath(graph, toKey, existing.toKey);
    if (!comparable) return { existing };
  }
  return null;
}

export function categoryConflictMessage(candidate, conflict) {
  const subject = upperFirst(lower(candidate.subject));
  const existingLabel = lower(conflict.existing.toLabel);
  const incomingLabel = withArticle(candidate.object);
  return 'That conflicts with what I know. ' + subject + ' is already ' + existingLabel +
    ', so it cannot also be ' + incomingLabel + '.';
}

function isOwnMemberFact(fact, graph, key) {
  if (fact.subjectStyle === 'plural') return false;
  if (fact.subjectStyle === 'definite') return true;
  return graph.adj.has(key);
}

function categoryPropertyFacts(facts) {
  return (facts || []).filter(f => f && f.relation === 'category-property');
}

function findPropertyOnKey(propFacts, key, property, form) {
  const matches = propFacts.filter(f =>
    (f.subjectKey || categoryKey(f.subject)) === key &&
    lower(f.property || f.object) === property &&
    (f.form || 'can') === form);
  return matches.length ? matches[matches.length - 1] : null;
}

function findNearestAncestorProperty(graph, propFacts, startKey, property, form) {
  const seen = new Set([startKey]);
  let cur = startKey;
  while (true) {
    const direct = directEdgesFor(graph, cur);
    if (!direct.length) return null;
    const edge = direct[0];
    if (seen.has(edge.toKey)) return null;
    seen.add(edge.toKey);
    cur = edge.toKey;
    const prop = findPropertyOnKey(propFacts, cur, property, form);
    if (prop) return { prop, edges: [] };
  }
}

export function answerCategoryQuestion(facts, question) {
  if (!question) return { status: 'abstain', reason: 'not-a-category-question' };
  const categoryFacts = (facts || []).filter(f => f && (f.relation === 'category' || f.relation === 'category-property'));
  if (!categoryFacts.length) return { status: 'abstain', reason: 'no-category-facts' };
  const graph = buildCategoryGraph(categoryFacts);
  const propFacts = categoryPropertyFacts(categoryFacts);

  if (question.type === 'what-is') {
    const key = question.subjectKey;
    const direct = directEdgesFor(graph, key);
    if (!direct.length) return { status: 'abstain', reason: 'unknown-member' };
    const chainEdges = chainToRoot(graph, key);
    if (!chainEdges.length) return { status: 'abstain', reason: 'unknown-member' };
    const directLabel = lower(direct[0].toLabel);
    const chainTexts = edgeChainTexts(chainEdges);
    const first = upperFirst(lower(question.subject)) + ' is ' + directLabel + '.';
    const second = 'Direct category: ' + directLabel + '. Chain: ' + formatChain(chainTexts);
    return {
      status: 'answer', text: first + '\n' + second,
      answer: first, directCategory: directLabel, chain: chainTexts,
      chainText: formatChain(chainTexts), recordIds: [...new Set(chainEdges.map(e => e.fact.recordId).filter(Boolean))],
      inferred: true
    };
  }

  if (question.type === 'is-a') {
    const path = shortestPath(graph, question.subjectKey, question.objectKey);
    if (!path || !path.edges.length) {
      return { status: 'abstain', reason: graph.adj.has(question.subjectKey) ? 'no-category-chain' : 'unknown-member' };
    }
    const chainTexts = edgeChainTexts(path.edges);
    const answer = 'Yes, ' + lowerFirst(question.subject) + ' is ' + question.object + '.';
    return {
      status: 'answer', text: answer + '\n' + formatChain(chainTexts), answer,
      chain: chainTexts, chainText: formatChain(chainTexts), inferred: true,
      recordIds: [...new Set(path.edges.map(e => e.fact.recordId).filter(Boolean))]
    };
  }

  if (question.type === 'property') {
    const key = question.subjectKey;
    const prop = question.property;
    const form = question.form;
    const allOnKey = propFacts.filter(f =>
      (f.subjectKey || categoryKey(f.subject)) === key &&
      lower(f.property || f.object) === prop &&
      (f.form || 'can') === form);
    const ownFact = allOnKey.slice().reverse().find(f => isOwnMemberFact(f, graph, key)) || null;
    if (ownFact) {
      const ownStatement = statementForProperty(ownFact);
      const actual = polarityOf(ownFact);
      const first = (actual === question.polarity ? 'Yes' : 'No') + ', ' +
        lowerFirst(question.subject) + ' ' + predicateFor(question.subject, form, actual, prop) + '.';
      const ancestor = findNearestAncestorProperty(graph, propFacts, key, prop, form);
      const differs = !!(ancestor && polarityOf(ancestor.prop) !== actual);
      if (differs) {
        const second = upperFirst(lower(ownFact.subject)) + ' has its own fact: ' + ownStatement + '.';
        return {
          status: 'answer', override: true, memberFact: true,
          text: first + '\n' + second, answer: first, chain: [ownStatement],
          chainText: ownStatement, inferred: true,
          recordIds: [ownFact.recordId, ancestor.prop.recordId].filter(Boolean)
        };
      }
      return {
        status: 'answer', override: false, memberFact: true,
        text: first + '\n' + ownStatement, answer: first, chain: [ownStatement],
        chainText: ownStatement, inferred: true,
        recordIds: [ownFact.recordId].filter(Boolean)
      };
    }

    const edges = [];
    const seen = new Set([key]);
    let cur = key;
    while (cur) {
      const found = findPropertyOnKey(propFacts, cur, prop, form);
      if (found) {
        if (polarityOf(found) !== question.polarity) {
          return { status: 'abstain', reason: 'property-polarity-not-taught' };
        }
        const propStatement = statementForProperty(found);
        const chainTexts = edgeChainTexts(edges).concat(propStatement);
        const first = 'Yes, ' + lowerFirst(question.subject) + ' ' +
          predicateFor(question.subject, form, question.polarity, prop) + '.';
        const categoryEdges = edges.slice();
        return {
          status: 'answer', override: false,
          text: first + '\n' + formatChain(chainTexts), answer: first,
          chain: chainTexts, chainText: formatChain(chainTexts), inferred: true,
          nearestCategoryKey: cur,
          recordIds: [...new Set(categoryEdges.map(e => e.fact.recordId).concat(found.recordId).filter(Boolean))]
        };
      }
      const direct = directEdgesFor(graph, cur);
      if (!direct.length) break;
      const edge = direct[0];
      if (seen.has(edge.toKey)) break;
      seen.add(edge.toKey);
      edges.push(edge);
      cur = edge.toKey;
    }
    return { status: 'abstain', reason: 'no-safe-category-property' };
  }

  return { status: 'abstain', reason: 'unsupported-category-question' };
}

export function categoryLinkCount(facts) {
  return (facts || []).filter(f => f && f.relation === 'category').length;
}
