// Safe quantity reasoning: numbers with units in four families only
// (mass, length, volume, count). Exact factors only, no estimation, no
// multiplication or percentages, and every answer is backed by taught facts.

import { normalizeDecimal, shiftDecimal, decimalCompare, decimalAddSub, singularize, formatAmountUnit, formatCountValue } from './exact.js';
export { normalizeDecimal, shiftDecimal } from './exact.js';

const NUMBER_RE = /^\d+(?:\.\d+)?$/;

const NUMBER_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100
};
export function numberWordToDigit(text) {
  const key = String(text || '').trim().toLowerCase();
  if (NUMBER_RE.test(key)) return key;
  if (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, key)) return String(NUMBER_WORDS[key]);
  return null;
}
const DIGIT_WORDS = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen','twenty'];
export function digitToNumberWord(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 20) return null;
  return DIGIT_WORDS[n] || null;
}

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

export function surface(text) {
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

export function subjectKey(text) {
  return lower(text).replace(/^(?:a|an|the)\s+/, '').replace(/\s+/g, ' ').trim();
}

function subjectLabel(text) {
  const s = lower(text);
  if (!s) return '';
  if (/^(?:a|an|the)\s+/.test(s)) return s;
  return 'the ' + s;
}

export function parseUnitToken(text) {
  const key = lower(text);
  const info = UNITS[key];
  return info ? { ...info } : null;
}

function isQuestionText(text) {
  const raw = String(text ?? '').trim();
  if (/\?\s*$/.test(raw)) return true;
  return /^(?:what|which|where|when|who|whom|whose|why|how|is|are|was|were|do|does|did|could|would|should|will|can|has|have|convert|add)\b/i.test(surface(raw));
}

function convertAmount(amount, fromInfo, toInfo) {
  if (!fromInfo || !toInfo || fromInfo.family !== toInfo.family || fromInfo.family === 'count') return null;
  return shiftDecimal(amount, fromInfo.exp - toInfo.exp);
}

export function parseAmountAndUnit(text, { allowed = null } = {}) {
  const raw = lower(text);
  if (!raw) return null;
  let amountRaw, rest;
  const _firstToken = raw.split(' ')[0];
  const _digitFromWord = numberWordToDigit(_firstToken);
  const _numericFirst = NUMBER_RE.test(_firstToken) || _digitFromWord !== null;
  if (_numericFirst) {
    const m = /^(\S+)\s+(.+)$/.exec(raw);
    if (!m) return null;
    amountRaw = m[1]; rest = m[2];
  } else {
    const unknown = /^(a few|a couple of|several|many|some|lots of|a lot of|few|a handful of|not many|too many)\s+(.+)$/i.exec(raw);
    if (!unknown) return null;
    amountRaw = unknown[1].toLowerCase(); rest = unknown[2];
  }
  const known = _numericFirst;
  const unitInfo = parseUnitToken(rest);
  if (unitInfo) {
    if (allowed && !allowed.includes(unitInfo.family)) return null;
    const amount = known ? normalizeDecimal(_digitFromWord || amountRaw) : null;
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
    known, amount: known ? normalizeDecimal(_digitFromWord || amountRaw) : null, rawAmount: amountRaw,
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
  if ((m = /^(.+?)\s+(holds|contains|has|have|carries|carry)\s+(.+)$/i.exec(wording))) {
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
      const family = (verb === 'holds' || verb === 'contains' || verb === 'carries' || verb === 'carry') ? 'volume' : 'count';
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

function findQuantity(qfacts, subject, { family = null, itemKey = null, familyOnly = false, timeModifier = null } = {}) {
  const key = subjectKey(subject);
  let matches = qfacts.filter(f => f.subjectKey === key);
  if (!matches.length) return null;
  // Honour a time modifier the same way colour facts do: a modified question
  // answers only its own modified fact; a plain question abstains on a
  // conflicting set of time-modified facts.
  const tm = timeModifier || null;
  if (tm) {
    const withMod = matches.filter(f => f.timeModifier === tm);
    if (withMod.length) matches = withMod;
    else if (matches.some(f => f.timeModifier)) matches = [];
  } else {
    const modified = matches.filter(f => f.timeModifier);
    const hasPlain = matches.some(f => !f.timeModifier);
    if (!hasPlain && modified.length > 1) {
      const distinct = new Set(modified.map(f => String(f.object || '').trim().toLowerCase()));
      if (distinct.size > 1) return null;
    }
    if (hasPlain) {
      const plain = matches.filter(f => !f.timeModifier);
      if (plain.length) matches = plain;
    }
  }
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

function valueForFamily(op) {
  if (op.family === 'count') return null;
  return shiftDecimal(op.amount, op.exp);
}

function compareOperands(a, b) {
  if (a.family === 'count' || b.family === 'count') {
    return decimalCompare(a.amount, b.amount);
  }
  return decimalCompare(valueForFamily(a), valueForFamily(b));
}

function refusalTextForFamilies() {
  // Refusal wording is learned separately by the refused reply kind.
  return '';
}

function countUnitsCompatible(a, b) {
  return a.family !== 'count' || b.family !== 'count' || a.itemKey === b.itemKey;
}

function countRefusal() {
  return '';
}

function parseSubjectPair(text) {
  const m = /^(.+?)\s+or\s+(.+)$/i.exec(text);
  if (!m) return null;
  return [m[1], m[2]];
}

export function parseQuantityQuestion(text) {
  let wording = surface(text).replace(/\s+(?:now|today|currently|right now)$/i, '').trim();
  if (!wording) return null;
  // Phase 56bl: total adverbs may sit after "there" or before the final subject.
  wording = wording.replace(/\b(are|is) there (?:in total|altogether|all together|in all) (in|on)\b/gi, '$1 there $2');
  // Phase 56bl Job G: progressive "holding ... than" comparisons.
  wording = wording.replace(/^is (.+?) holding (.+?) than (.+)$/i, 'does $1 hold $2 than $3');
  // Phase 56bm Job E: progressive "holding ... as many/same number".
  wording = wording.replace(/^is (.+?) holding as many (.+?) as (.+)$/i, 'does $1 hold as many $2 as $3');
  wording = wording.replace(/^is (.+?) holding the same number of (.+?) as (.+)$/i, 'does $1 hold the same number of $2 as $3');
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
    if (/\band\b/i.test(m[2]) && !/^more\b/i.test(m[1]) && !/\bthan\b/i.test(m[2])) {
      const item = lower(m[1]);
      let _subjPart = String(m[2]);
      _subjPart = _subjPart.replace(/^\s*(?:in total|altogether|all together|in all)\s+/i, '');
      _subjPart = _subjPart.replace(/\s+(?:in total|altogether|all together|in all)\s*$/i, '');
      const subjects = _subjPart.split(/\s+and\s+/i).map(x => x.trim()).filter(Boolean);
      if (subjects.length >= 2) {
        return { type: 'total', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subjects, wording, resultOnly: true };
      }
    }
    if (!/^more\b/i.test(m[1]) && !/\bthan\b/i.test(m[2]) && !/\band\b/i.test(m[2])) {
      const item = lower(m[1]);
      return { type: 'value', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subject: m[2], wording };
    }
  }
  if ((m = /^how many (.+?) (?:does|do) (.+?)\s+(?:have|hold|contain|carry)$/i.exec(wording))) {
    if (!/^more\b/i.test(m[1]) && !/\bthan\b/i.test(wording)) {
      const item = lower(m[1]);
      return { type: 'value', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subject: m[2], wording };
    }
  }

  if ((m = /^what (?:does|do|is|are) (.+?) (?:hold|contain|have|carry)\??$/i.exec(wording))) {
    return { type: 'value', family: null, subject: m[1], wording, bareWhat: true };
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
  if ((m = /^which (?:has|have|holds|contains) (more|fewer|less)\s+([^,]+?),\s*(.+)$/i.exec(wording)) ||
      (m = /^which (?:has|have|holds|contains) (more|fewer|less)\s+(\S+)\s+((?:the |a |an )?.+?\s+or\s+(?:the |a |an )?.+)$/i.exec(wording))) {
    const pair = parseSubjectPair(m[3]);
    if (pair) {
      const item = lower(m[2]);
      return { type: 'compare', family: 'count', cue: m[1].toLowerCase(), itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subjects: pair, wording };
    }
  }
  if ((m = /^which (?:holds|contains) (more|less),?\s*(.+)$/i.exec(wording))) {
    const pair = parseSubjectPair(m[2]);
    if (pair) return { type: 'compare', family: 'volume', cue: m[1].toLowerCase(), subjects: pair, wording };
  }
  if ((m = /^is (.+?)\s+(heavier|lighter|longer|shorter) than (.+)$/i.exec(wording))) {
    const cue = m[2].toLowerCase();
    const family = cue === 'heavier' || cue === 'lighter' ? 'mass' : 'length';
    return { type: 'compare', family, cue, subjects: [m[1], m[3]], wording };
  }
  if ((m = /^does (.+?)\s+(?:weigh|hold|have|contain|carry)s? (more|fewer|less)(?:\s+(.+?))?\s+than\s+(.+)$/i.exec(wording))) {
    const cue = String(m[2] || 'more').toLowerCase();
    const itemRaw = String(m[3] || '').trim();
    const subjA = m[1].trim();
    const subjB = m[4].trim();
    if (!itemRaw) {
      if (/weigh/i.test(m[0])) return { type: 'compare', family: 'mass', cue, subjects: [subjA, subjB], wording };
      if (/hold|contain|carry/i.test(m[0])) return { type: 'compare', family: 'volume', cue, subjects: [subjA, subjB], wording };
      return null;
    }
    const unit = parseUnitToken(itemRaw);
    if (unit) {
      const family = unit.family;
      if (family === 'count') return { type: 'compare-yesno', family, cue, itemKey: null, itemLabel: itemRaw, subjects: [subjA, subjB], wording };
      return { type: 'compare', family, cue, itemKey: null, itemLabel: itemRaw, subjects: [subjA, subjB], wording };
    }
    const item = lower(itemRaw);
    return { type: 'compare-yesno', family: 'count', cue, itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subjects: [subjA, subjB], wording };
  }

  // Equality comparisons of counts.
  if ((m = /^does (.+?) (?:hold|contain|have|carry)s? the same number of (.+?) as (.+)$/i.exec(wording))) {
    const item = lower(m[2]);
    return { type: 'compare-yesno', family: 'count', cue: 'same', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subjects: [m[1].trim(), m[3].trim()], wording };
  }
  if ((m = /^does (.+?) (?:hold|contain|have|carry)s? as many (.+?) as (.+)$/i.exec(wording))) {
    const item = lower(m[2]);
    return { type: 'compare-yesno', family: 'count', cue: 'same', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subjects: [m[1].trim(), m[3].trim()], wording };
  }

  // Pair comparisons of most/fewest/least.
  if ((m = /^which (?:holds?|contains?|has|have|carries?) (?:the )?(most|fewest|least) (.+?),\s*(.+)$/i.exec(wording))) {
    const pair = parseSubjectPair(m[3]);
    if (pair) {
      const item = lower(m[2]);
      const cueWord = m[1].toLowerCase() === 'least' ? 'fewest' : m[1].toLowerCase();
      const cue = cueWord === 'most' ? 'more' : 'fewer';
      return { type: 'compare', family: 'count', cue, itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subjects: pair, wording };
    }
  }
  // Extreme (most/fewest) across stored quantities.
  if ((m = /^which (?:holds?|contains?|has|have|carries?) (?:the )?(most|fewest|least) ([^,]+)$/i.exec(wording))) {
    const cue = m[1].toLowerCase() === 'least' ? 'fewest' : m[1].toLowerCase();
    const item = lower(m[2]);
    return { type: 'extreme', family: 'count', cue, itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, wording };
  }

  // Differences and "how many more" questions.
  if ((m = /^what is (?:the )?difference(?: in (weight|mass|length|volume))? between (.+?) and (.+)$/i.exec(wording))) {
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
  if ((m = /^how many (?:fewer|less) (.+?) does (.+?)\s+(?:have|hold|contain)\s+than (.+)$/i.exec(wording))) {
    const item = lower(m[1]);
    return { type: 'difference', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, cue: 'fewer', subjects: [m[2], m[3]], wording };
  }
  if ((m = /^how many more (.+?) (?:are|is) (?:in|on)\s+(.+?) than (?:in |on )?(.+)$/i.exec(wording))) {
    const item = lower(m[1]);
    return { type: 'difference', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, cue: 'more', subjects: [m[2], m[3]], wording };
  }

  // Totals.
  if ((m = /^what is (?:the )?(?:total|combined) (?:weight|mass) of (.+?) and (.+)$/i.exec(wording))) {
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
    return { type: 'total', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subjects: [m[2], m[3]], wording, resultOnly: true };
  }
  if ((m = /^(?:what is|add)\s+(.+?)\s+(?:plus|\+)\s+(.+)$/i.exec(wording))) {
    return { type: 'total', family: null, subjects: [m[1], m[2]], wording };
  }
  if ((m = /^add\s+(.+?)\s+and\s+(.+)$/i.exec(wording))) {
    return { type: 'total', family: null, subjects: [m[1], m[2]], wording };
  }

  // Aggregate counts of subjects by a quantity predicate.
  if ((m = /^how many (?:people|persons|things|items|objects) (?:hold|contain|have|carry) (.+)$/i.exec(wording))) {
    let rest = String(m[1]).trim().replace(/^(?:far|much)\s+/i, '');
    rest = rest.replace(/^(.+?)\s+or\s+(more|fewer|less)\s*$/i, (_, num, cmp) => (cmp.toLowerCase() === 'more' ? 'at least ' : 'at most ') + num.trim());
    if (/\band\b/i.test(rest)) return null;
    let mm;
    if ((mm = /^(more|fewer|less)\s+(.+?)\s+than\s+(.+)$/i.exec(rest))) {
      const comparator = mm[1].toLowerCase();
      const itemRaw = mm[2].trim();
      const thresholdRaw = mm[3].trim();
      const itemKey = itemRaw ? singularize(itemRaw.split(/\s+/).pop().toLowerCase()) : null;
      const ta = parseAmountAndUnit(thresholdRaw);
      if (ta && ta.known && ta.family === 'count') {
        return { type: 'count-subjects', family: 'count', countMode: 'threshold', comparator, itemKey: itemKey || ta.itemKey, itemLabel: itemKey || ta.itemLabel, thresholdType: 'amount', thresholdAmount: ta.amount, wording };
      }
      return { type: 'count-subjects', family: 'count', countMode: 'threshold', comparator, itemKey: itemKey || null, itemLabel: itemRaw || null, thresholdType: 'subject', thresholdSubject: thresholdRaw, thresholdAmount: null, wording };
    }
    if ((mm = /^(more|fewer|less)\s+than\s+(.+)$/i.exec(rest))) {
      const comparator = mm[1].toLowerCase();
      const thresholdRaw = mm[2].trim();
      const ta = parseAmountAndUnit(thresholdRaw);
      if (ta && ta.known && ta.family === 'count') {
        return { type: 'count-subjects', family: 'count', countMode: 'threshold', comparator, itemKey: ta.itemKey, itemLabel: ta.itemLabel, thresholdType: 'amount', thresholdAmount: ta.amount, wording };
      }
      return { type: 'count-subjects', family: 'count', countMode: 'threshold', comparator, itemKey: null, itemLabel: null, thresholdType: 'subject', thresholdSubject: thresholdRaw, thresholdAmount: null, wording };
    }
    if ((mm = /^(at least|at most|up to)\s+(.+)$/i.exec(rest))) {
      const comparator = mm[1].toLowerCase().replace(/\s+/g, '');
      const thresholdRaw = mm[2].trim();
      const ta = parseAmountAndUnit(thresholdRaw);
      if (ta && ta.known && ta.family === 'count') {
        return { type: 'count-subjects', family: 'count', countMode: 'threshold', comparator, itemKey: ta.itemKey, itemLabel: ta.itemLabel, thresholdType: 'amount', thresholdAmount: ta.amount, wording };
      }
      return { type: 'count-subjects', family: 'count', countMode: 'threshold', comparator, itemKey: null, itemLabel: null, thresholdType: 'subject', thresholdSubject: thresholdRaw, thresholdAmount: null, wording };
    }
    const pa = parseAmountAndUnit(rest.replace(/^exactly\s+/i, ''));
    if (pa && pa.known && pa.family === 'count') {
      return { type: 'count-subjects', family: 'count', countMode: 'exact', comparator: null, itemKey: pa.itemKey, itemLabel: pa.itemLabel, thresholdType: 'amount', thresholdAmount: pa.amount, wording };
    }
    const item = lower(rest);
    return { type: 'count-subjects', family: 'count', countMode: 'all', comparator: null, itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, thresholdType: null, thresholdAmount: null, wording };
  }

  // Totals phrased as "hold together" (possibly many subjects).
  if ((m = /^how many (.+?) (?:does|do) (.+?) hold (?:together|altogether|in total|in all)\??$/i.exec(wording))) {
    const item = lower(m[1]);
    const subjects = String(m[2]).split(/\s*,\s*|\s+and\s+/i).map(x => x.trim()).filter(Boolean);
    if (subjects.length >= 2) {
      return { type: 'total', family: 'count', itemKey: singularize(item.split(/\s+/).pop()), itemLabel: item, subjects, wording, resultOnly: true };
    }
  }
  return null;
}

function valueAnswer(fact) {
  // The owner's own stored statement is the answer wording.
  const wording = String(fact.wording || '').trim();
  if (wording) return wording.replace(/[.!?]+$/, '') + '.';
  return upperFirst(fact.subject + ' ' + fact.object);
}

function answerConversion(q) {
  if (q.sourceFamily !== q.targetFamily) {
    return { status: 'refuse', text: refusalTextForFamilies('convert', q.sourceFamily, q.targetFamily), reason: 'mixed-family-conversion' };
  }
  if (q.sourceFamily === 'count') {
    return { status: 'refuse', text: '', reason: 'count-conversion' };
  }
  const sourceInfo = parseUnitToken(q.sourceUnit);
  const targetInfo = parseUnitToken(q.targetUnit);
  const converted = convertAmount(q.amount, sourceInfo, targetInfo);
  if (converted == null) return { status: 'abstain', reason: 'conversion-not-possible' };
  const from = formatAmountUnit(q.amount, q.sourceLabel);
  const to = formatAmountUnit(converted, q.targetLabel);
  return { status: 'answer', text: from + ' = ' + to, answer: from + ' = ' + to, converted, ...{} };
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
    const text = 'neither, they both hold ' + opA.display;
    return { status: 'answer', text, answer: text, tied: true, values: [opA.display, opB.display], recordIds: [a.recordId, b.recordId].filter(Boolean) };
  }
  let winner = cmp > 0 ? opA : opB;
  let loser = cmp > 0 ? opB : opA;
  if (!wantHigher) { const tmp = winner; winner = loser; loser = tmp; }
  const sign = compareOperands(winner, loser) > 0 ? '>' : '<';
  const sentence = winner.display + ' ' + sign + ' ' + loser.display;
  return { status: 'answer', text: sentence, answer: sentence, winner: winner.subjectLabel, loser: loser.subjectLabel, values: [opA.display, opB.display], recordIds: [a.recordId, b.recordId].filter(Boolean) };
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
  const equality = cue === 'same' || cue === 'as many';
  const yes = equality ? cmp === 0 : (lowerCue ? cmp < 0 : cmp > 0);
  return { ...base, text: yes ? 'yes' : 'no', answer: yes ? 'yes' : 'no', yes };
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
  if (a.family === 'count' && cmp === 0) {
    return { status: 'answer', text: 'none', answer: 'none', working: a.display + ' - ' + b.display + ' = none', difference: 0, values: [a.display, b.display], recordIds: [a.recordId, b.recordId].filter(Boolean) };
  }
  const wantMore = q.cue === 'heavier' || q.cue === 'longer' || q.cue === 'more';
  const wantLess = q.cue === 'lighter' || q.cue === 'shorter' || q.cue === 'less' || q.cue === 'fewer';
  if (wantMore && cmp < 0) {
    const text = (a.subjectLabel || '') + ' holds fewer ' + (q.itemLabel || a.itemLabel || 'stones');
    return { status: 'answer', text: text.trim(), answer: text.trim(), values: [a.display, b.display], negativeDirection: true, recordIds: [a.recordId, b.recordId].filter(Boolean) };
  }
  if (wantLess && cmp > 0) {
    const text = (a.subjectLabel || '') + ' holds more ' + (q.itemLabel || a.itemLabel || 'stones');
    return { status: 'answer', text: text.trim(), answer: text.trim(), values: [a.display, b.display], negativeDirection: true, recordIds: [a.recordId, b.recordId].filter(Boolean) };
  }
  let larger = cmp >= 0 ? a : b;
  let smaller = cmp >= 0 ? b : a;
  const resultUnitExp = larger.family === 'count' ? null : larger.exp;
  const largerAmount = larger.amount;
  const smallerConverted = larger.family === 'count' ? smaller.amount : shiftDecimal(smaller.amount, smaller.exp - larger.exp);
  const diff = decimalAddSub(largerAmount, smallerConverted, '-');
  if (diff == null) return { status: 'abstain', reason: 'difference-failed' };
  const resultUnitLabel = larger.family === 'count' ? larger.itemLabel : larger.unitLabel;
  const _wordAmount = (op) => /^[a-z]+$/i.test(String(op.display || '').trim().split(/\s+/)[0] || '') && numberWordToDigit(String(op.display || '').trim().split(/\s+/)[0]) !== null;
  const _wordStyle = larger.family === 'count' && _wordAmount(larger) && _wordAmount(smaller);
  const resultDisplay = larger.family === 'count'
    ? (_wordStyle
        ? (digitToNumberWord(diff) || normalizeDecimal(diff)) + ' ' + (normalizeDecimal(diff) === '1' ? singularize(larger.itemKey) : (larger.itemLabel || larger.itemKey))
        : formatCountValue(diff, larger.itemKey, larger.itemLabel))
    : formatAmountUnit(diff, larger.unitLabel);
  const working = _wordStyle
    ? (larger.display + ' minus ' + smaller.display + ' is ' + resultDisplay)
    : (larger.display + ' - ' + smaller.display + ' = ' + resultDisplay);
  const text = working;
  void resultUnitExp; void resultUnitLabel;
  return { status: 'answer', text, answer: text, working, difference: diff, values: [a.display, b.display], recordIds: [a.recordId, b.recordId].filter(Boolean) };
}

function answerTotal(q, qfacts) {
  const subjects = Array.isArray(q.subjects) ? q.subjects.slice() : [q.subjects[0], q.subjects[1]];
  const itemKey = q.itemKey || null;
  let operands;
  if (q.family) {
    operands = subjects.map(s => factsForOperand(s, qfacts, { family: q.family, itemKey }));
  } else if (subjects.length === 2) {
    operands = genericOperands(subjects[0], subjects[1], qfacts);
  } else {
    operands = subjects.map(s => factsForOperand(s, qfacts));
  }
  for (const op of operands) {
    if (op.status !== 'ok') {
      if (op.status === 'unknown') return { status: 'abstain', reason: 'unknown-quantity' };
      return { status: 'abstain', reason: 'untaught-quantity' };
    }
  }
  const families = new Set(operands.map(o => o.family));
  if (families.size > 1) return { status: 'refuse', text: refusalTextForFamilies('total', operands[0].family, operands[1].family), reason: 'mixed-family-total' };
  if (q.family && operands[0].family !== q.family) return { status: 'abstain', reason: 'wrong-family-for-total' };
  for (let i = 1; i < operands.length; i++) {
    if (!countUnitsCompatible(operands[0], operands[i])) return { status: 'refuse', text: countRefusal(operands[0], operands[i]), reason: 'mixed-count-items' };
  }
  const first = operands[0];
  let total = first.amount;
  for (let i = 1; i < operands.length; i++) {
    const op = operands[i];
    const converted = first.family === 'count' ? op.amount : shiftDecimal(op.amount, op.exp - first.exp);
    total = decimalAddSub(total, converted, '+');
    if (total == null) return { status: 'abstain', reason: 'total-failed' };
  }
  const resultDisplay = first.family === 'count'
    ? (q.resultOnly
        ? (digitToNumberWord(total) || normalizeDecimal(total))
        : formatCountValue(total, first.itemKey, first.itemLabel))
    : formatAmountUnit(total, first.unitLabel);
  const working = operands.map(o => o.display).join(' + ') + ' = ' + resultDisplay;
  const text = q.resultOnly ? resultDisplay : working;
  return { status: 'answer', text, answer: text, working, total, values: operands.map(o => o.display), recordIds: operands.map(o => o.recordId).filter(Boolean) };
}

function countWord(n) {
  const words = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
  if (n >= 0 && n < words.length) return words[n];
  return String(n);
}

function answerCountSubjects(q, qfacts) {
  if (!qfacts.length) return { status: 'abstain', reason: 'no-quantity-data' };
  let itemKey = q.itemKey || null;
  let itemLabel = q.itemLabel || null;
  let thresholdAmount = q.thresholdAmount;
  let thresholdSubject = q.thresholdSubject || null;
  if (q.countMode === 'threshold' && q.thresholdType === 'subject') {
    const tf = findQuantity(qfacts, thresholdSubject, { family: 'count', itemKey: itemKey || null, familyOnly: true });
    if (!tf) return { status: 'abstain', reason: 'untaught-quantity' };
    if (!tf.quantityKnown) return { status: 'abstain', reason: 'unknown-quantity' };
    if (!itemKey) itemKey = tf.quantityItem;
    if (!itemLabel) itemLabel = tf.quantityItemLabel;
    thresholdAmount = tf.quantityValue;
  }
  if (!itemKey) return { status: 'abstain', reason: 'untaught-quantity' };
  if (!itemLabel) itemLabel = itemKey;

  const matchingSubjects = [...new Set(
    qfacts.filter(f => f.quantityFamily === 'count' && f.quantityUnit === itemKey).map(f => f.subject)
  )];
  if (!matchingSubjects.length) {
    if (!qfacts.length) return { status: 'abstain', reason: 'no-quantity-data' };
    return { status: 'answer', text: 'none', answer: 'none', count: 0, values: [], recordIds: [] };
  }

  // All mode: count every subject that holds the item, known or unknown.
  if (q.countMode === 'all') {
    const counted = matchingSubjects.slice();
    const recordIds = counted.map(s => findQuantity(qfacts, s, { family: 'count', itemKey, familyOnly: true })).map(f => f && f.recordId).filter(Boolean);
    return { status: 'answer', text: countWord(counted.length), answer: countWord(counted.length), count: counted.length, values: counted.map(s => (findQuantity(qfacts, s, { family: 'count', itemKey, familyOnly: true }) || {}).object).filter(Boolean), recordIds };
  }

  // Exact or threshold mode need known amounts.
  const hasUnknown = matchingSubjects.some(s => {
    const f = findQuantity(qfacts, s, { family: 'count', itemKey, familyOnly: true });
    return !f || !f.quantityKnown;
  });
  if (hasUnknown) return { status: 'abstain', reason: 'unknown-quantity' };
  const thr = Number(thresholdAmount);

  let wanted = [];
  if (q.countMode === 'exact') {
    wanted = matchingSubjects.filter(s => {
      const f = findQuantity(qfacts, s, { family: 'count', itemKey, familyOnly: true });
      return f && Number(f.quantityValue) === thr;
    });
  } else if (q.countMode === 'threshold') {
    const cmpFn = (q.comparator === 'more')
      ? (a, b) => a > b
      : (q.comparator === 'atleast')
        ? (a, b) => a >= b
        : (q.comparator === 'atmost' || q.comparator === 'upto')
          ? (a, b) => a <= b
          : (a, b) => a < b;
    wanted = matchingSubjects.filter(s => {
      const f = findQuantity(qfacts, s, { family: 'count', itemKey, familyOnly: true });
      return f && cmpFn(Number(f.quantityValue), thr);
    });
  }
  const recordIds = wanted.map(s => findQuantity(qfacts, s, { family: 'count', itemKey, familyOnly: true })).map(f => f && f.recordId).filter(Boolean);
  return { status: 'answer', text: countWord(wanted.length), answer: countWord(wanted.length), count: wanted.length, values: wanted.map(s => (findQuantity(qfacts, s, { family: 'count', itemKey, familyOnly: true }) || {}).object).filter(Boolean), recordIds };
}

function answerExtreme(q, qfacts) {
  if (!qfacts.length) return { status: 'abstain', reason: 'no-quantity-data' };
  const itemKey = q.itemKey || null;
  if (!itemKey) return { status: 'abstain', reason: 'untaught-quantity' };
  const matchingSubjects = [...new Set(
    qfacts.filter(f => f.quantityFamily === 'count' && f.quantityUnit === itemKey).map(f => f.subject)
  )];
  if (!matchingSubjects.length) return { status: 'abstain', reason: 'untaught-quantity' };
  const hasUnknown = matchingSubjects.some(s => {
    const f = findQuantity(qfacts, s, { family: 'count', itemKey, familyOnly: true });
    return !f || !f.quantityKnown;
  });
  if (hasUnknown) return { status: 'abstain', reason: 'unknown-quantity' };
  const entries = matchingSubjects.map(s => ({
    subject: s,
    amount: Number(findQuantity(qfacts, s, { family: 'count', itemKey, familyOnly: true }).quantityValue)
  }));
  const amounts = entries.map(e => e.amount);
  const target = (q.cue === 'most') ? Math.max(...amounts) : Math.min(...amounts);
  const winners = entries.filter(e => e.amount === target).map(e => e.subject);
  const text = winners.length === 1 ? winners[0] : winners.join(' and ');
  const recordIds = winners.map(s => findQuantity(qfacts, s, { family: 'count', itemKey, familyOnly: true })).map(f => f && f.recordId).filter(Boolean);
  return { status: 'answer', text, answer: text, values: winners.map(s => (findQuantity(qfacts, s, { family: 'count', itemKey, familyOnly: true }) || {}).object).filter(Boolean), recordIds };
}

export function answerQuantityQuestion(facts, question) {
  if (!question) return { status: 'abstain', reason: 'not-a-quantity-question' };
  if (question.type === 'convert') return answerConversion(question);
  const qfacts = quantityFacts(facts);
  if (!qfacts.length) return { status: 'abstain', reason: 'no-quantity-data' };
  if (question.type === 'convert-subject') {
    const fact = findQuantity(qfacts, question.subject, { family: question.family, familyOnly: true, timeModifier: question.timeModifier || null });
    if (!fact) return { status: 'abstain', reason: 'untaught-quantity' };
    if (!fact.quantityKnown) return { status: 'abstain', reason: 'unknown-quantity' };
    if (fact.quantityFamily === question.targetFamily && fact.quantityUnit === question.targetUnit) {
      const text = valueAnswer(fact);
      return { status: 'answer', text, answer: text, value: fact.object, family: fact.quantityFamily, unit: fact.quantityUnit, recordIds: [fact.recordId].filter(Boolean) };
    }
    return {
      ...answerConversion({
        sourceFamily: fact.quantityFamily,
        sourceUnit: fact.quantityUnit,
        sourceLabel: fact.quantityUnitLabel,
        amount: fact.quantityValue,
        targetFamily: question.targetFamily,
        targetUnit: question.targetUnit,
        targetLabel: question.targetLabel
      }),
      recordIds: [fact.recordId].filter(Boolean)
    };
  }

  if (question.type === 'value') {
    const fact = findQuantity(qfacts, question.subject, {
      family: question.family, itemKey: question.itemKey || null, familyOnly: true,
      timeModifier: question.timeModifier || null
    });
    if (!fact) return { status: 'abstain', reason: 'untaught-quantity' };
    if (!fact.quantityKnown) return { status: 'abstain', reason: 'unknown-quantity' };
    const _unit = fact.quantityFamily === 'count' ? '' : (' ' + String(fact.quantityUnitLabel || fact.quantityUnit || '').trim());
    const text = (String(fact.quantityRaw || fact.object || '').trim() + _unit).trim();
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
  if (question.type === 'count-subjects') return answerCountSubjects(question, qfacts);
  if (question.type === 'extreme') return answerExtreme(question, qfacts);
  return { status: 'abstain', reason: 'unsupported-quantity-question' };
}

export function quantityCount(facts) {
  return quantityFacts(facts).length;
}
