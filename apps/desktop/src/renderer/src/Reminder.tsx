import { useEffect, useState } from 'react';

/** Shown on every monitor that does not have the sign-in window, while nobody is signed in. */
export default function Reminder() {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = 'Signed out - Activity Monitor Pro';
  }, []);

  const signInHere = async () => {
    setBusy(true);
    try {
      await window.api.signInHere();
    } finally {
      setBusy(false);
    }
  };

  return (
    <main
      className="flex h-screen select-none flex-col justify-between border-2 border-brand-600 bg-white p-4"
      aria-labelledby="reminder-title"
      aria-describedby="reminder-text"
    >
      <div>
        <h1 id="reminder-title" className="text-base font-semibold text-slate-900">
          Activity Monitor Pro: you are signed out
        </h1>
        <p id="reminder-text" className="mt-1 text-sm text-slate-600">
          Your work timer is not running. Sign in to start it.
        </p>
      </div>
      <button className="btn-primary self-start" onClick={() => void signInHere()} disabled={busy}>
        Sign in on this screen
      </button>
    </main>
  );
}
