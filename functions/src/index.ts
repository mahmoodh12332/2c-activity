import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp, type DocumentReference } from 'firebase-admin/firestore';
import { setGlobalOptions, logger } from 'firebase-functions/v2';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { appKilledMessage, inactiveLogoffMessage, isWithinWorkHours, minutesSinceStart, offlineReasonText, summaryKey, workDayKey, type WorkHours } from './logic';

initializeApp();
const db = getFirestore();

// Keep functions in the same region the clients call.
// If your Firestore database is in another region, change this and the client region together.
setGlobalOptions({ region: 'us-central1', maxInstances: 10 });

const ORG_ID = 'main';
const DEFAULT_RETENTION_DAYS = 90;
const AUDIT_RETENTION_DAYS = 365;
const DEFAULT_WORK_HOURS: WorkHours = { start: '09:00', end: '18:00', days: [1, 2, 3, 4, 5], timeZone: 'Asia/Karachi' };
/** Collections cleaned up after settings.retentionDays. */
const RETAINED = ['activities', 'application_logs', 'browser_logs', 'calls', 'app_events', 'daily_summaries', 'summary_marks', 'alerts'] as const;
type Role = 'employee' | 'admin';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function requireAdmin(req: CallableRequest<unknown>): { uid: string; email: string } {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  if (req.auth.token.role !== 'admin') throw new HttpsError('permission-denied', 'Admins only.');
  return { uid: req.auth.uid, email: String(req.auth.token.email ?? '') };
}

function assertRole(role: unknown): Role {
  if (role !== 'employee' && role !== 'admin') throw new HttpsError('invalid-argument', 'Role must be "employee" or "admin".');
  return role;
}

const today = () => new Date().toISOString().slice(0, 10);

async function audit(action: string, actor: { uid: string; email?: string }, target?: { uid?: string; email?: string }, details?: Record<string, unknown>) {
  await db.collection('audit_logs').add({
    action,
    actorUid: actor.uid,
    actorEmail: actor.email ?? '',
    targetUid: target?.uid ?? '',
    targetEmail: target?.email ?? '',
    details: details ?? {},
    orgId: ORG_ID,
    day: today(),
    createdAt: FieldValue.serverTimestamp(),
  });
}

async function loadSettings() {
  const data = (await db.collection('settings').doc(ORG_ID).get()).data() ?? {};
  return {
    retentionDays: Number(data.retentionDays) || DEFAULT_RETENTION_DAYS,
    offlineAlertMinutes: Number(data.offlineAlertMinutes) || 20,
    workHours: { ...DEFAULT_WORK_HOURS, ...(data.workHours ?? {}) } as WorkHours,
  };
}

/**
 * Apply a summary update exactly once per source record. Firestore triggers are
 * delivered at least once; a marker document makes a retry a no-op.
 */
async function applyOnce(markId: string, day: string, ref: DocumentReference, data: Record<string, unknown>) {
  const mark = db.collection('summary_marks').doc(markId);
  await db.runTransaction(async (tx) => {
    if ((await tx.get(mark)).exists) return;
    tx.set(ref, data, { merge: true });
    tx.set(mark, { day, at: FieldValue.serverTimestamp() });
  });
}

function summaryRef(userId: string, day: string) {
  return db.collection('daily_summaries').doc(`${userId}_${day}`);
}

/* ------------------------------------------------------------------ */
/* Callable: user management (admin only, audited)                     */
/* ------------------------------------------------------------------ */

export const createUser = onCall<{ email: string; displayName: string; password: string; role: Role }>(async (req) => {
  const actor = requireAdmin(req);
  const { email, displayName, password } = req.data ?? ({} as never);
  const role = assertRole(req.data?.role ?? 'employee');
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) throw new HttpsError('invalid-argument', 'A valid email is required.');
  if (!password || password.length < 8) throw new HttpsError('invalid-argument', 'Password must be at least 8 characters.');
  const name = (displayName || email.split('@')[0]).slice(0, 100);

  try {
    const user = await getAuth().createUser({ email, password, displayName: name });
    await getAuth().setCustomUserClaims(user.uid, { role, orgId: ORG_ID });
    await db.collection('users').doc(user.uid).set({
      uid: user.uid,
      email,
      displayName: name,
      role,
      orgId: ORG_ID,
      status: 'offline',
      consentAcceptedAt: null,
      disabled: false,
      createdAt: FieldValue.serverTimestamp(),
    });
    await audit('user_created', actor, { uid: user.uid, email }, { role });
    return { uid: user.uid };
  } catch (err: unknown) {
    const code = (err as { code?: string }).code;
    if (code === 'auth/email-already-exists') throw new HttpsError('already-exists', 'A user with this email already exists.');
    logger.error('createUser failed', err);
    throw new HttpsError('internal', 'Could not create the user.');
  }
});

export const setUserRole = onCall<{ uid: string; role: Role }>(async (req) => {
  const actor = requireAdmin(req);
  const uid = String(req.data?.uid ?? '');
  const role = assertRole(req.data?.role);
  if (!uid) throw new HttpsError('invalid-argument', 'uid is required.');
  if (uid === actor.uid) throw new HttpsError('failed-precondition', 'You cannot change your own role.');

  const target = await getAuth().getUser(uid);
  const before = target.customClaims?.role ?? 'employee';
  await getAuth().setCustomUserClaims(uid, { role, orgId: ORG_ID });
  await getAuth().revokeRefreshTokens(uid);
  await db.collection('users').doc(uid).set({ role, orgId: ORG_ID }, { merge: true });
  await audit('role_changed', actor, { uid, email: target.email }, { from: before, to: role });
  return { ok: true };
});

export const setUserDisabled = onCall<{ uid: string; disabled: boolean }>(async (req) => {
  const actor = requireAdmin(req);
  const uid = String(req.data?.uid ?? '');
  const disabled = Boolean(req.data?.disabled);
  if (!uid) throw new HttpsError('invalid-argument', 'uid is required.');
  if (uid === actor.uid) throw new HttpsError('failed-precondition', 'You cannot disable your own account.');

  const target = await getAuth().updateUser(uid, { disabled });
  if (disabled) await getAuth().revokeRefreshTokens(uid);
  await db.collection('users').doc(uid).set({ disabled, ...(disabled ? { status: 'offline' } : {}) }, { merge: true });
  await audit(disabled ? 'user_disabled' : 'user_enabled', actor, { uid, email: target.email });
  return { ok: true };
});

/* ------------------------------------------------------------------ */
/* Callable: remote end session and devices (Session 5, admin, audited) */
/* ------------------------------------------------------------------ */

const DEVICE_ID_RE = /^[0-9a-f-]{36}$/i;

async function deviceName(uid: string, deviceId: string | null): Promise<string> {
  if (!deviceId) return '';
  const u = (await db.collection('users').doc(uid).get()).data();
  return String(u?.devices?.[deviceId]?.name ?? '');
}

/**
 * End a user's tracker session from the admin panel: on every computer, or on one
 * (deviceId). The desktop app watches users/{uid}.endSession and signs out when a
 * newer request arrives (only this function may write that field).
 */
export const endUserSession = onCall<{ uid: string; deviceId?: string | null }>(async (req) => {
  const actor = requireAdmin(req);
  const uid = String(req.data?.uid ?? '');
  const deviceId = req.data?.deviceId ? String(req.data.deviceId) : null;
  if (!uid) throw new HttpsError('invalid-argument', 'uid is required.');
  if (deviceId && !DEVICE_ID_RE.test(deviceId)) throw new HttpsError('invalid-argument', 'Unknown device.');
  const target = await getAuth().getUser(uid);
  await db
    .collection('users')
    .doc(uid)
    .set({ endSession: { at: FieldValue.serverTimestamp(), by: actor.uid, byEmail: actor.email, deviceId } }, { merge: true });
  await audit('session_ended_remotely', actor, { uid, email: target.email }, { deviceId, deviceName: await deviceName(uid, deviceId) });
  return { ok: true };
});

/** Remove a computer from a user's account (it can no longer be used to sign in), or allow it again. */
export const setDeviceRevoked = onCall<{ uid: string; deviceId: string; revoked: boolean }>(async (req) => {
  const actor = requireAdmin(req);
  const uid = String(req.data?.uid ?? '');
  const deviceId = String(req.data?.deviceId ?? '');
  const revoked = Boolean(req.data?.revoked);
  if (!uid || !DEVICE_ID_RE.test(deviceId)) throw new HttpsError('invalid-argument', 'uid and a device id are required.');
  const target = await getAuth().getUser(uid);
  await db
    .collection('users')
    .doc(uid)
    .set({ revokedDevices: revoked ? FieldValue.arrayUnion(deviceId) : FieldValue.arrayRemove(deviceId) }, { merge: true });
  await audit(revoked ? 'device_revoked' : 'device_allowed', actor, { uid, email: target.email }, { deviceId, deviceName: await deviceName(uid, deviceId) });
  return { ok: true };
});

/* ------------------------------------------------------------------ */
/* Triggers: daily_summaries (exactly once per record)                 */
/* ------------------------------------------------------------------ */

export const onActivityCreated = onDocumentCreated('activities/{id}', async (event) => {
  const d = event.data?.data();
  if (!d?.userId || !d.day || !d.type) return;
  await applyOnce(`activities_${event.params.id}`, d.day, summaryRef(d.userId, d.day), {
    userId: d.userId,
    orgId: d.orgId ?? ORG_ID,
    day: d.day,
    totals: { [d.type]: FieldValue.increment(Number(d.durationSec) || 0) },
    updatedAt: FieldValue.serverTimestamp(),
  });
});

export const onAppLogCreated = onDocumentCreated('application_logs/{id}', async (event) => {
  const d = event.data?.data();
  if (!d?.userId || !d.day) return;
  await applyOnce(`application_logs_${event.params.id}`, d.day, summaryRef(d.userId, d.day), {
    userId: d.userId,
    orgId: d.orgId ?? ORG_ID,
    day: d.day,
    apps: { [summaryKey(d.appName)]: FieldValue.increment(Number(d.durationSec) || 0) },
  });
});

export const onBrowserLogCreated = onDocumentCreated('browser_logs/{id}', async (event) => {
  const d = event.data?.data();
  if (!d?.userId || !d.day) return;
  await applyOnce(`browser_logs_${event.params.id}`, d.day, summaryRef(d.userId, d.day), {
    userId: d.userId,
    orgId: d.orgId ?? ORG_ID,
    day: d.day,
    domains: { [summaryKey(d.domain)]: FieldValue.increment(Number(d.durationSec) || 0) },
  });
});

/* ------------------------------------------------------------------ */
/* Trigger: tamper alert when the desktop app was killed               */
/* ------------------------------------------------------------------ */

/**
 * Alerts from desktop app events:
 *  - `app_killed`: the previous run ended without a clean exit (ended in Task Manager,
 *    crashed, or power lost). One alert per event, at any time of day.
 *  - `session_timeout` (Session 5): automatic sign-out after no keyboard/mouse input.
 *    One alert per event, inside work hours only.
 */
export const onAppEventCreated = onDocumentCreated('app_events/{id}', async (event) => {
  const d = event.data?.data();
  if (!d || !d.userId || (d.type !== 'app_killed' && d.type !== 'session_timeout')) return;
  const settings = await loadSettings();
  const at = (d.startedAt as Timestamp | undefined)?.toMillis() ?? Date.now();
  const end = (d.endedAt as Timestamp | undefined)?.toMillis() ?? at;
  if (d.type === 'session_timeout' && !isWithinWorkHours(end, settings.workHours)) return;
  const user = (await db.collection('users').doc(String(d.userId)).get()).data();
  const who = String(user?.displayName ?? user?.email ?? 'A user');
  const tz = settings.workHours.timeZone;
  const alert =
    d.type === 'app_killed'
      ? { id: `app_killed_${event.params.id}`, type: 'app_killed', message: appKilledMessage(who, d.detail, at, tz) }
      : { id: `inactive_logoff_${event.params.id}`, type: 'inactive_logoff', message: inactiveLogoffMessage(who, at, end, tz) };
  await db
    .collection('alerts')
    .doc(alert.id)
    .create({
      type: alert.type,
      userId: d.userId,
      orgId: d.orgId ?? ORG_ID,
      day: workDayKey(end, tz),
      message: alert.message,
      createdAt: FieldValue.serverTimestamp(),
      resolved: false,
    })
    .catch(() => undefined); // retried delivery: alert already exists
});

/** Audit every change to company settings (written by admins from the panel). */
export const onSettingsWritten = onDocumentWritten('settings/{id}', async (event) => {
  const before = event.data?.before.data() ?? {};
  const after = event.data?.after.data();
  if (!after) return;
  const changed = Object.keys({ ...before, ...after }).filter(
    (k) => k !== 'updatedAt' && k !== 'updatedBy' && JSON.stringify(before[k]) !== JSON.stringify(after[k]),
  );
  if (changed.length === 0) return;
  const actorUid = String(after.updatedBy ?? 'unknown');
  const actorEmail = actorUid !== 'unknown' ? (await getAuth().getUser(actorUid).catch(() => null))?.email : undefined;
  await audit('settings_changed', { uid: actorUid, email: actorEmail }, undefined, {
    fields: changed,
    after: Object.fromEntries(changed.map((k) => [k, after[k] ?? null])),
  });
});

/* ------------------------------------------------------------------ */
/* Scheduled jobs                                                       */
/* ------------------------------------------------------------------ */

/** Deletes records older than settings/main.retentionDays (default 90); audit logs after 365 days. */
export const cleanupOldLogs = onSchedule({ schedule: 'every day 02:30', timeZone: 'Asia/Karachi', timeoutSeconds: 540 }, async () => {
  const { retentionDays } = await loadSettings();
  const cutoff = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const deadline = Date.now() + 500_000;
  let total = 0;
  const jobs: [string, string][] = [...RETAINED.map((c) => [c, cutoff(retentionDays)] as [string, string]), ['audit_logs', cutoff(AUDIT_RETENTION_DAYS)]];

  for (const [col, before] of jobs) {
    while (Date.now() < deadline) {
      const snap = await db.collection(col).where('day', '<', before).limit(400).get();
      if (snap.empty) break;
      const batch = db.batch();
      snap.docs.forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
      total += snap.size;
    }
  }
  logger.info('Retention cleanup done', { retentionDays, deleted: total });
});

/**
 * Presence check, every 5 minutes:
 *  1. Users whose desktop app stopped sending heartbeats are marked offline.
 *  2. During work hours, admins get an alert when someone's app goes offline,
 *     and when someone has not started the app 30 minutes after work starts.
 */
export const markOffline = onSchedule('every 5 minutes', async () => {
  const settings = await loadSettings();
  const now = Date.now();
  const staleMs = settings.offlineAlertMinutes * 60_000;
  const users = await db.collection('users').get();
  const batch = db.batch();
  let marked = 0;
  let alerts = 0;

  const inHours = isWithinWorkHours(now, settings.workHours);
  const day = workDayKey(now, settings.workHours.timeZone);

  for (const doc of users.docs) {
    const u = doc.data();
    if (u.disabled) continue;
    const seen = (u.lastSeenAt as Timestamp | undefined)?.toMillis() ?? 0;
    const stale = now - seen > Math.min(staleMs, 15 * 60_000);

    // 1. Stale heartbeat -> offline.
    if (stale && ['active', 'idle', 'paused'].includes(u.status)) {
      batch.update(doc.ref, { status: 'offline', currentActivity: '', offlineReason: 'no_heartbeat' });
      marked++;
    }

    // Alerts only for people who use the desktop app (they accepted consent).
    if (!inHours || !u.consentAcceptedAt) continue;

    // 2a. Went offline during work hours (one alert per offline episode).
    if (seen && now - seen > staleMs && workDayKey(seen, settings.workHours.timeZone) === day) {
      const reason = offlineReasonText(u.offlineReason);
      const created = await db
        .collection('alerts')
        .doc(`went_offline_${doc.id}_${seen}`)
        .create({
          type: 'went_offline',
          userId: doc.id,
          orgId: ORG_ID,
          day,
          message: `${u.displayName ?? u.email} ${reason} during work hours.`,
          createdAt: FieldValue.serverTimestamp(),
          resolved: false,
        })
        .then(() => true)
        .catch(() => false); // already alerted for this episode
      if (created) alerts++;
    }

    // 2b. Not started 30+ minutes after work starts.
    if (minutesSinceStart(now, settings.workHours) >= 30 && (!seen || workDayKey(seen, settings.workHours.timeZone) !== day)) {
      const created = await db
        .collection('alerts')
        .doc(`not_started_${doc.id}_${day}`)
        .create({
          type: 'not_started',
          userId: doc.id,
          orgId: ORG_ID,
          day,
          message: `${u.displayName ?? u.email} has not started Activity Monitor Pro today.`,
          createdAt: FieldValue.serverTimestamp(),
          resolved: false,
        })
        .then(() => true)
        .catch(() => false);
      if (created) alerts++;
    }
  }
  if (marked) await batch.commit();
  logger.info('presence check', { marked, alerts, inHours });
});
