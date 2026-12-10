import { useEffect, useRef, useState } from 'react';
import { doc, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from '@shared/firebase';
import { ORG_ID, currentTimeZone, type LiveStatus, type QueueItem, type SessionEndReason, type TrackerState, type UserStatus } from '@shared';

const COMMIT_TIMEOUT_MS = 30_000;

function toDoc(uid: string, item: QueueItem): Record<string, unknown> {
  const { startedAt, endedAt, ...rest } = item.data;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rest)) if (v !== undefined) clean[k] = v;
  return {
    ...clean,
    userId: uid,
    orgId: ORG_ID,
    startedAt: Timestamp.fromMillis(startedAt),
    endedAt: Timestamp.fromMillis(endedAt),
    createdAt: serverTimestamp(),
  };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'timeout' })), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/**
 * Moves finished sessions from the main-process queue into Firestore in batches.
 * Document ids come from the device, so a retried write of an existing record is
 * refused by the append-only rules (permission-denied) and treated as done.
 */
export async function syncOnce(uid: string, deadline = Infinity): Promise<void> {
  for (let round = 0; round < 20 && Date.now() < deadline; round++) {
    const items = await window.api.queueTake(uid, 400);
    if (items.length === 0) break;
    const ids = items.map((i) => i.id);
    try {
      const batch = writeBatch(db);
      for (const item of items) batch.set(doc(db, item.collection, item.id), toDoc(uid, item));
      await withTimeout(batch.commit(), COMMIT_TIMEOUT_MS);
      await window.api.queueAck(ids);
    } catch (err: unknown) {
      const code = (err as { code?: string }).code;
      if (code !== 'permission-denied') {
        await window.api.queueRelease(ids);
        throw err;
      }
      // One record in the batch already exists (or is invalid): write one by one.
      const done: string[] = [];
      const retry: string[] = [];
      for (const item of items) {
        try {
          await withTimeout(setDoc(doc(db, item.collection, item.id), toDoc(uid, item)), COMMIT_TIMEOUT_MS);
          done.push(item.id);
        } catch (e: unknown) {
          if ((e as { code?: string }).code === 'permission-denied') {
            console.warn('[sync] dropping record refused by rules (likely already written)', item.collection, item.id);
            done.push(item.id);
          } else {
            retry.push(item.id);
          }
        }
      }
      await window.api.queueAck(done);
      if (retry.length) {
        await window.api.queueRelease(retry);
        throw new Error('Some records could not be written; will retry');
      }
    }
  }
}

/** How long a sign-out waits for the upload before giving up (records stay in the encrypted queue). */
const SIGN_OUT_UPLOAD_MS = 8000;

/**
 * Before any sign-out: upload what is queued for this user (for at most a few
 * seconds; offline, everything simply stays in the queue on disk and goes up at the
 * next sign-in), then mark the user offline with the reason.
 */
export async function flushBeforeSignOut(uid: string, reason: SessionEndReason): Promise<void> {
  const deadline = Date.now() + SIGN_OUT_UPLOAD_MS;
  await withTimeout(syncOnce(uid, deadline), SIGN_OUT_UPLOAD_MS).catch(() => undefined);
  await withTimeout(
    updateDoc(doc(db, 'users', uid), {
      status: 'offline',
      currentActivity: '',
      pauseReason: '',
      offlineReason: reason,
      lastSeenAt: serverTimestamp(),
    }),
    3000,
  ).catch(() => undefined);
}

export function useSync(uid: string | null, intervalSec: number): void {
  const running = useRef(false);

  useEffect(() => {
    if (!uid) return;
    const run = async () => {
      if (running.current) return;
      running.current = true;
      try {
        await syncOnce(uid);
        await window.api.reportSync(true, null);
      } catch (err) {
        await window.api.reportSync(false, err instanceof Error ? err.message : String(err));
      } finally {
        running.current = false;
      }
    };
    void run();
    const timer = setInterval(run, Math.max(15, intervalSec) * 1000);
    const off = window.api.onQueueReady(() => void run());
    window.addEventListener('online', run);
    return () => {
      clearInterval(timer);
      off();
      window.removeEventListener('online', run);
    };
  }, [uid, intervalSec]);
}

const STATUS_MAP: Record<TrackerState, UserStatus> = {
  stopped: 'offline',
  active: 'active',
  idle: 'idle',
  paused: 'paused',
};

export interface HeartbeatDevice {
  id: string;
  name: string;
  /** False the first time this computer reports for this user (then firstSeenAt is set). */
  known: boolean;
}

/**
 * Keeps users/{uid}.status, currentActivity and lastSeenAt fresh for the admin panel,
 * and this computer's entry in users/{uid}.devices (Session 5).
 */
export function useHeartbeat(uid: string | null, status: LiveStatus | null, appVersion: string, device: HeartbeatDevice | null): void {
  const last = useRef<string>('');

  useEffect(() => {
    if (!uid || !status || status.state === 'stopped' || !device) return;
    const write = () => {
      const d = `devices.${device.id}`;
      return updateDoc(doc(db, 'users', uid), {
        status: STATUS_MAP[status.state],
        currentActivity: status.state === 'active' ? status.current ?? '' : '',
        pauseReason: status.state === 'paused' ? status.pauseReason ?? '' : '',
        lastSeenAt: serverTimestamp(),
        appVersion,
        timeZone: currentTimeZone(),
        offlineReason: '',
        currentDeviceId: device.id,
        [`${d}.name`]: device.name,
        [`${d}.appVersion`]: appVersion,
        [`${d}.lastSeenAt`]: serverTimestamp(),
        ...(device.known ? {} : { [`${d}.firstSeenAt`]: serverTimestamp() }),
      }).catch((err) => console.warn('[heartbeat] failed', err));
    };

    const key = `${status.state}|${status.current}|${status.pauseReason}`;
    if (key !== last.current) {
      last.current = key;
      void write();
    }
    const timer = setInterval(write, 120_000);
    return () => clearInterval(timer);
  }, [uid, status?.state, status?.current, status?.pauseReason, appVersion, device?.id, device?.known]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function useLiveStatus(): LiveStatus | null {
  const [status, setStatus] = useState<LiveStatus | null>(null);
  useEffect(() => {
    void window.api.getStatus().then(setStatus);
    return window.api.onStatus(setStatus);
  }, []);
  return status;
}
