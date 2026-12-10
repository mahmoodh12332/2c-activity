import { EventEmitter } from 'events';
import { randomUUID } from 'crypto';
import {
  BROWSER_PROCESSES,
  DEFAULT_SETTINGS,
  END_EVENT,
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
  type IdleWarning,
  type LiveStatus,
  type OrgSettings,
  type QueueItem,
  type SessionEndReason,
  type TrackerState,
  type UrlSource,
} from '@shared';
import type { LocalQueue } from './queue';
import { DayTimer } from './dayTimer';
import type { DeviceIdentity } from './device';

/** What the window tracker sees every poll. */
export interface WindowSnapshot {
  appName: string;
  processName: string; // lower-case exe, e.g. "chrome.exe"
  exePath: string;
  title: string;
}

/** The active browser tab: from the extension, or read from the address bar. */
export interface TabInfo {
  browser: string; // "chrome" | "edge"
  url: string;
  title: string;
  receivedAt: number;
  source?: UrlSource;
}

export interface ActiveCall {
  provider: CallProvider;
  detectedBy: CallDetectedBy;
  title: string;
  /** Microphone calls: friendly name of the program using the microphone. */
  app?: string;
}

type OpenKind = 'app' | 'browser' | 'call' | 'idle' | 'pause';

/** One window title (apps) or one page (browser) inside a session. */
interface Part {
  title: string;
  url: string;
  ms: number;
}

interface Target {
  kind: OpenKind;
  key: string;
  label: string;
  app?: { appName: string; exePath: string };
  browser?: { browser: string; domain: string; source: UrlSource };
  call?: ActiveCall;
  /** The title/page currently shown; changes inside a session don't split it. */
  part?: { key: string; title: string; url: string };
}

interface OpenSession extends Omit<Target, 'part'> {
  startedAt: number;
  /** Pause sessions: the break reason. */
  reason?: string;
  parts?: Map<string, Part>;
  partKey?: string;
  partSince?: number;
}

/** Sessions shorter than this are dropped as noise (alt-tab flicker). */
const MIN_SESSION_MS = 1500;
/** Long sessions are cut into pieces so dashboards stay close to live. */
const FLUSH_EVERY_MS = 10 * 60 * 1000;
/** A tab report from the extension counts as current for this long. */
const EXTENSION_TAB_FRESH_MS = 90 * 1000;
/** An address-bar reading is only trusted for the poll it was taken in. */
const ADDRESS_BAR_FRESH_MS = 5 * 1000;
const MAX_TITLES = 10;
const MAX_PAGES = 15;
/** Firestore rules cap durationSec at one day. */
const MAX_EVENT_SEC = 86_400;

function callLabel(c: ActiveCall): string {
  if (c.provider === 'zoom') return 'Zoom call';
  if (c.provider === 'ringcentral') return 'RingCentral call';
  return `Call · ${c.app || 'microphone in use'}`;
}

/** "GitHub - Google Chrome" -> "GitHub"; "Inbox - Work - Microsoft Edge" -> "Inbox". */
export function cleanBrowserTitle(title: string): string {
  return title
    .replace(/\s+[-–—]\s+(Google Chrome|Microsoft[​\s]*Edge)\s*$/i, '')
    .replace(/\s+[-–—]\s+(Personal|Work|Profile \d+)\s*$/i, '') // Edge profile name
    .replace(/\s+and \d+ more pages?$/i, '') // Edge: "Title and 3 more pages"
    .trim();
}

/**
 * The heart of the tracker. Every tracker reports here; it keeps at most one open
 * "focus" session (app or website), one idle-or-pause session, and one session per
 * active call, and turns each finished session into queue items.
 *
 * A focus session lasts while the user stays in the same application (or the same
 * website). Window-title or page changes inside it are recorded with their time,
 * instead of starting a new session every time a title changes.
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
  private pauseReason: string | null = null;
  private tickTimer: NodeJS.Timeout | null = null;
  /** When the current tracker session started (sign-in). */
  private sessionStartedAt: number | null = null;
  /** When the current idle period started (back-dated to the last input). */
  private idleStartedAt: number | null = null;
  /** The "Still here?" countdown, set by the idle engine. */
  private warning: IdleWarning | null = null;
  private device: DeviceIdentity | null = null;
  private readonly timer: DayTimer;

  private startedOnce = false;
  /** Seconds since the last keyboard/mouse input, reported by the idle monitor. */
  private inputIdleSec = 0;
  /** Epoch seconds (floor(ms / 1000)) in which there was keyboard/mouse input while active. */
  private activeSeconds = new Set<number>();
  /** Last reading from the connectivity monitor. */
  private online = true;
  /** Open internet outage (recorded only while tracking is active or idle, never while paused). */
  private outage: { startedAt: number } | null = null;
  public extensionLastSeen = 0;
  public lastSyncAt: number | null = null;
  public lastSyncError: string | null = null;

  constructor(
    private readonly queue: LocalQueue,
    timer?: DayTimer,
  ) {
    super();
    this.timer = timer ?? new DayTimer();
  }

  /** This computer's id and name, added to every app event. */
  setDevice(device: DeviceIdentity): void {
    this.device = device;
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
      this.sessionStartedAt = Date.now();
      this.timer.begin(uid, Date.now());
      this.timer.set('work', Date.now());
      this.tickTimer = setInterval(() => this.tick(), 30_000);
      this.reevaluateFocus();
      if (!this.online) this.openOutage(Date.now());
    }
    this.emitStatus();
  }

  /** Stop tracking (quit or update). `reason` records a quit as an app event. */
  stop(reason?: 'app_quit'): void {
    const now = Date.now();
    this.closeFocus(now);
    this.closeAway(now);
    this.closeAllCalls(now);
    this.closeOutage(now, reason === 'app_quit' ? 'Still offline when the app was closed' : 'Still offline when tracking stopped');
    if (reason && this.state !== 'stopped') this.recordEvent(reason, 'App closed from the tray');
    this.teardown(now);
  }

  /**
   * End the tracker session for `reason` (Stop / Sign out, automatic sign-out, admin).
   * When the session was idle, the idle period is discarded: nothing after the last
   * input is saved, and calls are cut at the same moment. The sign-out is recorded as
   * an app event with this computer's id; a timeout is a period event from the start
   * of the discarded idle time to the sign-out.
   */
  endSession(reason: SessionEndReason, detail: string): void {
    if (this.state === 'stopped') return;
    const now = Date.now();
    const idleFrom = this.state === 'idle' && this.idleStartedAt !== null ? Math.min(this.idleStartedAt, now) : null;
    const cut = idleFrom ?? now;
    this.closeFocus(cut);
    if (this.away?.kind === 'idle') this.away = null; // discarded
    else this.closeAway(now);
    this.closeAllCalls(cut);
    this.closeOutage(now, 'Still offline when the session ended');
    if (reason === 'timeout') this.recordEventAt(END_EVENT[reason], detail, idleFrom ?? now, now);
    else this.recordEvent(END_EVENT[reason], detail);
    this.teardown(cut);
  }

  private teardown(timerEnd: number): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = null;
    this.timer.end(timerEnd);
    this.pauseReason = null;
    this.idleStartedAt = null;
    this.sessionStartedAt = null;
    this.warning = null;
    this.state = 'stopped';
    this.uid = null;
    this.activeSeconds.clear();
    this.online = true; // the connectivity monitor restarts with the next sign-in
    this.emitStatus();
  }

  updateSettings(settings: OrgSettings): void {
    this.settings = settings;
    if (!this.levelOn) this.activeSeconds.clear();
    this.reevaluateFocus();
  }

  get trackerState(): TrackerState {
    return this.state;
  }

  /** True while a call is open (the idle engine uses it for the capped call exemption). */
  get hasCall(): boolean {
    return this.calls.size > 0;
  }

  /** From the idle engine: the "Still here?" countdown appeared or went away. */
  setWarning(warning: IdleWarning | null): void {
    this.warning = warning;
    this.emitStatus();
  }

  private get levelOn(): boolean {
    return this.settings.trackActivityLevel !== false;
  }

  get currentSettings(): OrgSettings {
    return this.settings;
  }

  get isRunning(): boolean {
    return this.state !== 'stopped';
  }

  /** True when the extension reported this browser's tab recently (then no address-bar reading is needed). */
  hasFreshExtensionTab(browser: string): boolean {
    const t = this.tabs.get(browser);
    return !!t && t.source !== 'address_bar' && Date.now() - t.receivedAt < EXTENSION_TAB_FRESH_MS;
  }

  /* ------------------------------ inputs ------------------------------ */

  /** A new foreground window, optionally with the tab read from its address bar. */
  onWindow(snapshot: WindowSnapshot | null, addressBarTab?: TabInfo): void {
    this.lastWindow = snapshot;
    if (addressBarTab) this.tabs.set(addressBarTab.browser, { ...addressBarTab, source: 'address_bar' });
    this.reevaluateFocus();
  }

  /** From the browser extension. */
  onTab(tab: TabInfo): void {
    this.extensionLastSeen = Date.now();
    this.tabs.set(tab.browser, { ...tab, source: 'extension' });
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
      const key = `${c.provider}:${c.detectedBy}:${c.app ?? ''}`;
      seen.add(key);
      // Whether a call ends idle (or postpones it) is decided by the idle engine, with the admin cap.
      if (!this.calls.has(key)) this.calls.set(key, { kind: 'call', key, label: callLabel(c), startedAt: now, call: c });
    }
    for (const [key, open] of this.calls) {
      if (!seen.has(key)) {
        this.emitClosed(open, now);
        this.calls.delete(key);
      }
    }
    this.emitStatus();
  }

  /**
   * From the activity sampler, once a second while there was keyboard/mouse input in
   * the last second. Only the fact "input happened in this second" is kept.
   */
  onInputSample(at: number = Date.now()): void {
    if (this.state !== 'active' || !this.levelOn) return;
    this.activeSeconds.add(Math.floor(at / 1000));
  }

  /**
   * From the connectivity monitor: the internet stopped answering (`at` = first failed
   * check) or answers again. Outages become an `internet_lost` event at the start and
   * an `internet_outage` period at the end.
   */
  onConnectivity(online: boolean, at: number = Date.now()): void {
    if (online === this.online) return;
    this.online = online;
    if (this.state === 'active' || this.state === 'idle') {
      if (!online) this.openOutage(at);
      else this.closeOutage(at, 'Connection restored');
    }
    this.emitStatus();
  }

  /** Latest "seconds since last input" from the idle monitor (used to delay flushing). */
  setInputIdleSeconds(sec: number): void {
    this.inputIdleSec = sec;
  }

  /** From the idle engine: idle started at `idleStartedAt` (back-dated), or ended (now). */
  onIdleChange(isIdle: boolean, idleStartedAt: number): void {
    if (this.state === 'stopped' || this.state === 'paused') return;
    const now = Date.now();
    if (isIdle && this.state !== 'idle') {
      const start = Math.min(Math.max(idleStartedAt, this.focus?.startedAt ?? idleStartedAt), now);
      this.closeFocus(start);
      this.away = { kind: 'idle', key: 'idle', label: 'Idle', startedAt: start };
      this.state = 'idle';
      this.idleStartedAt = start;
      this.timer.set(null, Math.min(idleStartedAt, now));
    } else if (!isIdle && this.state === 'idle') {
      this.closeAway(now);
      this.state = 'active';
      this.idleStartedAt = null;
      this.timer.set('work', now);
      this.reevaluateFocus();
    }
    this.emitStatus();
  }

  /** Pause with a break reason (Q3), until resumed. */
  pause(reason: string): void {
    if (this.state === 'stopped') return;
    const why = (reason || 'Break').trim().slice(0, 60) || 'Break';
    const now = Date.now();
    if (this.state === 'paused') {
      if (why === this.pauseReason) return;
      this.closeAway(now); // reason changed: one pause record per reason
    } else {
      this.closeFocus(now);
      this.closeAway(now);
      this.closeAllCalls(now);
      this.closeOutage(now, 'Still offline when tracking was paused');
    }
    this.away = { kind: 'pause', key: 'pause', label: `Paused · ${why}`, startedAt: now, reason: why };
    this.state = 'paused';
    this.pauseReason = why;
    this.idleStartedAt = null;
    this.timer.set('break', now);
    this.recordEvent('tracking_paused', `Paused: ${why}`);
    this.emitStatus();
  }

  resume(): void {
    if (this.state !== 'paused') return;
    const now = Date.now();
    this.closeAway(now);
    this.state = 'active';
    this.pauseReason = null;
    this.timer.set('work', now);
    this.recordEvent('tracking_resumed', 'Tracking resumed');
    if (!this.online) this.openOutage(now);
    this.reevaluateFocus();
    this.emitStatus();
  }

  /** Queue a point-in-time event (app started, paused, signed out...) for the admin timeline. */
  recordEvent(type: AppEventType, detail: string): void {
    if (!this.uid) return;
    const now = Date.now();
    const data: AppEventRecord = { day: localDay(now), startedAt: now, endedAt: now, durationSec: 0, tz: currentTimeZone(), type, detail, ...this.deviceFields() };
    this.queue.push([{ id: randomUUID(), collection: 'app_events', uid: this.uid, queuedAt: now, data }]);
    this.emit('queued', this.queue.size);
  }

  /** Queue an event dated in the past, or a period event (startedAt..endedAt), for the signed-in user. */
  recordEventAt(type: AppEventType, detail: string, startedAt: number, endedAt: number = startedAt): void {
    if (!this.uid) return;
    const now = Date.now();
    const start = Math.min(startedAt, now);
    const end = Math.max(start, Math.min(endedAt, now));
    const durationSec = Math.min(MAX_EVENT_SEC, Math.round((end - start) / 1000));
    const data: AppEventRecord = { day: localDay(start), startedAt: start, endedAt: end, durationSec, tz: currentTimeZone(), type, detail, ...this.deviceFields() };
    this.queue.push([{ id: randomUUID(), collection: 'app_events', uid: this.uid, queuedAt: now, data }]);
    this.emit('queued', this.queue.size);
  }

  /**
   * Queue an event for a user who may not be signed in now, dated `at` (ms).
   * Used at start-up to report that the previous run was killed.
   */
  recordPastEvent(uid: string, type: AppEventType, detail: string, at: number): void {
    const now = Date.now();
    const when = Math.min(at, now);
    const data: AppEventRecord = { day: localDay(when), startedAt: when, endedAt: when, durationSec: 0, tz: currentTimeZone(), type, detail, ...this.deviceFields() };
    this.queue.push([{ id: randomUUID(), collection: 'app_events', uid, queuedAt: now, data }]);
    this.emit('queued', this.queue.size);
  }

  private deviceFields(): Pick<AppEventRecord, 'deviceId' | 'deviceName'> {
    return this.device ? { deviceId: this.device.id, deviceName: this.device.name } : {};
  }

  /* ------------------------------ status ------------------------------ */

  getStatus(): LiveStatus {
    const current = this.away ?? this.focus;
    const part = this.focus && !this.away ? this.focus.parts?.get(this.focus.partKey ?? '') : undefined;
    return {
      state: this.state,
      current: current ? (part?.title && current.kind === 'browser' ? `${current.label} · ${part.title}` : current.label) : null,
      currentSince: current?.startedAt ?? null,
      activeCalls: [...this.calls.values()].map((c) => ({
        provider: c.call!.provider,
        detectedBy: c.call!.detectedBy,
        since: c.startedAt,
        title: c.call!.title,
        ...(c.call!.app ? { app: c.call!.app } : {}),
      })),
      online: this.online,
      pauseReason: this.pauseReason,
      sessionStartedAt: this.sessionStartedAt,
      timer: this.timer.snapshot(Date.now()),
      warning: this.warning,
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
    const now = Date.now();
    if (this.focus && target && this.focus.key === target.key) {
      // Same app / same site: only the title or page changed. Keep the session.
      if (target.part && target.part.key !== this.focus.partKey) {
        this.switchPart(this.focus, target.part, now);
        this.emitStatus();
      }
      return;
    }
    this.closeFocus(now);
    if (target) {
      const { part, ...rest } = target;
      this.focus = { ...rest, startedAt: now, parts: new Map() };
      if (part) this.switchPart(this.focus, part, now);
    }
    this.emitStatus();
  }

  private switchPart(open: OpenSession, part: NonNullable<Target['part']>, now: number): void {
    const parts = open.parts ?? (open.parts = new Map());
    if (open.partKey && open.partSince !== undefined) {
      const current = parts.get(open.partKey);
      if (current) current.ms += now - open.partSince;
    }
    if (!parts.has(part.key)) parts.set(part.key, { title: part.title, url: part.url, ms: 0 });
    else if (part.title) parts.get(part.key)!.title = part.title; // keep the latest title for a page
    open.partKey = part.key;
    open.partSince = now;
  }

  private computeTarget(): Target | null {
    const w = this.lastWindow;
    if (!w) return null;
    const s = this.settings;
    if (s.excludedApps.map((a) => a.toLowerCase()).includes(w.processName)) return null;

    const browser = BROWSER_PROCESSES[w.processName];
    if (browser && s.trackBrowser) {
      const tab = this.tabs.get(browser);
      const fresh = tab && Date.now() - tab.receivedAt < (tab.source === 'address_bar' ? ADDRESS_BAR_FRESH_MS : EXTENSION_TAB_FRESH_MS);
      if (tab && fresh) {
        const domain = domainOf(tab.url);
        if (!domain) return null; // new tab page, settings pages, etc.
        if (s.excludedDomains.some((d) => domain === d || domain.endsWith(`.${d}`))) return null;
        const domainOnly = s.urlMode === 'domain';
        const title = domainOnly ? '' : tab.title || cleanBrowserTitle(w.title);
        const url = domainOnly ? domain : tab.url;
        return {
          kind: 'browser',
          key: `browser:${browser}:${domain}`,
          label: `${w.appName} - ${domain}`,
          browser: { browser, domain, source: tab.source ?? 'extension' },
          part: { key: url, title, url },
        };
      }
      // No address available: still browser time, described by the page title.
      const title = cleanBrowserTitle(w.title);
      return {
        kind: 'browser',
        key: `browser:${browser}:`,
        label: w.appName,
        browser: { browser, domain: '', source: 'window_title' },
        part: { key: title, title: s.urlMode === 'domain' ? '' : title, url: '' },
      };
    }
    if (!s.trackApps) return null;
    return {
      kind: 'app',
      key: `app:${w.processName}`,
      label: w.appName,
      app: { appName: w.appName, exePath: w.exePath },
      part: { key: w.title, title: w.title, url: '' },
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
      // Continue with the same app/page in a fresh piece.
      const current = open.partKey ? open.parts?.get(open.partKey) : undefined;
      const next: OpenSession = { ...open, startedAt: now, parts: new Map(), partKey: undefined, partSince: undefined };
      if (current && open.partKey) this.switchPart(next, { key: open.partKey, title: current.title, url: current.url }, now);
      return next;
    };
    this.focus = splitIfDue(this.focus);
    this.away = splitIfDue(this.away);
    for (const [key, open] of this.calls) this.calls.set(key, splitIfDue(open)!);
    this.pruneActiveSeconds(now);
    this.emitStatus();
  }

  /** Forget input seconds older than every open session (they can no longer be used). */
  private pruneActiveSeconds(now: number): void {
    const starts = [now, ...(this.focus ? [this.focus.startedAt] : []), ...[...this.calls.values()].map((c) => c.startedAt)];
    const oldest = Math.floor(Math.min(...starts) / 1000);
    for (const sec of this.activeSeconds) if (sec < oldest) this.activeSeconds.delete(sec);
  }

  /** Active input seconds in [startedAt, endedAt), in total and per minute from startedAt. */
  private activityBetween(startedAt: number, endedAt: number): { activeSec: number; activeMinutes: number[] } {
    const minutes = new Array<number>(Math.max(1, Math.ceil((endedAt - startedAt) / 60_000))).fill(0);
    let activeSec = 0;
    for (const sec of this.activeSeconds) {
      const ms = sec * 1000;
      if (ms < startedAt || ms >= endedAt) continue;
      activeSec++;
      minutes[Math.floor((ms - startedAt) / 60_000)]++;
    }
    return { activeSec, activeMinutes: minutes };
  }

  private openOutage(at: number): void {
    if (this.outage) return;
    this.outage = { startedAt: at };
    this.recordEventAt('internet_lost', 'The internet stopped answering', at);
  }

  private closeOutage(at: number, detail: string): void {
    if (!this.outage) return;
    const { startedAt } = this.outage;
    this.outage = null;
    this.recordEventAt('internet_outage', detail, startedAt, at);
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

  /** Time per title/page up to `endAt`, longest first. */
  private finalParts(open: OpenSession, endAt: number): Part[] {
    if (!open.parts) return [];
    const running = open.partSince !== undefined ? Math.max(0, endAt - open.partSince) : 0;
    return [...open.parts.entries()]
      .map(([key, p]) => ({ ...p, ms: p.ms + (key === open.partKey ? running : 0) }))
      .filter((p) => p.ms >= 1000)
      .sort((a, b) => b.ms - a.ms);
  }

  /** Turn a finished session into Firestore records, split at local midnight. */
  private emitClosed(open: OpenSession, endAt: number): void {
    if (!this.uid) return;
    if (endAt - open.startedAt < MIN_SESSION_MS) return;
    const parts = this.finalParts(open, endAt);
    const total = endAt - open.startedAt;
    const items: QueueItem[] = [];
    let start = open.startedAt;
    while (start < endAt) {
      const end = Math.min(endAt, nextMidnight(start));
      // Rare midnight split: share the title/page times out in proportion.
      const share = (end - start) / total;
      items.push(...this.buildRecords(open, start, end, share === 1 ? parts : parts.map((p) => ({ ...p, ms: p.ms * share }))));
      start = end;
    }
    this.queue.push(items);
    this.emit('queued', this.queue.size);
  }

  private buildRecords(open: OpenSession, startedAt: number, endedAt: number, parts: Part[]): QueueItem[] {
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
    const sec = (ms: number) => Math.max(1, Math.round(ms / 1000));
    const top = parts[0];

    // Activity level on every app, browser and call record.
    const level = this.levelOn && (open.kind === 'app' || open.kind === 'browser' || open.kind === 'call') ? this.activityBetween(startedAt, endedAt) : null;

    if (open.kind === 'app' && open.app) {
      const id = randomUUID();
      const data: AppLogRecord = {
        ...base,
        ...open.app,
        windowTitle: top?.title ?? '',
        titles: parts.slice(0, MAX_TITLES).map((p) => ({ title: p.title.slice(0, 300), sec: sec(p.ms) })),
      };
      items.push({ id, collection: 'application_logs', uid, queuedAt, data });
      items.push(activity('app', { refCollection: 'application_logs', refId: id, ...level }));
    } else if (open.kind === 'browser' && open.browser) {
      const id = randomUUID();
      const domainOnly = this.settings.urlMode === 'domain';
      const data: BrowserLogRecord = {
        ...base,
        browser: open.browser.browser,
        domain: open.browser.domain,
        source: open.browser.source,
        url: top?.url ?? '',
        pageTitle: top?.title ?? '',
        ...(domainOnly ? {} : { pages: parts.slice(0, MAX_PAGES).map((p) => ({ url: p.url.slice(0, 2000), title: p.title.slice(0, 300), sec: sec(p.ms) })) }),
      };
      items.push({ id, collection: 'browser_logs', uid, queuedAt, data });
      items.push(activity('browser', { refCollection: 'browser_logs', refId: id, ...level }));
    } else if (open.kind === 'call' && open.call) {
      const id = randomUUID();
      const data: CallRecord = { ...base, ...open.call };
      items.push({ id, collection: 'calls', uid, queuedAt, data });
      items.push(activity('call', { refCollection: 'calls', refId: id, ...level }));
    } else if (open.kind === 'pause') {
      items.push(activity('pause', open.reason ? { reason: open.reason } : {}));
    } else if (open.kind === 'idle') {
      items.push(activity('idle'));
    }
    return items;
  }
}
