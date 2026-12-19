// Differential analysis of corrections.
// Aligns an old reply and a corrected reply at token level (with a character
// diff inside changed spans) and extracts edit evidence: insertions, deletions,
// substitutions and reorderings with their surrounding context. No grammar
// rule or word list is built in; everything here is generic alignment.
// Fixtures belong in tests, never in this file.

const CHUNK_RE = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*|[^\p{L}\p{N}]+/gu;
const WORD_START_RE = /^[\p{L}\p{N}]/u;

export const DIFFERENTIAL_SCHEMA = 1;
export const MAJOR_EDIT_RATIO = 0.45;

// Tokenize text for alignment, keeping surface offsets when possible.
// With a tokenizer, punctuation chunks are split the same way the language
// model splits them, so keys line up with learned tokens.
export function alignmentTokens(text, tokenizer = null) {
  const str = String(text ?? '');
  const out = [];
  for (const m of str.matchAll(CHUNK_RE)) {
    const chunk = m[0];
    const base = m.index ?? 0;
    if (WORD_START_RE.test(chunk)) {
      out.push({ key: chunk.toLowerCase(), text: chunk, word: true, start: base, end: base + chunk.length });
      continue;
    }
    if (tokenizer && typeof tokenizer.segment === 'function') {
      let filled = 0;
      for (const t of tokenizer.segment(chunk, { learn: false })) {
        const s = base + (Number.isInteger(t.start) ? t.start : filled);
        const e = base + (Number.isInteger(t.end) ? t.end : filled + t.text.length);
        out.push({ key: String(t.text).toLowerCase(), text: t.text, word: false, start: s, end: e });
        filled += t.text.length;
      }
    } else {
      // Split punctuation into single characters so alignment is stable even
      // when no tokenizer is supplied.
      for (let i = 0; i < chunk.length; i++) {
        out.push({ key: chunk[i].toLowerCase(), text: chunk[i], word: false, start: base + i, end: base + i + 1 });
      }
    }
  }
  return out;
}

function keyEq(a, b) { return a.key === b.key && a.text === b.text; }
function keySoftEq(a, b) { return a.key === b.key; }

// Weighted Levenshtein alignment with backtracking. Equal text costs 0,
// same key with different surface (for example case) costs 0.25, other
// substitutions, insertions and deletions cost 1.
function alignTokens(A, B) {
  const n = A.length, m = B.length;
  const dp = new Float64Array((n + 1) * (m + 1));
  const at = (i, j) => i * (m + 1) + j;
  for (let i = 0; i <= n; i++) dp[at(i, 0)] = i;
  for (let j = 0; j <= m; j++) dp[at(0, j)] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const subCost = keyEq(A[i - 1], B[j - 1]) ? 0 : keySoftEq(A[i - 1], B[j - 1]) ? 0.25 : 1;
      const sub = dp[at(i - 1, j - 1)] + subCost;
      const del = dp[at(i - 1, j)] + 1;
      const ins = dp[at(i, j - 1)] + 1;
      dp[at(i, j)] = Math.min(sub, del, ins);
    }
  }
  const raw = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const subCost = keyEq(A[i - 1], B[j - 1]) ? 0 : keySoftEq(A[i - 1], B[j - 1]) ? 0.25 : 1;
      if (Math.abs(dp[at(i, j)] - (dp[at(i - 1, j - 1)] + subCost)) < 1e-9) {
        raw.push({ op: subCost === 0 ? 'equal' : (keySoftEq(A[i - 1], B[j - 1]) && subCost < 1 ? 'surface' : 'substitute'), ai: i - 1, bi: j - 1, apos: i - 1 });
        i--; j--;
        continue;
      }
    }
    if (i > 0 && Math.abs(dp[at(i, j)] - (dp[at(i - 1, j)] + 1)) < 1e-9) {
      raw.push({ op: 'delete', ai: i - 1, bi: -1, apos: i - 1 });
      i--;
      continue;
    }
    raw.push({ op: 'insert', ai: -1, bi: j - 1, apos: i });
    j--;
  }
  raw.reverse();
  return raw;
}

function charDiff(oldText, newText) {
  const a = [...String(oldText)], b = [...String(newText)];
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  return {
    commonPrefix: a.slice(0, p).join(''),
    removed: a.slice(p, a.length - s).join(''),
    added: b.slice(p, b.length - s).join(''),
    commonSuffix: a.slice(a.length - s).join('')
  };
}

const isWhitespaceToken = t => /^\s+$/.test(String(t.text ?? ''));

// Nearest non-whitespace context anchor to the left of index idx.
function nearestLeft(tokens, idx) {
  for (let k = Math.min(idx, tokens.length - 1); k >= 0; k--) {
    if (!isWhitespaceToken(tokens[k])) return tokens[k].key;
  }
  return null;
}

// Nearest non-whitespace context anchor to the right of index idx.
function nearestRight(tokens, idx) {
  for (let k = Math.max(0, idx); k < tokens.length; k++) {
    if (!isWhitespaceToken(tokens[k])) return tokens[k].key;
  }
  return null;
}

function spanText(source, tokens, startIdx, endIdx) {
  if (startIdx < 0 || endIdx < startIdx || endIdx >= tokens.length) return '';
  const first = tokens[startIdx], last = tokens[endIdx];
  if (Number.isInteger(first.start) && Number.isInteger(last.end)) return source.slice(first.start, last.end);
  return tokens.slice(startIdx, endIdx + 1).map(t => t.text).join(' ');
}

// Longest common subsequence of non-whitespace token indices (pairs of
// original positions). Used to recognize pure reorderings.
function lcsTokenIndices(A, B) {
  const ai = [], bi = [];
  A.forEach((t, i) => { if (!isWhitespaceToken(t)) ai.push(i); });
  B.forEach((t, i) => { if (!isWhitespaceToken(t)) bi.push(i); });
  const n = ai.length, m = bi.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      dp[i][j] = A[ai[i - 1]].key === B[bi[j - 1]].key
        ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  const pairs = [];
  let i = n, j = m;
  while (i > 0 && j > 0) {
    if (A[ai[i - 1]].key === B[bi[j - 1]].key) { pairs.push([ai[i - 1], bi[j - 1]]); i--; j--; }
    else if (dp[i - 1][j] >= dp[i][j - 1]) i--;
    else j--;
  }
  return pairs.reverse();
}

// Analyze one correction: old reply -> new reply.
export function analyzeCorrection(oldText, newText, { input = '', context = '', prevText = '', tokenize = null } = {}) {
  const oldStr = String(oldText ?? ''), newStr = String(newText ?? '');
  const A = tokenize ? tokenize(oldStr) : alignmentTokens(oldStr);
  const B = tokenize ? tokenize(newStr) : alignmentTokens(newStr);
  const raw = alignTokens(A, B);
  const oldKeysAll = A.map(t => t.key), newKeysAll = B.map(t => t.key);
  const sameSeq = oldKeysAll.join('\u0000') === newKeysAll.join('\u0000');
  const sameBag = !sameSeq && oldKeysAll.length === newKeysAll.length &&
    [...oldKeysAll].sort().join('\u0000') === [...newKeysAll].sort().join('\u0000');
  const spans = [];
  // Pure reordering: same token bag in a different order. LCS keeps the
  // tokens whose relative order survived; the rest moved.
  if (sameBag) {
    const lcs = lcsTokenIndices(A, B);
    const keepA = new Set(lcs.map(p => p[0])), keepB = new Set(lcs.map(p => p[1]));
    const movedA = A.map((t, i) => ({ t, i })).filter(x => !keepA.has(x.i) && !isWhitespaceToken(x.t));
    const movedB = B.map((t, i) => ({ t, i })).filter(x => !keepB.has(x.i) && !isWhitespaceToken(x.t));
    if (movedA.length && movedB.length) {
      const firstA = movedA[0].i, lastA = movedA[movedA.length - 1].i;
      spans.push({
        type: 'reorder', oldKeys: movedA.map(x => x.t.key), newKeys: movedB.map(x => x.t.key),
        oldText: movedA.map(x => x.t.text).join(' '), newText: movedB.map(x => x.t.text).join(' '),
        left: nearestLeft(A, firstA - 1), right: nearestRight(A, lastA + 1), posOld: firstA,
        oldStart: movedA[0].t.start ?? null, oldEnd: movedA[movedA.length - 1].t.end ?? null,
        newStart: movedB[0]?.t.start ?? null, newEnd: movedB[movedB.length - 1]?.t.end ?? null,
        char: charDiff(oldStr, newStr), movedCount: movedA.length
      });
    }
  }
  // Group consecutive non-equal steps into changed spans.
  let k = 0;
  while (!sameBag && k < raw.length) {
    if (raw[k].op === 'equal') { k++; continue; }
    const start = k;
    while (k < raw.length && raw[k].op !== 'equal') k++;
    const group = raw.slice(start, k);
    const oldIdx = group.filter(g => g.ai >= 0).map(g => g.ai);
    const newIdx = group.filter(g => g.bi >= 0).map(g => g.bi);
    const oldKeys = oldIdx.map(i => A[i].key);
    const newKeys = newIdx.map(j => B[j].key);
    const oldTokens = oldIdx.map(i => A[i]);
    const newTokens = newIdx.map(j => B[j]);
    // Context anchors from the original sequence around the changed span.
    // For pure insertions the anchor position is the gap in the old sequence.
    const firstOld = oldIdx.length ? oldIdx[0] : (group[0].apos ?? 0);
    const lastOld = oldIdx.length ? oldIdx[oldIdx.length - 1] : firstOld - 1;
    const insertPos = oldIdx.length ? null : firstOld;
    const posOld = oldIdx.length ? oldIdx[0] : insertPos;
    const anchorLeftIdx = oldIdx.length ? firstOld - 1 : insertPos - 1;
    const anchorRightIdx = oldIdx.length ? lastOld + 1 : insertPos;
    const left = oldIdx.length ? nearestLeft(A, firstOld - 1) : nearestLeft(A, insertPos - 1);
    const right = oldIdx.length ? nearestRight(A, lastOld + 1) : nearestRight(A, insertPos);
    const types = new Set(group.map(g => g.op));
    let type = 'substitute';
    if (oldTokens.length === 0) type = 'insert';
    else if (newTokens.length === 0) type = 'delete';
    else if (types.has('surface') && types.size === 1) type = 'surface';
    else if (types.has('substitute')) type = 'substitute';
    const oldSurface = spanText(oldStr, A, oldIdx.length ? oldIdx[0] : -1, oldIdx.length ? oldIdx[oldIdx.length - 1] : -2);
    const newSurface = spanText(newStr, B, newIdx.length ? newIdx[0] : -1, newIdx.length ? newIdx[newIdx.length - 1] : -2);
    spans.push({
      type, oldKeys, newKeys, oldText: oldSurface, newText: newSurface,
      left, right, posOld: oldIdx.length ? oldIdx[0] : posOld,
      oldStart: oldTokens.length && Number.isInteger(oldTokens[0].start) ? oldTokens[0].start : null,
      oldEnd: oldTokens.length && Number.isInteger(oldTokens[oldTokens.length - 1].end) ? oldTokens[oldTokens.length - 1].end : null,
      newStart: newTokens.length && Number.isInteger(newTokens[0].start) ? newTokens[0].start : null,
      newEnd: newTokens.length && Number.isInteger(newTokens[newTokens.length - 1].end) ? newTokens[newTokens.length - 1].end : null,
      char: charDiff(oldSurface, newSurface),
      anchorLeftIndex: anchorLeftIdx, anchorRightIndex: anchorRightIdx
    });
  }
  // Reorder detection: a deletion and an insertion in the same correction that
  // share a token key are one reordering, not two unrelated edits.
  for (let a = 0; a < spans.length; a++) {
    for (let b = 0; b < spans.length; b++) {
      if (a === b) continue;
      const del = spans[a], ins = spans[b];
      if (del.type !== 'delete' || ins.type !== 'insert' || !del.oldKeys.length || !ins.newKeys.length) continue;
      const oldSet = new Set(del.oldKeys), newSet = new Set(ins.newKeys);
      const sameMultiset = del.oldKeys.length === ins.newKeys.length && del.oldKeys.every(x => newSet.has(x)) && ins.newKeys.every(x => oldSet.has(x));
      if (sameMultiset) {
        del.reorderedWith = b; ins.reorderedWith = a;
        del.type = 'reorder'; ins.type = 'reorder';
      }
    }
  }
  // Magnitude: punctuation-only, minor (local changes) or major.
  const strip = toks => toks.filter(t => t.word || /[\p{L}\p{N}]/u.test(t.text)).map(t => t.key).join(' ');
  const rawSameKey = A.map(t => t.key).join('\u0000') === B.map(t => t.key).join('\u0000');
  const surfaceSame = oldStr === newStr;
  const punctuationOnly = !rawSameKey && strip(A) === strip(B);
  const changedTokens = spans.reduce((n, s) => n + Math.max(s.oldKeys.length, s.newKeys.length), 0);
  const ratio = changedTokens / Math.max(1, A.length, B.length);
  const onlyPunctuationOrCase = rawSameKey || punctuationOnly;
  let magnitude = 'minor';
  if (surfaceSame) magnitude = 'none';
  else if (onlyPunctuationOrCase) magnitude = 'punctuation';
  else if (ratio > MAJOR_EDIT_RATIO || spans.length > 4 || spans.some(s => s.type === 'reorder' && s.oldKeys.length > 3)) magnitude = 'major';
  const changed = !surfaceSame;
  return {
    schema: DIFFERENTIAL_SCHEMA,
    at: null,
    input: String(input || ''),
    context: String(context || ''),
    prevText: String(prevText || ''),
    from: oldStr,
    to: newStr,
    changed,
    magnitude,
    punctuationOnly,
    similarity: +((1 - (spans.reduce((n, s) => n + Math.max(s.oldKeys.length, s.newKeys.length), 0)) / Math.max(1, A.length, B.length))).toFixed(4),
    stats: { oldTokens: A.length, newTokens: B.length, spans: spans.length, changedTokens, ratio: +ratio.toFixed(4) },
    spans,
    charChange: charDiff(oldStr, newStr)
  };
}

// Turn non-major corrections into candidate rewrite evidence with context.
// Major edits are stored as relevance evidence only: they usually change
// meaning, facts or tone, so they are not safe to reuse as surface rewrites.
export function extractRewriteRules(analysis) {
  if (!analysis || !analysis.changed) return [];
  if (analysis.magnitude === 'major') return [];
  const rules = [];
  const seenReorder = new Set();
  for (const span of analysis.spans || []) {
    if (span && span.type === 'reorder') {
      // Keep one rule per reorder (the delete side carries oldText; a pure
      // reorder span has reorderedWith undefined and carries both sides).
      if (span.reorderedWith !== undefined && !span.oldKeys.length) continue;
      const sigR = span.oldKeys.join(' ') + '=>' + span.newKeys.join(' ');
      if (seenReorder.has(sigR)) continue;
      seenReorder.add(sigR);
      if (span.oldKeys.length || span.newKeys.length) {
        rules.push({
          kind: 'reorder',
          oldKeys: span.oldKeys.slice(), newKeys: span.newKeys.slice(),
          oldText: span.oldText, newText: span.newText, left: span.left ?? null, right: span.right ?? null,
          magnitude: analysis.magnitude
        });
      }
      continue;
    }
    if (!span.oldKeys.length && !span.newKeys.length) continue;
    if (span.type === 'surface' && span.oldText === span.newText) continue;
    const kind = !span.oldKeys.length ? 'insert' : !span.newKeys.length ? 'delete' : 'substitute';
    rules.push({
      kind,
      oldKeys: span.oldKeys.slice(), newKeys: span.newKeys.slice(),
      oldText: span.oldText, newText: span.newText, left: span.left, right: span.right,
      magnitude: analysis.magnitude
    });
  }
  return rules;
}

// Human-readable one-line summary for memory and diagnostics. It lists counts
// and surfaces; it never fabricates a reason for the edit.
export function describeCorrection(analysis) {
  if (!analysis) return '';
  const parts = (analysis.spans || []).map(s => {
    const a = s.oldKeys.length ? s.oldKeys.join(' ') : '∅';
    const b = s.newKeys.length ? s.newKeys.join(' ') : '∅';
    return a + ' → ' + b;
  });
  if (!parts.length) return 'no change';
  return analysis.magnitude + ' · ' + parts.slice(0, 3).join(' ; ') + (parts.length > 3 ? ' ; +' + (parts.length - 3) : '');
}
