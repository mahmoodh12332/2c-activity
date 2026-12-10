import type { ActiveCall, SessionManager } from '../sessionManager';
import { getOpenWindows, processNameOf } from './windows';
import { micCall, readMicrophoneUsers, type MicUser } from './microphone';

const POLL_MS = 5000;
/** If the extension stops reporting a browser call for this long, treat it as ended. */
const EXTENSION_CALL_TTL_MS = 75_000;

/**
 * Detects Zoom and RingCentral calls.
 *  - Desktop apps: a meeting/call window owned by the Zoom or RingCentral process.
 *  - RingCentral in the browser: reported by the extension (see bridge.ts).
 *  - Any other program using the microphone (Teams, a browser tab...), when nothing
 *    above sees a call: recorded with detectedBy 'microphone' (see microphone.ts).
 * Detection patterns come from company settings so they can be updated remotely.
 */
export class CallDetector {
  private timer: NodeJS.Timeout | null = null;
  private browserCall: { title: string; lastSeen: number } | null = null;

  constructor(
    private readonly sessions: SessionManager,
    private readonly readMic: () => Promise<MicUser[]> = readMicrophoneUsers,
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.poll(), POLL_MS);
    void this.poll();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.browserCall = null;
  }

  /** From the extension: a RingCentral web tab started/continues/ended a call. */
  onBrowserCall(active: boolean, title: string): void {
    this.browserCall = active ? { title, lastSeen: Date.now() } : null;
    void this.poll();
  }

  private busy = false;
  private again = false;

  /** One poll at a time; a poll asked for meanwhile runs right after. */
  private async poll(): Promise<void> {
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    try {
      do {
        this.again = false;
        await this.pollOnce();
      } while (this.again && this.timer);
    } finally {
      this.busy = false;
    }
  }

  private async pollOnce(): Promise<void> {
    const p = this.sessions.currentSettings.callPatterns;
    const zoomRe = safeRegex(p.zoomMeetingWindow);
    const rcRe = safeRegex(p.ringcentralCallWindow);
    const zoomProcs = new Set(p.zoomProcesses.map((s) => s.toLowerCase()));
    const rcProcs = new Set(p.ringcentralProcesses.map((s) => s.toLowerCase()));

    const active: ActiveCall[] = [];
    const windows = await getOpenWindows();
    for (const w of windows) {
      const proc = processNameOf(w);
      const title = w.title ?? '';
      if (zoomProcs.has(proc) && zoomRe?.test(title) && !active.some((a) => a.provider === 'zoom')) {
        active.push({ provider: 'zoom', detectedBy: 'window', title });
      }
      if (rcProcs.has(proc) && rcRe?.test(title) && !active.some((a) => a.provider === 'ringcentral' && a.detectedBy === 'window')) {
        active.push({ provider: 'ringcentral', detectedBy: 'window', title });
      }
    }

    if (this.browserCall && Date.now() - this.browserCall.lastSeen > EXTENSION_CALL_TTL_MS) {
      this.browserCall = null;
    }
    if (this.browserCall) {
      active.push({ provider: 'ringcentral', detectedBy: 'extension', title: this.browserCall.title });
    }
    const settings = this.sessions.currentSettings;
    if (settings.trackCalls) {
      const mic = micCall(await this.readMic(), active, settings);
      if (mic) active.push(mic);
    }
    this.sessions.onCalls(active);
  }
}

function safeRegex(src: string): RegExp | null {
  try {
    return new RegExp(src, 'i');
  } catch {
    console.warn('[calls] invalid pattern in settings:', src);
    return null;
  }
}
