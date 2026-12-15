import { useState } from 'react';
import { CONSENT_TEXT } from '@shared';
import { useAuth } from '../auth';

export default function Consent() {
  const { signOut } = useAuth();
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sent to the server (POST /me/consent) through main; tracking starts once it is saved.
  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await window.api.acceptConsent();
      if (!result.ok) setError(result.error);
    } catch {
      setError('Could not save your consent. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex h-screen items-center justify-center bg-slate-100 p-6">
      <div className="card w-full max-w-2xl space-y-5" role="region" aria-labelledby="consent-title">
        <div>
          <h1 id="consent-title" className="text-xl font-semibold">Before tracking starts</h1>
          <p className="text-sm text-slate-500">Please read what this app records and confirm.</p>
        </div>
        {/* Focusable so the notice can be scrolled with the keyboard. */}
        <div tabIndex={0} aria-label="What Activity Monitor Pro records" className="max-h-80 overflow-y-auto whitespace-pre-line rounded-lg bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">
          {CONSENT_TEXT}
        </div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span>I have read and understood what Activity Monitor Pro records, and I agree to tracking while I work.</span>
        </label>
        <p role="alert" className="text-sm text-rose-700 empty:hidden">{error ?? ''}</p>
        <div className="flex justify-between">
          <button className="btn-secondary" onClick={() => void signOut()}>
            Sign out
          </button>
          <button className="btn-primary" disabled={!checked || busy} onClick={() => void accept()}>
            {busy ? 'Saving…' : 'Agree and start'}
          </button>
        </div>
      </div>
    </main>
  );
}
