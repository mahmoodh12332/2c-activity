import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, onSnapshot, orderBy, query, where, type Timestamp } from 'firebase/firestore';
import { db } from '@shared/firebase';
import { callProviderLabel, eventLabel, formatClock, isSessionEvent, localDay, type LiveStatus } from '@shared';
import type { UpdateState } from '../../../preload/api';
import { useAuth } from '../auth';
import { StatusPill } from '../components/StatusPill';

function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

interface EventRow {
  id: string;
  type: string;
  detail?: string;
  deviceName?: string;
  startedAt: Timestamp;
}

/**
 * The desktop main window (Session 5): the work timer, Pause with a reason / Resume,
 * and Stop / Sign out. The end-of-day report is added to Stop in Session 8. No
 * settings here: they live in the admin web portal.
 */
export default function Timer({ status, appVersion, deviceName }: { status: LiveStatus | null; appVersion: string; deviceName: string }) {
  const { user, profile, settings, signOut, signingOut } = useAuth();
  const now = useNow();
  const [picking, setPicking] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [update, setUpdate] = useState<UpdateState>({ status: 'idle' });
  const pauseButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    document.title = 'Activity Monitor Pro';
    void window.api.getUpdate().then(setUpdate);
    return window.api.onUpdateState(setUpdate);
  }, []);

  if (!status || !user) return <div className="flex h-screen items-center justify-center text-slate-500">Loading…</div>;

  const t = status.timer;
  const running = (mode: 'work' | 'break') => (t.mode === mode && t.since ? Math.max(0, now - t.since) : 0);
  const worked = (t.workedMs + running('work')) / 1000;
  const onBreak = (t.breakMs + running('break')) / 1000;
  const paused = status.state === 'paused';
  const stopped = status.state === 'stopped';
  const warningLeft = status.warning ? Math.max(0, Math.ceil((status.warning.endsAt - now) / 1000)) : 0;

  const headline = {
    active: status.current ? `Tracking · ${status.current}` : 'Tracking',
    idle: 'Idle: no keyboard or mouse input',
    paused: `On a break: ${status.pauseReason ?? 'Paused'}${status.currentSince ? ` since ${clock(status.currentSince)}` : ''}`,
    stopped: signingOut ? 'Signing out…' : 'Not tracking',
  }[status.state];

  const pause = async (reason: string) => {
    setPicking(false);
    await window.api.pause(reason);
  };

  return (
    <div className="flex h-screen flex-col bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3">
        <div className="min-w-0">
          <p className="truncate font-semibold text-slate-900">{profile?.displayName}</p>
          <p className="truncate text-xs text-slate-500">{deviceName}</p>
        </div>
        <StatusPill state={status.state} />
      </header>

      <main className="flex-1 space-y-4 overflow-y-auto p-5">
        {status.warning && (
          <div role="alert" className="card border-amber-300 bg-amber-50">
            <p className="text-sm font-medium text-amber-900">No input detected. You will be signed out in {warningLeft} s.</p>
            <button className="btn-primary mt-2" onClick={() => void window.api.stillHere()}>
              Still here
            </button>
          </div>
        )}

        <section className="card text-center" aria-labelledby="timer-label">
          <p id="timer-label" className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Worked today
          </p>
          <p className="mt-1 font-mono text-5xl font-semibold tabular-nums text-slate-900" aria-live="off">
            {formatClock(worked)}
          </p>
          <p className="mt-2 text-sm text-slate-500">
            {status.sessionStartedAt ? `Signed in at ${clock(status.sessionStartedAt)}` : ''}
            {onBreak >= 1 ? ` · Breaks ${formatClock(onBreak)}` : ''}
          </p>
          <p className="mt-3 truncate text-sm font-medium text-slate-700" title={headline}>
            {headline}
          </p>
          {status.activeCalls.length > 0 && (
            <p className="mt-2">
              <span className="rounded bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800">
                In {status.activeCalls.map((c) => callProviderLabel(c.provider, c.app)).join(' + ')} call
              </span>
            </p>
          )}
        </section>

        <section className="space-y-2" aria-label="Timer controls">
          {paused ? (
            <button className="btn-primary w-full py-3 text-base" onClick={() => void window.api.resume()}>
              Resume
            </button>
          ) : (
            <button
              ref={pauseButton}
              className="btn-secondary w-full py-3 text-base"
              disabled={stopped}
              aria-expanded={picking}
              aria-controls="break-reasons"
              onClick={() => setPicking((p) => !p)}
            >
              Pause…
            </button>
          )}
          {picking && !paused && (
            <fieldset id="break-reasons" className="card space-y-1 p-3">
              <legend className="px-1 text-sm font-medium text-slate-700">Reason for the break</legend>
              {settings.breakReasons.map((r, i) => (
                <button key={r} autoFocus={i === 0} className="btn-secondary w-full justify-start" onClick={() => void pause(r)}>
                  {r}
                </button>
              ))}
              <button
                className="link-button px-1 text-sm"
                onClick={() => {
                  setPicking(false);
                  pauseButton.current?.focus();
                }}
              >
                Cancel
              </button>
            </fieldset>
          )}

          {confirmStop ? (
            <div className="card space-y-3 p-3" role="group" aria-labelledby="stop-q">
              <p id="stop-q" className="text-sm text-slate-700">
                Stop the timer and sign out? Tracking stops on this computer and your administrator sees the sign-out.
              </p>
              <div className="flex gap-2">
                <button className="btn-secondary flex-1" onClick={() => setConfirmStop(false)} autoFocus>
                  Keep working
                </button>
                <button className="btn flex-1 bg-rose-600 text-white hover:bg-rose-700" disabled={signingOut} onClick={() => void signOut()}>
                  {signingOut ? 'Signing out…' : 'Stop and sign out'}
                </button>
              </div>
            </div>
          ) : (
            <button className="btn w-full border border-rose-300 bg-white py-3 text-base text-rose-700 hover:bg-rose-50" disabled={signingOut} onClick={() => setConfirmStop(true)}>
              Stop / Sign out
            </button>
          )}
        </section>

        <SessionsToday uid={user.uid} />

        {update.status === 'ready' && (
          <div className="card flex items-center justify-between gap-3 border-brand-100 bg-brand-50 p-3">
            <p className="text-sm">Update {update.version} is ready.</p>
            <button className="btn-primary" onClick={() => void window.api.installUpdate()}>
              Restart to update
            </button>
          </div>
        )}
      </main>

      <footer className="space-y-0.5 border-t border-slate-200 bg-white px-5 py-2 text-xs text-slate-500">
        <p>
          {!status.online ? <span className="text-amber-700">Offline: records are kept and upload when the connection is back. </span> : null}
          {status.queueSize > 0 ? `${status.queueSize} records waiting to upload` : 'All records uploaded'}
          {status.lastSyncError ? <span className="text-rose-600"> · Upload problem: {status.lastSyncError}</span> : null}
        </p>
        <p className="flex justify-between gap-2">
          <span>
            v{appVersion} · Browser extension {status.extensionConnected ? 'connected' : 'not connected'}
          </span>
          <button className="link-button" onClick={() => void window.api.openLogs()}>
            Log files
          </button>
        </p>
      </footer>
    </div>
  );
}

/** The employee's own session events today (sign-ins, sign-outs, automatic sign-outs, outages). */
function SessionsToday({ uid }: { uid: string }) {
  const [rows, setRows] = useState<EventRow[]>([]);
  const today = localDay();

  useEffect(() => {
    const q = query(collection(db, 'app_events'), where('userId', '==', uid), where('day', '==', today), orderBy('startedAt'));
    return onSnapshot(
      q,
      (snap) => setRows(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EventRow, 'id'>) }))),
      (err) => console.error('app_events query failed', err),
    );
  }, [uid, today]);

  const list = useMemo(() => rows.filter((r) => isSessionEvent(r.type) || r.type === 'tracking_paused' || r.type === 'tracking_resumed').slice(-30).reverse(), [rows]);

  return (
    <details className="card p-3">
      <summary className="cursor-pointer text-sm font-medium text-slate-700">My sessions today ({list.length})</summary>
      {list.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">Nothing uploaded yet today.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {list.map((r) => (
            <li key={r.id} className="text-xs">
              <span className="font-medium text-slate-700">
                {clock(r.startedAt.toMillis())} · {eventLabel(r.type)}
              </span>
              {r.deviceName ? <span className="text-slate-400"> · {r.deviceName}</span> : null}
              {r.detail ? <span className="block text-slate-500">{r.detail}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
