import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { dateTimeInZone, zoneLabel } from '@shared';
import { AuthService } from '../core/auth.service';
import { db } from '../core/firebase';
import { recentAlertsQuery, usersQuery, type AlertRow, type UserRow } from '../core/data';
import { liveQuery } from '../core/live';
import { ErrorNoteComponent } from '../shared/ui';

type Filter = 'open' | 'resolved' | 'all';

@Component({
  selector: 'app-alerts',
  standalone: true,
  imports: [RouterLink, ErrorNoteComponent],
  template: `
    <div class="mx-auto max-w-5xl">
      <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl font-semibold">Alerts</h1>
          <p class="text-sm text-slate-500">
            Raised during work hours when someone's app goes offline or isn't started. Times in {{ myZone }}.
          </p>
        </div>
        <div class="flex rounded-lg border border-slate-300 bg-white p-0.5 text-sm">
          @for (f of filters; track f.key) {
            <button
              (click)="filter.set(f.key)"
              class="rounded-md px-3 py-1.5"
              [class]="filter() === f.key ? 'rounded-md px-3 py-1.5 bg-brand-600 text-white' : 'rounded-md px-3 py-1.5 text-slate-600 hover:bg-slate-50'"
            >
              {{ f.label }} @if (f.key === 'open') { ({{ openCount() }}) }
            </button>
          }
        </div>
      </div>
      <app-error-note [error]="alerts.error() ?? error()" />

      @if (shown().length === 0) {
        <div class="card">
          <p class="py-8 text-center text-sm text-slate-500">
            {{ alerts.loading() ? 'Loading…' : filter() === 'open' ? 'No open alerts. Everyone is where they should be.' : 'No alerts.' }}
          </p>
        </div>
      } @else {
        <ul class="space-y-3">
          @for (a of shown(); track a.id) {
            <li class="card flex flex-wrap items-start justify-between gap-4" [class.opacity-60]="a.resolved">
              <div class="flex min-w-0 gap-3">
                <span
                  class="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
                  [class]="a.type === 'not_started' ? 'mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold bg-amber-100 text-amber-800' : 'mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold bg-rose-100 text-rose-700'"
                  >{{ a.type === 'not_started' ? '?' : '!' }}</span
                >
                <div class="min-w-0">
                  <p class="font-medium">{{ a.message }}</p>
                  <p class="text-xs text-slate-500">
                    {{ typeLabel(a.type) }} ·
                    {{ a.createdAt ? when(a.createdAt.toMillis()) : 'just now' }}
                    @if (a.resolved) {
                      · resolved by {{ name(a.resolvedBy) }}
                    }
                  </p>
                  <a [routerLink]="['/people', a.userId]" class="text-xs text-brand-600 hover:underline">View {{ name(a.userId) }}'s day →</a>
                </div>
              </div>
              @if (!a.resolved) {
                <button class="btn-secondary py-1" [disabled]="busy() === a.id" (click)="resolve(a)">Mark resolved</button>
              }
            </li>
          }
        </ul>
      }
    </div>
  `,
})
export class AlertsPage {
  private auth = inject(AuthService);
  readonly myZone = zoneLabel();
  readonly filters: { key: Filter; label: string }[] = [
    { key: 'open', label: 'Open' },
    { key: 'resolved', label: 'Resolved' },
    { key: 'all', label: 'All' },
  ];

  alerts = liveQuery<AlertRow>();
  users = liveQuery<UserRow>();
  filter = signal<Filter>('open');
  busy = signal<string | null>(null);
  error = signal<string | null>(null);

  private names = computed(() => new Map(this.users.rows().map((u) => [u.uid, u.displayName])));
  openCount = computed(() => this.alerts.rows().filter((a) => !a.resolved).length);
  shown = computed(() => {
    const f = this.filter();
    return this.alerts.rows().filter((a) => f === 'all' || (f === 'open' ? !a.resolved : a.resolved));
  });

  constructor() {
    this.alerts.watch(recentAlertsQuery());
    this.users.watch(usersQuery());
  }

  name(uid?: string | null): string {
    if (!uid) return 'someone';
    return this.names().get(uid) ?? uid.slice(0, 8);
  }

  typeLabel(type: string): string {
    switch (type) {
      case 'went_offline':
        return 'Went offline';
      case 'app_killed':
        return 'App closed unexpectedly';
      case 'inactive_logoff':
        return 'Signed out for inactivity';
      default:
        return 'Not started';
    }
  }

  when(ms: number): string {
    return dateTimeInZone(ms);
  }

  async resolve(a: AlertRow): Promise<void> {
    this.busy.set(a.id);
    this.error.set(null);
    try {
      await updateDoc(doc(db, 'alerts', a.id), { resolved: true, resolvedAt: serverTimestamp(), resolvedBy: this.auth.user()?.uid ?? '' });
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.busy.set(null);
    }
  }
}
