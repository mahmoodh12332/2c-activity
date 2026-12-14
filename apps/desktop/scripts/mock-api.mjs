#!/usr/bin/env node
/**
 * Local mock of the server API for desktop development (DEV ONLY, never shipped).
 * Follows docs/API_CONTRACT.md (draft 1) for the calls the desktop makes in
 * Client-Session 1; Client-Session 2 adds /ingest, /me/heartbeat and /me/settings.
 *
 *   npm run mock-api -w apps/desktop          # http://127.0.0.1:4010/api/v1
 *   npm run dev:desktop                       # dev builds use that address by default
 *
 * Client keys:  dev-client-key (2C Health) · revoked-client-key (client_key_revoked) ·
 *               anything else is invalid_client_key.
 * Sign-in:      any username with password "password". Special usernames:
 *               disabled → user_disabled · upstream → upstream_unavailable ·
 *               ratelimit → rate_limited (Retry-After 120).
 * Env:          MOCK_API_PORT (4010), MOCK_ACCESS_TTL_SEC (120: short, so refresh is exercised),
 *               MOCK_CONSENT_ACCEPTED (0: the first sign-in shows the consent notice).
 *
 * State is in memory and lost on restart (then the desktop's saved tokens stop
 * working at the next refresh, like a server-side sign-out).
 */
import http from 'node:http';
import { randomUUID } from 'node:crypto';

const PORT = Number(process.env.MOCK_API_PORT || 4010);
const ACCESS_TTL_MS = Number(process.env.MOCK_ACCESS_TTL_SEC || 120) * 1000;
const REFRESH_TTL_MS = 30 * 86_400_000;
const PREFIX = '/api/v1';

const TENANTS = {
  'dev-client-key': { id: 't_2chealth', slug: '2chealth', name: '2C Health', usernameLabel: '2C Health username' },
};
const REVOKED = new Set(['revoked-client-key']);

const settings = {
  idleThresholdSec: 300,
  trackApps: true,
  trackBrowser: true,
  trackCalls: true,
  urlMode: 'full',
  excludedApps: [],
  excludedDomains: [],
  syncIntervalSec: 60,
  retentionDays: 90,
  enforceLaunchAtLogin: false,
  allowQuit: true,
  logoffWarningSec: 60,
  callExemptionMaxMin: 120,
  breakReasons: ['Break', 'Lunch', 'Meeting (offline)', 'Other'],
  trackActivityLevel: true,
};

/** username → user */
const users = new Map();
/** access token → { userId, tenantId, expiresAt } */
const access = new Map();
/** refresh token → { userId, tenantId, expiresAt } */
const refresh = new Map();

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(status === 204 ? undefined : JSON.stringify(body));
}
const fail = (res, status, code, message, headers) => send(res, status, { error: { code, message } }, headers);

function issue(user, tenantId) {
  const now = Date.now();
  const pair = {
    accessToken: `mock-access-${randomUUID()}`,
    accessExpiresAt: now + ACCESS_TTL_MS,
    refreshToken: `mock-refresh-${randomUUID()}`,
    refreshExpiresAt: now + REFRESH_TTL_MS,
  };
  access.set(pair.accessToken, { userId: user.id, tenantId, expiresAt: pair.accessExpiresAt });
  refresh.set(pair.refreshToken, { userId: user.id, tenantId, expiresAt: pair.refreshExpiresAt });
  return { ...pair, user };
}

function userById(id) {
  for (const u of users.values()) if (u.id === id) return u;
  return null;
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 1_000_000) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve(null);
      }
    });
  });
}

/** Signed-in calls: the token must be live and belong to the key's tenant. */
function authed(req, res, tenant) {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  const t = token && access.get(token);
  if (!t) return fail(res, 401, 'unauthorized', 'missing or unknown token'), null;
  if (t.expiresAt < Date.now()) return fail(res, 401, 'token_expired', 'access token expired'), null;
  if (t.tenantId !== tenant.id) return fail(res, 401, 'unauthorized', 'token of another tenant'), null;
  return t;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host}`);
  const path = url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length) : null;
  const route = `${req.method} ${path}`;
  // Never log the key, tokens or passwords: route and outcome only.
  res.on('finish', () => console.log(`${new Date().toISOString()} ${route} → ${res.statusCode} (app ${req.headers['x-app-version'] || '?'})`));
  if (path === null) return fail(res, 404, 'not_found', 'not under /api/v1');

  const key = req.headers['x-client-key'];
  if (REVOKED.has(key)) return fail(res, 401, 'client_key_revoked', 'client key revoked');
  const tenant = TENANTS[key];
  if (!tenant) return fail(res, 401, 'invalid_client_key', 'unknown client key');

  const body = req.method === 'POST' || req.method === 'PUT' ? await readBody(req) : {};
  if (body === null) return fail(res, 400, 'validation_failed', 'body is not JSON');

  switch (route) {
    case 'GET /client/config':
      return send(res, 200, {
        tenant: { id: tenant.id, slug: tenant.slug, name: tenant.name },
        login: { method: 'password', usernameLabel: tenant.usernameLabel },
        settings,
        settingsVersion: 1,
        consentVersion: 4,
        serverTime: Date.now(),
      });

    case 'POST /auth/login': {
      const { username, password, deviceId, deviceName, appVersion, timeZone } = body;
      if (!username || !password || !deviceId || !deviceName || !appVersion || !timeZone) return fail(res, 400, 'validation_failed', 'missing field');
      if (username === 'ratelimit') return fail(res, 429, 'rate_limited', 'slow down', { 'Retry-After': '120' });
      if (username === 'upstream') return fail(res, 502, 'upstream_unavailable', '2C login API not reachable');
      if (password !== 'password') return fail(res, 401, 'invalid_credentials', 'wrong username or password');
      if (username === 'disabled') return fail(res, 403, 'user_disabled', 'user disabled');
      let user = users.get(username);
      if (!user) {
        user = {
          id: `u_${randomUUID().slice(0, 8)}`,
          externalId: `2c-${username}`,
          displayName: username.replace(/(^|[._-])(\w)/g, (_, s, c) => `${s ? ' ' : ''}${c.toUpperCase()}`),
          email: `${username}@example.com`,
          consentVersionAccepted: Number(process.env.MOCK_CONSENT_ACCEPTED || 0),
        };
        users.set(username, user);
      }
      return send(res, 200, issue(user, tenant.id));
    }

    case 'POST /auth/refresh': {
      const r = refresh.get(body.refreshToken);
      if (!r || r.expiresAt < Date.now() || r.tenantId !== tenant.id) return fail(res, 401, 'unauthorized', 'refresh token not valid');
      refresh.delete(body.refreshToken); // rotation: the old one stops working
      const user = userById(r.userId);
      if (!user) return fail(res, 401, 'unauthorized', 'user gone');
      return send(res, 200, issue(user, tenant.id));
    }

    case 'POST /auth/logout': {
      if (!authed(req, res, tenant)) return;
      refresh.delete(body.refreshToken);
      console.log(`  logout reason: ${body.reason}`);
      return send(res, 204);
    }

    case 'POST /me/consent': {
      const t = authed(req, res, tenant);
      if (!t) return;
      if (!Number.isInteger(body.version) || typeof body.acceptedAt !== 'number') return fail(res, 400, 'validation_failed', 'version and acceptedAt required');
      const user = userById(t.userId);
      if (user) user.consentVersionAccepted = Math.max(user.consentVersionAccepted, body.version);
      return send(res, 204);
    }

    default:
      return fail(res, 404, 'not_found', `${route} is not in the mock (yet)`);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Mock API (dev only) on http://127.0.0.1:${PORT}${PREFIX}`);
  console.log('Client key: dev-client-key · password: password');
});
