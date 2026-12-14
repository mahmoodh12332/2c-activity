import type { ActivityRecord, AppLogRecord, BrowserLogRecord, CallRecord, QueueItem } from '@shared';
import type { DayApp, DaySite, MyDayResponse } from '../common/contract';
import type { DayView } from '../common/eod';

/** Same limits as the contract's `GET /me/days/{day}`. */
export const DAY_LIMITS = { apps: 50, sites: 50, titles: 15, pages: 15 } as const;

export function emptyDay(day: string): MyDayResponse {
  return { day, totals: { app: 0, browser: 0, call: 0, idle: 0, pause: 0 }, firstStartedAt: null, lastEndedAt: null, apps: [], sites: [], calls: [], timeline: [] };
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const arr = <T>(v: T[] | undefined | null): T[] => (Array.isArray(v) ? v : []);

/** Add `sec` to the entry with this key (keeping the first title/url seen), longest first, capped. */
function addTimes<T extends { sec: number }>(list: T[], key: (t: T) => string, more: T[], max: number): T[] {
  const byKey = new Map<string, T>();
  for (const t of [...list, ...more]) {
    const k = key(t);
    const have = byKey.get(k);
    if (have) have.sec += num(t.sec);
    else byKey.set(k, { ...t, sec: num(t.sec) });
  }
  return [...byKey.values()].sort((a, b) => b.sec - a.sec).slice(0, max);
}

/**
 * The day's activity beside the EOD editor: the server's figures for this user and day
 * (contract section 4) plus the records still waiting in the local queue for them, so
 * the reference is complete before the next upload (and offline). Only this user's
 * records of this day count. Records being uploaded right now may, for a moment, be
 * counted twice (the server already has them, the queue still holds them until the answer).
 */
export function mergeQueuedRecords(day: string, server: MyDayResponse | null, items: QueueItem[], uid: string): DayView {
  const base = server ?? emptyDay(day);
  const out: DayView = {
    day,
    totals: {
      app: num(base.totals?.app),
      browser: num(base.totals?.browser),
      call: num(base.totals?.call),
      idle: num(base.totals?.idle),
      pause: num(base.totals?.pause),
    },
    firstStartedAt: typeof base.firstStartedAt === 'number' ? base.firstStartedAt : null,
    lastEndedAt: typeof base.lastEndedAt === 'number' ? base.lastEndedAt : null,
    apps: arr(base.apps).map((a) => ({ ...a, titles: arr(a.titles).map((t) => ({ ...t })) })),
    sites: arr(base.sites).map((s) => ({ ...s, pages: arr(s.pages).map((p) => ({ ...p })) })),
    calls: arr(base.calls).map((c) => ({ ...c })),
    timeline: arr(base.timeline).map((t) => ({ ...t })),
    pendingRecords: 0,
  };

  const mine = items.filter((i) => i.uid === uid && i.data?.day === day);
  for (const item of mine) {
    const d = item.data;
    if (item.collection !== 'app_events') out.pendingRecords++;
    switch (item.collection) {
      case 'activities': {
        const a = d as ActivityRecord;
        if (a.type in out.totals) out.totals[a.type] += num(a.durationSec);
        out.timeline.push({ type: a.type, label: a.label, startedAt: a.startedAt, endedAt: a.endedAt });
        out.firstStartedAt = out.firstStartedAt === null ? a.startedAt : Math.min(out.firstStartedAt, a.startedAt);
        out.lastEndedAt = out.lastEndedAt === null ? a.endedAt : Math.max(out.lastEndedAt, a.endedAt);
        break;
      }
      case 'application_logs': {
        const r = d as AppLogRecord;
        const titles = arr(r.titles).length ? arr(r.titles) : r.windowTitle ? [{ title: r.windowTitle, sec: num(r.durationSec) }] : [];
        mergeApp(out.apps, { name: r.appName, sec: num(r.durationSec), titles });
        break;
      }
      case 'browser_logs': {
        const r = d as BrowserLogRecord;
        const pages = arr(r.pages).length ? arr(r.pages) : r.url ? [{ url: r.url, title: r.pageTitle ?? '', sec: num(r.durationSec) }] : [];
        mergeSite(out.sites, { domain: r.domain, sec: num(r.durationSec), pages });
        break;
      }
      case 'calls': {
        const r = d as CallRecord;
        out.calls.push({ provider: r.provider, ...(r.app ? { app: r.app } : {}), startedAt: r.startedAt, endedAt: r.endedAt, durationSec: num(r.durationSec) });
        break;
      }
      default:
        break; // app_events: sign-ins, pauses… are not part of the day's activity
    }
  }

  out.apps = out.apps.sort((a, b) => b.sec - a.sec).slice(0, DAY_LIMITS.apps);
  out.sites = out.sites.sort((a, b) => b.sec - a.sec).slice(0, DAY_LIMITS.sites);
  out.calls.sort((a, b) => a.startedAt - b.startedAt);
  out.timeline.sort((a, b) => a.startedAt - b.startedAt);
  return out;
}

function mergeApp(apps: DayApp[], add: DayApp): void {
  const have = apps.find((a) => a.name === add.name);
  if (!have) {
    apps.push({ ...add, titles: addTimes([], (t) => t.title, add.titles, DAY_LIMITS.titles) });
    return;
  }
  have.sec += add.sec;
  have.titles = addTimes(have.titles, (t) => t.title, add.titles, DAY_LIMITS.titles);
}

function mergeSite(sites: DaySite[], add: DaySite): void {
  const have = sites.find((s) => s.domain === add.domain);
  if (!have) {
    sites.push({ ...add, pages: addTimes([], (p) => p.url, add.pages, DAY_LIMITS.pages) });
    return;
  }
  have.sec += add.sec;
  have.pages = addTimes(have.pages, (p) => p.url, add.pages, DAY_LIMITS.pages);
}
