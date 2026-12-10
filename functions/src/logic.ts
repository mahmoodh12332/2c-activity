// Pure helpers (no Firebase), unit-tested in logic.test.ts.

export interface WorkHours {
  start: string; // "HH:MM"
  end: string; // "HH:MM"
  days: number[]; // 0 = Sunday ... 6 = Saturday
  timeZone: string; // IANA
}

/** Map keys used in FieldValue paths cannot contain "." or "/". */
export function summaryKey(name: unknown): string {
  return String(name || 'unknown').replace(/[./\\[\]*~]/g, '_').slice(0, 120);
}

/** Weekday (0-6), minutes since midnight and "YYYY-MM-DD" for a moment in a time zone. */
export function zonedParts(ms: number, timeZone: string): { weekday: number; minutes: number; day: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(ms);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return {
    weekday: weekdays.indexOf(get('weekday')),
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
    day: `${get('year')}-${get('month')}-${get('day')}`,
  };
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function workDayKey(ms: number, timeZone: string): string {
  return zonedParts(ms, timeZone).day;
}

export function isWithinWorkHours(ms: number, wh: WorkHours): boolean {
  const p = zonedParts(ms, wh.timeZone);
  if (!wh.days.includes(p.weekday)) return false;
  return p.minutes >= toMinutes(wh.start) && p.minutes < toMinutes(wh.end);
}

/** Minutes since work started today (negative before start). */
export function minutesSinceStart(ms: number, wh: WorkHours): number {
  return zonedParts(ms, wh.timeZone).minutes - toMinutes(wh.start);
}

/** Alert text when the desktop app reports that its previous run was killed (tamper). */
export function appKilledMessage(who: string, detail: unknown, at: number, timeZone: string): string {
  const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(at));
  const extra = typeof detail === 'string' && detail.trim() ? ` ${detail.trim().slice(0, 300)}` : '';
  return `${who}'s app was closed unexpectedly around ${time}.${extra}`;
}

/** Alert text for an automatic sign-out after no keyboard/mouse input (Session 5). */
export function inactiveLogoffMessage(who: string, lastInputAt: number, signedOutAt: number, timeZone: string): string {
  const fmt = (ms: number) => new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));
  const minutes = Math.max(1, Math.round((signedOutAt - lastInputAt) / 60_000));
  return `${who} was signed out for inactivity at ${fmt(signedOutAt)}: no keyboard or mouse input for ${minutes} min (since ${fmt(lastInputAt)}).`;
}

/** Why a user went offline, for the "went offline" alert. */
export function offlineReasonText(reason: unknown): string {
  switch (reason) {
    case 'quit':
      return 'closed the app';
    case 'signed_out':
      return 'signed out';
    case 'timeout':
      return 'was signed out for inactivity';
    case 'locked':
      return 'locked the computer (signed out)';
    case 'sleep':
      return 'put the computer to sleep (signed out)';
    case 'os_logoff':
      return 'shut down or signed out of Windows';
    case 'remote':
      return 'had the session ended by an admin';
    case 'device_revoked':
      return 'was signed out (computer removed by an admin)';
    default:
      return 'stopped reporting (PC off, no internet, or app ended)';
  }
}
