// Optional Supabase account sync with mocked fetch. No real network is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSyncClient, cleanRedirectUrl, buildOtpRequestUrl, decodeJwtPayload, tokenNeedsRefresh,
  SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SYNC_AUTH_KEY, SYNC_META_KEY, SYNC_DEBOUNCE_MS
} from '../src/sync.js';
import { Brain } from '../src/brain.js';

const T = Date.parse('2026-12-20T12:00:00.000Z');

function memoryStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
    dump: () => Object.fromEntries(map)
  };
}

function base64url(value) {
  return Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
}

function jwt(payload) {
  return base64url({ alg: 'HS256', typ: 'JWT' }) + '.' + base64url(payload) + '.signature';
}

function response(status, body) {
  const text = body === undefined || body === null ? '' : (typeof body === 'string' ? body : JSON.stringify(body));
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() { return text; },
    async json() { return text ? JSON.parse(text) : null; }
  };
}

function mockFetch(handler) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const call = { url: String(url), init: { ...init, headers: { ...(init.headers || {}) } }, index: calls.length };
    calls.push(call);
    return handler(call);
  };
  fn.calls = calls;
  return fn;
}

function fakeLocation(href = 'http://localhost:3000/') {
  const parsed = new URL(href);
  return { href, pathname: parsed.pathname, search: parsed.search, hash: parsed.hash };
}

function fakeHistory() {
  const calls = [];
  return { calls, replaceState: (...args) => calls.push(args) };
}

function seedAuth(storage, overrides = {}) {
  const token = overrides.access_token || jwt({ sub: 'user-123', email: 'user@example.com' });
  const auth = {
    access_token: token,
    refresh_token: 'refresh-token',
    expires_at: T + 3600000,
    user_id: 'user-123',
    email: 'user@example.com',
    ...overrides
  };
  storage.setItem(SYNC_AUTH_KEY, JSON.stringify(auth));
  return auth;
}

test('magic link request puts redirect_to in the query string and rejects the old body-only shape', async () => {
  const storage = memoryStorage();
  const location = fakeLocation('http://localhost:3000/');
  const fetchImpl = mockFetch(call => {
    const requestUrl = new URL(call.url);
    const body = JSON.parse(call.init.body || '{}');
    const bodyRedirect = body?.options?.email_redirect_to || body?.email_redirect_to || body?.redirect_to;
    // Models the real GoTrue behavior: a redirect only in the body is ignored.
    if (bodyRedirect) return response(400, { msg: 'redirect_to must be sent in the query string, not the body' });
    if (!requestUrl.searchParams.get('redirect_to')) return response(400, { msg: 'missing redirect_to query parameter' });
    return response(200, {});
  });
  const client = createSyncClient({ fetchImpl, storage, location, history: fakeHistory(), now: () => T });
  const result = await client.sendMagicLink('user@example.com');

  assert.equal(result.ok, true);
  assert.equal(fetchImpl.calls.length, 1);
  const call = fetchImpl.calls[0];
  assert.equal(call.url, SUPABASE_URL + '/auth/v1/otp?redirect_to=' + encodeURIComponent('http://localhost:3000/'));
  assert.equal(new URL(call.url).searchParams.get('redirect_to'), 'http://localhost:3000/');
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.headers.apikey, SUPABASE_PUBLISHABLE_KEY);
  assert.equal(call.init.headers['Content-Type'], 'application/json');
  const body = JSON.parse(call.init.body);
  assert.deepEqual(body, {
    email: 'user@example.com',
    create_user: true,
    gotrue_meta_security: {}
  });
  assert.equal('options' in body, false, 'no body-only redirect field');
  const state = client.getState();
  assert.equal(state.status, 'check-email');
  assert.equal(state.checkEmail, true);
  assert.equal(state.pendingEmail, 'user@example.com');
  assert.match(state.message, /check your email/i);
});

test('magic link redirect keeps /ProtoNeurex/ and strips hash and auth query params', async () => {
  const live = 'https://cinnamongold.github.io/ProtoNeurex/?v=phase15&code=old#access_token=tok&refresh_token=ref';
  assert.equal(cleanRedirectUrl(live), 'https://cinnamongold.github.io/ProtoNeurex/?v=phase15');
  assert.equal(cleanRedirectUrl('https://cinnamongold.github.io/ProtoNeurex/#access_token=tok&type=magiclink'), 'https://cinnamongold.github.io/ProtoNeurex/');
  assert.equal(cleanRedirectUrl('https://cinnamongold.github.io/ProtoNeurex/?error=access_denied&error_description=no'), 'https://cinnamongold.github.io/ProtoNeurex/');
  assert.equal(cleanRedirectUrl('https://cinnamongold.github.io/ProtoNeurex/?v=15&access_token=tok&refresh_token=ref'), 'https://cinnamongold.github.io/ProtoNeurex/?v=15');
  const built = buildOtpRequestUrl('https://cinnamongold.github.io/ProtoNeurex/');
  assert.equal(built, SUPABASE_URL + '/auth/v1/otp?redirect_to=' + encodeURIComponent('https://cinnamongold.github.io/ProtoNeurex/'));
  assert.equal(new URL(built).searchParams.get('redirect_to'), 'https://cinnamongold.github.io/ProtoNeurex/');

  const fetchImpl = mockFetch(call => {
    assert.equal(new URL(call.url).searchParams.get('redirect_to'), 'https://cinnamongold.github.io/ProtoNeurex/?v=phase15');
    assert.equal(JSON.parse(call.init.body).options, undefined);
    return response(200, {});
  });
  const client = createSyncClient({ fetchImpl, storage: memoryStorage(), location: fakeLocation(live), history: fakeHistory(), now: () => T });
  const result = await client.sendMagicLink('user@example.com');
  assert.equal(result.ok, true);
  assert.equal(fetchImpl.calls.length, 1);
});

test('magic link surfaces a redirect error from the service instead of failing silently', async () => {
  const fetchImpl = mockFetch(() => response(400, {
    code: 400,
    error_code: 'validation_failed',
    msg: 'redirect_to is not allowed: https://cinnamongold.github.io/ProtoNeurex/'
  }));
  const client = createSyncClient({ fetchImpl, storage: memoryStorage(), location: fakeLocation('https://cinnamongold.github.io/ProtoNeurex/'), history: fakeHistory(), now: () => T });
  const result = await client.sendMagicLink('user@example.com');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'otp-failed');
  assert.match(result.message, /redirect_to is not allowed/i);
  const state = client.getState();
  assert.equal(state.status, 'error');
  assert.equal(state.checkEmail, false);
  assert.equal(state.message, result.message);
});

test('magic link validates email and reports rate limits clearly', async () => {
  const invalidFetch = mockFetch(() => response(200, {}));
  const invalid = createSyncClient({ fetchImpl: invalidFetch, storage: memoryStorage(), location: fakeLocation(), history: fakeHistory(), now: () => T });
  for (const bad of ['', 'not-an-email', 'a@b', 'a b@c.com']) {
    const result = await invalid.sendMagicLink(bad);
    assert.equal(result.ok, false);
    assert.match(result.message, /valid email/i);
  }
  assert.equal(invalidFetch.calls.length, 0, 'invalid email sends no request');

  const limitedFetch = mockFetch(() => response(429, { msg: 'email rate limit exceeded' }));
  const limited = createSyncClient({ fetchImpl: limitedFetch, storage: memoryStorage(), location: fakeLocation(), history: fakeHistory(), now: () => T });
  const out = await limited.sendMagicLink('user@example.com');
  assert.equal(out.ok, false);
  assert.equal(out.reason, 'rate-limited');
  assert.match(out.message, /too many/i);
  assert.equal(limited.getState().status, 'error');

  const serverInvalidFetch = mockFetch(() => response(400, { msg: 'Unable to validate email address: invalid format' }));
  const serverInvalid = createSyncClient({ fetchImpl: serverInvalidFetch, storage: memoryStorage(), location: fakeLocation(), history: fakeHistory(), now: () => T });
  const serverOut = await serverInvalid.sendMagicLink('user@example.com');
  assert.equal(serverOut.ok, false);
  assert.match(serverOut.message, /valid email address/i);
});

test('hash tokens are parsed and stored, the hash is removed, and code/error links fail plainly', () => {
  const now = T;
  const expiresSec = Math.floor((now + 3600000) / 1000);
  const access = jwt({ sub: 'user-123', email: 'user@example.com' });
  const hash = '#access_token=' + access + '&refresh_token=ref-1&expires_at=' + expiresSec + '&token_type=bearer&type=magiclink';
  const location = fakeLocation('https://cinnamongold.github.io/ProtoNeurex/' + hash);
  const history = fakeHistory();
  const storage = memoryStorage();
  const fetchImpl = mockFetch(() => { throw new Error('hash parsing must not use the network'); });
  const client = createSyncClient({ fetchImpl, storage, location, history, now: () => now });

  const result = client.handleAuthRedirect();
  assert.equal(result.ok, true);
  assert.equal(result.userId, 'user-123');
  assert.equal(result.email, 'user@example.com');
  const stored = JSON.parse(storage.getItem(SYNC_AUTH_KEY));
  assert.equal(stored.access_token, access);
  assert.equal(stored.refresh_token, 'ref-1');
  assert.equal(stored.expires_at, expiresSec * 1000);
  assert.equal(stored.user_id, 'user-123');
  assert.equal(decodeJwtPayload(access).sub, 'user-123');
  assert.equal(history.calls.length, 1);
  assert.equal(history.calls[0][2], '/ProtoNeurex/');
  assert.equal(client.getState().signedIn, true);
  assert.equal(client.getState().status, 'signed-in');
  assert.equal(fetchImpl.calls.length, 0);

  const codeClient = createSyncClient({ fetchImpl, storage: memoryStorage(), location: fakeLocation('http://localhost:3000/?code=abc'), history: fakeHistory(), now: () => now });
  let codeResult;
  assert.doesNotThrow(() => { codeResult = codeClient.handleAuthRedirect(); });
  assert.equal(codeResult.ok, false);
  assert.equal(codeResult.reason, 'redirect-code');
  assert.match(codeResult.message, /request a new sign-in link/i);
  assert.equal(codeClient.getState().status, 'error');

  const errorClient = createSyncClient({ fetchImpl, storage: memoryStorage(), location: fakeLocation('http://localhost:3000/?error=access_denied&error_description=nope'), history: fakeHistory(), now: () => now });
  const errorResult = errorClient.handleAuthRedirect();
  assert.equal(errorResult.ok, false);
  assert.equal(errorResult.reason, 'redirect-error');
  assert.match(errorResult.message, /request a new sign-in link/i);
  assert.equal(errorClient.getState().status, 'error');

  const liveHistory = fakeHistory();
  const liveStorage = memoryStorage();
  const liveClient = createSyncClient({ fetchImpl, storage: liveStorage, location: fakeLocation('https://cinnamongold.github.io/ProtoNeurex/?v=phase15' + hash), history: liveHistory, now: () => now });
  const liveResult = liveClient.handleAuthRedirect();
  assert.equal(liveResult.ok, true);
  assert.equal(liveHistory.calls.length, 1);
  assert.equal(liveHistory.calls[0][2], '/ProtoNeurex/?v=phase15');
  assert.equal(JSON.parse(liveStorage.getItem(SYNC_AUTH_KEY)).access_token, access);
  assert.equal(liveClient.getState().signedIn, true);
});

test('an expiring token refreshes before read, and a 406 single-object read means no cloud state', async () => {
  const now = T;
  const oldToken = jwt({ sub: 'user-123', email: 'user@example.com' });
  const newToken = jwt({ sub: 'user-123', email: 'user@example.com', session: 'new' });
  const storage = memoryStorage();
  seedAuth(storage, { access_token: oldToken, refresh_token: 'ref-old', expires_at: now + 30000 });
  const fetchImpl = mockFetch(({ url, init }) => {
    if (url === SUPABASE_URL + '/auth/v1/token?grant_type=refresh_token') {
      return response(200, { access_token: newToken, refresh_token: 'ref-new', expires_at: Math.floor((now + 3600000) / 1000) });
    }
    if (url.includes('/rest/v1/sync_state?')) return response(406, { code: 'PGRST116', message: 'no rows' });
    throw new Error('unexpected call: ' + url);
  });
  const client = createSyncClient({ fetchImpl, storage, location: fakeLocation(), history: fakeHistory(), now: () => now });

  assert.equal(tokenNeedsRefresh({ access_token: oldToken, expires_at: now + 30000 }, now), true);
  assert.equal(tokenNeedsRefresh({ access_token: oldToken, expires_at: now + 60001 }, now), false);
  const cloud = await client.readCloudState();
  assert.equal(cloud, null);
  assert.equal(fetchImpl.calls.length, 2);

  const refreshCall = fetchImpl.calls[0];
  assert.equal(refreshCall.url, SUPABASE_URL + '/auth/v1/token?grant_type=refresh_token');
  assert.equal(refreshCall.init.method, 'POST');
  assert.equal(refreshCall.init.headers.apikey, SUPABASE_PUBLISHABLE_KEY);
  assert.equal(refreshCall.init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(refreshCall.init.body), { refresh_token: 'ref-old' });

  const readCall = fetchImpl.calls[1];
  assert.equal(readCall.url, SUPABASE_URL + '/rest/v1/sync_state?select=snapshot,revision,updated_at&user_id=eq.user-123');
  assert.equal(readCall.init.method, 'GET');
  assert.equal(readCall.init.headers.apikey, SUPABASE_PUBLISHABLE_KEY);
  assert.equal(readCall.init.headers.Authorization, 'Bearer ' + newToken);
  assert.equal(readCall.init.headers.Accept, 'application/vnd.pgrst.object+json');
  assert.ok(!readCall.url.includes(oldToken) && !readCall.url.includes(newToken) && !readCall.url.includes('ref-old'), 'tokens stay out of URLs');

  const stored = JSON.parse(storage.getItem(SYNC_AUTH_KEY));
  assert.equal(stored.access_token, newToken);
  assert.equal(stored.refresh_token, 'ref-new');
  assert.equal(stored.expires_at, Math.floor((now + 3600000) / 1000) * 1000);
});

test('upsert sends the exact row, merge-duplicates header and monotonic revision', async () => {
  const storage = memoryStorage();
  const token = seedAuth(storage, { expires_at: T + 3600000 }).access_token;
  const fetchImpl = mockFetch(() => response(201, ''));
  const client = createSyncClient({ fetchImpl, storage, location: fakeLocation(), history: fakeHistory(), now: () => T });
  const snapshot = { format: 'PNZNextBrain', version: 4, marker: 'local snapshot' };
  const out = await client.writeCloudState(snapshot, 4);

  assert.equal(out.ok, true);
  assert.equal(out.revision, 4);
  assert.equal(fetchImpl.calls.length, 1);
  const call = fetchImpl.calls[0];
  assert.equal(call.url, SUPABASE_URL + '/rest/v1/sync_state');
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.headers.apikey, SUPABASE_PUBLISHABLE_KEY);
  assert.equal(call.init.headers.Authorization, 'Bearer ' + token);
  assert.equal(call.init.headers['Content-Type'], 'application/json');
  assert.equal(call.init.headers.Prefer, 'resolution=merge-duplicates');
  assert.deepEqual(JSON.parse(call.init.body), {
    user_id: 'user-123',
    snapshot,
    revision: 4,
    updated_at: new Date(T).toISOString()
  });
});

test('conflict rule pushes local when there is no cloud row or local revision is higher or equal', async () => {
  // No cloud row: push local as revision 1.
  {
    const storage = memoryStorage();
    seedAuth(storage, { access_token: jwt({ sub: 'user-123', email: 'user@example.com' }) });
    let applied = null;
    const fetchImpl = mockFetch(({ url, init }) => {
      if (init.method === 'GET') return response(406, { message: 'no rows' });
      if (init.method === 'POST') return response(201, '');
      throw new Error('unexpected ' + url);
    });
    const local = { marker: 'local' };
    const client = createSyncClient({
      fetchImpl, storage, location: fakeLocation(), history: fakeHistory(), now: () => T,
      getSnapshot: () => local, applySnapshot: s => { applied = s; }
    });
    const out = await client.syncNow();
    assert.equal(out.ok, true);
    assert.equal(out.direction, 'push');
    assert.equal(out.reason, 'no-cloud-state');
    assert.equal(out.revision, 1);
    assert.equal(applied, null);
    assert.equal(fetchImpl.calls.length, 2);
    const post = fetchImpl.calls[1];
    assert.equal(post.init.headers.Prefer, 'resolution=merge-duplicates');
    const body = JSON.parse(post.init.body);
    assert.equal(body.user_id, 'user-123');
    assert.equal(body.revision, 1);
    assert.deepEqual(body.snapshot, local);
    assert.equal(client.getState().lastDirection, 'push');
    assert.equal(JSON.parse(storage.getItem(SYNC_META_KEY)).revision, 1);
    assert.match(client.getState().message, /pushed local state/i);
  }

  // Local revision higher than cloud: push local and increase revision.
  {
    const storage = memoryStorage();
    seedAuth(storage);
    storage.setItem(SYNC_META_KEY, JSON.stringify({ userId: 'user-123', revision: 5 }));
    const fetchImpl = mockFetch(({ init }) => {
      if (init.method === 'GET') return response(200, { snapshot: { marker: 'old cloud' }, revision: 3, updated_at: '2026-01-01T00:00:00.000Z' });
      if (init.method === 'POST') return response(201, '');
      throw new Error('unexpected method');
    });
    let applied = null;
    const client = createSyncClient({
      fetchImpl, storage, location: fakeLocation(), history: fakeHistory(), now: () => T,
      getSnapshot: () => ({ marker: 'local newer' }), applySnapshot: s => { applied = s; }
    });
    const out = await client.syncNow();
    assert.equal(out.direction, 'push');
    assert.equal(out.reason, 'local-revision-higher');
    assert.equal(out.revision, 6);
    assert.equal(applied, null);
    assert.deepEqual(JSON.parse(fetchImpl.calls[1].init.body).snapshot, { marker: 'local newer' });
    assert.equal(JSON.parse(storage.getItem(SYNC_META_KEY)).revision, 6);
  }

  // Equal revisions: push local with the next revision.
  {
    const storage = memoryStorage();
    seedAuth(storage);
    storage.setItem(SYNC_META_KEY, JSON.stringify({ userId: 'user-123', revision: 2 }));
    const fetchImpl = mockFetch(({ init }) => {
      if (init.method === 'GET') return response(200, { snapshot: { marker: 'cloud' }, revision: 2, updated_at: '2026-01-01T00:00:00.000Z' });
      if (init.method === 'POST') return response(201, '');
      throw new Error('unexpected method');
    });
    const client = createSyncClient({
      fetchImpl, storage, location: fakeLocation(), history: fakeHistory(), now: () => T,
      getSnapshot: () => ({ marker: 'local equal' }), applySnapshot: () => {}
    });
    const out = await client.syncNow();
    assert.equal(out.direction, 'push');
    assert.equal(out.reason, 'local-revision-equal');
    assert.equal(out.revision, 3);
    assert.deepEqual(JSON.parse(fetchImpl.calls[1].init.body).snapshot, { marker: 'local equal' });
  }
});

test('conflict rule loads newer cloud state and applies it through the import path', async () => {
  const storage = memoryStorage();
  seedAuth(storage);
  storage.setItem(SYNC_META_KEY, JSON.stringify({ userId: 'user-123', revision: 1 }));
  const cloudSnapshot = { marker: 'cloud newer', version: 4 };
  const fetchImpl = mockFetch(({ init, url }) => {
    if (init.method === 'GET') return response(200, { snapshot: cloudSnapshot, revision: 2, updated_at: '2026-12-20T11:00:00.000Z' });
    throw new Error('pull must not write: ' + url);
  });
  let applied = null;
  const client = createSyncClient({
    fetchImpl, storage, location: fakeLocation(), history: fakeHistory(), now: () => T,
    getSnapshot: () => ({ marker: 'local old' }), applySnapshot: s => { applied = s; }
  });
  const out = await client.syncNow();
  assert.equal(out.ok, true);
  assert.equal(out.direction, 'pull');
  assert.equal(out.reason, 'cloud-revision-higher');
  assert.equal(out.revision, 2);
  assert.deepEqual(applied, cloudSnapshot);
  assert.equal(fetchImpl.calls.length, 1);
  assert.equal(client.getState().lastDirection, 'pull');
  assert.match(client.getState().message, /loaded cloud revision 2/i);
  const meta = JSON.parse(storage.getItem(SYNC_META_KEY));
  assert.equal(meta.revision, 2);
  assert.equal(meta.direction, 'pull');
});

test('no network happens while signed out, and sign out clears tokens and cancels timers', () => {
  const fetchImpl = mockFetch(() => { throw new Error('signed-out client must not fetch'); });
  const storage = memoryStorage();
  const client = createSyncClient({ fetchImpl, storage, location: fakeLocation(), history: fakeHistory(), now: () => T });
  return (async () => {
    const synced = await client.syncNow();
    assert.equal(synced.ok, false);
    assert.equal(synced.reason, 'signed-out');
    assert.equal(client.scheduleSync(), false);
    assert.equal(await client.readCloudState(), null);
    assert.equal((await client.writeCloudState({}, 1)).reason, 'signed-out');
    assert.equal(fetchImpl.calls.length, 0);
    assert.equal(storage.getItem(SYNC_AUTH_KEY), null);

    // A signed-in client debounces changes; sign out cancels the pending sync.
    const signedStorage = memoryStorage();
    seedAuth(signedStorage);
    const scheduled = [];
    const cleared = [];
    const signedClient = createSyncClient({
      fetchImpl, storage: signedStorage, location: fakeLocation(), history: fakeHistory(), now: () => T,
      setTimeout: (fn, ms) => { scheduled.push({ fn, ms }); return scheduled.length; },
      clearTimeout: id => { cleared.push(id); }
    });
    assert.equal(signedClient.scheduleSync(), true);
    assert.equal(scheduled.length, 1);
    assert.equal(scheduled[0].ms, SYNC_DEBOUNCE_MS);
    assert.equal(signedClient.scheduleSync(100), true);
    assert.deepEqual(cleared, [1]);
    assert.equal(scheduled.length, 2);
    assert.equal(scheduled[1].ms, 100);
    signedClient.signOut();
    assert.deepEqual(cleared, [1, 2]);
    assert.equal(signedStorage.getItem(SYNC_AUTH_KEY), null);
    assert.equal(signedClient.getState().signedIn, false);
    assert.equal(signedClient.scheduleSync(), false);
    assert.equal(fetchImpl.calls.length, 0);
  })();
});

test('debounced autosync runs the normal conflict sync after the delay', async () => {
  const storage = memoryStorage();
  seedAuth(storage);
  const scheduled = [];
  const fetchImpl = mockFetch(({ init }) => {
    if (init.method === 'GET') return response(406, { message: 'no rows' });
    if (init.method === 'POST') return response(201, '');
    throw new Error('unexpected method');
  });
  const client = createSyncClient({
    fetchImpl, storage, location: fakeLocation(), history: fakeHistory(), now: () => T,
    setTimeout: (fn, ms) => { scheduled.push({ fn, ms }); return scheduled.length; },
    clearTimeout: () => {},
    getSnapshot: () => ({ marker: 'debounced local' }), applySnapshot: () => {}
  });
  assert.equal(client.scheduleSync(25), true);
  assert.equal(fetchImpl.calls.length, 0, 'no request before the timer fires');
  scheduled[0].fn();
  for (let i = 0; i < 10 && fetchImpl.calls.length < 2; i++) await new Promise(r => setTimeout(r, 5));
  assert.equal(fetchImpl.calls.length, 2, 'GET then POST after debounce');
  assert.equal(fetchImpl.calls[0].init.method, 'GET');
  assert.equal(fetchImpl.calls[1].init.method, 'POST');
});

test('Brain exportSnapshot and importSnapshot reuse the existing validation path', () => {
  const brain = new Brain({ seed: 1 });
  brain.teach({ input: 'the capital of peru is lima', replyText: 'lima' });
  const snapshot = brain.exportSnapshot();
  assert.equal(snapshot.format, 'PNZNextBrain');
  const restored = Brain.importSnapshot(snapshot);
  restored.chat = []; restored.recentOutputs = [];
  assert.equal(restored.respond("what is peru's capital?", { seed: 7 }).text, 'lima');
  assert.throws(() => Brain.importSnapshot({ format: 'PNZNextBrain', version: 4 }), /invalid/i);
});
