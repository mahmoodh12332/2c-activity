import { Component, computed, effect, signal } from '@angular/core';
import { addDays, formatDuration, localDay } from '@shared';
import { activeSec, hours, orgSummariesQuery, usersQuery, type SummaryRow, type UserRow } from '../core/data';
import { liveQuery } from '../core/live';
import { downloadCsv } from '../core/csv';
import { BarChartComponent, type BarSeries } from '../shared/bar-chart.component';
import { ErrorNoteComponent } from '../shared/ui';

interface PersonTotals {
  uid: string;
  app: number;
  browser: number;
  call: number;
  idle: number;
  pause: number;
  days: number;
  apps: Record<string, number>;
  domains: Record<string, number>;
}

@Component({
  selector: 'app-reports',
  standalone: true,
  imports: [BarChartComponent, ErrorNoteComponent],
  template: `
    <div class="mx-auto max-w-6xl">
      <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl font-semibold">Reports</h1>
          <p class="text-sm text-slate-500">Totals per person for a date range</p>
        </div>
        <div class="flex gap-2">
          <button class="btn-secondary" (click)="exportDaily()" [disabled]="!summaries.rows().length">Export daily CSV</button>
          <button class="btn-primary" (click)="exportSummary()" [disabled]="!perUser().length">Export summary CSV</button>
        </div>
      </div>
      <app-error-note [error]="summaries.error()" />

      <div class="card mb-6 flex flex-wrap items-end gap-4">
        <div>
          <label class="label" for="from">From</label>
          <input id="from" type="date" class="input" [value]="from()" [max]="to()" (change)="setFrom($any($event.target).value)" />
        </div>
        <div>
          <label class="label" for="to">To</label>
          <input id="to" type="date" class="input" [value]="to()" [min]="from()" [max]="today" (change)="setTo($any($event.target).value)" />
        </div>
        <div class="flex flex-wrap gap-2">
          @for (p of presets; track p.label) {
            <button class="btn-secondary" (click)="preset(p.days)">{{ p.label }}</button>
          }
        </div>
      </div>

      @if (perUser().length === 0) {
        <div class="card">
          <p class="py-8 text-center text-sm text-slate-500">{{ summaries.loading() ? 'Loading…' : 'No activity in this range.' }}</p>
        </div>
      } @else {
        <div class="card mb-6">
          <h2 class="mb-3 font-semibold">Hours per person</h2>
          <app-bar-chart [labels]="chart().labels" [series]="chart().series" [horizontal]="true" [height]="chartHeight()" />
        </div>

        <div class="card overflow-x-auto p-0">
          <table class="table">
            <thead>
              <tr>
                <th>Person</th>
                <th class="text-right">Days</th>
                <th class="text-right">Active</th>
                <th class="text-right">Calls</th>
                <th class="text-right">Idle</th>
                <th class="text-right">Paused</th>
                <th>Top apps</th>
                <th>Top websites</th>
              </tr>
            </thead>
            <tbody>
              @for (t of perUser(); track t.uid) {
                <tr>
                  <td class="font-medium">{{ name(t.uid) }}</td>
                  <td class="text-right">{{ t.days }}</td>
                  <td class="text-right font-medium">{{ fmt(t.app + t.browser) }}</td>
                  <td class="text-right">{{ fmt(t.call) }}</td>
                  <td class="text-right">{{ fmt(t.idle) }}</td>
                  <td class="text-right">{{ fmt(t.pause) }}</td>
                  <td class="max-w-[220px] text-xs text-slate-600">{{ top(t.apps) || '-' }}</td>
                  <td class="max-w-[220px] text-xs text-slate-600">{{ top(t.domains) || '-' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>
  `,
})
export class ReportsPage {
  readonly today = localDay();
  readonly fmt = formatDuration;
  readonly presets = [
    { label: 'Today', days: 0 },
    { label: 'Last 7 days', days: 6 },
    { label: 'Last 30 days', days: 29 },
    { label: 'Last 90 days', days: 89 },
  ];

  from = signal(addDays(this.today, -6));
  to = signal(this.today);
  users = liveQuery<UserRow>();
  summaries = liveQuery<SummaryRow>();

  constructor() {
    this.users.watch(usersQuery());
    effect(() => this.summaries.watch(orgSummariesQuery(this.from(), this.to())), { allowSignalWrites: true });
  }

  private names = computed(() => new Map(this.users.rows().map((u) => [u.uid, u])));
  name(uid: string): string {
    return this.names().get(uid)?.displayName ?? uid.slice(0, 8);
  }

  setFrom(v: string): void {
    if (v) this.from.set(v);
  }
  setTo(v: string): void {
    if (v) this.to.set(v);
  }
  preset(days: number): void {
    this.from.set(addDays(this.today, -days));
    this.to.set(this.today);
  }

  perUser = computed<PersonTotals[]>(() => {
    const m = new Map<string, PersonTotals & { daySet: Set<string> }>();
    for (const s of this.summaries.rows()) {
      const t = m.get(s.userId) ?? { uid: s.userId, app: 0, browser: 0, call: 0, idle: 0, pause: 0, days: 0, apps: {}, domains: {}, daySet: new Set<string>() };
      (['app', 'browser', 'call', 'idle', 'pause'] as const).forEach((k) => (t[k] += s.totals?.[k] ?? 0));
      if (activeSec(s.totals) > 0) t.daySet.add(s.day);
      for (const [k, v] of Object.entries(s.apps ?? {})) t.apps[k] = (t.apps[k] ?? 0) + v;
      for (const [k, v] of Object.entries(s.domains ?? {})) t.domains[k] = (t.domains[k] ?? 0) + v;
      m.set(s.userId, t);
    }
    return [...m.values()]
      .map(({ daySet, ...t }) => ({ ...t, days: daySet.size }))
      .sort((a, b) => b.app + b.browser - (a.app + a.browser));
  });

  chart = computed(() => {
    const list = this.perUser();
    const series: BarSeries[] = [
      { label: 'Active', data: list.map((t) => hours(t.app + t.browser)), color: '#3b6fe0', stack: 'focus' },
      { label: 'Idle', data: list.map((t) => hours(t.idle)), color: '#fcd34d', stack: 'focus' },
      { label: 'Calls', data: list.map((t) => hours(t.call)), color: '#8b5cf6', stack: 'calls' },
    ];
    return { labels: list.map((t) => this.name(t.uid)), series };
  });

  chartHeight = computed(() => Math.max(220, this.perUser().length * 44 + 60));

  top(rec: Record<string, number>): string {
    return Object.entries(rec)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k, v]) => `${k} (${formatDuration(v)})`)
      .join(', ');
  }

  exportSummary(): void {
    downloadCsv(
      `activity-summary-${this.from()}-to-${this.to()}.csv`,
      ['name', 'email', 'days active', 'active hours', 'app hours', 'browser hours', 'call hours', 'idle hours', 'paused hours', 'top apps', 'top websites'],
      this.perUser().map((t) => [
        this.name(t.uid),
        this.names().get(t.uid)?.email ?? '',
        t.days,
        hours(t.app + t.browser),
        hours(t.app),
        hours(t.browser),
        hours(t.call),
        hours(t.idle),
        hours(t.pause),
        this.top(t.apps),
        this.top(t.domains),
      ]),
    );
  }

  exportDaily(): void {
    downloadCsv(
      `activity-daily-${this.from()}-to-${this.to()}.csv`,
      ['day', 'name', 'email', 'active hours', 'app hours', 'browser hours', 'call hours', 'idle hours', 'paused hours'],
      this.summaries.rows().map((s) => [
        s.day,
        this.name(s.userId),
        this.names().get(s.userId)?.email ?? '',
        hours(activeSec(s.totals)),
        hours(s.totals?.app ?? 0),
        hours(s.totals?.browser ?? 0),
        hours(s.totals?.call ?? 0),
        hours(s.totals?.idle ?? 0),
        hours(s.totals?.pause ?? 0),
      ]),
    );
  }
}
