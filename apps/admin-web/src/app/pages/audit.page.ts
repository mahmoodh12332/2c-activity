import { Component, computed, signal } from '@angular/core';
import { dateTimeInZone, zoneLabel } from '@shared';
import { auditQuery, type AuditRow } from '../core/data';
import { liveQuery } from '../core/live';
import { downloadCsv } from '../core/csv';
import { ErrorNoteComponent } from '../shared/ui';

const LABELS: Record<string, string> = {
  user_created: 'Created user',
  role_changed: 'Changed role',
  user_disabled: 'Disabled user',
  user_enabled: 'Enabled user',
  settings_changed: 'Changed settings',
  session_ended_remotely: 'Ended session',
  device_revoked: 'Removed computer',
  device_allowed: 'Allowed computer again',
};

@Component({
  selector: 'app-audit',
  standalone: true,
  imports: [ErrorNoteComponent],
  template: `
    <div class="mx-auto max-w-6xl">
      <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl font-semibold">Audit log</h1>
          <p class="text-sm text-slate-500">Every admin action and settings change, newest first. Kept for 365 days. Times in {{ myZone }}.</p>
        </div>
        <div class="flex gap-2">
          <input class="input w-56" placeholder="Search people or actions" [value]="search()" (input)="search.set($any($event.target).value)" />
          <button class="btn-secondary" (click)="exportCsv()" [disabled]="!shown().length">Export CSV</button>
        </div>
      </div>
      <app-error-note [error]="logs.error()" />

      <div class="card overflow-x-auto p-0">
        @if (shown().length === 0) {
          <p class="py-8 text-center text-sm text-slate-500">{{ logs.loading() ? 'Loading…' : 'No audit entries yet.' }}</p>
        } @else {
          <table class="table">
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>Action</th>
                <th>Target</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              @for (r of shown(); track r.id) {
                <tr>
                  <td class="whitespace-nowrap text-slate-600">{{ r.createdAt ? when(r.createdAt.toMillis()) : '…' }}</td>
                  <td>{{ r.actorEmail || r.actorUid }}</td>
                  <td class="font-medium">{{ label(r.action) }}</td>
                  <td>{{ r.targetEmail || '-' }}</td>
                  <td class="max-w-md text-xs text-slate-600">{{ details(r) }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
      </div>
    </div>
  `,
})
export class AuditPage {
  readonly myZone = zoneLabel();
  logs = liveQuery<AuditRow>();
  search = signal('');

  shown = computed(() => {
    const q = this.search().trim().toLowerCase();
    if (!q) return this.logs.rows();
    return this.logs.rows().filter((r) =>
      [r.actorEmail, r.targetEmail, this.label(r.action), this.details(r)].some((v) => (v ?? '').toLowerCase().includes(q)),
    );
  });

  constructor() {
    this.logs.watch(auditQuery());
  }

  label(action: string): string {
    return LABELS[action] ?? action;
  }

  when(ms: number): string {
    return dateTimeInZone(ms);
  }

  details(r: AuditRow): string {
    const d = r.details ?? {};
    if (r.action === 'role_changed') return `${d['from'] ?? '?'} → ${d['to'] ?? '?'}`;
    if (r.action === 'user_created') return `role: ${d['role'] ?? 'employee'}`;
    if (r.action === 'settings_changed') return `Changed: ${((d['fields'] as string[]) ?? []).join(', ')}`;
    return '';
  }

  exportCsv(): void {
    downloadCsv(
      'audit-log.csv',
      ['when (UTC)', 'actor', 'action', 'target', 'details'],
      this.shown().map((r) => [r.createdAt?.toDate().toISOString() ?? '', r.actorEmail || r.actorUid, this.label(r.action), r.targetEmail ?? '', this.details(r)]),
    );
  }
}
