import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs';
import { join } from 'path';

/** How this copy of the app was started. */
export type LaunchSource = 'watchdog' | 'auto_start' | 'manual';

/** Ways the app can end that are not tampering. */
export type CleanExitReason = 'user_quit' | 'update' | 'os_shutdown' | 'installer' | 'app_exit';

/** Written to disk while the app runs, so the next start can tell how this run ended. */
export interface RunRecord {
  pid: number;
  startedAt: number;
  /** Refreshed every minute while the app runs. */
  lastAliveAt: number;
  /** Signed-in user when the app was last alive (null = nobody signed in). */
  uid: string | null;
  launchedBy: LaunchSource;
  cleanExit: boolean;
  exitReason?: CleanExitReason;
}

export interface PreviousRun {
  /** Set when the previous run ended without a clean exit. */
  unclean: { uid: string | null; startedAt: number; lastAliveAt: number } | null;
  /** The user chose Quit last time: the watchdog must not start the app again. */
  userQuit: boolean;
}

/** Command-line flags: the watchdog task adds --watchdog, "start with Windows" adds --hidden. */
export function launchSource(argv: string[]): LaunchSource {
  if (argv.includes('--watchdog')) return 'watchdog';
  if (argv.includes('--hidden')) return 'auto_start';
  return 'manual';
}

/**
 * Decide how the previous run ended. `installerClosedAt` is when an installer or
 * uninstaller last closed the app (it leaves a marker file before it kills the app).
 */
export function assessPreviousRun(prev: RunRecord | null, installerClosedAt: number | null): PreviousRun {
  if (!prev) return { unclean: null, userQuit: false };
  if (prev.cleanExit) return { unclean: null, userQuit: prev.exitReason === 'user_quit' };
  if (installerClosedAt !== null && installerClosedAt >= prev.startedAt) return { unclean: null, userQuit: false };
  return { unclean: { uid: prev.uid, startedAt: prev.startedAt, lastAliveAt: prev.lastAliveAt }, userQuit: false };
}

const SOURCE_TEXT: Record<LaunchSource, string> = {
  watchdog: 'restarted by the watchdog',
  auto_start: 'started with Windows',
  manual: 'started by the user',
};

/** Text of the `app_killed` event shown to admins. */
export function killedDetail(lastAliveAt: number, now: number, source: LaunchSource): string {
  const min = Math.max(0, Math.round((now - lastAliveAt) / 60_000));
  return (
    'The app did not shut down properly (ended from Task Manager, crashed, or the PC lost power). ' +
    `Not running for about ${min} min; ${SOURCE_TEXT[source]}.`
  );
}

export const RUN_FILE = 'run-state.json';
/** Written by the installer and uninstaller just before they close the app. */
export const INSTALLER_MARKER = 'closed-by-installer';
const HEARTBEAT_MS = 60_000;

/** Keeps `run-state.json` in the app-data folder up to date for this run. */
export class RunState {
  private record: RunRecord | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly dir: string,
    private readonly now: () => number = Date.now,
  ) {}

  private get file(): string {
    return join(this.dir, RUN_FILE);
  }

  /** Read how the previous run ended, and consume the installer marker. Call before begin(). */
  readPrevious(): PreviousRun {
    let prev: RunRecord | null = null;
    try {
      if (existsSync(this.file)) prev = JSON.parse(readFileSync(this.file, 'utf8')) as RunRecord;
    } catch {
      prev = null; // unreadable file: treat as no previous run
    }
    let installerClosedAt: number | null = null;
    const marker = join(this.dir, INSTALLER_MARKER);
    try {
      if (existsSync(marker)) {
        installerClosedAt = statSync(marker).mtimeMs;
        rmSync(marker, { force: true });
      }
    } catch {
      installerClosedAt = null;
    }
    return assessPreviousRun(prev, installerClosedAt);
  }

  /** Start recording this run; refreshes `lastAliveAt` every minute. */
  begin(launchedBy: LaunchSource, pid = process.pid): void {
    const t = this.now();
    this.record = { pid, startedAt: t, lastAliveAt: t, uid: null, launchedBy, cleanExit: false };
    this.write();
    this.timer = setInterval(() => this.touch(), HEARTBEAT_MS);
    this.timer.unref?.();
  }

  setUid(uid: string | null): void {
    if (!this.record || this.record.uid === uid) return;
    this.record.uid = uid;
    this.touch();
  }

  touch(): void {
    if (!this.record || this.record.cleanExit) return;
    this.record.lastAliveAt = this.now();
    this.write();
  }

  /** Record a clean exit. The first reason wins (e.g. 'user_quit' before the generic 'app_exit'). */
  markClean(reason: CleanExitReason): void {
    if (!this.record || this.record.cleanExit) return;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.record.cleanExit = true;
    this.record.exitReason = reason;
    this.record.lastAliveAt = this.now();
    this.write();
  }

  get current(): RunRecord | null {
    return this.record ? { ...this.record } : null;
  }

  private write(): void {
    if (!this.record) return;
    try {
      mkdirSync(this.dir, { recursive: true });
      // Synchronous on purpose: markClean() runs while the app is shutting down.
      writeFileSync(this.file, JSON.stringify(this.record), 'utf8');
    } catch (err) {
      console.error('[run-state] could not write', err);
    }
  }
}
