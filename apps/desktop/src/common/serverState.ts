/**
 * What the main process knows about the organization and the signed-in employee,
 * sent to the renderer over IPC (Client-Session 1). Plain JSON only.
 */
import type { OrgSettings } from '@shared';

export interface OrgInfo {
  id: string;
  slug: string;
  name: string;
  /** Label of the username field on the sign-in window, e.g. "2C Health username". */
  usernameLabel: string;
}

/** The signed-in employee (never the tokens: they stay in the main process). */
export interface SessionUser {
  id: string;
  displayName: string;
  email: string;
  consentVersionAccepted: number;
}

export type ServerState =
  /** Reading the install config and asking the server who we are. */
  | { phase: 'starting' }
  /** No client key on this computer: ask for it once (Q28). */
  | { phase: 'needs_key'; defaultBaseUrl: string }
  /** The server refused the client key: no tracking on this computer. */
  | { phase: 'not_set_up'; code: 'invalid_client_key' | 'client_key_revoked'; defaultBaseUrl: string }
  /** First start without a saved organization and the server cannot be reached; retried automatically. */
  | { phase: 'unreachable'; message: string }
  | { phase: 'signed_out'; org: OrgInfo; settings: OrgSettings }
  | { phase: 'signed_in'; org: OrgInfo; settings: OrgSettings; user: SessionUser };

/** Result of a sign-in, client-key or consent action: `error` is a plain sentence for the employee. */
export type ActionResult = { ok: true } | { ok: false; error: string };

/** One row of "My sessions today" in the timer window. */
export interface SessionEventRow {
  id: string;
  type: string;
  detail: string;
  deviceName?: string;
  startedAt: number;
}
