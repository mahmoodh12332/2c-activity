/** Injectable probe, timers and clock (tests use fakes). */
export interface ConnectivityDeps {
  /** Resolves true when the backend answers (any HTTP response), false otherwise. Must not throw. */
  probe: () => Promise<boolean>;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
  now: () => number;
}

/** How often the connection is checked. */
export const PROBE_EVERY_MS = 15_000;
/** Failed checks in a row before an outage is declared (one failure can be a blip). */
export const FAILURES_FOR_OUTAGE = 2;
/** After the PC wakes up, Wi-Fi needs a moment: don't count failures for this long. */
export const WAKE_GRACE_MS = 45_000;

/**
 * Internet connectivity periods. Checks every 15 s that the backend answers, and
 * reports a change only after two failed checks in a row (the outage is dated from
 * the first failure) or after the first successful check following an outage.
 */
export class ConnectivityMonitor {
  private handle: unknown = null;
  private online = true;
  private failures = 0;
  private firstFailureAt: number | null = null;
  private busy = false;
  private graceUntil = 0;
  /** Bumped on stop(), so a probe still running then is ignored. */
  private generation = 0;

  constructor(
    private readonly onChange: (online: boolean, at: number) => void,
    private readonly deps: ConnectivityDeps,
  ) {}

  get isOnline(): boolean {
    return this.online;
  }

  start(): void {
    if (this.handle !== null) return;
    this.online = true;
    this.failures = 0;
    this.firstFailureAt = null;
    this.handle = this.deps.setInterval(() => void this.check(), PROBE_EVERY_MS);
    void this.check();
  }

  stop(): void {
    if (this.handle !== null) this.deps.clearInterval(this.handle);
    this.handle = null;
    this.generation++;
    this.busy = false;
  }

  /** The PC woke from sleep: give the network time to come back before judging it. */
  onWake(): void {
    this.graceUntil = this.deps.now() + WAKE_GRACE_MS;
    this.failures = 0;
    this.firstFailureAt = null;
  }

  async check(): Promise<void> {
    if (this.busy) return;
    const gen = this.generation;
    const startedAt = this.deps.now();
    if (startedAt < this.graceUntil && this.online) return;
    this.busy = true;
    let ok = false;
    try {
      ok = await this.deps.probe();
    } catch {
      ok = false;
    } finally {
      if (gen === this.generation) this.busy = false;
    }
    if (gen !== this.generation) return;
    if (ok) {
      this.failures = 0;
      this.firstFailureAt = null;
      if (!this.online) {
        this.online = true;
        this.onChange(true, this.deps.now());
      }
      return;
    }
    if (this.deps.now() < this.graceUntil) return;
    if (this.failures === 0) this.firstFailureAt = startedAt;
    this.failures++;
    if (this.online && this.failures >= FAILURES_FOR_OUTAGE) {
      this.online = false;
      this.onChange(false, this.firstFailureAt ?? startedAt);
    }
  }
}
