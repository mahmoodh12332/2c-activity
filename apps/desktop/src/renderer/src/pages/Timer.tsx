import { useEffect, useRef, useState } from 'react';
import { callProviderLabel, eventLabel, formatClock, type LiveStatus } from '@shared';
import type { SessionEventRow, UpdateState } from '../../../preload/api';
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

/** Where Stop / Sign out is (Client-Session 3: today's EOD is checked before signing out). */
type StopStep =
  | { step: 'idle' }
  | { step: 'confirm' }
  | { step: 'checking' }
  | { step: 'eod_missing'; day: string }
  | { step: 'eod_saved' }
  | { step: 'unreachable'; message: string };

/**
 * The desktop main window (Session 5): the work timer, Pause with a reason / Resume,
 * and Stop / Sign out. Stop / Sign out checks today's end-of-day report first and opens
 * the report window when it is missing (Client-Session 3). No settings here: they live
 * in the admin web portal.
 */
export default function Timer({ status, appVersion, deviceName }: { status: LiveStatus | null; appVersion: string; deviceName: string }) {
  const { user, settings, signOut, signOutAnyway, signingOut } = useAuth();
  const now = useNow();
  const [picking, setPicking] = useState(false);
  const [stop, setStop] = useState<StopStep>({ step: 'idle' });
  const [update, setUpdate] = useState<UpdateState>({ status: 'idle' });
  const pauseButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    document.title = 'Activity Monitor Pro';
    void window.api.getUpdate().then(setUpdate);
    return window.api.onUpdateState(setUpdate);
  }, []);

  // Today's report saved (in the report window) while sign-out waits for it: offer to sign out now.
  useEffect(
    () =>
      window.api.onEodSaved((day) => {
        setStop((s) => (s.step === 'eod_missing' && s.day === day ? { step: 'eod_saved' } : s));
      }),
    [],
  );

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

  const runSignOut = async (anyway = false) => {
    setStop({ step: 'checking' });
    const result = await (anyway ? signOutAnyway() : signOut());
    switch (result.outcome) {
      case 'eod_missing':
        setStop({ step: 'eod_missing', day: result.day });
        break;
      case 'unreachable':
        setStop({ step: 'unreachable', message: result.message });
        break;
      default:
        setStop({ step: 'idle' });
    }
  };
  const keepWorking = () => setStop({ step: 'idle' });
  const stopButton = 'btn flex-1 bg-rose-600 text-white hover:bg-rose-700';

  return (
    <div className="flex h-screen flex-col bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3">
        <div className="min-w-0">
          <p className="truncate font-semibold text-slate-900">{user.displayName}</p>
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

          {stop.step === 'idle' && (
            <button className="btn w-full border border-rose-300 bg-white py-3 text-base text-rose-700 hover:bg-rose-50" disabled={signingOut} onClick={() => setStop({ step: 'confirm' })}>
              Stop / Sign out
            </button>
          )}
          {stop.step === 'confirm' && (
            <div className="card space-y-3 p-3" role="group" aria-labelledby="stop-q">
              <p id="stop-q" className="text-sm text-slate-700">
                Stop the timer and sign out? Tracking stops on this computer and your administrator sees the sign-out.
              </p>
              <div className="flex gap-2">
                <button className="btn-secondary flex-1" onClick={keepWorking} autoFocus>
                  Keep working
                </button>
                <button className={stopButton} disabled={signingOut} onClick={() => void runSignOut()}>
                  {signingOut ? 'Signing out…' : 'Stop and sign out'}
                </button>
              </div>
            </div>
          )}
          {stop.step === 'checking' && (
            <div className="card p-3" role="status">
              <p className="text-sm text-slate-700">{signingOut ? 'Signing out…' : "Checking today's end-of-day report…"}</p>
            </div>
          )}
          {stop.step === 'eod_missing' && (
            <div className="card space-y-3 border-amber-300 bg-amber-50 p-3" role="alert">
              <p className="text-sm text-amber-900">
                Today's end-of-day report is missing. Write it in the report window; you can sign out once it is saved.
              </p>
              <div className="flex gap-2">
                <button className="btn-secondary flex-1" onClick={keepWorking}>
                  Keep working
                </button>
                <button className="btn-primary flex-1" onClick={() => void window.api.openEod(stop.day, true)} autoFocus>
                  Open the report
                </button>
              </div>
            </div>
          )}
          {stop.step === 'eod_saved' && (
            <div className="card space-y-3 p-3" role="group" aria-labelledby="stop-saved">
              <p id="stop-saved" className="text-sm text-slate-700">
                Today's report is saved. Stop the timer and sign out now?
              </p>
              <div className="flex gap-2">
                <button className="btn-secondary flex-1" onClick={keepWorking}>
                  Keep working
                </button>
                <button className={stopButton} disabled={signingOut} onClick={() => void runSignOut()} autoFocus>
                  Stop and sign out
                </button>
              </div>
            </div>
          )}
          {stop.step === 'unreachable' && (
            <div className="card space-y-3 border-amber-300 bg-amber-50 p-3" role="alert">
              <p className="text-sm text-amber-900">{stop.message}</p>
              <div className="flex gap-2">
                <button className="btn-secondary flex-1" onClick={keepWorking} autoFocus>
                  Keep working
                </button>
                <button className={stopButton} disabled={signingOut} onClick={() => void runSignOut(true)}>
                  Sign out anyway
                </button>
              </div>
            </div>
          )}

          <button className="btn-secondary w-full" disabled={stopped} onClick={() => void window.api.openEod()}>
            End-of-day report…
          </button>
        </section>

        <SessionsToday status={status} />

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

/** The employee's own session events today on this computer (sign-ins, sign-outs, automatic sign-outs, pauses, outages). */
function SessionsToday({ status }: { status: LiveStatus }) {
  const [rows, setRows] = useState<SessionEventRow[]>([]);

  // Kept by main from the records it queues; reloaded whenever the tracking state or the queue changes.
  useEffect(() => {
    void window.api.getSessionsToday().then(setRows);
  }, [status.state, status.queueSize, status.timer.day]);

  const list = rows.slice(-30).reverse();

  return (
    <details className="card p-3">
      <summary className="cursor-pointer text-sm font-medium text-slate-700">My sessions today ({list.length})</summary>
      {list.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">Nothing yet today.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {list.map((r) => (
            <li key={r.id} className="text-xs">
              <span className="font-medium text-slate-700">
                {clock(r.startedAt)} · {eventLabel(r.type)}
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
