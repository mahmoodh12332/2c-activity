import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { QueueItem } from '@shared';
import { SessionsToday } from './sessionsToday';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'amp-today-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function event(id: string, uid: string, type: string, day: string, startedAt: number): QueueItem {
  return {
    id,
    uid,
    collection: 'app_events',
    queuedAt: startedAt,
    data: { day, startedAt, endedAt: startedAt, durationSec: 0, type: type as never, detail: `${type} detail`, deviceName: 'PC-123' },
  };
}

describe('SessionsToday', () => {
  it("keeps today's session events of the user, oldest first, and survives a restart", () => {
    const today = new SessionsToday(dir, () => '2026-12-14');
    today.onQueued([event('b', 'u_1', 'signed_out', '2026-12-14', 2000), event('a', 'u_1', 'signed_in', '2026-12-14', 1000)]);
    today.onQueued([event('c', 'u_1', 'tracking_paused', '2026-12-14', 3000)]);
    expect(today.list('u_1').map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(new SessionsToday(dir, () => '2026-12-14').list('u_1')).toHaveLength(3);
  });

  it('leaves out other users, other days and non-session records', () => {
    const today = new SessionsToday(dir, () => '2026-12-14');
    today.onQueued([
      event('a', 'u_2', 'signed_in', '2026-12-14', 1000),
      event('b', 'u_1', 'signed_in', '2026-12-13', 1000),
      event('c', 'u_1', 'consent_accepted', '2026-12-14', 1000),
      { ...event('d', 'u_1', 'signed_in', '2026-12-14', 1000), collection: 'activities' },
    ]);
    expect(today.list('u_1')).toEqual([]);
    expect(today.list('u_2').map((r) => r.id)).toEqual(['a']);
  });

  it('starts empty on a new day', () => {
    let day = '2026-12-14';
    const today = new SessionsToday(dir, () => day);
    today.onQueued([event('a', 'u_1', 'signed_in', '2026-12-14', 1000)]);
    day = '2026-12-15';
    expect(today.list('u_1')).toEqual([]);
    expect(new SessionsToday(dir, () => day).list('u_1')).toEqual([]);
  });
});
