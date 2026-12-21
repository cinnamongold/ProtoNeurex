// Shared exact decimal arithmetic helpers for quantity and chain reasoning.
// No floating point, no domain lists: decimal strings only.

const NUMBER_RE = /^\d+(?:\.\d+)?$/;

export function normalizeDecimal(value) {
  const s = String(value);
  if (!NUMBER_RE.test(s)) return null;
  let [intPart, fracPart = ''] = s.split('.');
  intPart = intPart.replace(/^0+(?=\d)/, '') || '0';
  fracPart = fracPart.replace(/0+$/, '');
  return fracPart ? intPart + '.' + fracPart : intPart;
}

export function shiftDecimal(value, places) {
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

export function decimalCompare(a, b) {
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

export function decimalAddSub(a, b, op) {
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

export function singularize(word) {
  if (word.endsWith('ies') && word.length > 3) return word.slice(0, -3) + 'y';
  if (/(?:ses|xes|zes|ches|shes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !/(?:ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

export function formatAmountUnit(amount, label) {
  return normalizeDecimal(amount) + ' ' + label;
}

function countLabel(itemKey, itemLabel, amount) {
  if (normalizeDecimal(amount) === '1') return singularize(itemKey);
  return itemLabel || itemKey;
}

export function formatCountValue(amount, itemKey, itemLabel) {
  return normalizeDecimal(amount) + ' ' + countLabel(itemKey, itemLabel, amount);
}
