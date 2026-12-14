import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ServerState } from '../../../preload/api';

type SetupState = Extract<ServerState, { phase: 'needs_key' | 'not_set_up' | 'unreachable' }>;

/**
 * Before anyone can sign in (Client-Session 1, Q28):
 * - no client key on this computer → ask for it once (the installer normally writes it);
 * - the server refused the key → "this computer is not set up for an organization", no tracking;
 * - first start and the server cannot be reached → say so; main keeps trying.
 * Shown in the sign-in window, which stays on top like the sign-in page.
 */
export default function Setup({ state }: { state: SetupState }) {
  useEffect(() => {
    document.title = 'Set up - Activity Monitor Pro';
  }, []);

  return (
    <main className="flex h-screen items-center justify-center bg-slate-100 p-4">
      {state.phase === 'needs_key' ? (
        <KeyForm defaultBaseUrl={state.defaultBaseUrl} />
      ) : state.phase === 'not_set_up' ? (
        <NotSetUp code={state.code} />
      ) : (
        <Unreachable message={state.message} />
      )}
    </main>
  );
}

function KeyForm({ defaultBaseUrl }: { defaultBaseUrl: string }) {
  const [key, setKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(defaultBaseUrl);
  // The server address is asked only when there is no built-in one (until the production URL is set).
  const [showAddress, setShowAddress] = useState(!defaultBaseUrl);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const keyRef = useRef<HTMLInputElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await window.api.saveClientKey(key.trim(), baseUrl.trim());
      if (!result.ok) {
        setError(result.error);
        keyRef.current?.focus();
      }
    } catch {
      setError('Could not check the key. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const describedBy = error ? 'setup-error' : 'key-help';

  return (
    <form onSubmit={submit} className="card w-full max-w-sm space-y-4" aria-labelledby="setup-title" aria-busy={busy}>
      <div>
        <h1 id="setup-title" className="text-xl font-semibold">
          Set up this computer
        </h1>
        <p className="text-sm text-slate-600">
          Activity Monitor Pro needs your organization's client key. Your IT team or administrator has it. This is asked only once.
        </p>
      </div>
      <div>
        <label className="label" htmlFor="client-key">
          Client key
        </label>
        <input
          id="client-key"
          ref={keyRef}
          className="input font-mono"
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          autoFocus
          value={key}
          onChange={(e) => setKey(e.target.value)}
          aria-invalid={!!error}
          aria-describedby={describedBy}
          required
        />
        <p id="key-help" className="mt-1 text-xs text-slate-500">
          The key identifies your organization. It is not a password.
        </p>
      </div>
      {showAddress ? (
        <div>
          <label className="label" htmlFor="base-url">
            Server address
          </label>
          <input
            id="base-url"
            className="input"
            type="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://…/api/v1"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            required
          />
        </div>
      ) : (
        <button type="button" className="link-button text-sm" onClick={() => setShowAddress(true)}>
          Use a different server address
        </button>
      )}
      <p id="setup-error" role="alert" className="text-sm text-rose-700 empty:hidden">
        {error ?? ''}
      </p>
      <button type="submit" className="btn-primary w-full" disabled={busy}>
        {busy ? 'Checking…' : 'Save and continue'}
      </button>
    </form>
  );
}

function NotSetUp({ code }: { code: 'invalid_client_key' | 'client_key_revoked' }) {
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    try {
      await window.api.retryServer();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card w-full max-w-sm space-y-4" aria-labelledby="not-set-up-title">
      <div>
        <h1 id="not-set-up-title" className="text-xl font-semibold">
          This computer is not set up for an organization
        </h1>
        <p role="alert" className="mt-2 text-sm text-slate-600">
          {code === 'client_key_revoked'
            ? "This computer's client key has been revoked by your organization."
            : "The server does not recognise this computer's client key."}{' '}
          Activity tracking is off. Contact your IT team or administrator.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" onClick={() => void retry()} disabled={busy}>
          {busy ? 'Checking…' : 'Try again'}
        </button>
        <button className="btn-secondary" onClick={() => void window.api.changeClientKey()}>
          Enter a new key
        </button>
      </div>
    </section>
  );
}

function Unreachable({ message }: { message: string }) {
  return (
    <section className="card w-full max-w-sm space-y-4" aria-labelledby="unreachable-title">
      <div>
        <h1 id="unreachable-title" className="text-xl font-semibold">
          Can't reach the server
        </h1>
        <p role="alert" className="mt-2 text-sm text-slate-600">
          {message}
        </p>
      </div>
      <button className="btn-primary" onClick={() => void window.api.retryServer()}>
        Try again
      </button>
    </section>
  );
}
