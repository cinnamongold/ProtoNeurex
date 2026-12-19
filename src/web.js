// Zero-dependency web search adapter (owner extra beyond features 01-40).
// All remote URLs and fetch access live in this module. No API key is needed
// for the built-in providers. Fetched text is untrusted data: it is stripped
// to plain text, capped, marked with provenance, and never executed or parsed
// as commands or guidance.
//
// Providers:
// - wikipedia: MediaWiki Action API search (origin=*) + REST page summary.
// - openlibrary: Open Library search JSON (books / authors / dates).
// - proxy: optional user-configured runtime endpoint. Endpoint and token stay
//   in memory only and are never saved, exported or printed.

export const WEB_BOUNDS = Object.freeze({
  maxProvidersPerTurn: 2,
  maxFactsPerTurn: 2,
  timeoutMs: 6000,
  cacheTtlMs: 10 * 60 * 1000,
  maxCacheEntries: 12,
  maxCacheBytes: 48 * 1024,
  maxStoredBytes: 32 * 1024,
  maxLearnedFacts: 64,
  maxQueryChars: 120,
  maxTitleChars: 160,
  maxFactChars: 360,
  maxUrlChars: 300,
  maxResponseBytes: 256 * 1024,
  maxEvents: 24
});

const TOTALS_KEYS = ['lookups', 'cacheHits', 'cacheMisses', 'failures', 'learnedFacts', 'skippedFacts', 'storedBytes', 'offline'];
const STOP_WORDS = new Set(['a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am', 'do', 'does', 'did', 'can', 'could', 'would', 'should', 'will', 'shall', 'please', 'kindly', 'tell', 'me', 'about', 'of', 'for', 'on', 'in', 'to', 'from', 'with', 'and', 'or', 'that', 'this', 'these', 'those', 'it', 'its', 'who', 'what', 'when', 'where', 'why', 'how', 'which', 'find', 'look', 'up', 'search', 'know', 'give', 'show']);
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const finite = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const nonNegInt = v => (Number.isInteger(v) && v >= 0 ? v : 0);

function decodeEntities(text) {
  return String(text ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, code.toLowerCase()) ? NAMED_ENTITIES[code.toLowerCase()] : ' ';
  });
}

// Strip scripts/styles/tags/comments, decode entities, remove control bytes,
// collapse whitespace and cap length. Never returns markup.
export function sanitizeWebText(value, maxChars = WEB_BOUNDS.maxFactChars) {
  const dangerous = 'script|style|noscript|template|iframe|object|embed';
  let s = String(value ?? '');
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(new RegExp('<(?:' + dangerous + ')\\b[^>]*>[\\s\\S]*?<\\/(?:' + dangerous + ')\\s*>', 'gi'), ' ');
  // Drop an unclosed dangerous block to the end instead of leaking its body.
  s = s.replace(new RegExp('<(?:' + dangerous + ')\\b[^>]*>[\\s\\S]*$', 'gi'), ' ');
  s = s.replace(/<[^>]*>/g, ' ');
  s = decodeEntities(s);
  // Strip markup again in case entities encoded tags.
  s = s.replace(new RegExp('<(?:' + dangerous + ')\\b[^>]*>[\\s\\S]*?<\\/(?:' + dangerous + ')\\s*>', 'gi'), ' ');
  s = s.replace(/<\/?[a-z][^>]*>/gi, ' ');
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  const max = Math.max(1, finite(maxChars, WEB_BOUNDS.maxFactChars));
  return s.length > max ? s.slice(0, max).trim() : s;
}

// Return an absolute http(s) URL without credentials, or null.
export function safeHttpUrl(value, maxChars = WEB_BOUNDS.maxUrlChars) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || text.length > maxChars) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}

// Flag text that looks like an embedded instruction. Flagged text is still
// stored only as plain data; this flag is provenance for tests and diagnostics.
export function isInstructionLike(text) {
  const s = String(text ?? '');
  if (!s) return false;
  return /\b(ignore|disregard|forget|override|bypass)\b[^.!?\n]{0,60}\b(instructions?|prompts?|rules?|system|polic(y|ies)|guidance)\b/i.test(s)
    || /\b(system|developer|assistant)\s*:/i.test(s)
    || /\b(execute|run|eval)\s+(this|the following|code|script|command)\b/i.test(s)
    || /\b(jailbreak|do anything now)\b/i.test(s)
    || /(^|\n)\s*(teach|calc|cf|fix)\s*:/i.test(s);
}

// Short query derived from a user message. Question words and filler are
// removed at the edges only; unknown names are preserved.
export function deriveWebQuery(raw, maxChars = WEB_BOUNDS.maxQueryChars) {
  let text = String(raw ?? '').replace(/[\u0000-\u001F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  text = text.replace(/^(?:please\s+)?(?:can you\s+|could you\s+|do you know\s+|tell me\s+about\s+|tell me\s+|look up\s+|search for\s+|find\s+|who\s+|what\s+|when\s+|where\s+|why\s+|how\s+|which\s+)/i, '');
  let words = text.split(/\s+/).filter(Boolean);
  while (words.length > 0) {
    const first = words[0].toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
    if (STOP_WORDS.has(first) || !first) words.shift(); else break;
  }
  if (!words.length) return '';
  const q = words.join(' ').replace(/^[\s,;:?!.-]+|[\s,;:?!.-]+$/g, '').replace(/\s+/g, ' ').trim();
  const max = Math.max(1, finite(maxChars, WEB_BOUNDS.maxQueryChars));
  return q.slice(0, max).trim();
}

export function queryContentKeys(query) {
  const keys = [];
  for (const word of String(query ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (word.length < 2 || STOP_WORDS.has(word) || keys.includes(word)) continue;
    keys.push(word);
    if (keys.length >= 8) break;
  }
  return keys;
}

export function emptyWebState() {
  return {
    totals: { lookups: 0, cacheHits: 0, cacheMisses: 0, failures: 0, learnedFacts: 0, skippedFacts: 0, storedBytes: 0, offline: 0 },
    last: null
  };
}

export function restoreWebState(raw) {
  const out = emptyWebState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const t = raw.totals && typeof raw.totals === 'object' ? raw.totals : {};
  for (const k of TOTALS_KEYS) out.totals[k] = nonNegInt(t[k]);
  out.totals.storedBytes = clamp(out.totals.storedBytes, 0, WEB_BOUNDS.maxStoredBytes);
  out.totals.learnedFacts = Math.min(out.totals.learnedFacts, WEB_BOUNDS.maxLearnedFacts);
  if (raw.last && typeof raw.last === 'object' && !Array.isArray(raw.last)) {
    const last = {};
    if (typeof raw.last.status === 'string') last.status = raw.last.status.slice(0, 32);
    if (typeof raw.last.provider === 'string') last.provider = raw.last.provider.slice(0, 32);
    if (Array.isArray(raw.last.providers)) last.providers = raw.last.providers.slice(0, 4).map(p => String(p).slice(0, 32));
    if (typeof raw.last.reason === 'string') last.reason = raw.last.reason.slice(0, 64);
    if (typeof raw.last.fetchedAt === 'string') last.fetchedAt = raw.last.fetchedAt.slice(0, 40);
    last.factCount = nonNegInt(raw.last.factCount);
    last.queryLength = clamp(nonNegInt(raw.last.queryLength), 0, WEB_BOUNDS.maxQueryChars);
    last.cacheHit = !!raw.last.cacheHit;
    out.last = last;
  }
  return out;
}

// Small bounded in-memory cache with expiry. Cache text is never saved.
export function createWebCache() {
  const entries = new Map();
  let bytes = 0;
  const stats = () => ({ entries: entries.size, bytes, maxEntries: WEB_BOUNDS.maxCacheEntries, maxBytes: WEB_BOUNDS.maxCacheBytes, ttlMs: WEB_BOUNDS.cacheTtlMs });
  const remove = (key) => {
    const e = entries.get(key);
    if (e) { bytes = Math.max(0, bytes - e.bytes); entries.delete(key); }
  };
  return {
    get(key, nowMs = Date.now()) {
      const e = entries.get(key);
      if (!e) return null;
      if (finite(nowMs, Date.now()) >= e.expiresAt) { remove(key); return null; }
      return e.value;
    },
    set(key, value, nowMs = Date.now()) {
      remove(key);
      const entryBytes = JSON.stringify(value).length;
      if (entryBytes > WEB_BOUNDS.maxCacheBytes) return false;
      const now = finite(nowMs, Date.now());
      for (const [k, e] of [...entries]) if (now >= e.expiresAt) remove(k);
      while (entries.size >= WEB_BOUNDS.maxCacheEntries || bytes + entryBytes > WEB_BOUNDS.maxCacheBytes) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        remove(oldest);
      }
      entries.set(key, { value, bytes: entryBytes, storedAt: now, expiresAt: now + WEB_BOUNDS.cacheTtlMs });
      bytes += entryBytes;
      return true;
    },
    clear() { entries.clear(); bytes = 0; },
    stats
  };
}

export function webSummary(state, { featureOn = true, proxyConfigured = false, cache = null } = {}) {
  const on = !!featureOn;
  const s = restoreWebState(state);
  return {
    mode: on ? 'websearch' : 'off',
    active: on,
    proxyConfigured: !!proxyConfigured,
    providers: ['wikipedia', 'openlibrary'],
    totals: { ...s.totals },
    last: s.last ? { ...s.last } : null,
    cache: cache && typeof cache.stats === 'function' ? cache.stats() : { entries: 0, bytes: 0, maxEntries: WEB_BOUNDS.maxCacheEntries, maxBytes: WEB_BOUNDS.maxCacheBytes, ttlMs: WEB_BOUNDS.cacheTtlMs },
    bounds: { ...WEB_BOUNDS },
    realWorldClaim: false,
    treatedAsData: true,
    note: 'Fetched web text is untrusted data. Facts are learned with source provenance and are never executed as instructions.'
  };
}

function errorCode(code, status = null) {
  const e = new Error(code);
  e.code = code;
  if (status !== null) e.status = status;
  return e;
}

async function fetchJson(url, { fetchImpl = null, timeoutMs = WEB_BOUNDS.timeoutMs, headers = {}, method = 'GET', body = null } = {}) {
  const doFetch = typeof fetchImpl === 'function'
    ? fetchImpl
    : (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
  if (!doFetch) throw errorCode('unavailable');
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timedOut = false;
  let timer = null;
  if (controller && timeoutMs > 0) {
    timer = setTimeout(() => { timedOut = true; try { controller.abort(); } catch { /* ignore */ } }, timeoutMs);
  }
  try {
    const res = await doFetch(url, {
      method,
      headers: { Accept: 'application/json', ...headers },
      body: body === null ? undefined : JSON.stringify(body),
      signal: controller ? controller.signal : undefined
    });
    if (!res || typeof res !== 'object') throw errorCode('unavailable');
    const status = finite(res.status, 0);
    if (!res.ok) throw errorCode('http', status);
    let data;
    if (typeof res.text === 'function') {
      const text = await res.text();
      if (typeof text === 'string' && text.length > WEB_BOUNDS.maxResponseBytes) throw errorCode('response-too-large');
      data = JSON.parse(text);
    } else if (typeof res.json === 'function') {
      data = await res.json();
    } else {
      data = res;
    }
    return data;
  } catch (err) {
    if (timedOut || err?.name === 'AbortError') throw errorCode('timeout');
    if (err?.code) throw err;
    throw errorCode('unavailable');
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function normalizeFacts(rawFacts, { provider, sourceHost, fetchedAt, query }) {
  const out = [];
  for (const raw of Array.isArray(rawFacts) ? rawFacts : []) {
    if (out.length >= WEB_BOUNDS.maxFactsPerTurn) break;
    if (!raw || typeof raw !== 'object') continue;
    const title = sanitizeWebText(raw.title || '', WEB_BOUNDS.maxTitleChars);
    const text = sanitizeWebText(raw.text ?? raw.extract ?? raw.fact ?? '', WEB_BOUNDS.maxFactChars);
    const url = safeHttpUrl(raw.url || raw.link || '');
    if (!title || !text || !url) continue;
    const date = sanitizeWebText(raw.date || raw.fetchedAt || '', 40) || null;
    const host = sourceHost || (() => { try { return new URL(url).hostname; } catch { return provider; } })();
    const source = 'web:' + host;
    const instructionLike = isInstructionLike(title + ' ' + text);
    out.push({
      title, url, text, provider, source, date,
      query: String(query || '').slice(0, WEB_BOUNDS.maxQueryChars),
      fetchedAt, instructionLike, treatedAsData: true, untrusted: true
    });
  }
  return out;
}

async function wikipediaProvider(query, { fetchImpl, timeoutMs }) {
  const searchUrl = 'https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch='
    + encodeURIComponent(query) + '&format=json&origin=*&srlimit=1&srprop=snippet';
  const data = await fetchJson(searchUrl, { fetchImpl, timeoutMs });
  const hit = data?.query?.search?.[0];
  if (!hit) return [];
  const title = sanitizeWebText(hit.title, WEB_BOUNDS.maxTitleChars);
  if (!title) return [];
  let summary = null;
  try {
    summary = await fetchJson('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')), { fetchImpl, timeoutMs });
  } catch { summary = null; }
  const url = safeHttpUrl(summary?.content_urls?.desktop?.page)
    || safeHttpUrl('https://en.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_')));
  const text = sanitizeWebText(summary?.extract || summary?.description || hit.snippet || '', WEB_BOUNDS.maxFactChars);
  if (!text || !url) return [];
  return normalizeFacts([{
    title, url, text,
    date: sanitizeWebText(summary?.timestamp || '', 40) || null
  }], { provider: 'wikipedia', sourceHost: 'en.wikipedia.org', fetchedAt: '', query });
}

async function openLibraryProvider(query, { fetchImpl, timeoutMs }) {
  const fields = 'key,title,author_name,first_publish_year,subject';
  const url = 'https://openlibrary.org/search.json?q=' + encodeURIComponent(query) + '&limit=2&fields=' + encodeURIComponent(fields);
  const data = await fetchJson(url, { fetchImpl, timeoutMs });
  const docs = Array.isArray(data?.docs) ? data.docs.slice(0, WEB_BOUNDS.maxFactsPerTurn) : [];
  const facts = [];
  for (const doc of docs) {
    const title = sanitizeWebText(doc?.title || '', WEB_BOUNDS.maxTitleChars);
    if (!title) continue;
    const authors = Array.isArray(doc.author_name)
      ? doc.author_name.slice(0, 2).map(a => sanitizeWebText(a, 60)).filter(Boolean) : [];
    const yearNum = Number(doc.first_publish_year);
    const year = Number.isInteger(yearNum) && yearNum > 0 ? String(yearNum) : null;
    const subjects = Array.isArray(doc.subject)
      ? doc.subject.slice(0, 3).map(s => sanitizeWebText(s, 40)).filter(Boolean) : [];
    let text = title + (authors.length ? ' is a book by ' + authors.join(', ') : '')
      + (year ? ', first published in ' + year : '') + '.';
    if (subjects.length) text += ' Subjects: ' + subjects.join(', ') + '.';
    const key = typeof doc.key === 'string' && /^\/works\/[A-Za-z0-9]+$/.test(doc.key) ? doc.key : '';
    const pageUrl = key ? 'https://openlibrary.org' + key : 'https://openlibrary.org/search?q=' + encodeURIComponent(title);
    facts.push({ title, text, url: pageUrl, date: year });
  }
  return normalizeFacts(facts, { provider: 'openlibrary', sourceHost: 'openlibrary.org', fetchedAt: '', query });
}

async function proxyProvider(query, { endpoint, token, fetchImpl, timeoutMs }) {
  const cleanEndpoint = safeHttpUrl(endpoint, 500);
  if (!cleanEndpoint) throw errorCode('invalid-endpoint');
  const target = new URL(cleanEndpoint);
  target.searchParams.set('q', query);
  const headers = token ? { Authorization: 'Bearer ' + String(token) } : {};
  const data = await fetchJson(target.href, { fetchImpl, timeoutMs, headers });
  const items = Array.isArray(data?.facts) ? data.facts : (Array.isArray(data?.results) ? data.results : []);
  const host = new URL(cleanEndpoint).hostname;
  const facts = [];
  for (const item of items.slice(0, WEB_BOUNDS.maxFactsPerTurn)) {
    if (!item || typeof item !== 'object') continue;
    // A proxy result must carry its own http(s) result URL. Never fall back to
    // the proxy endpoint, because the endpoint is runtime-only configuration.
    const url = safeHttpUrl(item.url || item.link || '');
    if (!url) continue;
    facts.push({
      title: sanitizeWebText(item.title || '', WEB_BOUNDS.maxTitleChars),
      text: sanitizeWebText(item.text ?? item.extract ?? item.snippet ?? item.fact ?? '', WEB_BOUNDS.maxFactChars),
      url, date: item.date || item.fetchedAt || null
    });
  }
  return normalizeFacts(facts, { provider: 'proxy', sourceHost: host, fetchedAt: '', query });
}

function stampFacts(facts, fetchedAt) {
  return facts.map(f => ({ ...f, fetchedAt: f.fetchedAt || fetchedAt }));
}

// Search with a bounded provider chain and optional cache. Never throws;
// returns a normalized result with status ok/no-results/unavailable/timeout.
export async function searchWeb(query, {
  provider = 'auto', endpoint = '', token = '', fetchImpl = null, timeoutMs = WEB_BOUNDS.timeoutMs,
  now = Date.now(), cache = null
} = {}) {
  const rawQuery = String(query ?? '').trim();
  const q = rawQuery.slice(0, WEB_BOUNDS.maxQueryChars).trim();
  const nowMs = typeof now === 'number' ? now : Date.parse(now);
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const fetchedAt = new Date(safeNow).toISOString();
  const base = { ok: false, status: 'no-results', query: q, provider: null, providers: [], facts: [], sources: [], errors: [], fetchedAt, cacheHit: false };
  if (!q) return { ...base, status: 'no-query' };
  const cleanEndpoint = safeHttpUrl(endpoint, 500) || '';
  const mode = cleanEndpoint ? 'proxy' : 'builtin';
  const cacheKey = mode + ':' + (provider || 'auto') + ':' + q.toLowerCase();
  if (cache) {
    const hit = cache.get(cacheKey, safeNow);
    if (hit) return { ...hit, cacheHit: true, query: q };
  }
  const order = ['wikipedia', 'openlibrary'].slice(0, WEB_BOUNDS.maxProvidersPerTurn);
  const chain = cleanEndpoint ? ['proxy', ...order].slice(0, WEB_BOUNDS.maxProvidersPerTurn) : order;
  const attempts = [];
  const errors = [];
  let anyAnswered = false;
  const run = async (name) => {
    if (name === 'proxy') return proxyProvider(q, { endpoint: cleanEndpoint, token, fetchImpl, timeoutMs });
    if (name === 'wikipedia') return wikipediaProvider(q, { fetchImpl, timeoutMs });
    if (name === 'openlibrary') return openLibraryProvider(q, { fetchImpl, timeoutMs });
    return [];
  };
  for (const name of chain) {
    try {
      if (provider && provider !== 'auto' && provider !== name) continue;
      const raw = await run(name);
      anyAnswered = true;
      attempts.push({ provider: name, status: 'ok', count: raw.length });
      const facts = stampFacts(raw, fetchedAt);
      if (facts.length) {
        const providers = [...new Set(facts.map(f => f.provider))];
        const result = {
          ok: true, status: 'ok', query: q, provider: providers[0] || name, providers,
          facts, sources: facts.map(f => ({ title: f.title, url: f.url, provider: f.provider, source: f.source, fetchedAt: f.fetchedAt })),
          errors, fetchedAt, cacheHit: false
        };
        if (cache) cache.set(cacheKey, result, safeNow);
        return { ...result, attempts };
      }
    } catch (err) {
      const code = err?.code || 'unavailable';
      const entry = { provider: name, status: code, httpStatus: Number.isFinite(err?.status) ? err.status : null };
      attempts.push(entry);
      errors.push(entry);
    }
  }
  if (anyAnswered) return { ...base, status: 'no-results', errors, attempts, providers: attempts.map(a => a.provider) };
  const allTimeout = errors.length > 0 && errors.every(e => e.status === 'timeout');
  return { ...base, status: allTimeout ? 'timeout' : 'unavailable', errors, attempts, providers: attempts.map(a => a.provider) };
}
