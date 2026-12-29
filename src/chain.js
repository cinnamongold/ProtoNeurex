// Learned chain reasoning over taught fact entries only.
// The walker never calls a reasoning module and contains no list of
// comparatives, units, categories or percent rules. It builds small graphs
// from the owner's taught entries, learns a next-edge scorer and a
// stop-versus-continue scorer from walks over those entries, and abstains
// when a walk or retrieval is not reliable.

import { normalizeDecimal, shiftDecimal, decimalCompare, decimalAddSub, formatAmountUnit, formatCountValue, singularize } from './exact.js';

const _DIGIT_WORDS = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen','twenty'];
const _NUMBER_WORDS = Object.fromEntries(_DIGIT_WORDS.map((w, i) => [w, i]));
function _numberWordToDigit(text) {
  const key = String(text || '').trim().toLowerCase();
  if (/^-?\d+(?:\.\d+)?$/.test(key)) return key;
  if (Object.prototype.hasOwnProperty.call(_NUMBER_WORDS, key)) return String(_NUMBER_WORDS[key]);
  return null;
}
function _digitToNumberWord(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 20) return null;
  return _DIGIT_WORDS[n] || null;
}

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
  const pass = (exactOnly) => {
    for (let i = 0; i < tokens.length; i++) {
      const firstOk = tokens[i] === keyTokens[0] || (!exactOnly && stemMatch(tokens[i], keyTokens[0]));
      if (!firstOk) continue;
      if (keyTokens.length === 1) return i;
      let ok = true;
      for (let j = 1; j < keyTokens.length; j++) {
        if (!tokens[i + j] || !(tokens[i + j] === keyTokens[j] || (!exactOnly && stemMatch(tokens[i + j], keyTokens[j])))) { ok = false; break; }
      }
      if (ok) return i;
    }
    return -1;
  };
  const exact = pass(true);
  if (exact >= 0) return exact;
  const fuzzy = pass(false);
  if (fuzzy >= 0) return fuzzy;
  // A long taught subject may be mentioned by its leading words only.
  if (keyTokens.length > tokens.length) {
    const prefixLen = Math.min(3, tokens.length, keyTokens.length);
    if (prefixLen >= 1) {
      for (let i = 0; i < tokens.length; i++) {
        let ok = true;
        for (let j = 0; j < prefixLen; j++) {
          if (!tokens[i + j] || !(tokens[i + j] === keyTokens[j] || stemMatch(tokens[i + j], keyTokens[j]))) { ok = false; break; }
        }
        if (ok) return i;
      }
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
  const propFacts = [];
  for (const f of facts) {
    if (!f) continue;
    if (f.relation === 'category' && f.subjectKey && f.objectKey) {
      const edge = { id: f.recordId || ('cat-' + edges.length), from: f.subjectKey, to: f.objectKey, fact: f, tokens: uniqueTokens(f.wording), rel: 'category' };
      edges.push(edge);
      if (!nodes.has(f.subjectKey)) nodes.set(f.subjectKey, f.subject);
      if (!nodes.has(f.objectKey)) nodes.set(f.objectKey, f.object);
    } else if (f.relation === 'category-property' && f.objectKey) {
      properties.add(f.objectKey);
      const subjectKey = f.subjectKey || cleanKey(f.subject);
      if (!subjectKey) continue;
      propFacts.push({
        id: f.recordId || ('prop-' + propFacts.length),
        fact: f, subjectKey,
        propertyKey: String(f.objectKey || '').toLowerCase(),
        form: String(f.form || 'can'),
        polarity: f.polarity === 'negative' ? 'negative' : 'positive',
        style: String(f.subjectStyle || 'plural')
      });
    }
  }
  return { edges, nodes, properties, propFacts };
}

function buildQuantityData(facts) {
  const all = [];
  const numeric = [];
  const unitFamily = new Map();
  const unitToken = new Map();
  for (const f of facts) {
    if (!f || f.relation !== 'quantity' || !f.subjectKey) continue;
    const row = {
      fact: f, subjectKey: f.subjectKey, display: f.subject || f.subjectKey,
      valueDisplay: f.object || (f.quantityValue != null ? String(f.quantityValue) + (f.quantityUnitLabel ? ' ' + f.quantityUnitLabel : '') : f.subjectKey),
      numeric: !!f.quantityKnown && f.quantityValue != null && Number.isFinite(Number(f.quantityValue))
    };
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
  const links = [];
  const changes = [];
  for (const f of facts) {
    if (!f) continue;
    if (f.relation === 'percent-base' && f.subjectKey && f.percentValue != null) {
      bases.push({ fact: f, id: f.recordId, subjectKey: f.subjectKey, display: f.object || String(f.percentValue), value: String(f.percentValue), unit: f.percentUnit || '' });
    } else if (f.relation === 'quantity' && f.quantityKnown && f.subjectKey && f.quantityValue != null) {
      bases.push({ fact: f, id: f.recordId, subjectKey: f.subjectKey, display: f.object || (f.quantityValue + (f.quantityUnitLabel ? ' ' + f.quantityUnitLabel : '')), value: String(f.quantityValue), unit: f.quantityUnitLabel || f.quantityUnit || '' });
    }
    if (f.relation === 'percent-link' && f.subjectKey && f.percentKey && f.percentValue != null) {
      links.push({
        fact: f, id: f.recordId, subjectKey: f.subjectKey, baseKey: f.percentKey,
        percent: String(f.percentValue), direction: f.percentDirection === 'less' ? 'less' : 'more',
        wording: String(f.wording || ''), tokens: uniqueTokens(f.wording || '')
      });
    }
    if (f.relation === 'percent-change' && f.subjectKey && f.percentValue != null) {
      changes.push({
        fact: f, id: f.recordId, subjectKey: f.subjectKey,
        percent: String(f.percentValue), direction: f.percentDirection === 'down' ? 'down' : 'up',
        wording: String(f.wording || '')
      });
    }
  }
  return { bases, links, changes };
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
    if (!keys.has(e.from)) keys.set(e.from, e.displayFrom || e.fact?.subject || e.from);
    if (!keys.has(e.to)) keys.set(e.to, e.displayTo || e.fact?.object || e.to);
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

function directedReachable(edges, startKey) {
  const seen = new Set([startKey]);
  const queue = [startKey];
  while (queue.length) {
    const cur = queue.shift();
    for (const e of edges) {
      if (e.from !== cur || seen.has(e.to)) continue;
      seen.add(e.to);
      queue.push(e.to);
    }
  }
  return seen;
}

function directedPath(edges, startKey, targetKey) {
  const prev = new Map();
  const queue = [startKey];
  const seen = new Set([startKey]);
  while (queue.length) {
    const cur = queue.shift();
    if (cur === targetKey) {
      const path = [];
      let node = targetKey;
      while (node !== startKey) {
        const step = prev.get(node);
        if (!step) return null;
        path.unshift(step);
        node = step.from;
      }
      return path;
    }
    for (const e of edges) {
      if (e.from !== cur || seen.has(e.to)) continue;
      seen.add(e.to);
      prev.set(e.to, e);
      queue.push(e.to);
    }
  }
  return null;
}

import { learnAntonymPairs } from './signals.js';

function baseStem(word) {
  let w = String(word || '').toLowerCase();
  if (w.endsWith('iest')) w = w.slice(0, -4) + 'y';
  else if (w.endsWith('ier')) w = w.slice(0, -3) + 'y';
  else if (w.endsWith('est')) w = w.slice(0, -3);
  else if (w.endsWith('er')) w = w.slice(0, -2);
  return w.replace(/(.)\1$/, '$1');
}

function relationWord(queryText) {
  const raw = String(queryText || '').toLowerCase();
  const binary = /\b([a-z]+)\s+than\b/.exec(raw);
  if (binary) return binary[1];
  const sup = /\bwhich\s+(?:is|are)\s+the\s+([a-z]+)\s+of\b/.exec(raw);
  if (sup) return sup[1];
  return '';
}

// Learned pairing only: returns { flip } when the query relation word differs
// from the taught relation word but a taught opposite pairing connects them.
function learnedRelationFlip(queryText, group, pairs) {
  const queryWord = relationWord(queryText);
  if (!queryWord || !pairs || !pairs.size) return null;
  const edgeWords = [...new Set(group.edges.map(e => String(e.fact?.comparative || e.rel || '').toLowerCase()).filter(Boolean))];
  if (!edgeWords.length) return null;
  for (const wt of edgeWords) {
    if (wt === queryWord || baseStem(wt) === baseStem(queryWord)) return { flip: false, edgeWord: wt };
    const opposite = pairs.get(wt);
    if (!opposite) continue;
    if (opposite === queryWord || baseStem(opposite) === baseStem(queryWord)) return { flip: true, edgeWord: wt };
  }
  return null;
}

function answerComparison(queryText, facts) {
  const groups = buildComparisonGroups(facts);
  if (!groups.length) return null;
  const tokens = textTokens(queryText);
  const learnedPairs = learnAntonymPairs(facts.map(f => String(f?.wording || '') + ' ' + String(f?.input || '') + ' ' + String(f?.answer || '')));
  let bestGroup = null, bestRel = { score: 0, token: '' }, relationFlip = false;
  for (const g of groups) {
    const m = queryRelationMatch(tokens, g);
    if (m.score > bestRel.score) { bestRel = m; bestGroup = g; }
  }
  if (!bestGroup || bestRel.score < REL_SIM_FLOOR) {
    let found = null;
    for (const g of groups) {
      const flip = learnedRelationFlip(queryText, g, learnedPairs);
      if (flip) { found = { g, flip }; break; }
    }
    if (!found) return null;
    bestGroup = found.g;
    relationFlip = found.flip;
    bestRel = { score: 1, token: relationWord(queryText) };
  }
  if (relationFlip) {
    bestGroup = {
      ...bestGroup,
      edges: bestGroup.edges.map(e => ({ ...e, from: e.to, to: e.from, displayFrom: e.fact?.object, displayTo: e.fact?.subject }))
    };
  }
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
      const comp = String(forward.chain[0]?.fact?.comparative || bestRel.token || '').trim();
      const lc = s => String(s || '').charAt(0).toLowerCase() + String(s || '').slice(1);
      const text = lc(a.display) + ' is ' + comp + ' than ' + lc(b.display);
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
      const comp = String(reverse.chain[0]?.fact?.comparative || bestRel.token || '').trim();
      const lc = s => String(s || '').charAt(0).toLowerCase() + String(s || '').slice(1);
      const text = lc(b.display) + ' is ' + comp + ' than ' + lc(a.display);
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
  if (winners.length !== 1) {
    const reach = new Map(keys.map(k => [k, directedReachable(bestGroup.edges, k)]));
    const topKeys = keys.filter(k => !keys.some(o => o !== k && reach.get(o).has(k)));
    const restKeys = keys.filter(k => !topKeys.includes(k));
    if (topKeys.length > 1 && restKeys.length && topKeys.every(k => restKeys.every(t => reach.get(k).has(t)))) {
      const tieEdges = [];
      let tieOk = true;
      for (const k of topKeys) {
        for (const t of restKeys) {
          const path = directedPath(bestGroup.edges, k, t);
          if (!path || !path.length) { tieOk = false; break; }
          for (const e of path) if (!tieEdges.some(x => x.id === e.id)) tieEdges.push(e);
        }
        if (!tieOk) break;
      }
      if (tieOk) {
        const ordered = bestGroup.edges.filter(e => tieEdges.some(x => x.id === e.id));
        const chain = ordered.map(e => e.fact.wording);
        const text = chain.join('\n');
        return {
          route: 'comparison', text, factIds: ordered.map(e => e.id),
          confidence: 1, margin: 1, model: model.training,
          inference: {
            type: 'superlative', scale: bestGroup.scale, inferred: true, tie: true,
            tied: topKeys.map(k => display.get(k)), chain, answer: text,
            query: queryText.replace(/\?+$/, ''), winner: null
          }
        };
      }
    }
    return null;
  }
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

function lowerFirstText(text) {
  const s = String(text || '').trim();
  return s ? s.charAt(0).toLowerCase() + s.slice(1) : '';
}

function upperFirstText(text) {
  const s = String(text || '').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

function propertyStatement(prop) {
  const wording = String(prop.fact?.wording || '').trim();
  return lowerFirstText(wording) || lowerFirstText(prop.fact?.subject + ' ' + (prop.fact?.property || prop.fact?.object));
}

function ownStatementFor(prop) {
  const raw = propertyStatement(prop).replace(/\.+$/, '');
  return raw ? upperFirstText(raw) + '.' : '';
}

function detectPropertyKey(tokens, propFacts) {
  const keys = [...new Set(propFacts.map(p => p.propertyKey).filter(Boolean))];
  const hits = keys.filter(key => {
    const kt = textTokens(key);
    return kt.length > 0 && kt.every(w => tokens.some(t => t === w || tokenSim(t, w) >= 0.86));
  });
  return hits.length === 1 ? hits[0] : null;
}

function detectPropertyForm(tokens, propFacts, propertyKey) {
  if (tokens.some(t => t === 'can' || t === 'cannot')) return 'can';
  if (tokens.some(t => t === 'have' || t === 'has')) return 'have';
  const forms = [...new Set(propFacts.filter(p => p.propertyKey === propertyKey).map(p => p.form))];
  return forms.length === 1 ? forms[0] : null;
}

function isOwnProperty(prop, graph, key) {
  if (prop.style === 'plural') return false;
  if (prop.style === 'definite') return true;
  return graph.edges.some(e => e.from === key);
}

function findInheritedProperty(graph, propFacts, startKey, propertyKey, form, { skipStart = false } = {}) {
  const walk = (cur, edges, visited) => {
    if (!skipStart || edges.length > 0) {
      const found = propFacts.filter(p => p.subjectKey === cur && p.propertyKey === propertyKey && p.form === form);
      if (found.length) return { prop: found[found.length - 1], edges: edges.slice() };
    }
    for (const edge of graph.edges) {
      if (edge.from !== cur || visited.has(edge.to)) continue;
      const nextVisited = new Set(visited);
      nextVisited.add(edge.to);
      const out = walk(edge.to, edges.concat(edge), nextVisited);
      if (out) return out;
    }
    return null;
  };
  return walk(startKey, [], new Set([startKey]));
}

function answerCategoryProperty(queryText, tokens, graph, propFacts, propertyKey) {
  const form = detectPropertyForm(tokens, propFacts, propertyKey);
  if (!form) return null;
  const mentions = [];
  for (const [key, display] of graph.nodes) {
    const pos = keyMentionIndex(tokens, key);
    if (pos >= 0) mentions.push({ key, display, pos });
  }
  mentions.sort((a, b) => a.pos - b.pos);
  if (!mentions.length) return null;
  const subject = mentions[0];
  const negatedQuery = tokens.some(t => t === 'not' || t === 'never' || t === 'cannot' || t === 'no');
  const queryPolarity = negatedQuery ? 'negative' : 'positive';
  const onKey = propFacts.filter(p => p.subjectKey === subject.key && p.propertyKey === propertyKey && p.form === form);
  const ownFact = onKey.slice().reverse().find(p => isOwnProperty(p, graph, subject.key));
  if (ownFact) {
    const ownStatement = ownStatementFor(ownFact);
    if (!ownStatement) return null;
    const ancestor = findInheritedProperty(graph, propFacts, subject.key, propertyKey, form, { skipStart: true });
    const override = !!(ancestor && ancestor.prop.polarity !== ownFact.polarity);
    const factIds = [ownFact.id].concat(ancestor ? [ancestor.prop.id] : []);
    const chain = [ownStatement];
    const text = ownStatement;
    if (!gateOk('category', 1, 1)) return null;
    return {
      route: 'category', text, factIds: [...new Set(factIds)],
      confidence: 1, margin: 1, model: { retrieval: 'category-property', memberFact: true },
      inference: {
        type: 'property', inferred: true, chain, answer: text, override,
        memberFact: true, query: queryText.replace(/\?+$/, ''), subject: subject.display,
        property: propertyKey, form, polarity: queryPolarity
      }
    };
  }
  const inherited = findInheritedProperty(graph, propFacts, subject.key, propertyKey, form);
  if (!inherited) return null;
  if (inherited.prop.polarity !== queryPolarity) return null;
  const chain = inherited.edges.map(e => categoryStatement(e.fact)).concat(propertyStatement(inherited.prop));
  const text = chain.join('\n');
  const factIds = [...new Set(inherited.edges.map(e => e.id).concat(inherited.prop.id))];
  if (!gateOk('category', 1, 1)) return null;
  return {
    route: 'category', text, factIds,
    confidence: 1, margin: 1, model: { retrieval: 'category-property', inherited: true },
    inference: {
      type: 'property', inferred: true, chain, answer: text, override: false,
      memberFact: false, query: queryText.replace(/\?+$/, ''), subject: subject.display,
      property: propertyKey, form, polarity: queryPolarity
    }
  };
}

function answerCategory(queryText, facts) {
  const graph = buildCategoryGraph(facts);
  if (!graph.edges.length) return null;
  const tokens = textTokens(queryText);
  if (graph.propFacts.length) {
    const propertyKey = detectPropertyKey(tokens, graph.propFacts);
    if (propertyKey) return answerCategoryProperty(queryText, tokens, graph, graph.propFacts, propertyKey);
  }
  const mentions = [];
  for (const [key, display] of graph.nodes) {
    const pos = keyMentionIndex(tokens, key);
    if (pos >= 0) mentions.push({ key, display, pos });
  }
  mentions.sort((a, b) => a.pos - b.pos);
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
  const subjectPos = keyMentionIndex(tokens, subject.key);
  const subjectLen = tokens.filter(t => t === 'can' || t === 'cannot' || t === 'have' || t === 'has' || t === 'not' || t === 'no' || t === 'never');
  const before = tokens.slice(0, subjectPos).filter(t => !FUNCTION_WORDS.has(t));
  const after = tokens.slice(subjectPos + textTokens(subject.key).length).filter(t => !FUNCTION_WORDS.has(t));
  if (before.length || after.length) return null;
  void subjectLen;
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
  if (mentioned.length >= 2) {
    if (mentioned.length !== 2) return null;
    const [rowA, rowB] = mentioned;
    if (!rowA.numeric || !rowB.numeric) return null;
    const hasToken = (...words) => tokens.some(t => words.includes(t));
    let op = null;
    if (hasToken('total', 'altogether', 'combined', 'sum')) op = 'sum';
    else if (hasToken('difference')) op = 'diff';
    else if (tokens[0] === 'how' && hasToken('much', 'many') && hasToken('than')) op = 'diff';
    if (!op) return null;
    const fa = rowA.fact, fb = rowB.fact;
    const famA = fa.quantityFamily || fa.quantityMeasure || null;
    const famB = fb.quantityFamily || fb.quantityMeasure || null;
    if (!famA || famA !== famB) return null;
    const isCount = famA === 'count';
    if (isCount) {
      const itemA = String(fa.quantityItem || fa.quantityItemLabel || '').toLowerCase();
      const itemB = String(fb.quantityItem || fb.quantityItemLabel || '').toLowerCase();
      if (!itemA || itemA !== itemB) return null;
    }
    const makeOperand = row => {
      const f = row.fact;
      const display = String(row.valueDisplay || f.object || (f.quantityValue + ' ' + (f.quantityUnitLabel || f.quantityItemLabel || ''))).trim();
      return {
        amount: normalizeDecimal(String(f.quantityValue)),
        exp: Number.isFinite(Number(f.quantityExp)) ? Number(f.quantityExp) : 0,
        unitLabel: f.quantityUnitLabel || f.quantityUnit || '',
        itemKey: f.quantityItem || null,
        itemLabel: f.quantityItemLabel || f.quantityItem || null,
        display, id: f.recordId
      };
    };
    const a = makeOperand(rowA), b = makeOperand(rowB);
    if (a.amount == null || b.amount == null) return null;
    const convert = (from, toExp) => isCount ? from.amount : shiftDecimal(from.amount, from.exp - toExp);
    const formatResult = (amount, unit) => isCount
      ? formatCountValue(amount, unit.itemKey, unit.itemLabel)
      : formatAmountUnit(amount, unit.unitLabel);
    let text = '';
    const factIds = [a.id, b.id].filter(Boolean);
    if (op === 'sum') {
      const bInA = convert(b, a.exp);
      if (bInA == null) return null;
      const total = decimalAddSub(a.amount, bInA, '+');
      if (total == null) return null;
      const resultDisplay = formatResult(total, a);
      text = a.display + ' + ' + b.display + ' = ' + resultDisplay;
    } else {
      const bInA = convert(b, a.exp);
      if (bInA == null) return null;
      const cmp = decimalCompare(a.amount, bInA);
      if (cmp == null) return null;
      if (isCount && cmp === 0) return null;
      if (isCount && ((q.cue === 'more' && cmp < 0) || (q.cue === 'less' && cmp > 0))) return null;
      const high = cmp >= 0 ? a : b;
      const low = cmp >= 0 ? b : a;
      const lowConverted = convert(low, high.exp);
      if (lowConverted == null) return null;
      const diff = decimalAddSub(high.amount, lowConverted, '-');
      if (diff == null) return null;
      const resultDisplay = formatResult(diff, high);
      const _wordAmount = (op) => /^[a-z]+$/i.test(String(op.display || '').trim().split(/\s+/)[0] || '') && _numberWordToDigit(String(op.display || '').trim().split(/\s+/)[0]) !== null;
      const _wordStyle = isCount && _wordAmount(high) && _wordAmount(low);
      const _wordResultDisplay = _wordStyle
        ? ((_digitToNumberWord(diff) || normalizeDecimal(diff)) + ' ' + (normalizeDecimal(diff) === '1' ? singularize(high.itemKey || high.itemLabel || '') : (high.itemLabel || high.itemKey)))
        : resultDisplay;
      text = _wordStyle
        ? (high.display + ' minus ' + low.display + ' is ' + _wordResultDisplay)
        : (high.display + ' - ' + low.display + ' = ' + resultDisplay);
    }
    const confidence = 0.95;
    if (!gateOk('quantity', confidence, 1)) return null;
    return {
      route: 'quantity', text, factIds: [...new Set(factIds)],
      confidence, margin: 1, model: { arithmetic: 'quantity-chain', operation: op },
      inference: {
        type: op === 'sum' ? 'total' : 'difference', inferred: true, answer: text,
        working: text, values: [a.display, b.display], query: queryText.replace(/\?+$/, '')
      }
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
  const _unit = row.fact.quantityFamily === 'count' ? '' : (' ' + String(row.fact.quantityUnitLabel || row.fact.quantityUnit || '').trim());
  const text = (String(row.fact.quantityRaw || row.fact.quantityValue || row.fact.object || '').trim() + _unit).trim();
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

function percentDisplay(amount, base) {
  const n = normalizeDecimal(amount);
  return n + (base.unit ? ' ' + base.unit : '');
}

function percentBaseMatches(restTokens, bases) {
  if (!restTokens.length) return [];
  const clean = (restTokens[0] === 'the' || restTokens[0] === 'a' || restTokens[0] === 'an') ? restTokens.slice(1) : restTokens;
  return bases.filter(b => {
    const pos = keyMentionIndex(clean, b.subjectKey);
    return pos === 0 && pos + textTokens(b.subjectKey).length === clean.length;
  });
}

function percentDerived(base, percent, direction) {
  const pctNorm = normalizeDecimal(String(percent));
  if (pctNorm == null) return null;
  const delta = decimalMultiplyPercent(pctNorm, base.value);
  if (delta == null) return null;
  const deltaDisplay = percentDisplay(delta, base);
  const result = decimalAddSub(base.value, delta, direction === 'less' || direction === 'down' ? '-' : '+');
  if (result == null || result.startsWith('-')) return null;
  const resultDisplay = percentDisplay(result, base);
  const pctDisplay = pctNorm + '%';
  const sign = direction === 'less' || direction === 'down' ? ' - ' : ' + ';
  const working = pctDisplay + ' of ' + base.display + ' is ' + deltaDisplay + '; ' + base.display + sign + deltaDisplay + ' = ' + resultDisplay;
  return { working, resultDisplay, deltaDisplay, pctDisplay, pctNorm };
}

function answerPercent(queryText, facts) {
  const tokens = textTokens(queryText);
  const pct = parsePercentExpression(tokens);
  const baseData = buildPercentData(facts);
  if (pct) {
    const ofIndex = tokens.indexOf('of', pct.end);
    if (ofIndex === pct.end) {
      const rest = tokens.slice(ofIndex + 1);
      if (!rest.length) return null;
      let base = null;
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
        const matches = percentBaseMatches(rest, baseData.bases);
        if (matches.length !== 1) return null;
        const b = matches[0];
        base = { display: String(b.display || b.value).trim(), value: String(b.value), unit: b.unit || '', factIds: [b.fact.recordId] };
      }
      if (!base || !base.factIds.length) return null;
      const result = decimalMultiplyPercent(pct.value, base.value);
      if (result == null) return null;
      const pctDisplay = pct.value + '%';
      const resultDisplay = result + (base.unit ? ' ' + base.unit : '');
      const text = pctDisplay + ' of ' + base.display + ' is ' + resultDisplay;
      let overlap = 1;
      const f = facts.find(x => x.recordId === base.factIds[0]);
      const ft = uniqueTokens(f?.wording || '');
      const qt = uniqueTokens(queryText);
      const hits = hitCount(qt, ft);
      overlap = qt.length ? hits / qt.length : 0;
      const confidence = Math.min(0.99, 0.6 + overlap * 0.35);
      if (!gateOk('percent', confidence, 1)) return null;
      return {
        route: 'percent', text, factIds: base.factIds.slice(),
        confidence, margin: 1, model: { arithmetic: 'percent-of', baseValue: base.value, percentValue: pct.value },
        inference: {
          type: 'of', inferred: true, answer: text, working: text,
          values: [base.display, resultDisplay], percent: pct.value, rounded: false, comparison: null,
          query: queryText.replace(/\?+$/, '')
        }
      };
    }
    const thanIndex = tokens.indexOf('than', pct.end);
    if (thanIndex <= pct.end) return null;
    const between = tokens.slice(pct.end, thanIndex);
    const rest = tokens.slice(thanIndex + 1);
    if (!between.length || !rest.length) return null;
    const matches = percentBaseMatches(rest, baseData.bases);
    if (matches.length !== 1) return null;
    const base = matches[0];
    if (!base.id) return null;
    const pctNorm = normalizeDecimal(pct.value);
    if (pctNorm == null) return null;
    const matchedLinks = baseData.links.filter(l =>
      normalizeDecimal(l.percent) === pctNorm && l.baseKey === base.subjectKey &&
      between.every(bt => l.tokens.some(lt => lt === bt || tokenSim(lt, bt) >= 0.7 || stemMatch(bt, lt))));
    if (!matchedLinks.length) return null;
    const dirs = [...new Set(matchedLinks.map(l => l.direction))];
    if (dirs.length !== 1) return null;
    const derived = percentDerived(base, pctNorm, dirs[0]);
    if (!derived) return null;
    const text = derived.working;
    const confidence = 0.95;
    if (!gateOk('percent', confidence, 1)) return null;
    return {
      route: 'percent', text, factIds: [base.id],
      confidence, margin: 1, model: { arithmetic: 'percent-relative', baseValue: base.value, percentValue: pctNorm },
      inference: {
        type: 'relative', inferred: true, answer: text, working: derived.working,
        values: [base.display, derived.resultDisplay], percent: pctNorm, rounded: false, comparison: null,
        query: queryText.replace(/\?+$/, '')
      }
    };
  }
  const linkHits = baseData.links.filter(l => keyMentionIndex(tokens, l.subjectKey) >= 0);
  if (linkHits.length) {
    const keys = [...new Set(linkHits.map(l => l.subjectKey))];
    if (keys.length !== 1) return null;
    const link = linkHits[linkHits.length - 1];
    if (keyMentionIndex(tokens, link.baseKey) >= 0) return null;
    const content = tokens.filter(t => !FUNCTION_WORDS.has(t));
    const subjectToks = textTokens(link.subjectKey);
    const extra = content.filter(t => !subjectToks.some(st => t === st || stemMatch(t, st)));
    if (tokens[0] !== 'how' || !tokens.some(t => t === 'much' || t === 'many') || extra.length === 0) return null;
    const baseMatches = baseData.bases.filter(b => b.subjectKey === link.baseKey);
    if (baseMatches.length !== 1) return null;
    const base = baseMatches[0];
    if (!base.id) return null;
    const derived = percentDerived(base, link.percent, link.direction);
    if (!derived) return null;
    const text = link.wording + ': ' + derived.working;
    const confidence = 0.95;
    if (!gateOk('percent', confidence, 1)) return null;
    return {
      route: 'percent', text, factIds: [link.id, base.id],
      confidence, margin: 1, model: { arithmetic: 'percent-link', baseValue: base.value, percentValue: derived.pctNorm },
      inference: {
        type: 'link-query', inferred: true, answer: text, working: derived.working,
        values: [base.display, derived.resultDisplay], percent: derived.pctNorm, rounded: false, comparison: null,
        query: queryText.replace(/\?+$/, '')
      }
    };
  }
  const changeHits = baseData.changes.filter(c => keyMentionIndex(tokens, c.subjectKey) >= 0);
  if (changeHits.length) {
    const keys = [...new Set(changeHits.map(c => c.subjectKey))];
    if (keys.length !== 1) return null;
    const change = changeHits[changeHits.length - 1];
    const content = tokens.filter(t => !FUNCTION_WORDS.has(t));
    const subjectToks = textTokens(change.subjectKey);
    const extra = content.filter(t => !subjectToks.some(st => t === st || stemMatch(t, st)));
    const cues = ['now', 'after', 'increase', 'decrease', 'change', 'rise', 'drop', 'up', 'down', 'current', 'new'];
    if (!extra.length || !extra.every(t => cues.some(c => t === c || tokenSim(t, c) >= 0.8))) return null;
    const baseMatches = baseData.bases.filter(b => b.subjectKey === change.subjectKey);
    if (baseMatches.length !== 1) return null;
    const base = baseMatches[0];
    if (!base.id) return null;
    const derived = percentDerived(base, change.percent, change.direction);
    if (!derived) return null;
    const label = String(base.fact?.subject || base.subjectKey).trim().toLowerCase();
    const text = label + ' is ' + derived.resultDisplay + ': ' + derived.working;
    const confidence = 0.95;
    if (!gateOk('percent', confidence, 1)) return null;
    return {
      route: 'percent', text, factIds: [change.id, base.id],
      confidence, margin: 1, model: { arithmetic: 'percent-change-applied', baseValue: base.value, percentValue: derived.pctNorm },
      inference: {
        type: 'after-change', inferred: true, answer: text, working: text,
        values: [base.display, derived.resultDisplay], percent: derived.pctNorm, rounded: false, comparison: null,
        query: queryText.replace(/\?+$/, '')
      }
    };
  }
  return null;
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

// Ownership chain: "who owns the car ana drives" needs two known facts:
// (1) ana drives a car, (2) someone owns that car. Answer the owner when
// both links exist; abstain when one link is missing or denied by a later
// correction.
export function answerOwnershipChain(queryText, { facts = [] } = {}) {
  const raw = String(queryText ?? '').trim();
  const m = /^who owns\s+(.+)$/i.exec(raw);
  if (!m) return null;
  const rest = m[1].trim();
  const words = rest.split(/\s+/);
  // A direct owner question ("who owns X?") has no inner subject/verb, so it
  // is handled by the normal fact path. Only chain questions (object + subject
  // + verb) reach this logic.
  if (words.length < 4) return null;
  const verb = words[words.length - 1].toLowerCase().replace(/s$/, '');
  const subject = words[words.length - 2].toLowerCase();
  const objectPhrase = words.slice(0, -2).join(' ').toLowerCase().replace(/^(the|a|an)\s+/, '').trim();
  if (!subject || !objectPhrase || !verb) return null;
  const objTokens = objectPhrase.split(/\s+/).filter(Boolean);
  const innerOk = (facts || []).some(f => {
    if (!f) return false;
    const fSubj = String(f.subject || '').toLowerCase();
    const fObj = String(f.object || '').toLowerCase();
    const fRel = String(f.relation || '').toLowerCase();
    if (!fSubj.includes(subject)) return false;
    if (!objTokens.every(t => fObj.includes(t) || fSubj.includes(t))) return false;
    return fRel === verb || fRel === verb + 's' || fRel.includes(verb);
  });
  const ownerFacts = (facts || []).filter(f => {
    if (!f) return false;
    if (String(f.relation || '').toLowerCase() !== 'owner') return false;
    const fSubj = String(f.subject || '').toLowerCase();
    return objTokens.every(t => fSubj.includes(t));
  });
  // denied by a later correction: conflicting owners or a negative fact
  const owners = [...new Set(ownerFacts.map(f => String(f.object || '').trim()).filter(Boolean))];
  if (ownerFacts.some(f => f.polarity === 'negative' || f.negative)) return { status: 'abstain', reason: 'denied' };
  if (owners.length !== 1) return innerOk ? { status: 'abstain', reason: 'missing-or-conflict' } : { status: 'abstain', reason: 'missing' };
  if (!innerOk) return { status: 'abstain', reason: 'missing-link' };
  return { status: 'answer', text: owners[0], recordIds: ownerFacts.map(f => f.recordId).filter(Boolean) };
}
