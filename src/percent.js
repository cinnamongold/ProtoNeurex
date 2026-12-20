// Safe percentage reasoning. Every base is a taught fact or a number written
// in the question. No guessing, no floating-point Infinity or NaN: all
// arithmetic uses exact integer ratios. Values whose exact decimal has at most
// four decimal places are printed exactly; other values round half-up to one
// decimal place and carry the word "about".

import { parseAmountAndUnit, normalizeDecimal, subjectKey } from './quantities.js';

const NUM = '(\\d+(?:\\.\\d+)?)';
const PCT = '(\\d+(?:\\.\\d+)?)\\s*(?:%|percent)';

export function parsePercentStatement(text) {
  const raw = String(text ?? '').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
  const wording = raw.replace(/^[\s"'`]+|[\s"'`?.!,;:]+$/g, '').trim();
  if (!wording || /\?\s*$/.test(raw)) return null;
  if (/^(?:what|which|where|when|who|whom|whose|why|how|is|are|was|were|do|does|did|could|would|should|will|can|has|have)\b/i.test(wording)) return null;
  if (/\b(?:not|never|cannot|can't|doesn't|don't|isn't|aren't|wasn't|weren't)\b/i.test(wording)) return null;
  let m;
  if ((m = new RegExp('^(.+?)\\s+is\\s+' + PCT + '\\s+(heavier|larger|bigger|more|greater|taller|longer)\\s+than\\s+(.+)$', 'i').exec(wording))) {
    return percentFact(m[1], 'percent-link', m[4], wording, { percentValue: normalizeDecimal(m[2]), percentDirection: 'more', percentKey: subjectKey(m[4]) });
  }
  if ((m = new RegExp('^(.+?)\\s+is\\s+' + PCT + '\\s+(lighter|smaller|less|lower|shorter|cheaper)\\s+than\\s+(.+)$', 'i').exec(wording))) {
    return percentFact(m[1], 'percent-link', m[4], wording, { percentValue: normalizeDecimal(m[2]), percentDirection: 'less', percentKey: subjectKey(m[4]) });
  }
  if ((m = new RegExp('^(.+?)\\s+(?:went|goes|rises|rose|increased|grew|grows|gained)\\s+up(?:\\s+by)?\\s+' + PCT + '$', 'i').exec(wording)) ||
      (m = new RegExp('^(.+?)\\s+(?:increased|rose|grew)\\s+by\\s+' + PCT + '$', 'i').exec(wording))) {
    return percentFact(m[1], 'percent-change', normalizeDecimal(m[2]) + '%', wording, { percentValue: normalizeDecimal(m[2]), percentDirection: 'up' });
  }
  if ((m = new RegExp('^(.+?)\\s+(?:went|goes|falls|fell|decreased|dropped|drops|shrinks|shrank|lost)\\s+down(?:\\s+by)?\\s+' + PCT + '$', 'i').exec(wording)) ||
      (m = new RegExp('^(.+?)\\s+(?:decreased|fell|dropped|shrank)\\s+by\\s+' + PCT + '$', 'i').exec(wording))) {
    return percentFact(m[1], 'percent-change', normalizeDecimal(m[2]) + '%', wording, { percentValue: normalizeDecimal(m[2]), percentDirection: 'down' });
  }
  if ((m = /^(.+?)\s+is\s+(\d+(?:\.\d+)?)(?:\s+([a-z][a-z-]*))?$/i.exec(wording))) {
    const value = normalizeDecimal(m[2]);
    const unit = m[3] ? m[3].toLowerCase() : null;
    const display = value + (unit ? ' ' + unit : '');
    return percentFact(m[1], 'percent-base', display, wording, { percentValue: value, percentUnit: unit });
  }
  return null;
}

function percentFact(subject, relation, object, wording, extra) {
  const cleanSubject = String(subject || '').replace(/\s+/g, ' ').trim();
  if (!cleanSubject || !object) return null;
  return {
    subject: cleanSubject,
    relation,
    object,
    wording,
    kind: 'statement',
    subjectKey: subjectKey(cleanSubject),
    ...extra
  };
}

// --- exact ratio arithmetic ------------------------------------------------

function absBig(n) { return n < 0n ? -n : n; }

function gcd(a, b) {
  a = absBig(a); b = absBig(b);
  while (b) { const t = a % b; a = b; b = t; }
  return a || 1n;
}

function rat(n, d = 1n) {
  if (d === 0n) return null;
  let sign = 1n;
  if (n < 0n) { sign = -sign; n = -n; }
  if (d < 0n) { sign = -sign; d = -d; }
  const g = gcd(n, d);
  return { n: sign * (n / g), d: d / g };
}

function decRat(value) {
  const s = normalizeDecimal(String(value ?? ''));
  if (s == null || s.startsWith('-')) return null;
  const [i, f = ''] = s.split('.');
  return rat(BigInt(i + f), 10n ** BigInt(f.length));
}

function addRat(a, b) { return rat(a.n * b.d + b.n * a.d, a.d * b.d); }
function subRat(a, b) { return rat(a.n * b.d - b.n * a.d, a.d * b.d); }
function mulRat(a, b) { return rat(a.n * b.n, a.d * b.d); }
function divRat(a, b) { return b.n === 0n ? null : rat(a.n * b.d, a.d * b.n); }
function cmpRat(a, b) {
  const left = a.n * b.d, right = b.n * a.d;
  return left === right ? 0 : (left < right ? -1 : 1);
}
function pow10(n) { return 10n ** BigInt(n); }

function terminatingPlaces(d) {
  let twos = 0, fives = 0;
  while (d % 2n === 0n) { d /= 2n; twos++; }
  while (d % 5n === 0n) { d /= 5n; fives++; }
  return d === 1n ? Math.max(twos, fives) : null;
}

function decimalDigits(a, places) {
  const scaled = a.n * pow10(places) / a.d;
  const negative = scaled < 0n;
  let digits = absBig(scaled).toString().padStart(places + 1, '0');
  if (places > 0) digits = digits.slice(0, -places) + '.' + digits.slice(-places);
  const out = normalizeDecimal(digits) || '0';
  return (negative ? '-' : '') + out;
}

// Returns { text, about }. text includes "about " only when rounded.
function formatRat(value) {
  if (!value) return { text: '', about: false };
  const negative = value.n < 0n;
  const absValue = negative ? rat(-value.n, value.d) : value;
  const places = terminatingPlaces(absValue.d);
  if (places != null && places <= 4) {
    return { text: decimalDigits(value, places), about: false };
  }
  const tenths = (absValue.n * 20n + absValue.d) / (2n * absValue.d);
  let number = (tenths / 10n).toString();
  const frac = tenths % 10n;
  if (frac !== 0n) number += '.' + frac.toString();
  return { text: (negative ? '-' : '') + number, about: true };
}

function withAbout(formatted) {
  return formatted.about ? 'about ' + formatted.text : formatted.text;
}

function pctSuffix(formatted) {
  return withAbout(formatted) + '%';
}

// --- operands --------------------------------------------------------------

function operandFromQuantity(fact) {
  if (!fact.quantityKnown) return { status: 'unknown', fact };
  return {
    status: 'ok',
    display: fact.object,
    value: fact.quantityValue,
    family: fact.quantityFamily,
    unitLabel: fact.quantityUnitLabel || null,
    itemLabel: fact.quantityItemLabel || fact.quantityUnitLabel || null,
    itemKey: fact.quantityItem || null,
    exp: fact.quantityExp == null ? 0 : fact.quantityExp,
    subjectLabel: fact.subject,
    recordId: fact.recordId || null,
    fact
  };
}

function plainDisplay(value, unitLabel) {
  return value + (unitLabel ? ' ' + unitLabel : '');
}

function resolveOperand(facts, text) {
  const raw = String(text ?? '').trim();
  if (!raw) return { status: 'missing' };
  if (/%|\bpercent\b|\bpercentage\b/i.test(raw)) return { status: 'percent' };
  let m;
  if ((m = new RegExp('^' + NUM + '(?:\\s+(.+))?$', 'i').exec(raw))) {
    const value = normalizeDecimal(m[1]);
    if (!m[2]) return { status: 'ok', display: value, value, family: null, unitLabel: null, exp: 0, subjectLabel: null, recordId: null, literal: true };
    const parsed = parseAmountAndUnit(raw);
    if (parsed && parsed.known) {
      return {
        status: 'ok', display: parsed.display, value: parsed.amount,
        family: parsed.family, unitLabel: parsed.unitLabel || parsed.itemLabel || null,
        itemLabel: parsed.itemLabel || null, itemKey: parsed.itemKey || null,
        exp: parsed.exp == null ? 0 : parsed.exp,
        subjectLabel: null, recordId: null, literal: true
      };
    }
    return { status: 'ok', display: raw, value, family: null, unitLabel: m[2].toLowerCase(), exp: 0, subjectLabel: null, recordId: null, literal: true };
  }
  const key = subjectKey(raw);
  const list = (facts || []).filter(f => f && f.subjectKey === key);
  const quantities = list.filter(f => f.relation === 'quantity' && f.quantityFamily);
  if (quantities.length) return operandFromQuantity(quantities[quantities.length - 1]);
  const bases = list.filter(f => f.relation === 'percent-base' && typeof f.percentValue === 'string');
  if (bases.length) {
    const fact = bases[bases.length - 1];
    const unitLabel = fact.percentUnit || null;
    return {
      status: 'ok', display: fact.object, value: fact.percentValue,
      family: null, unitLabel, exp: 0, subjectLabel: fact.subject, recordId: fact.recordId || null, fact
    };
  }
  return { status: 'missing' };
}

function resultDisplay(formatted, base) {
  const unit = base.unitLabel || base.itemLabel || null;
  const number = withAbout(formatted);
  if (base.family === 'count' && base.itemKey && formatted.text === '1') {
    // Keep the owner's taught item word for simple whole counts.
    return number + ' ' + (base.itemLabel || unit || '');
  }
  return number + (unit ? ' ' + unit : '');
}

function scaledValue(operand) {
  const value = decRat(operand.value);
  if (!value) return null;
  if (operand.family === 'count' || !operand.exp) return value;
  return mulRat(value, rat(pow10(operand.exp), 1n));
}

function unitsCompatible(a, b) {
  const fa = a.family, fb = b.family;
  if (fa !== fb) return false;
  if (fa === 'count' && a.itemKey !== b.itemKey) return false;
  return true;
}

function percentOf(amountRat, pctRat) {
  const hundred = divRat(pctRat, rat(100n, 1n));
  if (!hundred) return null;
  return mulRat(amountRat, hundred);
}

function pctPhrase(pct) {
  return normalizeDecimal(pct) + '%';
}

// --- question parsing ------------------------------------------------------

function cleanQuestion(text) {
  return String(text ?? '').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim().replace(/^[\s"'`]+|[\s"'`?.!,;:]+$/g, '').trim();
}

export function parsePercentQuestion(text) {
  const wording = cleanQuestion(text);
  if (!wording) return null;
  let m;
  if ((m = new RegExp('^what is (?:the )?(?:percent|percentage) (?:change|increase|decrease) from (.+?) to (.+)$', 'i').exec(wording))) {
    return { type: 'change', from: m[1], to: m[2], wording };
  }
  if ((m = new RegExp('^what is (.+?) (plus|minus) ' + PCT + '$', 'i').exec(wording))) {
    return { type: 'adjust', base: m[1], op: m[2].toLowerCase(), percent: normalizeDecimal(m[3]), wording };
  }
  if ((m = /^is (.+?) (more|greater|bigger|larger|less|smaller) than (.+)$/i.exec(wording)) && /%|\bpercent\b/i.test(m[1])) {
    const lhs = new RegExp('^' + PCT + '\\s+of\\s+(.+)$', 'i').exec(m[1]);
    if (!lhs) return { type: 'compare', percent: null, base: null, cmp: m[2].toLowerCase(), rhs: m[3], wording };
    return { type: 'compare', percent: normalizeDecimal(lhs[1]), base: lhs[2], cmp: m[2].toLowerCase(), rhs: m[3], wording };
  }
  if ((m = new RegExp('^what is ' + PCT + '\\s+of\\s+(.+)$', 'i').exec(wording))) {
    return { type: 'of', percent: normalizeDecimal(m[1]), base: m[2], wording };
  }
  if ((m = new RegExp('^what is ' + PCT + '\\s+(heavier|more|larger|bigger)\\s+than\\s+(.+)$', 'i').exec(wording))) {
    return { type: 'relative', percent: normalizeDecimal(m[1]), direction: 'more', base: m[3], wording };
  }
  if ((m = new RegExp('^what is ' + PCT + '\\s+(lighter|less|smaller|shorter|cheaper)\\s+than\\s+(.+)$', 'i').exec(wording))) {
    return { type: 'relative', percent: normalizeDecimal(m[1]), direction: 'less', base: m[3], wording };
  }
  if ((m = /^what is (.+?) (?:now|after (?:the )?(?:increase|decrease|change|rise|drop))$/i.exec(wording))) {
    return { type: 'after-change', subject: m[1], wording };
  }
  if ((m = /^how much does (.+?) weigh$/i.exec(wording))) return { type: 'link-query', subject: m[1], wording };
  if ((m = /^how heavy is (.+)$/i.exec(wording))) return { type: 'link-query', subject: m[1], wording };
  if ((m = /^what is the (?:weight|mass) of (.+)$/i.exec(wording))) return { type: 'link-query', subject: m[1], wording };
  if ((m = /^how long is (.+)$/i.exec(wording))) return { type: 'link-query', subject: m[1], wording };
  if ((m = /^what is the length of (.+)$/i.exec(wording))) return { type: 'link-query', subject: m[1], wording };
  if ((m = /^how much does (.+?) (?:hold|contain)$/i.exec(wording))) return { type: 'link-query', subject: m[1], wording };
  if ((m = /^what is the volume of (.+)$/i.exec(wording))) return { type: 'link-query', subject: m[1], wording };
  if ((m = /^how many [a-z-]+ (?:does|do) (.+?) (?:have|hold|contain)$/i.exec(wording))) return { type: 'link-query', subject: m[1], wording };
  return null;
}

// --- answering -------------------------------------------------------------

function missingAnswer(operand, kind) {
  if (operand.status === 'unknown') return { status: 'abstain', reason: 'unknown-' + kind };
  if (operand.status === 'percent') return { status: 'abstain', reason: 'percent-of-percent' };
  return { status: 'abstain', reason: 'untaught-' + kind };
}

function answerPercentOf(facts, q) {
  const base = resolveOperand(facts, q.base);
  if (base.status !== 'ok') return missingAnswer(base, 'base');
  const baseValue = decRat(base.value);
  const pct = decRat(q.percent);
  if (!baseValue || !pct) return { status: 'abstain', reason: 'invalid-number' };
  const value = percentOf(baseValue, pct);
  if (!value) return { status: 'abstain', reason: 'invalid-number' };
  const formatted = formatRat(value);
  const answerDisplay = resultDisplay(formatted, base);
  const text = pctPhrase(q.percent) + ' of ' + base.display + ' is ' + answerDisplay;
  return {
    status: 'answer', type: 'percent-of', text, answer: text, working: text,
    percent: normalizeDecimal(q.percent), base: base.display, result: answerDisplay,
    rounded: formatted.about, values: [base.display, answerDisplay],
    recordIds: base.recordId ? [base.recordId] : []
  };
}

function answerAdjust(facts, q) {
  const base = resolveOperand(facts, q.base);
  if (base.status !== 'ok') return missingAnswer(base, 'base');
  const baseValue = decRat(base.value);
  const pct = decRat(q.percent);
  if (!baseValue || !pct) return { status: 'abstain', reason: 'invalid-number' };
  const delta = percentOf(baseValue, pct);
  if (!delta) return { status: 'abstain', reason: 'invalid-number' };
  const value = q.op === 'plus' ? addRat(baseValue, delta) : subRat(baseValue, delta);
  const formatted = formatRat(value);
  const answerDisplay = resultDisplay(formatted, base);
  const sign = q.op === 'plus' ? ' + ' : ' - ';
  const text = base.display + sign + pctPhrase(q.percent) + ' = ' + answerDisplay;
  return {
    status: 'answer', type: 'percent-adjust', text, answer: text, working: text,
    rounded: formatted.about, values: [base.display, answerDisplay],
    recordIds: base.recordId ? [base.recordId] : []
  };
}

function answerChange(facts, q) {
  const from = resolveOperand(facts, q.from);
  if (from.status !== 'ok') return missingAnswer(from, 'base');
  const to = resolveOperand(facts, q.to);
  if (to.status !== 'ok') return missingAnswer(to, 'base');
  if (!unitsCompatible(from, to)) return { status: 'refuse', reason: 'mixed-unit-compare' };
  const fromValue = scaledValue(from), toValue = scaledValue(to);
  if (!fromValue || !toValue) return { status: 'abstain', reason: 'invalid-number' };
  if (fromValue.n === 0n) return { status: 'refuse', reason: 'zero-base' };
  const diff = subRat(toValue, fromValue);
  const ratio = divRat(diff, fromValue);
  if (!ratio) return { status: 'refuse', reason: 'zero-base' };
  const pctValue = mulRat(ratio, rat(100n, 1n));
  const formatted = formatRat(pctValue);
  const text = '(' + to.display + ' - ' + from.display + ') / ' + from.display + ' = ' + pctSuffix(formatted);
  return {
    status: 'answer', type: 'percent-change', text, answer: text, working: text,
    rounded: formatted.about, values: [from.display, to.display],
    recordIds: [from.recordId, to.recordId].filter(Boolean)
  };
}

function answerCompare(facts, q) {
  if (!q.percent || !q.base) return { status: 'abstain', reason: 'unsupported-percent-compare' };
  const base = resolveOperand(facts, q.base);
  if (base.status !== 'ok') return missingAnswer(base, 'base');
  const rhs = resolveOperand(facts, q.rhs);
  if (rhs.status !== 'ok') return missingAnswer(rhs, 'base');
  if (!unitsCompatible(base, rhs)) return { status: 'refuse', reason: 'mixed-unit-compare' };
  const baseValue = decRat(base.value);
  const pct = decRat(q.percent);
  if (!baseValue || !pct) return { status: 'abstain', reason: 'invalid-number' };
  const lhsValue = percentOf(baseValue, pct);
  if (!lhsValue) return { status: 'abstain', reason: 'invalid-number' };
  const lhsFormatted = formatRat(lhsValue);
  const lhsDisplay = resultDisplay(lhsFormatted, base);
  const lhsScaled = base.family === 'count' || !base.exp ? lhsValue : mulRat(lhsValue, rat(pow10(base.exp), 1n));
  const rhsScaled = scaledValue(rhs);
  if (!rhsScaled) return { status: 'abstain', reason: 'invalid-number' };
  const cmp = cmpRat(lhsScaled, rhsScaled);
  const sign = cmp > 0 ? '>' : (cmp < 0 ? '<' : '=');
  const text = pctPhrase(q.percent) + ' of ' + base.display + ' is ' + lhsDisplay + '; ' + lhsDisplay + ' ' + sign + ' ' + rhs.display;
  return {
    status: 'answer', type: 'percent-compare', text, answer: text, working: text,
    rounded: lhsFormatted.about, comparison: sign, values: [lhsDisplay, rhs.display],
    recordIds: [base.recordId, rhs.recordId].filter(Boolean)
  };
}

function findLink(facts, subject) {
  const key = subjectKey(subject);
  const links = (facts || []).filter(f => f && f.relation === 'percent-link' && f.subjectKey === key && typeof f.percentValue === 'string');
  return links.length ? links[links.length - 1] : null;
}

function derivedAnswer(facts, base, percent, direction, label) {
  const baseValue = decRat(base.value);
  const pct = decRat(percent);
  if (!baseValue || !pct) return { status: 'abstain', reason: 'invalid-number' };
  const delta = percentOf(baseValue, pct);
  if (!delta) return { status: 'abstain', reason: 'invalid-number' };
  const value = direction === 'less' ? subRat(baseValue, delta) : addRat(baseValue, delta);
  if (value.n < 0n) return { status: 'refuse', reason: 'negative-result' };
  const deltaDisplay = resultDisplay(formatRat(delta), base);
  const resultDisp = resultDisplay(formatRat(value), base);
  const working = pctPhrase(percent) + ' of ' + base.display + ' is ' + deltaDisplay + '; ' +
    base.display + (direction === 'less' ? ' - ' : ' + ') + deltaDisplay + ' = ' + resultDisp;
  const text = label ? label + ': ' + working : working;
  return {
    status: 'answer', type: 'percent-relative', text, answer: text, working,
    rounded: formatRat(delta).about || formatRat(value).about, values: [base.display, resultDisp],
    recordIds: [base.recordId, label ? null : null].filter(Boolean)
  };
}

function answerLinkQuery(facts, q) {
  const link = findLink(facts, q.subject);
  if (!link) return { status: 'no-percent' };
  const base = resolveOperand(facts, link.object);
  if (base.status !== 'ok') return missingAnswer(base, 'base');
  const out = derivedAnswer(facts, base, link.percentValue, link.percentDirection, link.wording);
  if (out.status === 'answer') out.recordIds = [link.recordId, base.recordId].filter(Boolean);
  return out;
}

function answerRelative(facts, q) {
  const base = resolveOperand(facts, q.base);
  if (base.status !== 'ok') return missingAnswer(base, 'base');
  const out = derivedAnswer(facts, base, q.percent, q.direction, null);
  if (out.status === 'answer') out.recordIds = [base.recordId].filter(Boolean);
  return out;
}

function answerAfterChange(facts, q) {
  const key = subjectKey(q.subject);
  const changes = (facts || []).filter(f => f && f.relation === 'percent-change' && f.subjectKey === key && typeof f.percentValue === 'string');
  if (!changes.length) return { status: 'no-percent' };
  const change = changes[changes.length - 1];
  const base = resolveOperand(facts, q.subject);
  if (base.status !== 'ok') return missingAnswer(base, 'base');
  const baseValue = decRat(base.value);
  const pct = decRat(change.percentValue);
  if (!baseValue || !pct) return { status: 'abstain', reason: 'invalid-number' };
  const delta = percentOf(baseValue, pct);
  if (!delta) return { status: 'abstain', reason: 'invalid-number' };
  const value = change.percentDirection === 'down' ? subRat(baseValue, delta) : addRat(baseValue, delta);
  if (value.n < 0n) return { status: 'refuse', reason: 'negative-result' };
  const deltaDisplay = resultDisplay(formatRat(delta), base);
  const resultDisp = resultDisplay(formatRat(value), base);
  const text = base.subjectLabel + ' is ' + resultDisp + ': ' + pctPhrase(change.percentValue) + ' of ' + base.display + ' is ' + deltaDisplay + '; ' +
    base.display + (change.percentDirection === 'down' ? ' - ' : ' + ') + deltaDisplay + ' = ' + resultDisp;
  return {
    status: 'answer', type: 'percent-change-applied', text, answer: text, working: text,
    rounded: formatRat(delta).about || formatRat(value).about, values: [base.display, resultDisp],
    recordIds: [change.recordId, base.recordId].filter(Boolean)
  };
}

export function answerPercentQuestion(facts, question) {
  if (!question) return { status: 'abstain', reason: 'not-a-percent-question' };
  if (question.type === 'of') return answerPercentOf(facts, question);
  if (question.type === 'adjust') return answerAdjust(facts, question);
  if (question.type === 'change') return answerChange(facts, question);
  if (question.type === 'compare') return answerCompare(facts, question);
  if (question.type === 'relative') return answerRelative(facts, question);
  if (question.type === 'link-query') return answerLinkQuery(facts, question);
  if (question.type === 'after-change') return answerAfterChange(facts, question);
  return { status: 'abstain', reason: 'unsupported-percent-question' };
}

export function percentFactCount(facts) {
  return (facts || []).filter(f => f && typeof f.relation === 'string' && f.relation.startsWith('percent-')).length;
}
