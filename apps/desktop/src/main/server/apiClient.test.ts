import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError, REFRESH_EARLY_MS, type TokenPair } from './apiClient';
import { apiError, authReply, CONFIG_REPLY, fakeServer } from './testServer';
import type { AuthResponse } from '../../common/contract';

const NOW = 1_797_200_000_000;
const config = { clientKey: 'ck_test_12345678', baseUrl: 'https://api.test/api/v1' };

function setup(tokens: TokenPair | null = null) {
  const server = fakeServer();
  const state = { tokens, refused: 0, refreshed: [] as AuthResponse[] };
  const api = new ApiClient({
    fetch: server.fetch,
    config: () => config,
    appVersion: '0.3.0',
    now: () => NOW,
    getTokens: () => state.tokens,
    onRefreshed: (a) => {
      state.refreshed.push(a);
      state.tokens = { accessToken: a.accessToken, accessExpiresAt: a.accessExpiresAt, refreshToken: a.refreshToken, refreshExpiresAt: a.refreshExpiresAt };
    },
    onSessionRefused: () => {
      state.refused++;
      state.tokens = null;
    },
  });
  return { server, api, state };
}

const pair = (n: number, accessExpiresAt = NOW + 600_000): TokenPair => ({
  accessToken: `access-${n}`,
  accessExpiresAt,
  refreshToken: `refresh-${n}`,
  refreshExpiresAt: NOW + 86_400_000,
});

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('ApiClient', () => {
  it('sends X-Client-Key and X-App-Version on every request, and no token before sign-in', async () => {
    const { server, api } = setup();
    server.on('GET /client/config', () => ({ status: 200, body: CONFIG_REPLY }));
    const res = await api.getClientConfig();
    expect(res.tenant.slug).toBe('2chealth');
    const [call] = server.calls;
    expect(call.url).toBe('https://api.test/api/v1/client/config');
    expect(call.headers['x-client-key']).toBe('ck_test_12345678');
    expect(call.headers['x-app-version']).toBe('0.3.0');
    expect(call.headers.authorization).toBeUndefined();
  });

  it('checks a typed key with that key, not the saved one', async () => {
    const { server, api } = setup();
    server.on('GET /client/config', () => ({ status: 200, body: CONFIG_REPLY }));
    await api.getClientConfig({ clientKey: 'ck_typed_123456', baseUrl: 'https://api.test/api/v1' });
    expect(server.calls[0].headers['x-client-key']).toBe('ck_typed_123456');
  });

  it('sends the access token on signed-in calls', async () => {
    const { server, api } = setup(pair(1));
    server.on('POST /me/consent', () => ({ status: 204 }));
    await api.acceptConsent({ version: 4, acceptedAt: NOW });
    const [call] = server.calls;
    expect(call.headers.authorization).toBe('Bearer access-1');
    expect(call.headers['x-client-key']).toBe('ck_test_12345678');
    expect(call.body).toEqual({ version: 4, acceptedAt: NOW });
  });

  it('turns the error body into an ApiError with the contract code', async () => {
    const { server, api } = setup();
    server.on('POST /auth/login', () => apiError(401, 'invalid_credentials'));
    const err = await api.login({ username: 'jdoe', password: 'pw', deviceId: 'd', deviceName: 'PC', appVersion: '0.3.0', timeZone: 'UTC' }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(401);
    expect(err.code).toBe('invalid_credentials');
    expect(err.unreachable).toBe(false);
  });

  it('reads Retry-After on rate_limited', async () => {
    const { server, api } = setup();
    server.on('POST /auth/login', () => apiError(429, 'rate_limited', { 'Retry-After': '120' }));
    const err = await api.login({ username: 'a', password: 'b', deviceId: 'd', deviceName: 'PC', appVersion: '0.3.0', timeZone: 'UTC' }).catch((e) => e);
    expect(err.code).toBe('rate_limited');
    expect(err.retryAfterSec).toBe(120);
  });

  it('gives server_error for a 5xx without a JSON body, and network_error when offline', async () => {
    const { server, api } = setup();
    server.on('GET /client/config', () => ({ status: 502, body: 'oops' }));
    expect((await api.getClientConfig().catch((e) => e)).code).toBe('server_error');
    server.setOffline(true);
    const err = await api.getClientConfig().catch((e) => e);
    expect(err.code).toBe('network_error');
    expect(err.unreachable).toBe(true);
  });

  it('never puts the password or tokens in the error message', async () => {
    const { server, api } = setup();
    server.on('POST /auth/login', () => apiError(401, 'invalid_credentials'));
    const err = await api.login({ username: 'jdoe', password: 'S3cret!', deviceId: 'd', deviceName: 'PC', appVersion: '0.3.0', timeZone: 'UTC' }).catch((e) => e);
    expect(String(err.message)).not.toContain('S3cret!');
    expect(String(err.message)).not.toContain('ck_test_12345678');
  });

  it('refreshes once after token_expired and retries the call with the new token', async () => {
    const { server, api, state } = setup(pair(1));
    server.on('POST /me/consent', (c) => (c.headers.authorization === 'Bearer access-1' ? apiError(401, 'token_expired') : { status: 204 }));
    server.on('POST /auth/refresh', (c) => {
      expect(c.body).toEqual({ refreshToken: 'refresh-1' });
      expect(c.headers.authorization).toBeUndefined();
      return { status: 200, body: authReply(2, NOW) };
    });
    await api.acceptConsent({ version: 4, acceptedAt: NOW });
    expect(server.callsTo('POST /auth/refresh')).toHaveLength(1);
    expect(server.callsTo('POST /me/consent').map((c) => c.headers.authorization)).toEqual(['Bearer access-1', 'Bearer access-2']);
    expect(state.tokens?.refreshToken).toBe('refresh-2');
  });

  it('does not retry more than once', async () => {
    const { server, api } = setup(pair(1));
    server.on('POST /me/consent', () => apiError(401, 'token_expired'));
    server.on('POST /auth/refresh', () => ({ status: 200, body: authReply(2, NOW) }));
    const err = await api.acceptConsent({ version: 4, acceptedAt: NOW }).catch((e) => e);
    expect(err.code).toBe('token_expired');
    expect(server.callsTo('POST /me/consent')).toHaveLength(2);
    expect(server.callsTo('POST /auth/refresh')).toHaveLength(1);
  });

  it('refreshes before sending when the access token is about to expire', async () => {
    const { server, api } = setup(pair(1, NOW + REFRESH_EARLY_MS - 1));
    server.on('POST /auth/refresh', () => ({ status: 200, body: authReply(2, NOW) }));
    server.on('POST /me/consent', () => ({ status: 204 }));
    await api.acceptConsent({ version: 4, acceptedAt: NOW });
    expect(server.calls.map((c) => c.path)).toEqual(['/auth/refresh', '/me/consent']);
    expect(server.calls[1].headers.authorization).toBe('Bearer access-2');
  });

  it('shares one refresh between calls made at the same time', async () => {
    const { server, api } = setup(pair(1, NOW - 1));
    server.on('POST /auth/refresh', () => ({ status: 200, body: authReply(2, NOW) }));
    server.on('POST /me/consent', () => ({ status: 204 }));
    await Promise.all([api.acceptConsent({ version: 4, acceptedAt: NOW }), api.acceptConsent({ version: 4, acceptedAt: NOW })]);
    expect(server.callsTo('POST /auth/refresh')).toHaveLength(1);
  });

  it('reports a refused refresh token as the end of the server session', async () => {
    const { server, api, state } = setup(pair(1));
    server.on('POST /me/consent', () => apiError(401, 'token_expired'));
    server.on('POST /auth/refresh', () => apiError(401, 'unauthorized'));
    const err = await api.acceptConsent({ version: 4, acceptedAt: NOW }).catch((e) => e);
    expect(err.code).toBe('unauthorized');
    expect(state.refused).toBe(1);
  });

  it('keeps the session when the refresh fails only because the server is unreachable', async () => {
    const { server, api, state } = setup(pair(1, NOW - 1));
    server.setOffline(true);
    const err = await api.acceptConsent({ version: 4, acceptedAt: NOW }).catch((e) => e);
    expect(err.unreachable).toBe(true);
    expect(state.refused).toBe(0);
    expect(state.tokens?.refreshToken).toBe('refresh-1');
  });

  it('refuses signed-in calls without tokens', async () => {
    const { server, api } = setup(null);
    const err = await api.acceptConsent({ version: 4, acceptedAt: NOW }).catch((e) => e);
    expect(err.code).toBe('unauthorized');
    expect(server.calls).toHaveLength(0);
  });

  it('logs out with the given pair and the reason, refreshing that pair if its access token expired', async () => {
    const { server, api, state } = setup(null);
    server.on('POST /auth/logout', (c) => (c.headers.authorization === 'Bearer access-1' ? apiError(401, 'token_expired') : { status: 204 }));
    server.on('POST /auth/refresh', () => ({ status: 200, body: authReply(2, NOW) }));
    await api.logout(pair(1), 'timeout');
    const logouts = server.callsTo('POST /auth/logout');
    expect(logouts.map((c) => c.body)).toEqual([
      { refreshToken: 'refresh-1', reason: 'timeout' },
      { refreshToken: 'refresh-2', reason: 'timeout' },
    ]);
    expect(logouts[1].headers.authorization).toBe('Bearer access-2');
    // The pair was not stored again: the sign-out stays a sign-out.
    expect(state.refreshed).toHaveLength(0);
    expect(state.tokens).toBeNull();
  });
});

describe('ApiClient: upload calls (Client-Session 2)', () => {
  const ingestBody = { deviceId: 'dev-1', items: [{ id: 'r1', collection: 'app_events' as const, data: {} as never }] };

  it('sends POST /ingest, POST /me/heartbeat and GET /me/settings with the stored token', async () => {
    const { server, api } = setup(pair(1));
    server.on('POST /ingest', () => ({ status: 200, body: { accepted: ['r1'], duplicate: [], rejected: [] } }));
    server.on('POST /me/heartbeat', () => ({ status: 200, body: { settingsVersion: 3, serverTime: NOW } }));
    server.on('GET /me/settings', () => ({ status: 200, body: { settings: {}, settingsVersion: 3 } }));
    expect((await api.ingest(ingestBody)).accepted).toEqual(['r1']);
    expect((await api.heartbeat({ deviceId: 'd', deviceName: 'n', appVersion: 'v', timeZone: 'z', status: 'active', currentActivity: null, pauseReason: null, sessionStartedAt: null })).settingsVersion).toBe(3);
    expect((await api.getMySettings()).settingsVersion).toBe(3);
    expect(server.calls.map((c) => [`${c.method} ${c.path}`, c.headers.authorization])).toEqual([
      ['POST /ingest', 'Bearer access-1'],
      ['POST /me/heartbeat', 'Bearer access-1'],
      ['GET /me/settings', 'Bearer access-1'],
    ]);
    expect(server.calls[0].body).toEqual(ingestBody);
  });

  it('uses a given token source, and gives a refreshed pair to that source only', async () => {
    const { server, api, state } = setup(pair(1));
    const other = { pair: pair(7), refreshed: [] as AuthResponse[], refused: 0 };
    const source = {
      get: () => other.pair,
      refreshed: (a: AuthResponse) => {
        other.refreshed.push(a);
        other.pair = { accessToken: a.accessToken, accessExpiresAt: a.accessExpiresAt, refreshToken: a.refreshToken, refreshExpiresAt: a.refreshExpiresAt };
      },
      refused: () => other.refused++,
    };
    server.on('POST /ingest', (c) => (c.headers.authorization === 'Bearer access-7' ? apiError(401, 'token_expired') : { status: 200, body: { accepted: [], duplicate: [], rejected: [] } }));
    server.on('POST /auth/refresh', (c) => ({ status: 200, body: authReply((c.body as { refreshToken: string }).refreshToken === 'refresh-7' ? 8 : 99, NOW) }));
    await api.ingest(ingestBody, { tokens: source });
    expect(server.callsTo('POST /auth/refresh')[0].body).toEqual({ refreshToken: 'refresh-7' });
    expect(server.callsTo('POST /ingest').map((c) => c.headers.authorization)).toEqual(['Bearer access-7', 'Bearer access-8']);
    expect(other.refreshed).toHaveLength(1);
    expect(state.refreshed).toHaveLength(0); // the stored sign-in is untouched
    expect(state.tokens?.accessToken).toBe('access-1');
  });

  it('tells only the given source when its refresh token is refused', async () => {
    const { server, api, state } = setup(pair(1));
    let refused = 0;
    const source = { get: () => pair(7, NOW - 1), refreshed: () => undefined, refused: () => refused++ };
    server.on('POST /auth/refresh', () => apiError(401, 'unauthorized'));
    await expect(api.ingest(ingestBody, { tokens: source })).rejects.toMatchObject({ code: 'unauthorized' });
    expect(refused).toBe(1);
    expect(state.refused).toBe(0);
  });

  it('gives up after the timeout of the call', async () => {
    const { server, api } = setup(pair(1));
    server.on('POST /ingest', () => new Promise(() => undefined));
    vi.useFakeTimers();
    try {
      const call = api.ingest(ingestBody, { timeoutMs: 2000 }).catch((e) => e);
      await vi.advanceTimersByTimeAsync(2000);
      expect(await call).toMatchObject({ code: 'timeout', unreachable: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps error.details on ApiError (the latest EOD of a version_conflict) and encodes the day in EOD paths', async () => {
    const { server, api } = setup(pair(1));
    const latest = { day: '2026-12-14', version: 4, savedAt: NOW, editable: true, content: { tasks: [], roadblocks: '', tomorrowPlan: '', notes: '' } };
    server.on('PUT /me/eod/2026-12-14', () => ({ status: 409, body: { error: { code: 'version_conflict', message: 'stale', details: { latest } } } }));
    const err = await api.putEod('2026-12-14', { baseVersion: 2, content: latest.content }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('version_conflict');
    expect(err.details).toEqual({ latest });
    expect(server.calls[0].headers.authorization).toBe('Bearer access-1');
    server.on('GET /me/eod?from=2026-12-08&to=2026-12-14', () => ({ status: 200, body: { days: [] } }));
    expect(await api.listEod('2026-12-08', '2026-12-14')).toEqual({ days: [] });
  });
});
