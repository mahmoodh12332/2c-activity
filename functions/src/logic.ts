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
