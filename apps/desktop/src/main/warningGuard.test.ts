import { beforeEach, describe, expect, it } from 'vitest';
import type { GuardDisplay, Rect } from './loginGuard';
import { WARNING_SIZE, WarningGuard, type WarningWindow } from './warningGuard';

class FakeWindow implements WarningWindow {
  onTop = false;
  protectedContent = false;
  visible = false;
  minimized = false;
  destroyed = false;
  focused = 0;
  raised = 0;
  bounds: Rect = { x: 0, y: 0, width: 0, height: 0 };
  setAlwaysOnTop(flag: boolean) { this.onTop = flag; }
  setContentProtection(enable: boolean) { this.protectedContent = enable; }
  setBounds(b: Rect) { this.bounds = b; }
  isVisible() { return this.visible && !this.minimized; }
  isMinimized() { return this.minimized; }
  restore() { this.minimized = false; }
  showInactive() { this.visible = true; }
  moveTop() { this.raised++; }
  focus() { this.focused++; }
  destroy() { this.destroyed = true; this.visible = false; }
  isDestroyed() { return this.destroyed; }
}

const left: GuardDisplay = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const right: GuardDisplay = { id: 2, workArea: { x: 1920, y: 0, width: 2560, height: 1400 } };

describe('WarningGuard', () => {
  let displays: GuardDisplay[];
  let made: { display: GuardDisplay; win: FakeWindow }[];
  let tick: (() => void) | null;
  let guard: WarningGuard;

  beforeEach(() => {
    displays = [left, right];
    made = [];
    tick = null;
    guard = new WarningGuard({
      getDisplays: () => displays,
      cursorDisplayId: () => 2,
      createWindow: (display) => {
        const win = new FakeWindow();
        made.push({ display, win });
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

  it('shows a topmost, capture-protected warning centred on every monitor and focuses the one under the mouse', () => {
    guard.show();
    expect(guard.displayIds).toEqual([1, 2]);
    for (const { display, win } of made) {
      expect(win).toMatchObject({ onTop: true, protectedContent: true, visible: true });
      expect(win.bounds.width).toBe(WARNING_SIZE.width);
      expect(win.bounds.x).toBe(display.workArea.x + (display.workArea.width - WARNING_SIZE.width) / 2);
    }
    expect(made.find((m) => m.display.id === 2)!.win.focused).toBe(1);
    expect(made.find((m) => m.display.id === 1)!.win.focused).toBe(0);
  });

  it('re-asserts without taking focus, and replaces a window that was closed', () => {
    guard.show();
    const [a, b] = made.map((m) => m.win);
    a.visible = false;
    a.onTop = false;
    b.destroyed = true;
    tick!();
    expect(a).toMatchObject({ visible: true, onTop: true, focused: 0 });
    expect(made).toHaveLength(3);
    expect(made[2].display.id).toBe(2);
  });

  it('follows monitors being plugged in and removed', () => {
    guard.show();
    displays = [left];
    guard.onDisplaysChanged();
    expect(guard.displayIds).toEqual([1]);
    expect(made[1].win.destroyed).toBe(true);
    displays = [left, right];
    guard.onDisplaysChanged();
    expect(guard.displayIds).toEqual([1, 2]);
  });

  it('hide() closes every window and stops re-asserting', () => {
    guard.show();
    guard.hide();
    expect(made.every((m) => m.win.destroyed)).toBe(true);
    expect(tick).toBeNull();
    expect(guard.active).toBe(false);
    guard.onDisplaysChanged();
    expect(made).toHaveLength(2);
  });
});
