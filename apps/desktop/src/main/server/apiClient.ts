import type { SessionEndReason } from '@shared';
import type {
  ApiErrorBody,
  AuthResponse,
  ClientConfigResponse,
  ConsentRequest,
  EodListResponse,
  EodPutRequest,
  EodResponse,
  HeartbeatRequest,
  HeartbeatResponse,
  IngestRequest,
  IngestResponse,
  LoginRequest,
  LogoutRequest,
  MyDayResponse,
  MySettingsResponse,
  RefreshRequest,
} from '../../common/contract';
import type { ClientConfig } from './clientConfig';

/**
 * A failed API call. `code` is the contract's error code (`invalid_credentials`,
 * `token_expired`…), or `network_error` / `timeout` when the server was not reached.
 * `message` comes from the server and is for logs only, never shown raw.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** From the `Retry-After` header of a 429. */
    readonly retryAfterSec: number | null = null,
    /** `error.details` of the body (validation details; the latest EOD of a `version_conflict`). */
    readonly details: unknown = undefined,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** The server could not be reached at all (offline, DNS, timeout, connection refused). */
  get unreachable(): boolean {
    return this.status === 0;
  }
}

export interface TokenPair {
  accessToken: string;
  accessExpiresAt: number;
  refreshToken: string;
  refreshExpiresAt: number;
}

/**
 * Where a signed-in call takes its tokens, and where a refreshed pair goes. The default
 * is the stored sign-in; uploads name the user whose records they carry (Client-Session 2),
 * so a refresh or retry never sends one employee's records with another's token.
 */
export interface TokenSource {
  get(): TokenPair | null;
  /** A refresh gave a new pair (the old refresh token no longer works). */
  refreshed(auth: AuthResponse): void;
  /** The server refused the refresh token. */
  refused(): void;
}

export interface ApiClientDeps {
  fetch: typeof fetch;
  /** The install config in use (client key and base URL). */
  config: () => ClientConfig | null;
  appVersion: string;
  /** The stored token pair of the signed-in employee. */
  getTokens: () => TokenPair | null;
  /** A refresh gave a new pair (the old refresh token no longer works). */
  onRefreshed: (auth: AuthResponse) => void;
  /** The server refused the refresh token: the employee's server session is over. */
  onSessionRefused: () => void;
  now?: () => number;
  timeoutMs?: number;
}

/** Refresh this long before the access token runs out, so a request never goes out with a dead token. */
export const REFRESH_EARLY_MS = 30_000;
const DEFAULT_TIMEOUT_MS = 15_000;

interface RequestOptions {
  body?: unknown;
  /** Send `Authorization: Bearer` (and refresh when needed). */
  auth?: boolean;
  /** Use this config instead of the saved one (checking a key typed on the first-start screen). */
  config?: ClientConfig;
  /** Tokens for a signed-in call (default: the stored sign-in). */
  tokens?: TokenSource;
  /** Give up after this long (default 15 s); the last upload before a sign-out is shorter. */
  timeoutMs?: number;
}

/** Options of the signed-in calls made in the background (upload, heartbeat). */
export type CallOptions = Pick<RequestOptions, 'tokens' | 'timeoutMs'>;

/**
 * The desktop's only way to the server (main process). Every request carries
 * `X-Client-Key` and `X-App-Version`; signed-in requests also carry the access token.
 * An expired access token is refreshed once and the request retried (contract:
 * `token_expired`). Tokens, passwords and the client key are never logged.
 */
export class ApiClient {
  /** Refresh calls in flight, by refresh token: callers using the same pair share one call. */
  private refreshing = new Map<string, Promise<AuthResponse>>();
  private readonly now: () => number;
  /** The stored sign-in. */
  private readonly stored: TokenSource;

  constructor(private readonly deps: ApiClientDeps) {
    this.now = deps.now ?? Date.now;
    this.stored = { get: deps.getTokens, refreshed: deps.onRefreshed, refused: deps.onSessionRefused };
  }

  getClientConfig(config?: ClientConfig): Promise<ClientConfigResponse> {
    return this.request('GET', '/client/config', { config });
  }

  login(body: LoginRequest): Promise<AuthResponse> {
    return this.request('POST', '/auth/login', { body });
  }

  acceptConsent(body: ConsentRequest): Promise<void> {
    return this.request('POST', '/me/consent', { body, auth: true });
  }

  /** Upload up to 500 queued records (contract section 3). */
  ingest(body: IngestRequest, opts: CallOptions = {}): Promise<IngestResponse> {
    return this.request('POST', '/ingest', { ...opts, body, auth: true });
  }

  heartbeat(body: HeartbeatRequest, opts: CallOptions = {}): Promise<HeartbeatResponse> {
    return this.request('POST', '/me/heartbeat', { ...opts, body, auth: true });
  }

  getMySettings(): Promise<MySettingsResponse> {
    return this.request('GET', '/me/settings', { auth: true });
  }

  /** The employee's own day as the server has it (contract section 4). */
  getMyDay(day: string): Promise<MyDayResponse> {
    return this.request('GET', `/me/days/${encodeURIComponent(day)}`, { auth: true });
  }

  /** EOD status of each day from `from` to `to` (max 31 days). */
  listEod(from: string, to: string): Promise<EodListResponse> {
    return this.request('GET', `/me/eod?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { auth: true });
  }

  /** The latest version of a day's EOD; `not_found` when there is none. */
  getEod(day: string, opts: CallOptions = {}): Promise<EodResponse> {
    return this.request('GET', `/me/eod/${encodeURIComponent(day)}`, { ...opts, auth: true });
  }

  /** Save a new version (`eod_locked`, `version_conflict`, `validation_failed`). */
  putEod(day: string, body: EodPutRequest): Promise<EodResponse> {
    return this.request('PUT', `/me/eod/${encodeURIComponent(day)}`, { body, auth: true });
  }

  /**
   * End the server session of a pair that is no longer stored (sign-out clears the
   * stored tokens first, so a crash during the call cannot leave the employee signed in).
   */
  async logout(tokens: TokenPair, reason: SessionEndReason): Promise<void> {
    const send = (t: TokenPair) =>
      this.send<void>('POST', '/auth/logout', { body: { refreshToken: t.refreshToken, reason } satisfies LogoutRequest }, t.accessToken);
    try {
      await send(tokens);
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== 'token_expired') throw err;
      const fresh = await this.send<AuthResponse>('POST', '/auth/refresh', { body: { refreshToken: tokens.refreshToken } satisfies RefreshRequest });
      await send(fresh);
    }
  }

  /**
   * New token pair from the source's refresh token (default: the stored sign-in).
   * Concurrent callers with the same pair share one call; the source hears about the
   * result once (a caller whose source already moved on does not apply it again).
   */
  async refresh(source: TokenSource = this.stored): Promise<AuthResponse> {
    const tokens = source.get();
    if (!tokens) throw new ApiError(401, 'unauthorized', 'Not signed in');
    const key = tokens.refreshToken;
    let call = this.refreshing.get(key);
    if (!call) {
      call = this.send<AuthResponse>('POST', '/auth/refresh', { body: { refreshToken: key } satisfies RefreshRequest }).finally(() => this.refreshing.delete(key));
      this.refreshing.set(key, call);
    }
    try {
      const auth = await call;
      if (source.get()?.refreshToken === key) source.refreshed(auth);
      return auth;
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'unauthorized' || err.code === 'forbidden' || err.code === 'user_disabled') && source.get()?.refreshToken === key) {
        console.warn(`[api] refresh refused (${err.code}); the server session is over`);
        source.refused();
      }
      throw err;
    }
  }

  /** A contract call. Signed-in calls refresh an expiring token first, and retry once after `token_expired`. */
  async request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    if (!opts.auth) return this.send<T>(method, path, opts);
    const source = opts.tokens ?? this.stored;
    let tokens = source.get();
    if (!tokens) throw new ApiError(401, 'unauthorized', 'Not signed in');
    if (tokens.accessExpiresAt - this.now() < REFRESH_EARLY_MS) tokens = await this.refresh(source);
    try {
      return await this.send<T>(method, path, opts, tokens.accessToken);
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== 'token_expired') throw err;
      const fresh = await this.refresh(source);
      return this.send<T>(method, path, opts, fresh.accessToken);
    }
  }

  private async send<T>(method: string, path: string, opts: RequestOptions, accessToken?: string): Promise<T> {
    const config = opts.config ?? this.deps.config();
    if (!config) throw new ApiError(0, 'no_client_key', 'No client key on this computer');
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Client-Key': config.clientKey,
      'X-App-Version': this.deps.appVersion,
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    let res: Response;
    try {
      res = await this.deps.fetch(`${config.baseUrl}${path}`, {
        method,
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        signal: controller.signal,
      });
    } catch (err) {
      const aborted = controller.signal.aborted;
      throw new ApiError(0, aborted ? 'timeout' : 'network_error', aborted ? `${method} ${path} timed out` : `${method} ${path}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      clearTimeout(timer);
    }

    if (res.status === 204) return undefined as T;
    const text = await res.text().catch(() => '');
    let json: unknown = undefined;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
    }
    if (res.ok) {
      if (json === undefined && text) throw new ApiError(res.status, 'bad_response', `${method} ${path}: response is not JSON`);
      return json as T;
    }
    const error = (json as Partial<ApiErrorBody> | undefined)?.error;
    const code = typeof error?.code === 'string' && error.code ? error.code : res.status >= 500 ? 'server_error' : `http_${res.status}`;
    const retryAfter = Number(res.headers.get('Retry-After'));
    throw new ApiError(
      res.status,
      code,
      `${method} ${path}: ${res.status} ${code}${error?.message ? ` (${String(error.message).slice(0, 200)})` : ''}`,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
      error?.details,
    );
  }
}
