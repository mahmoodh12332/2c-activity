import { Injectable, NgZone, inject, signal } from '@angular/core';
import { onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth';
import { auth } from './firebase';

/** Signed-in user and whether they hold the `admin` custom claim. */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private zone = inject(NgZone);

  /** undefined while Firebase restores the session. */
  readonly user = signal<User | null | undefined>(undefined);
  readonly isAdmin = signal(false);
  /** Resolves once the first auth state (signed in or not) is known. */
  readonly ready: Promise<void>;

  constructor() {
    let first: () => void;
    this.ready = new Promise((resolve) => (first = resolve));
    onAuthStateChanged(auth, async (u) => {
      const admin = u ? await this.readAdminClaim(u) : false;
      this.zone.run(() => {
        this.user.set(u);
        this.isAdmin.set(admin);
      });
      first();
    });
  }

  async signIn(email: string, password: string): Promise<void> {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    const admin = await this.readAdminClaim(cred.user);
    this.zone.run(() => {
      this.user.set(cred.user);
      this.isAdmin.set(admin);
    });
  }

  signOut(): Promise<void> {
    return signOut(auth);
  }

  resetPassword(email: string): Promise<void> {
    return sendPasswordResetEmail(auth, email.trim());
  }

  private async readAdminClaim(u: User): Promise<boolean> {
    // Force refresh so a role granted moments ago is picked up.
    const token = await u.getIdTokenResult(true).catch(() => null);
    return token?.claims['role'] === 'admin';
  }
}
