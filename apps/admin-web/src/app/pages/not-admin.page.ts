import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-not-admin',
  standalone: true,
  template: `
    <div class="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div class="card max-w-md space-y-3 text-center">
        <h1 class="text-lg font-semibold">Admins only</h1>
        <p class="text-sm text-slate-600">
          {{ auth.user()?.email ?? 'This account' }} does not have admin access. Ask an existing admin to give you the admin role, then sign in again.
        </p>
        <button class="btn-secondary" (click)="signOut()">Sign out</button>
      </div>
    </div>
  `,
})
export class NotAdminPage {
  auth = inject(AuthService);
  private router = inject(Router);

  async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigateByUrl('/login');
  }
}
