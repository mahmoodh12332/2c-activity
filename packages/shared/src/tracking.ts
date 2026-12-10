// Pure helpers for Session 4 tracking data (activity level, calls, internet outages).
// Firebase-free: used by the desktop app and the admin web, unit-tested in tracking.test.ts.

import type { CallDetectedBy, CallProvider } from './types';

/** Activity level in percent (0-100) from active input seconds over tracked seconds; null when nothing was measured. */
export function activityLevel(activeSec: number, trackedSec: number): number | null {
  if (!(trackedSec > 0)) return null;
  return Math.max(0, Math.min(100, Math.round((activeSec / trackedSec) * 100)));
}

/** "64%" or "-" when there is no measurement. */
export function formatLevel(level: number | null): string {
  return level === null ? '-' : `${level}%`;
}

/** A record that may carry an activity measurement (older records have none). */
export interface MeasuredRecord {
  type?: string;
  durationSec: number;
  activeSec?: number;
}

/**
 * Sum active and tracked seconds over focus records (app and browser) that carry a
 * measurement. Calls run alongside focus time, so they are left out (no double counting).
 */
export function sumActivity(records: Iterable<MeasuredRecord>): { activeSec: number; trackedSec: number } {
  let activeSec = 0;
  let trackedSec = 0;
  for (const r of records) {
    if ((r.type !== 'app' && r.type !== 'browser') || typeof r.activeSec !== 'number') continue;
    activeSec += r.activeSec;
    trackedSec += r.durationSec;
  }
  return { activeSec, trackedSec };
}

const KNOWN_APPS: Record<string, string> = {
  'zoom.exe': 'Zoom',
  'ms-teams.exe': 'Microsoft Teams',
  'teams.exe': 'Microsoft Teams',
  msteams: 'Microsoft Teams',
  'chrome.exe': 'Google Chrome',
  'msedge.exe': 'Microsoft Edge',
  'firefox.exe': 'Firefox',
  'slack.exe': 'Slack',
  'skype.exe': 'Skype',
  'webex.exe': 'Webex',
  'ciscocollabhost.exe': 'Webex',
  'ringcentral.exe': 'RingCentral',
  '5319275a.whatsappdesktop': 'WhatsApp',
  'microsoft.windowssoundrecorder': 'Sound Recorder',
};

/** Friendly program name from an exe name ("zoom.exe") or a Store package name ("MSTeams"). */
export function prettyProgramName(id: string): string {
  const key = id.trim().toLowerCase();
  if (KNOWN_APPS[key]) return KNOWN_APPS[key];
  const base = id.trim().replace(/\.exe$/i, '');
  // Store packages look like "Publisher.AppName": keep the last part.
  const last = base.includes('.') ? base.split('.').pop()! : base;
  return last ? last.charAt(0).toUpperCase() + last.slice(1) : 'Unknown program';
}

export function callProviderLabel(provider?: CallProvider | string, app?: string): string {
  if (provider === 'zoom') return 'Zoom';
  if (provider === 'ringcentral') return 'RingCentral';
  return app || 'Other';
}

export function callDetectedByLabel(by?: CallDetectedBy | string): string {
  switch (by) {
    case 'window':
      return 'Call window';
    case 'process':
      return 'Program running';
    case 'extension':
      return 'Browser extension';
    case 'microphone':
      return 'Microphone in use';
    default:
      return by ?? '';
  }
}

/** An app_events row reduced to what the outage view needs (ms timestamps). */
export interface ConnectivityEvent {
  id: string;
  type?: string;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  detail?: string;
}

export interface Outage {
  id: string;
  startedAt: number;
  /** null when the end was never recorded (the app was closed or crashed while offline). */
  endedAt: number | null;
  durationSec: number | null;
  detail: string;
}

/**
 * Internet outages from app events: every `internet_outage` period, plus any
 * `internet_lost` that no period covers (its end was never recorded). Oldest first.
 */
export function outagesFromEvents(events: Iterable<ConnectivityEvent>): Outage[] {
  const periods: Outage[] = [];
  const lost: ConnectivityEvent[] = [];
  for (const e of events) {
    if (e.type === 'internet_outage') {
      periods.push({ id: e.id, startedAt: e.startedAt, endedAt: e.endedAt, durationSec: e.durationSec, detail: e.detail ?? '' });
    } else if (e.type === 'internet_lost') {
      lost.push(e);
    }
  }
  // A period starts at the same moment as its "lost" event (allow 1 s of rounding).
  const covered = (l: ConnectivityEvent) => periods.some((p) => Math.abs(p.startedAt - l.startedAt) <= 1000);
  const open: Outage[] = lost
    .filter((l) => !covered(l))
    .map((l) => ({ id: l.id, startedAt: l.startedAt, endedAt: null, durationSec: null, detail: 'End not recorded (the app was closed or stopped while offline)' }));
  return [...periods, ...open].sort((a, b) => a.startedAt - b.startedAt);
}
