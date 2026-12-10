/**
 * The "Still here?" warning before an automatic sign-out (Session 5).
 *
 * Built like the S6 reminder windows (see loginGuard.ts): one small frameless window
 * on every monitor, always on top, hidden from screen capture and screen sharing,
 * re-asserted every few seconds and kept in step with monitors being plugged in or
 * removed. The window on the monitor under the mouse gets focus once, so "Still here"
 * can be pressed with Enter and screen readers announce it; nothing else is locked.
 *
 * Written against small interfaces so it can be tested without Electron.
 */
import { centreIn, type GuardDisplay, type GuardWindow } from './loginGuard';

export type WarningWindow = Pick<
  GuardWindow,
  'setAlwaysOnTop' | 'setContentProtection' | 'setBounds' | 'isVisible' | 'isMinimized' | 'restore' | 'showInactive' | 'moveTop' | 'focus' | 'destroy' | 'isDestroyed'
>;

export interface WarningGuardDeps {
  getDisplays(): GuardDisplay[];
  cursorDisplayId(): number;
  createWindow(display: GuardDisplay): WarningWindow;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  reassertMs?: number;
}

export const WARNING_SIZE = { width: 460, height: 240 };
export const WARNING_REASSERT_MS = 3000;

export class WarningGuard {
  private on = false;
  private timer: unknown = null;
  private windows = new Map<number, WarningWindow>();

  constructor(private readonly deps: WarningGuardDeps) {}

  get active(): boolean {
    return this.on;
  }

  get displayIds(): number[] {
    return [...this.windows.keys()].sort((a, b) => a - b);
  }

  show(): void {
    if (this.on) return;
    this.on = true;
    this.sync();
    const cursor = this.deps.cursorDisplayId();
    const target = this.windows.get(cursor) ?? this.windows.values().next().value;
    target?.focus();
    this.timer = this.deps.setInterval(() => this.reassert(), this.deps.reassertMs ?? WARNING_REASSERT_MS);
  }

  hide(): void {
    if (!this.on) return;
    this.on = false;
    if (this.timer !== null) this.deps.clearInterval(this.timer);
    this.timer = null;
    for (const w of this.windows.values()) if (!w.isDestroyed()) w.destroy();
    this.windows.clear();
  }

  /** Show and raise every window again, without taking focus. */
  reassert(): void {
    if (!this.on) return;
    this.sync();
    for (const w of this.windows.values()) {
      if (w.isDestroyed()) continue;
      if (w.isMinimized()) w.restore();
      if (!w.isVisible()) w.showInactive();
      w.setAlwaysOnTop(true, 'screen-saver');
      w.moveTop();
    }
  }

  onDisplaysChanged(): void {
    if (this.on) this.sync();
  }

  /** One window per display; closed or crashed windows are replaced. */
  private sync(): void {
    const displays = new Map(this.deps.getDisplays().map((d) => [d.id, d]));
    for (const [id, w] of this.windows) {
      if (!displays.has(id) || w.isDestroyed()) {
        if (!w.isDestroyed()) w.destroy();
        this.windows.delete(id);
      }
    }
    for (const [id, d] of displays) {
      const bounds = centreIn(d.workArea, WARNING_SIZE);
      const existing = this.windows.get(id);
      if (existing) {
        existing.setBounds(bounds);
        continue;
      }
      const w = this.deps.createWindow(d);
      w.setContentProtection(true);
      w.setBounds(bounds);
      w.setAlwaysOnTop(true, 'screen-saver');
      w.showInactive();
      w.moveTop();
      this.windows.set(id, w);
    }
  }
}
