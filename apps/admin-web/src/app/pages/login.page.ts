import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <form class="card w-full max-w-sm space-y-4" (ngSubmit)="submit()">
        <div class="flex items-center gap-3">
          <img src="favicon.png" alt="" class="h-10 w-10 rounded-lg" />
          <div>
            <h1 class="text-xl font-semibold">Activity Monitor Pro</h1>
            <p class="text-sm text-slate-500">Admin panel sign-in</p>
          </div>
        </div>
        <div>
          <label class="label" for="email">Email</label>
          <input id="email" name="email" class="input" type="email" autocomplete="username" [(ngModel)]="email" required />
        </div>
        <div>
          <label class="label" for="password">Password</label>
          <input id="password" name="password" class="input" type="password" autocomplete="current-password" [(ngModel)]="password" required />
        </div>
        @if (error()) {
          <p class="text-sm text-rose-600">{{ error() }}</p>
        }
        @if (info()) {
          <p class="text-sm text-emerald-700">{{ info() }}</p>
        }
        <button class="btn-primary w-full" [disabled]="busy()">{{ busy() ? 'Signing in…' : 'Sign in' }}</button>
        <button type="button" class="w-full text-center text-sm text-brand-600 hover:underline" (click)="reset()">Forgot password</button>
      </form>
    </div>
  `,
})
export class LoginPage {
  private auth = inject(AuthService);
  private router = inject(Router);

  email = '';
  password = '';
  busy = signal(false);
  error = signal<string | null>(null);
  info = signal<string | null>(null);

  async submit(): Promise<void> {
    if (!this.email || !this.password) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.signIn(this.email, this.password);
      await this.router.navigateByUrl(this.auth.isAdmin() ? '/' : '/not-admin');
    } catch (err: unknown) {
      const code = (err as { code?: string }).code ?? '';
      this.error.set(
        code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')
          ? 'Email or password is incorrect.'
          : code.includes('user-disabled')
            ? 'This account has been disabled.'
            : code.includes('operation-not-allowed')
              ? 'Email/password sign-in is not enabled in Firebase Authentication yet.'
              : code.includes('network')
                ? 'No connection to Firebase. Check your internet connection.'
                : `Sign-in failed (${code || 'unknown error'}).`,
      );
    } finally {
      this.busy.set(false);
    }
  }

  async reset(): Promise<void> {
    if (!this.email) {
      this.error.set('Enter your email first, then click "Forgot password".');
      return;
    }
    await this.auth.resetPassword(this.email).catch(() => undefined);
    this.error.set(null);
    this.info.set('If that account exists, a password reset email is on its way.');
  }
}
