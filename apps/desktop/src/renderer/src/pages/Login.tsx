import { useEffect, useRef, useState, type FormEvent } from 'react';
import { sendPasswordResetEmail, signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from '@shared/firebase';
import { signedOutNotice } from '@shared';

/**
 * Sign-in window. While it is shown, main keeps it on top of other windows and
 * hides it from screen capture and screen sharing (content protection).
 * Accessibility: labelled fields, first field focused, errors announced
 * (role="alert"), full keyboard use, visible focus, Windows high-contrast themes.
 */
export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Why the last session ended, when it was not the user's own Stop / Sign out (Session 5). */
  const [notice, setNotice] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = 'Sign in - Activity Monitor Pro';
    void window.api.getLastLogoff().then((l) => {
      if (l) setNotice(`${signedOutNotice(l.reason, l.idleMinutes)} (${new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`);
    });
    // When main brings the window forward, put the cursor in the first empty field.
    const onFocus = () => {
      if (document.activeElement && document.activeElement !== document.body) return;
      (emailRef.current?.value ? passwordRef.current : emailRef.current)?.focus();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      void window.api.clearLogoffNotice();
    } catch (err: unknown) {
      const code = (err as { code?: string }).code ?? '';
      setError(
        code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')
          ? 'Email or password is incorrect.'
          : code.includes('user-disabled')
            ? 'This account has been disabled. Contact your administrator.'
            : code.includes('network')
              ? 'No connection. Check your internet and try again.'
              : 'Sign-in failed. Please try again.',
      );
      setPassword('');
      passwordRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!email) {
      setError('Enter your email first, then choose "Forgot password".');
      emailRef.current?.focus();
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setInfo('Password reset email sent.');
      setError(null);
    } catch {
      setError('Could not send the reset email.');
    }
  };

  const describedBy = error ? 'login-error' : undefined;

  return (
    <main className="flex h-screen items-center justify-center bg-slate-100 p-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4" aria-labelledby="login-title" aria-busy={busy}>
        <div>
          <h1 id="login-title" className="text-xl font-semibold">
            Activity Monitor Pro
          </h1>
          <p className="text-sm text-slate-600">Sign in with your company account to start your work timer.</p>
        </div>
        {notice && (
          <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            {notice}
          </p>
        )}
        <div>
          <label className="label" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            ref={emailRef}
            className="input"
            type="email"
            autoComplete="username"
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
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
        <p role="status" className="text-sm text-emerald-800 empty:hidden">
          {info ?? ''}
        </p>
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <button type="button" onClick={() => void reset()} className="link-button w-full text-center text-sm">
          Forgot password
        </button>
      </form>
    </main>
  );
}
