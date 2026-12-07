import type { SessionManager, WindowSnapshot } from '../sessionManager';
import { getActiveWindow, processNameOf } from './windows';

const POLL_MS = 2000;
const OWN_PROCESS = 'activity monitor pro.exe';

/** Polls the foreground window every 2 s and reports it to the session manager. */
export class WindowTracker {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;

  constructor(private readonly sessions: SessionManager) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.poll(), POLL_MS);
    void this.poll();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async poll(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const w = await getActiveWindow();
      if (!w) {
        this.sessions.onWindow(null);
        return;
      }
      const processName = processNameOf(w);
      const snapshot: WindowSnapshot = {
        appName: prettyAppName(w.owner.name, processName),
        processName,
        exePath: w.owner.path ?? '',
        title: (w.title ?? '').slice(0, 300),
      };
      // Our own window counts as the app itself; that is fine to record.
      if (processName === OWN_PROCESS) snapshot.appName = 'Activity Monitor Pro';
      this.sessions.onWindow(snapshot);
    } finally {
      this.busy = false;
    }
  }
}

function prettyAppName(ownerName: string, processName: string): string {
  const name = (ownerName || '').trim();
  if (name && !name.toLowerCase().endsWith('.exe')) return name;
  const base = processName.replace(/\.exe$/, '');
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : 'Unknown';
}
