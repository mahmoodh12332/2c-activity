import type { OrgSettings } from './types';

/** Single company for the MVP. Every document carries this orgId. */
export const ORG_ID = 'main';

/** Bump when the consent text changes; users must accept again. */
export const CONSENT_VERSION = 4;

/** Local port the browser extension posts to (127.0.0.1 only). */
export const BRIDGE_PORT = 47615;

/** Browser executables on Windows → short browser name. */
export const BROWSER_PROCESSES: Record<string, string> = {
  'chrome.exe': 'chrome',
  'msedge.exe': 'edge',
};

export const DEFAULT_SETTINGS: OrgSettings = {
  idleThresholdSec: 300,
  trackApps: true,
  trackBrowser: true,
  trackCalls: true,
  urlMode: 'full',
  excludedApps: [],
  excludedDomains: [],
  syncIntervalSec: 60,
  retentionDays: 90,
  callPatterns: {
    zoomProcesses: ['zoom.exe'],
    zoomMeetingWindow: '^(zoom meeting|zoom webinar|meeting controls|zoom share)',
    ringcentralProcesses: ['ringcentral.exe', 'ringcentral meetings.exe', 'ringcentral video.exe'],
    ringcentralCallWindow: '(ringcentral video|meeting|on call|call with|ongoing call)',
    ringcentralWebHosts: ['app.ringcentral.com', 'v.ringcentral.com', 'video.ringcentral.com'],
  },
  workHours: { start: '09:00', end: '18:00', days: [1, 2, 3, 4, 5], timeZone: 'Asia/Karachi' },
  offlineAlertMinutes: 20,
  enforceLaunchAtLogin: true,
  allowQuit: true,
  allowedExtensionIds: [],
  logoffWarningSec: 60,
  callExemptionMaxMin: 120,
  breakReasons: ['Break', 'Lunch', 'Meeting (offline)', 'Other'],
  trackActivityLevel: true,
};

/** Merge stored settings over the defaults (older documents may lack newer fields). */
export function mergeSettings(data: Partial<OrgSettings> | null | undefined): OrgSettings {
  const d = data ?? {};
  return {
    ...DEFAULT_SETTINGS,
    ...d,
    callPatterns: { ...DEFAULT_SETTINGS.callPatterns, ...(d.callPatterns ?? {}) },
    workHours: { ...DEFAULT_SETTINGS.workHours, ...(d.workHours ?? {}) },
    breakReasons: Array.isArray(d.breakReasons) && d.breakReasons.length ? d.breakReasons : DEFAULT_SETTINGS.breakReasons,
  };
}

export const CONSENT_TEXT = `Activity Monitor Pro records your work activity on this computer while tracking is on:

• The name and window title of the application you are using, and for how long.
• The full web address (URL) and page title of the active browser tab, through the company browser extension.
• Whether the keyboard or mouse was used in each second, shown as an activity level. Which keys you press and what you type are never recorded.
• When you are in a call, and how long it lasts: Zoom and RingCentral calls, and times when another program (for example Teams or a browser) is using the microphone, with that program's name. Calls are never joined, recorded or listened to.
• When the computer is idle, locked or asleep, and when the internet connection drops and comes back.
• When you sign in and out, pause (with the reason you choose) and resume, and the name of the computer you use.

The work timer starts when you sign in. After a set time without keyboard or mouse input, a "Still here?" warning appears; if nobody answers, you are signed out and the time since your last input is not counted. Locking the computer, sleep, or signing out of Windows also signs you out of the app (the computer itself is never locked by this app).

To keep tracking reliable, the app adds a small scheduled task for your Windows account that restarts it if it is closed unexpectedly. If the app is closed from Task Manager or crashes, your administrator is told. Uninstalling the app removes the task.

It does NOT record screenshots, keystrokes, call audio or video, or the contents of documents.

You can pause tracking at any time from the app window or the tray icon. Records are kept for 90 days and are visible to you and to company administrators. Records cannot be edited or deleted by employees.`;
