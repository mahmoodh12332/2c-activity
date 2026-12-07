import { Component, computed } from '@angular/core';
import { RouterLink } from '@angular/router';
import { dateTimeInZone, formatDuration, localDay, zoneLabel, type UserProfile, type UserStatus } from '@shared';
import { activeSec, effectiveStatus, orgSummariesQuery, usersQuery, type SummaryRow, type UserRow } from '../core/data';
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
                <th>Last seen</th>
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
                  <td class="text-right">{{ fmt(row.s?.totals?.call ?? 0) }}</td>
                  <td class="text-right">{{ fmt(row.s?.totals?.idle ?? 0) }}</td>
                  <td class="text-right">{{ fmt(row.s?.totals?.pause ?? 0) }}</td>
                  <td class="whitespace-nowrap text-xs text-slate-500">
                    {{ row.u.lastSeenAt ? seen(row.u) : 'Never' }}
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
  fmt = formatDuration;

  people = computed(() => this.users.rows().filter((u) => !u.disabled));

  rows = computed(() => {
    const byUser = new Map(this.summaries.rows().map((s) => [s.userId, s]));
    return this.people().map((u) => {
      const s = byUser.get(u.uid);
      return { u, s, status: effectiveStatus(u), active: activeSec(s?.totals) };
    });
  });

  counts = computed(() => {
    const c: Record<UserStatus, number> = { active: 0, idle: 0, paused: 0, offline: 0 };
    this.rows().forEach((r) => c[r.status]++);
    return c;
  });

  teamActive = computed(() => this.summaries.rows().reduce((acc, s) => acc + activeSec(s.totals), 0));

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

  /** Last seen, in the employee's own time zone. */
  seen(u: UserProfile): string {
    const ms = u.lastSeenAt!.toMillis();
    return `${dateTimeInZone(ms, u.timeZone)}${u.timeZone ? ' ' + zoneLabel(u.timeZone) : ''}`;
  }

  constructor() {
    this.users.watch(usersQuery());
    this.summaries.watch(orgSummariesQuery(this.today, this.today));
  }
}
