import { useEffect, useRef, useState } from 'react';
import type { IdleWarning } from '@shared';

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/**
 * "Are you still there?" shown on every monitor before an automatic sign-out
 * (Session 5). Loads without Firebase. Any keyboard or mouse input, or the button,
 * keeps the session going; screen readers hear the countdown at 60, 30 and 10 s.
 */
export default function Warning() {
  const [warning, setWarning] = useState<IdleWarning | null>(null);
  const [now, setNow] = useState(Date.now());
  const [announce, setAnnounce] = useState('');
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    document.title = 'Are you still there? - Activity Monitor Pro';
    void window.api.getWarning().then(setWarning);
    const off = window.api.onWarning(setWarning);
    const t = setInterval(() => setNow(Date.now()), 250);
    // When main gives this window focus, put it on the button so Enter answers.
    const onFocus = () => button.current?.focus();
    window.addEventListener('focus', onFocus);
    return () => {
      off();
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const left = warning ? Math.max(0, Math.ceil((warning.endsAt - now) / 1000)) : 0;

  useEffect(() => {
    if (left === 60 || left === 30 || left === 10) setAnnounce(`Signing out in ${left} seconds.`);
  }, [left]);

  return (
    <main
      role="alertdialog"
      aria-labelledby="warning-title"
      aria-describedby="warning-text"
      className="flex h-screen select-none flex-col justify-between border-4 border-amber-500 bg-white p-5"
    >
      <div>
        <h1 id="warning-title" className="text-lg font-semibold text-slate-900">
          Are you still there?
        </h1>
        <p id="warning-text" className="mt-1 text-sm text-slate-600">
          {warning ? `No keyboard or mouse input since ${clock(warning.lastInputAt)}. ` : ''}
          Activity Monitor Pro will sign you out in <strong className="tabular-nums text-slate-900">{mmss(left)}</strong>. The time without input is not
          counted as work.
        </p>
        <p className="sr-only" aria-live="assertive">
          {announce}
        </p>
      </div>
      <button ref={button} autoFocus className="btn-primary self-start px-6 text-base" onClick={() => void window.api.stillHere()}>
        Still here
      </button>
    </main>
  );
}
