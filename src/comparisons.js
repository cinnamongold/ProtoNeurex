// Safe transitive comparison facts on one scale.
// A comparison fact has a subject, a direction ("more" or "less"), an object
// and one scale (for example size or mass). No numeric values and no other
// relation types are inferred.

export const COMPARATIVES = {
  bigger: { scale: 'size', direction: 'more' },
  larger: { scale: 'size', direction: 'more' },
  greater: { scale: 'size', direction: 'more' },
  smaller: { scale: 'size', direction: 'less' },
  heavier: { scale: 'mass', direction: 'more' },
  lighter: { scale: 'mass', direction: 'less' },
  'more massive': { scale: 'mass', direction: 'more' },
  'less massive': { scale: 'mass', direction: 'less' },
  taller: { scale: 'height', direction: 'more' },
  higher: { scale: 'height', direction: 'more' },
  shorter: { scale: 'height', direction: 'less', altScales: ['length'] },
  lower: { scale: 'height', direction: 'less' },
  longer: { scale: 'length', direction: 'more' },
  older: { scale: 'age', direction: 'more' },
  younger: { scale: 'age', direction: 'less' },
  faster: { scale: 'speed', direction: 'more' },
  slower: { scale: 'speed', direction: 'less' },
  stronger: { scale: 'strength', direction: 'more' },
  weaker: { scale: 'strength', direction: 'less' },
  wider: { scale: 'width', direction: 'more' },
  narrower: { scale: 'width', direction: 'less' },
  deeper: { scale: 'depth', direction: 'more' },
  shallower: { scale: 'depth', direction: 'less' }
};

const SUPERLATIVES = {
  biggest: { scale: 'size', direction: 'more' },
  largest: { scale: 'size', direction: 'more' },
  greatest: { scale: 'size', direction: 'more' },
  smallest: { scale: 'size', direction: 'less' },
  heaviest: { scale: 'mass', direction: 'more' },
  lightest: { scale: 'mass', direction: 'less' },
  tallest: { scale: 'height', direction: 'more' },
  highest: { scale: 'height', direction: 'more' },
  shortest: { scale: 'height', direction: 'less', altScales: ['length'] },
  lowest: { scale: 'height', direction: 'less' },
  longest: { scale: 'length', direction: 'more' },
  oldest: { scale: 'age', direction: 'more' },
  youngest: { scale: 'age', direction: 'less' },
  fastest: { scale: 'speed', direction: 'more' },
  slowest: { scale: 'speed', direction: 'less' },
  strongest: { scale: 'strength', direction: 'more' },
  weakest: { scale: 'strength', direction: 'less' },
  widest: { scale: 'width', direction: 'more' },
  narrowest: { scale: 'width', direction: 'less' },
  deepest: { scale: 'depth', direction: 'more' },
  shallowest: { scale: 'depth', direction: 'less' }
};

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

function nodeKey(text) {
  return lower(text).replace(/^(?:the|a|an)\s+/, '').replace(/\s+/g, ' ').trim();
}

function comparisonText(fact) {
  if (fact.comparative) {
    return lowerFirst(fact.subject) + ' is ' + fact.comparative + ' than ' + lowerFirst(fact.object);
  }
  const word = fact.direction === 'less' ? 'less than' : 'more than';
  return lowerFirst(fact.subject) + ' is ' + word + ' ' + lowerFirst(fact.object);
}

function formatChain(texts) {
  const list = texts.filter(Boolean);
  if (!list.length) return '';
  if (list.length === 1) return list[0];
  if (list.length === 2) return list[0] + ', and ' + list[1];
  return list.slice(0, -1).join(', ') + ', and ' + list[list.length - 1];
}

export function parseComparisonStatement(text) {
  const wording = surface(text);
  if (!wording || /\?\s*$/.test(String(text || '').trim())) return null;
  const weigh = /^(.+?)\s+weighs?\s+(more|less)\s+than\s+(.+)$/i.exec(wording);
  if (weigh) {
    const subject = surface(weigh[1]);
    const object = surface(weigh[3]);
    const more = weigh[2].toLowerCase() === 'more';
    if (subject && object) {
      return {
        subject,
        relation: 'comparison',
        direction: more ? 'more' : 'less',
        object,
        scale: 'mass',
        altScales: [],
        comparative: more ? 'heavier' : 'lighter',
        wording,
        kind: 'statement',
        subjectKey: nodeKey(subject)
      };
    }
  }
  const m = /^(.+?)\s+(?:is|are)\s+(?:the\s+)?(.+?)\s+than\s+(.+)$/i.exec(wording);
  if (!m) return null;
  const comparative = lower(m[2]);
  const info = COMPARATIVES[comparative];
  if (!info) return null;
  const subject = surface(m[1]);
  const object = surface(m[3]);
  if (!subject || !object) return null;
  return {
    subject,
    relation: 'comparison',
    direction: info.direction,
    object,
    scale: info.scale,
    ...(info.altScales ? { altScales: info.altScales.slice() } : {}),
    comparative,
    wording,
    kind: 'statement',
    subjectKey: nodeKey(subject)
  };
}

export function parseComparisonQuestion(text) {
  const raw = surface(text);
  if (!raw || !/\?\s*$/.test(String(text || '').trim())) return null;
  const core = raw.replace(/^(?:please\s+)?(?:(?:can|could|would|will)\s+you\s+(?:tell\s+me|say)|do\s+you\s+know|tell\s+me)\s+/i, '').trim();
  let m;
  // Natural two-way comparison question: which item is heavier, X or Y.
  if ((m = /^(?:which|what)(?:\s+(?:one|thing|object|item))?\s+is\s+(?:the\s+)?([a-z]+),?\s+(.+?)\s+or\s+(.+?)\?*$/i.exec(core))) {
    const comparative = lower(m[1]);
    const info = COMPARATIVES[comparative];
    if (info) {
      const subject = surface(m[2]);
      const object = surface(m[3]);
      if (subject && object) {
        return {
          type: 'binary',
          subject,
          comparative,
          object,
          scale: info.scale,
          scales: [info.scale, ...(info.altScales || [])],
          direction: info.direction,
          wording: raw
        };
      }
    }
  }
  if ((m = /^(?:which|what)(?:\s+(?:one|thing|object|item))?\s+is\s+(?:the\s+)?([a-z]+)(?:\s+(?:of|among|between))?\s+(.+?)\?*$/i.exec(core))) {
    const superlative = lower(m[1]);
    const info = SUPERLATIVES[superlative];
    if (!info) return null;
    const candidates = m[2].split(/\s*(?:,|\band\b|\bor\b)\s*/i).map(surface).filter(Boolean);
    if (candidates.length < 2) return null;
    return {
      type: 'superlative',
      superlative,
      scale: info.scale,
      scales: [info.scale, ...(info.altScales || [])],
      direction: info.direction,
      candidates,
      wording: raw
    };
  }
  if ((m = /^(?:is|are)\s+(.+?)\s+than\s+(.+?)\?*$/i.exec(core))) {
    const left = surface(m[1]);
    const object = surface(m[2]);
    const leftLower = left.toLowerCase();
    const comparative = Object.keys(COMPARATIVES).sort((a, b) => b.length - a.length)
      .find(word => leftLower.endsWith(' ' + word));
    if (!comparative) return null;
    const info = COMPARATIVES[comparative];
    const subject = surface(left.slice(0, left.length - comparative.length - 1));
    if (!subject || !object) return null;
    return {
      type: 'binary',
      subject,
      comparative,
      object,
      scale: info.scale,
      scales: [info.scale, ...(info.altScales || [])],
      direction: info.direction,
      wording: raw
    };
  }
  return null;
}

function compatibleScales(fact) {
  if (!fact || fact.relation !== 'comparison' || !fact.scale) return [];
  return [fact.scale, ...(Array.isArray(fact.altScales) ? fact.altScales : [])];
}

function graphForScale(facts, scale) {
  const edges = [];
  const nodes = new Map();
  const outgoing = new Map();
  const undirected = new Map();
  const addNode = (key, label) => {
    if (!nodes.has(key)) nodes.set(key, label);
  };
  const addUndirected = (a, b) => {
    if (!undirected.has(a)) undirected.set(a, new Set());
    if (!undirected.has(b)) undirected.set(b, new Set());
    undirected.get(a).add(b);
    undirected.get(b).add(a);
  };
  for (const fact of facts || []) {
    if (!compatibleScales(fact).includes(scale)) continue;
    const more = fact.direction === 'more';
    const fromKey = nodeKey(more ? fact.subject : fact.object);
    const toKey = nodeKey(more ? fact.object : fact.subject);
    if (!fromKey || !toKey || fromKey === toKey) continue;
    addNode(fromKey, more ? fact.subject : fact.object);
    addNode(toKey, more ? fact.object : fact.subject);
    const edge = { fromKey, toKey, fact, text: comparisonText(fact) };
    edges.push(edge);
    if (!outgoing.has(fromKey)) outgoing.set(fromKey, []);
    outgoing.get(fromKey).push(edge);
    addUndirected(fromKey, toKey);
  }
  return { scale, edges, nodes, outgoing, undirected };
}

function findPathInGraph(graph, fromKey, toKey, maxDepth = 16) {
  if (!fromKey || !toKey) return null;
  if (fromKey === toKey) return { edges: [] };
  if (!graph.nodes.has(fromKey) || !graph.nodes.has(toKey)) return null;
  const queue = [{ key: fromKey, edges: [] }];
  const seen = new Set([fromKey]);
  while (queue.length) {
    const cur = queue.shift();
    if (cur.edges.length >= maxDepth) continue;
    for (const edge of graph.outgoing.get(cur.key) || []) {
      if (seen.has(edge.toKey)) continue;
      const edges = [...cur.edges, edge];
      if (edge.toKey === toKey) return { edges };
      seen.add(edge.toKey);
      queue.push({ key: edge.toKey, edges });
    }
  }
  return null;
}

function pathTexts(edges) {
  return edges.map(e => e.text);
}

function collectChainTexts(paths) {
  const out = [];
  const seen = new Set();
  for (const path of paths) {
    if (!path || !path.edges) continue;
    for (const edge of path.edges) {
      const key = edge.fact.recordId ? String(edge.fact.recordId) : edge.text;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(edge.text);
    }
  }
  return out;
}

function connectedCandidates(graph, keys) {
  if (!keys.length) return false;
  const start = keys[0];
  if (!graph.nodes.has(start)) return false;
  for (const key of keys) if (!graph.nodes.has(key)) return false;
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift();
    for (const next of graph.undirected.get(cur) || []) {
      if (seen.has(next) || !(graph.nodes.has(next))) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return keys.every(key => seen.has(key));
}

export function comparisonCycle(facts, candidate) {
  if (!candidate || candidate.relation !== 'comparison') return null;
  const more = candidate.direction === 'more';
  const fromKey = nodeKey(more ? candidate.subject : candidate.object);
  const toKey = nodeKey(more ? candidate.object : candidate.subject);
  if (!fromKey || !toKey) return null;
  if (fromKey === toKey) return { self: true, path: [] };
  for (const scale of compatibleScales(candidate)) {
    const graph = graphForScale(facts, scale);
    const path = findPathInGraph(graph, toKey, fromKey);
    if (path && path.edges.length) return { self: false, scale, path: path.edges };
  }
  return null;
}

export function comparisonCycleMessage(candidate, cycle) {
  const subject = lowerFirst(candidate.subject);
  const object = lowerFirst(candidate.object);
  const assertion = subject + ' is ' + candidate.comparative + ' than ' + object;
  if (cycle.self) return assertion + '.';
  const chain = cycle.path.map(e => e.text).join('\n');
  return chain + '\n' + assertion + '.';
}

function scaleForCandidates(question, facts) {
  const factsComparable = (facts || []).filter(f => f && f.relation === 'comparison');
  for (const scale of question.scales || [question.scale]) {
    const graph = graphForScale(factsComparable, scale);
    const keys = question.candidates.map(nodeKey);
    if (!connectedCandidates(graph, keys)) continue;
    return { scale, graph, keys };
  }
  return null;
}

export function answerComparisonQuestion(facts, question) {
  if (!question) return { status: 'abstain', reason: 'not-a-comparison-question' };
  const comparisonFacts = (facts || []).filter(f => f && f.relation === 'comparison');
  if (!comparisonFacts.length) return { status: 'abstain', reason: 'no-comparison-facts' };

  if (question.type === 'binary') {
    const subjectKey = nodeKey(question.subject);
    const objectKey = nodeKey(question.object);
    const infoDirection = question.direction;
    const forwardFrom = infoDirection === 'more' ? subjectKey : objectKey;
    const forwardTo = infoDirection === 'more' ? objectKey : subjectKey;
    for (const scale of question.scales || [question.scale]) {
      const graph = graphForScale(comparisonFacts, scale);
      const forward = findPathInGraph(graph, forwardFrom, forwardTo);
      if (forward && forward.edges.length) {
        const chainTexts = pathTexts(forward.edges);
        const comp = String(forward.edges[0].fact.comparative || question.comparative || '').trim();
        const leftLabel = graph.nodes.get(forwardFrom) || question.subject;
        const rightLabel = graph.nodes.get(forwardTo) || question.object;
        const answer = lowerFirst(leftLabel) + ' is ' + comp + ' than ' + lowerFirst(rightLabel);
        return {
          status: 'answer', text: answer, answer, positive: true,
          chain: chainTexts, chainText: formatChain(chainTexts), scale, inferred: true,
          recordIds: [...new Set(forward.edges.map(e => e.fact.recordId).filter(Boolean))]
        };
      }
      const reverse = findPathInGraph(graph, forwardTo, forwardFrom);
      if (reverse && reverse.edges.length) {
        const chainTexts = pathTexts(reverse.edges);
        const comp = String(reverse.edges[0].fact.comparative || question.comparative || '').trim();
        const leftLabel = graph.nodes.get(forwardTo) || question.object;
        const rightLabel = graph.nodes.get(forwardFrom) || question.subject;
        const answer = lowerFirst(leftLabel) + ' is ' + comp + ' than ' + lowerFirst(rightLabel);
        return {
          status: 'answer', text: answer, answer,
          chain: chainTexts, chainText: formatChain(chainTexts), scale, inferred: true, negative: true,
          recordIds: [...new Set(reverse.edges.map(e => e.fact.recordId).filter(Boolean))]
        };
      }
    }
    return { status: 'abstain', reason: 'no-safe-comparison-chain' };
  }

  if (question.type === 'superlative') {
    const found = scaleForCandidates(question, comparisonFacts);
    if (!found) return { status: 'abstain', reason: 'candidates-not-all-known-on-one-scale' };
    const { scale, graph, keys } = found;
    const labels = keys.map(key => graph.nodes.get(key) || key);
    const pathBetween = (a, b) => findPathInGraph(graph, a, b);
    let bestKeys;
    if (question.direction === 'more') {
      bestKeys = keys.filter((key, i) => !keys.some((other, j) => j !== i && pathBetween(other, key)));
    } else {
      bestKeys = keys.filter((key, i) => !keys.some((other, j) => j !== i && pathBetween(key, other)));
    }
    const bestLabels = bestKeys.map(key => graph.nodes.get(key) || key);
    if (bestKeys.length === 1) {
      const winnerKey = bestKeys[0];
      const winnerLabel = graph.nodes.get(winnerKey) || winnerKey;
      const paths = [];
      for (const key of keys) {
        if (key === winnerKey) continue;
        const p = question.direction === 'more' ? pathBetween(winnerKey, key) : pathBetween(key, winnerKey);
        if (!p) return { status: 'abstain', reason: 'candidates-not-fully-compared' };
        paths.push(p);
      }
      const chainTexts = collectChainTexts(paths);
      const answer = chainTexts.length ? chainTexts.join('\n') : lowerFirst(winnerLabel);
      const recordIds = [...new Set(paths.flatMap(p => p.edges.map(e => e.fact.recordId)).filter(Boolean))];
      return {
        status: 'answer', text: answer, answer, superlative: question.superlative,
        chain: chainTexts, chainText: formatChain(chainTexts), scale, inferred: true,
        winner: winnerLabel, recordIds
      };
    }
    if (bestKeys.length > 1) {
      const bestSet = new Set(bestKeys);
      const paths = [];
      for (const bestKey of bestKeys) {
        for (const key of keys) {
          if (bestSet.has(key)) continue;
          const p = question.direction === 'more' ? pathBetween(bestKey, key) : pathBetween(key, bestKey);
          if (!p) return { status: 'abstain', reason: 'candidates-not-fully-compared' };
          paths.push(p);
        }
      }
      const chainTexts = collectChainTexts(paths);
      const answer = chainTexts.length ? chainTexts.join('\n') : bestLabels.map(lowerFirst).join('\n');
      const recordIds = [...new Set(paths.flatMap(p => p.edges.map(e => e.fact.recordId)).filter(Boolean))];
      return {
        status: 'tie', text: answer, answer, chain: chainTexts, chainText: formatChain(chainTexts),
        scale, inferred: true, tie: true, tied: bestLabels, recordIds
      };
    }
    return { status: 'abstain', reason: 'no-safe-superlative-winner' };
  }
  return { status: 'abstain', reason: 'unsupported-comparison-question' };
}

export function comparisonChainCount(facts) {
  const comparisonFacts = (facts || []).filter(f => f && f.relation === 'comparison');
  const scales = [...new Set(comparisonFacts.map(f => f.scale).filter(Boolean))];
  let count = 0;
  for (const scale of scales) {
    const graph = graphForScale(comparisonFacts, scale);
    const keys = [...graph.nodes.keys()];
    for (const from of keys) {
      for (const to of keys) {
        if (from === to) continue;
        const path = findPathInGraph(graph, from, to);
        if (path && path.edges.length >= 1) count++;
      }
    }
  }
  return count;
}
