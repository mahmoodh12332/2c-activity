// Firestore security rules tests. Needs the Firestore emulator (Java):
//   npx firebase emulators:exec --only firestore "node --test tests/rules/*.test.mjs"
import { after, before, beforeEach, describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where } from 'firebase/firestore';

let env;
const now = Timestamp.now();
const log = (uid, extra = {}) => ({
  userId: uid,
  orgId: 'main',
  day: '2026-12-07',
  startedAt: now,
  endedAt: now,
  durationSec: 60,
  ...extra,
});

const employee = () => env.authenticatedContext('emp1', { role: 'employee', orgId: 'main' }).firestore();
const other = () => env.authenticatedContext('emp2', { role: 'employee', orgId: 'main' }).firestore();
const admin = () => env.authenticatedContext('admin1', { role: 'admin', orgId: 'main' }).firestore();
const anon = () => env.unauthenticatedContext().firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-activity-monitor',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users/emp1'), { uid: 'emp1', role: 'employee', orgId: 'main', email: 'e@x.com', status: 'offline' });
    await setDoc(doc(db, 'activities/a1'), log('emp1', { type: 'app', label: 'Code' }));
    await setDoc(doc(db, 'alerts/al1'), { type: 'went_offline', userId: 'emp1', orgId: 'main', day: '2026-12-07', message: 'm', createdAt: now, resolved: false });
    await setDoc(doc(db, 'audit_logs/au1'), { action: 'user_created', actorUid: 'admin1', orgId: 'main', day: '2026-12-07', createdAt: now });
  });
});

describe('log collections', () => {
  it('lets an employee add their own records', async () => {
    await assertSucceeds(setDoc(doc(employee(), 'activities/new'), log('emp1', { type: 'app', label: 'Code' })));
    await assertSucceeds(setDoc(doc(employee(), 'application_logs/new'), log('emp1', { appName: 'Code' })));
    await assertSucceeds(setDoc(doc(employee(), 'app_events/new'), log('emp1', { type: 'app_quit', durationSec: 0, detail: 'x' })));
    await assertSucceeds(setDoc(doc(employee(), 'app_events/killed'), log('emp1', { type: 'app_killed', durationSec: 0, detail: 'x' })));
    // Session 4: microphone calls, activity level, internet outages.
    await assertSucceeds(setDoc(doc(employee(), 'calls/mic'), log('emp1', { provider: 'other', detectedBy: 'microphone', title: 'x', app: 'Microsoft Teams' })));
    await assertSucceeds(setDoc(doc(employee(), 'activities/level'), log('emp1', { type: 'app', label: 'Code', activeSec: 42, activeMinutes: [42] })));
    await assertSucceeds(setDoc(doc(employee(), 'app_events/lost'), log('emp1', { type: 'internet_lost', durationSec: 0, detail: 'x' })));
    await assertSucceeds(setDoc(doc(employee(), 'app_events/outage'), log('emp1', { type: 'internet_outage', durationSec: 300, detail: 'Connection restored' })));
    // Session 5: sign-out events with the device, pause records with a reason.
    const dev = { deviceId: '11111111-2222-3333-4444-555555555555', deviceName: 'FRONTDESK-07' };
    for (const type of ['session_timeout', 'session_locked', 'session_sleep', 'session_os_logoff', 'session_ended_remotely', 'device_revoked']) {
      await assertSucceeds(setDoc(doc(employee(), `app_events/${type}`), log('emp1', { type, durationSec: type === 'session_timeout' ? 360 : 0, detail: 'x', ...dev })));
    }
    await assertSucceeds(setDoc(doc(employee(), 'activities/pause'), log('emp1', { type: 'pause', label: 'Paused · Lunch', reason: 'Lunch' })));
  });

  it("refuses records written for someone else, or with a bad shape", async () => {
    await assertFails(setDoc(doc(employee(), 'activities/x'), log('emp2', { type: 'app', label: 'x' })));
    await assertFails(setDoc(doc(employee(), 'activities/x'), log('emp1', { type: 'hacking', label: 'x' })));
    await assertFails(setDoc(doc(employee(), 'activities/x'), log('emp1', { type: 'app', label: 'x', durationSec: 999999 })));
    await assertFails(setDoc(doc(employee(), 'app_events/x'), log('emp1', { type: 'made_up', detail: 'x' })));
    await assertFails(setDoc(doc(employee(), 'calls/x'), log('emp1', { provider: 'skype', detectedBy: 'microphone', title: 'x' })));
    await assertFails(setDoc(doc(employee(), 'app_events/x'), log('emp1', { type: 'internet_outage', durationSec: 90000, detail: 'x' })));
  });

  it('keeps records append-only for everyone', async () => {
    await assertFails(updateDoc(doc(employee(), 'activities/a1'), { durationSec: 1 }));
    await assertFails(deleteDoc(doc(employee(), 'activities/a1')));
    await assertFails(deleteDoc(doc(admin(), 'activities/a1')));
    // A retried write of an existing id is an update: refused (the desktop app treats this as "already saved").
    await assertFails(setDoc(doc(employee(), 'activities/a1'), log('emp1', { type: 'app', label: 'Code' })));
  });

  it('lets people read only their own records; admins read all', async () => {
    await assertSucceeds(getDoc(doc(employee(), 'activities/a1')));
    await assertFails(getDoc(doc(other(), 'activities/a1')));
    await assertSucceeds(getDoc(doc(admin(), 'activities/a1')));
    await assertSucceeds(getDocs(query(collection(employee(), 'activities'), where('userId', '==', 'emp1'))));
    await assertFails(getDocs(collection(other(), 'activities')));
    await assertFails(getDoc(doc(anon(), 'activities/a1')));
  });
});

describe('users', () => {
  it('lets a user update status fields but never their role', async () => {
    await assertSucceeds(updateDoc(doc(employee(), 'users/emp1'), { status: 'active', timeZone: 'Asia/Karachi', offlineReason: '' }));
    await assertFails(updateDoc(doc(employee(), 'users/emp1'), { role: 'admin' }));
    await assertFails(updateDoc(doc(employee(), 'users/emp1'), { disabled: false }));
  });

  it('lets a user report their devices, but not clear a remote end-session or a revoked device (Session 5)', async () => {
    await assertSucceeds(
      updateDoc(doc(employee(), 'users/emp1'), {
        currentDeviceId: '11111111-2222-3333-4444-555555555555',
        'devices.11111111-2222-3333-4444-555555555555.name': 'FRONTDESK-07',
        'devices.11111111-2222-3333-4444-555555555555.lastSeenAt': now,
        pauseReason: 'Lunch',
      }),
    );
    await assertFails(updateDoc(doc(employee(), 'users/emp1'), { revokedDevices: [] }));
    await assertFails(updateDoc(doc(employee(), 'users/emp1'), { endSession: null }));
    const newbie = env.authenticatedContext('new2', {}).firestore();
    await assertFails(setDoc(doc(newbie, 'users/new2'), { role: 'employee', orgId: 'main', revokedDevices: [] }));
  });

  it('lets a new user create their own profile only as an employee', async () => {
    const newbie = env.authenticatedContext('new1', {}).firestore();
    await assertFails(setDoc(doc(newbie, 'users/new1'), { role: 'admin', orgId: 'main' }));
    await assertSucceeds(setDoc(doc(newbie, 'users/new1'), { role: 'employee', orgId: 'main' }));
  });
});

describe('alerts, audit log and summaries', () => {
  it('shows alerts only to admins, who can only mark them resolved as themselves', async () => {
    await assertFails(getDoc(doc(employee(), 'alerts/al1')));
    await assertSucceeds(getDoc(doc(admin(), 'alerts/al1')));
    await assertSucceeds(updateDoc(doc(admin(), 'alerts/al1'), { resolved: true, resolvedAt: now, resolvedBy: 'admin1' }));
    await assertFails(updateDoc(doc(admin(), 'alerts/al1'), { message: 'edited' }));
    await assertFails(updateDoc(doc(admin(), 'alerts/al1'), { resolved: true, resolvedAt: now, resolvedBy: 'someone-else' }));
    await assertFails(setDoc(doc(admin(), 'alerts/new'), { type: 'went_offline' }));
  });

  it('keeps the audit log read-only, for admins', async () => {
    await assertSucceeds(getDoc(doc(admin(), 'audit_logs/au1')));
    await assertFails(getDoc(doc(employee(), 'audit_logs/au1')));
    await assertFails(setDoc(doc(admin(), 'audit_logs/fake'), { action: 'x' }));
    await assertFails(deleteDoc(doc(admin(), 'audit_logs/au1')));
  });

  it('never lets clients write summaries or exactly-once markers', async () => {
    await assertFails(setDoc(doc(admin(), 'daily_summaries/x'), { userId: 'emp1' }));
    await assertFails(setDoc(doc(admin(), 'summary_marks/x'), { day: 'x' }));
  });
});

describe('settings', () => {
  it('lets only admins change settings, and only in their own name', async () => {
    await assertSucceeds(getDoc(doc(employee(), 'settings/main')));
    await assertFails(setDoc(doc(employee(), 'settings/main'), { idleThresholdSec: 60, updatedBy: 'emp1' }));
    await assertFails(setDoc(doc(admin(), 'settings/main'), { idleThresholdSec: 60, updatedBy: 'someone-else' }));
    await assertSucceeds(setDoc(doc(admin(), 'settings/main'), { idleThresholdSec: 60, updatedBy: 'admin1' }));
  });
});
