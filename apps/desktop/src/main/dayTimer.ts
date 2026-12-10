import { localDay, nextMidnight, type TimerSnapshot } from '@shared';

/** What is kept on disk so the timer survives a sign-out or restart on the same day. */
export interface SavedTimer {
  uid: string;
  day: string;
  workedMs: number;
  breakMs: number;
}

export interface TimerStore {
  load(): SavedTimer | null;
  save(t: SavedTimer): void;
}

type Mode = TimerSnapshot['mode'];

/**
 * The desktop work timer (Session 5). Counts time worked (tracking, not idle) and
 * time on a break (paused) for the signed-in user today, on this computer. Starts
 * again from zero at local midnight. Idle time is never counted: when idle starts,
 * the work stretch is cut back to the moment input stopped.
 */
export class DayTimer {
  private uid: string | null = null;
  private day = '';
  private workedMs = 0;
  private breakMs = 0;
  private mode: Mode = null;
  private since: number | null = null;

  constructor(private readonly store?: TimerStore) {}

  /** A user signed in: continue today's totals if this user already worked today on this computer. */
  begin(uid: string, now: number): void {
    const saved = this.store?.load() ?? null;
    const today = localDay(now);
    this.uid = uid;
    this.day = today;
    this.mode = null;
    this.since = null;
    if (saved && saved.uid === uid && saved.day === today) {
      this.workedMs = Math.max(0, saved.workedMs);
      this.breakMs = Math.max(0, saved.breakMs);
    } else {
      this.workedMs = 0;
      this.breakMs = 0;
    }
  }

  /**
   * Switch to `mode` at time `at`. `at` may be in the past (idle is back-dated to the
   * last input); it is never earlier than the start of the running stretch.
   */
  set(mode: Mode, at: number): void {
    if (!this.uid) return;
    this.roll(at);
    if (this.mode && this.since !== null) {
      const end = Math.max(this.since, at);
      this.add(this.mode, end - this.since);
    }
    this.mode = mode;
    this.since = mode ? Math.max(at, this.since ?? at) : null;
    this.persist();
  }

  /** The user signed out: stop counting and keep today's totals on disk. */
  end(at: number): void {
    this.set(null, at);
    this.uid = null;
  }

  snapshot(now: number): TimerSnapshot {
    if (this.uid) this.roll(now);
    return { day: this.day || localDay(now), workedMs: this.workedMs, breakMs: this.breakMs, mode: this.mode, since: this.since };
  }

  private add(mode: NonNullable<Mode>, ms: number): void {
    if (ms <= 0) return;
    if (mode === 'work') this.workedMs += ms;
    else this.breakMs += ms;
  }

  /** A new local day began: drop yesterday's part of the running stretch and start from zero. */
  private roll(now: number): void {
    while (this.day && localDay(now) > this.day) {
      if (this.mode && this.since !== null) this.since = Math.max(this.since, nextMidnight(this.since));
      this.day = this.since !== null ? localDay(this.since) : localDay(now);
      this.workedMs = 0;
      this.breakMs = 0;
      this.persist();
    }
  }

  private persist(): void {
    if (!this.uid || !this.store) return;
    try {
      this.store.save({ uid: this.uid, day: this.day, workedMs: this.workedMs, breakMs: this.breakMs });
    } catch (err) {
      console.warn('[timer] could not save', err);
    }
  }
}
