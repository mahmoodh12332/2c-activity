import { app, safeStorage } from 'electron';
import { promises as fs, existsSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { QueueItem } from '@shared';

const MAX_ITEMS = 100_000;

/**
 * Durable local queue of finished sessions waiting to be written to Firestore.
 * Stored in the user's app-data folder and encrypted with Windows DPAPI
 * (Electron safeStorage), so tracking keeps working offline and nothing is lost
 * if the app closes before a sync.
 */
export class LocalQueue {
  private items: QueueItem[] = [];
  private readonly file = join(app.getPath('userData'), 'queue.bin');
  private saveTimer: NodeJS.Timeout | null = null;
  private inFlight = new Set<string>();
  /** Told about every batch pushed (the "My sessions today" list). */
  onPush: ((items: QueueItem[]) => void) | null = null;

  load(): void {
    if (!existsSync(this.file)) return;
    try {
      const raw = readFileSync(this.file);
      const json = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8');
      const parsed = JSON.parse(json);
      if (Array.isArray(parsed)) this.items = parsed;
    } catch (err) {
      console.error('[queue] could not read queue file, starting empty', err);
      this.items = [];
    }
  }

  get size(): number {
    return this.items.length;
  }

  push(items: QueueItem[]): void {
    if (items.length === 0) return;
    this.items.push(...items);
    try {
      this.onPush?.(items);
    } catch (err) {
      console.warn('[queue] push observer failed', err);
    }
    if (this.items.length > MAX_ITEMS) {
      // Extremely long offline period: keep the newest records.
      this.items.splice(0, this.items.length - MAX_ITEMS);
    }
    this.scheduleSave();
  }

  /** Hand out up to `max` items for one user that are not already being synced. */
  take(uid: string, max: number): QueueItem[] {
    const out: QueueItem[] = [];
    for (const item of this.items) {
      if (out.length >= max) break;
      if (item.uid !== uid || this.inFlight.has(item.id)) continue;
      out.push(item);
      this.inFlight.add(item.id);
    }
    return out;
  }

  /** Items written to Firestore: remove them. */
  ack(ids: string[]): void {
    const done = new Set(ids);
    this.items = this.items.filter((i) => !done.has(i.id));
    ids.forEach((id) => this.inFlight.delete(id));
    this.scheduleSave();
  }

  /** Items that failed to sync: make them available again. */
  release(ids: string[]): void {
    ids.forEach((id) => this.inFlight.delete(id));
  }

  releaseAll(): void {
    this.inFlight.clear();
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.saveNow();
    }, 1000);
  }

  private encoded(): Buffer {
    const json = JSON.stringify(this.items);
    return safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(json) : Buffer.from(json, 'utf8');
  }

  async saveNow(): Promise<void> {
    const tmp = `${this.file}.tmp`;
    await fs.writeFile(tmp, this.encoded());
    await fs.rename(tmp, this.file);
  }

  /** Save at once, blocking: used when Windows is about to sleep or shut down. */
  saveSync(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, this.encoded());
    renameSync(tmp, this.file);
  }
}
