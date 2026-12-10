import { Component, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { openAlertsQuery, type AlertRow } from '../core/data';
import { liveQuery } from '../core/live';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="flex min-h-screen">
      <!-- Phone / small window: top bar with a menu button -->
      <header class="fixed inset-x-0 top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 md:hidden">
        <div class="flex items-center gap-2">
          <img src="favicon.png" alt="" class="h-7 w-7 rounded-md" />
          <span class="font-semibold">Activity Monitor Pro</span>
        </div>
        <button class="btn-secondary px-3 py-1.5" (click)="menuOpen.set(!menuOpen())" [attr.aria-expanded]="menuOpen()" aria-label="Menu">
          ☰ @if (openAlerts() > 0) { <span class="rounded-full bg-rose-600 px-1.5 text-xs text-white">{{ openAlerts() }}</span> }
        </button>
      </header>
      @if (menuOpen()) {
        <div class="fixed inset-0 z-30 bg-slate-900/30 md:hidden" (click)="menuOpen.set(false)"></div>
      }

      <aside
        class="fixed inset-y-0 left-0 z-40 flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white transition-transform md:static md:z-auto md:w-56 md:translate-x-0"
        [class.-translate-x-full]="!menuOpen()"
      >
        <div class="flex items-center gap-2.5 px-5 py-4">
          <img src="favicon.png" alt="" class="h-8 w-8 rounded-lg" />
          <div>
            <p class="font-semibold leading-tight">Activity Monitor Pro</p>
            <p class="text-xs text-slate-500">Admin panel</p>
          </div>
        </div>
        <nav class="flex-1 space-y-0.5 px-3">
          @for (item of nav; track item.path) {
            <a
              [routerLink]="item.path"
              routerLinkActive="bg-brand-50 font-medium text-brand-700"
              [routerLinkActiveOptions]="{ exact: item.path === '/' }"
              class="flex items-center justify-between rounded-md px-3 py-2 text-sm text-slate-600 hover:bg-slate-100"
            >
              <span>{{ item.label }}</span>
              @if (item.path === '/alerts' && openAlerts() > 0) {
                <span class="rounded-full bg-rose-600 px-2 py-0.5 text-xs font-medium text-white">{{ openAlerts() }}</span>
              }
            </a>
          }
        </nav>
        <div class="border-t border-slate-200 p-4 text-xs text-slate-500">
          <p class="truncate">{{ auth.user()?.email }}</p>
          <button class="mt-2 text-brand-600 hover:underline" (click)="signOut()">Sign out</button>
        </div>
      </aside>

      <main class="min-w-0 flex-1 overflow-x-auto p-4 pt-20 md:p-8">
        <router-outlet />
      </main>
    </div>
  `,
})
export class ShellComponent {
  auth = inject(AuthService);
  private router = inject(Router);

  menuOpen = signal(false);
  private alerts = liveQuery<AlertRow>();
  openAlerts = computed(() => this.alerts.rows().length);

  nav = [
    { path: '/', label: 'Team' },
    { path: '/alerts', label: 'Alerts' },
    { path: '/sessions', label: 'Sessions' },
    { path: '/reports', label: 'Reports' },
    { path: '/users', label: 'Users' },
    { path: '/audit', label: 'Audit log' },
    { path: '/settings', label: 'Settings' },
  ];

  constructor() {
    this.alerts.watch(openAlertsQuery());
    // Close the phone menu after navigating.
    this.router.events.subscribe((e) => {
      if (e instanceof NavigationEnd) this.menuOpen.set(false);
    });
  }

  async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigateByUrl('/login');
  }
}
