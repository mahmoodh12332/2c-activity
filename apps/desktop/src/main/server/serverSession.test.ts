import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mergeSettings } from '@shared';
import type { ServerState } from '../../common/serverState';
import type { ClientConfig } from './clientConfig';
import { ServerSession, configHash, type CachedOrg, type OrgCache, type ServerEndCause } from './serverSession';
import { TokenStore, type Cipher } from './tokenStore';
import { apiError, authReply, CONFIG_REPLY, fakeServer } from './testServer';

const NOW = 1_797_200_000_000;
const BASE = 'https://api.test/api/v1';
const CONFIG: ClientConfig = { clientKey: 'ck_test_12345678', baseUrl: BASE };

const plainCipher: Cipher = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(s, 'utf8'),
  decryptString: (b) => b.toString('utf8'),
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'amp-session-'));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function memoryCache(initial: CachedOrg | null = null): OrgCache & { value: CachedOrg | null } {
  return {
    value: initial,
    load() {
      return this.value;
    },
    save(org) {
      this.value = org;
    },
  };
}

function setup(opts: { config?: ClientConfig | null; cache?: CachedOrg | null } = {}) {
  const server = fakeServer(BASE);
  const saved: ClientConfig[] = [];
  let current: ClientConfig | null = opts.config === undefined ? CONFIG : opts.config;
  const tokens = new TokenStore(dir, plainCipher);
  const cache = memoryCache(opts.cache ?? null);
  const timers: (() => void)[] = [];
  const session = new ServerSession({
    config: {
      load: () => current,
      save: (c) => {
        saved.push(c);
        current = c;
        return 'C:\\ProgramData\\Activity Monitor Pro\\client.json';
      },
      defaultBaseUrl: BASE,
    },
    tokens,
    orgCache: cache,
    fetch: server.fetch,
    appVersion: '0.3.0',
    device: { id: 'dev-1', name: 'PC-123' },
    timeZone: () => 'Asia/Karachi',
    now: () => NOW,
    setTimeout: (fn) => {
      timers.push(fn);
      return timers.length;
    },
    clearTimeout: () => undefined,
  });
  const states: ServerState[] = [];
  const ended: ServerEndCause[] = [];
  session.on('state', (s: ServerState) => states.push(s));
  session.on('ended', (c: ServerEndCause) => ended.push(c));
  return { server, session, tokens, cache, saved, states, ended, timers };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

const cachedOrg = (): CachedOrg => ({
  configHash: configHash(CONFIG),
  org: { id: 't_2chealth', slug: '2chealth', name: '2C Health', usernameLabel: '2C Health username' },
  settings: mergeSettings(CONFIG_REPLY.settings),
  settingsVersion: 6,
  consentVersion: 4,
  savedAt: NOW - 1000,
});

function storeSignedIn(tokens: TokenStore, consent = 4): void {
  const a = authReply(1, NOW, consent);
  tokens.save({ tokens: { accessToken: a.accessToken, accessExpiresAt: a.accessExpiresAt, refreshToken: a.refreshToken, refreshExpiresAt: a.refreshExpiresAt }, user: { id: 'u_1', displayName: 'Jane Doe', email: 'jane@example.com', consentVersionAccepted: consent }, baseUrl: BASE, tenantId: 't_2chealth' });
}

describe('ServerSession: organization from the client key', () => {
  it('asks for the key when the install config is missing', () => {
    const { session, server } = setup({ config: null });
    session.start();
    expect(session.state).toEqual({ phase: 'needs_key', defaultBaseUrl: BASE });
    expect(server.calls).toHaveLength(0);
  });

  it('loads the organization and its settings with GET /client/config', async () => {
    const { session, server, cache } = setup();
    server.on('GET /client/config', () => ({ status: 200, body: CONFIG_REPLY }));
    session.start();
    expect(session.state.phase).toBe('starting');
    await flush();
    const s = session.state;
    expect(s.phase).toBe('signed_out');
    if (s.phase !== 'signed_out') return;
    expect(s.org).toEqual({ id: 't_2chealth', slug: '2chealth', name: '2C Health', usernameLabel: '2C Health username' });
    // Server settings merged over the defaults.
    expect(s.settings.idleThresholdSec).toBe(600);
    expect(s.settings.breakReasons).toEqual(['Break', 'Lunch']);
    expect(s.settings.logoffWarningSec).toBe(60);
    expect(cache.value?.settingsVersion).toBe(7);
  });

  it('shows "not set up" for an unknown or revoked key', async () => {
    for (const code of ['invalid_client_key', 'client_key_revoked'] as const) {
      const { session, server } = setup();
      server.on('GET /client/config', () => apiError(401, code));
      session.start();
      await flush();
      expect(session.state).toMatchObject({ phase: 'not_set_up', code });
    }
  });

  it('starts offline with the last organization seen', async () => {
    const { session, server } = setup({ cache: cachedOrg() });
    server.setOffline(true);
    session.start();
    expect(session.state.phase).toBe('signed_out');
    await flush();
    expect(session.state.phase).toBe('signed_out');
  });

  it('ignores a saved organization made with another key', async () => {
    const { session, server } = setup({ cache: { ...cachedOrg(), configHash: 'other' } });
    server.setOffline(true);
    session.start();
    await flush();
    expect(session.state.phase).toBe('unreachable');
  });

  it('says the server cannot be reached on a first start offline, and keeps trying', async () => {
    const { session, server, timers } = setup();
    server.setOffline(true);
    session.start();
    await flush();
    expect(session.state.phase).toBe('unreachable');
    expect(timers).toHaveLength(1);
    server.setOffline(false);
    server.on('GET /client/config', () => ({ status: 200, body: CONFIG_REPLY }));
    timers[0]();
    await flush();
    expect(session.state.phase).toBe('signed_out');
  });

  it('checks a typed key with the server before saving it', async () => {
    const { session, server, saved } = setup({ config: null });
    session.start();
    server.on('GET /client/config', (c) => (c.headers['x-client-key'] === 'ck_good_1234567' ? { status: 200, body: CONFIG_REPLY } : apiError(401, 'invalid_client_key')));

    const bad = await session.saveClientKey('ck_wrong_123456', '');
    expect(bad).toEqual({ ok: false, error: 'The server does not recognise this key. Check it with your IT team.' });
    expect(saved).toHaveLength(0);

    expect(await session.saveClientKey('short', '')).toMatchObject({ ok: false });
    expect(await session.saveClientKey('ck_good_1234567', 'http://insecure.example.com')).toEqual({ ok: false, error: 'Enter the server address, starting with https://' });

    const good = await session.saveClientKey('  ck_good_1234567 ', '');
    expect(good).toEqual({ ok: true });
    expect(saved).toEqual([{ clientKey: 'ck_good_1234567', baseUrl: BASE }]);
    expect(session.state.phase).toBe('signed_out');
  });

  it('does not save a key when the server cannot be reached', async () => {
    const { session, server, saved } = setup({ config: null });
    session.start();
    server.setOffline(true);
    const r = await session.saveClientKey('ck_good_1234567', '');
    expect(r.ok).toBe(false);
    expect(saved).toHaveLength(0);
    expect(session.state.phase).toBe('needs_key');
  });
});

describe('ServerSession: sign-in, consent and sign-out', () => {
  async function signedOut() {
    const ctx = setup();
    ctx.server.on('GET /client/config', () => ({ status: 200, body: CONFIG_REPLY }));
    ctx.session.start();
    await flush();
    return ctx;
  }

  it('signs in through POST /auth/login with the device fields, and keeps the tokens', async () => {
    const { session, server, tokens } = await signedOut();
    server.on('POST /auth/login', () => ({ status: 200, body: authReply(1, NOW, 0) }));
    expect(await session.login('  jdoe ', 'pw')).toEqual({ ok: true });
    expect(server.callsTo('POST /auth/login')[0].body).toEqual({ username: 'jdoe', password: 'pw', deviceId: 'dev-1', deviceName: 'PC-123', appVersion: '0.3.0', timeZone: 'Asia/Karachi' });
    expect(session.state).toMatchObject({ phase: 'signed_in', user: { id: 'u_1', displayName: 'Jane Doe', consentVersionAccepted: 0 } });
    expect(tokens.session?.tokens.refreshToken).toBe('refresh-1');
    expect(tokens.session?.tenantId).toBe('t_2chealth');
    // A restart reads the saved sign-in back.
    expect(new TokenStore(dir, plainCipher).load()?.user.id).toBe('u_1');
  });

  it('maps the contract errors to plain messages', async () => {
    const { session, server } = await signedOut();
    const cases: [ReturnType<typeof apiError>, string][] = [
      [apiError(401, 'invalid_credentials'), 'Username or password is incorrect.'],
      [apiError(403, 'user_disabled'), 'Your account is disabled. Contact your administrator.'],
      [apiError(502, 'upstream_unavailable'), '2C Health sign-in is not available right now. Try again in a few minutes.'],
      [apiError(429, 'rate_limited', { 'Retry-After': '300' }), 'Too many sign-in attempts. Wait 5 minutes and try again.'],
      [apiError(500, 'server_error'), 'Sign-in failed. Please try again.'],
    ];
    for (const [reply, message] of cases) {
      server.on('POST /auth/login', () => reply);
      expect(await session.login('jdoe', 'pw')).toEqual({ ok: false, error: message });
      expect(session.state.phase).toBe('signed_out');
    }
    server.setOffline(true);
    expect(await session.login('jdoe', 'pw')).toEqual({ ok: false, error: "Can't reach the server. Check your internet connection and try again." });
  });

  it('asks for both fields before calling the server', async () => {
    const { session, server } = await signedOut();
    expect(await session.login('', 'pw')).toEqual({ ok: false, error: 'Enter your username and password.' });
    expect(await session.login('jdoe', '')).toEqual({ ok: false, error: 'Enter your username and password.' });
    expect(server.callsTo('POST /auth/login')).toHaveLength(0);
  });

  it('switches to "not set up" when the key is refused at sign-in', async () => {
    const { session, server } = await signedOut();
    server.on('POST /auth/login', () => apiError(401, 'client_key_revoked'));
    const r = await session.login('jdoe', 'pw');
    expect(r.ok).toBe(false);
    expect(session.state).toMatchObject({ phase: 'not_set_up', code: 'client_key_revoked' });
  });

  it('sends consent with POST /me/consent and records it on the user', async () => {
    const { session, server, tokens } = await signedOut();
    server.on('POST /auth/login', () => ({ status: 200, body: authReply(1, NOW, 0) }));
    server.on('POST /me/consent', () => ({ status: 204 }));
    await session.login('jdoe', 'pw');
    expect(await session.acceptConsent(4)).toEqual({ ok: true });
    expect(server.callsTo('POST /me/consent')[0].body).toEqual({ version: 4, acceptedAt: NOW });
    expect(session.state).toMatchObject({ phase: 'signed_in', user: { consentVersionAccepted: 4 } });
    expect(tokens.session?.user.consentVersionAccepted).toBe(4);
  });

  it('says so when consent cannot be saved', async () => {
    const { session, server } = await signedOut();
    server.on('POST /auth/login', () => ({ status: 200, body: authReply(1, NOW, 0) }));
    await session.login('jdoe', 'pw');
    server.setOffline(true);
    expect(await session.acceptConsent(4)).toEqual({ ok: false, error: 'Could not save your consent. Check your connection and try again.' });
    expect(session.state).toMatchObject({ user: { consentVersionAccepted: 0 } });
  });

  it('signs out at once, then tells the server with the reason', async () => {
    const { session, server, tokens } = await signedOut();
    server.on('POST /auth/login', () => ({ status: 200, body: authReply(1, NOW) }));
    let stateDuringCall = '';
    server.on('POST /auth/logout', () => {
      stateDuringCall = session.state.phase;
      return { status: 204 };
    });
    await session.login('jdoe', 'pw');
    const done = session.logout('timeout');
    expect(tokens.session).toBeNull();
    expect(new TokenStore(dir, plainCipher).load()).toBeNull();
    await done;
    expect(stateDuringCall).toBe('signed_out');
    const [call] = server.callsTo('POST /auth/logout');
    expect(call.body).toEqual({ refreshToken: 'refresh-1', reason: 'timeout' });
    expect(call.headers.authorization).toBe('Bearer access-1');
  });

  it('signs out offline too (the server call simply fails)', async () => {
    const { session, server, tokens } = await signedOut();
    server.on('POST /auth/login', () => ({ status: 200, body: authReply(1, NOW) }));
    await session.login('jdoe', 'pw');
    server.setOffline(true);
    await session.logout('signed_out');
    expect(tokens.session).toBeNull();
    expect(session.state.phase).toBe('signed_out');
  });
});

describe('ServerSession: a saved sign-in', () => {
  it('is signed in at once after a restart, also offline', async () => {
    const { session, server, tokens } = setup({ cache: cachedOrg() });
    storeSignedIn(tokens);
    server.setOffline(true);
    session.start();
    expect(session.state).toMatchObject({ phase: 'signed_in', user: { id: 'u_1' } });
    await flush();
    expect(session.state.phase).toBe('signed_in');
  });

  it('is dropped when the refresh token has expired', async () => {
    const { session, tokens } = setup({ cache: cachedOrg() });
    storeSignedIn(tokens);
    tokens.save({ ...tokens.session!, tokens: { ...tokens.session!.tokens, refreshExpiresAt: NOW - 1 } });
    session.start();
    expect(session.state.phase).toBe('signed_out');
    expect(tokens.session).toBeNull();
    await flush();
  });

  it('is dropped when the server address changed', async () => {
    const { session, tokens } = setup({ cache: cachedOrg() });
    storeSignedIn(tokens);
    tokens.save({ ...tokens.session!, baseUrl: 'https://old.example.com/api/v1' });
    session.start();
    expect(session.state.phase).toBe('signed_out');
    await flush();
  });

  it('ends (no tracking) when the key is revoked', async () => {
    const { session, server, tokens, ended } = setup({ cache: cachedOrg() });
    storeSignedIn(tokens);
    server.on('GET /client/config', () => apiError(401, 'client_key_revoked'));
    session.start();
    expect(session.state.phase).toBe('signed_in');
    await flush();
    expect(ended).toEqual(['key_refused']);
    expect(tokens.session).toBeNull();
    expect(session.state).toMatchObject({ phase: 'not_set_up', code: 'client_key_revoked' });
  });

  it('ends when the server refuses the refresh token', async () => {
    const { session, server, tokens, ended } = setup({ cache: cachedOrg() });
    storeSignedIn(tokens);
    server.on('GET /client/config', () => ({ status: 200, body: CONFIG_REPLY }));
    server.on('POST /me/consent', () => apiError(401, 'token_expired'));
    server.on('POST /auth/refresh', () => apiError(401, 'unauthorized'));
    session.start();
    await flush();
    const r = await session.acceptConsent(4);
    expect(r.ok).toBe(false);
    expect(ended).toEqual(['refresh_refused']);
    expect(session.state.phase).toBe('signed_out');
  });

  it('keeps refreshed tokens', async () => {
    const { session, server, tokens } = setup({ cache: cachedOrg() });
    storeSignedIn(tokens);
    tokens.save({ ...tokens.session!, tokens: { ...tokens.session!.tokens, accessExpiresAt: NOW - 1 } });
    server.on('GET /client/config', () => ({ status: 200, body: CONFIG_REPLY }));
    server.on('POST /auth/refresh', () => ({ status: 200, body: authReply(2, NOW, 4) }));
    server.on('POST /me/consent', () => ({ status: 204 }));
    session.start();
    await flush();
    await session.acceptConsent(4);
    expect(tokens.session?.tokens.refreshToken).toBe('refresh-2');
    expect(new TokenStore(dir, plainCipher).load()?.tokens.refreshToken).toBe('refresh-2');
  });
});

describe('ServerSession: the last upload before a sign-out (Client-Session 2)', () => {
  async function signedIn() {
    const ctx = setup({ cache: cachedOrg() });
    storeSignedIn(ctx.tokens);
    ctx.server.on('GET /client/config', () => ({ status: 200, body: CONFIG_REPLY }));
    ctx.session.start();
    await flush();
    return ctx;
  }
  const ingestReply = { status: 200, body: { accepted: [], duplicate: [], rejected: [] } };

  it('removes the stored sign-in first, uploads with that user\'s token, then logs out', async () => {
    const { session, server, tokens } = await signedIn();
    const order: string[] = [];
    server.on('POST /ingest', (c) => {
      order.push(`ingest ${c.headers.authorization} stored=${tokens.session ? 'yes' : 'no'} phase=${session.state.phase}`);
      return ingestReply;
    });
    server.on('POST /auth/logout', () => {
      order.push('logout');
      return { status: 204 };
    });
    await session.logout('signed_out', (uid) => session.api.ingest({ deviceId: 'dev-1', items: [] }, { tokens: session.tokensFor(uid) }));
    expect(order).toEqual(['ingest Bearer access-1 stored=no phase=signed_out', 'logout']);
    expect(new TokenStore(dir, plainCipher).load()).toBeNull();
    expect(session.tokensFor('u_1').get()).toBeNull(); // forgotten once the sign-out is done
  });

  it('still logs out when the upload fails', async () => {
    const { session, server } = await signedIn();
    server.on('POST /auth/logout', () => ({ status: 204 }));
    await session.logout('timeout', async () => {
      throw new Error('offline');
    });
    expect(server.callsTo('POST /auth/logout')[0].body).toEqual({ refreshToken: 'refresh-1', reason: 'timeout' });
  });

  it('keeps a pair refreshed during the last upload in memory only, and logs out with it', async () => {
    const { session, server } = await signedIn();
    server.on('POST /ingest', (c) => (c.headers.authorization === 'Bearer access-1' ? apiError(401, 'token_expired') : ingestReply));
    server.on('POST /auth/refresh', () => ({ status: 200, body: authReply(2, NOW) }));
    server.on('POST /auth/logout', () => ({ status: 204 }));
    await session.logout('signed_out', (uid) => session.api.ingest({ deviceId: 'dev-1', items: [] }, { tokens: session.tokensFor(uid) }));
    expect(server.callsTo('POST /ingest').map((c) => c.headers.authorization)).toEqual(['Bearer access-1', 'Bearer access-2']);
    expect(server.callsTo('POST /auth/logout')[0].body).toEqual({ refreshToken: 'refresh-2', reason: 'signed_out' });
    expect(new TokenStore(dir, plainCipher).load()).toBeNull(); // never stored again
    expect(session.state.phase).toBe('signed_out');
  });

  it('never gives one user\'s records another user\'s token, also when someone signs in during the upload', async () => {
    const { session, server } = await signedIn();
    const other = { ...authReply(5, NOW), user: { ...authReply(5, NOW).user, id: 'u_2' } };
    server.on('POST /auth/login', () => ({ status: 200, body: other }));
    server.on('POST /auth/logout', () => ({ status: 204 }));
    let seen: (string | undefined)[] = [];
    await session.logout('signed_out', async (uid) => {
      await session.login('someone', 'pw'); // u_2 signs in while u_1's sign-out runs
      seen = [session.tokensFor(uid).get()?.accessToken, session.tokensFor('u_2').get()?.accessToken, session.tokensFor('u_3').get()?.accessToken];
    });
    expect(seen).toEqual(['access-1', 'access-5', undefined]);
    expect(session.state).toMatchObject({ phase: 'signed_in', user: { id: 'u_2' } });
  });

  it('uses the stored sign-in while signed in', async () => {
    const { session } = await signedIn();
    expect(session.tokensFor('u_1').get()?.accessToken).toBe('access-1');
    expect(session.tokensFor('u_2').get()).toBeNull();
  });
});

describe('ServerSession: settings from the heartbeat (Client-Session 2)', () => {
  async function signedIn() {
    const ctx = setup({ cache: cachedOrg() });
    storeSignedIn(ctx.tokens);
    ctx.server.on('GET /client/config', () => ({ status: 200, body: CONFIG_REPLY })); // settingsVersion 7
    ctx.session.start();
    await flush();
    return ctx;
  }

  it('loads GET /me/settings when the server has a newer version, and publishes and caches it', async () => {
    const { session, server, cache, states } = await signedIn();
    server.on('GET /me/settings', () => ({ status: 200, body: { settings: { idleThresholdSec: 900, syncIntervalSec: 30 }, settingsVersion: 8 } }));
    await session.checkSettingsVersion(8);
    expect(server.callsTo('GET /me/settings')[0].headers.authorization).toBe('Bearer access-1');
    expect(session.settingsVersion).toBe(8);
    expect(session.state).toMatchObject({ phase: 'signed_in', settings: { idleThresholdSec: 900, syncIntervalSec: 30 } });
    expect(states.at(-1)).toMatchObject({ settings: { idleThresholdSec: 900 } });
    expect(cache.value).toMatchObject({ settingsVersion: 8, settings: { idleThresholdSec: 900 } });
  });

  it('does nothing when the version is not newer', async () => {
    const { session, server } = await signedIn();
    await session.checkSettingsVersion(7);
    await session.checkSettingsVersion(3);
    expect(server.callsTo('GET /me/settings')).toHaveLength(0);
  });

  it('asks once for several heartbeats in a row, and tries again later after a failure', async () => {
    const { session, server } = await signedIn();
    server.on('GET /me/settings', () => apiError(503, 'server_error'));
    await Promise.all([session.checkSettingsVersion(9), session.checkSettingsVersion(9)]);
    expect(server.callsTo('GET /me/settings')).toHaveLength(1);
    expect(session.settingsVersion).toBe(7);
    server.on('GET /me/settings', () => ({ status: 200, body: { settings: {}, settingsVersion: 9 } }));
    await session.checkSettingsVersion(9);
    expect(session.settingsVersion).toBe(9);
  });

  it('gives the server address for the connectivity probe', async () => {
    const { session } = await signedIn();
    expect(session.baseUrl).toBe(BASE);
  });
});
