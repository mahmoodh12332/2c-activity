import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { DEFAULT_SETTINGS, type OrgSettings } from '@shared';
import type { OrgInfo, ServerState, SessionUser, SignOutResult } from '../../preload/api';

interface AuthState {
  /** What main knows about the organization and the server sign-in (Client-Session 1). */
  server: ServerState;
  org: OrgInfo | null;
  user: SessionUser | null;
  settings: OrgSettings;
  /**
   * Stop / Sign out: main checks today's EOD first, then ends the tracker session and
   * signs out of the server. The result says whether that happened or what stopped it.
   */
  signOut: () => Promise<SignOutResult>;
  /** Sign out although today's EOD could not be checked (server unreachable). */
  signOutAnyway: () => Promise<SignOutResult>;
  /** True while a sign-out is in progress. */
  signingOut: boolean;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [server, setServer] = useState<ServerState>({ phase: 'starting' });
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    void window.api.getServerState().then(setServer);
    return window.api.onServerState(setServer);
  }, []);

  // Every sign-out (Stop, automatic, server) ends in main: the session is closed into
  // the encrypted queue and the server sign-in removed. Show "Signing out…" until main
  // reports that nobody is signed in.
  useEffect(() => window.api.onSessionEnded(() => setSigningOut(true)), []);
  useEffect(() => {
    if (server.phase !== 'signed_in') setSigningOut(false);
  }, [server.phase]);

  const finish = (result: SignOutResult): SignOutResult => {
    if (result.outcome === 'signed_out') setSigningOut(true);
    return result;
  };
  const signOut = async () => finish(await window.api.signOut());
  const signOutAnyway = async () => finish(await window.api.signOutAnyway());

  const org = server.phase === 'signed_in' || server.phase === 'signed_out' ? server.org : null;
  const settings = server.phase === 'signed_in' || server.phase === 'signed_out' ? server.settings : DEFAULT_SETTINGS;
  const user = server.phase === 'signed_in' ? server.user : null;

  return <Ctx.Provider value={{ server, org, user, settings, signOut, signOutAnyway, signingOut }}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
