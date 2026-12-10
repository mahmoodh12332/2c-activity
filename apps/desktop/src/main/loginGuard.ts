/**
 * Keeps the sign-in window on top while nobody is signed in ("remind only").
 *
 * - The login window (the main window, made compact) sits on the monitor the user
 *   is working on, always on top, with content protection (the password field is
 *   hidden from screen capture and screen sharing).
 * - Every other monitor gets a small topmost reminder with a "Sign in on this
 *   screen" button. Monitors plugged in or removed later are handled.
 * - Every few seconds the windows are shown again and raised, in case the user
 *   closed, minimised or covered them. Focus is taken only when the guard starts,
 *   so typing in another app is not interrupted.
 * - Remind only: no kiosk mode, the PC is never locked, other apps stay usable.
 *
 * Written against small interfaces so it can be tested without Electron.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GuardDisplay {
  id: number;
  workArea: Rect;
}

/** The part of BrowserWindow the guard uses. */
export interface GuardWindow {
  setAlwaysOnTop(flag: boolean, level?: 'screen-saver'): void;
  setContentProtection(enable: boolean): void;
  setBounds(bounds: Rect): void;
  getBounds(): Rect;
  setResizable(flag: boolean): void;
  setMinimizable(flag: boolean): void;
  getMinimumSize(): number[];
  setMinimumSize(width: number, height: number): void;
  isMaximized(): boolean;
  unmaximize(): void;
  maximize?(): void;
  isMinimized(): boolean;
  restore(): void;
  isVisible(): boolean;
  show(): void;
  showInactive(): void;
  moveTop(): void;
  focus(): void;
  destroy(): void;
  isDestroyed(): boolean;
}

export interface GuardDeps {
  main: GuardWindow;
  getDisplays(): GuardDisplay[];
  primaryDisplayId(): number;
  /** Display under the mouse pointer: where the user is working. */
  cursorDisplayId(): number;
  createReminder(display: GuardDisplay): GuardWindow;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  reassertMs?: number;
}

export const LOGIN_REASSERT_MS = 15_000;
/** Fits the sign-in form and the consent notice. */
export const LOGIN_SIZE = { width: 560, height: 720 };
export const REMINDER_SIZE = { width: 440, height: 170 };

/** Centre a box of `size` inside `area`, shrinking it if the area is smaller. */
export function centreIn(area: Rect, size: { width: number; height: number }): Rect {
  const width = Math.min(size.width, area.width);
  const height = Math.min(size.height, area.height);
  return {
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    width,
    height,
  };
}

export class LoginGuard {
  private on = false;
  private timer: unknown = null;
  private loginDisplayId: number | null = null;
  private reminders = new Map<number, GuardWindow>();
  private savedBounds: Rect | null = null;
  private savedMinSize: number[] | null = null;
  private wasMaximized = false;

  constructor(private readonly deps: GuardDeps) {}

  get active(): boolean {
    return this.on;
  }

  /** Display ids that currently show a reminder (for tests and logs). */
  get reminderDisplayIds(): number[] {
    return [...this.reminders.keys()].sort((a, b) => a - b);
  }

  get loginDisplay(): number | null {
    return this.loginDisplayId;
  }

  /** Nobody is signed in: show the login window on top and reminders on the other monitors. */
  activate(): void {
    if (this.on) return;
    this.on = true;
    const { main } = this.deps;
    this.wasMaximized = main.isMaximized();
    if (this.wasMaximized) main.unmaximize();
    this.savedBounds = main.getBounds();
    this.savedMinSize = main.getMinimumSize();
    main.setMinimumSize(0, 0);
    main.setContentProtection(true);
    main.setResizable(false);
    main.setMinimizable(false);
    this.loginDisplayId = this.pickDisplay(this.deps.cursorDisplayId());
    this.placeLogin();
    this.syncReminders();
    if (main.isMinimized()) main.restore();
    main.show();
    main.setAlwaysOnTop(true, 'screen-saver');
    main.moveTop();
    main.focus();
    this.timer = this.deps.setInterval(() => this.reassert(), this.deps.reassertMs ?? LOGIN_REASSERT_MS);
  }

  /** Someone signed in: back to a normal window, reminders closed. */
  deactivate(): void {
    if (!this.on) return;
    this.on = false;
    if (this.timer !== null) this.deps.clearInterval(this.timer);
    this.timer = null;
    for (const w of this.reminders.values()) if (!w.isDestroyed()) w.destroy();
    this.reminders.clear();
    const { main } = this.deps;
    if (!main.isDestroyed()) {
      main.setAlwaysOnTop(false);
      main.setContentProtection(false);
      main.setResizable(true);
      main.setMinimizable(true);
      if (this.savedMinSize) main.setMinimumSize(this.savedMinSize[0] ?? 0, this.savedMinSize[1] ?? 0);
      if (this.savedBounds) main.setBounds(this.savedBounds);
      if (this.wasMaximized) main.maximize?.();
    }
    this.savedBounds = null;
    this.savedMinSize = null;
    this.loginDisplayId = null;
  }

  /** Show and raise everything again, without taking focus. */
  reassert(): void {
    if (!this.on) return;
    const { main } = this.deps;
    if (main.isDestroyed()) return;
    if (main.isMinimized()) main.restore();
    if (!main.isVisible()) main.showInactive();
    main.setAlwaysOnTop(true, 'screen-saver');
    main.moveTop();
    for (const w of this.reminders.values()) {
      if (w.isDestroyed()) continue;
      if (!w.isVisible()) w.showInactive();
      w.setAlwaysOnTop(true, 'screen-saver');
      w.moveTop();
    }
    // A reminder may have been closed or crashed: put it back.
    this.syncReminders();
  }

  /** Monitors were added, removed or changed resolution. */
  onDisplaysChanged(): void {
    if (!this.on) return;
    this.loginDisplayId = this.pickDisplay(this.loginDisplayId ?? this.deps.primaryDisplayId());
    this.placeLogin();
    this.syncReminders();
  }

  /** "Sign in on this screen" was pressed in the reminder shown in `win`. */
  moveLoginToReminder(win: GuardWindow): void {
    if (!this.on) return;
    const id = [...this.reminders.entries()].find(([, w]) => w === win)?.[0];
    if (id === undefined) return;
    this.focusLoginOn(id);
  }

  /** Bring the login window to a monitor (default: where it is) and give it focus. */
  focusLoginOn(displayId?: number): void {
    if (!this.on) return;
    if (displayId !== undefined) this.loginDisplayId = this.pickDisplay(displayId);
    this.placeLogin();
    this.syncReminders();
    const { main } = this.deps;
    if (main.isMinimized()) main.restore();
    main.show();
    main.setAlwaysOnTop(true, 'screen-saver');
    main.moveTop();
    main.focus();
  }

  /** `wanted` if it still exists, else the primary display, else the first one. */
  private pickDisplay(wanted: number): number {
    const displays = this.deps.getDisplays();
    if (displays.some((d) => d.id === wanted)) return wanted;
    const primary = this.deps.primaryDisplayId();
    if (displays.some((d) => d.id === primary)) return primary;
    return displays[0]?.id ?? wanted;
  }

  private placeLogin(): void {
    const d = this.deps.getDisplays().find((x) => x.id === this.loginDisplayId);
    if (d) this.deps.main.setBounds(centreIn(d.workArea, LOGIN_SIZE));
  }

  /** One reminder on every display except the one with the login window. */
  private syncReminders(): void {
    const displays = this.deps.getDisplays();
    const wanted = new Map(displays.filter((d) => d.id !== this.loginDisplayId).map((d) => [d.id, d]));
    for (const [id, w] of this.reminders) {
      if (!wanted.has(id) || w.isDestroyed()) {
        if (!w.isDestroyed()) w.destroy();
        this.reminders.delete(id);
      }
    }
    for (const [id, d] of wanted) {
      const existing = this.reminders.get(id);
      const bounds = centreIn(d.workArea, REMINDER_SIZE);
      if (existing) {
        existing.setBounds(bounds); // resolution may have changed
        continue;
      }
      const w = this.deps.createReminder(d);
      w.setContentProtection(true);
      w.setBounds(bounds);
      w.setAlwaysOnTop(true, 'screen-saver');
      w.showInactive();
      w.moveTop();
      this.reminders.set(id, w);
    }
  }
}
