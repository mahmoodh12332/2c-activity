import { useEffect, useState } from 'react';
import { CONSENT_VERSION, type LiveStatus } from '@shared';
import { useAuth } from './auth';
import Login from './pages/Login';
import Consent from './pages/Consent';
import Timer from './pages/Timer';
import Setup from './pages/Setup';

function useLiveStatus(): LiveStatus | null {
  const [status, setStatus] = useState<LiveStatus | null>(null);
  useEffect(() => {
    void window.api.getStatus().then(setStatus);
    return window.api.onStatus(setStatus);
  }, []);
  return status;
}

export default function App() {
  const { server, user } = useAuth();
  const status = useLiveStatus();
  const [info, setInfo] = useState<{ version: string; deviceName: string } | null>(null);

  useEffect(() => {
    void window.api.getAppInfo().then((i) => setInfo({ version: i.version, deviceName: i.deviceName }));
  }, []);

  const consented = !!user && user.consentVersionAccepted >= CONSENT_VERSION;
  const ready = !!user && consented;

  // Start tracking only after sign-in and consent (main checks both again). Settings
  // from the server reach the trackers in main directly.
  useEffect(() => {
    if (ready) void window.api.startTracking();
  }, [ready, user?.id]);

  // No longer signed in without a sign-out (e.g. this computer's key was refused): stop quietly.
  useEffect(() => {
    if (server.phase !== 'signed_in' && server.phase !== 'starting') void window.api.stopTracking();
  }, [server.phase]);

  // Tell main what is on screen: while nobody is signed in (also on the setup screens and
  // the consent notice) the sign-in window stays on top of every monitor.
  const gate = server.phase === 'starting' ? 'loading' : server.phase !== 'signed_in' ? 'signed_out' : !consented ? 'consent' : 'signed_in';
  useEffect(() => {
    window.api.setGate(gate);
  }, [gate]);

  switch (server.phase) {
    case 'starting':
      return <div className="flex h-screen items-center justify-center text-slate-500">Loading…</div>;
    case 'needs_key':
    case 'not_set_up':
    case 'unreachable':
      return <Setup state={server} />;
    case 'signed_out':
      return <Login />;
  }
  if (!consented) return <Consent />;
  return <Timer status={status} appVersion={info?.version ?? ''} deviceName={info?.deviceName ?? ''} />;
}
