/**
 * TEMPORARY copy of the request/response shapes of docs/API_CONTRACT.md (draft 1,
 * 14 Dec 2026) that the desktop uses in Client-Session 1.
 *
 * Dev 1 creates the real contract file `packages/shared/src/api.ts` in
 * Server-Session 1; it had not been pushed when Client-Session 1 started. When it
 * lands, import these names from '@shared' instead and delete this file. Do not add
 * anything here that is not in the contract.
 */
import type { OrgSettings, SessionEndReason } from '@shared';

/** `OrgSettings` as the server sends it (without the Firestore-only fields). */
export type ApiOrgSettings = Omit<OrgSettings, 'updatedAt' | 'updatedBy'>;

/** Error body of every failed call. */
export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

/** GET /client/config */
export interface ClientConfigResponse {
  tenant: { id: string; slug: string; name: string };
  login: { method: 'password'; usernameLabel: string };
  settings: ApiOrgSettings;
  settingsVersion: number;
  consentVersion: number;
  serverTime: number;
}

/** POST /auth/login */
export interface LoginRequest {
  username: string;
  password: string;
  deviceId: string;
  deviceName: string;
  appVersion: string;
  timeZone: string;
}

export interface ApiUser {
  id: string;
  externalId: string;
  displayName: string;
  email: string;
  consentVersionAccepted: number;
}

/** POST /auth/login and POST /auth/refresh */
export interface AuthResponse {
  accessToken: string;
  accessExpiresAt: number;
  refreshToken: string;
  refreshExpiresAt: number;
  user: ApiUser;
}

/** POST /auth/refresh */
export interface RefreshRequest {
  refreshToken: string;
}

/** POST /auth/logout → 204 */
export interface LogoutRequest {
  refreshToken: string;
  reason: SessionEndReason;
}

/** POST /me/consent → 204 */
export interface ConsentRequest {
  version: number;
  acceptedAt: number;
}

/** Error codes of the contract that the desktop handles specially. */
export type KnownErrorCode =
  | 'invalid_client_key'
  | 'client_key_revoked'
  | 'token_expired'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'validation_failed'
  | 'rate_limited'
  | 'server_error'
  | 'invalid_credentials'
  | 'user_disabled'
  | 'upstream_unavailable';
