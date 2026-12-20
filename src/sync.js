// Optional Supabase account sync. Zero dependencies: plain fetch only.
// This is the only file in src/ that may reach the network, and only the
// project URL below. Tokens live in browser storage and are sent only in the
// Authorization header, never in a request URL.

export const SUPABASE_URL = 'https://irquggzuwrhxctjpobgf.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_BnIUjD4vy8ouYfcw7VWjNg_zrOSC3yw';
export const SYNC_AUTH_KEY = 'pnznext.sync.auth.v1';
export const SYNC_META_KEY = 'pnznext.sync.meta.v1';
export const SYNC_DEBOUNCE_MS = 3000;
export const TOKEN_REFRESH_SKEW_MS = 60000;

const AUTH_REDIRECT_PARAMS = [
  'access_token', 'refresh_token', 'expires_at', 'expires_in', 'token_type', 'type',
  'provider_token', 'provider_refresh_token', 'code', 'error', 'error_description',
  'error_code', 'sb'
];

// Build the URL that the email link should return to. Remove any hash and any
// auth parameters from the current URL, so a second sign-in does not carry
// stale tokens or error codes into the new redirect.
export function cleanRedirectUrl(href) {
  const raw = String(href ?? '').trim() || '/';
  const isAbsolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
  let parsed;
  try {
    parsed = new URL(raw, SUPABASE_URL + '/');
  } catch {
    return '/';
  }
  parsed.hash = '';
  for (const name of AUTH_REDIRECT_PARAMS) parsed.searchParams.delete(name);
  return isAbsolute ? parsed.toString() : parsed.pathname + parsed.search;
}

// GoTrue reads redirect_to from the query string of /auth/v1/otp. A redirect
// placed only in the JSON body is ignored by the real service.
export function buildOtpRequestUrl(redirectTo, baseUrl = SUPABASE_URL) {
  const base = String(baseUrl || SUPABASE_URL).replace(/\/+$/, '');
  return base + '/auth/v1/otp?redirect_to=' + encodeURIComponent(String(redirectTo ?? ''));
}

const defaultFetch = (...args) => fetch(...args);

function memoryStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); }
  };
}

function resolveStorage(storage) {
  if (storage) return storage;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage;
  } catch { /* storage can be blocked */ }
  return memoryStorage();
}

function readJson(storage, key) {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

function writeJson(storage, key, value) {
  try {
    if (value == null) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(value));
  } catch { /* storage can be full or blocked */ }
}

export function decodeJwtPayload(token) {
  const parts = String(token ?? '').split('.');
  if (parts.length < 2) return null;
  try {
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    b64 += '='.repeat((4 - (b64.length % 4)) % 4);
    const binary = atob(b64);
    const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
    const text = new TextDecoder().decode(bytes);
    const payload = JSON.parse(text);
    return payload && typeof payload === 'object' ? payload : null;
  } catch {
    return null;
  }
}

export function tokenNeedsRefresh(auth, nowMs = Date.now()) {
  if (!auth || !auth.access_token) return true;
  const exp = Number(auth.expires_at);
  if (!Number.isFinite(exp)) return true;
  // Stored expiries are milliseconds. Accept seconds from older data too.
  const expMs = exp < 1e12 ? exp * 1000 : exp;
  return expMs - nowMs <= TOKEN_REFRESH_SKEW_MS;
}

function expiryMs(rawExpiresAt, rawExpiresIn, nowMs, fallback) {
  const at = Number(rawExpiresAt);
  if (Number.isFinite(at) && at > 0) return at < 1e12 ? at * 1000 : at;
  const left = Number(rawExpiresIn);
  if (Number.isFinite(left) && left > 0) return nowMs + left * 1000;
  if (Number.isFinite(Number(fallback)) && Number(fallback) > 0) return Number(fallback);
  return nowMs + 3600 * 1000;
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value ?? '').trim());
}

async function readBody(response) {
  if (!response) return null;
  if (typeof response.text === 'function') {
    try {
      const text = await response.text();
      if (!text) return null;
      try { return JSON.parse(text); } catch { return null; }
    } catch { /* fall through */ }
  }
  if (typeof response.json === 'function') {
    try { return await response.json(); } catch { return null; }
  }
  return null;
}

function serviceError(body, status) {
  const detail = body && typeof body === 'object'
    ? (body.msg || body.message || body.error_description || body.error || '')
    : '';
  return String(detail || ('Request failed (HTTP ' + status + ').'));
}

class SyncFailure extends Error {
  constructor(message, extra = {}) {
    super(message);
    this.name = 'SyncFailure';
    Object.assign(this, extra);
  }
}

export function createSyncClient(options = {}) {
  const url = String(options.url || SUPABASE_URL).replace(/\/+$/, '');
  if (url !== SUPABASE_URL) throw new Error('Unsupported sync project URL');
  const apiKey = options.key || SUPABASE_PUBLISHABLE_KEY;
  const fetchImpl = options.fetchImpl || defaultFetch;
  const storage = resolveStorage(options.storage);
  const now = options.now || (() => Date.now());
  const location = options.location !== undefined ? options.location : (typeof globalThis !== 'undefined' ? globalThis.location : null);
  const historyImpl = options.history !== undefined ? options.history : (typeof globalThis !== 'undefined' ? globalThis.history : null);
  const setTimeoutImpl = options.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const clearTimeoutImpl = options.clearTimeout || (id => clearTimeout(id));
  const onState = typeof options.onState === 'function' ? options.onState : () => {};
  const getSnapshot = typeof options.getSnapshot === 'function' ? options.getSnapshot : () => null;
  const applySnapshot = typeof options.applySnapshot === 'function' ? options.applySnapshot : () => {};
  const debounceMs = Number.isFinite(options.debounceMs) ? Math.max(0, options.debounceMs) : SYNC_DEBOUNCE_MS;

  let auth = readJson(storage, SYNC_AUTH_KEY);
  let meta = readJson(storage, SYNC_META_KEY) || {};
  if (!Number.isFinite(Number(meta.revision))) meta.revision = 0;
  else meta.revision = Math.max(0, Math.trunc(Number(meta.revision)));
  let timer = null;

  let state = {
    signedIn: !!(auth && auth.access_token),
    email: (auth && auth.email) || meta.email || meta.pendingEmail || '',
    pendingEmail: meta.pendingEmail || '',
    status: (auth && auth.access_token) ? 'signed-in' : 'signed-out',
    message: '',
    busy: false,
    checkEmail: false,
    lastSyncAt: meta.lastSyncAt || null,
    revision: meta.revision,
    direction: meta.direction || null,
    lastDirection: meta.direction || null,
    lastReason: meta.lastReason || null
  };

  function emit(patch = {}) {
    state = { ...state, ...patch };
    try { onState({ ...state }); } catch { /* UI callback must not break sync */ }
  }

  function saveAuth(next) {
    auth = next || null;
    writeJson(storage, SYNC_AUTH_KEY, auth);
  }

  function saveMeta(patch = {}) {
    meta = { ...meta, ...patch };
    writeJson(storage, SYNC_META_KEY, meta);
  }

  function clearSessionState(message, status = 'signed-out') {
    saveAuth(null);
    emit({
      signedIn: false, email: '', pendingEmail: meta.pendingEmail || '',
      status, message: message || '', busy: false, checkEmail: false
    });
  }

  function currentRedirectUrl() {
    if (typeof options.redirectTo === 'string' && options.redirectTo) return cleanRedirectUrl(options.redirectTo);
    const href = (location && location.href) ? String(location.href) : '/';
    return cleanRedirectUrl(href);
  }

  function replaceUrl(cleanPath) {
    try {
      if (historyImpl && typeof historyImpl.replaceState === 'function') {
        historyImpl.replaceState(null, '', cleanPath);
      }
    } catch { /* history can be restricted */ }
  }

  function stripHash(parsed) {
    const pathname = (location && location.pathname) || parsed.pathname || '/';
    const search = (location && location.search) || parsed.search || '';
    replaceUrl(pathname + search);
  }

  function stripAuthQuery(parsed) {
    const params = new URLSearchParams(parsed.search || '');
    for (const name of ['code', 'error', 'error_description', 'error_code']) params.delete(name);
    const qs = params.toString();
    const pathname = (location && location.pathname) || parsed.pathname || '/';
    replaceUrl(pathname + (qs ? '?' + qs : ''));
  }

  function normalizeAuth(data, prior, nowMs) {
    const raw = data && typeof data === 'object' ? data : {};
    const accessToken = raw.access_token || prior?.access_token || '';
    const refreshToken = raw.refresh_token || prior?.refresh_token || '';
    const payload = decodeJwtPayload(accessToken) || {};
    const user = raw.user && typeof raw.user === 'object' ? raw.user : {};
    const userId = user.id || payload.sub || prior?.user_id || null;
    const email = user.email || payload.email || prior?.email || meta.pendingEmail || meta.email || '';
    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_at: expiryMs(raw.expires_at, raw.expires_in, nowMs, prior?.expires_at),
      user_id: userId,
      email
    };
  }

  function authHeaders(session, extra = {}) {
    return {
      apikey: apiKey,
      Authorization: 'Bearer ' + session.access_token,
      ...extra
    };
  }

  async function refreshSession() {
    if (!auth || !auth.refresh_token) {
      emit({ status: 'error', message: 'Your session expired. Request a new sign-in link.', busy: false });
      return { ok: false, reason: 'no-refresh-token', message: 'Your session expired. Request a new sign-in link.' };
    }
    let response, body;
    try {
      response = await fetchImpl(url + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        headers: { apikey: apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: auth.refresh_token })
      });
      body = await readBody(response);
    } catch {
      const message = 'Could not reach the sync service. Check your connection and try again.';
      emit({ status: 'error', message, busy: false });
      return { ok: false, reason: 'network', message };
    }
    if (!response.ok) {
      const message = 'Your session expired. Request a new sign-in link.';
      if (response.status === 400 || response.status === 401 || response.status === 403) {
        clearSessionState(message, 'error');
      } else {
        emit({ status: 'error', message: serviceError(body, response.status), busy: false });
      }
      return { ok: false, status: response.status, reason: 'refresh-failed', message };
    }
    const next = normalizeAuth(body, auth, now());
    if (!next.access_token) {
      const message = 'Could not refresh the sign-in session. Request a new sign-in link.';
      clearSessionState(message, 'error');
      return { ok: false, reason: 'refresh-empty', message };
    }
    saveAuth(next);
    if (next.user_id && meta.userId !== next.user_id) saveMeta({ userId: next.user_id, email: next.email || meta.email || '' });
    emit({ signedIn: true, email: next.email || state.email || '', status: 'signed-in', message: '', checkEmail: false });
    return { ok: true, expires_at: next.expires_at };
  }

  async function ensureFreshSession() {
    if (!auth || !auth.access_token) {
      emit({ signedIn: false, status: 'signed-out', message: 'Sign in to sync.', busy: false });
      return null;
    }
    if (tokenNeedsRefresh(auth, now())) {
      const refreshed = await refreshSession();
      if (!refreshed.ok) return null;
    }
    return auth;
  }

  async function getUserId() {
    if (auth && auth.user_id) return auth.user_id;
    const payload = decodeJwtPayload(auth && auth.access_token);
    if (payload && typeof payload.sub === 'string' && payload.sub) {
      auth = { ...auth, user_id: payload.sub, email: payload.email || auth.email || '' };
      saveAuth(auth);
      return payload.sub;
    }
    if (!auth || !auth.access_token) return null;
    const session = await ensureFreshSession();
    if (!session) return null;
    let response, body;
    try {
      response = await fetchImpl(url + '/auth/v1/user', {
        method: 'GET',
        headers: authHeaders(session)
      });
      body = await readBody(response);
    } catch {
      throw new SyncFailure('Could not reach the sync service. Check your connection and try again.', { reason: 'network' });
    }
    if (!response.ok) throw new SyncFailure(serviceError(body, response.status), { status: response.status, reason: 'user-failed' });
    if (body && typeof body.id === 'string' && body.id) {
      auth = { ...auth, user_id: body.id, email: body.email || auth.email || '' };
      saveAuth(auth);
      if (meta.email !== auth.email || meta.userId !== auth.user_id) saveMeta({ userId: auth.user_id, email: auth.email });
      return body.id;
    }
    return null;
  }

  async function sendMagicLink(email) {
    const clean = String(email ?? '').trim();
    if (!isEmail(clean)) {
      const message = 'Enter a valid email address.';
      emit({ status: 'error', message, busy: false, checkEmail: false });
      return { ok: false, reason: 'invalid-email', message };
    }
    emit({ busy: true, status: 'sending', message: 'Sending sign-in link...', checkEmail: false });
    const redirectTo = currentRedirectUrl();
    let response, body;
    try {
      response = await fetchImpl(buildOtpRequestUrl(redirectTo, url), {
        method: 'POST',
        headers: { apikey: apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: clean,
          create_user: true,
          gotrue_meta_security: {}
        })
      });
      body = await readBody(response);
    } catch {
      const message = 'Could not reach the sync service. Check your connection and try again.';
      emit({ status: 'error', message, busy: false });
      return { ok: false, reason: 'network', message };
    }
    if (!response.ok) {
      const detail = serviceError(body, response.status);
      let message;
      if (response.status === 429) {
        message = 'Too many sign-in emails were requested. Wait a while and try again.';
      } else if (/redirect/i.test(detail)) {
        message = detail;
      } else if (response.status === 400 || response.status === 422) {
        message = 'Enter a valid email address.';
      } else {
        message = detail;
      }
      emit({ status: 'error', message, busy: false, checkEmail: false });
      return { ok: false, status: response.status, reason: response.status === 429 ? 'rate-limited' : 'otp-failed', message };
    }
    saveMeta({ pendingEmail: clean, email: meta.email || clean });
    const message = 'Check your email for a sign-in link.';
    emit({
      busy: false, status: 'check-email', checkEmail: true,
      pendingEmail: clean, message
    });
    return { ok: true, status: 'check-email', message };
  }

  // Parse the return URL from the email link. Supports implicit-flow hash
  // tokens. Query strings with ?code= or ?error= fail plainly; this client
  // does not implement PKCE code exchange.
  function handleAuthRedirect(urlArg) {
    const raw = urlArg || (location && location.href) || '';
    if (!raw) return { ok: false, reason: 'no-url' };
    let parsed;
    try {
      parsed = new URL(raw, SUPABASE_URL + '/');
    } catch {
      emit({ status: 'error', message: 'Could not read the sign-in link. Request a new link.' });
      return { ok: false, reason: 'bad-url' };
    }
    const hash = (parsed.hash || '').replace(/^#/, '');
    const hashParams = new URLSearchParams(hash);
    const query = parsed.searchParams;
    const failMessage = 'Could not complete sign-in. Request a new sign-in link.';

    if (hashParams.get('error') || hashParams.get('error_description')) {
      stripHash(parsed);
      emit({ status: 'error', message: failMessage, signedIn: !!(auth && auth.access_token), busy: false, checkEmail: false });
      return { ok: false, reason: 'redirect-error', message: failMessage };
    }
    const accessToken = hashParams.get('access_token');
    if (accessToken) {
      const refreshToken = hashParams.get('refresh_token') || '';
      if (!refreshToken) {
        stripHash(parsed);
        emit({ status: 'error', message: failMessage, signedIn: false, busy: false, checkEmail: false });
        return { ok: false, reason: 'missing-refresh-token', message: failMessage };
      }
      const next = normalizeAuth({
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_at: hashParams.get('expires_at'),
        expires_in: hashParams.get('expires_in')
      }, null, now());
      if (meta.userId && next.user_id && meta.userId !== next.user_id) {
        saveMeta({ userId: next.user_id, revision: 0, lastSyncAt: null, direction: null, lastReason: null, email: next.email || '' });
      } else {
        saveMeta({ userId: next.user_id || meta.userId || null, email: next.email || meta.email || '', pendingEmail: '' });
      }
      saveAuth(next);
      stripHash(parsed);
      emit({
        signedIn: true, email: next.email || '', pendingEmail: '',
        status: 'signed-in', message: 'Signed in. Syncing...', busy: false, checkEmail: false,
        revision: Number(meta.revision) || 0
      });
      return { ok: true, userId: next.user_id, email: next.email, expires_at: next.expires_at };
    }
    if (query.get('code') || query.get('error') || query.get('error_description')) {
      stripAuthQuery(parsed);
      emit({ status: 'error', message: failMessage, signedIn: !!(auth && auth.access_token), busy: false, checkEmail: false });
      return { ok: false, reason: query.get('code') ? 'redirect-code' : 'redirect-error', message: failMessage };
    }
    return { ok: false, reason: 'no-tokens' };
  }

  async function readCloudState() {
    if (!auth || !auth.access_token) return null;
    const session = await ensureFreshSession();
    if (!session) return null;
    let userId = await getUserId();
    if (!userId) throw new SyncFailure('Could not determine the signed-in user id.', { reason: 'no-user-id' });
    const read = async (activeSession) => fetchImpl(
      url + '/rest/v1/sync_state?select=snapshot,revision,updated_at&user_id=eq.' + encodeURIComponent(userId),
      {
        method: 'GET',
        headers: authHeaders(activeSession, { Accept: 'application/vnd.pgrst.object+json' })
      }
    );
    let response, body;
    try {
      response = await read(session);
      if (response.status === 401 && auth && auth.refresh_token) {
        const refreshed = await refreshSession();
        if (refreshed.ok) {
          response = await read(auth);
        }
      }
      if (response.status === 406) return null;
      body = await readBody(response);
    } catch (err) {
      if (err instanceof SyncFailure) throw err;
      throw new SyncFailure('Could not reach the sync service. Check your connection and try again.', { reason: 'network' });
    }
    if (!response.ok) throw new SyncFailure(serviceError(body, response.status), { status: response.status, reason: 'read-failed' });
    if (!body) return null;
    if (Array.isArray(body)) {
      if (!body.length) return null;
      body = body[0];
    }
    if (typeof body !== 'object' || !('snapshot' in body) && !('revision' in body)) return null;
    return {
      snapshot: body.snapshot,
      revision: Number.isFinite(Number(body.revision)) ? Number(body.revision) : 0,
      updated_at: body.updated_at || null
    };
  }

  async function writeCloudState(snapshot, revision, userIdArg) {
    if (!auth || !auth.access_token) return { ok: false, reason: 'signed-out' };
    const session = await ensureFreshSession();
    if (!session) return { ok: false, reason: 'signed-out' };
    const userId = userIdArg || await getUserId();
    if (!userId) throw new SyncFailure('Could not determine the signed-in user id.', { reason: 'no-user-id' });
    const revisionNum = Number.isFinite(Number(revision)) ? Math.max(1, Math.trunc(Number(revision))) : 1;
    const updatedAt = new Date(now()).toISOString();
    const payload = { user_id: userId, snapshot, revision: revisionNum, updated_at: updatedAt };
    let response, body;
    try {
      response = await fetchImpl(url + '/rest/v1/sync_state', {
        method: 'POST',
        headers: authHeaders(session, {
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates'
        }),
        body: JSON.stringify(payload)
      });
      body = await readBody(response);
    } catch {
      throw new SyncFailure('Could not reach the sync service. Check your connection and try again.', { reason: 'network' });
    }
    if (!response.ok) throw new SyncFailure(serviceError(body, response.status), { status: response.status, reason: 'write-failed' });
    return { ok: true, revision: revisionNum, updated_at: updatedAt, userId };
  }

  async function syncNow() {
    if (!auth || !auth.access_token) {
      emit({ signedIn: false, status: 'signed-out', message: '', busy: false });
      return { ok: false, reason: 'signed-out', direction: 'none', message: 'Sign in to sync.' };
    }
    emit({ busy: true, status: 'syncing', message: 'Syncing...' });
    try {
      const session = await ensureFreshSession();
      if (!session) return { ok: false, reason: 'session-expired', direction: 'none', message: state.message || 'Your session expired. Request a new sign-in link.' };
      const userId = await getUserId();
      if (!userId) throw new SyncFailure('Could not determine the signed-in user id.', { reason: 'no-user-id' });
      let localRevision = Number.isFinite(Number(meta.revision)) ? Math.max(0, Math.trunc(Number(meta.revision))) : 0;
      if (meta.userId && meta.userId !== userId) {
        localRevision = 0;
        saveMeta({ userId, revision: 0, lastSyncAt: null, direction: null, lastReason: null, email: auth.email || meta.email || '' });
      } else if (meta.userId !== userId) {
        saveMeta({ userId });
      }
      const cloud = await readCloudState();
      let result;
      if (!cloud) {
        const nextRevision = Math.max(1, localRevision + 1);
        const snapshot = await getSnapshot();
        await writeCloudState(snapshot, nextRevision, userId);
        const at = new Date(now()).toISOString();
        saveMeta({
          userId, revision: nextRevision, lastSyncAt: at, direction: 'push',
          lastReason: 'no-cloud-state', email: auth.email || meta.email || ''
        });
        result = {
          ok: true, direction: 'push', reason: 'no-cloud-state', revision: nextRevision,
          localRevision, cloudRevision: null,
          message: 'No cloud state existed. Pushed local state (revision ' + nextRevision + ').'
        };
      } else {
        const cloudRevision = Math.max(0, Math.trunc(Number(cloud.revision) || 0));
        if (cloudRevision > localRevision) {
          await applySnapshot(cloud.snapshot);
          const at = new Date(now()).toISOString();
          saveMeta({
            userId, revision: cloudRevision, lastSyncAt: at, direction: 'pull',
            lastReason: 'cloud-revision-higher', email: auth.email || meta.email || ''
          });
          result = {
            ok: true, direction: 'pull', reason: 'cloud-revision-higher', revision: cloudRevision,
            localRevision, cloudRevision,
            message: 'Cloud state was newer. Loaded cloud revision ' + cloudRevision + '.'
          };
        } else {
          const nextRevision = Math.max(1, localRevision, cloudRevision) + 1;
          const snapshot = await getSnapshot();
          await writeCloudState(snapshot, nextRevision, userId);
          const at = new Date(now()).toISOString();
          const reason = localRevision > cloudRevision ? 'local-revision-higher' : 'local-revision-equal';
          saveMeta({
            userId, revision: nextRevision, lastSyncAt: at, direction: 'push',
            lastReason: reason, email: auth.email || meta.email || ''
          });
          result = {
            ok: true, direction: 'push', reason, revision: nextRevision,
            localRevision, cloudRevision,
            message: (reason === 'local-revision-higher' ? 'Local state was newer. ' : 'Local revision matched the cloud. ') +
              'Pushed local state (revision ' + nextRevision + ').'
          };
        }
      }
      emit({
        banner: undefined, busy: false, status: 'synced', message: result.message,
        lastSyncAt: meta.lastSyncAt, revision: meta.revision,
        direction: result.direction, lastDirection: result.direction, lastReason: result.reason,
        checkEmail: false
      });
      return result;
    } catch (err) {
      const message = err instanceof SyncFailure ? err.message : (err && err.message ? err.message : 'Sync failed.');
      emit({ busy: false, status: 'error', message });
      return { ok: false, reason: err?.reason || 'error', error: message, message, direction: 'none' };
    }
  }

  function scheduleSync(delayMs = debounceMs) {
    if (!auth || !auth.access_token) return false;
    if (timer !== null) clearTimeoutImpl(timer);
    timer = setTimeoutImpl(() => {
      timer = null;
      syncNow().catch(() => {});
    }, Math.max(0, Number(delayMs) || 0));
    return true;
  }

  function clearScheduledSync() {
    if (timer !== null) {
      clearTimeoutImpl(timer);
      timer = null;
    }
  }

  function signOut() {
    clearScheduledSync();
    saveAuth(null);
    saveMeta({ pendingEmail: '', userId: null, revision: 0, lastSyncAt: null, direction: null, lastReason: null, email: '' });
    emit({
      signedIn: false, email: '', pendingEmail: '', status: 'signed-out',
      message: 'Signed out. Local data stays in this browser.', busy: false,
      checkEmail: false, lastSyncAt: null, revision: 0, direction: null,
      lastDirection: null, lastReason: null
    });
    return { ok: true };
  }

  return {
    sendMagicLink,
    requestMagicLink: sendMagicLink,
    handleAuthRedirect,
    consumeAuthRedirect: handleAuthRedirect,
    refreshSession,
    getUserId,
    readCloudState,
    writeCloudState,
    syncNow,
    scheduleSync,
    clearScheduledSync,
    signOut,
    getState: () => ({ ...state }),
    getAuth: () => (auth ? { ...auth } : null)
  };
}
