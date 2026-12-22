// Loose numbers and bounds: about / roughly / around, at least, at most / up to / less than.
// Stored facts keep the owner's marker word. Direct answers reuse the owner's
// wording. Derived answers use one fixed marker per kind: about, at least, at most.
// Arithmetic uses exact decimal integers. Bounds are never turned into exact values.

import { parseAmountAndUnit, normalizeDecimal, subjectKey, shiftDecimal } from './quantities.js';
import { parsePercentQuestion } from './percent.js';

const MARKERS = [
  ['no more than', 'upper'], ['not more than', 'upper'],
  ['no less than', 'lower'], ['not less than', 'lower'],
  ['at most', 'upper'], ['at least', 'lower'],
  ['more than', 'lower'], ['less than', 'upper'],
  ['up to', 'upper'], ['over', 'lower'], ['under', 'upper'],
  ['approximately', 'about'], ['close to', 'about'],
  ['roughly', 'about'], ['around', 'about'], ['approx.', 'about'], ['approx', 'about'],
  ['about', 'about']
].sort((a, b) => b[0].length - a[0].length);

const MARKER_RE = new RegExp('\\b(' + MARKERS.map(m => m[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'i');
const CANON = { about: 'about', lower: 'at least', upper: 'at most' };

const TIME_UNITS = {
  second: ['seconds', 1], seconds: ['seconds', 1], sec: ['seconds', 1], secs: ['seconds', 1],
  minute: ['minutes', 60], minutes: ['minutes', 60], min: ['minutes', 60], mins: ['minutes', 60],
  hour: ['hours', 3600], hours: ['hours', 3600], hr: ['hours', 3600], hrs: ['hours', 3600],
  day: ['days', 86400], days: ['days', 86400], week: ['weeks', 604800], weeks: ['weeks', 604800]
};

const SCALES = {
  mass: { g: 1, kg: 1000 },
  length: { cm: 1, m: 100, km: 100000 },
  volume: { ml: 1, litres: 1000 },
  duration: { seconds: 1, minutes: 60, hours: 3600, days: 86400, weeks: 604800 },
  count: {}, number: {}
};

const EVENT_VERBS = new Set(['came', 'went', 'arrived', 'left', 'stayed', 'passed', 'failed', 'joined', 'attended', 'applied', 'signed', 'responded', 'called', 'visited', 'voted', 'registered']);
const IRREGULAR_SINGULAR = { people: 'person', children: 'child', mice: 'mouse', geese: 'goose', men: 'man', women: 'woman', teeth: 'tooth', feet: 'foot' };

function surface(text) {
  return String(text ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s"'`]+|[\s"'`?.!,;:]+$/g, '')
    .trim();
}
function lower(text) { return surface(text).toLowerCase(); }
function lowerFirst(text) { const s = surface(text); return s ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
function upperFirst(text) { const s = surface(text); return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
function singularWord(word) {
  const w = lower(word);
  if (IRREGULAR_SINGULAR[w]) return IRREGULAR_SINGULAR[w];
  if (w.endsWith('ies') && w.length > 3) return w.slice(0, -3) + 'y';
  if (/(?:ses|xes|zes|ches|shes)$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !/(?:ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

function markerInfo(word) {
  const w = lower(word);
  const hit = MARKERS.find(m => m[0] === w);
  const kind = hit ? hit[1] : 'about';
  return { marker: kind, word: w, canon: CANON[kind] };
}

function findMarker(text) {
  const m = MARKER_RE.exec(text);
  if (!m) return null;
  const info = markerInfo(m[1]);
  return { ...info, index: m.index };
}

function parseTimeUnit(text) {
  const key = lower(text);
  const hit = TIME_UNITS[key];
  return hit ? { family: 'duration', unitKey: hit[0], unitLabel: key, factor: hit[1] } : null;
}

function unitInfoFor(family, unitKey) {
  if (!family) return null;
  if (family === 'count' || family === 'number') return { family, factor: 1 };
  const factor = (SCALES[family] || {})[unitKey];
  return factor ? { family, factor } : null;
}

function factorFor(op) {
  const info = unitInfoFor(op.family, op.unitKey);
  if (info) return info.factor;
  if (op.family === 'duration' && TIME_UNITS[lower(op.unitLabel)]) return TIME_UNITS[lower(op.unitLabel)][1];
  return 1;
}

// --- exact decimal helpers -------------------------------------------------

function decParts(value) {
  const s = normalizeDecimal(String(value ?? ''));
  if (s == null) return null;
  const neg = s.startsWith('-');
  const body = neg ? s.slice(1) : s;
  const [i, f = ''] = body.split('.');
  return { neg, n: BigInt(i + f), scale: f.length };
}
function partsToDec(n, scale, neg = false) {
  let digits = n.toString();
  if (scale > 0) {
    digits = digits.padStart(scale + 1, '0');
    digits = digits.slice(0, -scale) + '.' + digits.slice(-scale);
  }
  const out = normalizeDecimal(digits) || '0';
  return (neg && out !== '0' ? '-' : '') + out;
}
function decAdd(a, b) {
  const x = decParts(a), y = decParts(b);
  if (!x || !y) return null;
  const scale = Math.max(x.scale, y.scale);
  const xv = (x.neg ? -x.n : x.n) * (10n ** BigInt(scale - x.scale));
  const yv = (y.neg ? -y.n : y.n) * (10n ** BigInt(scale - y.scale));
  const sum = xv + yv;
  return partsToDec(sum < 0n ? -sum : sum, scale, sum < 0n);
}
function decSub(a, b) {
  const x = decParts(a), y = decParts(b);
  if (!x || !y) return null;
  const scale = Math.max(x.scale, y.scale);
  const xv = (x.neg ? -x.n : x.n) * (10n ** BigInt(scale - x.scale));
  const yv = (y.neg ? -y.n : y.n) * (10n ** BigInt(scale - y.scale));
  const diff = xv - yv;
  return partsToDec(diff < 0n ? -diff : diff, scale, diff < 0n);
}
function decAbsSub(a, b) {
  const x = decParts(a), y = decParts(b);
  if (!x || !y) return null;
  const scale = Math.max(x.scale, y.scale);
  const xv = x.n * (10n ** BigInt(scale - x.scale));
  const yv = y.n * (10n ** BigInt(scale - y.scale));
  const d = xv - yv;
  return partsToDec(d < 0n ? -d : d, scale, false);
}
function decCmp(a, b) {
  const x = decParts(a), y = decParts(b);
  if (!x || !y) return null;
  const scale = Math.max(x.scale, y.scale);
  const xv = (x.neg ? -x.n : x.n) * (10n ** BigInt(scale - x.scale));
  const yv = (y.neg ? -y.n : y.n) * (10n ** BigInt(scale - y.scale));
  return xv === yv ? 0 : (xv < yv ? -1 : 1);
}
function decMul(a, b) {
  const x = decParts(a), y = decParts(b);
  if (!x || !y) return null;
  const neg = x.neg !== y.neg;
  return partsToDec(x.n * y.n, x.scale + y.scale, neg);
}
function decMulInt(a, factor) {
  return decMul(a, String(factor));
}
function decDivInt(a, factor, maxPlaces = 6) {
  const x = decParts(a);
  if (!x || !factor) return null;
  const den = BigInt(factor) * (10n ** BigInt(x.scale));
  let n = x.n;
  const neg = x.neg;
  let whole = n / den;
  let rem = n % den;
  if (!rem) return partsToDec(whole, 0, neg);
  let digits = '';
  for (let i = 0; i < maxPlaces && rem; i++) {
    rem *= 10n;
    digits += (rem / den).toString();
    rem %= den;
  }
  const text = whole.toString() + '.' + digits;
  return (neg ? '-' : '') + (normalizeDecimal(text) || '0');
}
function convertValue(amount, fromOp, toOp) {
  const ff = factorFor(fromOp), ft = factorFor(toOp);
  if (!ff || !ft) return null;
  const scaled = decMulInt(amount, ff);
  if (ff === ft) return normalized(amount);
  return decDivInt(scaled, ft);
}
function normalized(v) { return normalizeDecimal(String(v ?? '')); }
function percentOf(amount, pct) {
  const product = decMul(amount, pct);
  if (product == null) return null;
  return normalized(shiftDecimal(product, -2));
}

// --- facts -----------------------------------------------------------------

function parseLooseAmount(text) {
  let s = surface(text);
  if (!s) return null;
  let mk = null, rest = null;
  for (const [word, kind] of MARKERS) {
    if (s.toLowerCase().startsWith(word + ' ')) {
      mk = markerInfo(word);
      rest = s.slice(word.length).trim();
      break;
    }
  }
  if (!mk) {
    const orso = /^(\d+(?:\.\d+)?)\s+or\s+so(?:\s+(.+))?$/i.exec(s);
    if (!orso) return null;
    mk = markerInfo('about');
    rest = orso[1] + (orso[2] ? ' ' + orso[2] : '');
  }
  const m = /^(\d+(?:\.\d+)?)(?:\s+(.+))?$/i.exec(rest);
  if (!m) return null;
  const amount = normalizeDecimal(m[1]);
  const unitPart = m[2] ? lower(m[2]) : '';
  if (!unitPart) {
    return { ...mk, amount, family: 'number', unitKey: null, unitLabel: null, itemKey: null, itemLabel: null, display: mk.word + ' ' + amount, numericDisplay: amount };
  }
  const time = parseTimeUnit(unitPart);
  if (time) {
    const label = unitPart;
    return { ...mk, amount, family: 'duration', unitKey: time.unitKey, unitLabel: label, itemKey: null, itemLabel: null, display: mk.word + ' ' + amount + ' ' + label, numericDisplay: amount + ' ' + label };
  }
  const parsed = parseAmountAndUnit(amount + ' ' + unitPart);
  if (!parsed || !parsed.known) return null;
  const label = parsed.family === 'count' ? parsed.itemLabel : parsed.unitLabel;
  return {
    ...mk, amount, family: parsed.family, unitKey: parsed.unitKey, unitLabel: parsed.unitLabel,
    itemKey: parsed.itemKey, itemLabel: parsed.itemLabel,
    display: mk.word + ' ' + amount + ' ' + label,
    numericDisplay: amount + ' ' + label
  };
}

function looseFromText(text) {
  return parseLooseAmount(text);
}

function factFromLoose(subject, loose, wording, extra = {}) {
  const cleanSubject = lower(subject);
  if (!cleanSubject || !loose) return null;
  return {
    subject: cleanSubject,
    relation: 'estimate',
    object: loose.display,
    wording: lowerFirst(wording),
    kind: 'statement',
    subjectKey: subjectKey(cleanSubject),
    estimateMarker: loose.marker,
    estimateWord: loose.word,
    estimateCanon: loose.canon,
    estimateAmount: loose.amount,
    estimateFamily: loose.family,
    estimateUnit: loose.unitKey || null,
    estimateUnitLabel: loose.unitLabel || null,
    estimateItemKey: loose.itemKey || null,
    estimateItemLabel: loose.itemLabel || null,
    estimateEventKey: extra.eventKey || null
  };
}

function bareSubjectFor(loose) {
  if (loose.family === 'mass') return 'the weight';
  if (loose.family === 'length') return 'the distance';
  if (loose.family === 'volume') return 'the volume';
  if (loose.family === 'duration') return 'the time';
  if (loose.family === 'count') return 'the ' + (loose.itemLabel || 'count');
  return 'the number';
}

function subjectBeforeMarker(before, loose) {
  let m;
  if ((m = /^(.+?)\s+weighs$/i.exec(before))) return m[1];
  if ((m = /^(.+?)\s+has\s+a\s+(?:weight|mass)\s+of$/i.exec(before))) return m[1];
  if ((m = /^(.+?)\s+(?:lasts(?:\s+for)?|takes)$/i.exec(before))) return m[1];
  if ((m = /^(.+?)\s+(?:holds|contains|has|have)$/i.exec(before))) return m[1];
  if ((m = /^(.+?)\s+(?:is|are|was|were)$/i.exec(before))) return m[1];
  return null;
}

export function parseEstimateStatement(text) {
  const raw = String(text ?? '').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
  const wording = surface(raw);
  if (!wording || /\?\s*$/.test(raw)) return null;
  if (/^(?:what|which|where|when|who|whom|whose|why|how|is|are|was|were|do|does|did|could|would|should|will|can|has|have)\b/i.test(wording)) return null;
  if (!findMarker(wording)) return null;

  // there are / there is forms
  let m;
  if ((m = /^there\s+(?:are|is)\s+(.+?)\s+in\s+(.+)$/i.exec(wording))) {
    const loose = parseLooseAmount(m[1]);
    if (loose) return factFromLoose(m[2], loose, wording);
  }
  if ((m = /^there\s+(?:are|is)\s+(.+)$/i.exec(wording))) {
    const loose = parseLooseAmount(m[1]);
    if (loose) return factFromLoose(bareSubjectFor(loose), loose, wording);
  }

  // Leading marker: event count, "of" phrase, or bare amount.
  if (MARKERS.some(([word]) => wording.toLowerCase().startsWith(word + ' '))) {
    const mk = findMarker(wording);
    const after = wording.slice(mk.index + mk.word.length).trim();
    const num = /^(\d+(?:\.\d+)?)\s+(.+)$/i.exec(after);
    if (num) {
      const amount = normalizeDecimal(num[1]);
      const tokens = num[2].split(/\s+/);
      // Event count: a loose count followed by an event verb.
      for (let i = 1; i < tokens.length; i++) {
        const token = lower(tokens[i]);
        if (!EVENT_VERBS.has(token)) continue;
        const itemPhrase = tokens.slice(0, i).join(' ');
        const parsed = parseAmountAndUnit(amount + ' ' + itemPhrase);
        if (parsed && parsed.known && parsed.family === 'count') {
          const loose = {
            ...mk, amount, family: 'count', unitKey: parsed.unitKey, unitLabel: parsed.itemLabel,
            itemKey: parsed.unitKey, itemLabel: parsed.itemLabel,
            display: mk.word + ' ' + amount + ' ' + parsed.itemLabel,
            numericDisplay: amount + ' ' + parsed.itemLabel
          };
          return factFromLoose(parsed.itemLabel + ' ' + token, loose, wording, { eventKey: token });
        }
      }
    }
    const of = /^(.+?)\s+of\s+(.+)$/i.exec(wording);
    if (of) {
      const left = parseLooseAmount(of[1]);
      if (left && left.family !== 'number' && left.family !== 'count') return factFromLoose(of[2], left, wording);
    }
    const bare = parseLooseAmount(wording);
    if (bare) return factFromLoose(bareSubjectFor(bare), bare, wording);
    return null;
  }

  // Subject followed by a loose amount.
  const mk = findMarker(wording);
  if (!mk || mk.index <= 0) return null;
  const before = wording.slice(0, mk.index).trim();
  let tail = wording.slice(mk.index).trim();
  let loose = parseLooseAmount(tail);
  if (!loose) {
    const adj = /^(.+?)\s+(long|tall|high|wide|deep)$/i.exec(tail);
    if (adj) loose = parseLooseAmount(adj[1]);
  }
  if (!loose) return null;
  const subject = subjectBeforeMarker(before, loose);
  if (!subject) return null;
  return factFromLoose(subject, loose, wording);
}

// --- conflicts -------------------------------------------------------------

function estimateFacts(facts) {
  return (facts || []).filter(f => f && f.relation === 'estimate' && f.estimateMarker && typeof f.estimateAmount === 'string');
}

function estimateTargetKey(f) {
  return [
    f.subjectKey || subjectKey(f.subject || ''),
    f.estimateFamily || '',
    f.estimateFamily === 'count' ? (f.estimateItemKey || '') : '',
    f.estimateEventKey || ''
  ].join('|');
}

function estimateOperandFromFact(f) {
  const family = f.estimateFamily;
  const unitKey = f.estimateUnit || null;
  return {
    marker: f.estimateMarker, amount: f.estimateAmount, family, unitKey,
    unitLabel: f.estimateUnitLabel || null, itemKey: f.estimateItemKey || null,
    itemLabel: f.estimateItemLabel || null, ownerWord: f.estimateWord || f.estimateMarker
  };
}

export function estimateConflict(facts, candidate) {
  if (!candidate) return null;
  const candIsEstimate = candidate.relation === 'estimate';
  if (!candIsEstimate && candidate.relation !== 'quantity') return null;
  if (candIsEstimate) {
    const cand = candidate;
    const candOp = estimateOperandFromFact(cand);
    const candScale = factorFor(candOp);
    const candBase = decMulInt(cand.estimateAmount, candScale);
    const candKey = estimateTargetKey(cand);
    for (const f of facts || []) {
      if (!f) continue;
      if (f.relation === 'quantity' && f.quantityKnown && f.subjectKey === cand.subjectKey &&
          f.quantityFamily === cand.estimateFamily &&
          (cand.estimateFamily !== 'count' || f.quantityItem === cand.estimateItemKey)) {
        const qOp = { family: f.quantityFamily, unitKey: f.quantityUnit, unitLabel: f.quantityUnitLabel };
        const qBase = decMulInt(f.quantityValue, factorFor(qOp));
        if (cand.estimateMarker === 'lower' && decCmp(candBase, qBase) > 0) return { existing: f };
        if (cand.estimateMarker === 'upper' && decCmp(candBase, qBase) < 0) return { existing: f };
        continue;
      }
      if (f.relation !== 'estimate') continue;
      if (estimateTargetKey(f) !== candKey) continue;
      if (cand.estimateMarker === 'about' || f.estimateMarker === 'about') continue;
      const fOp = estimateOperandFromFact(f);
      const fBase = decMulInt(f.estimateAmount, factorFor(fOp));
      if (cand.estimateMarker === 'lower' && f.estimateMarker === 'upper' && decCmp(candBase, fBase) > 0) return { existing: f };
      if (cand.estimateMarker === 'upper' && f.estimateMarker === 'lower' && decCmp(candBase, fBase) < 0) return { existing: f };
    }
    return null;
  }
  // An exact quantity stated against an existing bound: refuse when it lies outside.
  const q = candidate;
  if (!q.quantityKnown) return null;
  const qOp = { family: q.quantityFamily, unitKey: q.quantityUnit, unitLabel: q.quantityUnitLabel };
  const qBase = decMulInt(q.quantityValue, factorFor(qOp));
  const qKey = [q.subjectKey || subjectKey(q.subject || ''), q.quantityFamily || '', q.quantityFamily === 'count' ? (q.quantityItem || '') : '', ''].join('|');
  for (const f of facts || []) {
    if (!f || f.relation !== 'estimate' || f.estimateMarker === 'about') continue;
    if (estimateTargetKey(f) !== qKey) continue;
    const fBase = decMulInt(f.estimateAmount, factorFor(estimateOperandFromFact(f)));
    if (f.estimateMarker === 'lower' && decCmp(qBase, fBase) < 0) return { existing: f };
    if (f.estimateMarker === 'upper' && decCmp(qBase, fBase) > 0) return { existing: f };
  }
  return null;
}

export function estimateConflictMessage(candidate, conflict) {
  const existing = conflict.existing.fact?.wording || conflict.existing.wording || '';
  const incoming = candidate.wording || '';
  if (existing && incoming) return upperFirst(existing) + '\n' + upperFirst(incoming);
  return upperFirst(incoming) + '.';
}

// --- operands --------------------------------------------------------------

function operandFromEstimateFact(f) {
  const family = f.estimateFamily;
  const unitLabel = f.estimateUnitLabel || f.estimateItemLabel || null;
  const amount = f.estimateAmount;
  const numericDisplay = amount + (unitLabel ? ' ' + unitLabel : '');
  return {
    status: 'ok', rough: true, isEstimate: true, marker: f.estimateMarker,
    amount, family, unitKey: f.estimateUnit || null, unitLabel,
    itemKey: f.estimateItemKey || null, itemLabel: f.estimateItemLabel || null,
    ownerWord: f.estimateWord || f.estimateMarker, display: (f.estimateWord || CANON[f.estimateMarker]) + ' ' + numericDisplay,
    canonicalDisplay: CANON[f.estimateMarker] + ' ' + numericDisplay,
    numericDisplay, subjectLabel: f.subject, recordId: f.recordId || null, fact: f, literal: false
  };
}

function operandFromQuantityFact(f) {
  if (!f.quantityKnown) return { status: 'unknown', rough: false, fact: f };
  const unitLabel = f.quantityFamily === 'count' ? (f.quantityItemLabel || f.quantityUnitLabel) : f.quantityUnitLabel;
  return {
    status: 'ok', rough: false, isEstimate: false, marker: 'exact',
    amount: f.quantityValue, family: f.quantityFamily, unitKey: f.quantityUnit, unitLabel,
    itemKey: f.quantityItem || null, itemLabel: f.quantityItemLabel || null,
    display: f.object, canonicalDisplay: f.object, numericDisplay: f.object,
    subjectLabel: f.subject, recordId: f.recordId || null, fact: f, literal: false
  };
}

function operandFromLoose(loose) {
  const unitLabel = loose.family === 'count' ? loose.itemLabel : loose.unitLabel;
  const numericDisplay = loose.amount + (unitLabel ? ' ' + unitLabel : '');
  return {
    status: 'ok', rough: true, isEstimate: true, marker: loose.marker,
    amount: loose.amount, family: loose.family, unitKey: loose.unitKey || null, unitLabel: unitLabel || null,
    itemKey: loose.itemKey ? singularWord(loose.itemKey) : null, itemLabel: loose.itemLabel || null,
    ownerWord: loose.word, display: loose.display, canonicalDisplay: loose.canon + ' ' + numericDisplay,
    numericDisplay, subjectLabel: null, recordId: null, fact: null, literal: true
  };
}

function operandFromExactLoose(parsed) {
  const unitLabel = parsed.family === 'count' ? parsed.itemLabel : parsed.unitLabel;
  const display = parsed.display || (parsed.amount + (unitLabel ? ' ' + unitLabel : ''));
  return {
    status: 'ok', rough: false, isEstimate: false, marker: 'exact',
    amount: parsed.amount, family: parsed.family, unitKey: parsed.unitKey || null, unitLabel: unitLabel || null,
    itemKey: parsed.itemKey || null, itemLabel: parsed.itemLabel || null,
    display, canonicalDisplay: display, numericDisplay: display,
    subjectLabel: null, recordId: null, fact: null, literal: true
  };
}

function exactLiteral(text) {
  const raw = lower(text);
  if (!raw) return null;
  const time = parseTimeUnit(raw.split(' ').slice(1).join(' '));
  const first = raw.split(' ')[0];
  if (time && /^\d+(?:\.\d+)?$/.test(first)) {
    const amount = normalizeDecimal(first);
    return { amount, family: 'duration', unitKey: time.unitKey, unitLabel: raw.split(' ').slice(1).join(' '), itemKey: null, itemLabel: null, display: amount + ' ' + raw.split(' ').slice(1).join(' ') };
  }
  const parsed = parseAmountAndUnit(raw);
  if (parsed && parsed.known) return parsed;
  if (/^\d+(?:\.\d+)?$/.test(raw)) return { amount: normalizeDecimal(raw), family: 'number', unitKey: null, unitLabel: null, itemKey: null, itemLabel: null, display: normalizeDecimal(raw) };
  return null;
}

function resolveOperand(facts, text, { family = null, itemKey = null } = {}) {
  const raw = surface(text);
  if (!raw) return { status: 'missing', rough: false };
  if (/%|\bpercent\b/i.test(raw)) return { status: 'percent', rough: false };
  if (findMarker(raw)) {
    const loose = parseLooseAmount(raw);
    if (loose) return operandFromLoose(loose);
    return { status: 'missing', rough: false };
  }
  const key = subjectKey(raw);
  const matches = (facts || []).filter(f => {
    if (!f) return false;
    if (f.relation === 'estimate') {
      const fk = f.subjectKey || subjectKey(f.subject || '');
      if (fk !== key) return false;
      if (family && family !== 'dimension' && f.estimateFamily !== family) return false;
      if (family === 'dimension' && !['length', 'duration'].includes(f.estimateFamily)) return false;
      if (itemKey && f.estimateFamily === 'count' && singularWord(f.estimateItemKey) !== singularWord(itemKey)) return false;
      return true;
    }
    if (f.relation === 'quantity' && typeof f.quantityFamily === 'string') {
      if ((f.subjectKey || subjectKey(f.subject || '')) !== key) return false;
      if (family && family !== 'dimension' && f.quantityFamily !== family) return false;
      if (family === 'dimension' && !['length', 'duration'].includes(f.quantityFamily)) return false;
      if (itemKey && f.quantityFamily === 'count' && singularWord(f.quantityItem) !== singularWord(itemKey)) return false;
      return true;
    }
    return false;
  });
  if (matches.length) {
    const f = matches[matches.length - 1];
    return f.relation === 'estimate' ? operandFromEstimateFact(f) : operandFromQuantityFact(f);
  }
  const lit = exactLiteral(raw);
  if (lit) return operandFromExactLoose(lit);
  return { status: 'missing', rough: false };
}

function canonicalDisplay(op) {
  if (!op.rough) return op.display;
  return op.canonicalDisplay || (CANON[op.marker] + ' ' + op.numericDisplay);
}

function resultDisplay(marker, amount, ref, labelOverride = null) {
  let unit = '';
  if (labelOverride != null) unit = labelOverride ? ' ' + labelOverride : '';
  else if (ref.family === 'count') {
    const label = ref.itemLabel || ref.unitLabel || '';
    unit = label ? ' ' + (normalized(amount) === '1' ? singularWord(label) : label) : '';
  } else if (ref.family !== 'number') {
    const label = ref.unitLabel || '';
    unit = label ? ' ' + label : '';
  }
  return CANON[marker] + ' ' + normalized(amount) + unit;
}

function convertInto(amount, fromOp, toOp) {
  return convertValue(amount, fromOp, toOp);
}

function compatible(a, b) {
  if (a.family !== b.family) return false;
  if (a.family === 'count' && a.itemKey !== b.itemKey) return false;
  return true;
}

function unitLabelFor(family, unitKey, fallback) {
  if (fallback) return fallback;
  if (family === 'duration' && TIME_UNITS[unitKey]) return TIME_UNITS[unitKey][0];
  return unitKey || '';
}

// --- question parsing ------------------------------------------------------

function cleanQuestion(text) {
  return String(text ?? '').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim().replace(/^[\s"'`]+|[\s"'`?.!,;:]+$/g, '').trim();
}

function parseTargetUnit(text) {
  const raw = lower(text);
  const time = parseTimeUnit(raw);
  if (time) return { family: 'duration', unitKey: time.unitKey, label: time.unitLabel };
  const parsed = parseAmountAndUnit('1 ' + raw);
  if (parsed && parsed.known && parsed.unitKey) {
    return { family: parsed.family, unitKey: parsed.unitKey, label: parsed.unitLabel || parsed.itemLabel || raw };
  }
  const simple = raw.split(/\s+/)[0];
  if (raw === simple && TIME_UNITS[simple]) {
    const t = TIME_UNITS[simple];
    return { family: 'duration', unitKey: t[0], label: simple };
  }
  return null;
}

export function parseEstimateQuestion(text) {
  const wording = cleanQuestion(text);
  if (!wording) return null;
  let m;
  if (/%|\bpercent\b/i.test(wording)) {
    const pq = parsePercentQuestion(wording);
    if (pq) return { type: 'percent', percentQuestion: pq, wording };
  }

  // Conversions with known target units.
  if ((m = /^how many (.+?) (?:are|is) (?:there\s+)?(?:in|equal to)\s+(.+)$/i.exec(wording))) {
    const target = parseTargetUnit(m[1]);
    if (target && target.family !== 'count' && target.family !== 'number') return { type: 'convert', mode: 'literal', source: m[2], target, wording };
  }
  if ((m = /^how many (.+?) in (.+)$/i.exec(wording))) {
    const target = parseTargetUnit(m[1]);
    if (target && target.family !== 'count' && target.family !== 'number' && !/\b(?:are|is|does|do|have|has)\b/i.test(m[1])) return { type: 'convert', mode: 'literal', source: m[2], target, wording };
  }
  if ((m = /^convert\s+(.+?)\s+(?:to|into)\s+(.+)$/i.exec(wording))) {
    const target = parseTargetUnit(m[2]);
    if (target) return { type: 'convert', mode: 'literal', source: m[1], target, wording };
  }
  if ((m = /^what is (.+?) in (.+)$/i.exec(wording))) {
    const target = parseTargetUnit(m[2]);
    if (target) return { type: 'convert', mode: 'literal', source: m[1], target, wording };
  }
  if ((m = /^how many (.+?) does (.+?)\s+(weigh|hold|contain|last|take)$/i.exec(wording))) {
    const target = parseTargetUnit(m[1]);
    if (target) {
      const verb = lower(m[3]);
      const family = verb === 'weigh' ? 'mass' : verb === 'hold' || verb === 'contain' ? 'volume' : 'duration';
      return { type: 'convert', mode: 'subject', subject: m[2], sourceFamily: family, target, wording };
    }
  }
  if ((m = /^how much does (.+?) weigh in (.+)$/i.exec(wording))) {
    const target = parseTargetUnit(m[2]);
    if (target) return { type: 'convert', mode: 'subject', subject: m[1], sourceFamily: 'mass', target, wording };
  }
  if ((m = /^how much does (.+?) (?:hold|contain) in (.+)$/i.exec(wording))) {
    const target = parseTargetUnit(m[2]);
    if (target) return { type: 'convert', mode: 'subject', subject: m[1], sourceFamily: 'volume', target, wording };
  }
  if ((m = /^how long (?:is|does) (.+?)\s+(?:last\s+|take\s+)?in (.+)$/i.exec(wording))) {
    const target = parseTargetUnit(m[2]);
    if (target) return { type: 'convert', mode: 'subject', subject: m[1], sourceFamily: 'dimension', target, wording };
  }

  // Total and difference questions.
  if ((m = /^what is (?:the )?difference(?: in (weight|mass|length|volume|time|duration))? between (.+?) and (.+)$/i.exec(wording))) {
    const cue = m[1] ? lower(m[1]) : null;
    const family = cue === 'weight' || cue === 'mass' ? 'mass' : (cue === 'time' ? 'duration' : cue);
    return { type: 'difference', family, subjects: [m[2], m[3]], wording };
  }
  if ((m = /^how much (heavier|lighter|longer|shorter) is (.+?) than (.+)$/i.exec(wording))) {
    const cue = lower(m[1]);
    const family = cue === 'heavier' || cue === 'lighter' ? 'mass' : 'dimension';
    return { type: 'difference', family, cue, subjects: [m[2], m[3]], wording };
  }
  if ((m = /^how much more does (.+?)\s+(weigh|hold)\s+than (.+)$/i.exec(wording))) {
    return { type: 'difference', family: lower(m[2]) === 'weigh' ? 'mass' : 'volume', cue: 'more', subjects: [m[1], m[3]], wording };
  }
  if ((m = /^how many more (.+?) does (.+?)\s+(?:have|hold|contain)\s+than (.+)$/i.exec(wording))) {
    const item = lower(m[1]);
    return { type: 'difference', family: 'count', itemKey: singularWord(item.split(/\s+/).pop()), itemLabel: item, cue: 'more', subjects: [m[2], m[3]], wording };
  }
  if ((m = /^what is (.+?)\s+minus\s+(.+)$/i.exec(wording))) {
    return { type: 'difference', family: null, subjects: [m[1], m[2]], wording };
  }
  if ((m = /^what is (?:the )?(?:total|combined) (?:weight|mass) of (.+?) and (.+)$/i.exec(wording))) {
    return { type: 'total', family: 'mass', subjects: [m[1], m[2]], wording };
  }
  if ((m = /^what is the (?:total|combined) length of (.+?) and (.+)$/i.exec(wording))) {
    return { type: 'total', family: 'length', subjects: [m[1], m[2]], wording };
  }
  if ((m = /^what is the (?:total|combined) volume of (.+?) and (.+)$/i.exec(wording))) {
    return { type: 'total', family: 'volume', subjects: [m[1], m[2]], wording };
  }
  if ((m = /^what is the (?:total|combined) (?:time|duration) of (.+?) and (.+)$/i.exec(wording))) {
    return { type: 'total', family: 'duration', subjects: [m[1], m[2]], wording };
  }
  if ((m = /^what is the total number of (.+?) in (.+?) and (.+)$/i.exec(wording))) {
    const item = lower(m[1]);
    return { type: 'total', family: 'count', itemKey: singularWord(item.split(/\s+/).pop()), itemLabel: item, subjects: [m[2], m[3]], wording };
  }
  if ((m = /^what is the (?:total|combined) of (.+?) and (.+)$/i.exec(wording))) {
    return { type: 'total', family: null, subjects: [m[1], m[2]], wording };
  }
  if ((m = /^how much do (.+?) and (.+?) weigh(?: altogether| in total)?$/i.exec(wording))) {
    return { type: 'total', family: 'mass', subjects: [m[1], m[2]], wording };
  }
  if ((m = /^how many (.+?) do (.+?) and (.+?) have(?: altogether| in total)?$/i.exec(wording))) {
    const item = lower(m[1]);
    return { type: 'total', family: 'count', itemKey: singularWord(item.split(/\s+/).pop()), itemLabel: item, subjects: [m[2], m[3]], wording };
  }
  if ((m = /^how many (.+?) are in (.+?) and (.+?)(?: altogether| in total)?$/i.exec(wording))) {
    const item = lower(m[1]);
    return { type: 'total', family: 'count', itemKey: singularWord(item.split(/\s+/).pop()), itemLabel: item, subjects: [m[2], m[3]], wording };
  }
  if ((m = /^(?:what is|add)\s+(.+?)\s+(?:plus|\+)\s+(.+)$/i.exec(wording))) {
    return { type: 'total', family: null, subjects: [m[1], m[2]], wording };
  }
  if ((m = /^add\s+(.+?)\s+and\s+(.+)$/i.exec(wording))) {
    return { type: 'total', family: null, subjects: [m[1], m[2]], wording };
  }

  // Comparisons (abstain when an estimate is involved).
  if ((m = /^which (?:is|are) (heavier|lighter),?\s*(.+)$/i.exec(wording))) {
    const pair = /^(.+?)\s+or\s+(.+)$/i.exec(m[2]);
    if (pair) return { type: 'compare', family: 'mass', subjects: [pair[1], pair[2]], wording };
  }
  if ((m = /^which (?:is|are) (longer|shorter),?\s*(.+)$/i.exec(wording))) {
    const pair = /^(.+?)\s+or\s+(.+)$/i.exec(m[2]);
    if (pair) return { type: 'compare', family: 'dimension', subjects: [pair[1], pair[2]], wording };
  }
  if ((m = /^which (?:holds|contains) (more|less),?\s*(.+)$/i.exec(wording))) {
    const pair = /^(.+?)\s+or\s+(.+)$/i.exec(m[2]);
    if (pair) return { type: 'compare', family: 'volume', subjects: [pair[1], pair[2]], wording };
  }
  if ((m = /^is (.+?)\s+(heavier|lighter|longer|shorter) than (.+)$/i.exec(wording))) {
    const cue = lower(m[2]);
    const family = cue === 'heavier' || cue === 'lighter' ? 'mass' : 'dimension';
    return { type: 'compare', family, subjects: [m[1], m[3]], wording };
  }

  // Value questions.
  if ((m = /^how many (.+?) in (.+)$/i.exec(wording))) {
    if (!/^more\b/i.test(m[1]) && !/\bthan\b/i.test(m[2]) && !/\b(?:are|is|does|do|were|was)\b/i.test(m[1])) {
      const item = lower(m[1]);
      return { type: 'value', family: 'count', itemKey: singularWord(item.split(/\s+/).pop()), itemLabel: item, subject: m[2], wording };
    }
  }
  if ((m = /^how much does (.+?)\s+weigh$/i.exec(wording))) return { type: 'value', family: 'mass', subject: m[1], wording };
  if ((m = /^how heavy is (.+)$/i.exec(wording))) return { type: 'value', family: 'mass', subject: m[1], wording };
  if ((m = /^what is the (?:weight|mass) of (.+)$/i.exec(wording))) return { type: 'value', family: 'mass', subject: m[1], wording };
  if ((m = /^how long does (.+?)\s+(?:last|take)$/i.exec(wording))) return { type: 'value', family: 'duration', subject: m[1], wording };
  if ((m = /^how much time does (.+?)\s+(?:last|take)$/i.exec(wording))) return { type: 'value', family: 'duration', subject: m[1], wording };
  if ((m = /^how long is (.+)$/i.exec(wording))) return { type: 'value', family: 'dimension', subject: m[1], wording };
  if ((m = /^what is the length of (.+)$/i.exec(wording))) return { type: 'value', family: 'length', subject: m[1], wording };
  if ((m = /^what is the (?:time|duration) of (.+)$/i.exec(wording))) return { type: 'value', family: 'duration', subject: m[1], wording };
  if ((m = /^how much does (.+?)\s+(?:hold|contain)$/i.exec(wording)) || (m = /^what is the volume of (.+)$/i.exec(wording))) {
    return { type: 'value', family: 'volume', subject: m[1], wording };
  }
  if ((m = /^how many (.+?) (?:are|is) (?:there\s+)?(?:in|on)\s+(.+)$/i.exec(wording))) {
    if (!/^more\b/i.test(m[1]) && !/\bthan\b/i.test(m[2]) && !/\band\b.*\baltogether\b/i.test(m[2])) {
      const item = lower(m[1]);
      return { type: 'value', family: 'count', itemKey: singularWord(item.split(/\s+/).pop()), itemLabel: item, subject: m[2], wording };
    }
  }
  if ((m = /^how many (.+?) (?:does|do) (.+?)\s+(?:have|hold|contain)$/i.exec(wording))) {
    if (!/^more\b/i.test(m[1]) && !/\bthan\b/i.test(wording)) {
      const item = lower(m[1]);
      return { type: 'value', family: 'count', itemKey: singularWord(item.split(/\s+/).pop()), itemLabel: item, subject: m[2], wording };
    }
  }
  if ((m = /^what is the number$/i.exec(wording))) return { type: 'value', family: 'number', subject: 'the number', wording };
  if ((m = /^how many (.+)$/i.exec(wording))) {
    const phrase = lower(m[1]);
    return { type: 'value-event', phrase, wording };
  }
  return null;
}

// --- answering -------------------------------------------------------------

function valueAnswer(fact) {
  const wording = String(fact.wording || '').trim();
  return wording ? wording.replace(/[.!?]+$/, '') + '.' : upperFirst(fact.subject + ' ' + fact.object);
}

function findEstimateEvent(facts, phrase) {
  const words = lower(phrase).split(/\s+/).filter(Boolean);
  // "came" -> event; "people came" -> item people + event came.
  if (words.length >= 1) {
    const last = words[words.length - 1];
    if (EVENT_VERBS.has(last)) {
      const item = words.slice(0, -1).join(' ');
      const candidates = estimateFacts(facts).filter(f => f.estimateEventKey === last);
      if (candidates.length) {
        if (item) {
          const hit = candidates.find(f => f.estimateItemLabel === item || singularWord(f.estimateItemKey) === singularWord(item));
          if (hit) return hit;
        }
        return candidates[candidates.length - 1];
      }
    }
  }
  return null;
}

function valueFromEstimate(facts, question) {
  if (question.type === 'value-event') {
    const event = findEstimateEvent(facts, question.phrase);
    if (event) return valueAnswerFromFact(event);
    // "how many people?" for a standalone count fact
    const op = resolveOperand(facts, question.phrase);
    if (op.status === 'ok' && op.rough && op.family === 'count') return valueAnswerFromFact(op.fact);
    return { status: 'no-estimate' };
  }
  const op = resolveOperand(facts, question.subject, { family: question.family, itemKey: question.itemKey || null });
  if (op.status !== 'ok' || !op.rough) return { status: 'no-estimate' };
  return valueAnswerFromFact(op.fact);
}

function valueAnswerFromFact(fact) {
  const text = valueAnswer(fact);
  return {
    status: 'answer', type: 'estimate-value', text, answer: text,
    marker: fact.estimateMarker, strength: fact.estimateMarker,
    ownerWord: fact.estimateWord || fact.estimateMarker,
    amount: fact.estimateAmount, family: fact.estimateFamily,
    recordIds: fact.recordId ? [fact.recordId] : []
  };
}

function resolveForSum(facts, text, q) {
  const op = resolveOperand(facts, text, { family: q.family, itemKey: q.itemKey || null });
  if (op.status === 'ok' || !q.family) return op;
  const alt = resolveOperand(facts, text, { itemKey: q.itemKey || null });
  return alt.status === 'ok' && alt.rough ? alt : op;
}

function totalAnswer(facts, q) {
  const [a, b] = [resolveForSum(facts, q.subjects[0], q), resolveForSum(facts, q.subjects[1], q)];
  if (a.status === 'ok' && b.status === 'ok' && !a.rough && !b.rough) return { status: 'no-estimate' };
  if (a.status === 'unknown' || b.status === 'unknown') return { status: 'abstain', reason: 'unknown-estimate' };
  if (a.status !== 'ok' || b.status !== 'ok') {
    if (!a.rough && !b.rough) return { status: 'no-estimate' };
    return { status: 'abstain', reason: 'untaught-estimate' };
  }
  if (!compatible(a, b)) return { status: 'refuse', reason: a.family === b.family ? 'mixed-count-items' : 'mixed-family-total' };
  const bInA = convertInto(b.amount, b, a);
  if (bInA == null) return { status: 'abstain', reason: 'estimate-conversion-failed' };
  const markers = [a.marker, b.marker];
  let resultMarker, resultAmount;
  if (markers.includes('about')) {
    resultMarker = 'about';
    resultAmount = decAdd(a.amount, bInA);
  } else if (!markers.includes('upper')) {
    resultMarker = 'lower';
    resultAmount = decAdd(a.amount, bInA);
  } else if (!markers.includes('lower')) {
    resultMarker = 'upper';
    resultAmount = decAdd(a.amount, bInA);
  } else {
    // lower plus upper: the lower operand is still a sound lower bound.
    resultMarker = 'lower';
    resultAmount = a.marker === 'lower' ? a.amount : bInA;
  }
  const result = resultDisplay(resultMarker, resultAmount, a);
  const working = canonicalDisplay(a) + ' + ' + canonicalDisplay(b) + ' = ' + result;
  return {
    status: 'answer', type: 'estimate-total', text: working, answer: working, working,
    marker: resultMarker, amount: resultAmount, values: [canonicalDisplay(a), canonicalDisplay(b)],
    recordIds: [...new Set([a.recordId, b.recordId].filter(Boolean))]
  };
}

function intervalOf(op) {
  if (op.marker === 'exact') return { lo: op.amount, hi: op.amount };
  if (op.marker === 'lower') return { lo: op.amount, hi: null };
  return { lo: '0', hi: op.amount }; // upper
}

function differenceAnswer(facts, q) {
  const [a, b] = [resolveForSum(facts, q.subjects[0], q), resolveForSum(facts, q.subjects[1], q)];
  if (a.status === 'ok' && b.status === 'ok' && !a.rough && !b.rough) return { status: 'no-estimate' };
  if (a.status === 'unknown' || b.status === 'unknown') return { status: 'abstain', reason: 'unknown-estimate' };
  if (a.status !== 'ok' || b.status !== 'ok') {
    if (!a.rough && !b.rough) return { status: 'no-estimate' };
    return { status: 'abstain', reason: 'untaught-estimate' };
  }
  if (!compatible(a, b)) return { status: 'refuse', reason: a.family === b.family ? 'mixed-count-items' : 'mixed-family-difference' };
  const bInA = convertInto(b.amount, b, a);
  if (bInA == null) return { status: 'abstain', reason: 'estimate-conversion-failed' };
  let resultMarker, resultAmount;
  if (a.marker === 'about' || b.marker === 'about') {
    resultMarker = 'about';
    resultAmount = decAbsSub(a.amount, bInA);
  } else {
    const ia = intervalOf(a), ib = intervalOf({ ...b, amount: bInA });
    // m = min possible distance, M = max possible distance
    let minDist = '0';
    if (ia.lo != null && ib.hi != null) {
      const d = decSub(ia.lo, ib.hi);
      if (decCmp(d, minDist) > 0) minDist = d;
    }
    if (ib.lo != null && ia.hi != null) {
      const d = decSub(ib.lo, ia.hi);
      if (decCmp(d, minDist) > 0) minDist = d;
    }
    let maxDist = null;
    if (ia.hi != null && ib.hi != null && ia.lo != null && ib.lo != null) {
      const d1 = decSub(ia.hi, ib.lo);
      const d2 = decSub(ib.hi, ia.lo);
      const a1 = d1.startsWith('-') ? d1.slice(1) : d1;
      const a2 = d2.startsWith('-') ? d2.slice(1) : d2;
      maxDist = decCmp(a1, a2) >= 0 ? a1 : a2;
    }
    if (decCmp(minDist, '0') > 0) {
      resultMarker = 'lower'; resultAmount = minDist;
    } else if (maxDist != null) {
      resultMarker = 'upper'; resultAmount = maxDist;
    } else {
      return { status: 'abstain', reason: 'estimate-difference-undecided' };
    }
  }
  const result = resultDisplay(resultMarker, resultAmount, a);
  const working = canonicalDisplay(a) + ' - ' + canonicalDisplay(b) + ' = ' + result;
  return {
    status: 'answer', type: 'estimate-difference', text: working, answer: working, working,
    marker: resultMarker, amount: resultAmount, values: [canonicalDisplay(a), canonicalDisplay(b)],
    recordIds: [...new Set([a.recordId, b.recordId].filter(Boolean))]
  };
}

function compareAnswer(facts, q) {
  const [a, b] = [resolveOperand(facts, q.subjects[0], { family: q.family }), resolveOperand(facts, q.subjects[1], { family: q.family })];
  if ((a.rough || b.rough) && a.status === 'ok' && b.status === 'ok') {
    return { status: 'abstain', reason: 'estimate-compare-abstain' };
  }
  return { status: 'no-estimate' };
}

function convertAnswer(facts, q) {
  let source;
  if (q.mode === 'literal') source = resolveOperand(facts, q.source);
  else source = resolveOperand(facts, q.subject, { family: q.sourceFamily === 'dimension' ? 'dimension' : q.sourceFamily });
  if (source.status !== 'ok' || !source.rough) return { status: 'no-estimate' };
  if (source.family !== q.target.family) return { status: 'refuse', reason: 'mixed-family-conversion' };
  if (source.family === 'count') return { status: 'refuse', reason: 'count-conversion' };
  const targetOp = { family: q.target.family, unitKey: q.target.unitKey, unitLabel: q.target.label };
  const converted = convertInto(source.amount, source, targetOp);
  if (converted == null) return { status: 'abstain', reason: 'estimate-conversion-failed' };
  const result = resultDisplay(source.marker, converted, source, q.target.family === 'number' ? '' : q.target.label);
  const text = canonicalDisplay(source) + ' = ' + result;
  return {
    status: 'answer', type: 'estimate-convert', text, answer: text, working: text,
    marker: source.marker, amount: converted, values: [canonicalDisplay(source), result],
    recordIds: source.recordId ? [source.recordId] : []
  };
}

function percentAnswer(facts, q) {
  const pq = q.percentQuestion;
  if (!pq) return { status: 'no-estimate' };
  if (pq.type === 'of' || pq.type === 'adjust' || pq.type === 'relative') {
    const base = resolveOperand(facts, pq.base || pq.base);
    if (base.status !== 'ok' || !base.rough) return { status: 'no-estimate' };
    const pct = normalizeDecimal(pq.percent);
    if (!pct) return { status: 'abstain', reason: 'invalid-number' };
    const delta = percentOf(base.amount, pct);
    if (delta == null) return { status: 'abstain', reason: 'invalid-number' };
    const baseText = canonicalDisplay(base);
    const marker = base.marker;
    if (pq.type === 'of') {
      const result = resultDisplay(marker, delta, base);
      const text = pct + '% of ' + baseText + ' is ' + result;
      return { status: 'answer', type: 'estimate-percent', text, answer: text, working: text, marker, amount: delta, values: [baseText, result], recordIds: base.recordId ? [base.recordId] : [] };
    }
    const sign = pq.type === 'adjust' ? (pq.op === 'plus' ? '+' : '-') : (pq.direction === 'more' ? '+' : '-');
    const value = sign === '+' ? decAdd(base.amount, delta) : decSub(base.amount, delta);
    if (value == null) return { status: 'abstain', reason: 'invalid-number' };
    if (value.startsWith('-')) return { status: 'refuse', reason: 'negative-result' };
    const result = resultDisplay(marker, value, base);
    const text = baseText + ' ' + sign + ' ' + pct + '% = ' + result;
    const working = pq.type === 'relative'
      ? pct + '% of ' + baseText + ' is ' + resultDisplay(marker, delta, base) + '; ' + text
      : text;
    return { status: 'answer', type: 'estimate-percent', text: working, answer: working, working, marker, amount: value, values: [baseText, result], recordIds: base.recordId ? [base.recordId] : [] };
  }
  if (pq.type === 'after-change') {
    const base = resolveOperand(facts, pq.subject);
    if (base.status !== 'ok' || !base.rough) return { status: 'no-estimate' };
    const changes = (facts || []).filter(f => f && f.relation === 'percent-change' && f.subjectKey === subjectKey(pq.subject) && typeof f.percentValue === 'string');
    if (!changes.length) return { status: 'no-estimate' };
    const change = changes[changes.length - 1];
    const pct = normalizeDecimal(change.percentValue);
    const delta = percentOf(base.amount, pct);
    if (delta == null) return { status: 'abstain', reason: 'invalid-number' };
    const value = change.percentDirection === 'down' ? decSub(base.amount, delta) : decAdd(base.amount, delta);
    if (value == null || value.startsWith('-')) return { status: 'refuse', reason: 'negative-result' };
    const result = resultDisplay(base.marker, value, base);
    const text = base.subjectLabel + ' is ' + result + ': ' + pct + '% of ' + canonicalDisplay(base) + ' is ' + resultDisplay(base.marker, delta, base);
    return { status: 'answer', type: 'estimate-percent', text, answer: text, working: text, marker: base.marker, amount: value, values: [canonicalDisplay(base), result], recordIds: [change.recordId, base.recordId].filter(Boolean) };
  }
  if (pq.type === 'change' || pq.type === 'compare') {
    const keys = pq.type === 'change' ? [pq.from, pq.to] : [pq.base, pq.rhs];
    const ops = keys.map(k => resolveOperand(facts, k));
    if (ops.some(o => o.status === 'ok' && o.rough)) return { status: 'abstain', reason: 'estimate-percent-undecided' };
    return { status: 'no-estimate' };
  }
  if (pq.type === 'link-query') {
    const base = resolveOperand(facts, pq.subject);
    if (base.status === 'ok' && base.rough) return { status: 'abstain', reason: 'estimate-percent-undecided' };
    return { status: 'no-estimate' };
  }
  return { status: 'no-estimate' };
}

export function answerEstimateQuestion(facts, question) {
  if (!question) return { status: 'no-estimate' };
  if (question.type === 'value' || question.type === 'value-event') return valueFromEstimate(facts, question);
  if (question.type === 'total') return totalAnswer(facts, question);
  if (question.type === 'difference') return differenceAnswer(facts, question);
  if (question.type === 'compare') return compareAnswer(facts, question);
  if (question.type === 'convert') return convertAnswer(facts, question);
  if (question.type === 'percent') return percentAnswer(facts, question);
  return { status: 'no-estimate' };
}

export function estimateFactCount(facts) {
  return estimateFacts(facts).length;
}
