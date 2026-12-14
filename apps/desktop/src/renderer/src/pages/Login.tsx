import { useEffect, useRef, useState, type FormEvent } from 'react';
import { signedOutNotice } from '@shared';
import { useAuth } from '../auth';

/**
 * Sign-in window. While it is shown, main keeps it on top of other windows and
 * hides it from screen capture and screen sharing (content protection).
 * Accessibility: labelled fields, first field focused, errors announced
 * (role="alert"), full keyboard use, visible focus, Windows high-contrast themes.
 *
 * Client-Session 1: the employee signs in with the organization's own credentials
 * (2C Health for tenant 1). Username and password go to main and on to our server,
 * which checks them with the organization; the password is never stored or logged.
 * Passwords belong to the organization, so there is no "Forgot password" here.
 */
export default function Login() {
  const { org } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Why the last session ended, when it was not the user's own Stop / Sign out (Session 5). */
  const [notice, setNotice] = useState<string | null>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = 'Sign in - Activity Monitor Pro';
    void window.api.getLastLogoff().then((l) => {
      if (l) setNotice(`${signedOutNotice(l.reason, l.idleMinutes)} (${new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`);
    });
    // When main brings the window forward, put the cursor in the first empty field.
    const onFocus = () => {
      if (document.activeElement && document.activeElement !== document.body) return;
      (usernameRef.current?.value ? passwordRef.current : usernameRef.current)?.focus();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await window.api.login(username.trim(), password);
      if (result.ok) {
        void window.api.clearLogoffNotice();
        return;
      }
      setError(result.error);
    } catch {
      setError('Sign-in failed. Please try again.');
    } finally {
      setBusy(false);
    }
    // Failed: clear the password and put the cursor back in it.
    setPassword('');
    passwordRef.current?.focus();
  };

  const describedBy = error ? 'login-error' : undefined;

  return (
    <main className="flex h-screen items-center justify-center bg-slate-100 p-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4" aria-labelledby="login-title" aria-busy={busy}>
        <div>
          <h1 id="login-title" className="text-xl font-semibold">
            Activity Monitor Pro
          </h1>
          <p className="text-sm text-slate-600">
            Sign in with your {org?.name ? `${org.name} account` : 'company account'} to start your work timer.
          </p>
        </div>
        {notice && (
          <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            {notice}
          </p>
        )}
        <div>
          <label className="label" htmlFor="username">
            {org?.usernameLabel || 'Username'}
          </label>
          <input
            id="username"
            ref={usernameRef}
            className="input"
            type="text"
            autoComplete="username"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            aria-invalid={!!error}
            aria-describedby={describedBy}
            required
          />
        </div>
        <div>
          <label className="label" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            ref={passwordRef}
            className="input"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={!!error}
            aria-describedby={describedBy}
            required
          />
        </div>
        {/* Always rendered so screen readers announce changes. */}
        <p id="login-error" role="alert" className="text-sm text-rose-700 empty:hidden">
          {error ?? ''}
        </p>
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
