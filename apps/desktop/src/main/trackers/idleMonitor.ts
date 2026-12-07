import { powerMonitor } from 'electron';
import type { SessionManager } from '../sessionManager';

const POLL_MS = 5000;

/**
 * Marks the user idle after `idleThresholdSec` without keyboard/mouse input,
 * and immediately when the screen locks or the PC sleeps.
 */
export class IdleMonitor {
  private timer: NodeJS.Timeout | null = null;
  private locked = false;

  constructor(private readonly sessions: SessionManager) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.poll(), POLL_MS);
    powerMonitor.on('lock-screen', this.onLock);
    powerMonitor.on('suspend', this.onLock);
    powerMonitor.on('unlock-screen', this.onUnlock);
    powerMonitor.on('resume', this.onUnlock);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    powerMonitor.off('lock-screen', this.onLock);
    powerMonitor.off('suspend', this.onLock);
    powerMonitor.off('unlock-screen', this.onUnlock);
    powerMonitor.off('resume', this.onUnlock);
  }

  private poll(): void {
    if (this.locked) return;
    const threshold = this.sessions.currentSettings.idleThresholdSec;
    const idleSec = powerMonitor.getSystemIdleTime();
    const now = Date.now();
    this.sessions.setInputIdleSeconds(idleSec);
    this.sessions.onIdleChange(idleSec >= threshold, now - idleSec * 1000);
  }

  private onLock = (): void => {
    this.locked = true;
    this.sessions.onIdleChange(true, Date.now());
  };

  private onUnlock = (): void => {
    this.locked = false;
    this.sessions.onIdleChange(false, Date.now());
  };
}
