/** Local calendar day for a timestamp, "YYYY-MM-DD". */
export function localDay(ms: number = Date.now()): string {
  const d = new Date(ms);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Start of the local day after the given timestamp, in ms. */
export function nextMidnight(ms: number): number {
  const d = new Date(ms);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

/** Add days to a "YYYY-MM-DD" key. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d + n);
  return localDay(date.getTime());
}

/** 3725 → "1h 2m". */
export function formatDuration(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${sec}s`;
}

/** 3725 → "01:02:05". */
export function formatClock(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  const h = String(Math.floor(sec / 3600)).padStart(2, '0');
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Map keys in Firestore cannot contain "." or "/" when used in field paths. */
export function summaryKey(name: string): string {
  return (name || 'unknown').replace(/[./\\[\]*~]/g, '_').slice(0, 120);
}

/** Reverse of summaryKey for display: "github_com" stays as is; good enough for charts. */
export function prettyKey(key: string): string {
  return key;
}

export function sumTotals(t?: { app?: number; browser?: number; call?: number }): number {
  // Calls run alongside app/browser focus time, so "worked time" = app + browser.
  return (t?.app ?? 0) + (t?.browser ?? 0);
}

/** IANA time zone of this computer/browser, e.g. "Asia/Karachi". */
export function currentTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Format a time in a given IANA zone, e.g. "14:05" or "14:05:09". */
export function timeInZone(ms: number, timeZone?: string, seconds = false): string {
  try {
    return new Intl.DateTimeFormat([], {
      hour: '2-digit',
      minute: '2-digit',
      ...(seconds ? { second: '2-digit' } : {}),
      hour12: false,
      timeZone: timeZone || undefined,
    }).format(ms);
  } catch {
    return new Date(ms).toLocaleTimeString();
  }
}

/** Format date + time in a given IANA zone. */
export function dateTimeInZone(ms: number, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat([], { dateStyle: 'medium', timeStyle: 'short', timeZone: timeZone || undefined }).format(ms);
  } catch {
    return new Date(ms).toLocaleString();
  }
}

/** Short zone label for display, e.g. "PKT" or "GMT+5". */
export function zoneLabel(timeZone?: string): string {
  try {
    const parts = new Intl.DateTimeFormat([], { timeZone: timeZone || undefined, timeZoneName: 'short' }).formatToParts(Date.now());
    return parts.find((p) => p.type === 'timeZoneName')?.value ?? timeZone ?? '';
  } catch {
    return timeZone ?? '';
  }
}
