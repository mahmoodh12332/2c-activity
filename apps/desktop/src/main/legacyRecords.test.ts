import { existsSync, mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueueItem } from '@shared';

vi.mock('electron', () => ({
  app: { getPath: () => process.env.AMP_TEST_USERDATA },
  safeStorage: { isEncryptionAvailable: () => false },
}));

import { LocalQueue } from './queue';
import { LEGACY_MARKER, dropFirebaseRecords, isFirebaseUid } from './legacyRecords';

const FIREBASE_UID = 'aB3dE5gH7jK9mN1pQ3sT5vW7xY9z'; // 28 letters and digits

const item = (id: string, uid: string): QueueItem =>
  ({ id, uid, collection: 'app_events', queuedAt: 0, data: { day: '2026-12-16', startedAt: 0, endedAt: 0, durationSec: 0, tz: 'UTC', type: 'app_started', detail: '' } }) as QueueItem;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'amp-legacy-'));
  process.env.AMP_TEST_USERDATA = dir;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe('Records queued under old Firebase user ids', () => {
  it('recognises Firebase user ids, not server ids', () => {
    expect(FIREBASE_UID).toHaveLength(28);
    expect(isFirebaseUid(FIREBASE_UID)).toBe(true);
    expect(isFirebaseUid('u_1a2b3c4d')).toBe(false);
    expect(isFirebaseUid('3f1c2a9e-7b4d-4e11-9c55-0a1b2c3d4e5f')).toBe(false);
    expect(isFirebaseUid(`${FIREBASE_UID}x`)).toBe(false);
  });

  it('are dropped once; server users\' records stay', async () => {
    const queue = new LocalQueue();
    queue.push([item('a', FIREBASE_UID), item('b', 'u_1'), item('c', FIREBASE_UID)]);
    expect(dropFirebaseRecords(queue, dir)).toBe(2);
    expect(queue.take('u_1', 10).map((i) => i.id)).toEqual(['b']);
    expect(existsSync(join(dir, LEGACY_MARKER))).toBe(true);
    // Later starts leave the queue alone.
    queue.push([item('d', FIREBASE_UID)]);
    expect(dropFirebaseRecords(queue, dir)).toBe(0);
    expect(queue.size).toBe(2);
    await queue.saveNow();
  });

  it('dropWhere skips records being uploaded', async () => {
    const queue = new LocalQueue();
    queue.push([item('a', 'x'), item('b', 'x')]);
    queue.take('x', 1); // "a" is in flight
    expect(queue.dropWhere(() => true)).toBe(1);
    expect(queue.size).toBe(1);
    await queue.saveNow();
  });
});
