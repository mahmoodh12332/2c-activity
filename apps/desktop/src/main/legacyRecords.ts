import { existsSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { QueueItem } from '@shared';

/**
 * Firebase Auth user ids are 28 letters and digits. Server user ids are not (the
 * contract shows `u_…`; to keep with Dev 1: they must never look like this).
 */
export function isFirebaseUid(uid: string): boolean {
  return /^[A-Za-z0-9]{28}$/.test(uid);
}

export interface DroppableQueue {
  dropWhere(test: (item: QueueItem) => boolean): number;
}

/** Marker file: the drop below ran once on this computer for this Windows user. */
export const LEGACY_MARKER = 'firebase-records-dropped';

/**
 * Once per Windows user, after the update to the server build (Client-Session 2):
 * drop the records still queued under old Firebase user ids. They can never be
 * uploaded (nobody signs in with Firebase any more) and no Firebase data is migrated
 * (Q11). Returns how many were dropped (0 when it already ran).
 */
export function dropFirebaseRecords(queue: DroppableQueue, dir: string): number {
  const marker = join(dir, LEGACY_MARKER);
  if (existsSync(marker)) return 0;
  const dropped = queue.dropWhere((item) => isFirebaseUid(item.uid));
  try {
    writeFileSync(marker, new Date().toISOString());
  } catch (err) {
    console.warn('[queue] could not write the marker file', err instanceof Error ? err.message : err);
  }
  if (dropped) console.info(`[queue] dropped ${dropped} records queued under old Firebase user ids (no Firebase data is migrated)`);
  return dropped;
}
