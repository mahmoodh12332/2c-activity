import { describe, expect, it } from 'vitest';
import type { QueueItem } from '@shared';
import type { MyDayResponse } from '../common/contract';
import { emptyDay, mergeQueuedRecords } from './eodDay';

const DAY = '2026-12-14';
const T = 1_797_170_000_000;
let n = 0;

function item(collection: QueueItem['collection'], data: Record<string, unknown>, uid = 'u_1'): QueueItem {
  return { id: `id-${++n}`, collection, uid, queuedAt: T, data: { day: DAY, tz: 'Asia/Karachi', ...data } as unknown as QueueItem['data'] };
}

const SERVER: MyDayResponse = {
  day: DAY,
  totals: { app: 3600, browser: 1200, call: 600, idle: 300, pause: 900 },
  firstStartedAt: T,
  lastEndedAt: T + 8000_000,
  apps: [{ name: 'Excel', sec: 3600, titles: [{ title: 'Roster.xlsx', sec: 3000 }] }],
  sites: [{ domain: 'emr.2chealth.com', sec: 1200, pages: [{ url: 'https://emr.2chealth.com/a', title: 'A', sec: 1200 }] }],
  calls: [{ provider: 'other', app: 'Microsoft Teams', startedAt: T + 1000_000, endedAt: T + 1600_000, durationSec: 600 }],
  timeline: [{ type: 'app', label: 'Excel', startedAt: T, endedAt: T + 3600_000 }],
};

describe('mergeQueuedRecords', () => {
  it('returns the server day unchanged when nothing is queued', () => {
    const v = mergeQueuedRecords(DAY, SERVER, [], 'u_1');
    expect(v.pendingRecords).toBe(0);
    expect(v.totals).toEqual(SERVER.totals);
    expect(v.apps).toEqual(SERVER.apps);
    expect(v.error).toBeUndefined();
  });

  it('adds queued records of this user and day to totals, apps, sites, calls and the timeline', () => {
    const appId = 'app-log';
    const items: QueueItem[] = [
      item('application_logs', { appName: 'Excel', exePath: 'excel.exe', windowTitle: 'Roster.xlsx', titles: [{ title: 'Roster.xlsx', sec: 500 }, { title: 'Budget.xlsx', sec: 100 }], startedAt: T + 9000_000, endedAt: T + 9600_000, durationSec: 600 }),
      item('activities', { type: 'app', label: 'Excel', refCollection: 'application_logs', refId: appId, startedAt: T + 9000_000, endedAt: T + 9600_000, durationSec: 600 }),
      item('browser_logs', { browser: 'Chrome', domain: 'portal.example.com', url: 'https://portal.example.com/x', pageTitle: 'X', startedAt: T - 500_000, endedAt: T - 200_000, durationSec: 300 }),
      item('activities', { type: 'browser', label: 'Chrome - portal.example.com', startedAt: T - 500_000, endedAt: T - 200_000, durationSec: 300 }),
      item('calls', { provider: 'zoom', detectedBy: 'process', title: 'Zoom', startedAt: T + 500_000, endedAt: T + 800_000, durationSec: 300 }),
      item('activities', { type: 'pause', label: 'Paused · Lunch', reason: 'Lunch', startedAt: T + 9600_000, endedAt: T + 10_000_000, durationSec: 400 }),
      item('app_events', { type: 'signed_in', detail: '', startedAt: T, endedAt: T, durationSec: 0 }),
      // Not counted: another user, another day.
      item('activities', { type: 'app', label: 'Word', startedAt: T, endedAt: T + 60_000, durationSec: 60 }, 'u_2'),
      item('activities', { type: 'app', label: 'Word', day: '2026-12-13', startedAt: T - 86_400_000, endedAt: T - 86_000_000, durationSec: 400 }),
    ];
    const v = mergeQueuedRecords(DAY, SERVER, items, 'u_1');
    expect(v.pendingRecords).toBe(6); // app_events are not activity
    expect(v.totals).toEqual({ app: 4200, browser: 1500, call: 600, idle: 300, pause: 1300 });
    expect(v.firstStartedAt).toBe(T - 500_000);
    expect(v.lastEndedAt).toBe(T + 10_000_000);
    expect(v.apps).toEqual([{ name: 'Excel', sec: 4200, titles: [{ title: 'Roster.xlsx', sec: 3500 }, { title: 'Budget.xlsx', sec: 100 }] }]);
    expect(v.sites.map((s) => [s.domain, s.sec])).toEqual([
      ['emr.2chealth.com', 1200],
      ['portal.example.com', 300],
    ]);
    expect(v.sites[1].pages).toEqual([{ url: 'https://portal.example.com/x', title: 'X', sec: 300 }]);
    expect(v.calls.map((c) => c.provider)).toEqual(['zoom', 'other']); // by start time
    expect(v.timeline.map((t) => t.label)).toEqual(['Chrome - portal.example.com', 'Excel', 'Excel', 'Paused · Lunch']);
    // The server's object is not changed.
    expect(SERVER.apps[0].sec).toBe(3600);
  });

  it('works without the server day (offline) and keeps the contract limits', () => {
    const items: QueueItem[] = [];
    for (let i = 0; i < 60; i++) {
      items.push(item('application_logs', { appName: `App ${i}`, exePath: '', windowTitle: '', titles: [], startedAt: T + i, endedAt: T + i + 1000, durationSec: i + 1 }));
    }
    const titles = Array.from({ length: 20 }, (_, i) => ({ title: `T${i}`, sec: 20 - i }));
    items.push(item('application_logs', { appName: 'App 59', exePath: '', windowTitle: '', titles, startedAt: T, endedAt: T + 1000, durationSec: 1 }));
    const v = mergeQueuedRecords(DAY, null, items, 'u_1');
    expect(v.apps).toHaveLength(50);
    expect(v.apps[0].name).toBe('App 59');
    expect(v.apps[0].titles).toHaveLength(15);
    expect(v.firstStartedAt).toBeNull(); // no activity records
  });

  it('tolerates a server day with missing lists', () => {
    const v = mergeQueuedRecords(DAY, { day: DAY, totals: {} } as unknown as MyDayResponse, [], 'u_1');
    expect(v).toMatchObject({ ...emptyDay(DAY), pendingRecords: 0 });
  });
});
