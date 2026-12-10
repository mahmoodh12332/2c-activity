import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signOut as fbSignOut, type User } from 'firebase/auth';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '@shared/firebase';
import { DEFAULT_SETTINGS, ORG_ID, mergeSettings, type OrgSettings, type SessionEndReason, type UserProfile } from '@shared';
import { flushBeforeSignOut } from './sync';

interface AuthState {
  /** undefined while Firebase restores the session. */
  user: User | null | undefined;
  profile: UserProfile | null;
  settings: OrgSettings;
  /** Stop / Sign out: ends the tracker session, uploads what is queued, then signs out. */
  signOut: () => Promise<void>;
  /** True while a sign-out is in progress. */
  signingOut: boolean;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<OrgSettings>(DEFAULT_SETTINGS);
  const [signingOut, setSigningOut] = useState(false);
  const finishing = useRef(false);

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  // Every sign-out (Stop, automatic, admin) ends in main first; main then asks us to
  // upload what we can, mark the user offline with the reason, and sign out of Firebase.
  useEffect(
    () =>
      window.api.onSessionEnded((reason: SessionEndReason) => {
        if (finishing.current) return;
        finishing.current = true;
        setSigningOut(true);
        const uid = auth.currentUser?.uid;
        void (uid ? flushBeforeSignOut(uid, reason) : Promise.resolve())
          .then(() => fbSignOut(auth))
          .catch((err) => console.error('Sign-out failed', err))
          .finally(() => {
            finishing.current = false;
            setSigningOut(false);
          });
      }),
    [],
  );

  // Profile: users/{uid}. Created on first login if an admin has not created it.
  useEffect(() => {
    if (!user) {
      setProfile(null);
      return;
    }
    const ref = doc(db, 'users', user.uid);
    return onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          setProfile({ uid: snap.id, ...(snap.data() as Omit<UserProfile, 'uid'>) });
        } else {
          void setDoc(ref, {
            uid: user.uid,
            email: user.email ?? '',
            displayName: user.displayName ?? user.email?.split('@')[0] ?? 'User',
            role: 'employee',
            orgId: ORG_ID,
            status: 'offline',
            consentAcceptedAt: null,
            createdAt: serverTimestamp(),
          }).catch((err) => console.error('Could not create profile', err));
        }
      },
      (err) => console.error('Profile listener failed', err),
    );
  }, [user]);

  // Company settings: settings/main, merged over defaults.
  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      doc(db, 'settings', ORG_ID),
      (snap) => {
        setSettings(mergeSettings((snap.data() ?? {}) as Partial<OrgSettings>));
      },
      (err) => console.error('Settings listener failed', err),
    );
  }, [user]);

  const signOut = async () => {
    setSigningOut(true);
    await window.api.endSession('signed_out');
  };

  return <Ctx.Provider value={{ user, profile, settings, signOut, signingOut }}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
