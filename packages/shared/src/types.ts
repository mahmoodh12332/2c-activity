import type { Timestamp } from 'firebase/firestore';

export type Role = 'employee' | 'admin';
export type UserStatus = 'active' | 'paused' | 'idle' | 'offline';
export type ActivityType = 'app' | 'browser' | 'call' | 'idle' | 'pause';
/** 'other' = a call found only because some other app (Teams, a browser...) is using the microphone. */
export type CallProvider = 'zoom' | 'ringcentral' | 'other';
/** 'microphone' = Windows reports the microphone in use (CapabilityAccessManager), no other sign of a call. */
export type CallDetectedBy = 'process' | 'window' | 'extension' | 'microphone';
export type UrlMode = 'full' | 'domain';
export type LogCollection = 'activities' | 'application_logs' | 'browser_logs' | 'calls' | 'app_events';
export type AppEventType =
  | 'app_started'
  | 'app_quit'
  | 'signed_in'
  | 'signed_out'
  | 'tracking_paused'
  | 'tracking_resumed'
  | 'consent_accepted'
  /** The previous run ended without a clean exit (killed in Task Manager, crashed, or power lost). */
  | 'app_killed'
  /** The internet stopped answering (point in time: when the outage started). */
  | 'internet_lost'
  /** A finished outage: startedAt..endedAt; `detail` says how it ended (restored, paused, signed out). */
  | 'internet_outage'
  /** Automatic sign-out after no keyboard/mouse input: startedAt = last input, endedAt = sign-out (that idle time is not counted). */
  | 'session_timeout'
  /** Signed out because the screen was locked (Windows also locks when another user signs in). */
  | 'session_locked'
  /** Signed out because the PC went to sleep (sleep, hibernate, lid closed). */
  | 'session_sleep'
  /** Signed out because Windows was signing out, restarting or shutting down. */
  | 'session_os_logoff'
  /** An admin ended the session from the admin panel. */
  | 'session_ended_remotely'
  /** An admin removed this computer from the user's account. */
  | 'device_revoked';
export type AlertType = 'went_offline' | 'not_started' | 'app_killed' | 'inactive_logoff';

/** Why a tracker session ended (Session 5). Stored as users/{uid}.offlineReason too. */
export type SessionEndReason = 'signed_out' | 'timeout' | 'locked' | 'sleep' | 'os_logoff' | 'remote' | 'device_revoked';

/** users/{uid}.devices[deviceId]: a computer this user has signed in on (written by the desktop heartbeat). */
export interface DeviceInfo {
  /** Windows computer name. */
  name: string;
  appVersion?: string;
  firstSeenAt?: Timestamp;
  lastSeenAt?: Timestamp;
}

/** users/{uid}.endSession: an admin asked to end this user's session (Cloud Function only). */
export interface EndSessionRequest {
  at: Timestamp;
  by: string;
  byEmail?: string;
  /** null = every computer. */
  deviceId: string | null;
}

/** users/{uid} */
export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: Role;
  orgId: string;
  status: UserStatus;
  lastSeenAt?: Timestamp | null;
  consentAcceptedAt?: Timestamp | null;
  consentVersion?: number;
  appVersion?: string;
  disabled?: boolean;
  /** Short human label of what the user is doing now, e.g. "Chrome - github.com". */
  currentActivity?: string;
  /** IANA time zone of the user's computer, e.g. "Asia/Karachi". */
  timeZone?: string;
  /** Why the user is offline, when known: "quit", "updating", or a SessionEndReason ("signed_out", "timeout", "locked"...). */
  offlineReason?: string;
  /** Break reason while paused (Session 5). */
  pauseReason?: string;
  /** Computers this user signed in on, by device id (desktop heartbeat). */
  devices?: Record<string, DeviceInfo>;
  /** Device the heartbeat came from last. */
  currentDeviceId?: string;
  /** Device ids an admin removed: they cannot be used to sign in (Cloud Function only). */
  revokedDevices?: string[];
  /** Latest remote "end session" request (Cloud Function only). */
  endSession?: EndSessionRequest | null;
  createdAt?: Timestamp;
}

export interface CallPatterns {
  /** Lower-case process names (Windows) for Zoom. */
  zoomProcesses: string[];
  /** Regex (case-insensitive) matched against Zoom window titles that mean a meeting is live. */
  zoomMeetingWindow: string;
  ringcentralProcesses: string[];
  ringcentralCallWindow: string;
  /** Host names of RingCentral in the browser; the extension watches these tabs. */
  ringcentralWebHosts: string[];
}

/** settings/main */
export interface OrgSettings {
  idleThresholdSec: number;
  trackApps: boolean;
  trackBrowser: boolean;
  trackCalls: boolean;
  urlMode: UrlMode;
  /** Lower-case process names, e.g. "keepass.exe". */
  excludedApps: string[];
  /** Domains, e.g. "bank.example.com". Subdomains are excluded too. */
  excludedDomains: string[];
  syncIntervalSec: number;
  retentionDays: number;
  callPatterns: CallPatterns;
  /** Working hours used for alerts ("HH:MM", 24 h) in workHours.timeZone. */
  workHours: WorkHours;
  /** Alert admins when a user's app stops reporting for this long during work hours. */
  offlineAlertMinutes: number;
  /** Turn on "start with Windows" on every desktop app. */
  enforceLaunchAtLogin: boolean;
  /** Show "Quit" in the tray menu. When off, employees can only pause. */
  allowQuit: boolean;
  /** Browser extension IDs the desktop app accepts (empty = any extension). */
  allowedExtensionIds: string[];
  /** Length of the "Still here?" countdown shown at the idle threshold, before the automatic sign-out. */
  logoffWarningSec: number;
  /** A call (Zoom, RingCentral, or a program using the microphone) postpones the idle warning, for at most this many minutes after the last input. 0 = calls don't postpone it. */
  callExemptionMaxMin: number;
  /** Reasons offered when an employee pauses (Q3). */
  breakReasons: string[];
  /** Record the activity level (seconds with keyboard/mouse input). Off = the sampler is stopped and records carry no activeSec. */
  trackActivityLevel: boolean;
  updatedAt?: Timestamp;
  updatedBy?: string;
}

export interface WorkHours {
  start: string;
  end: string;
  /** 0 = Sunday … 6 = Saturday. */
  days: number[];
  timeZone: string;
}

/** alerts/{id} — written by Cloud Functions, resolved by admins. */
export interface AlertDoc {
  type: AlertType;
  userId: string;
  orgId: string;
  day: string;
  message: string;
  createdAt: Timestamp;
  resolved: boolean;
  resolvedAt?: Timestamp | null;
  resolvedBy?: string | null;
}

/** audit_logs/{id} — written by Cloud Functions only. */
export interface AuditLog {
  action: string;
  actorUid: string;
  actorEmail?: string;
  targetUid?: string;
  targetEmail?: string;
  details?: Record<string, unknown>;
  orgId: string;
  day: string;
  createdAt: Timestamp;
}

export interface SummaryTotals {
  app: number;
  browser: number;
  call: number;
  idle: number;
  pause: number;
}

/** daily_summaries/{uid}_{day} — written by Cloud Functions only. */
export interface DailySummary {
  userId: string;
  orgId: string;
  day: string;
  totals: SummaryTotals;
  /** Seconds per application name (keys sanitised: no dots or slashes). */
  apps: Record<string, number>;
  /** Seconds per domain (keys sanitised). */
  domains: Record<string, number>;
  updatedAt?: Timestamp;
}

/* ---------- Shapes that cross the Electron IPC boundary (plain JSON, ms timestamps) ---------- */

interface LogBase {
  day: string;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  /** IANA time zone of the computer when the record was made. */
  tz?: string;
}

export interface ActivityRecord extends LogBase {
  type: ActivityType;
  label: string;
  refCollection?: LogCollection;
  refId?: string;
  /**
   * Activity level (app, browser and call records): seconds of this record in which
   * there was any keyboard or mouse input. Never key content, never key counts.
   */
  activeSec?: number;
  /** Active seconds in each minute of the record, from startedAt (0-60; the last minute may be partial). */
  activeMinutes?: number[];
  /** Pause records: the break reason chosen by the employee. */
  reason?: string;
}
export interface TitleTime {
  title: string;
  sec: number;
}
export interface PageTime {
  url: string;
  title: string;
  sec: number;
}
/** Where a website address came from. */
export type UrlSource = 'extension' | 'address_bar' | 'window_title';

export interface AppLogRecord extends LogBase {
  appName: string;
  exePath: string;
  /** The title the window showed longest during the session. */
  windowTitle: string;
  /** Every window title seen in the session, longest first (max 10). */
  titles?: TitleTime[];
}
export interface BrowserLogRecord extends LogBase {
  browser: string;
  /** Page the user spent longest on during the session ('' if unknown). */
  url: string;
  domain: string;
  pageTitle: string;
  /** Pages visited on this site in the session, longest first (max 15). */
  pages?: PageTime[];
  source?: UrlSource;
}
export interface CallRecord extends LogBase {
  provider: CallProvider;
  detectedBy: CallDetectedBy;
  title: string;
  /** Microphone calls: the program using the microphone, e.g. "Microsoft Teams" (never a path). */
  app?: string;
}

/** A point-in-time event (startedAt = endedAt, durationSec = 0), or a period (internet_outage, session_timeout). */
export interface AppEventRecord extends LogBase {
  type: AppEventType;
  detail: string;
  /** Computer the event happened on (Session 5): random id kept in the app-data folder, and the Windows computer name. */
  deviceId?: string;
  deviceName?: string;
}

export interface QueueItem {
  /** Firestore document id, generated on the device so retries are idempotent. */
  id: string;
  collection: LogCollection;
  /** Auth uid of the user who was signed in when the item was recorded. */
  uid: string;
  data: ActivityRecord | AppLogRecord | BrowserLogRecord | CallRecord | AppEventRecord;
  queuedAt: number;
}

export type TrackerState = 'stopped' | 'active' | 'idle' | 'paused';

/** The desktop timer: time worked and on break today on this computer (Session 5). */
export interface TimerSnapshot {
  /** Local day the totals belong to. */
  day: string;
  /** Finished work time today, not counting the running stretch. */
  workedMs: number;
  breakMs: number;
  /** What is running now: work (tracking), a break (paused), or nothing (idle or stopped). */
  mode: 'work' | 'break' | null;
  /** When the running stretch started (ms); add now - since to the total for `mode`. */
  since: number | null;
}

/** The idle warning shown before an automatic sign-out. */
export interface IdleWarning {
  /** Last keyboard/mouse input (ms). */
  lastInputAt: number;
  /** Sign-out happens at this time (ms) unless there is input or "Still here" is pressed. */
  endsAt: number;
}

export interface LiveStatus {
  state: TrackerState;
  /** Label of the open session, e.g. "Visual Studio Code". */
  current: string | null;
  currentSince: number | null;
  activeCalls: { provider: CallProvider; detectedBy: CallDetectedBy; since: number; title: string; app?: string }[];
  /** False while the internet is unreachable (tracking keeps going; records wait in the queue). */
  online: boolean;
  /** Break reason while paused. */
  pauseReason: string | null;
  /** When the current tracker session started (sign-in), ms. */
  sessionStartedAt: number | null;
  timer: TimerSnapshot;
  /** Set while the "Still here?" countdown is showing. */
  warning: IdleWarning | null;
  queueSize: number;
  extensionConnected: boolean;
  lastSyncAt: number | null;
  lastSyncError: string | null;
}
