import { BROWSER_PROCESSES } from '@shared';
import { cleanBrowserTitle, type SessionManager, type TabInfo, type WindowSnapshot } from '../sessionManager';
import { BrowserUrlReader } from './browserUrl';
import { getActiveWindow, processNameOf } from './windows';

const POLL_MS = 2000;
const OWN_PROCESS = 'activity monitor pro.exe';

/**
 * Polls the foreground window every 2 s and reports it to the session manager.
 * For Chrome/Edge it also reads the address bar (unless the extension already
 * reports that browser's tab), so websites are recorded with their address.
 */
export class WindowTracker {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private urls = new BrowserUrlReader();

  constructor(private readonly sessions: SessionManager) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.poll(), POLL_MS);
    void this.poll();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.urls.stop();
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
      if (processName === OWN_PROCESS) snapshot.appName = 'Activity Monitor Pro';

      let tab: TabInfo | undefined;
      const browser = BROWSER_PROCESSES[processName];
      const s = this.sessions.currentSettings;
      // An excluded browser is not looked at at all (its address bar is never read).
      const excluded = s.excludedApps.some((a) => a.toLowerCase() === processName);
      if (browser && s.trackBrowser && !excluded && !this.sessions.hasFreshExtensionTab(browser)) {
        const url = await this.urls.read(w.id, snapshot.title);
        if (url) tab = { browser, url, title: cleanBrowserTitle(snapshot.title), receivedAt: Date.now(), source: 'address_bar' };
      }
      this.sessions.onWindow(snapshot, tab);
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
