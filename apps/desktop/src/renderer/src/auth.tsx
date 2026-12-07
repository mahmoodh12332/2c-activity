import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signOut as fbSignOut, type User } from 'firebase/auth';
import { doc, onSnapshot, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from '@shared/firebase';
import { DEFAULT_SETTINGS, ORG_ID, mergeSettings, type OrgSettings, type UserProfile } from '@shared';
import { syncOnce } from './sync';

interface AuthState {
  /** undefined while Firebase restores the session. */
  user: User | null | undefined;
  profile: UserProfile | null;
  settings: OrgSettings;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<OrgSettings>(DEFAULT_SETTINGS);

  useEffect(() => onAuthStateChanged(auth, setUser), []);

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
    const uid = auth.currentUser?.uid;
    // Record the sign-out, upload everything queued for this user, then mark them offline.
    await window.api.stopTracking('signed_out');
    if (uid) {
      await syncOnce(uid).catch(() => undefined);
      await updateDoc(doc(db, 'users', uid), {
        status: 'offline',
        currentActivity: '',
        offlineReason: 'signed_out',
        lastSeenAt: serverTimestamp(),
      }).catch(() => undefined);
    }
    await fbSignOut(auth);
  };

  return <Ctx.Provider value={{ user, profile, settings, signOut }}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
