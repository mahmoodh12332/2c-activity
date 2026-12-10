/** Timer and clock functions, injectable so tests can use a fake clock. */
export interface SamplerDeps {
  /** Whole seconds since the last keyboard/mouse input (Electron powerMonitor.getSystemIdleTime). */
  getIdleSeconds: () => number;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
  now: () => number;
}

export const SAMPLE_EVERY_MS = 1000;

/**
 * Activity level (Q4: active seconds per minute). Once a second, asks Windows how long
 * ago the last keyboard or mouse input was; under one second means "this second was
 * active". There is no keyboard hook: nothing about which keys or where the mouse went
 * is ever seen, only that input happened.
 */
export class ActivitySampler {
  private handle: unknown = null;

  constructor(
    private readonly onActiveSecond: (at: number) => void,
    private readonly deps: SamplerDeps,
  ) {}

  start(): void {
    if (this.handle !== null) return;
    this.handle = this.deps.setInterval(() => this.sample(), SAMPLE_EVERY_MS);
  }

  stop(): void {
    if (this.handle !== null) this.deps.clearInterval(this.handle);
    this.handle = null;
  }

  sample(): void {
    let idle: number;
    try {
      idle = this.deps.getIdleSeconds();
    } catch {
      return;
    }
    if (idle < 1) this.onActiveSecond(this.deps.now());
  }
}
