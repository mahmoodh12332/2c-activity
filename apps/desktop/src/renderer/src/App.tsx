import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { CONSENT_VERSION } from '@shared';
import { useAuth } from './auth';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '@shared/firebase';
import { syncOnce, useHeartbeat, useLiveStatus, useSync } from './sync';
import Login from './pages/Login';
import Consent from './pages/Consent';
import Dashboard from './pages/Dashboard';
import Settings from './pages/Settings';
import { StatusPill } from './components/StatusPill';

export default function App() {
  const { user, profile, settings } = useAuth();
  const status = useLiveStatus();
  const [appVersion, setAppVersion] = useState('');

  useEffect(() => {
    void window.api.getAppInfo().then((i) => setAppVersion(i.version));
  }, []);

  const consented = !!profile?.consentAcceptedAt && (profile.consentVersion ?? 0) >= CONSENT_VERSION;
  const ready = !!user && !!profile && consented;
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

  // Before quitting (or installing an update), upload what is queued and say why the user went offline.
  useEffect(() => {
    if (!uid) return;
    return window.api.onFlush(async (reason) => {
      await syncOnce(uid).catch(() => undefined);
      await updateDoc(doc(db, 'users', uid), {
        status: 'offline',
        currentActivity: '',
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
  useHeartbeat(uid, status, appVersion);

  if (user === undefined || (user && !profile)) {
    return <div className="flex h-screen items-center justify-center text-slate-500">Loading…</div>;
  }
  if (!user) return <Login />;
  if (!consented) return <Consent />;

  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-3">
        <div className="flex items-center gap-6">
          <span className="font-semibold text-slate-900">Activity Monitor Pro</span>
          <nav className="flex gap-1 text-sm">
            {[
              ['/', 'Dashboard'],
              ['/settings', 'Settings'],
            ].map(([to, label]) => (
              <NavLink
                key={to}
                to={to}
                end
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 ${isActive ? 'bg-brand-50 font-medium text-brand-700' : 'text-slate-600 hover:bg-slate-100'}`
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-3 text-sm text-slate-600">
          {status && <StatusPill state={status.state} />}
          <span>{profile?.displayName}</span>
        </div>
      </header>
      <main className="flex-1 overflow-y-auto p-6">
        <Routes>
          <Route path="/" element={<Dashboard status={status} />} />
          <Route path="/settings" element={<Settings status={status} appVersion={appVersion} />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
    </div>
  );
}
