// Independent second-path checks for comparison chains, quantity arithmetic,
// percent arithmetic and time facts. Each check re-derives the answer using a
// different route or representation and never chooses between disagreeing
// paths: a disagreement is returned for the caller to abstain and log.

import { extractFactFromPair } from './facts.js';
import { parseAmountAndUnit, parseUnitToken, numberWordToDigit } from './quantities.js';

export const SELFCHECK_PATH_NAMES = Object.freeze({
  comparison: Object.freeze(['forward-chain', 'backward-chain']),
  quantity: Object.freeze(['direct-order', 'second-order']),
  percent: Object.freeze(['direct-order', 'second-order']),
  time: Object.freeze(['time-match', 'newest-time'])
});

function clean(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function normKey(value) {
  return clean(value).toLowerCase().replace(/^(?:a|an|the)\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function normUnit(value) {
  const s = clean(value).toLowerCase();
  return s.length > 3 && s.endsWith('s') ? s.slice(0, -1) : s;
}

export function collectWordingFacts(records, options = {}) {
  const out = [];
  for (const rec of Array.isArray(records) ? records : []) {
    if (!rec || rec.kind === 'equivalence' || rec.withdrawn) continue;
    let fact = null;
    try {
      fact = extractFactFromPair(rec.input, rec.reply, { ...options, timeFacts: true });
    } catch {
      fact = null;
    }
    if (!fact || !fact.subject || !fact.relation || !fact.object) continue;
    out.push({
      ...fact,
      recordId: rec.id,
      wording: fact.wording || rec.input,
      support: Math.max(1, Number(rec.support) || 1),
      source: rec.provenance?.origin || 'teach'
    });
  }
  return out;
}

export function tamperSnapshotRecord(snapshot, tamper) {
  if (!snapshot || !tamper || typeof tamper !== 'object') return false;
  const records = snapshot.experiences?.records;
  if (!Array.isArray(records) || !Number.isInteger(tamper.record) || !records[tamper.record]) return false;
  const path = String(tamper.path || '').split('.').filter(Boolean);
  if (!path.length || path.some(p => p === '__proto__' || p === 'constructor' || p === 'prototype')) return false;
  let cur = records[tamper.record];
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i];
    if (!cur || typeof cur !== 'object' || !(key in cur)) return false;
    cur = cur[key];
  }
  if (!cur || typeof cur !== 'object') return false;
  cur[path[path.length - 1]] = tamper.value;
  return true;
}

// --- exact decimal and rational helpers used by the second arithmetic path --

function decimalRat(value) {
  const raw = clean(value);
  if (!/^-?\d+(?:\.\d+)?$/.test(raw)) return null;
  const neg = raw.startsWith('-');
  const body = neg ? raw.slice(1) : raw;
  const [intPart, frac = ''] = body.split('.');
  const digits = BigInt((intPart || '0') + frac);
  const n = neg ? -digits : digits;
  const d = 10n ** BigInt(frac.length);
  return reduceRat({ n, d });
}

function absBig(n) { return n < 0n ? -n : n; }
function gcdBig(a, b) {
  a = absBig(a); b = absBig(b);
  while (b) { const t = a % b; a = b; b = t; }
  return a || 1n;
}
function reduceRat(r) {
  if (!r || r.d === 0n) return null;
  let n = r.n, d = r.d;
  if (d < 0n) { n = -n; d = -d; }
  const g = gcdBig(n, d) || 1n;
  return { n: n / g, d: d / g };
}
function ratAdd(a, b) { return reduceRat({ n: a.n * b.d + b.n * a.d, d: a.d * b.d }); }
function ratSub(a, b) { return reduceRat({ n: a.n * b.d - b.n * a.d, d: a.d * b.d }); }
function ratMul(a, b) { return reduceRat({ n: a.n * b.n, d: a.d * b.d }); }
function ratDiv(a, b) { return b.n === 0n ? null : reduceRat({ n: a.n * b.d, d: a.d * b.n }); }
function ratCmp(a, b) {
  const l = a.n * b.d, r = b.n * a.d;
  return l === r ? 0 : (l < r ? -1 : 1);
}
function ratEq(a, b) { return !!a && !!b && ratCmp(a, b) === 0; }
function pow10(n) { return 10n ** BigInt(n); }

function terminatingPlaces(d) {
  let twos = 0, fives = 0;
  while (d % 2n === 0n) { d /= 2n; twos++; }
  while (d % 5n === 0n) { d /= 5n; fives++; }
  return d === 1n ? Math.max(twos, fives) : null;
}

function formatRat(value) {
  if (!value) return '';
  const negative = value.n < 0n;
  const abs = negative ? { n: -value.n, d: value.d } : value;
  const places = terminatingPlaces(abs.d);
  if (places != null && places <= 4) {
    const scaled = abs.n * pow10(places) / abs.d;
    let digits = scaled.toString().padStart(places + 1, '0');
    if (places > 0) digits = digits.slice(0, -places) + '.' + digits.slice(-places);
    let out = digits;
    if (out.includes('.')) out = out.replace(/\.?0+$/, '');
    if (!out || out === '-') out = '0';
    return (negative ? '-' : '') + out;
  }
  const tenths = (abs.n * 20n + abs.d) / (2n * abs.d);
  let number = (tenths / 10n).toString();
  const frac = tenths % 10n;
  if (frac !== 0n) number += '.' + frac.toString();
  return (negative ? '-' : '') + number;
}

// --- measurement helpers ----------------------------------------------------

function parseMeasure(text) {
  const found = [...String(text ?? '').matchAll(/-?(?:\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)(?:\s+[a-zA-Z]+)?/gi)]
    .map(m => clean(m[0]));
  if (!found.length) return null;
  const raw = found[found.length - 1];
  const m = /^(-?\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)(?:\s+([a-zA-Z]+))?$/i.exec(raw);
  if (!m) return null;
  const digit = numberWordToDigit(m[1]);
  const num = digit !== null ? digit : m[1];
  return { num, unit: m[2] ? m[2].toLowerCase() : '', raw };
}

function scaleInfo(measure, expHint = null) {
  const unit = measure?.unit || '';
  const info = unit ? parseUnitToken(unit) : null;
  const exp = Number.isFinite(expHint) ? expHint : (info ? info.exp : 0);
  return { family: info ? info.family : (unit ? 'count' : 'scalar'), exp, known: !!info };
}

function baseRat(measure, expHint = null) {
  const dec = decimalRat(measure?.num);
  if (!dec) return null;
  const info = scaleInfo(measure, expHint);
  const scaled = ratMul(dec, { n: pow10(info.exp), d: 1n });
  return scaled;
}

function measureEqual(a, b, aHint = null, bHint = null) {
  if (!a || !b) return false;
  const ia = scaleInfo(a, aHint), ib = scaleInfo(b, bHint);
  if (ia.family !== ib.family) return false;
  if (ia.family === 'count' || ia.family === 'scalar') {
    if (normUnit(a.unit) !== normUnit(b.unit)) return false;
  }
  return ratEq(baseRat(a, aHint), baseRat(b, bHint));
}

function shiftDecimalString(value, shift) {
  const raw = clean(value);
  if (!/^-?\d+(?:\.\d+)?$/.test(raw)) return null;
  const neg = raw.startsWith('-');
  const body = neg ? raw.slice(1) : raw;
  const [intPart, frac = ''] = body.split('.');
  let digits = (intPart || '0') + frac;
  let places = frac.length - shift;
  if (places < 0) { digits += '0'.repeat(-places); places = 0; }
  let out;
  if (places === 0) out = digits.replace(/^0+(?=\d)/, '');
  else {
    digits = digits.padStart(places + 1, '0');
    out = digits.slice(0, -places) + '.' + digits.slice(-places);
    out = out.replace(/^0+(?=\d)/, '').replace(/\.?0+$/, '');
  }
  if (!out || out === '-') out = '0';
  return (neg ? '-' : '') + out;
}

function qMeasure(fact) {
  if (!fact || fact.relation !== 'quantity' || fact.quantityKnown === false) return null;
  const num = fact.quantityValue != null ? String(fact.quantityValue) : null;
  const unit = fact.quantityUnitLabel || fact.quantityUnit || '';
  if (num == null || !decimalRat(num)) return null;
  const exp = Number.isFinite(Number(fact.quantityExp)) ? Number(fact.quantityExp) : (parseUnitToken(unit)?.exp ?? 0);
  return { num, unit, exp, family: fact.quantityFamily || fact.quantityMeasure || (parseUnitToken(unit)?.family || 'count'), raw: fact.object || '' };
}

function pctNumber(text) {
  const m = /(-?\d+(?:\.\d+)?)\s*(?:%|percent)/i.exec(String(text ?? ''));
  return m ? m[1] : null;
}

function primaryResultText(answer, working) {
  const text = clean(answer || working || '');
  if (!text) return '';
  if (text.includes('=')) return clean(text.slice(text.lastIndexOf('=') + 1));
  const parts = text.split(';');
  return clean(parts[parts.length - 1]);
}

function resultAfterIsOrEq(text) {
  const t = clean(text);
  if (t.includes('=')) return clean(t.slice(t.lastIndexOf('=') + 1));
  const m = /\bis\s+(-?\d+(?:\.\d+)?\s*[a-zA-Z]*)/i.exec(t);
  return m ? clean(m[1]) : t;
}

// --- comparison second path: walk backwards from the conclusion ------------

function compEdge(f, index) {
  const subject = f.subjectKey || normKey(f.subject);
  const object = f.objectKey || normKey(f.object);
  const less = f.direction === 'less';
  return {
    id: f.recordId || ('edge-' + index),
    from: less ? object : subject,
    to: less ? subject : object,
    scale: String(f.scale || f.comparative || 'comparison'),
    index
  };
}

export function verifyComparison({ inference, factIds, primaryFacts, checkFacts }) {
  const ids = [...new Set((factIds || []).filter(Boolean))];
  if (!inference || inference.inferred !== true || !ids.length) return { agree: false, detail: 'missing-comparison-evidence' };
  const structured = new Map((primaryFacts || []).map(f => [f.recordId, f]));
  const checked = new Map((checkFacts || []).filter(f => f.relation === 'comparison').map(f => [f.recordId, f]));
  const chainChecked = ids.map(id => checked.get(id)).filter(Boolean);
  if (chainChecked.length !== ids.length) return { agree: false, detail: 'check-fact-missing' };

  const structuredChain = ids.map(id => structured.get(id)).filter(Boolean);
  if (inference.tie) {
    for (let i = 0; i < ids.length; i++) {
      const s = structuredChain[i], c = chainChecked[i];
      if (!s || !c || normKey(s.subject) !== normKey(c.subject) || normKey(s.object) !== normKey(c.object) ||
        String(s.scale || s.comparative || '') !== String(c.scale || c.comparative || '')) {
        return { agree: false, detail: 'tie-edge-differs' };
      }
    }
    return { agree: true, detail: 'tie-edges-match-back-check' };
  }

  if (ids.length === 1) {
    const s = structuredChain[0], c = chainChecked[0];
    if (!s || !c || normKey(s.subject) !== normKey(c.subject) || normKey(s.object) !== normKey(c.object) ||
      String(s.scale || s.comparative || '') !== String(c.scale || c.comparative || '')) {
      return { agree: false, detail: 'single-edge-differs' };
    }
    return { agree: true, detail: 'single-edge-matches-back-check' };
  }

  const links = list => list.length > 1 && list.every((edge, i) => i === list.length - 1 || edge.to === list[i + 1].from);
  const checkedEdges = chainChecked.map((f, i) => compEdge(f, ids[i]));
  let logical = null;
  if (links(checkedEdges)) logical = checkedEdges.slice();
  else if (links(checkedEdges.slice().reverse())) logical = checkedEdges.slice().reverse();
  if (!logical) return { agree: false, detail: 'chain-edges-do-not-link' };

  const scale = logical[0].scale;
  const startKey = logical[0].from;
  const conclusionKey = logical[logical.length - 1].to;
  const graph = (checkFacts || [])
    .filter(f => f && f.relation === 'comparison' && String(f.scale || f.comparative || 'comparison') === scale)
    .map((f, i) => compEdge(f, i));
  const byTo = new Map();
  for (const edge of graph) {
    if (!byTo.has(edge.to)) byTo.set(edge.to, []);
    byTo.get(edge.to).push(edge);
  }
  const queue = [conclusionKey];
  const seen = new Set([conclusionKey]);
  const parent = new Map();
  let found = false;
  while (queue.length) {
    const cur = queue.shift();
    if (cur === startKey) { found = true; break; }
    const incoming = byTo.get(cur) || [];
    for (const edge of incoming) {
      if (seen.has(edge.from)) continue;
      seen.add(edge.from);
      parent.set(edge.from, { edge, next: cur });
      queue.push(edge.from);
    }
  }
  if (!found) return { agree: false, detail: 'backward-path-missing' };
  // Parent links were laid down from the conclusion backwards; walking them
  // from the start key lists the same chain in logical forward order.
  const logicalIds = [];
  let cursor = startKey;
  const guard = new Set();
  while (cursor !== conclusionKey) {
    const step = parent.get(cursor);
    if (!step || guard.has(step.edge.id)) return { agree: false, detail: 'backward-walk-loop' };
    guard.add(step.edge.id);
    logicalIds.push(step.edge.id);
    cursor = step.next;
  }
  const logicalSet = new Set(logicalIds);
  const primarySet = new Set(ids);
  if (logicalIds.length !== ids.length || logicalSet.size !== primarySet.size || ![...logicalSet].every(id => primarySet.has(id))) {
    return { agree: false, detail: 'backward-walk-uses-different-facts' };
  }
  if (logicalIds[0] !== logical[0].id || logicalIds[logicalIds.length - 1] !== logical[logical.length - 1].id) {
    return { agree: false, detail: 'backward-walk-order-differs' };
  }
  return { agree: true, detail: 'forward-chain-and-backward-chain-agree', backwardIds: logicalIds.slice().reverse() };
}

// --- quantity second path: convert to the smaller unit first -----------------

function collectQuantityChecks(factIds, checkFacts) {
  const byId = new Map((checkFacts || []).map(f => [f.recordId, f]));
  const ids = [...new Set((factIds || []).filter(Boolean))];
  return ids.map(id => byId.get(id)).filter(Boolean);
}

function parseCompareExpression(text) {
  const m = /^(.+?)\s*(>=|<=|>|<|=)\s*(.+)$/.exec(clean(text).replace(/\.$/, ''));
  if (!m) return null;
  const left = parseMeasure(m[1]), right = parseMeasure(m[3]);
  if (!left || !right) return null;
  return { left, right, op: m[2] };
}

export function verifyQuantity({ query, inference, answerText, factIds, question, checkFacts }) {
  const type = question?.type || inference?.type || 'value';
  const text = clean(answerText || inference?.answer || inference?.working || '');
  const checks = collectQuantityChecks(factIds, checkFacts);

  if (type === 'value') {
    let fact = checks[0] || null;
    if (!fact) {
      const qWords = new Set(clean(query).toLowerCase().match(/[a-z]+/g) || []);
      fact = (checkFacts || []).find(f => f.relation === 'quantity' && qWords.has(normKey(f.subject)));
    }
    const checkMeasure = qMeasure(fact);
    const answerMeasure = parseMeasure(text);
    if (!checkMeasure || !answerMeasure) {
      if (text && fact && String(fact.quantityRaw || '').trim().toLowerCase() === String(text).trim().toLowerCase()) {
        return { agree: true, detail: 'value-bare-number' };
      }
      return { agree: false, detail: 'value-missing' };
    }
    if (!answerMeasure.unit && Number(answerMeasure.num) === Number(checkMeasure.num)) {
      return { agree: true, detail: 'value-bare-number' };
    }
    const _r = measureEqual(checkMeasure, answerMeasure, checkMeasure.exp);
    return _r ? { agree: true, detail: 'value-matches-wording' } : { agree: false, detail: 'value-differs' };
  }

  if (type === 'compare' || type === 'compare-yesno') {
    let facts = checks.filter(f => qMeasure(f));
    if (facts.length < 2) {
      const qWords = new Set(clean(query).toLowerCase().match(/[a-z]+/g) || []);
      facts = (checkFacts || []).filter(f => f.relation === 'quantity' && qMeasure(f) &&
        normKey(f.subject).split(' ').every(w => qWords.has(w)));
    }
    if (facts.length < 2) return { agree: false, detail: 'compare-facts-missing' };
    const a = qMeasure(facts[0]), b = qMeasure(facts[1]);
    const parsed = parseCompareExpression(text);
    if (!parsed) return { agree: false, detail: 'compare-expression-missing' };
    const leftIsA = measureEqual(a, parsed.left, a.exp), leftIsB = measureEqual(b, parsed.left, b.exp);
    const rightIsA = measureEqual(a, parsed.right, a.exp), rightIsB = measureEqual(b, parsed.right, b.exp);
    if (!((leftIsA && rightIsB) || (leftIsB && rightIsA))) return { agree: false, detail: 'compare-operands-differ' };
    const cmp = ratCmp(baseRat(a, a.exp), baseRat(b, b.exp));
    const expected = leftIsA ? (cmp > 0 ? '>' : cmp < 0 ? '<' : '=') : (cmp < 0 ? '>' : cmp > 0 ? '<' : '=');
    return parsed.op === expected ? { agree: true, detail: 'compare-order-agrees' } : { agree: false, detail: 'compare-sign-differs' };
  }

  if (type === 'convert' || type === 'convert-subject') {
    let sourceMeasure = null, targetInfo = null;
    if (type === 'convert') {
      const source = parseAmountAndUnit(String(question?.rawAmount ?? '') + ' ' + String(question?.sourceLabel || question?.sourceUnit || ''));
      targetInfo = parseUnitToken(question?.targetUnit || question?.targetLabel || '');
      if (source && source.known) sourceMeasure = { num: source.amount, unit: source.unitLabel || '', exp: source.exp, family: source.family };
    } else {
      const fact = checks[0];
      sourceMeasure = qMeasure(fact);
      targetInfo = parseUnitToken(question?.targetUnit || question?.targetLabel || '');
    }
    if (!targetInfo && question?.targetLabel) targetInfo = parseUnitToken(question.targetLabel);
    if (!sourceMeasure || !targetInfo) return { agree: false, detail: 'conversion-missing' };
    if (sourceMeasure.family && sourceMeasure.family !== targetInfo.family) return { agree: false, detail: 'conversion-family-differs' };
    const shift = (Number.isFinite(sourceMeasure.exp) ? sourceMeasure.exp : targetInfo.exp) - targetInfo.exp;
    const converted = shiftDecimalString(sourceMeasure.num, shift);
    const result = resultAfterIsOrEq(text);
    const parsed = parseMeasure(result);
    if (!converted || !parsed) return { agree: false, detail: 'conversion-result-missing' };
    const expectedMeasure = { num: converted, unit: targetInfo.label };
    return measureEqual(expectedMeasure, parsed, targetInfo.exp)
      ? { agree: true, detail: 'conversion-agrees-through-second-order' }
      : { agree: false, detail: 'conversion-result-differs' };
  }

  if (type === 'difference' || type === 'total' || type === 'how-many-more') {
    const facts = checks.filter(f => qMeasure(f));
    const prefixText = text.includes('=') ? clean(text.slice(0, text.lastIndexOf('='))) : '';
    const parsedOperands = [...prefixText.matchAll(/(-?\d+(?:\.\d+)?\s+[a-zA-Z]+)/g)].map(m => measureFromText(m[1])).filter(Boolean);
    const valueOperands = (Array.isArray(inference?.values) ? inference.values : []).map(measureFromText).filter(Boolean);
    let allOperands = [];
    if (valueOperands.length >= 2) allOperands = valueOperands;
    else if (parsedOperands.length >= 2) allOperands = parsedOperands;
    else if (facts.length >= 2) allOperands = facts.map(qMeasure).filter(Boolean);
    if (allOperands.length < 2) return { agree: false, detail: 'arithmetic-facts-missing' };
    const a = allOperands[0]; const b = allOperands[1];
    if (a.family !== b.family) return { agree: false, detail: 'arithmetic-families-differ' };
    const prefix = text.includes('=') ? clean(text.slice(0, text.lastIndexOf('='))) : '';
    if (prefix) {
      const operands = [...prefix.matchAll(/(-?\d+(?:\.\d+)?\s+[a-zA-Z]+)/g)].map(m => parseMeasure(m[1]));
      if (operands.length >= 2) {
        const okA = measureEqual(operands[0], a, a.exp) && measureEqual(operands[1], b, b.exp);
        const okB = measureEqual(operands[0], b, b.exp) && measureEqual(operands[1], a, a.exp);
        if (!okA && !okB) return { agree: false, detail: 'arithmetic-operands-differ' };
      }
    }
    const resultText = primaryResultText(inference?.answer || text, inference?.working || text);
    const primaryResult = parseMeasure(resultText);
    if (!primaryResult) return { agree: false, detail: 'arithmetic-result-missing' };
    const ar = baseRat(a, a.exp), br = baseRat(b, b.exp);
    if (!ar || !br) return { agree: false, detail: 'arithmetic-value-missing' };
    let computed;
    if (type === 'total') {
      computed = allOperands.map(o => baseRat(o, o.exp)).reduce((acc, r) => acc ? ratAdd(acc, r) : r, null);
    } else {
      computed = ratCmp(ar, br) >= 0 ? ratSub(ar, br) : ratSub(br, ar);
    }
    const info = scaleInfo(primaryResult);
    const primaryBase = baseRat(primaryResult, info.known ? undefined : a.exp);
    if (!primaryBase) return { agree: false, detail: 'arithmetic-result-unreadable' };
    if (info.family === 'count' && normUnit(primaryResult.unit) !== normUnit(a.unit) && normUnit(primaryResult.unit) !== normUnit(b.unit)) {
      return { agree: false, detail: 'arithmetic-unit-differs' };
    }
    return ratEq(computed, primaryBase)
      ? { agree: true, detail: 'arithmetic-agrees-through-smaller-unit' }
      : { agree: false, detail: 'arithmetic-result-differs' };
  }

  return { agree: false, detail: 'unsupported-quantity-check' };
}

// --- percent second path: multiply/divide through the alternate order -------

function baseMeasureOfPercentFact(fact) {
  if (!fact) return null;
  if (fact.relation === 'quantity' && fact.quantityKnown !== false) {
    return qMeasure(fact);
  }
  if (fact.relation === 'percent-base') {
    return { num: String(fact.percentValue), unit: fact.percentUnit || '', exp: 0, family: fact.percentUnit ? (parseUnitToken(fact.percentUnit)?.family || 'scalar') : 'scalar', raw: fact.object || '' };
  }
  return null;
}

function measureFromText(text) {
  const parsed = parseMeasure(text);
  if (!parsed) return null;
  const info = scaleInfo(parsed);
  return { ...parsed, exp: info.known ? info.exp : undefined, family: info.family };
}

function sameMeasureValue(expectedRat, primaryText, unitHint = '') {
  const parsed = parseMeasure(primaryResultText(primaryText));
  if (!parsed) return false;
  const info = scaleInfo(parsed, unitHint ? parseUnitToken(unitHint)?.exp : null);
  const base = baseRat(parsed, info.known ? undefined : parsed.exp);
  return ratEq(expectedRat, base);
}

function compareFormattedResult(expectedRat, primaryText) {
  const parsed = parseMeasure(primaryResultText(primaryText));
  if (!parsed) return false;
  const formatted = formatRat(expectedRat);
  if (!formatted) return false;
  const primaryNum = clean(parsed.num);
  const norm = s => {
    const r = decimalRat(s);
    return r ? formatRat(r) : s;
  };
  return norm(formatted) === norm(primaryNum);
}

export function verifyPercent({ query, inference, answerText, factIds, checkFacts }) {
  if (!inference || inference.inferred !== true) return { agree: false, detail: 'missing-percent-evidence' };
  const type = inference.type;
  const byId = new Map((checkFacts || []).map(f => [f.recordId, f]));
  const checks = [...new Set((factIds || []).filter(Boolean))].map(id => byId.get(id)).filter(Boolean);
  const text = clean(answerText || inference.answer || inference.working || '');
  const values = Array.isArray(inference.values) ? inference.values : [];

  const findFact = relation => checks.find(f => f && (Array.isArray(relation) ? relation.includes(f.relation) : f.relation === relation));
  const parseQ = inference.query || query || '';

  if (type === 'of') {
    const baseFact = findFact(['quantity', 'percent-base']);
    const base = baseMeasureOfPercentFact(baseFact) || (values[0] ? measureFromText(values[0]) : null);
    const pct = inference.percent != null ? String(inference.percent) : pctNumber(parseQ);
    const pctRat = decimalRat(pct), baseRatVal = base ? baseRat(base, base.exp) : null;
    if (!base || !pctRat || !baseRatVal) return { agree: false, detail: 'percent-of-missing' };
    const value = ratMul(ratDiv(baseRatVal, { n: 100n, d: 1n }), pctRat);
    return sameMeasureValue(value, values[1] || primaryResultText(text))
      ? { agree: true, detail: 'percent-of-agrees-through-alternate-order' }
      : { agree: false, detail: 'percent-of-result-differs' };
  }

  if (type === 'adjust' || type === 'relative' || type === 'after-change' || type === 'link-query') {
    let base = null, pct = null, direction = 'more';
    if (type === 'adjust') {
      base = baseMeasureOfPercentFact(findFact(['quantity', 'percent-base'])) || (values[0] ? measureFromText(values[0]) : null);
      pct = inference.percent != null ? String(inference.percent) : pctNumber(parseQ);
      const op = /\bminus\b|\bsubtract\b|\bless\b/i.test(parseQ) ? 'minus' : (/\bplus\b|\badd\b/i.test(parseQ) ? 'plus' : '');
      direction = op === 'minus' ? 'less' : 'more';
    } else if (type === 'relative') {
      base = baseMeasureOfPercentFact(findFact(['quantity', 'percent-base'])) || (values[0] ? measureFromText(values[0]) : null);
      pct = inference.percent != null ? String(inference.percent) : (pctNumber(parseQ) || pctNumber(text));
      direction = /\b(?:less|lighter|smaller|shorter|cheaper|minus)\b/i.test(parseQ) ? 'less' : 'more';
    } else if (type === 'link-query') {
      const link = findFact('percent-link');
      base = baseMeasureOfPercentFact(findFact(['quantity', 'percent-base']));
      pct = link?.percentValue != null ? String(link.percentValue) : (pctNumber(link?.wording || '') || pctNumber(text));
      direction = link?.percentDirection === 'less' ? 'less' : 'more';
    } else {
      const change = findFact('percent-change');
      base = baseMeasureOfPercentFact(findFact(['quantity', 'percent-base']));
      pct = change?.percentValue != null ? String(change.percentValue) : (pctNumber(change?.wording || '') || pctNumber(text));
      direction = change?.percentDirection === 'down' ? 'less' : 'more';
    }
    if (!base) base = values[0] ? measureFromText(values[0]) : null;
    if (!pct) pct = pctNumber(parseQ) || pctNumber(text);
    const pctRat = decimalRat(pct), baseVal = base ? baseRat(base, base.exp) : null;
    if (!base || !pctRat || !baseVal) return { agree: false, detail: 'percent-adjust-missing' };
    const factor = ratAdd({ n: 100n, d: 1n }, ratMul({ n: direction === 'less' ? -1n : 1n, d: 1n }, pctRat));
    const value = ratDiv(ratMul(baseVal, factor), { n: 100n, d: 1n });
    const primaryResult = values[1] || resultAfterIsOrEq(text);
    return sameMeasureValue(value, primaryResult)
      ? { agree: true, detail: 'percent-adjust-agrees-through-alternate-order' }
      : { agree: false, detail: 'percent-adjust-result-differs' };
  }

  if (type === 'change') {
    let from = null, to = null;
    const facts = checks.filter(f => baseMeasureOfPercentFact(f));
    if (facts.length >= 2) { from = baseMeasureOfPercentFact(facts[0]); to = baseMeasureOfPercentFact(facts[1]); }
    if (!from && values[0]) from = measureFromText(values[0]);
    if (!to && values[1]) to = measureFromText(values[1]);
    if (!from || !to) return { agree: false, detail: 'percent-change-missing' };
    const fr = baseRat(from, from.exp), tr = baseRat(to, to.exp);
    if (!fr || !tr || fr.n === 0n) return { agree: false, detail: 'percent-change-base-missing' };
    const ratio = ratSub(ratDiv(tr, fr), { n: 1n, d: 1n });
    const pctValue = ratMul(ratio, { n: 100n, d: 1n });
    const result = primaryResultText(text).replace(/%/g, '');
    const parsed = parseMeasure(result);
    if (!parsed || !compareFormattedResult(pctValue, parsed.num + ' %')) return { agree: false, detail: 'percent-change-result-differs' };
    return { agree: true, detail: 'percent-change-agrees-through-ratio-order' };
  }

  if (type === 'compare') {
    const m = /^is\s+(-?\d+(?:\.\d+)?)\s*(?:%|percent)\s+of\s+(.+?)\s+(more|greater|bigger|larger|less|smaller)\s+than\s+(.+)$/i.exec(parseQ.replace(/\?$/, '').trim());
    if (!m) return { agree: false, detail: 'percent-compare-query-missing' };
    const pct = decimalRat(m[1]);
    let base = measureFromText(m[2]);
    if (!base) {
      const baseKey = normKey(m[2]);
      const fact = checks.find(f => f && (f.relation === 'quantity' || f.relation === 'percent-base') &&
        (normKey(f.subject) === baseKey || baseKey.includes(normKey(f.subject)))) ||
        (checks.length === 1 ? checks[0] : null);
      base = baseMeasureOfPercentFact(fact);
    }
    const rhs = measureFromText(m[4]);
    if (!pct || !base || !rhs) return { agree: false, detail: 'percent-compare-operands-missing' };
    const lhsValue = ratMul(baseRat(base, base.exp), ratDiv(pct, { n: 100n, d: 1n }));
    const rhsValue = baseRat(rhs, rhs.exp);
    if (!lhsValue || !rhsValue) return { agree: false, detail: 'percent-compare-value-missing' };
    const cmp = ratCmp(lhsValue, rhsValue);
    const expected = cmp > 0 ? '>' : cmp < 0 ? '<' : '=';
    const op = inference.comparison || (/ > /.test(text) ? '>' : / < /.test(text) ? '<' : / = /.test(text) ? '=' : '');
    if (expected !== op) return { agree: false, detail: 'percent-compare-sign-differs' };
    const lhsScale = scaleInfo(base);
    const lhsDisplayNote = values[0] ? measureFromText(values[0]) : null;
    const lhsExpected = { num: formatRat(ratDiv(lhsValue, { n: pow10(lhsScale.exp), d: 1n })), unit: base.unit };
    if (lhsDisplayNote && !measureEqual(lhsDisplayNote, lhsExpected, lhsDisplayNote.exp)) {
      return { agree: false, detail: 'percent-compare-lhs-differs' };
    }
    return { agree: true, detail: 'percent-compare-agrees-through-sign' };
  }

  return { agree: false, detail: 'unsupported-percent-check' };
}

// --- time second path: check the newest matching fact in structured facts ---

function timeScopeMatches(factTime, mode, anchor) {
  const scope = factTime?.scope || '';
  if (anchor) return String(factTime?.anchor || '') === anchor;
  if (mode === 'past') return scope === 'past';
  if (mode === 'future') return scope === 'future';
  if (mode === 'current' || mode === 'now' || mode === 'present') return scope === 'current' || scope === 'ongoing';
  return true;
}

export function verifyTime({ timeFact, answerText, primaryFacts, timeFacts }) {
  if (!timeFact || timeFact.answered === false) return { agree: false, detail: 'missing-time-evidence' };
  const facts = primaryFacts || [];
  const timelineFacts = timeFacts?.facts || [];
  const ids = [...new Set((timeFact.factIds || []).filter(Boolean))];
  const timelineById = new Map(timelineFacts.map(f => [f.recordId, f]));
  const primaryById = new Map();
  for (const f of facts) if (f && f.recordId && !primaryById.has(f.recordId)) primaryById.set(f.recordId, f);

  if (timeFact.kind === 'order') {
    if (!ids.length) return { agree: false, detail: 'order-ids-missing' };
    for (const id of ids) {
      const primary = primaryById.get(id);
      const timeline = timelineById.get(id);
      if (!primary || !timeline) return { agree: false, detail: 'order-fact-missing' };
      if (normKey(primary.subject) !== normKey(timeline.subject) || normKey(primary.object) !== normKey(timeline.object) ||
        clean(primary.time?.label) !== clean(timeline.time?.label) ||
        String(primary.time?.scope || '') !== String(timeline.time?.scope || '') ||
        String(primary.time?.anchor || '') !== String(timeline.time?.anchor || '')) {
        return { agree: false, detail: 'order-time-fact-differs' };
      }
    }
    return { agree: true, detail: 'order-facts-match-newest-time-check' };
  }

  const evidence = timeFact.evidence || {};
  const time = timeFact.time || {};
  const subjectKey = evidence.subjectKey || (evidence.subject ? normKey(evidence.subject) : '');
  let relation = evidence.relation || '';
  if (relation === 'property') relation = '';
  const anchor = String(time.anchor || evidence.anchor || '').toLowerCase();
  const mode = time.kind || evidence.questionMode || '';
  let candidates = facts.filter(f => {
    if (!f || f.relation === 'comparison' || f.relation === 'category' || f.relation === 'category-property' || f.relation === 'percent-link' || f.relation === 'percent-change') return false;
    if (subjectKey && normKey(f.subject) !== subjectKey) return false;
    if (relation && f.relation !== relation) return false;
    if (!timeScopeMatches(f.time, mode, anchor)) return false;
    return true;
  });
  if (!candidates.length) {
    const idsSet = new Set(ids);
    candidates = facts.filter(f => idsSet.has(f.recordId));
  }
  if (!candidates.length) return { agree: false, detail: 'newest-time-fact-missing' };
  const newest = candidates[candidates.length - 1];
  const timelineFact = ids.map(id => timelineById.get(id)).find(Boolean) ||
    [...timelineById.values()].find(f => normKey(f.subject) === normKey(newest.subject) && f.relation === newest.relation &&
      timeScopeMatches(f.time, mode, anchor));
  if (!timelineFact) return { agree: false, detail: 'time-timeline-fact-missing' };
  if (normKey(newest.subject) !== normKey(timelineFact.subject) || normKey(newest.object) !== normKey(timelineFact.object) ||
    String(newest.relation) !== String(timelineFact.relation) ||
    clean(newest.time?.label) !== clean(timelineFact.time?.label) ||
    String(newest.time?.scope || '') !== String(timelineFact.time?.scope || '') ||
    String(newest.time?.anchor || '') !== String(timelineFact.time?.anchor || '')) {
    return { agree: false, detail: 'newest-time-fact-differs' };
  }
  const _combined = normKey(String(newest.object || '') + ' ' + String(newest.time?.label || ''));
  if (clean(answerText) && clean(newest.wording) && normKey(answerText) !== normKey(newest.wording) &&
    normKey(answerText) !== normKey(timelineFact.wording) && normKey(answerText) !== normKey(newest.object) &&
    normKey(answerText) !== _combined) {
    return { agree: false, detail: 'time-answer-text-differs' };
  }
  return { agree: true, detail: 'time-match-and-newest-fact-agree' };
}

export function runSelfCheck({ route, query, answerText, inference, factIds, question, primaryFacts, checkFacts, timeFacts, timeFact }) {
  const names = SELFCHECK_PATH_NAMES[route];
  if (!names) return null;
  let result;
  if (route === 'comparison') result = verifyComparison({ inference, factIds, primaryFacts, checkFacts });
  else if (route === 'quantity') result = verifyQuantity({ query, inference, answerText, factIds, question, checkFacts });
  else if (route === 'percent') result = verifyPercent({ query, inference, answerText, factIds, checkFacts });
  else result = verifyTime({ timeFact, answerText, primaryFacts, timeFacts });
  return {
    checked: true, route, agree: !!result.agree, detail: result.detail || '',
    firstPath: names[0], secondPath: names[1],
    first: answerText || '', second: result.agree ? (answerText || '') : (result.detail || '')
  };
}
