// Session 5: session events, sign-out reasons and work-hours maths.
// Firebase-free: used by the desktop app and the admin web, unit-tested in sessions.test.ts.

import type { AppEventType, SessionEndReason, WorkHours } from './types';

/** Admin-facing label of every app event type. */
export const EVENT_LABELS: Record<AppEventType, string> = {
  app_started: 'App started',
  app_quit: 'App closed',
  signed_in: 'Signed in',
  signed_out: 'Signed out',
  tracking_paused: 'Paused',
  tracking_resumed: 'Resumed',
  consent_accepted: 'Consent accepted',
  app_killed: 'App closed unexpectedly',
  internet_lost: 'Internet lost',
  internet_outage: 'Internet outage',
  session_timeout: 'Signed out: no activity',
  session_locked: 'Signed out: screen locked',
  session_sleep: 'Signed out: computer asleep',
  session_os_logoff: 'Signed out: Windows shut down',
  session_ended_remotely: 'Session ended by admin',
  device_revoked: 'Computer removed by admin',
};

export function eventLabel(type?: string): string {
  return (type && EVENT_LABELS[type as AppEventType]) || type || '';
}

/** Event types shown in the admin Sessions tab (sign-ins, sign-outs, tamper and internet events; not pauses). */
export const SESSION_EVENT_TYPES: AppEventType[] = [
  'app_started',
  'signed_in',
  'signed_out',
  'session_timeout',
  'session_locked',
  'session_sleep',
  'session_os_logoff',
  'session_ended_remotely',
  'device_revoked',
  'app_quit',
  'app_killed',
  'internet_lost',
  'internet_outage',
];

export type SessionEventGroup = 'all' | 'sign_in_out' | 'automatic' | 'admin' | 'app' | 'internet';

/** Filter groups for the Sessions tab. */
export const SESSION_EVENT_GROUPS: { key: SessionEventGroup; label: string; types: AppEventType[] }[] = [
  { key: 'all', label: 'All', types: SESSION_EVENT_TYPES },
  { key: 'sign_in_out', label: 'Sign-ins and sign-outs', types: ['app_started', 'signed_in', 'signed_out'] },
  { key: 'automatic', label: 'Automatic sign-outs', types: ['session_timeout', 'session_locked', 'session_sleep', 'session_os_logoff'] },
  { key: 'admin', label: 'Admin actions', types: ['session_ended_remotely', 'device_revoked'] },
  { key: 'app', label: 'App closed', types: ['app_quit', 'app_killed'] },
  { key: 'internet', label: 'Internet', types: ['internet_lost', 'internet_outage'] },
];

export function isSessionEvent(type?: string): boolean {
  return SESSION_EVENT_TYPES.includes(type as AppEventType);
}

/** The app event recorded when a tracker session ends for `reason`. */
export const END_EVENT: Record<SessionEndReason, AppEventType> = {
  signed_out: 'signed_out',
  timeout: 'session_timeout',
  locked: 'session_locked',
  sleep: 'session_sleep',
  os_logoff: 'session_os_logoff',
  remote: 'session_ended_remotely',
  device_revoked: 'device_revoked',
};

/** Sentence shown on the sign-in window after an automatic or remote sign-out. */
export function signedOutNotice(reason: SessionEndReason, idleMinutes?: number): string {
  switch (reason) {
    case 'timeout':
      return `You were signed out after ${idleMinutes ?? 'several'} minutes without keyboard or mouse input. That idle time was not counted.`;
    case 'locked':
      return 'You were signed out because the computer was locked.';
    case 'sleep':
      return 'You were signed out because the computer went to sleep.';
    case 'os_logoff':
      return 'You were signed out because Windows was signing out or shutting down.';
    case 'remote':
      return 'Your administrator ended your session.';
    case 'device_revoked':
      return 'Your administrator removed this computer from your account. Contact your administrator to use it again.';
    default:
      return '';
  }
}

/** Why someone is offline, for the admin Team page ("Doing now"). */
export function offlineReasonLabel(reason?: string): string | null {
  switch (reason) {
    case 'quit':
      return 'Closed the app';
    case 'signed_out':
      return 'Signed out';
    case 'updating':
      return 'Installing an update';
    case 'no_heartbeat':
      return 'Stopped reporting';
    case 'timeout':
      return 'Signed out: no activity';
    case 'locked':
      return 'Signed out: screen locked';
    case 'sleep':
      return 'Signed out: computer asleep';
    case 'os_logoff':
      return 'Signed out: Windows shut down';
    case 'remote':
      return 'Session ended by admin';
    case 'device_revoked':
      return 'Computer removed by admin';
    default:
      return null;
  }
}

/* ------------------------------ work hours (Q5) ------------------------------ */

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const formatters = new Map<string, Intl.DateTimeFormat>();

/** Weekday (0-6) and seconds since local midnight of a moment in an IANA time zone. */
export function zonedClock(ms: number, timeZone: string): { weekday: number; secOfDay: number } {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    formatters.set(timeZone, f);
  }
  const parts = f.formatToParts(ms);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '0';
  return {
    weekday: WEEKDAYS.indexOf(get('weekday')),
    secOfDay: Number(get('hour')) * 3600 + Number(get('minute')) * 60 + Number(get('second')),
  };
}

const hhmmToSec = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return ((h || 0) * 60 + (m || 0)) * 60;
};

/**
 * Seconds of [startMs, endMs) that fall outside work hours (days, start-end, in the
 * work-hours time zone). One time-zone lookup per record; a DST change inside a
 * record is ignored (records are at most a few hours long).
 */
export function afterHoursSec(startMs: number, endMs: number, wh: WorkHours): number {
  const total = Math.max(0, Math.round((endMs - startMs) / 1000));
  if (total === 0) return 0;
  let tz = wh.timeZone;
  let clock: { weekday: number; secOfDay: number };
  try {
    clock = zonedClock(startMs, tz);
  } catch {
    tz = 'UTC';
    clock = zonedClock(startMs, tz);
  }
  const open = hhmmToSec(wh.start);
  const close = hhmmToSec(wh.end);
  let weekday = clock.weekday;
  let pos = clock.secOfDay;
  let left = total;
  let outside = 0;
  while (left > 0) {
    const piece = Math.min(left, 86_400 - pos);
    if (!wh.days.includes(weekday) || close <= open) {
      outside += piece;
    } else {
      const inside = Math.max(0, Math.min(pos + piece, close) - Math.max(pos, open));
      outside += piece - inside;
    }
    left -= piece;
    pos = 0;
    weekday = (weekday + 1) % 7;
  }
  return outside;
}
