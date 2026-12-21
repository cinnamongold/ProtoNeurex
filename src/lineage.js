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

export function composeLineageParts(parts, cap = ENGINE_LINEAGE_BYTE_CAP, tail = '') {
  const list = (Array.isArray(parts) ? parts : []).map(p => ({ id: String(p.id ?? ''), wording: oneLine(p.wording || ''), suffix: oneLine(p.suffix || '') }));
  if (!list.length) return '';
  const tailText = oneLine(tail);
  const tailBytes = tailText ? byteLength(tailText) + 1 : 0;
  const bodyCap = tailText ? Math.max(0, cap - tailBytes) : cap;
  const finish = body => tailText ? (body ? body + ' ' + tailText : capLineageText(tailText, cap)) : body;
  const render = p => {
    const body = p.wording && p.suffix ? p.wording + ' ' + p.suffix : (p.wording || p.suffix);
    return body ? p.id + ': ' + body : p.id;
  };
  let joined = list.map(render).join('; ');
  if (byteLength(joined) <= bodyCap) return finish(joined);
  const working = list.map(p => ({ ...p }));
  for (let guard = 0; guard < 400; guard++) {
    joined = working.map(render).join('; ');
    if (byteLength(joined) <= bodyCap) return finish(joined);
    let longest = -1, longestBytes = 0;
    for (let i = 0; i < working.length; i++) {
      const bytes = byteLength(working[i].wording);
      if (bytes > longestBytes) { longestBytes = bytes; longest = i; }
    }
    if (longest < 0) break;
    const chars = Array.from(working[longest].wording);
    const nextLen = Math.max(0, Math.min(chars.length - 1, Math.floor(chars.length * 0.7)));
    working[longest].wording = chars.slice(0, nextLen).join('').trimEnd();
  }
  // If even bare ids cannot fit, capLineageText keeps the line capped.
  return finish(capLineageText(joined, bodyCap));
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
