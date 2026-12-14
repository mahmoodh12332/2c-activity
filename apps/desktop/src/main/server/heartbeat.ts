import type { LiveStatus, TrackerState, UserStatus } from '@shared';
import type { HeartbeatRequest, HeartbeatResponse } from '../../common/contract';
import { ApiError, type CallOptions } from './apiClient';

/** Contract: every 60 s while signed in, and on every state change. */
export const HEARTBEAT_EVERY_MS = 60_000;
/** State changes come in bursts (pause = close records + new state): send once they settle. */
export const STATE_CHANGE_DELAY_MS = 1_000;

export interface HeartbeatDeps {
  send: (body: HeartbeatRequest, opts: CallOptions) => Promise<HeartbeatResponse>;
  /** The tracker's live status (state, what is in front, pause reason, session start). */
  status: () => LiveStatus;
  device: { id: string; name: string };
  appVersion: string;
  timeZone: () => string;
  /** The server's settings version, from every answer (newer → `GET /me/settings`). */
  onSettingsVersion: (version: number) => void;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (h: unknown) => void;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (h: unknown) => void;
}

/** The tracker's state as the server's `UserStatus` (not tracking = offline). */
export function userStatus(state: TrackerState): UserStatus {
  return state === 'stopped' ? 'offline' : state;
}

/**
 * `POST /me/heartbeat` (Client-Session 2): the admin panel's live status. Sent every
 * 60 s while signed in and shortly after each change of tracking state or pause
 * reason; the last one at sign-out says "offline". Failures are logged once per streak
 * and simply wait for the next beat.
 */
export class Heartbeat {
  private interval: unknown = null;
  private pending: unknown = null;
  private inFlight = false;
  private again = false;
  private failing = false;

  constructor(private readonly deps: HeartbeatDeps) {}

  get running(): boolean {
    return this.interval !== null;
  }

  /** Signed in: send now and every 60 s. */
  start(): void {
    if (this.interval !== null) return;
    const every = this.deps.setInterval ?? ((fn: () => void, ms: number) => setInterval(fn, ms));
    this.interval = every(() => void this.beat(), HEARTBEAT_EVERY_MS);
    void this.beat();
  }

  stop(): void {
    if (this.interval !== null) (this.deps.clearInterval ?? ((h: unknown) => clearInterval(h as NodeJS.Timeout)))(this.interval);
    this.interval = null;
    this.clearPending();
    this.again = false;
  }

  /** The tracking state or pause reason changed. */
  stateChanged(): void {
    if (this.interval === null) return;
    this.clearPending();
    const later = this.deps.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
    this.pending = later(() => {
      this.pending = null;
      void this.beat();
    }, STATE_CHANGE_DELAY_MS);
  }

  /** The last beat of a sign-out, with the tokens of the user signing out. */
  async sendOffline(opts: CallOptions): Promise<void> {
    try {
      await this.deps.send(this.body('offline'), opts);
    } catch (err) {
      console.warn(`[heartbeat] offline status not sent (${err instanceof ApiError ? err.code : String(err)})`);
    }
  }

  body(forced?: UserStatus): HeartbeatRequest {
    const s = this.deps.status();
    const status = forced ?? userStatus(s.state);
    const offline = status === 'offline';
    return {
      deviceId: this.deps.device.id,
      deviceName: this.deps.device.name,
      appVersion: this.deps.appVersion,
      timeZone: this.deps.timeZone(),
      status,
      currentActivity: offline ? null : s.current,
      pauseReason: status === 'paused' ? s.pauseReason : null,
      sessionStartedAt: offline ? null : s.sessionStartedAt,
    };
  }

  private async beat(): Promise<void> {
    if (this.interval === null) return;
    if (this.inFlight) {
      this.again = true; // the newest state goes right after the call in flight
      return;
    }
    this.inFlight = true;
    try {
      const res = await this.deps.send(this.body(), {});
      if (this.failing) console.info('[heartbeat] sent again');
      this.failing = false;
      const version = Number(res?.settingsVersion);
      if (Number.isFinite(version)) this.deps.onSettingsVersion(version);
    } catch (err) {
      if (!this.failing) console.warn(`[heartbeat] not sent (${err instanceof ApiError ? err.code : String(err)}); trying again with the next one`);
      this.failing = true;
    } finally {
      this.inFlight = false;
    }
    if (this.again) {
      this.again = false;
      void this.beat();
    }
  }

  private clearPending(): void {
    if (this.pending === null) return;
    (this.deps.clearTimeout ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout)))(this.pending);
    this.pending = null;
  }
}
