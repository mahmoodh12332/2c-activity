import { EventEmitter } from 'events';
import { createHash } from 'crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { join } from 'path';
import { mergeSettings, type OrgSettings, type SessionEndReason } from '@shared';
import type { AuthResponse, ClientConfigResponse } from '../../common/contract';
import type { ActionResult, OrgInfo, ServerState, SessionUser } from '../../common/serverState';
import { ApiClient, ApiError, type TokenPair } from './apiClient';
import { cleanBaseUrl, cleanClientKey, type ClientConfig } from './clientConfig';
import { clientKeyErrorMessage, consentErrorMessage, loginErrorMessage } from './messages';
import type { StoredSession, TokenStore } from './tokenStore';

/** The organization as last loaded from `GET /client/config`, kept for offline starts. */
export interface CachedOrg {
  /** Hash of base URL + client key: a cache made with another key is ignored. */
  configHash: string;
  org: OrgInfo;
  settings: OrgSettings;
  settingsVersion: number;
  consentVersion: number;
  savedAt: number;
}

export interface OrgCache {
  load(): CachedOrg | null;
  save(org: CachedOrg): void;
}

/** `org.json` in the app-data folder (organization name and settings; no key, no tokens). */
export function fileOrgCache(dir: string): OrgCache {
  const file = join(dir, 'org.json');
  return {
    load() {
      try {
        return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as CachedOrg) : null;
      } catch {
        return null;
      }
    },
    save(org) {
      try {
        writeFileSync(`${file}.tmp`, JSON.stringify(org));
        renameSync(`${file}.tmp`, file);
      } catch (err) {
        console.warn('[config] could not save the organization settings', err instanceof Error ? err.message : err);
      }
    },
  };
}

export interface ConfigSource {
  load(): ClientConfig | null;
  save(config: ClientConfig): string;
  readonly defaultBaseUrl: string;
}

export interface ServerSessionDeps {
  config: ConfigSource;
  tokens: TokenStore;
  orgCache: OrgCache;
  fetch: typeof fetch;
  appVersion: string;
  device: { id: string; name: string };
  timeZone: () => string;
  now?: () => number;
  /** Retry delay while the server cannot be reached on a first start. */
  retryMs?: number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (h: unknown) => void;
}

/** Why the server ended a signed-in session (main then ends the tracker session). */
export type ServerEndCause = 'refresh_refused' | 'key_refused' | 'other_org';

export function configHash(config: ClientConfig): string {
  return createHash('sha256').update(`${config.baseUrl}\n${config.clientKey}`).digest('hex');
}

function toUser(u: AuthResponse['user']): SessionUser {
  return {
    id: u.id,
    displayName: u.displayName || u.email || 'Employee',
    email: u.email ?? '',
    consentVersionAccepted: Number(u.consentVersionAccepted) || 0,
  };
}

function tokenPair(a: AuthResponse): TokenPair {
  return { accessToken: a.accessToken, accessExpiresAt: a.accessExpiresAt, refreshToken: a.refreshToken, refreshExpiresAt: a.refreshExpiresAt };
}

/**
 * The organization and the employee's server sign-in, in the main process
 * (Client-Session 1):
 *
 * - start: install config → saved sign-in → `GET /client/config` (offline: the last
 *   organization seen; first start offline: "can't reach the server", retried).
 * - unknown or revoked client key → `not_set_up` (no tracking).
 * - sign-in through `POST /auth/login`; tokens kept with DPAPI.
 * - sign-out: the stored tokens are deleted at once, then `POST /auth/logout` with the reason.
 *
 * Emits `state` (ServerState) on every change, and `ended` (ServerEndCause) when the
 * server ends a signed-in session.
 */
export class ServerSession extends EventEmitter {
  readonly api: ApiClient;
  private config: ClientConfig | null = null;
  private org: CachedOrg | null = null;
  private current: ServerState = { phase: 'starting' };
  private retryTimer: unknown = null;
  private readonly now: () => number;

  constructor(private readonly deps: ServerSessionDeps) {
    super();
    this.now = deps.now ?? Date.now;
    this.api = new ApiClient({
      fetch: deps.fetch,
      config: () => this.config,
      appVersion: deps.appVersion,
      now: this.now,
      getTokens: () => deps.tokens.session?.tokens ?? null,
      onRefreshed: (auth) => {
        const s = deps.tokens.session;
        if (!s) return;
        // Keep the consent this computer already sent if the server's copy lags behind.
        const user = toUser(auth.user);
        user.consentVersionAccepted = Math.max(user.consentVersionAccepted, s.user.consentVersionAccepted);
        deps.tokens.save({ ...s, tokens: tokenPair(auth), user });
        this.publish();
      },
      onSessionRefused: () => this.serverEnded('refresh_refused'),
    });
  }

  get state(): ServerState {
    return this.current;
  }

  get signedInUser(): SessionUser | null {
    return this.current.phase === 'signed_in' ? this.current.user : null;
  }

  /** Read the install config and the saved sign-in, then ask the server (in the background). */
  start(): void {
    this.config = this.deps.config.load();
    if (!this.config) {
      console.info('[config] no client key on this computer; asking for it');
      this.setState({ phase: 'needs_key', defaultBaseUrl: this.deps.config.defaultBaseUrl });
      return;
    }
    console.info(`[config] server ${this.config.baseUrl}`);
    const cached = this.deps.orgCache.load();
    this.org = cached && cached.configHash === configHash(this.config) ? cached : null;
    const stored = this.deps.tokens.load();
    if (stored && !this.storedSessionUsable(stored)) this.deps.tokens.clear();
    if (this.org) this.publish();
    void this.loadOrganization();
  }

  /** Ask the server again now (the "Try again" buttons). */
  retry(): void {
    if (!this.config) return;
    void this.loadOrganization();
  }

  /** "Enter a different key" on the not-set-up screen. */
  changeKey(): void {
    if (this.current.phase !== 'not_set_up') return;
    this.setState({ phase: 'needs_key', defaultBaseUrl: this.deps.config.defaultBaseUrl });
  }

  /** The key typed on the first-start screen: checked with the server before it is saved. */
  async saveClientKey(rawKey: string, rawBaseUrl: string): Promise<ActionResult> {
    if (this.current.phase !== 'needs_key' && this.current.phase !== 'not_set_up') return { ok: false, error: 'This computer is already set up.' };
    const clientKey = cleanClientKey(rawKey);
    if (!clientKey) return { ok: false, error: 'Enter the client key exactly as your IT team gave it (no spaces).' };
    const baseUrl = cleanBaseUrl(rawBaseUrl || this.deps.config.defaultBaseUrl);
    if (!baseUrl) return { ok: false, error: 'Enter the server address, starting with https://' };
    const candidate = { clientKey, baseUrl };
    let res: ClientConfigResponse;
    try {
      res = await this.api.getClientConfig(candidate);
    } catch (err) {
      console.warn(`[config] client key not accepted: ${err instanceof ApiError ? err.code : String(err)}`);
      return { ok: false, error: clientKeyErrorMessage(err) };
    }
    try {
      const file = this.deps.config.save(candidate);
      console.info(`[config] client key saved to ${file}`);
    } catch {
      return { ok: false, error: 'The key is correct but could not be saved on this computer. Contact your IT team.' };
    }
    this.config = candidate;
    this.deps.tokens.clear();
    this.applyConfig(res);
    return { ok: true };
  }

  async login(rawUsername: string, password: string): Promise<ActionResult> {
    const username = String(rawUsername ?? '').trim();
    if (!this.config || !this.org) return { ok: false, error: "Can't reach the server. Check your internet connection and try again." };
    if (this.current.phase === 'signed_in') return { ok: true };
    if (!username || !password) return { ok: false, error: 'Enter your username and password.' };
    try {
      const auth = await this.api.login({
        username,
        password,
        deviceId: this.deps.device.id,
        deviceName: this.deps.device.name,
        appVersion: this.deps.appVersion,
        timeZone: this.deps.timeZone(),
      });
      this.deps.tokens.save({ tokens: tokenPair(auth), user: toUser(auth.user), baseUrl: this.config.baseUrl, tenantId: this.org.org.id });
      console.info(`[auth] signed in (user ${auth.user.id})`);
      this.publish();
      return { ok: true };
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'unknown';
      console.warn(`[auth] sign-in failed: ${code}`);
      if (code === 'invalid_client_key' || code === 'client_key_revoked') this.keyRefused(code);
      return { ok: false, error: loginErrorMessage(err, this.org?.org.name ?? '') };
    }
  }

  async acceptConsent(version: number): Promise<ActionResult> {
    const s = this.deps.tokens.session;
    if (!s) return { ok: false, error: 'You are signed out. Sign in again.' };
    try {
      await this.api.acceptConsent({ version, acceptedAt: this.now() });
    } catch (err) {
      console.warn(`[auth] consent not saved: ${err instanceof ApiError ? err.code : String(err)}`);
      return { ok: false, error: consentErrorMessage(err) };
    }
    const latest = this.deps.tokens.session;
    if (!latest) return { ok: false, error: 'You are signed out. Sign in again.' };
    this.deps.tokens.save({ ...latest, user: { ...latest.user, consentVersionAccepted: Math.max(version, latest.user.consentVersionAccepted) } });
    this.publish();
    return { ok: true };
  }

  /**
   * Every sign-out. The stored tokens are deleted first, synchronously, so the employee
   * is signed out on this computer even if the app is closed or the PC sleeps during
   * the call; `POST /auth/logout` then ends the server session (best effort: offline,
   * the refresh token simply expires on the server).
   */
  logout(reason: SessionEndReason): Promise<void> {
    const session = this.deps.tokens.session;
    this.deps.tokens.clear();
    this.publish();
    if (!session || !this.config) return Promise.resolve();
    return this.api.logout(session.tokens, reason).then(
      () => console.info(`[auth] signed out on the server (${reason})`),
      (err) => console.warn(`[auth] server sign-out not confirmed (${err instanceof ApiError ? err.code : String(err)}); the local sign-in was removed`),
    );
  }

  private storedSessionUsable(s: StoredSession): boolean {
    if (!this.config || s.baseUrl !== this.config.baseUrl) return false;
    if (this.org && s.tenantId !== this.org.org.id) return false;
    return s.tokens.refreshExpiresAt > this.now();
  }

  private async loadOrganization(): Promise<void> {
    const config = this.config;
    if (!config) return;
    this.clearRetry();
    try {
      const res = await this.api.getClientConfig();
      if (this.config !== config) return; // the key changed meanwhile
      this.applyConfig(res);
    } catch (err) {
      if (this.config !== config) return;
      const code = err instanceof ApiError ? err.code : 'unknown';
      if (code === 'invalid_client_key' || code === 'client_key_revoked') {
        console.warn(`[config] the server refused this computer's client key (${code})`);
        this.keyRefused(code);
        return;
      }
      console.warn(`[config] could not load the organization (${code})${this.org ? '; using the last one seen' : ''}`);
      if (!this.org) {
        this.setState({ phase: 'unreachable', message: "Can't reach the server. Check your internet connection; the app keeps trying." });
        this.scheduleRetry();
      }
    }
  }

  private applyConfig(res: ClientConfigResponse): void {
    if (!this.config) return;
    const org: CachedOrg = {
      configHash: configHash(this.config),
      org: {
        id: res.tenant.id,
        slug: res.tenant.slug,
        name: res.tenant.name,
        usernameLabel: res.login?.usernameLabel || 'Username',
      },
      settings: mergeSettings(res.settings),
      settingsVersion: Number(res.settingsVersion) || 0,
      consentVersion: Number(res.consentVersion) || 0,
      savedAt: this.now(),
    };
    const stored = this.deps.tokens.session;
    if (stored && stored.tenantId !== org.org.id) {
      // Same key, different organization (should not happen): the old sign-in is not valid here.
      this.serverEnded('other_org');
    }
    this.org = org;
    this.deps.orgCache.save(org);
    console.info(`[config] organization ${org.org.slug}, settings version ${org.settingsVersion}`);
    this.publish();
  }

  private keyRefused(code: 'invalid_client_key' | 'client_key_revoked'): void {
    this.clearRetry();
    if (this.deps.tokens.session) this.serverEnded('key_refused');
    this.org = null;
    this.setState({ phase: 'not_set_up', code, defaultBaseUrl: this.config?.baseUrl ?? this.deps.config.defaultBaseUrl });
  }

  /** The server ended a signed-in session: forget the tokens and tell main to stop tracking. */
  private serverEnded(cause: ServerEndCause): void {
    if (!this.deps.tokens.session) return;
    console.warn(`[auth] server session ended (${cause})`);
    this.deps.tokens.clear();
    this.emit('ended', cause);
    this.publish();
  }

  /** Recompute signed_in / signed_out from the organization and the stored session. */
  private publish(): void {
    if (!this.org) return;
    const s = this.deps.tokens.session;
    const base = { org: this.org.org, settings: this.org.settings };
    this.setState(s ? { phase: 'signed_in', ...base, user: s.user } : { phase: 'signed_out', ...base });
  }

  private setState(next: ServerState): void {
    this.current = next;
    this.emit('state', next);
  }

  private scheduleRetry(): void {
    const set = this.deps.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
    this.retryTimer = set(() => {
      this.retryTimer = null;
      void this.loadOrganization();
    }, this.deps.retryMs ?? 30_000);
  }

  private clearRetry(): void {
    if (this.retryTimer === null) return;
    (this.deps.clearTimeout ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout)))(this.retryTimer);
    this.retryTimer = null;
  }
}
