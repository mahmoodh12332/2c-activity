import { mkdtempSync, rmSync, utimesSync, writeFileSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { INSTALLER_MARKER, RunState, assessPreviousRun, killedDetail, launchSource, type RunRecord } from './runState';

const rec = (over: Partial<RunRecord> = {}): RunRecord => ({
  pid: 1,
  startedAt: 1_000,
  lastAliveAt: 5_000,
  uid: 'u1',
  launchedBy: 'manual',
  cleanExit: false,
  ...over,
});

describe('launchSource', () => {
  it('reads the flags the watchdog task and auto-start add', () => {
    expect(launchSource(['app.exe', '--hidden', '--watchdog'])).toBe('watchdog');
    expect(launchSource(['app.exe', '--hidden'])).toBe('auto_start');
    expect(launchSource(['app.exe'])).toBe('manual');
  });
});

describe('assessPreviousRun', () => {
  it('reports nothing on the first run', () => {
    expect(assessPreviousRun(null, null)).toEqual({ unclean: null, userQuit: false });
  });
  it('reports an unclean exit with the user and last-alive time', () => {
    expect(assessPreviousRun(rec(), null)).toEqual({ unclean: { uid: 'u1', startedAt: 1_000, lastAliveAt: 5_000 }, userQuit: false });
  });
  it('treats clean exits as clean, and remembers a user Quit', () => {
    expect(assessPreviousRun(rec({ cleanExit: true, exitReason: 'update' }), null)).toEqual({ unclean: null, userQuit: false });
    expect(assessPreviousRun(rec({ cleanExit: true, exitReason: 'os_shutdown' }), null).unclean).toBeNull();
    expect(assessPreviousRun(rec({ cleanExit: true, exitReason: 'user_quit' }), null)).toEqual({ unclean: null, userQuit: true });
  });
  it('does not blame the user when the installer closed the app', () => {
    expect(assessPreviousRun(rec(), 2_000).unclean).toBeNull();
    // A marker older than the run does not count.
    expect(assessPreviousRun(rec(), 500).unclean).not.toBeNull();
  });
});

describe('killedDetail', () => {
  it('says how long the app was down and how it came back', () => {
    const d = killedDetail(0, 7 * 60_000, 'watchdog');
    expect(d).toContain('about 7 min');
    expect(d).toContain('restarted by the watchdog');
    expect(killedDetail(0, 0, 'auto_start')).toContain('started with Windows');
  });
});

describe('RunState (on disk)', () => {
  let dir: string;
  let now: number;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'amp-run-'));
    now = 1_000_000;
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const make = () => new RunState(dir, () => now);

  it('detects a run that was killed (never marked clean)', () => {
    const first = make();
    expect(first.readPrevious().unclean).toBeNull();
    first.begin('manual', 111);
    first.setUid('u1');
    now += 60_000;
    first.touch();
    // Process killed here: no markClean().
    const second = make();
    expect(second.readPrevious()).toEqual({ unclean: { uid: 'u1', startedAt: 1_000_000, lastAliveAt: 1_060_000 }, userQuit: false });
  });

  it('a clean quit is not reported, and the first reason wins', () => {
    const first = make();
    first.begin('manual');
    first.markClean('user_quit');
    first.markClean('app_exit');
    first.touch();
    expect(first.current).toMatchObject({ cleanExit: true, exitReason: 'user_quit' });
    expect(make().readPrevious()).toEqual({ unclean: null, userQuit: true });
  });

  it('consumes the installer marker', () => {
    const first = make();
    first.begin('manual');
    const marker = join(dir, INSTALLER_MARKER);
    writeFileSync(marker, '');
    const future = new Date(Date.now() + 60_000);
    utimesSync(marker, future, future);
    // Run-state startedAt uses the fake clock (1970), so any real marker time is newer.
    expect(make().readPrevious().unclean).toBeNull();
    expect(existsSync(marker)).toBe(false);
  });

  it('survives an unreadable file', () => {
    writeFileSync(join(dir, 'run-state.json'), '{not json');
    expect(make().readPrevious()).toEqual({ unclean: null, userQuit: false });
  });
});
