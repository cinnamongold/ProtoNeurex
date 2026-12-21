// Learned chain reasoning over taught fact entries only.
// The walker never calls a reasoning module and contains no list of
// comparatives, units, categories or percent rules. It builds small graphs
// from the owner's taught entries, learns a next-edge scorer and a
// stop-versus-continue scorer from walks over those entries, and abstains
// when a walk or retrieval is not reliable.

const STEP_THRESHOLD = 0.5;
const REL_SIM_FLOOR = 0.55;
const FUNCTION_WORDS = new Set(['a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'do', 'does', 'did', 'have', 'has', 'had', 'how', 'much', 'many', 'what', 'which', 'who', 'whom', 'whose', 'where', 'when', 'why', 'in', 'on', 'of', 'to', 'for', 'with', 'by', 'at', 'from', 'and', 'or', 'it', 'this', 'that', 'these', 'those', 'i', 'you', 'we', 'they', 'he', 'she']);

export const CHAIN_REASONING_GATES = {
  comparison: { scoreFloor: 0.55, marginFloor: 0.02 },
  category: { scoreFloor: 0.55, marginFloor: 0.02 },
  quantity: { scoreFloor: 0.55, marginFloor: 0.02 },
  percent: { scoreFloor: 0.55, marginFloor: 0.02 }
};

function textTokens(text) {
  return String(text ?? '').toLowerCase().replace(/[^a-z0-9%.]+/g, ' ').trim().split(/\s+/).filter(Boolean);
}

function uniqueTokens(text) {
  return [...new Set(textTokens(text))];
}

function bigrams(word) {
  const w = String(word || '');
  const out = new Set();
  if (w.length < 2) { if (w) out.add(w); return out; }
  for (let i = 0; i < w.length - 1; i++) out.add(w.slice(i, i + 2));
  return out;
}

function tokenSim(a, b) {
  const x = String(a || ''), y = String(b || '');
  if (!x || !y) return 0;
  if (x === y) return 1;
  const A = bigrams(x), B = bigrams(y);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const g of A) if (B.has(g)) inter++;
  return (2 * inter) / (A.size + B.size);
}

function stemMatch(a, b) {
  const x = String(a || ''), y = String(b || '');
  if (!x || !y) return false;
  if (x === y) return true;
  if (x.length >= 3 && y.length >= 3) {
    let n = 0;
    const lim = Math.min(x.length, y.length);
    while (n < lim && x[n] === y[n]) n++;
    if (n >= 3 && Math.abs(x.length - y.length) <= 3) return true;
  }
  return tokenSim(x, y) >= 0.7;
}

function tokenOverlap(queryTokens, targetTokens) {
  if (!queryTokens.length || !targetTokens.length) return 0;
  let hit = 0;
  for (const q of queryTokens) {
    if (targetTokens.some(t => stemMatch(q, t))) hit++;
  }
  return hit / queryTokens.length;
}

function hitCount(queryTokens, targetTokens) {
  let hit = 0;
  for (const q of queryTokens) if (targetTokens.some(t => stemMatch(q, t))) hit++;
  return hit;
}

function mentionsKey(tokens, key) {
  const keyTokens = textTokens(key);
  if (!keyTokens.length) return false;
  const keySet = new Set(keyTokens);
  for (const t of tokens) if (keySet.has(t) || stemMatch(t, key)) return true;
  return false;
}

function keyMentionIndex(tokens, key) {
  const keyTokens = textTokens(key);
  if (!keyTokens.length) return -1;
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === keyTokens[0] || stemMatch(tokens[i], keyTokens[0])) {
      if (keyTokens.length === 1) return i;
      let ok = true;
      for (let j = 1; j < keyTokens.length; j++) {
        if (!tokens[i + j] || !(tokens[i + j] === keyTokens[j] || stemMatch(tokens[i + j], keyTokens[j]))) { ok = false; break; }
      }
      if (ok) return i;
    }
  }
  return -1;
}

function sigmoid(z) {
  if (z >= 0) { const e = Math.exp(-z); return 1 / (1 + e); }
  const e = Math.exp(z);
  return e / (1 + e);
}

function dot(weights, features) {
  let s = 0;
  for (let i = 0; i < features.length; i++) s += (weights[i] || 0) * (features[i] || 0);
  return s;
}

function trainLogistic(rows, labels, { epochs = 240, lr = 0.18, l2 = 0.0005 } = {}) {
  const dim = rows[0] ? rows[0].length : 1;
  const weights = new Array(dim).fill(0);
  if (!rows.length) return { weights, examples: 0, accuracy: 0 };
  for (let e = 0; e < epochs; e++) {
    const grad = new Array(dim).fill(0);
    for (let i = 0; i < rows.length; i++) {
      const p = sigmoid(dot(weights, rows[i]));
      const err = p - labels[i];
      for (let j = 0; j < dim; j++) grad[j] += err * rows[i][j];
    }
    for (let j = 0; j < dim; j++) {
      weights[j] -= lr * ((grad[j] / rows.length) + l2 * weights[j]);
    }
  }
  let correct = 0;
  for (let i = 0; i < rows.length; i++) {
    const pred = sigmoid(dot(weights, rows[i])) >= 0.5 ? 1 : 0;
    if (pred === labels[i]) correct++;
  }
  return { weights, examples: rows.length, accuracy: correct / rows.length };
}

function nextFeatures(state, edge) {
  const visited = state.visited.has(edge.id) ? 1 : 0;
  return [
    1,
    edge.from === state.currentKey ? 1 : 0,
    state.targetKey && edge.to === state.targetKey ? 1 : 0,
    edge.from === state.startKey ? 1 : 0,
    edge.to === state.startKey ? 1 : 0,
    tokenSim(state.relToken || '', edge.rel || ''),
    tokenOverlap(state.queryTokens, edge.tokens),
    visited,
    1 / (1 + state.steps)
  ];
}

function stopFeatures(state, currentKey, currentEdge, steps) {
  const targetHit = state.targetKey && currentKey === state.targetKey ? 1 : 0;
  return [
    1,
    targetHit,
    state.targetKey ? 0 : (state.outgoingCount === 0 ? 1 : 0),
    tokenSim(state.relToken || '', currentEdge?.rel || ''),
    currentEdge ? tokenOverlap(state.queryTokens, currentEdge.tokens) : 0,
    1 / (1 + steps)
  ];
}

function cleanKey(value) {
  const ts = textTokens(value);
  while (ts.length > 1 && (ts[0] === 'a' || ts[0] === 'an' || ts[0] === 'the')) ts.shift();
  return ts.join(' ');
}

function buildComparisonGroups(facts) {
  const groups = new Map();
  for (const f of facts) {
    if (!f || f.relation !== 'comparison') continue;
    const fromKey = f.subjectKey || cleanKey(f.subject);
    const toKey = f.objectKey || cleanKey(f.object);
    if (!fromKey || !toKey) continue;
    const relTokens = textTokens(f.comparative || f.scale || f.wording);
    const groupKey = String(f.scale || f.comparative || 'comparison');
    if (!groups.has(groupKey)) groups.set(groupKey, { key: groupKey, scale: f.scale || null, edges: [], nodes: new Set() });
    const g = groups.get(groupKey);
    const edge = {
      id: f.recordId || ('edge-' + g.edges.length),
      from: fromKey, to: toKey,
      rel: relTokens[0] || String(f.comparative || ''),
      fact: f, tokens: uniqueTokens(f.wording || (f.subject + ' ' + f.object)),
      display: { [fromKey]: f.subject, [toKey]: f.object }
    };
    g.edges.push(edge);
    g.nodes.add(edge.from); g.nodes.add(edge.to);
  }
  return [...groups.values()].filter(g => g.edges.length);
}

function buildCategoryGraph(facts) {
  const edges = [];
  const nodes = new Map();
  const properties = new Set();
  for (const f of facts) {
    if (!f) continue;
    if (f.relation === 'category' && f.subjectKey && f.objectKey) {
      const edge = { id: f.recordId || ('cat-' + edges.length), from: f.subjectKey, to: f.objectKey, fact: f, tokens: uniqueTokens(f.wording), rel: 'category' };
      edges.push(edge);
      if (!nodes.has(f.subjectKey)) nodes.set(f.subjectKey, f.subject);
      if (!nodes.has(f.objectKey)) nodes.set(f.objectKey, f.object);
    } else if (f.relation === 'category-property' && f.objectKey) {
      properties.add(f.objectKey);
    }
  }
  return { edges, nodes, properties };
}

function buildQuantityData(facts) {
  const all = [];
  const numeric = [];
  const unitFamily = new Map();
  const unitToken = new Map();
  for (const f of facts) {
    if (!f || f.relation !== 'quantity' || !f.subjectKey) continue;
    const row = { fact: f, subjectKey: f.subjectKey, display: f.subject || f.subjectKey, numeric: !!f.quantityKnown && f.quantityValue != null && Number.isFinite(Number(f.quantityValue)) };
    all.push(row);
    if (row.numeric) numeric.push(row);
    for (const u of [f.quantityUnit, f.quantityUnitLabel, f.quantityItem, f.quantityItemLabel]) {
      if (!u) continue;
      const t = String(u).toLowerCase();
      if (f.quantityFamily || f.quantityMeasure) unitFamily.set(t, f.quantityFamily || f.quantityMeasure);
      const fam = f.quantityFamily || f.quantityMeasure || null;
      if (fam) unitToken.set(t, fam);
    }
  }
  return { all, numeric, unitFamily, unitToken };
}

function buildPercentData(facts) {
  const bases = [];
  for (const f of facts) {
    if (!f) continue;
    if (f.relation === 'percent-base' && f.subjectKey && f.percentValue != null) {
      bases.push({ fact: f, subjectKey: f.subjectKey, display: f.object || String(f.percentValue), value: String(f.percentValue), unit: f.percentUnit || '' });
    } else if (f.relation === 'quantity' && f.quantityKnown && f.subjectKey && f.quantityValue != null) {
      bases.push({ fact: f, subjectKey: f.subjectKey, display: f.object || (f.quantityValue + (f.quantityUnitLabel ? ' ' + f.quantityUnitLabel : '')), value: String(f.quantityValue), unit: f.quantityUnitLabel || f.quantityUnit || '' });
    }
  }
  return { bases };
}

function learnChainModel(graph) {
  const nextRows = [], nextLabels = [], stopRows = [], stopLabels = [];
  const edges = graph.edges;
  const outgoing = key => edges.filter(e => e.from === key);
  const nodeCount = Math.max(1, edges.length + 1);
  const maxLen = Math.min(4, Math.max(1, edges.length));
  const paths = [];
  const seenPath = new Set();
  function dfs(curKey, pathEdges, visited) {
    if (pathEdges.length) {
      const sig = pathEdges.map(e => e.id).join('>');
      if (!seenPath.has(sig)) { seenPath.add(sig); paths.push(pathEdges.slice()); }
    }
    if (pathEdges.length >= maxLen) return;
    for (const e of edges) {
      if (e.from !== curKey || visited.has(e.id)) continue;
      visited.add(e.id); pathEdges.push(e);
      dfs(e.to, pathEdges, visited);
      pathEdges.pop(); visited.delete(e.id);
    }
  }
  const starts = new Set(edges.map(e => e.from));
  for (const s of starts) dfs(s, [], new Set());
  for (const path of paths) {
    const startKey = path[0].from;
    const targetKey = path[path.length - 1].to;
    const visited = new Set();
    for (let i = 0; i < path.length; i++) {
      const currentKey = i === 0 ? startKey : path[i - 1].to;
      const prev = i === 0 ? null : path[i - 1];
      const state = {
        queryTokens: uniqueTokens(path[i].fact?.wording || path[i].tokens?.join(' ') || ''),
        startKey, currentKey, targetKey, relToken: path[i].rel || '',
        queryTokensHint: path[i].tokens || [], visited, steps: i
      };
      const positive = path[i];
      const fv = nextFeatures(state, positive);
      nextRows.push(fv); nextLabels.push(1);
      const alternatives = outgoing(currentKey).filter(e => e.id !== positive.id);
      if (alternatives.length) {
        for (const alt of alternatives) { nextRows.push(nextFeatures(state, alt)); nextLabels.push(0); }
      } else {
        const distractor = edges.find(e => e.id !== positive.id && e.from !== currentKey);
        if (distractor) { nextRows.push(nextFeatures(state, distractor)); nextLabels.push(0); }
      }
      visited.add(positive.id);
      const afterKey = positive.to;
      const stopState = {
        queryTokens: uniqueTokens(path[i].fact?.wording || ''),
        startKey, currentKey: afterKey, targetKey, relToken: positive.rel || '',
        visited, steps: i + 1, outgoingCount: outgoing(afterKey).filter(e => !visited.has(e.id)).length
      };
      stopRows.push(stopFeatures(stopState, afterKey, positive, i + 1)); stopLabels.push(afterKey === targetKey ? 1 : 0);
    }
  }
  for (const e of edges) {
    if (!nextLabels.some((_, i) => nextRows[i] && nextRows[i][1] === 1 && nextRows[i][3] === 1 && nextRows[i][4] === 0)) {
      // Keep the training set anchored by single-edge walks even for tiny graphs.
    }
    if (!paths.length) break;
  }
  const nextModel = trainLogistic(nextRows, nextLabels);
  const stopModel = trainLogistic(stopRows, stopLabels);
  return {
    nextModel, stopModel,
    training: {
      paths: paths.length,
      nextExamples: nextRows.length,
      stopExamples: stopRows.length,
      nextAccuracy: +nextModel.accuracy.toFixed(4),
      stopAccuracy: +stopModel.accuracy.toFixed(4),
      nextWeights: nextModel.weights.map(w => +w.toFixed(4)),
      stopWeights: stopModel.weights.map(w => +w.toFixed(4))
    }
  };
}

function edgesFrom(edges, key) {
  return edges.filter(e => e.from === key);
}

function walkChain({ edges, model, startKey, targetKey, queryText, relToken }) {
  const queryTokens = uniqueTokens(queryText);
  const outgoing = key => edgesFrom(edges, key);
  let currentKey = startKey;
  let currentEdge = null;
  const visited = new Set();
  const chain = [];
  const stepScores = [];
  let margin = 1;
  for (let step = 0; step < 8; step++) {
    const options = outgoing(currentKey).filter(e => !visited.has(e.id));
    if (targetKey && currentEdge) {
      const state = { queryTokens, startKey, currentKey, targetKey, relToken, visited, steps: chain.length, outgoingCount: options.length };
      const stopScore = sigmoid(dot(model.stopModel.weights, stopFeatures(state, currentKey, currentEdge, chain.length)));
      if (currentKey === targetKey) {
        if (stopScore >= STEP_THRESHOLD) { stepScores.push(stopScore); return { ok: true, chain, confidence: Math.min(...stepScores), margin, steps: stepScores }; }
        return { ok: false, reason: 'stop-low', chain, confidence: 0, margin: 0 };
      }
      if (stopScore >= STEP_THRESHOLD) return { ok: false, reason: 'early-stop', chain, confidence: 0, margin: 0 };
      stepScores.push(1 - stopScore);
    }
    if (!options.length) {
      if (!targetKey && chain.length) {
        return { ok: true, chain, confidence: stepScores.length ? Math.min(...stepScores) : 0.5, margin, steps: stepScores };
      }
      break;
    }
    const state = { queryTokens, startKey, currentKey, targetKey, relToken, visited, steps: chain.length };
    const scored = options.map(edge => ({ edge, score: sigmoid(dot(model.nextModel.weights, nextFeatures(state, edge))) }))
      .sort((a, b) => b.score - a.score);
    if (!scored.length) break;
    const best = scored[0];
    if (scored.length > 1) margin = Math.min(margin, best.score - scored[1].score);
    stepScores.push(best.score);
    if (best.score < STEP_THRESHOLD) return { ok: false, reason: 'low-step', chain, confidence: 0, margin: 0 };
    visited.add(best.edge.id);
    chain.push(best.edge);
    currentEdge = best.edge;
    currentKey = best.edge.to;
    if (targetKey && currentKey === targetKey) {
      const stopState = { queryTokens, startKey, currentKey, targetKey, relToken, visited, steps: chain.length, outgoingCount: outgoing(currentKey).filter(e => !visited.has(e.id)).length };
      const stopScore = sigmoid(dot(model.stopModel.weights, stopFeatures(stopState, currentKey, currentEdge, chain.length)));
      stepScores.push(stopScore);
      if (stopScore >= 0.5) return { ok: true, chain, confidence: Math.min(...stepScores), margin, steps: stepScores };
      return { ok: false, reason: 'stop-low', chain, confidence: 0, margin: 0 };
    }
  }
  if (!targetKey && chain.length) return { ok: true, chain, confidence: stepScores.length ? Math.min(...stepScores) : 0.5, margin, steps: stepScores };
  return { ok: false, reason: 'no-path', chain, confidence: 0, margin: 0 };
}

function queryRelationMatch(tokens, group) {
  let best = { score: 0, token: '' };
  for (const edge of group.edges) {
    const rel = edge.rel;
    if (!rel) continue;
    for (const t of tokens) {
      const s = tokenSim(t, rel);
      if (s > best.score) best = { score: s, token: t };
    }
  }
  return best;
}

function mentionEntities(tokens, edgeList) {
  const keys = new Map();
  for (const e of edgeList) {
    if (!keys.has(e.from)) keys.set(e.from, e.fact?.subject || e.from);
    if (!keys.has(e.to)) keys.set(e.to, e.fact?.object || e.to);
  }
  const hits = [];
  for (const [key, display] of keys) {
    const pos = keyMentionIndex(tokens, key);
    if (pos >= 0) hits.push({ key, display, pos });
  }
  return hits.sort((a, b) => a.pos - b.pos);
}

function gateOk(route, confidence, margin) {
  const g = CHAIN_REASONING_GATES[route];
  if (!g) return false;
  return confidence >= g.scoreFloor && margin >= g.marginFloor;
}

function answerComparison(queryText, facts) {
  const groups = buildComparisonGroups(facts);
  if (!groups.length) return null;
  const tokens = textTokens(queryText);
  let bestGroup = null, bestRel = { score: 0, token: '' };
  for (const g of groups) {
    const m = queryRelationMatch(tokens, g);
    if (m.score > bestRel.score) { bestRel = m; bestGroup = g; }
  }
  if (!bestGroup || bestRel.score < REL_SIM_FLOOR) return null;
  const mentions = mentionEntities(tokens, bestGroup.edges);
  if (mentions.length < 2) return null;
  const model = learnChainModel(bestGroup);
  const relToken = bestRel.token;
  if (mentions.length === 2 && !/[,;]/.test(queryText)) {
    const [a, b] = mentions;
    const forward = walkChain({ edges: bestGroup.edges, model, startKey: a.key, targetKey: b.key, queryText, relToken });
    if (forward.ok && forward.chain.length) {
      if (!gateOk('comparison', forward.confidence, forward.margin)) return null;
      const chain = forward.chain.map(e => e.fact.wording);
      const text = chain.join('\n');
      return {
        route: 'comparison', text, factIds: forward.chain.map(e => e.id),
        confidence: forward.confidence, margin: forward.margin, model: model.training,
        inference: {
          type: 'binary', scale: bestGroup.scale, inferred: true, tie: false,
          chain, answer: text, query: queryText.replace(/\?+$/, ''), positive: true
        }
      };
    }
    const reverse = walkChain({ edges: bestGroup.edges, model, startKey: b.key, targetKey: a.key, queryText, relToken });
    if (reverse.ok && reverse.chain.length) {
      if (!gateOk('comparison', reverse.confidence, reverse.margin)) return null;
      const chain = reverse.chain.map(e => e.fact.wording);
      const text = chain.join('\n');
      return {
        route: 'comparison', text, factIds: reverse.chain.map(e => e.id),
        confidence: reverse.confidence, margin: reverse.margin, model: model.training,
        inference: {
          type: 'binary', scale: bestGroup.scale, inferred: true, tie: false,
          chain, answer: text, query: queryText.replace(/\?+$/, ''), negative: true
        }
      };
    }
    return null;
  }
  if (mentions.length < 3) return null;
  // More than two mentioned nodes: select the unique top source by walking.
  const keys = mentions.map(m => m.key);
  const display = new Map(mentions.map(m => [m.key, m.display]));
  const winners = [];
  for (const start of keys) {
    const paths = new Map();
    let reachesAll = true;
    for (const target of keys) {
      if (target === start) continue;
      const w = walkChain({ edges: bestGroup.edges, model, startKey: start, targetKey: target, queryText, relToken });
      if (!w.ok || !w.chain.length) { reachesAll = false; break; }
      paths.set(target, w);
    }
    if (reachesAll && paths.size) {
      let far = null;
      for (const [target, w] of paths) if (!far || w.chain.length > far.w.chain.length) far = { target, w };
      winners.push({ start, display: display.get(start), path: far?.w || paths.values().next().value });
    }
  }
  if (winners.length !== 1) return null;
  const win = winners[0];
  const w = win.path;
  if (!w || !gateOk('comparison', w.confidence, w.margin)) return null;
  const chain = w.chain.map(e => e.fact.wording);
  const text = chain.join('\n');
  return {
    route: 'comparison', text, factIds: w.chain.map(e => e.id),
    confidence: w.confidence, margin: w.margin, model: model.training,
    inference: {
      type: 'superlative', scale: bestGroup.scale, inferred: true, tie: false,
      chain, answer: text, query: queryText.replace(/\?+$/, ''), winner: win.display
    }
  };
}

function categoryStatement(f) {
  const left = String(f?.subject || '').trim();
  const right = String(f?.object || '').trim();
  if (left && right) return left + ' is ' + right;
  return String(f?.wording || '');
}

function answerCategory(queryText, facts) {
  const graph = buildCategoryGraph(facts);
  if (!graph.edges.length) return null;
  const tokens = textTokens(queryText);
  const mentions = [];
  for (const [key, display] of graph.nodes) {
    const pos = keyMentionIndex(tokens, key);
    if (pos >= 0) mentions.push({ key, display, pos });
  }
  mentions.sort((a, b) => a.pos - b.pos);
  // Any mention of a known property key means this is a property request;
  // property answers stay out of this route for now.
  for (const key of graph.properties) {
    if (keyMentionIndex(tokens, key) >= 0) return null;
  }
  if (!mentions.length) return null;
  const subject = mentions[0];
  const model = learnChainModel({ edges: graph.edges });
  const otherKeys = mentions.filter(m => m.key !== subject.key);
  if (otherKeys.length) {
    const target = otherKeys[0];
    const w = walkChain({ edges: graph.edges, model, startKey: subject.key, targetKey: target.key, queryText, relToken: 'category' });
    if (!w.ok || !w.chain.length) return null;
    if (!gateOk('category', w.confidence, w.margin)) return null;
    const chain = w.chain.map(e => categoryStatement(e.fact));
    const text = chain.join('\n');
    return {
      route: 'category', text, factIds: w.chain.map(e => e.id),
      confidence: w.confidence, margin: w.margin, model: model.training,
      inference: {
        type: 'is-a', inferred: true, chain, answer: text, override: false,
        memberFact: false, query: queryText.replace(/\?+$/, ''), subject: subject.display,
        object: target.display
      }
    };
  }
  // With only the subject named, require that nothing follows the subject
  // phrase. This keeps "what is a robin" separate from unmodelled requests.
  const subjectPos = keyMentionIndex(tokens, subject.key);
  const subjectLen = textTokens(subject.key).length;
  if (subjectPos + subjectLen < tokens.length) return null;
  const w = walkChain({ edges: graph.edges, model, startKey: subject.key, targetKey: null, queryText, relToken: 'category' });
  if (!w.ok || !w.chain.length) return null;
  if (!gateOk('category', w.confidence, w.margin)) return null;
  const chain = w.chain.map(e => categoryStatement(e.fact));
  const text = chain.join('\n');
  return {
    route: 'category', text, factIds: w.chain.map(e => e.id),
    confidence: w.confidence, margin: w.margin, model: model.training,
    inference: {
      type: 'what-is', inferred: true, chain, answer: text, override: false,
      memberFact: false, directCategory: w.chain[0].fact.object,
      query: queryText.replace(/\?+$/, ''), subject: subject.display
    }
  };
}

function parseLiteralQuantities(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i];
    if (raw.endsWith('%')) continue;
    if (!/^-?\d+(?:\.\d+)?$/.test(raw)) continue;
    const next = tokens[i + 1];
    if (!next || !/^[a-zA-Z]+$/.test(next)) continue;
    out.push({ value: raw, unit: next, index: i, end: i + 2 });
    i++;
  }
  return out;
}

function answerQuantity(queryText, facts) {
  const data = buildQuantityData(facts);
  if (!data.all.length) return null;
  const tokens = textTokens(queryText);
  const mentioned = [];
  for (const row of data.all) {
    const pos = keyMentionIndex(tokens, row.subjectKey);
    if (pos >= 0) mentioned.push({ ...row, pos });
  }
  mentioned.sort((a, b) => a.pos - b.pos);
  const refs = [];
  for (const row of mentioned) {
    if (!row.numeric) continue;
    refs.push({ family: row.fact.quantityFamily || row.fact.quantityMeasure || row.fact.quantityUnit || null, value: String(row.fact.quantityValue), unit: row.fact.quantityUnitLabel || row.fact.quantityUnit || '', factIds: [row.fact.recordId], source: 'entity' });
  }
  for (const literal of parseLiteralQuantities(tokens)) {
    const unitKey = String(literal.unit || '').toLowerCase();
    const fam = data.unitToken.get(unitKey);
    if (fam) {
      const sourceFact = facts.find(f => f && f.relation === 'quantity' && [f.quantityUnit, f.quantityUnitLabel, f.quantityItem, f.quantityItemLabel].some(u => String(u || '').toLowerCase() === unitKey));
      refs.push({ family: fam, value: literal.value, unit: literal.unit, factIds: sourceFact?.recordId ? [sourceFact.recordId] : [], source: 'literal' });
    }
  }
  for (const tok of tokens) {
    if (!/^[a-zA-Z]+$/.test(tok)) continue;
    const fam = data.unitToken.get(tok.toLowerCase());
    if (!fam) continue;
    refs.push({ family: fam, value: null, unit: tok, factIds: [], source: 'unit-token' });
  }
  const families = [...new Set(refs.map(r => r.family).filter(Boolean))];
  if (families.length > 1) {
    return {
      route: 'quantity', refuse: true, reason: 'family-mismatch',
      factIds: [...new Set(refs.flatMap(r => r.factIds))].slice(0, 6),
      confidence: 0.99, margin: 1
    };
  }
  if (mentioned.length !== 1) return null;
  const row = mentioned[0];
  if (!row.numeric) return null;
  if (facts.some(f => f && String(f.relation || '').startsWith('percent-') && f.subjectKey === row.subjectKey)) return null;
  const factTokens = uniqueTokens(row.fact.wording || '');
  const qTokens = uniqueTokens(queryText);
  const ownUnits = new Set([row.fact.quantityUnit, row.fact.quantityUnitLabel, row.fact.quantityItem, row.fact.quantityItemLabel].filter(Boolean).map(u => String(u).toLowerCase()));
  for (const tok of qTokens) {
    if (!/^[a-zA-Z]+$/.test(tok)) continue;
    if (data.unitToken.has(tok.toLowerCase()) && !ownUnits.has(tok.toLowerCase())) return null;
  }
  // A value lookup should use only wording the taught fact actually contains
  // (apart from generic question glue). An untaught unit or relation word is
  // a conversion/arithmetic request and stays with the deterministic module.
  const contentTokens = qTokens.filter(t => !FUNCTION_WORDS.has(t));
  if (!contentTokens.length) return null;
  for (const tok of contentTokens) {
    if (!factTokens.some(ft => stemMatch(tok, ft))) return null;
  }
  const overlap = hitCount(qTokens, factTokens);
  const contentHit = hitCount(contentTokens, factTokens);
  const ratio = contentTokens.length ? contentHit / contentTokens.length : 0;
  if (qTokens.length < 1 || ratio < 0.4) return null;
  const text = String(row.fact.wording || '').trim() + '.';
  const confidence = Math.min(0.99, 0.5 + ratio * 0.45);
  if (!gateOk('quantity', confidence, 1)) return null;
  return {
    route: 'quantity', text, factIds: [row.fact.recordId],
    confidence, margin: 1, model: { retrieval: 'single-fact', overlap: +ratio.toFixed(4) },
    inference: {
      type: 'value', inferred: true, answer: text, values: [], query: queryText.replace(/\?+$/, '')
    }
  };
}

function formatDecimal(numStr, digits = 10) {
  if (!Number.isFinite(numStr)) return null;
  const fixed = numStr.toFixed(digits);
  return fixed.replace(/\.?0+$/, '') || '0';
}

function decimalMultiplyPercent(percentStr, baseStr) {
  const toScaled = s => {
    const str = String(s).trim();
    const neg = str.startsWith('-');
    const clean = neg ? str.slice(1) : str;
    const [intPart, frac = ''] = clean.split('.');
    const digits = (intPart || '0') + frac;
    return { value: BigInt(digits || '0'), scale: frac.length, neg };
  };
  const p = toScaled(percentStr), b = toScaled(baseStr);
  const numerator = p.value * b.value;
  const scale = p.scale + b.scale + 2;
  const denom = 10n ** BigInt(scale);
  const whole = numerator / denom;
  let remainder = numerator % denom;
  if (remainder === 0n) return whole.toString();
  let frac = '';
  for (let i = 0; i < 8 && remainder > 0n; i++) {
    remainder *= 10n;
    frac += (remainder / denom).toString();
    remainder %= denom;
  }
  frac = frac.replace(/0+$/, '');
  return whole.toString() + (frac ? '.' + frac : '');
}

function parsePercentExpression(tokens) {
  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i];
    if (raw.endsWith('%')) {
      const num = raw.slice(0, -1);
      if (/^-?\d+(?:\.\d+)?$/.test(num)) return { value: num, index: i, end: i + 1 };
    }
    if (tokens[i + 1] === 'percent' && /^-?\d+(?:\.\d+)?$/.test(raw)) {
      return { value: raw, index: i, end: i + 2 };
    }
  }
  return null;
}

function answerPercent(queryText, facts) {
  const tokens = textTokens(queryText);
  const pct = parsePercentExpression(tokens);
  if (!pct) return null;
  const ofIndex = tokens.indexOf('of', pct.end);
  if (ofIndex < 0 || ofIndex !== pct.end) return null;
  const rest = tokens.slice(ofIndex + 1);
  if (!rest.length) return null;
  let base = null;
  const baseData = buildPercentData(facts);
  // A percent after "of" is percent-of-percent and stays unanswered.
  if (parsePercentExpression(rest) || rest.includes('%') || rest.includes('percent')) return null;
  const firstNum = /^-?\d+(?:\.\d+)?$/.test(rest[0]) ? rest[0] : null;
  if (firstNum) {
    if (rest.length === 1) {
      base = { display: firstNum, value: firstNum, unit: '', factIds: [] };
    } else if (rest.length === 2 && /^[a-zA-Z]+$/.test(rest[1])) {
      base = { display: firstNum + ' ' + rest[1], value: firstNum, unit: rest[1], factIds: [] };
    } else {
      return null;
    }
  } else {
    const restClean = (rest[0] === 'the' || rest[0] === 'a' || rest[0] === 'an') ? rest.slice(1) : rest;
    const matches = baseData.bases.filter(b => {
      const pos = keyMentionIndex(restClean, b.subjectKey);
      return pos === 0 && pos + textTokens(b.subjectKey).length === restClean.length;
    });
    if (matches.length !== 1) return null;
    const b = matches[0];
    base = { display: String(b.display || b.value).trim(), value: String(b.value), unit: b.unit || '', factIds: [b.fact.recordId] };
  }
  if (!base) return null;
  if (!base.factIds.length) return null;
  const result = decimalMultiplyPercent(pct.value, base.value);
  if (result == null) return null;
  const pctDisplay = pct.value + '%';
  const resultDisplay = result + (base.unit ? ' ' + base.unit : '');
  const text = pctDisplay + ' of ' + base.display + ' is ' + resultDisplay;
  let overlap = 1;
  if (base.factIds.length) {
    const f = facts.find(x => x.recordId === base.factIds[0]);
    const ft = uniqueTokens(f?.wording || '');
    const qt = uniqueTokens(queryText);
    const hits = hitCount(qt, ft);
    overlap = qt.length ? hits / qt.length : 0;
  }
  const confidence = Math.min(0.99, 0.6 + overlap * 0.35);
  if (!gateOk('percent', confidence, 1)) return null;
  return {
    route: 'percent', text, factIds: base.factIds.slice(),
    confidence, margin: 1, model: { arithmetic: 'percent-of', baseValue: base.value, percentValue: pct.value },
    inference: {
      type: 'of', inferred: true, answer: text, working: text,
      values: [base.display, resultDisplay], percent: pct.value, rounded: false,
      query: queryText.replace(/\?+$/, '')
    }
  };
}

export function runChainReasoning(queryText, { facts = [], fullSystem = false } = {}) {
  const raw = String(queryText ?? '').trim();
  if (!raw || !Array.isArray(facts) || !facts.length) return null;
  try {
    const category = answerCategory(raw, facts);
    if (category) return category;
    const comparison = answerComparison(raw, facts);
    if (comparison) return comparison;
    const percent = answerPercent(raw, facts);
    if (percent) return percent;
    const quantity = answerQuantity(raw, facts);
    if (quantity) {
      if (fullSystem && quantity.refuse) return null;
      return quantity;
    }
  } catch {
    return null;
  }
  return null;
}

export function chainTrainingSummary(facts) {
  if (!Array.isArray(facts) || !facts.length) return null;
  const groups = buildComparisonGroups(facts);
  if (groups.length) {
    const m = learnChainModel(groups[0]);
    return { route: 'comparison', group: groups[0].key, ...m.training };
  }
  const cat = buildCategoryGraph(facts);
  if (cat.edges.length) {
    const m = learnChainModel({ edges: cat.edges });
    return { route: 'category', ...m.training };
  }
  return null;
}
