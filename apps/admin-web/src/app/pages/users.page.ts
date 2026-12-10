import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { httpsCallable } from 'firebase/functions';
import type { Role } from '@shared';
import { AuthService } from '../core/auth.service';
import { functions } from '../core/firebase';
import { usersQuery, type UserRow } from '../core/data';
import { liveQuery } from '../core/live';
import { ErrorNoteComponent } from '../shared/ui';

const createUserFn = httpsCallable<{ email: string; displayName: string; password: string; role: Role }, { uid: string }>(functions, 'createUser');
const setUserRoleFn = httpsCallable<{ uid: string; role: Role }, { ok: boolean }>(functions, 'setUserRole');
const setUserDisabledFn = httpsCallable<{ uid: string; disabled: boolean }, { ok: boolean }>(functions, 'setUserDisabled');

/** Turn a Cloud Functions error into something an admin can act on. */
function message(err: unknown): string {
  const e = err as { code?: string; message?: string };
  const code = (e.code ?? '').replace('functions/', '');
  // An undeployed (or wrong-region) callable fails at the network level and arrives as a bare "internal".
  if ((code === 'internal' && (!e.message || e.message === 'internal')) || code === 'not-found' || code === 'unavailable') {
    return 'Could not reach the user-management Cloud Functions. Deploy them from the project folder with "npm run deploy:functions" (needs the Firebase Blaze plan), then try again. Until then you can add people in Firebase console > Authentication > Add user; they get an employee profile on first sign-in to the desktop app.';
  }
  if (code === 'permission-denied') return 'Your account is not an admin. Sign out and sign in again after an admin gives you the admin role.';
  if (code === 'unauthenticated') return 'Your session expired. Sign out and sign in again.';
  return e.message || 'Something went wrong.';
}

function tempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const pick = () => chars[Math.floor(Math.random() * chars.length)];
  return Array.from({ length: 10 }, pick).join('') + '!7';
}

@Component({
  selector: 'app-users',
  standalone: true,
  imports: [FormsModule, RouterLink, ErrorNoteComponent],
  template: `
    <div class="mx-auto max-w-6xl">
      <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl font-semibold">Users</h1>
          <p class="text-sm text-slate-500">Add people, set roles and disable accounts</p>
        </div>
        <button class="btn-primary" (click)="toggleForm()">{{ showForm() ? 'Close' : 'Add user' }}</button>
      </div>
      <app-error-note [error]="users.error() ?? error()" />
      @if (notice()) {
        <p class="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{{ notice() }}</p>
      }

      @if (showForm()) {
        <form class="card mb-6 grid gap-4 md:grid-cols-2" (ngSubmit)="create()">
          <div>
            <label class="label" for="name">Full name</label>
            <input id="name" name="name" class="input" [(ngModel)]="form.displayName" required />
          </div>
          <div>
            <label class="label" for="email">Email</label>
            <input id="email" name="email" type="email" class="input" [(ngModel)]="form.email" required />
          </div>
          <div>
            <label class="label" for="pw">Temporary password</label>
            <input id="pw" name="pw" class="input font-mono" [(ngModel)]="form.password" minlength="8" required />
          </div>
          <div>
            <label class="label" for="role">Role</label>
            <select id="role" name="role" class="input" [(ngModel)]="form.role">
              <option value="employee">Employee (tracked)</option>
              <option value="admin">Admin (sees everyone)</option>
            </select>
          </div>
          @if (formError()) {
            <p class="text-sm text-rose-600 md:col-span-2">{{ formError() }}</p>
          }
          <div class="md:col-span-2">
            <button class="btn-primary" [disabled]="creating()">{{ creating() ? 'Creating…' : 'Create user' }}</button>
          </div>
        </form>
      }

      <div class="card overflow-x-auto p-0">
        <table class="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Consent</th>
              <th title="Computers this person has signed in on">Computers</th>
              <th>Account</th>
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            @for (u of users.rows(); track u.uid) {
              <tr [class.opacity-60]="u.disabled">
                <td class="font-medium">{{ u.displayName }}</td>
                <td>{{ u.email }}</td>
                <td>
                  <select
                    class="input w-auto py-1"
                    [value]="u.role"
                    [disabled]="busyUid() === u.uid || isMe(u)"
                    [title]="isMe(u) ? 'You cannot change your own role' : ''"
                    (change)="setRole(u, $any($event.target).value)"
                  >
                    <option value="employee">Employee</option>
                    <option value="admin">Admin</option>
                  </select>
                </td>
                <td class="text-xs text-slate-600">{{ u.consentAcceptedAt ? u.consentAcceptedAt.toDate().toLocaleDateString() : 'Not yet' }}</td>
                <td class="text-xs">
                  <a [routerLink]="['/people', u.uid]" class="text-brand-600 hover:underline" [title]="deviceNames(u)">{{ deviceCount(u) }}</a>
                </td>
                <td>
                  @if (u.disabled) {
                    <span class="text-rose-700">Disabled</span>
                  } @else {
                    Active
                  }
                </td>
                <td class="space-x-2 whitespace-nowrap text-right">
                  <button class="btn-secondary py-1" [disabled]="busyUid() === u.uid" (click)="resetPassword(u)">Reset password</button>
                  @if (!isMe(u)) {
                    <button [class]="u.disabled ? 'btn-secondary py-1' : 'btn-danger py-1'" [disabled]="busyUid() === u.uid" (click)="toggleDisabled(u)">
                      {{ u.disabled ? 'Enable' : 'Disable' }}
                    </button>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </div>
  `,
})
export class UsersPage {
  private auth = inject(AuthService);

  users = liveQuery<UserRow>();
  showForm = signal(false);
  notice = signal<string | null>(null);
  error = signal<string | null>(null);
  busyUid = signal<string | null>(null);
  creating = signal(false);
  formError = signal<string | null>(null);
  form = { displayName: '', email: '', password: tempPassword(), role: 'employee' as Role };

  constructor() {
    this.users.watch(usersQuery());
  }

  deviceCount(u: UserRow): string {
    const n = Object.keys(u.devices ?? {}).length;
    const removed = (u.revokedDevices ?? []).length;
    return n === 0 ? '-' : `${n}${removed ? ` (${removed} removed)` : ''}`;
  }

  deviceNames(u: UserRow): string {
    return Object.values(u.devices ?? {})
      .map((d) => d.name)
      .join(', ');
  }

  isMe(u: UserRow): boolean {
    return u.uid === this.auth.user()?.uid;
  }

  toggleForm(): void {
    this.showForm.update((v) => !v);
    this.formError.set(null);
  }

  private async run(uid: string, fn: () => Promise<unknown>, ok: string): Promise<void> {
    this.busyUid.set(uid);
    this.error.set(null);
    try {
      await fn();
      this.notice.set(ok);
    } catch (err) {
      this.error.set(message(err));
    } finally {
      this.busyUid.set(null);
    }
  }

  async create(): Promise<void> {
    const { displayName, email, password, role } = this.form;
    if (!displayName.trim() || !email.trim() || password.length < 8) {
      this.formError.set('Name, email and a password of at least 8 characters are required.');
      return;
    }
    this.creating.set(true);
    this.formError.set(null);
    try {
      await createUserFn({ displayName: displayName.trim(), email: email.trim(), password, role });
      this.notice.set(`Created ${email.trim()}. Share the temporary password with them; they can change it with "Forgot password".`);
      this.showForm.set(false);
      this.form = { displayName: '', email: '', password: tempPassword(), role: 'employee' };
    } catch (err) {
      this.formError.set(message(err));
    } finally {
      this.creating.set(false);
    }
  }

  setRole(u: UserRow, role: Role): void {
    void this.run(u.uid, () => setUserRoleFn({ uid: u.uid, role }), `${u.email} is now ${role}. They need to sign in again.`);
  }

  resetPassword(u: UserRow): void {
    void this.run(u.uid, () => this.auth.resetPassword(u.email), `Password reset email sent to ${u.email}.`);
  }

  toggleDisabled(u: UserRow): void {
    void this.run(u.uid, () => setUserDisabledFn({ uid: u.uid, disabled: !u.disabled }), `${u.email} ${u.disabled ? 'enabled' : 'disabled'}.`);
  }
}
