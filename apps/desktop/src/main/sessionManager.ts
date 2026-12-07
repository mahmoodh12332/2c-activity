import { EventEmitter } from 'events';
import { randomUUID } from 'crypto';
import {
  BROWSER_PROCESSES,
  DEFAULT_SETTINGS,
  currentTimeZone,
  domainOf,
  localDay,
  nextMidnight,
  type ActivityRecord,
  type ActivityType,
  type AppEventRecord,
  type AppEventType,
  type AppLogRecord,
  type BrowserLogRecord,
  type CallDetectedBy,
  type CallProvider,
  type CallRecord,
  type LiveStatus,
  type OrgSettings,
  type QueueItem,
  type TrackerState,
} from '@shared';
import type { LocalQueue } from './queue';

/** What the window tracker sees every poll. */
export interface WindowSnapshot {
  appName: string;
  processName: string; // lower-case exe, e.g. "chrome.exe"
  exePath: string;
  title: string;
}

/** What the browser extension reports. */
export interface TabInfo {
  browser: string; // "chrome" | "edge"
  url: string;
  title: string;
  receivedAt: number;
}

export interface ActiveCall {
  provider: CallProvider;
  detectedBy: CallDetectedBy;
  title: string;
}

type OpenKind = 'app' | 'browser' | 'call' | 'idle' | 'pause';

interface OpenSession {
  kind: OpenKind;
  key: string;
  label: string;
  startedAt: number;
  app?: { appName: string; exePath: string; windowTitle: string };
  browser?: { browser: string; url: string; domain: string; pageTitle: string };
  call?: ActiveCall;
}

/** Sessions shorter than this are dropped as noise (alt-tab flicker). */
const MIN_SESSION_MS = 1500;
/** Long sessions are cut into pieces so dashboards stay close to live. */
const FLUSH_EVERY_MS = 10 * 60 * 1000;
/** A tab report from the extension counts as current for this long. */
const TAB_FRESH_MS = 90 * 1000;

/**
 * The heart of the tracker. Every tracker reports here; it keeps at most one open
 * "focus" session (app or browser), one idle-or-pause session, and one session per
 * active call, and turns each finished session into queue items.
 */
export class SessionManager extends EventEmitter {
  private uid: string | null = null;
  private settings: OrgSettings = DEFAULT_SETTINGS;
  private state: TrackerState = 'stopped';

  private focus: OpenSession | null = null;
  private away: OpenSession | null = null; // idle or pause
  private calls = new Map<string, OpenSession>();

  private lastWindow: WindowSnapshot | null = null;
  private tabs = new Map<string, TabInfo>();
  private pausedUntil: number | null = null;
  private resumeTimer: NodeJS.Timeout | null = null;
  private tickTimer: NodeJS.Timeout | null = null;

  private startedOnce = false;
  /** Seconds since the last keyboard/mouse input, reported by the idle monitor. */
  private inputIdleSec = 0;
  public extensionLastSeen = 0;
  public lastSyncAt: number | null = null;
  public lastSyncError: string | null = null;

  constructor(private readonly queue: LocalQueue) {
    super();
  }

  /* ------------------------------ lifecycle ------------------------------ */

  start(uid: string, settings: OrgSettings): void {
    if (this.uid && this.uid !== uid) this.stop();
    this.uid = uid;
    this.settings = settings;
    if (this.state === 'stopped') {
      this.recordEvent(this.startedOnce ? 'signed_in' : 'app_started', this.startedOnce ? 'Tracking started after sign-in' : 'App started');
      this.startedOnce = true;
      this.state = 'active';
      this.tickTimer = setInterval(() => this.tick(), 30_000);
      this.reevaluateFocus();
    }
    this.emitStatus();
  }

  /** Stop tracking. `reason` records why (sign-out or quit) as an app event. */
  stop(reason?: 'signed_out' | 'app_quit'): void {
    const now = Date.now();
    this.closeFocus(now);
    this.closeAway(now);
    this.closeAllCalls(now);
    if (reason && this.state !== 'stopped') {
      this.recordEvent(reason, reason === 'app_quit' ? 'App closed from the tray' : 'Signed out');
    }
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.tickTimer = null;
    this.resumeTimer = null;
    this.pausedUntil = null;
    this.state = 'stopped';
    this.uid = null;
    this.emitStatus();
  }

  updateSettings(settings: OrgSettings): void {
    this.settings = settings;
    this.reevaluateFocus();
  }

  get currentSettings(): OrgSettings {
    return this.settings;
  }

  get isRunning(): boolean {
    return this.state !== 'stopped';
  }

  /* ------------------------------ inputs ------------------------------ */

  onWindow(snapshot: WindowSnapshot | null): void {
    this.lastWindow = snapshot;
    this.reevaluateFocus();
  }

  onTab(tab: TabInfo): void {
    this.extensionLastSeen = Date.now();
    this.tabs.set(tab.browser, tab);
    this.reevaluateFocus();
  }

  /** Called with the full set of calls currently detected (desktop + browser). */
  onCalls(active: ActiveCall[]): void {
    if (this.state === 'stopped' || this.state === 'paused' || !this.settings.trackCalls) {
      if (this.calls.size) this.closeAllCalls(Date.now());
      return;
    }
    const now = Date.now();
    const seen = new Set<string>();
    for (const c of active) {
      const key = `${c.provider}:${c.detectedBy}`;
      seen.add(key);
      if (!this.calls.has(key)) {
        this.calls.set(key, {
          kind: 'call',
          key,
          label: c.provider === 'zoom' ? 'Zoom call' : 'RingCentral call',
          startedAt: now,
          call: c,
        });
        // A call while idle means the person is working: end the idle period.
        if (this.state === 'idle') this.onIdleChange(false, now);
      }
    }
    for (const [key, open] of this.calls) {
      if (!seen.has(key)) {
        this.emitClosed(open, now);
        this.calls.delete(key);
      }
    }
    this.emitStatus();
  }

  /** Latest "seconds since last input" from the idle monitor (used to delay flushing). */
  setInputIdleSeconds(sec: number): void {
    this.inputIdleSec = sec;
  }

  onIdleChange(isIdle: boolean, idleStartedAt: number): void {
    if (this.state === 'stopped' || this.state === 'paused') return;
    const now = Date.now();
    if (isIdle && this.state !== 'idle') {
      if (this.calls.size > 0) return; // calls are never idle
      const start = Math.min(Math.max(idleStartedAt, this.focus?.startedAt ?? idleStartedAt), now);
      this.closeFocus(start);
      this.away = { kind: 'idle', key: 'idle', label: 'Idle', startedAt: start };
      this.state = 'idle';
    } else if (!isIdle && this.state === 'idle') {
      this.closeAway(now);
      this.state = 'active';
      this.reevaluateFocus();
    }
    this.emitStatus();
  }

  pause(minutes: number | null): void {
    if (this.state === 'stopped') return;
    const now = Date.now();
    if (this.state !== 'paused') {
      this.closeFocus(now);
      this.closeAway(now);
      this.closeAllCalls(now);
      this.away = { kind: 'pause', key: 'pause', label: 'Paused', startedAt: now };
      this.state = 'paused';
      this.recordEvent('tracking_paused', minutes ? `Paused for ${minutes} minutes` : 'Paused until resumed');
    }
    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.resumeTimer = null;
    this.pausedUntil = null;
    if (minutes && minutes > 0) {
      this.pausedUntil = now + minutes * 60_000;
      this.resumeTimer = setTimeout(() => this.resume(), minutes * 60_000);
    }
    this.emitStatus();
  }

  resume(): void {
    if (this.state !== 'paused') return;
    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.resumeTimer = null;
    this.pausedUntil = null;
    this.closeAway(Date.now());
    this.state = 'active';
    this.recordEvent('tracking_resumed', 'Tracking resumed');
    this.reevaluateFocus();
    this.emitStatus();
  }

  /** Queue a point-in-time event (app started, paused, signed out...) for the admin timeline. */
  recordEvent(type: AppEventType, detail: string): void {
    if (!this.uid) return;
    const now = Date.now();
    const data: AppEventRecord = { day: localDay(now), startedAt: now, endedAt: now, durationSec: 0, tz: currentTimeZone(), type, detail };
    this.queue.push([{ id: randomUUID(), collection: 'app_events', uid: this.uid, queuedAt: now, data }]);
    this.emit('queued', this.queue.size);
  }

  /* ------------------------------ status ------------------------------ */

  getStatus(): LiveStatus {
    const current = this.away ?? this.focus;
    return {
      state: this.state,
      current: current?.label ?? null,
      currentSince: current?.startedAt ?? null,
      activeCalls: [...this.calls.values()].map((c) => ({
        provider: c.call!.provider,
        since: c.startedAt,
        title: c.call!.title,
      })),
      pausedUntil: this.pausedUntil,
      queueSize: this.queue.size,
      extensionConnected: Date.now() - this.extensionLastSeen < 120_000,
      lastSyncAt: this.lastSyncAt,
      lastSyncError: this.lastSyncError,
    };
  }

  emitStatus(): void {
    this.emit('status', this.getStatus());
  }

  /* ------------------------------ internals ------------------------------ */

  private reevaluateFocus(): void {
    if (this.state !== 'active') return;
    const target = this.computeTarget();
    if (this.focus && target && this.focus.key === target.key) {
      // Same session; keep the latest window title for the record.
      if (target.app && this.focus.app) this.focus.app.windowTitle = target.app.windowTitle;
      return;
    }
    const now = Date.now();
    this.closeFocus(now);
    if (target) this.focus = { ...target, startedAt: now };
    this.emitStatus();
  }

  private computeTarget(): Omit<OpenSession, 'startedAt'> | null {
    const w = this.lastWindow;
    if (!w) return null;
    const s = this.settings;
    if (s.excludedApps.map((a) => a.toLowerCase()).includes(w.processName)) return null;

    const browser = BROWSER_PROCESSES[w.processName];
    if (browser && s.trackBrowser) {
      const tab = this.tabs.get(browser);
      if (tab && Date.now() - tab.receivedAt < TAB_FRESH_MS) {
        const domain = domainOf(tab.url);
        if (!domain) return null; // new tab page, settings pages, etc.
        if (s.excludedDomains.some((d) => domain === d || domain.endsWith(`.${d}`))) return null;
        const url = s.urlMode === 'domain' ? domain : tab.url;
        return {
          kind: 'browser',
          key: `browser:${browser}:${url}`,
          label: `${w.appName} - ${domain}`,
          browser: { browser, url, domain, pageTitle: s.urlMode === 'domain' ? '' : tab.title },
        };
      }
    }
    if (!s.trackApps) return null;
    return {
      kind: 'app',
      // A new app session starts when the app OR the window title changes.
      key: `app:${w.processName}:${w.title}`,
      label: w.appName,
      app: { appName: w.appName, exePath: w.exePath, windowTitle: w.title },
    };
  }

  private tick(): void {
    const now = Date.now();
    const splitIfDue = (open: OpenSession | null): OpenSession | null => {
      if (!open) return null;
      const crossedMidnight = localDay(open.startedAt) !== localDay(now);
      // Don't flush a focus session while input has stopped: if it turns into idle,
      // the idle period must still be cut out of it (already-saved records are final).
      const quiet = open.kind !== 'call' && this.inputIdleSec >= 60;
      const tooLong = open.kind !== 'idle' && open.kind !== 'pause' && !quiet && now - open.startedAt >= FLUSH_EVERY_MS;
      if (!crossedMidnight && !tooLong) return open;
      this.emitClosed(open, now);
      return { ...open, startedAt: now };
    };
    this.focus = splitIfDue(this.focus);
    this.away = splitIfDue(this.away);
    for (const [key, open] of this.calls) this.calls.set(key, splitIfDue(open)!);
    this.emitStatus();
  }

  private closeFocus(at: number): void {
    if (this.focus) this.emitClosed(this.focus, at);
    this.focus = null;
  }

  private closeAway(at: number): void {
    if (this.away) this.emitClosed(this.away, at);
    this.away = null;
  }

  private closeAllCalls(at: number): void {
    for (const open of this.calls.values()) this.emitClosed(open, at);
    this.calls.clear();
  }

  /** Turn a finished session into Firestore records, split at local midnight. */
  private emitClosed(open: OpenSession, endAt: number): void {
    if (!this.uid) return;
    if (endAt - open.startedAt < MIN_SESSION_MS) return;
    const items: QueueItem[] = [];
    let start = open.startedAt;
    while (start < endAt) {
      const end = Math.min(endAt, nextMidnight(start));
      items.push(...this.buildRecords(open, start, end));
      start = end;
    }
    this.queue.push(items);
    this.emit('queued', this.queue.size);
  }

  private buildRecords(open: OpenSession, startedAt: number, endedAt: number): QueueItem[] {
    const uid = this.uid!;
    const base = {
      day: localDay(startedAt),
      startedAt,
      endedAt,
      durationSec: Math.round((endedAt - startedAt) / 1000),
      tz: currentTimeZone(),
    };
    const queuedAt = Date.now();
    const items: QueueItem[] = [];
    const activity = (type: ActivityType, extra: Partial<ActivityRecord> = {}): QueueItem => ({
      id: randomUUID(),
      collection: 'activities',
      uid,
      queuedAt,
      data: { ...base, type, label: open.label, ...extra } satisfies ActivityRecord,
    });

    if (open.kind === 'app' && open.app) {
      const id = randomUUID();
      const data: AppLogRecord = { ...base, ...open.app };
      items.push({ id, collection: 'application_logs', uid, queuedAt, data });
      items.push(activity('app', { refCollection: 'application_logs', refId: id }));
    } else if (open.kind === 'browser' && open.browser) {
      const id = randomUUID();
      const data: BrowserLogRecord = { ...base, ...open.browser };
      items.push({ id, collection: 'browser_logs', uid, queuedAt, data });
      items.push(activity('browser', { refCollection: 'browser_logs', refId: id }));
    } else if (open.kind === 'call' && open.call) {
      const id = randomUUID();
      const data: CallRecord = { ...base, ...open.call };
      items.push({ id, collection: 'calls', uid, queuedAt, data });
      items.push(activity('call', { refCollection: 'calls', refId: id }));
    } else if (open.kind === 'idle' || open.kind === 'pause') {
      items.push(activity(open.kind));
    }
    return items;
  }
}
