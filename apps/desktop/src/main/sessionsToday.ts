import { existsSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { join } from 'path';
import { isSessionEvent, localDay, type AppEventRecord, type QueueItem } from '@shared';
import type { SessionEventRow } from '../common/serverState';

const MAX_ROWS = 200;

export function isListedEvent(type: string): boolean {
  return isSessionEvent(type) || type === 'tracking_paused' || type === 'tracking_resumed';
}

/**
 * The employee's own sign-ins, sign-outs, pauses and outages of today on this
 * computer, kept from the records the app queues (Client-Session 1). Until then the
 * timer window read them back from Firestore; the server API has no such list, and
 * this works offline too. Session event details never contain window titles or URLs.
 */
export class SessionsToday {
  private rows: (SessionEventRow & { uid: string; day: string })[] = [];
  private readonly file: string;

  constructor(dir: string, private readonly today: () => string = () => localDay()) {
    this.file = join(dir, 'sessions-today.json');
    try {
      if (existsSync(this.file)) {
        const parsed = JSON.parse(readFileSync(this.file, 'utf8'));
        if (Array.isArray(parsed)) this.rows = parsed;
      }
    } catch {
      this.rows = [];
    }
    this.prune();
  }

  /** Called with every batch the session manager queues. */
  onQueued(items: QueueItem[]): void {
    let added = false;
    for (const item of items) {
      if (item.collection !== 'app_events') continue;
      const data = item.data as AppEventRecord;
      if (!isListedEvent(data.type)) continue;
      this.rows.push({ id: item.id, uid: item.uid, day: data.day, type: data.type, detail: data.detail, deviceName: data.deviceName, startedAt: data.startedAt });
      added = true;
    }
    if (!added) return;
    this.prune();
    this.save();
  }

  /** Today's rows for this user, oldest first. */
  list(uid: string): SessionEventRow[] {
    const day = this.today();
    return this.rows
      .filter((r) => r.uid === uid && r.day === day)
      .sort((a, b) => a.startedAt - b.startedAt)
      .map(({ id, type, detail, deviceName, startedAt }) => ({ id, type, detail, deviceName, startedAt }));
  }

  private prune(): void {
    const day = this.today();
    this.rows = this.rows.filter((r) => r.day === day).slice(-MAX_ROWS);
  }

  private save(): void {
    try {
      writeFileSync(`${this.file}.tmp`, JSON.stringify(this.rows));
      renameSync(`${this.file}.tmp`, this.file);
    } catch (err) {
      console.warn('[sessions] could not save today\'s session list', err instanceof Error ? err.message : err);
    }
  }
}
