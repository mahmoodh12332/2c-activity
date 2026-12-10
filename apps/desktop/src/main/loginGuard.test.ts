import { beforeEach, describe, expect, it } from 'vitest';
import { LOGIN_SIZE, LoginGuard, REMINDER_SIZE, centreIn, type GuardDisplay, type GuardWindow, type Rect } from './loginGuard';

/** Records what the guard does to a window. */
class FakeWindow implements GuardWindow {
  onTop = false;
  protectedContent = false;
  resizable = true;
  minimizable = true;
  minimized = false;
  visible = false;
  destroyed = false;
  focused = 0;
  raised = 0;
  bounds: Rect;
  constructor(bounds: Rect = { x: 0, y: 0, width: 1100, height: 760 }) {
    this.bounds = bounds;
  }
  setAlwaysOnTop(flag: boolean) { this.onTop = flag; }
  setContentProtection(enable: boolean) { this.protectedContent = enable; }
  setBounds(b: Rect) { this.bounds = b; }
  getBounds() { return this.bounds; }
  setResizable(f: boolean) { this.resizable = f; }
  setMinimizable(f: boolean) { this.minimizable = f; }
  isMinimized() { return this.minimized; }
  restore() { this.minimized = false; }
  isVisible() { return this.visible && !this.minimized; }
  show() { this.visible = true; }
  showInactive() { this.visible = true; }
  moveTop() { this.raised++; }
  focus() { this.focused++; }
  minSize = [900, 620];
  maximized = false;
  getMinimumSize() { return this.minSize; }
  setMinimumSize(w: number, h: number) { this.minSize = [w, h]; }
  isMaximized() { return this.maximized; }
  unmaximize() { this.maximized = false; }
  maximize() { this.maximized = true; }
  destroy() { this.destroyed = true; this.visible = false; }
  isDestroyed() { return this.destroyed; }
}

const left: GuardDisplay = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const right: GuardDisplay = { id: 2, workArea: { x: 1920, y: 0, width: 2560, height: 1400 } };
const third: GuardDisplay = { id: 3, workArea: { x: -1280, y: 0, width: 1280, height: 984 } };

describe('LoginGuard', () => {
  let displays: GuardDisplay[];
  let cursor: number;
  let main: FakeWindow;
  let reminders: { display: GuardDisplay; win: FakeWindow }[];
  let tick: (() => void) | null;
  let guard: LoginGuard;

  beforeEach(() => {
    displays = [left, right];
    cursor = 2;
    main = new FakeWindow();
    reminders = [];
    tick = null;
    guard = new LoginGuard({
      main,
      getDisplays: () => displays,
      primaryDisplayId: () => 1,
      cursorDisplayId: () => cursor,
      createReminder: (display) => {
        const win = new FakeWindow();
        reminders.push({ display, win });
        return win;
      },
      setInterval: (fn) => {
        tick = fn;
        return 1;
      },
      clearInterval: () => {
        tick = null;
      },
    });
  });

  const openReminders = () => reminders.filter((r) => !r.win.destroyed);

  it('puts the login window on top, protected and focused, on the monitor with the mouse', () => {
    guard.activate();
    expect(main.onTop).toBe(true);
    expect(main.protectedContent).toBe(true);
    expect(main.visible).toBe(true);
    expect(main.focused).toBe(1);
    expect(main.resizable).toBe(false);
    expect(main.minimizable).toBe(false);
    expect(guard.loginDisplay).toBe(2);
    expect(main.bounds).toEqual(centreIn(right.workArea, LOGIN_SIZE));
  });

  it('shows a protected topmost reminder on every other monitor', () => {
    displays = [left, right, third];
    guard.activate();
    expect(guard.reminderDisplayIds).toEqual([1, 3]);
    for (const r of openReminders()) {
      expect(r.win.onTop).toBe(true);
      expect(r.win.protectedContent).toBe(true);
      expect(r.win.visible).toBe(true);
      expect(r.win.focused).toBe(0); // reminders never steal focus
      expect(r.win.bounds).toEqual(centreIn(r.display.workArea, REMINDER_SIZE));
    }
  });

  it('re-shows and raises closed, hidden or minimised windows on every tick, without taking focus', () => {
    guard.activate();
    main.minimized = true;
    main.visible = false;
    main.onTop = false;
    const rem = openReminders()[0].win;
    rem.visible = false;
    tick!();
    expect(main.isVisible()).toBe(true);
    expect(main.onTop).toBe(true);
    expect(main.focused).toBe(1);
    expect(rem.visible).toBe(true);

    // A reminder that was closed is replaced.
    rem.destroy();
    tick!();
    expect(guard.reminderDisplayIds).toEqual([1]);
    expect(openReminders()).toHaveLength(1);
    expect(openReminders()[0].win).not.toBe(rem);
  });

  it('handles monitors being plugged in and removed', () => {
    guard.activate();
    displays = [left, right, third];
    guard.onDisplaysChanged();
    expect(guard.reminderDisplayIds).toEqual([1, 3]);

    // The monitor with the login window is unplugged: login moves to the primary monitor.
    displays = [left, third];
    guard.onDisplaysChanged();
    expect(guard.loginDisplay).toBe(1);
    expect(main.bounds).toEqual(centreIn(left.workArea, LOGIN_SIZE));
    expect(guard.reminderDisplayIds).toEqual([3]);
    expect(openReminders()).toHaveLength(1);
  });

  it('moves the login window to the monitor whose reminder was pressed', () => {
    guard.activate();
    const leftReminder = openReminders().find((r) => r.display.id === 1)!.win;
    guard.moveLoginToReminder(leftReminder);
    expect(guard.loginDisplay).toBe(1);
    expect(main.bounds).toEqual(centreIn(left.workArea, LOGIN_SIZE));
    expect(leftReminder.destroyed).toBe(true);
    expect(guard.reminderDisplayIds).toEqual([2]);
    expect(main.focused).toBe(2);
  });

  it('lifts the minimum size and un-maximises so the compact login fits', () => {
    main.maximized = true;
    guard.activate();
    expect(main.maximized).toBe(false);
    expect(main.minSize).toEqual([0, 0]);
    guard.deactivate();
    expect(main.minSize).toEqual([900, 620]);
    expect(main.maximized).toBe(true);
  });

  it('restores a normal window and stops the timer on sign-in', () => {
    const before = { ...main.bounds };
    guard.activate();
    guard.deactivate();
    expect(main.onTop).toBe(false);
    expect(main.protectedContent).toBe(false);
    expect(main.resizable).toBe(true);
    expect(main.minimizable).toBe(true);
    expect(main.bounds).toEqual(before);
    expect(openReminders()).toHaveLength(0);
    expect(tick).toBeNull();
    expect(guard.active).toBe(false);
  });

  it('ignores repeated activate/deactivate calls and does nothing while inactive', () => {
    guard.deactivate();
    guard.reassert();
    guard.onDisplaysChanged();
    expect(reminders).toHaveLength(0);
    guard.activate();
    guard.activate();
    expect(reminders).toHaveLength(1);
    expect(main.focused).toBe(1);
  });

  it('works with a single monitor (no reminders)', () => {
    displays = [left];
    guard.activate();
    expect(guard.loginDisplay).toBe(1); // cursor display 2 does not exist
    expect(reminders).toHaveLength(0);
  });
});

describe('centreIn', () => {
  it('centres and shrinks to fit small screens', () => {
    expect(centreIn({ x: 100, y: 0, width: 1000, height: 800 }, { width: 400, height: 200 })).toEqual({ x: 400, y: 300, width: 400, height: 200 });
    expect(centreIn({ x: 0, y: 0, width: 300, height: 500 }, { width: 460, height: 640 })).toEqual({ x: 0, y: 0, width: 300, height: 500 });
  });
});
