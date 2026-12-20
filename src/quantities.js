// Safe quantity reasoning: numbers with units in four families only
// (mass, length, volume, count). Exact factors only, no estimation, no
// multiplication or percentages, and every answer is backed by taught facts.

const NUMBER_RE = /^\d+(?:\.\d+)?$/;
const UNKNOWN_AMOUNT_RE = /^(?:a few|a couple of|several|many|some|lots of|a lot of|few|a handful of|not many|too many)$/i;

const UNITS = {
  kg: { family: 'mass', unit: 'kg', label: 'kg', exp: 3 },
  kilogram: { family: 'mass', unit: 'kg', label: 'kg', exp: 3 },
  kilograms: { family: 'mass', unit: 'kg', label: 'kg', exp: 3 },
  g: { family: 'mass', unit: 'g', label: 'g', exp: 0 },
  gram: { family: 'mass', unit: 'g', label: 'g', exp: 0 },
  grams: { family: 'mass', unit: 'g', label: 'g', exp: 0 },
  m: { family: 'length', unit: 'm', label: 'm', exp: 2 },
  meter: { family: 'length', unit: 'm', label: 'm', exp: 2 },
  meters: { family: 'length', unit: 'm', label: 'm', exp: 2 },
  metre: { family: 'length', unit: 'm', label: 'm', exp: 2 },
  metres: { family: 'length', unit: 'm', label: 'm', exp: 2 },
  cm: { family: 'length', unit: 'cm', label: 'cm', exp: 0 },
  centimeter: { family: 'length', unit: 'cm', label: 'cm', exp: 0 },
  centimeters: { family: 'length', unit: 'cm', label: 'cm', exp: 0 },
  centimetre: { family: 'length', unit: 'cm', label: 'cm', exp: 0 },
  centimetres: { family: 'length', unit: 'cm', label: 'cm', exp: 0 },
  km: { family: 'length', unit: 'km', label: 'km', exp: 5 },
  kilometer: { family: 'length', unit: 'km', label: 'km', exp: 5 },
  kilometers: { family: 'length', unit: 'km', label: 'km', exp: 5 },
  kilometre: { family: 'length', unit: 'km', label: 'km', exp: 5 },
  kilometres: { family: 'length', unit: 'km', label: 'km', exp: 5 },
  litres: { family: 'volume', unit: 'litres', label: 'litres', exp: 3 },
  litre: { family: 'volume', unit: 'litres', label: 'litres', exp: 3 },
  liters: { family: 'volume', unit: 'litres', label: 'litres', exp: 3 },
  liter: { family: 'volume', unit: 'litres', label: 'litres', exp: 3 },
  l: { family: 'volume', unit: 'litres', label: 'litres', exp: 3 },
  ml: { family: 'volume', unit: 'ml', label: 'ml', exp: 0 },
  milliliter: { family: 'volume', unit: 'ml', label: 'ml', exp: 0 },
  milliliters: { family: 'volume', unit: 'ml', label: 'ml', exp: 0 },
  millilitre: { family: 'volume', unit: 'ml', label: 'ml', exp: 0 },
  millilitres: { family: 'volume', unit: 'ml', label: 'ml', exp: 0 }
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

function upperFirst(text) {
  const s = surface(text);
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function subjectKey(text) {
  return lower(text).replace(/^(?:a|an|the)\s+/, '').replace(/\s+/g, ' ').trim();
}

function subjectLabel(text) {
  const s = lower(text);
  if (!s) return '';
  if (/^(?:a|an|the)\s+/.test(s)) return s;
  return 'the ' + s;
}

function singularize(word) {
  if (word.endsWith('ies') && word.length > 3) return word.slice(0, -3) + 'y';
  if (/(?:ses|xes|zes|ches|shes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !/(?:ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

function parseUnitToken(text) {
  const key = lower(text);
  const info = UNITS[key];
  return info ? { ...info } : null;
}

function isQuestionText(text) {
  const raw = String(text ?? '').trim();
  if (/\?\s*$/.test(raw)) return true;
  return /^(?:what|which|where|when|who|whom|whose|why|how|is|are|was|were|do|does|did|could|would|should|will|can|has|have|convert|add)\b/i.test(surface(raw));
}

function normalizeDecimal(value) {
  const s = String(value);
  if (!NUMBER_RE.test(s)) return null;
  let [intPart, fracPart = ''] = s.split('.');
  intPart = intPart.replace(/^0+(?=\d)/, '') || '0';
  fracPart = fracPart.replace(/0+$/, '');
  return fracPart ? intPart + '.' + fracPart : intPart;
}

function shiftDecimal(value, places) {
  const norm = normalizeDecimal(value);
  if (norm == null) return null;
  if (!places) return norm;
  const [intPart, fracPart = ''] = norm.split('.');
  const digits = intPart + fracPart;
  const point = intPart.length + places;
  if (point <= 0) return normalizeDecimal('0.' + '0'.repeat(-point) + digits);
  if (point >= digits.length) return normalizeDecimal(digits + '0'.repeat(point - digits.length));
  return normalizeDecimal(digits.slice(0, point) + '.' + digits.slice(point));
}

function decimalCompare(a, b) {
  const na = normalizeDecimal(a), nb = normalizeDecimal(b);
  if (na == null || nb == null) return null;
  const [ai, af = ''] = na.split('.');
  const [bi, bf = ''] = nb.split('.');
  if (ai.length !== bi.length) return ai.length < bi.length ? -1 : 1;
  if (ai !== bi) return ai < bi ? -1 : 1;
  const len = Math.max(af.length, bf.length);
  const x = af.padEnd(len, '0'), y = bf.padEnd(len, '0');
  return x === y ? 0 : (x < y ? -1 : 1);
}

function decimalAddSub(a, b, op) {
  const na = normalizeDecimal(a), nb = normalizeDecimal(b);
  if (na == null || nb == null) return null;
  const [ai, af = ''] = na.split('.');
  const [bi, bf = ''] = nb.split('.');
  const frac = Math.max(af.length, bf.length);
  const av = BigInt(ai + af.padEnd(frac, '0'));
  const bv = BigInt(bi + bf.padEnd(frac, '0'));
  let result = op === '+' ? av + bv : av - bv;
  let negative = false;
  if (result < 0n) { negative = true; result = -result; }
  let digits = result.toString();
  if (frac > 0) {
    digits = digits.padStart(frac + 1, '0');
    digits = digits.slice(0, -frac) + '.' + digits.slice(-frac);
  }
  const normalized = normalizeDecimal(digits);
  return (negative ? '-' : '') + normalized;
}

function convertAmount(amount, fromInfo, toInfo) {
  if (!fromInfo || !toInfo || fromInfo.family !== toInfo.family || fromInfo.family === 'count') return null;
  return shiftDecimal(amount, fromInfo.exp - toInfo.exp);
}

function formatAmountUnit(amount, label) {
  return normalizeDecimal(amount) + ' ' + label;
}

function countLabel(itemKey, itemLabel, amount) {
  if (normalizeDecimal(amount) === '1') return singularize(itemKey);
  return itemLabel || itemKey;
}

function formatCountValue(amount, itemKey, itemLabel) {
  return normalizeDecimal(amount) + ' ' + countLabel(itemKey, itemLabel, amount);
}

function parseAmountAndUnit(text, { allowed = null } = {}) {
  const raw = lower(text);
  if (!raw) return null;
  let amountRaw, rest;
  if (NUMBER_RE.test(raw.split(' ')[0]) && /^\d+(?:\.\d+)?(?:\s+|$)/.test(raw)) {
    const m = /^(\d+(?:\.\d+)?)\s+(.+)$/.exec(raw);
    if (!m) return null;
    amountRaw = m[1]; rest = m[2];
  } else {
    const unknown = /^(a few|a couple of|several|many|some|lots of|a lot of|few|a handful of|not many|too many)\s+(.+)$/i.exec(raw);
    if (!unknown) return null;
    amountRaw = unknown[1].toLowerCase(); rest = unknown[2];
  }
  const known = NUMBER_RE.test(amountRaw);
  const unitInfo = parseUnitToken(rest);
  if (unitInfo) {
    if (allowed && !allowed.includes(unitInfo.family)) return null;
    const amount = known ? normalizeDecimal(amountRaw) : null;
    return {
      known, amount, rawAmount: amountRaw, unitKey: unitInfo.unit, unitLabel: unitInfo.label,
      family: unitInfo.family, exp: unitInfo.exp, display: amountRaw + ' ' + unitInfo.label,
      itemKey: null, itemLabel: null
    };
  }
  if (allowed && !allowed.includes('count')) return null;
  if (!/^[a-z][a-z-]*(?:\s+[a-z][a-z-]*)?$/.test(rest)) return null;
  if (UNITS[rest.split(' ')[0]]) return null;
  const itemKey = singularize(rest.split(' ').pop());
  return {
    known, amount: known ? normalizeDecimal(amountRaw) : null, rawAmount: amountRaw,
    unitKey: itemKey, unitLabel: rest, family: 'count', exp: null,
    display: amountRaw + ' ' + rest, itemKey, itemLabel: rest
  };
}

function unknownParsed(rawAmount, family) {
  return {
    known: false, amount: null, rawAmount, unitKey: null, unitLabel: null, family,
    exp: null, display: rawAmount, itemKey: null, itemLabel: null
  };
}

function unknownAmountPhrase(text) {
  const raw = lower(text);
  const m = /^(a few|a couple of|several|many|some|lots of|a lot of|few|a handful of|not many|too many)(?:\s+(.+))?$/i.exec(raw);
  return m ? { rawAmount: m[1].toLowerCase() + (m[2] ? ' ' + m[2] : ''), rest: m[2] || null } : null;
}

function makeQuantityFact(subject, parsed, measure, wording) {
  const subjectClean = lower(subject);
  return {
    subject: subjectClean,
    relation: 'quantity',
    object: parsed.display,
    wording: lowerFirst(wording),
    kind: 'statement',
    subjectKey: subjectKey(subjectClean),
    quantityKnown: parsed.known,
    quantityValue: parsed.known ? parsed.amount : null,
    quantityRaw: parsed.rawAmount,
    quantityUnit: parsed.unitKey,
    quantityUnitLabel: parsed.unitLabel,
    quantityFamily: parsed.family,
    quantityExp: parsed.exp,
    quantityItem: parsed.itemKey || null,
    quantityItemLabel: parsed.itemLabel || null,
    quantityMeasure: measure || parsed.family
  };
}

export function parseQuantityStatement(text) {
  const wording = surface(text);
  if (!wording || /\?\s*$/.test(String(text ?? '').trim())) return null;
  if (isQuestionText(text)) return null;
  if (/\b(?:not|never|cannot|can't|doesn't|don't|isn't|aren't|wasn't|weren't)\b/i.test(wording)) return null;
  let m;
  if ((m = /^(.+?)\s+weighs\s+(.+)$/i.exec(wording))) {
    const parsed = parseAmountAndUnit(m[2], { allowed: ['mass'] });
    if (parsed) return makeQuantityFact(m[1], parsed, 'mass', wording);
    const unknown = unknownAmountPhrase(m[2]);
    return unknown ? makeQuantityFact(m[1], unknownParsed(unknown.rawAmount, 'mass'), 'mass', wording) : null;
  }
  if ((m = /^(.+?)\s+has\s+a\s+(?:weight|mass)\s+of\s+(.+)$/i.exec(wording))) {
    const parsed = parseAmountAndUnit(m[2], { allowed: ['mass'] });
    if (parsed) return makeQuantityFact(m[1], parsed, 'mass', wording);
    const unknown = unknownAmountPhrase(m[2]);
    return unknown ? makeQuantityFact(m[1], unknownParsed(unknown.rawAmount, 'mass'), 'mass', wording) : null;
  }
  if ((m = /^(.+?)\s+is\s+(.+?)\s+long$/i.exec(wording))) {
    const parsed = parseAmountAndUnit(m[2], { allowed: ['length'] });
    if (parsed) return makeQuantityFact(m[1], parsed, 'length', wording);
    const unknown = unknownAmountPhrase(m[2]);
    return unknown ? makeQuantityFact(m[1], unknownParsed(unknown.rawAmount, 'length'), 'length', wording) : null;
  }
  if ((m = /^(.+?)\s+(holds|contains|has|have)\s+(.+)$/i.exec(wording))) {
    const verb = m[2].toLowerCase();
    const parsedMass = parseAmountAndUnit(m[3], { allowed: ['mass'] });
    if (parsedMass) return makeQuantityFact(m[1], parsedMass, 'mass', wording);
    const parsedLength = parseAmountAndUnit(m[3], { allowed: ['length'] });
    if (parsedLength) return makeQuantityFact(m[1], parsedLength, 'length', wording);
    const parsedVolume = parseAmountAndUnit(m[3], { allowed: ['volume'] });
    if (parsedVolume) return makeQuantityFact(m[1], parsedVolume, 'volume', wording);
    const parsedCount = parseAmountAndUnit(m[3], { allowed: ['count'] });
    if (parsedCount) return makeQuantityFact(m[1], parsedCount, 'count', wording);
    const unknown = unknownAmountPhrase(m[3]);
    if (unknown) {
      const family = verb === 'holds' || verb === 'contains' ? 'volume' : 'count';
      return makeQuantityFact(m[1], unknownParsed(unknown.rawAmount, family), family, wording);
    }
    return null;
  }
  if ((m = /^there\s+(?:are|is)\s+(.+?)\s+in\s+(.+)$/i.exec(wording))) {
    const parsed = parseAmountAndUnit(m[1], { allowed: ['count', 'volume'] });
    if (parsed) return makeQuantityFact(m[2], parsed, parsed.family, wording);
    const unknown = unknownAmountPhrase(m[1]);
    return unknown ? makeQuantityFact(m[2], unknownParsed(unknown.rawAmount, 'count'), 'count', wording) : null;
  }
  return null;
}

function isQuantityFact(fact) {
  return !!(fact && fact.relation === 'quantity' && fact.quantityFamily && typeof fact.quantityKnown === 'boolean');
}

function quantityFacts(facts) {
  return (facts || []).filter(isQuantityFact);
}

function findQuantity(qfacts, subject, { family = null, itemKey = null, familyOnly = false } = {}) {
  const key = subjectKey(subject);
  const matches = qfacts.filter(f => f.subjectKey === key);
  if (!matches.length) return null;
  let pool = matches;
  if (family) pool = matches.filter(f => f.quantityFamily === family);
  if (itemKey) pool = pool.filter(f => f.quantityFamily === 'count' && f.quantityUnit === itemKey);
  if (pool.length) return pool[pool.length - 1];
  if (familyOnly) return null;
  return matches[matches.length - 1];
}

function factToOperand(fact) {
  if (!fact) return { status: 'missing' };
  if (!fact.quantityKnown) return { status: 'unknown' };
  return {
    status: 'ok', amount: fact.quantityValue, unitKey: fact.quantityUnit, unitLabel: fact.quantityUnitLabel,
    family: fact.quantityFamily, exp: fact.quantityExp, itemKey: fact.quantityItem, itemLabel: fact.quantityItemLabel,
    display: fact.object, subjectLabel: fact.subject, recordId: fact.recordId, literal: false, fact
  };
}

function factsForOperand(text, qfacts, { family = null, itemKey = null } = {}) {
  const literal = parseAmountAndUnit(text, { allowed: family ? [family] : null });
  if (literal && literal.known) {
    return {
      status: 'ok', amount: literal.amount, unitKey: literal.unitKey, unitLabel: literal.unitLabel,
      family: literal.family, exp: literal.exp, itemKey: literal.itemKey, itemLabel: literal.itemLabel,
      display: literal.display, subjectLabel: null, recordId: null, literal: true
    };
  }
  if (literal && !literal.known) return { status: 'unknown' };
  return factToOperand(findQuantity(qfacts, text, { family, itemKey }));
}

function subjectFacts(qfacts, text) {
  const key = subjectKey(text);
  return qfacts.filter(f => f.subjectKey === key);
}

function genericOperands(subjA, subjB, qfacts) {
  const litA = parseAmountAndUnit(subjA);
  const litB = parseAmountAndUnit(subjB);
  if ((litA && litA.known) || (litB && litB.known)) {
    return [factsForOperand(subjA, qfacts), factsForOperand(subjB, qfacts)];
  }
  const listA = subjectFacts(qfacts, subjA);
  const listB = subjectFacts(qfacts, subjB);
  if (listA.length && listB.length) {
    for (let i = listA.length - 1; i >= 0; i--) {
      for (let j = listB.length - 1; j >= 0; j--) {
        const fa = listA[i], fb = listB[j];
        if (fa.quantityFamily === fb.quantityFamily &&
          (fa.quantityFamily !== 'count' || fa.quantityUnit === fb.quantityUnit)) {
          return [factToOperand(fa), factToOperand(fb)];
        }
      }
    }
    return [factToOperand(listA[listA.length - 1]), factToOperand(listB[listB.length - 1])];
  }
  return [factsForOperand(subjA, qfacts), factsForOperand(subjB, qfacts)];
}

function infoFromOperand(op) {
  return { family: op.family, unit: op.unitKey, exp: op.exp, label: op.unitLabel };
}

function valueForFamily(op) {
  if (op.family === 'count') return null;
  return shiftDecimal(op.amount, op.exp);
}

function convertOperandAmount(op, targetExp) {
  if (op.family === 'count') return op.amount;
  return shiftDecimal(op.amount, op.exp - targetExp);
}

function compareOperands(a, b) {
  if (a.family === 'count' || b.family === 'count') {
    return decimalCompare(a.amount, b.amount);
  }
  return decimalCompare(valueForFamily(a), valueForFamily(b));
}

function refusalTextForFamilies(op, famA, famB) {
  if (op === 'convert') return 'I cannot convert ' + famA + ' to ' + famB + '.';
  if (op === 'compare' || op === 'difference') return 'I cannot compare ' + famA + ' with ' + famB + '.';
  return 'I cannot add ' + famA + ' and ' + famB + '.';
}

function countUnitsCompatible(a, b) {
  return a.family !== 'count' || b.family !== 'count' || a.itemKey === b.itemKey;
}

function countRefusal(a, b) {
  return 'I cannot compare ' + (a.itemLabel || a.itemKey) + ' with ' + (b.itemLabel || b.itemKey) + '.';
}

function parseSubjectPair(text) {
  const m = /^(.+?)\s+or\s+(.+)$/i.exec(text);
  if (!m) return null;
  return [m[1], m[2]];
}

function parseLiteralQuantity(text) {
  const parsed = parseAmountAndUnit(text);
  if (!parsed || !parsed.known) return null;
  return { parsed, info: { family: parsed.family, unit: parsed.unitKey, label: parsed.unitLabel, exp: parsed.exp } };
}

export function parseQuantityQuestion(text) {
  const wording = surface(text);
  if (!wording) return null;
  let m;

  // Conversion questions with literal quantities.
  if ((m = /^how many (.+?)\s+(?:are|is)\s+(?:there\s+)?(?:in\s+|equal to\s+)?(.+)$/i.exec(wording))) {
    const target = parseUnitToken(m[1]);
    const source = parseAmountAndUnit(m[2]);
    if (target && source && source.known) {
      return { type: 'convert', wording, amount: source.amount, rawAmount: source.rawAmount, sourceUnit: source.unitKey, sourceLabel: source.unitLabel, sourceFamily: source.family, targetUnit: target.unit, targetLabel: target.label, targetFamily: target.family };
    }
  }
  if ((m = /^how many (.+?) in (.+)$/i.exec(wording))) {
    const target = parseUnitToken(m[1]);
    const source = parseAmountAndUnit(m[2]);
    if (target && source && source.known) {
      return { type: 'convert', wording, amount: source.amount, rawAmount: source.rawAmount, sourceUnit: source.unitKey, sourceLabel: source.unitLabel, sourceFamily: source.family, targetUnit: target.unit, targetLabel: target.label, targetFamily: target.family };
    }
  }
  if ((m = /^convert\s+(.+?)\s+(?:to|into)\s+(.+)$/i.exec(wording))) {
    const source = parseAmountAndUnit(m[1]);
    const target = parseUnitToken(m[2]);
    if (source && source.known && target) {
      return { type: 'convert', wording, amount: source.amount, rawAmount: source.rawAmount, sourceUnit: source.unitKey, sourceLabel: source.unitLabel, sourceFamily: source.family, targetUnit: target.unit, targetLabel: target.label, targetFamily: target.family };
    }
  }
  if ((m = /^what\s+is\s+(.+?)\s+in\s+(.+)$/i.exec(wording))) {
    const source = parseAmountAndUnit(m[1]);
    const target = parseUnitToken(m[2]);
    if (source && source.known && target) {
      return { type: 'convert', wording, amount: source.amount, rawAmount: source.rawAmount, sourceUnit: source.unitKey, sourceLabel: source.unitLabel, sourceFamily: source.family, targetUnit: target.unit, targetLabel: target.label, targetFamily: target.family };
    }
  }

  // Conversion questions about a taught subject.
  if ((m = /^how many (.+?) does (.+?)\s+(weigh|hold|contain)$/i.exec(wording))) {
    const target = parseUnitToken(m[1]);
    if (target) {
      const family = m[3].toLowerCase() === 'weigh' ? 'mass' : 'volume';
      return { type: 'convert-subject', wording, subject: m[2], family, targetUnit: target.unit, targetLabel: target.label, targetFamily: target.family };
    }
  }
  if ((m = /^how much does (.+?)\s+weigh in (.+)$/i.exec(wording))) {
    const target = parseUnitToken(m[2]);
    if (target) {
      return { type: 'convert-subject', wording, subject: m[1], family: 'mass', targetUnit: target.unit, targetLabel: target.label, targetFamily: target.family };
    }
  }
  if ((m = /^how much does (.+?)\s+(?:hold|contain) in (.+)$/i.exec(wording))) {
    const target = parseUnitToken(m[2]);
    if (target) {
      return { type: 'convert-subject', wording, subject: m[1], family: 'volume', targetUnit: target.unit, targetLabel: target.label, targetFamily: target.family };
    }
  }
  if ((m = /^how many (.+?) long is (.+)$/i.exec(wording)) || (m = /^how long is (.+?) in (.+)$/i.exec(wording))) {
    const target = parseUnitToken(/^how many/i.test(wording) ? m[1] : m[2]);
    const subject = /^how many/i.test(wording) ? m[2] : m[1];
    if (target && target.family === 'length') {
      return { type: 'convert-subject', wording, subject, family: 'length', targetUnit: target.unit, targetLabel: target.label, targetFamily: target.family };
    }
  }

  // Value questions.
  if ((m = /^how many (.+?) in (.+)$/i.exec(wording))) {
    if (!/^more\b/i.test(m[1]) && !/\bthan\b/i.test(m[2]) && !/\b(?:are|is|does|do|were|was)\b/i.test(m[1])) {
      const item = lower(m[1]);
      return { type: 'value', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subject: m[2], wording };
    }
  }
  if ((m = /^how much does (.+?)\s+weigh$/i.exec(wording))) {
    return { type: 'value', family: 'mass', subject: m[1], wording };
  }
  if ((m = /^how heavy is (.+)$/i.exec(wording))) {
    return { type: 'value', family: 'mass', subject: m[1], wording };
  }
  if ((m = /^what is the (?:weight|mass) of (.+)$/i.exec(wording))) {
    return { type: 'value', family: 'mass', subject: m[1], wording };
  }
  if ((m = /^how long is (.+)$/i.exec(wording)) || (m = /^what is the length of (.+)$/i.exec(wording))) {
    return { type: 'value', family: 'length', subject: m[1], wording };
  }
  if ((m = /^how much does (.+?)\s+(?:hold|contain)$/i.exec(wording)) || (m = /^what is the volume of (.+)$/i.exec(wording))) {
    return { type: 'value', family: 'volume', subject: m[1], wording };
  }
  if ((m = /^how many (.+?) (?:are|is) (?:there\s+)?(?:in|on)\s+(.+)$/i.exec(wording))) {
    if (!/^more\b/i.test(m[1]) && !/\bthan\b/i.test(m[2]) && !/\band\b.*\baltogether\b/i.test(m[2])) {
      const item = lower(m[1]);
      return { type: 'value', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subject: m[2], wording };
    }
  }
  if ((m = /^how many (.+?) (?:does|do) (.+?)\s+(?:have|hold|contain)$/i.exec(wording))) {
    if (!/^more\b/i.test(m[1]) && !/\bthan\b/i.test(wording)) {
      const item = lower(m[1]);
      return { type: 'value', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subject: m[2], wording };
    }
  }

  // Comparisons.
  if ((m = /^which (?:is|are) (heavier|lighter),?\s*(.+)$/i.exec(wording))) {
    const pair = parseSubjectPair(m[2]);
    if (pair) return { type: 'compare', family: 'mass', cue: m[1].toLowerCase(), subjects: pair, wording };
  }
  if ((m = /^which (?:is|are) (longer|shorter),?\s*(.+)$/i.exec(wording))) {
    const pair = parseSubjectPair(m[2]);
    if (pair) return { type: 'compare', family: 'length', cue: m[1].toLowerCase(), subjects: pair, wording };
  }
  if ((m = /^which (?:holds|contains) (more|less),?\s*(.+)$/i.exec(wording))) {
    const pair = parseSubjectPair(m[2]);
    if (pair) return { type: 'compare', family: 'volume', cue: m[1].toLowerCase(), subjects: pair, wording };
  }
  if ((m = /^which (?:has|have|holds|contains) (more|fewer|less)\s+([^,]+?),\s*(.+)$/i.exec(wording)) ||
      (m = /^which (?:has|have|holds|contains) (more|fewer|less)\s+(\S+)\s+((?:the |a |an )?.+?\s+or\s+(?:the |a |an )?.+)$/i.exec(wording))) {
    const pair = parseSubjectPair(m[3]);
    if (pair) {
      const item = lower(m[2]);
      return { type: 'compare', family: 'count', cue: m[1].toLowerCase(), itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subjects: pair, wording };
    }
  }
  if ((m = /^is (.+?)\s+(heavier|lighter|longer|shorter) than (.+)$/i.exec(wording))) {
    const cue = m[2].toLowerCase();
    const family = cue === 'heavier' || cue === 'lighter' ? 'mass' : 'length';
    return { type: 'compare-yesno', family, cue, subjects: [m[1], m[3]], wording };
  }
  if ((m = /^does (.+?)\s+(?:weigh more than|hold more than|have more (.+?) than)\s*(.+)$/i.exec(wording))) {
    if (/weigh more than/i.test(m[0])) return { type: 'compare-yesno', family: 'mass', subjects: [m[1], m[3]], wording };
    if (/hold more than/i.test(m[0])) return { type: 'compare-yesno', family: 'volume', subjects: [m[1], m[3]], wording };
    const item = lower(m[2]);
    return { type: 'compare-yesno', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subjects: [m[1], m[3]], wording };
  }

  // Differences and "how many more" questions.
  if ((m = /^what is the difference(?: in (weight|mass|length|volume))? between (.+?) and (.+)$/i.exec(wording))) {
    const cue = m[1] ? m[1].toLowerCase() : null;
    const family = cue === 'weight' || cue === 'mass' ? 'mass' : (cue || null);
    return { type: 'difference', family, subjects: [m[2], m[3]], wording };
  }
  if ((m = /^how much (heavier|lighter|longer|shorter) is (.+?) than (.+)$/i.exec(wording))) {
    const cue = m[1].toLowerCase();
    const family = cue === 'heavier' || cue === 'lighter' ? 'mass' : 'length';
    return { type: 'difference', family, cue, subjects: [m[2], m[3]], wording };
  }
  if ((m = /^how much more does (.+?)\s+(weigh|hold)\s+than (.+)$/i.exec(wording))) {
    const family = m[2].toLowerCase() === 'weigh' ? 'mass' : 'volume';
    return { type: 'difference', family, cue: 'more', verb: m[2].toLowerCase(), subjects: [m[1], m[3]], wording };
  }
  if ((m = /^how many more (.+?) does (.+?)\s+(?:have|hold|contain)\s+than (.+)$/i.exec(wording))) {
    const item = lower(m[1]);
    return { type: 'difference', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, cue: 'more', subjects: [m[2], m[3]], wording };
  }
  if ((m = /^how many more (.+?) (?:are|is) (?:in|on)\s+(.+?) than (?:in |on )?(.+)$/i.exec(wording))) {
    const item = lower(m[1]);
    return { type: 'difference', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, cue: 'more', subjects: [m[2], m[3]], wording };
  }

  // Totals.
  if ((m = /^what is the (?:total|combined) (?:weight|mass) of (.+?) and (.+)$/i.exec(wording))) {
    return { type: 'total', family: 'mass', subjects: [m[1], m[2]], wording };
  }
  if ((m = /^what is the (?:total|combined) length of (.+?) and (.+)$/i.exec(wording))) {
    return { type: 'total', family: 'length', subjects: [m[1], m[2]], wording };
  }
  if ((m = /^what is the (?:total|combined) volume of (.+?) and (.+)$/i.exec(wording))) {
    return { type: 'total', family: 'volume', subjects: [m[1], m[2]], wording };
  }
  if ((m = /^what is the total number of (.+?) in (.+?) and (.+)$/i.exec(wording))) {
    const item = lower(m[1]);
    return { type: 'total', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subjects: [m[2], m[3]], wording };
  }
  if ((m = /^what is the (?:total|combined) of (.+?) and (.+)$/i.exec(wording))) {
    return { type: 'total', family: null, subjects: [m[1], m[2]], wording };
  }
  if ((m = /^how much do (.+?) and (.+?) weigh(?: altogether| in total)?$/i.exec(wording))) {
    return { type: 'total', family: 'mass', subjects: [m[1], m[2]], wording };
  }
  if ((m = /^how many (.+?) do (.+?) and (.+?) have(?: altogether| in total)?$/i.exec(wording))) {
    const item = lower(m[1]);
    return { type: 'total', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subjects: [m[2], m[3]], wording };
  }
  if ((m = /^how many (.+?) are in (.+?) and (.+?)(?: altogether| in total)?$/i.exec(wording))) {
    const item = lower(m[1]);
    return { type: 'total', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subjects: [m[2], m[3]], wording };
  }
  if ((m = /^(?:what is|add)\s+(.+?)\s+(?:plus|\+)\s+(.+)$/i.exec(wording))) {
    return { type: 'total', family: null, subjects: [m[1], m[2]], wording };
  }
  if ((m = /^add\s+(.+?)\s+and\s+(.+)$/i.exec(wording))) {
    return { type: 'total', family: null, subjects: [m[1], m[2]], wording };
  }
  return null;
}

function valueAnswer(fact) {
  const subject = fact.subject;
  const value = fact.object;
  if (fact.quantityFamily === 'mass') return upperFirst(subject) + ' weighs ' + value + '.';
  if (fact.quantityFamily === 'length') return upperFirst(subject) + ' is ' + value + ' long.';
  if (fact.quantityFamily === 'volume') return upperFirst(subject) + ' holds ' + value + '.';
  return upperFirst(subject) + ' has ' + value + '.';
}

function answerConversion(q) {
  if (q.sourceFamily !== q.targetFamily) {
    return { status: 'refuse', text: refusalTextForFamilies('convert', q.sourceFamily, q.targetFamily), reason: 'mixed-family-conversion' };
  }
  if (q.sourceFamily === 'count') {
    return { status: 'refuse', text: 'I cannot convert count.', reason: 'count-conversion' };
  }
  const sourceInfo = parseUnitToken(q.sourceUnit);
  const targetInfo = parseUnitToken(q.targetUnit);
  const converted = convertAmount(q.amount, sourceInfo, targetInfo);
  if (converted == null) return { status: 'abstain', reason: 'conversion-not-possible' };
  const from = formatAmountUnit(q.amount, q.sourceLabel);
  const to = formatAmountUnit(converted, q.targetLabel);
  return { status: 'answer', text: from + ' is ' + to + '.', answer: from + ' is ' + to, converted, ...{} };
}

function answerCompare(q, qfacts) {
  const [subjA, subjB] = q.subjects;
  const baseOpts = { family: q.family, itemKey: q.itemKey || null };
  const a = findQuantity(qfacts, subjA, { ...baseOpts, familyOnly: false });
  const b = findQuantity(qfacts, subjB, { ...baseOpts, familyOnly: false });
  if (!a || !b) return { status: 'abstain', reason: 'untaught-quantity' };
  if (!a.quantityKnown || !b.quantityKnown) return { status: 'abstain', reason: 'unknown-quantity' };
  const opA = { status: 'ok', amount: a.quantityValue, unitKey: a.quantityUnit, unitLabel: a.quantityUnitLabel, family: a.quantityFamily, exp: a.quantityExp, itemKey: a.quantityItem, itemLabel: a.quantityItemLabel, display: a.object, subjectLabel: a.subject, fact: a };
  const opB = { status: 'ok', amount: b.quantityValue, unitKey: b.quantityUnit, unitLabel: b.quantityUnitLabel, family: b.quantityFamily, exp: b.quantityExp, itemKey: b.quantityItem, itemLabel: b.quantityItemLabel, display: b.object, subjectLabel: b.subject, fact: b };
  if (opA.family !== opB.family) {
    return { status: 'refuse', text: refusalTextForFamilies('compare', opA.family, opB.family), reason: 'mixed-family-compare' };
  }
  if (opA.family !== q.family) return { status: 'abstain', reason: 'wrong-family-for-compare' };
  if (!countUnitsCompatible(opA, opB)) return { status: 'refuse', text: countRefusal(opA, opB), reason: 'mixed-count-items' };
  const cmp = compareOperands(opA, opB);
  if (cmp == null) return { status: 'abstain', reason: 'compare-failed' };
  const wantHigher = ['heavier', 'longer', 'more'].includes(q.cue);
  if (cmp === 0) {
    const text = 'They are the same: ' + opA.display + ' is equal to ' + opB.display + '.';
    return { status: 'answer', text, answer: text, values: [opA.display, opB.display], recordIds: [a.recordId, b.recordId].filter(Boolean) };
  }
  let winner = cmp > 0 ? opA : opB;
  let loser = cmp > 0 ? opB : opA;
  if (!wantHigher) { const tmp = winner; winner = loser; loser = tmp; }
  let sentence;
  if (q.family === 'mass') sentence = upperFirst(winner.subjectLabel) + ' is ' + q.cue + ' than ' + loser.subjectLabel + ': ' + winner.display + ' is ' + (compareOperands(winner, loser) > 0 ? 'more' : 'less') + ' than ' + loser.display + '.';
  else if (q.family === 'length') sentence = upperFirst(winner.subjectLabel) + ' is ' + q.cue + ' than ' + loser.subjectLabel + ': ' + winner.display + ' is ' + (compareOperands(winner, loser) > 0 ? 'more' : 'less') + ' than ' + loser.display + '.';
  else if (q.family === 'volume') sentence = upperFirst(winner.subjectLabel) + ' holds ' + q.cue + ' than ' + loser.subjectLabel + ': ' + winner.display + ' is ' + (compareOperands(winner, loser) > 0 ? 'more' : 'less') + ' than ' + loser.display + '.';
  else sentence = upperFirst(winner.subjectLabel) + ' has ' + q.cue + ' ' + (q.itemLabel || winner.itemLabel) + ' than ' + loser.subjectLabel + ': ' + winner.display + ' is ' + (compareOperands(winner, loser) > 0 ? 'more' : 'less') + ' than ' + loser.display + '.';
  return { status: 'answer', text: sentence, answer: sentence, values: [opA.display, opB.display], recordIds: [a.recordId, b.recordId].filter(Boolean) };
}

function answerCompareYesNo(q, qfacts) {
  const cue = q.cue || (q.family === 'mass' ? 'heavier' : (q.family === 'length' ? 'longer' : 'more'));
  const base = answerCompare({ ...q, cue }, qfacts);
  if (base.status !== 'answer') return base;
  const [a, b] = q.subjects;
  const fa = findQuantity(qfacts, a, { family: q.family, itemKey: q.itemKey || null });
  const fb = findQuantity(qfacts, b, { family: q.family, itemKey: q.itemKey || null });
  if (!fa || !fb) return { status: 'abstain', reason: 'untaught-quantity' };
  const cmp = compareOperands(
    { amount: fa.quantityValue, family: fa.quantityFamily, exp: fa.quantityExp, itemKey: fa.quantityItem },
    { amount: fb.quantityValue, family: fb.quantityFamily, exp: fb.quantityExp, itemKey: fb.quantityItem }
  );
  const lowerCue = cue === 'lighter' || cue === 'shorter' || cue === 'less' || cue === 'fewer';
  const yes = lowerCue ? cmp < 0 : cmp > 0;
  const text = (yes ? 'Yes, ' : 'No, ') + base.text.charAt(0).toLowerCase() + base.text.slice(1);
  return { ...base, text, answer: text, yes };
}

function answerDifference(q, qfacts) {
  const [subjA, subjB] = q.subjects;
  const itemKey = q.itemKey || null;
  const [a, b] = q.family
    ? [factsForOperand(subjA, qfacts, { family: q.family, itemKey }), factsForOperand(subjB, qfacts, { family: q.family, itemKey })]
    : genericOperands(subjA, subjB, qfacts);
  if (a.status !== 'ok' || b.status !== 'ok') {
    if (a.status === 'unknown' || b.status === 'unknown') return { status: 'abstain', reason: 'unknown-quantity' };
    return { status: 'abstain', reason: 'untaught-quantity' };
  }
  if (a.family !== b.family) return { status: 'refuse', text: refusalTextForFamilies('difference', a.family, b.family), reason: 'mixed-family-difference' };
  if (q.family && a.family !== q.family) return { status: 'abstain', reason: 'wrong-family-for-difference' };
  if (!countUnitsCompatible(a, b)) return { status: 'refuse', text: countRefusal(a, b), reason: 'mixed-count-items' };
  const cmp = compareOperands(a, b);
  if (cmp == null) return { status: 'abstain', reason: 'difference-failed' };
  const wantMore = q.cue === 'heavier' || q.cue === 'longer' || q.cue === 'more';
  const wantLess = q.cue === 'lighter' || q.cue === 'shorter' || q.cue === 'less';
  if ((wantMore && cmp < 0) || (wantLess && cmp > 0)) {
    const text = upperFirst(a.subjectLabel || subjA) + ' is not ' + (q.cue || 'more') + ' than ' + (b.subjectLabel || subjB) + ': ' + a.display + ' is ' + (cmp < 0 ? 'less' : 'more') + ' than ' + b.display + '.';
    return { status: 'answer', text, answer: text, values: [a.display, b.display], negativeDirection: true, recordIds: [a.recordId, b.recordId].filter(Boolean) };
  }
  let larger = cmp >= 0 ? a : b;
  let smaller = cmp >= 0 ? b : a;
  const resultUnitExp = larger.family === 'count' ? null : larger.exp;
  const largerAmount = larger.amount;
  const smallerConverted = larger.family === 'count' ? smaller.amount : shiftDecimal(smaller.amount, smaller.exp - larger.exp);
  const diff = decimalAddSub(largerAmount, smallerConverted, '-');
  if (diff == null) return { status: 'abstain', reason: 'difference-failed' };
  const resultUnitLabel = larger.family === 'count' ? larger.itemLabel : larger.unitLabel;
  const resultDisplay = larger.family === 'count'
    ? formatCountValue(diff, larger.itemKey, larger.itemLabel)
    : formatAmountUnit(diff, larger.unitLabel);
  const working = larger.display + ' - ' + smaller.display + ' = ' + resultDisplay;
  let text;
  if (q.family === 'count' && q.cue === 'more') {
    const subjLabel = upperFirst(a.subjectLabel || subjA);
    const otherLabel = b.subjectLabel || subjB;
    if (larger === a) {
      const moreLabel = diff === '1' ? singularize(q.itemKey || a.itemKey) : (q.itemLabel || a.itemLabel);
      text = subjLabel + ' has ' + diff + ' more ' + moreLabel + ' than ' + otherLabel + ': ' + working + '.';
    } else {
      text = 'The difference is ' + resultDisplay + ': ' + working + '.';
    }
  } else if (q.cue === 'heavier' || q.cue === 'lighter' || q.cue === 'longer' || q.cue === 'shorter') {
    const subject = upperFirst(a.subjectLabel || subjA);
    const cmpWord = q.cue;
    if (larger === a) text = subject + ' is ' + resultDisplay + ' ' + cmpWord + ' than ' + (b.subjectLabel || subjB) + ': ' + working + '.';
    else text = subject + ' is not ' + cmpWord + ' than ' + (b.subjectLabel || subjB) + ': ' + larger.display + ' is more than ' + smaller.display + '.';
  } else if (q.verb === 'weigh' || q.verb === 'hold') {
    const subject = upperFirst(a.subjectLabel || subjA);
    const verb = q.verb === 'weigh' ? 'weighs' : 'holds';
    if (larger === a) text = subject + ' ' + verb + ' ' + resultDisplay + ' more than ' + (b.subjectLabel || subjB) + ': ' + working + '.';
    else text = 'The difference is ' + resultDisplay + ': ' + working + '.';
  } else {
    text = 'The difference is ' + resultDisplay + ': ' + working + '.';
  }
  void resultUnitExp; void resultUnitLabel;
  return { status: 'answer', text, answer: text, working, difference: diff, values: [a.display, b.display], recordIds: [a.recordId, b.recordId].filter(Boolean) };
}

function answerTotal(q, qfacts) {
  const [subjA, subjB] = q.subjects;
  const itemKey = q.itemKey || null;
  const [a, b] = q.family
    ? [factsForOperand(subjA, qfacts, { family: q.family, itemKey }), factsForOperand(subjB, qfacts, { family: q.family, itemKey })]
    : genericOperands(subjA, subjB, qfacts);
  if (a.status !== 'ok' || b.status !== 'ok') {
    if (a.status === 'unknown' || b.status === 'unknown') return { status: 'abstain', reason: 'unknown-quantity' };
    return { status: 'abstain', reason: 'untaught-quantity' };
  }
  if (a.family !== b.family) return { status: 'refuse', text: refusalTextForFamilies('total', a.family, b.family), reason: 'mixed-family-total' };
  if (q.family && a.family !== q.family) return { status: 'abstain', reason: 'wrong-family-for-total' };
  if (!countUnitsCompatible(a, b)) return { status: 'refuse', text: countRefusal(a, b), reason: 'mixed-count-items' };
  const bConverted = a.family === 'count' ? b.amount : shiftDecimal(b.amount, b.exp - a.exp);
  const total = decimalAddSub(a.amount, bConverted, '+');
  if (total == null) return { status: 'abstain', reason: 'total-failed' };
  const resultDisplay = a.family === 'count'
    ? formatCountValue(total, a.itemKey, a.itemLabel)
    : formatAmountUnit(total, a.unitLabel);
  const working = a.display + ' + ' + b.display + ' = ' + resultDisplay;
  const text = 'The total is ' + resultDisplay + ': ' + working + '.';
  return { status: 'answer', text, answer: text, working, total, values: [a.display, b.display], recordIds: [a.recordId, b.recordId].filter(Boolean) };
}

export function answerQuantityQuestion(facts, question) {
  if (!question) return { status: 'abstain', reason: 'not-a-quantity-question' };
  if (question.type === 'convert') return answerConversion(question);
  const qfacts = quantityFacts(facts);
  if (!qfacts.length) return { status: 'abstain', reason: 'no-quantity-data' };
  if (question.type === 'convert-subject') {
    const fact = findQuantity(qfacts, question.subject, { family: question.family, familyOnly: true });
    if (!fact) return { status: 'abstain', reason: 'untaught-quantity' };
    if (!fact.quantityKnown) return { status: 'abstain', reason: 'unknown-quantity' };
    if (fact.quantityFamily === question.targetFamily && fact.quantityUnit === question.targetUnit) {
      const text = valueAnswer(fact);
      return { status: 'answer', text, answer: text, value: fact.object, family: fact.quantityFamily, unit: fact.quantityUnit, recordIds: [fact.recordId].filter(Boolean) };
    }
    return answerConversion({
      sourceFamily: fact.quantityFamily,
      sourceUnit: fact.quantityUnit,
      sourceLabel: fact.quantityUnitLabel,
      amount: fact.quantityValue,
      targetFamily: question.targetFamily,
      targetUnit: question.targetUnit,
      targetLabel: question.targetLabel
    });
  }

  if (question.type === 'value') {
    const fact = findQuantity(qfacts, question.subject, {
      family: question.family, itemKey: question.itemKey || null, familyOnly: true
    });
    if (!fact) return { status: 'abstain', reason: 'untaught-quantity' };
    if (!fact.quantityKnown) return { status: 'abstain', reason: 'unknown-quantity' };
    const text = valueAnswer(fact);
    return {
      status: 'answer', text, answer: text, value: fact.object,
      family: fact.quantityFamily, unit: fact.quantityUnit,
      recordIds: [fact.recordId].filter(Boolean)
    };
  }
  if (question.type === 'compare') return answerCompare(question, qfacts);
  if (question.type === 'compare-yesno') return answerCompareYesNo(question, qfacts);
  if (question.type === 'difference') return answerDifference(question, qfacts);
  if (question.type === 'total') return answerTotal(question, qfacts);
  return { status: 'abstain', reason: 'unsupported-quantity-question' };
}

export function quantityCount(facts) {
  return quantityFacts(facts).length;
}
