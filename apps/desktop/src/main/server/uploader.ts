import type { QueueItem } from '@shared';
import type { IngestRequest, IngestResponse } from '../../common/contract';
import { ApiError, type CallOptions, type TokenSource } from './apiClient';
import { uploadErrorMessage } from './messages';

/** Contract: at most 500 items per `POST /ingest`. */
export const BATCH_MAX = 500;
/** Batches in one run at most (5,000 records); the rest goes with the next run. */
export const MAX_BATCHES_PER_RUN = 10;
/** `syncIntervalSec` is kept within these bounds. */
export const MIN_INTERVAL_SEC = 15;
export const MAX_INTERVAL_SEC = 3600;
/** A nudge (many records queued, back online) uploads at most this often. */
export const NUDGE_GAP_MS = 10_000;
/** Per-request timeout of a normal run (a run with a deadline uses what is left of it). */
const REQUEST_TIMEOUT_MS = 15_000;

/** The part of the encrypted queue the uploader uses (`LocalQueue`). */
export interface UploadQueue {
  take(uid: string, max: number): QueueItem[];
  ack(ids: string[]): void;
  release(ids: string[]): void;
}

/** Whose records to upload, with whose tokens. */
export interface UploadTarget {
  uid: string;
  tokens: TokenSource;
}

export interface UploadResult {
  ok: boolean;
  /** Records the server now has (accepted + duplicate). */
  stored: number;
  /** Records the server refused for good: logged and dropped. */
  rejected: number;
  /** False when records may be left (deadline, batch limit, error). */
  complete: boolean;
  /** Plain sentence for the timer window, when not ok. */
  error: string | null;
}

export interface UploaderDeps {
  queue: UploadQueue;
  ingest: (body: IngestRequest, opts: CallOptions) => Promise<IngestResponse>;
  deviceId: string;
  /** The signed-in employee, or null (then nothing is uploaded on the timer). */
  target: () => UploadTarget | null;
  /** The organization's `syncIntervalSec`. */
  intervalSec: () => number;
  /** After every run that sent something or failed (status line in the timer window). */
  onResult?: (result: UploadResult, at: number) => void;
  now?: () => number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (h: unknown) => void;
}

const ids = (list: unknown): string[] => (Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);

/**
 * Sends the encrypted queue to `POST /ingest` (Client-Session 2), in the main process.
 *
 * - Every `syncIntervalSec` while someone is signed in, and on a nudge (many records
 *   waiting, internet back), batches of up to 500 of the signed-in user's records.
 * - Accepted and duplicate ids leave the queue; rejected ids are logged (id, collection
 *   and code only: records may hold patient data) and dropped. Ids the answer does not
 *   mention, and every id of a failed call, stay queued for the next run.
 * - `rate_limited` waits for `Retry-After`; any other failure waits for the next run.
 * - One run at a time. `upload(target, deadline)` (sign-out, quit, update) waits for a run
 *   in progress, then sends what is left until the deadline.
 */
export class Uploader {
  private running: Promise<UploadResult> | null = null;
  private timer: unknown = null;
  private started = false;
  private lastRunAt = 0;
  private blockedUntil = 0;
  private readonly now: () => number;

  constructor(private readonly deps: UploaderDeps) {
    this.now = deps.now ?? Date.now;
  }

  get busy(): boolean {
    return this.running !== null;
  }

  /** Upload on the timer from now on (signed in). The first run follows at once. */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.schedule(0);
  }

  stop(): void {
    this.started = false;
    this.clearTimer();
  }

  /** Records are piling up or the internet is back: upload soon, without hammering the server. */
  nudge(): void {
    if (!this.started || this.running) return;
    const now = this.now();
    if (now < this.blockedUntil || now - this.lastRunAt < NUDGE_GAP_MS) return;
    this.schedule(0);
  }

  /**
   * Upload `target`'s records now (default: the signed-in employee). With a deadline, a
   * run in progress is awaited first and the batches stop at the deadline; requests
   * still in flight then finish in the background.
   */
  async upload(target: UploadTarget | null = this.deps.target(), deadline?: number): Promise<UploadResult> {
    if (!target) return { ok: true, stored: 0, rejected: 0, complete: true, error: null };
    if (deadline === undefined) return this.running ?? this.begin(target);
    const until = <T>(p: Promise<T>, fallback: T): Promise<T> => {
      const left = deadline - this.now();
      if (left <= 0) return Promise.resolve(fallback);
      const set = this.deps.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
      return Promise.race([p, new Promise<T>((resolve) => set(() => resolve(fallback), left))]);
    };
    const timedOut: UploadResult = { ok: false, stored: 0, rejected: 0, complete: false, error: null };
    if (this.running) await until(this.running.catch(() => timedOut), timedOut);
    if (this.running || this.now() >= deadline) return timedOut;
    return until(this.begin(target, deadline), timedOut);
  }

  private begin(target: UploadTarget, deadline?: number): Promise<UploadResult> {
    const run = this.run(target, deadline).finally(() => {
      this.running = null;
      if (this.started) this.schedule(this.intervalMs());
    });
    this.running = run;
    return run;
  }

  private async run({ uid, tokens }: UploadTarget, deadline?: number): Promise<UploadResult> {
    this.lastRunAt = this.now();
    this.clearTimer();
    const result: UploadResult = { ok: true, stored: 0, rejected: 0, complete: false, error: null };
    let sentAny = false;
    for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch++) {
      if (this.now() < this.blockedUntil) {
        result.ok = false;
        result.error = 'the server asked the app to wait; uploading again shortly.';
        break;
      }
      const left = deadline === undefined ? REQUEST_TIMEOUT_MS : deadline - this.now();
      if (left <= 0) break;
      const items = this.deps.queue.take(uid, BATCH_MAX);
      if (items.length === 0) {
        result.complete = true;
        break;
      }
      sentAny = true;
      const sent = items.map((i) => i.id);
      let res: IngestResponse;
      try {
        res = await this.deps.ingest(
          { deviceId: this.deps.deviceId, items: items.map(({ id, collection, data }) => ({ id, collection, data })) },
          { tokens, timeoutMs: Math.max(1000, Math.min(REQUEST_TIMEOUT_MS, left)) },
        );
      } catch (err) {
        this.deps.queue.release(sent);
        if (err instanceof ApiError && err.retryAfterSec) this.blockedUntil = this.now() + err.retryAfterSec * 1000;
        console.warn(`[upload] ${items.length} records not sent (${err instanceof ApiError ? err.code : String(err)}); trying again later`);
        result.ok = false;
        result.error = uploadErrorMessage(err);
        break;
      }
      const inBatch = new Set(sent);
      const stored = [...ids(res?.accepted), ...ids(res?.duplicate)].filter((id) => inBatch.has(id));
      const rejected = (Array.isArray(res?.rejected) ? res.rejected : []).filter((r) => r && inBatch.has(r.id));
      const byId = new Map(items.map((i) => [i.id, i]));
      for (const r of rejected) {
        console.warn(`[upload] record ${r.id} (${byId.get(r.id)?.collection ?? '?'}) rejected by the server: ${String(r.code)}; dropped`);
      }
      const done = new Set([...stored, ...rejected.map((r) => r.id)]);
      this.deps.queue.ack([...done]);
      this.deps.queue.release(sent.filter((id) => !done.has(id)));
      result.stored += stored.length;
      result.rejected += rejected.length;
      if (done.size < sent.length) {
        console.warn(`[upload] the server did not answer for ${sent.length - done.size} records; they stay queued`);
        break; // no full progress: try again next time
      }
      if (items.length < BATCH_MAX) {
        result.complete = true;
        break;
      }
    }
    if (result.stored || result.rejected) console.info(`[upload] ${result.stored} records stored${result.rejected ? `, ${result.rejected} rejected` : ''}`);
    if (sentAny || !result.ok) this.deps.onResult?.(result, this.now());
    return result;
  }

  private intervalMs(): number {
    const sec = Number(this.deps.intervalSec());
    const clamped = Math.min(MAX_INTERVAL_SEC, Math.max(MIN_INTERVAL_SEC, Number.isFinite(sec) ? sec : 60));
    return Math.max(clamped * 1000, this.blockedUntil - this.now());
  }

  private schedule(ms: number): void {
    this.clearTimer();
    const set = this.deps.setTimeout ?? ((fn: () => void, delay: number) => setTimeout(fn, delay));
    this.timer = set(() => {
      this.timer = null;
      if (!this.started || this.running) return;
      const target = this.deps.target();
      if (target) void this.begin(target);
      else this.schedule(this.intervalMs());
    }, ms);
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    (this.deps.clearTimeout ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout)))(this.timer);
    this.timer = null;
  }
}
