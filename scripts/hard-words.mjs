export function harden(text, seed = 0, id = '') {
  const t = String(text || '').trim();
  if (!t) return t;
  const n = (seed + id.length) % 7;
  if (n === 0) return 'please tell me, ' + t;
  if (n === 1) return t + ' ' + t;
  if (n === 2) return 'can you say ' + t.replace(/\?$/, '') + '?';
  if (n === 3) return t.replace(/\bthe\b/gi, '').replace(/\s+/g, ' ').trim();
  if (n === 4) return 'hey, ' + t.replace(/([a-z])\s/, '$1, ');
  if (n === 5) return t.replace(/([a-z]{3,})/, (w) => w.slice(1) + w[0]);
  return 'just ' + t + ', thanks';
}
