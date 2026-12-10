import { useEffect, useRef, useState } from 'react';
import { CONSENT_VERSION } from '@shared';
import { useAuth } from './auth';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '@shared/firebase';
import { syncOnce, useHeartbeat, useLiveStatus, useSync } from './sync';
import Login from './pages/Login';
import Consent from './pages/Consent';
import Timer from './pages/Timer';

export default function App() {
  const { user, profile, settings } = useAuth();
  const status = useLiveStatus();
  const [info, setInfo] = useState<{ version: string; deviceId: string; deviceName: string } | null>(null);

  useEffect(() => {
    void window.api.getAppInfo().then((i) => setInfo({ version: i.version, deviceId: i.deviceId, deviceName: i.deviceName }));
  }, []);

  const deviceId = info?.deviceId ?? '';
  const consented = !!profile?.consentAcceptedAt && (profile.consentVersion ?? 0) >= CONSENT_VERSION;
  // An admin removed this computer from the account: no tracking on it (Session 5).
  const revoked = !!deviceId && !!profile?.revokedDevices?.includes(deviceId);
  const ready = !!user && !!profile && consented && !!info && !revoked;
  const uid = ready ? user!.uid : null;

  // Start tracking only after sign-in and consent; push setting changes to the trackers.
  useEffect(() => {
    if (uid) void window.api.startTracking(uid, settings);
  }, [uid]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (uid) void window.api.updateSettings(settings);
  }, [uid, settings]);

  useEffect(() => {
    if (user === null) void window.api.stopTracking();
  }, [user]);

  // Revoked computer: end the session (if any) and sign out with a notice on the sign-in window.
  useEffect(() => {
    if (user && revoked) void window.api.endSession('device_revoked');
  }, [user, revoked]);

  // Remote "end session" from the admin panel: act only on a request made after this
  // sign-in (compared with the value seen at sign-in, so PC clock errors don't matter).
  const endSeen = useRef<number | null>(null);
  const endAt = profile?.endSession?.at?.toMillis?.() ?? 0;
  const endDevice = profile?.endSession?.deviceId ?? null;
  useEffect(() => {
    if (!uid) {
      endSeen.current = null;
      return;
    }
    if (endSeen.current === null) {
      endSeen.current = endAt;
      return;
    }
    if (endAt > endSeen.current) {
      endSeen.current = endAt;
      if (!endDevice || endDevice === deviceId) void window.api.endSession('remote');
    }
  }, [uid, endAt, endDevice, deviceId]);

  // Before quitting (or installing an update), upload what is queued and say why the user went offline.
  useEffect(() => {
    if (!uid) return;
    return window.api.onFlush(async (reason) => {
      await syncOnce(uid).catch(() => undefined);
      await updateDoc(doc(db, 'users', uid), {
        status: 'offline',
        currentActivity: '',
        pauseReason: '',
        offlineReason: reason === 'quit' ? 'quit' : 'updating',
        lastSeenAt: serverTimestamp(),
      }).catch(() => undefined);
    });
  }, [uid]);

  // Tell main what is on screen: while signed out (or on the consent notice) the
  // sign-in window stays on top of every monitor.
  const gate = user === undefined || (user && !profile) ? 'loading' : !user ? 'signed_out' : !consented ? 'consent' : 'signed_in';
  useEffect(() => {
    window.api.setGate(gate);
  }, [gate]);

  useSync(uid, settings.syncIntervalSec);
  useHeartbeat(uid, status, info?.version ?? '', uid && info ? { id: info.deviceId, name: info.deviceName, known: !!profile?.devices?.[info.deviceId] } : null);

  if (user === undefined || (user && !profile)) {
    return <div className="flex h-screen items-center justify-center text-slate-500">Loading…</div>;
  }
  if (!user) return <Login />;
  if (!consented) return <Consent />;
  if (revoked) return <div className="flex h-screen items-center justify-center p-6 text-center text-slate-500">Signing out…</div>;

  return <Timer status={status} appVersion={info?.version ?? ''} deviceName={info?.deviceName ?? ''} />;
}
