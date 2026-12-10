import type { IdleWarning, TrackerState } from '@shared';

/** Why the idle engine ended the session. */
export type IdleLogoffReason = 'timeout' | 'locked' | 'sleep';

export interface IdleSettings {
  idleThresholdSec: number;
  logoffWarningSec: number;
  callExemptionMaxMin: number;
}

/** Clock, timers and readings, injectable so tests can use a fake clock. */
export interface IdleEngineDeps {
  now(): number;
  /** Whole seconds since the last keyboard/mouse input (Electron powerMonitor.getSystemIdleTime). */
  getIdleSeconds(): number;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  settings(): IdleSettings;
  /** Tracker state: no idle rules while paused or stopped. */
  trackerState(): TrackerState;
  /** True while a call is going on (Zoom, RingCentral, or a program using the microphone). */
  hasCall(): boolean;
}

export interface IdleEngineEvents {
  /** Idle starts at `at` (ms): the moment input stopped, or when a call exemption ran out. */
  onIdle(at: number): void;
  /** Back from idle (input, "Still here", or a call started within the cap). */
  onActive(): void;
  /** Latest "seconds since last input", every poll. */
  onInputIdle(sec: number): void;
  /** The "Still here?" warning appears (a value) or goes away (null). */
  onWarning(warning: IdleWarning | null): void;
  /** End the tracker session now. `idleStartAt` is set when the session was idle (that time is discarded). */
  onLogoff(reason: IdleLogoffReason, info: { lastInputAt: number; idleStartAt: number | null }): void;
}

export const IDLE_POLL_MS = 1000;
/** Never warn sooner than this, whatever the setting says. */
export const MIN_THRESHOLD_SEC = 30;

/**
 * The one idle engine (PLAN section 5.1).
 *
 * - After `idleThresholdSec` without keyboard or mouse input, the session goes idle
 *   (back-dated to the last input) and a "Still here?" warning counts down for
 *   `logoffWarningSec`. Any input or "Still here" ends the warning; the idle stretch
 *   stays recorded as idle.
 * - When the countdown reaches zero the session ends ("timeout"): the idle time is
 *   discarded, so the session is cut back to the last input.
 * - A call postpones all of this for up to `callExemptionMaxMin` minutes after the
 *   last input; that time counts as work.
 * - Locking the screen (also what Windows does when another user signs in) and
 *   sleep end the session at once.
 * - Nothing happens while tracking is paused, except lock and sleep.
 */
export class IdleEngine {
  private handle: unknown = null;
  private warning: IdleWarning | null = null;
  /** When "Still here" was pressed: counts as input even if Windows did not see any. */
  private stillHereAt = 0;
  /** Last poll at which a call kept the session out of idle. */
  private lastExemptAt = 0;
  private idleStartAt: number | null = null;

  constructor(
    private readonly deps: IdleEngineDeps,
    private readonly events: IdleEngineEvents,
  ) {}

  get running(): boolean {
    return this.handle !== null;
  }

  get currentWarning(): IdleWarning | null {
    return this.warning;
  }

  start(): void {
    if (this.handle !== null) return;
    this.warning = null;
    this.stillHereAt = 0;
    this.lastExemptAt = 0;
    this.idleStartAt = null;
    this.handle = this.deps.setInterval(() => this.poll(), IDLE_POLL_MS);
  }

  stop(): void {
    if (this.handle !== null) this.deps.clearInterval(this.handle);
    this.handle = null;
    if (this.warning) {
      this.warning = null;
      this.events.onWarning(null);
    }
    this.idleStartAt = null;
  }

  /** "Still here" pressed in the warning window. */
  stillHere(): void {
    if (!this.running) return;
    this.stillHereAt = this.deps.now();
    if (this.warning) this.backToActive();
  }

  onLock(): void {
    this.logoff('locked');
  }

  onSleep(): void {
    this.logoff('sleep');
  }

  poll(): void {
    if (!this.running) return;
    const now = this.deps.now();
    let idleSec: number;
    try {
      idleSec = this.deps.getIdleSeconds();
    } catch {
      return;
    }
    if (this.stillHereAt) idleSec = Math.min(idleSec, Math.max(0, Math.floor((now - this.stillHereAt) / 1000)));
    this.events.onInputIdle(idleSec);

    const state = this.deps.trackerState();
    if (state === 'paused' || state === 'stopped') {
      if (this.warning) {
        this.warning = null;
        this.events.onWarning(null);
      }
      this.idleStartAt = null;
      return;
    }

    const s = this.deps.settings();
    const threshold = Math.max(MIN_THRESHOLD_SEC, s.idleThresholdSec);
    const exempt = this.deps.hasCall() && idleSec < threshold + Math.max(0, s.callExemptionMaxMin) * 60;
    if (exempt) this.lastExemptAt = now;

    if (this.warning) {
      if (idleSec < threshold || exempt) this.backToActive();
      else if (now >= this.warning.endsAt) this.logoff('timeout');
      return;
    }
    if (idleSec < threshold || exempt) return;

    // Threshold reached: idle from the last input (or from when a call stopped covering it).
    const lastInputAt = now - idleSec * 1000;
    this.idleStartAt = Math.min(now, Math.max(lastInputAt, this.lastExemptAt));
    this.warning = { lastInputAt, endsAt: now + Math.max(0, s.logoffWarningSec) * 1000 };
    this.events.onIdle(this.idleStartAt);
    this.events.onWarning(this.warning);
    if (now >= this.warning.endsAt) this.logoff('timeout'); // warning length 0
  }

  private backToActive(): void {
    this.warning = null;
    this.idleStartAt = null;
    this.events.onWarning(null);
    this.events.onActive();
  }

  private logoff(reason: IdleLogoffReason): void {
    if (!this.running) return;
    const now = this.deps.now();
    let idleSec = 0;
    try {
      idleSec = this.deps.getIdleSeconds();
    } catch {
      /* keep 0 */
    }
    const lastInputAt = this.warning?.lastInputAt ?? now - idleSec * 1000;
    const idleStartAt = this.idleStartAt;
    this.stop();
    this.events.onLogoff(reason, { lastInputAt, idleStartAt });
  }
}
