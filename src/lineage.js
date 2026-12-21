// Engine answer lineage helpers. Lineage text is plain taught ids and
// taught wording, kept to one line and byte capped like diagnostics.

export const ENGINE_LINEAGE_BYTE_CAP = 240;
export const ENGINE_LINEAGE_MAX_FACTS = 6;

const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
function byteLength(text) {
  const s = String(text ?? '');
  if (encoder) return encoder.encode(s).length;
  return s.length;
}

export function oneLine(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

export function capLineageText(text, cap = ENGINE_LINEAGE_BYTE_CAP) {
  const raw = oneLine(text);
  const total = byteLength(raw);
  if (total <= cap) return raw;
  const chars = Array.from(raw);
  const marker = shown => '[truncated: shown ' + shown + ' of ' + total + ' bytes, cap ' + cap + ']';
  let lo = 0, hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const prefix = chars.slice(0, mid).join('');
    if (byteLength(prefix) + byteLength((prefix ? ' ' : '') + marker(byteLength(prefix))) <= cap) lo = mid;
    else hi = mid - 1;
  }
  const prefix = chars.slice(0, lo).join('');
  const shown = byteLength(prefix);
  return (prefix ? prefix + ' ' : '') + marker(shown);
}

export function hasEngineLineage(msg) {
  const lin = msg?.engineLineage;
  return !!(lin && Array.isArray(lin.factIds) && lin.factIds.length > 0 &&
    typeof lin.text === 'string' && lin.text.trim().length > 0);
}

export function lineageReadout(msg, cap = ENGINE_LINEAGE_BYTE_CAP) {
  if (!hasEngineLineage(msg)) return '';
  return capLineageText(msg.engineLineage.text, cap);
}
