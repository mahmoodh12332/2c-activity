/**
 * Test helper (not shipped): a fake `fetch` that answers contract routes from a table
 * and records every request, so tests can check headers and bodies.
 */
export interface FakeCall {
  method: string;
  path: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

export interface FakeReply {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

export type FakeHandler = (call: FakeCall) => FakeReply | Promise<FakeReply>;

export function apiError(status: number, code: string, headers?: Record<string, string>): FakeReply {
  return { status, body: { error: { code, message: `${code} (test)` } }, headers };
}

export function fakeServer(baseUrl = 'https://api.test/api/v1') {
  const routes = new Map<string, FakeHandler>();
  const calls: FakeCall[] = [];
  let offline = false;

  const fetch = (async (input: string, init: RequestInit = {}) => {
    if (offline) throw new TypeError('fetch failed');
    const url = String(input);
    const path = url.startsWith(baseUrl) ? url.slice(baseUrl.length) : url;
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries((init.headers ?? {}) as Record<string, string>)) headers[k.toLowerCase()] = v;
    const call: FakeCall = { method: init.method ?? 'GET', path, url, headers, body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const handler = routes.get(`${call.method} ${path}`);
    // Like fetch: an aborted request (timeout) rejects, also when the handler never answers.
    const signal = init.signal;
    const aborted = new Promise<never>((_, reject) => {
      if (signal?.aborted) reject(new DOMException('aborted', 'AbortError'));
      signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
    aborted.catch(() => undefined); // an abort after the answer is not an unhandled rejection
    const reply = await Promise.race([handler ? Promise.resolve(handler(call)) : Promise.resolve(apiError(404, 'not_found')), aborted]);
    return new Response(reply.status === 204 ? null : JSON.stringify(reply.body ?? {}), {
      status: reply.status,
      headers: { 'Content-Type': 'application/json', ...(reply.headers ?? {}) },
    });
  }) as unknown as typeof globalThis.fetch;

  return {
    fetch,
    calls,
    on(route: string, handler: FakeHandler) {
      routes.set(route, handler);
    },
    setOffline(v: boolean) {
      offline = v;
    },
    callsTo(route: string): FakeCall[] {
      return calls.filter((c) => `${c.method} ${c.path}` === route);
    },
  };
}

export const CONFIG_REPLY = {
  tenant: { id: 't_2chealth', slug: '2chealth', name: '2C Health' },
  login: { method: 'password', usernameLabel: '2C Health username' },
  settings: { idleThresholdSec: 600, breakReasons: ['Break', 'Lunch'] },
  settingsVersion: 7,
  consentVersion: 4,
  serverTime: 1_797_200_000_000,
};

export function authReply(n: number, now: number, consentVersionAccepted = 4) {
  return {
    accessToken: `access-${n}`,
    accessExpiresAt: now + 15 * 60_000,
    refreshToken: `refresh-${n}`,
    refreshExpiresAt: now + 30 * 86_400_000,
    user: { id: 'u_1', externalId: 'ext-1', displayName: 'Jane Doe', email: 'jane@example.com', consentVersionAccepted },
  };
}
