import { Component, computed } from '@angular/core';
import { RouterLink } from '@angular/router';
import { dateTimeInZone, formatDuration, localDay, timeInZone, zoneLabel, type UserProfile, type UserStatus } from '@shared';
import { activeSec, effectiveStatus, orgDayActivitiesQuery, orgSummariesQuery, usersQuery, type LogRow, type SummaryRow, type UserRow } from '../core/data';
import { liveQuery } from '../core/live';
import { ErrorNoteComponent, StatComponent, StatusBadgeComponent } from '../shared/ui';

@Component({
  selector: 'app-team',
  standalone: true,
  imports: [RouterLink, StatComponent, StatusBadgeComponent, ErrorNoteComponent],
  template: `
    <div class="mx-auto max-w-6xl">
      <div class="mb-6">
        <h1 class="text-2xl font-semibold">Team</h1>
        <p class="text-sm text-slate-500">Live status and today's totals ({{ today }})</p>
      </div>
      <app-error-note [error]="users.error() ?? summaries.error()" />

      <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <app-stat label="Active now" [value]="'' + counts().active" />
        <app-stat label="Idle" [value]="'' + counts().idle" />
        <app-stat label="Paused or offline" [value]="'' + (counts().paused + counts().offline)" />
        <app-stat label="Team active time today" [value]="fmt(teamActive())" hint="Updates within a minute of each sync" />
      </div>

      <div class="card overflow-x-auto p-0">
        @if (people().length === 0 && !users.loading()) {
          <p class="py-8 text-center text-sm text-slate-500">No users yet. Add people on the Users page.</p>
        } @else {
          <table class="table">
            <thead>
              <tr>
                <th>Person</th>
                <th>Status</th>
                <th>Doing now</th>
                <th class="text-right">Active</th>
                <th class="text-right">Calls</th>
                <th class="text-right">Idle</th>
                <th class="text-right">Paused</th>
                <th>Started</th>
                <th>Last seen</th>
                <th class="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (row of rows(); track row.u.uid) {
                <tr class="hover:bg-slate-50">
                  <td>
                    <a [routerLink]="['/people', row.u.uid]" class="font-medium text-brand-700 hover:underline">{{ row.u.displayName }}</a>
                    <p class="text-xs text-slate-500">{{ row.u.email }}</p>
                  </td>
                  <td><app-status-badge [status]="row.status" /></td>
                  <td class="max-w-xs truncate text-slate-600">{{ doing(row.u, row.status) }}</td>
                  <td class="text-right font-medium">{{ fmt(row.active) }}</td>
                  <td class="text-right">{{ fmt(row.s.totals.call) }}</td>
                  <td class="text-right">{{ fmt(row.s.totals.idle) }}</td>
                  <td class="text-right">{{ fmt(row.s.totals.pause) }}</td>
                  <td class="whitespace-nowrap text-xs text-slate-600">{{ row.started ? startedAt(row.started, row.u) : '-' }}</td>
                  <td class="whitespace-nowrap text-xs text-slate-500">
                    {{ row.u.lastSeenAt ? seen(row.u) : 'Never' }}
                  </td>
                  <td class="whitespace-nowrap text-right">
                    <a [routerLink]="['/people', row.u.uid]" class="btn-primary px-3 py-1.5 text-xs">Details</a>
                    <a [routerLink]="['/reports']" [queryParams]="{ person: row.u.uid }" class="btn-secondary ml-2 px-3 py-1.5 text-xs">Report</a>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }
      </div>
    </div>
  `,
})
export class TeamPage {
  today = localDay();
  users = liveQuery<UserRow>();
  summaries = liveQuery<SummaryRow>();
  /** Today's raw records, so totals are right even before Cloud Functions compute summaries. */
  todayActs = liveQuery<LogRow>();
  fmt = formatDuration;

  people = computed(() => this.users.rows().filter((u) => !u.disabled));

  /** When each person's first activity today started. */
  private firstStart = computed(() => {
    const m = new Map<string, number>();
    for (const a of this.todayActs.rows()) {
      const ms = a.startedAt?.toMillis?.();
      if (ms && (!m.has(a.userId) || ms < m.get(a.userId)!)) m.set(a.userId, ms);
    }
    return m;
  });

  /** Per-person totals for today from raw records. */
  private rawTotals = computed(() => {
    const m = new Map<string, Required<NonNullable<SummaryRow['totals']>>>();
    for (const a of this.todayActs.rows()) {
      if (!a.type) continue;
      const t = m.get(a.userId) ?? { app: 0, browser: 0, call: 0, idle: 0, pause: 0 };
      t[a.type] += a.durationSec;
      m.set(a.userId, t);
    }
    return m;
  });

  rows = computed(() => {
    const byUser = new Map(this.summaries.rows().map((s) => [s.userId, s]));
    const raw = this.rawTotals();
    return this.people().map((u) => {
      const sum = byUser.get(u.uid)?.totals;
      const r = raw.get(u.uid);
      // Take the larger of summary and raw count for each kind of time.
      const pick = (k: 'app' | 'browser' | 'call' | 'idle' | 'pause') => Math.max(sum?.[k] ?? 0, r?.[k] ?? 0);
      const totals = { app: pick('app'), browser: pick('browser'), call: pick('call'), idle: pick('idle'), pause: pick('pause') };
      return { u, s: { totals }, status: effectiveStatus(u), active: activeSec(totals), started: this.firstStart().get(u.uid) ?? null };
    });
  });

  counts = computed(() => {
    const c: Record<UserStatus, number> = { active: 0, idle: 0, paused: 0, offline: 0 };
    this.rows().forEach((r) => c[r.status]++);
    return c;
  });

  teamActive = computed(() => this.rows().reduce((acc, r) => acc + r.active, 0));

  /** What the person is doing, or why they are offline. */
  doing(u: UserProfile, status: UserStatus): string {
    if (status === 'active') return u.currentActivity || '-';
    if (status === 'paused') return 'Paused tracking';
    if (status === 'idle') return 'Away from the computer';
    switch (u.offlineReason) {
      case 'quit':
        return 'Closed the app';
      case 'signed_out':
        return 'Signed out';
      case 'updating':
        return 'Installing an update';
      case 'no_heartbeat':
        return 'Stopped reporting';
      default:
        return u.appVersion ? '-' : 'App not installed yet';
    }
  }

  /** Start of the day, in the employee's own time zone. */
  startedAt(ms: number, u: UserProfile): string {
    return `${timeInZone(ms, u.timeZone)}${u.timeZone ? ' ' + zoneLabel(u.timeZone) : ''}`;
  }

  /** Last seen, in the employee's own time zone. */
  seen(u: UserProfile): string {
    const ms = u.lastSeenAt!.toMillis();
    return `${dateTimeInZone(ms, u.timeZone)}${u.timeZone ? ' ' + zoneLabel(u.timeZone) : ''}`;
  }

  constructor() {
    this.users.watch(usersQuery());
    this.summaries.watch(orgSummariesQuery(this.today, this.today));
    this.todayActs.watch(orgDayActivitiesQuery(this.today));
  }
}
