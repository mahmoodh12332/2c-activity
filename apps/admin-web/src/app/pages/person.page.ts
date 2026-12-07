import { Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { addDays, formatDuration, localDay, timeInZone, zoneLabel, type ActivityType, type LogCollection, type UserProfile } from '@shared';
import { TYPE_COLORS, effectiveStatus, hours, userLogsQuery, userSummariesQuery, type LogRow, type SummaryRow } from '../core/data';
import { liveDoc, liveQuery } from '../core/live';
import { downloadCsv } from '../core/csv';
import { BarChartComponent, type BarSeries } from '../shared/bar-chart.component';
import { ErrorNoteComponent, StatComponent, StatusBadgeComponent } from '../shared/ui';

const TABS: { key: LogCollection; label: string }[] = [
  { key: 'activities', label: 'Timeline' },
  { key: 'application_logs', label: 'Applications' },
  { key: 'browser_logs', label: 'Websites' },
  { key: 'calls', label: 'Calls' },
  { key: 'app_events', label: 'App events' },
];

const EVENT_LABELS: Record<string, string> = {
  app_started: 'App started',
  app_quit: 'App closed',
  signed_in: 'Signed in',
  signed_out: 'Signed out',
  tracking_paused: 'Paused',
  tracking_resumed: 'Resumed',
  consent_accepted: 'Consent accepted',
};

interface Segment {
  id: string;
  left: number;
  width: number;
  color: string;
  title: string;
}

@Component({
  selector: 'app-person',
  standalone: true,
  imports: [RouterLink, StatComponent, StatusBadgeComponent, ErrorNoteComponent, BarChartComponent],
  template: `
    <div class="mx-auto max-w-6xl">
      <a routerLink="/" class="text-sm text-brand-600 hover:underline">← Team</a>
      <div class="mb-6 mt-1 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl font-semibold">{{ user.value()?.displayName ?? 'User' }}</h1>
          @if (user.value(); as u) {
            <p class="text-sm text-slate-500">{{ u.email }} · {{ u.role }} · app {{ u.appVersion ?? 'not installed' }}</p>
          }
        </div>
        <div class="flex flex-wrap items-center gap-2">
          @if (user.value(); as u) {
            <app-status-badge [status]="status(u)" />
          }
          <div class="flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
            <button (click)="zoneMode.set('employee')" [class]="zoneMode() === 'employee' ? 'rounded-md px-2.5 py-1.5 bg-brand-600 text-white' : 'rounded-md px-2.5 py-1.5 text-slate-600'">
              Their time{{ employeeZone() ? ' (' + employeeZone() + ')' : '' }}
            </button>
            <button (click)="zoneMode.set('mine')" [class]="zoneMode() === 'mine' ? 'rounded-md px-2.5 py-1.5 bg-brand-600 text-white' : 'rounded-md px-2.5 py-1.5 text-slate-600'">
              My time ({{ myZone }})
            </button>
          </div>
          <input type="date" class="input w-auto" [value]="day()" [max]="today" (change)="setDay($any($event.target).value)" />
          <button class="btn-secondary" (click)="exportCsv()" [disabled]="logs.rows().length === 0">Export CSV</button>
        </div>
      </div>
      <app-error-note [error]="logs.error() ?? month.error()" />

      <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
        <app-stat label="Apps" [value]="fmt(totals().app)" />
        <app-stat label="Browser" [value]="fmt(totals().browser)" />
        <app-stat label="Calls" [value]="fmt(totals().call)" />
        <app-stat label="Idle" [value]="fmt(totals().idle)" />
        <app-stat label="Paused" [value]="fmt(totals().pause)" />
      </div>

      <div class="card mb-6">
        <h2 class="mb-3 font-semibold">{{ day() }} timeline</h2>
        @if (strip(); as s) {
          <div class="space-y-1.5">
            @for (lane of s.lanes; track lane.name) {
              <div class="flex items-center gap-3">
                <span class="w-10 text-xs text-slate-500">{{ lane.name }}</span>
                <div class="relative h-6 flex-1 overflow-hidden rounded bg-slate-100">
                  @for (seg of lane.segments; track seg.id) {
                    <div class="absolute top-0 h-full" [style.left.%]="seg.left" [style.width.%]="seg.width" [style.background]="seg.color" [title]="seg.title"></div>
                  }
                </div>
              </div>
            }
            @if (s.events.length) {
              <div class="flex items-center gap-3">
                <span class="w-10 text-xs text-slate-500">Events</span>
                <div class="relative h-6 flex-1 rounded bg-slate-50">
                  @for (e of s.events; track e.id) {
                    <div class="absolute top-0.5 h-5 w-1.5 -translate-x-1/2 rounded-full" [style.left.%]="e.left" [style.background]="e.color" [title]="e.title"></div>
                  }
                </div>
              </div>
            }
            <div class="flex justify-between pl-[52px] text-xs text-slate-500">
              <span>{{ s.start }}</span><span>{{ s.end }}</span>
            </div>
          </div>
        } @else {
          <p class="text-sm text-slate-500">Nothing recorded.</p>
        }
      </div>

      <div class="card mb-6">
        <h2 class="mb-3 font-semibold">Last 30 days (hours)</h2>
        <app-bar-chart [labels]="chart().labels" [series]="chart().series" [height]="260" />
      </div>

      <div class="card p-0">
        <div class="flex gap-1 border-b border-slate-200 px-3 pt-3">
          @for (t of tabs; track t.key) {
            <button
              (click)="setTab(t.key)"
              class="rounded-t-md px-3 py-2 text-sm"
              [class]="tab() === t.key ? 'rounded-t-md px-3 py-2 text-sm border-b-2 border-brand-600 font-medium text-brand-700' : 'rounded-t-md px-3 py-2 text-sm text-slate-600 hover:text-slate-900'"
            >
              {{ t.label }}
            </button>
          }
        </div>
        <div class="overflow-x-auto">
          @if (logs.rows().length === 0) {
            <p class="py-8 text-center text-sm text-slate-500">{{ logs.loading() ? 'Loading…' : 'No records for this day.' }}</p>
          } @else {
            <table class="table">
              <thead>
                <tr>
                  <th>Start</th>
                  <th>End</th>
                  <th class="text-right">Duration</th>
                  @switch (tab()) {
                    @case ('activities') { <th>Type</th><th>What</th> }
                    @case ('application_logs') { <th>Application</th><th>Window title</th> }
                    @case ('browser_logs') { <th>Domain</th><th>Address</th> }
                    @case ('calls') { <th>Provider</th><th>Detected by</th> }
                    @case ('app_events') { <th>Event</th><th>Detail</th> }
                  }
                </tr>
              </thead>
              <tbody>
                @for (r of logs.rows(); track r.id) {
                  <tr>
                    <td class="whitespace-nowrap">{{ time(r, 'startedAt') }}</td>
                    <td class="whitespace-nowrap">{{ time(r, 'endedAt') }}</td>
                    <td class="whitespace-nowrap text-right">{{ fmt(r.durationSec) }}</td>
                    @switch (tab()) {
                      @case ('activities') { <td class="capitalize">{{ r.type }}</td><td>{{ r.label }}</td> }
                      @case ('application_logs') { <td>{{ r.appName }}</td><td class="max-w-md truncate text-slate-600" [title]="r.windowTitle ?? ''">{{ r.windowTitle }}</td> }
                      @case ('browser_logs') { <td>{{ r.domain }}</td><td class="max-w-md truncate text-slate-600" [title]="r.url ?? ''">{{ r.url }}</td> }
                      @case ('calls') { <td class="capitalize">{{ r.provider }}</td><td>{{ r.detectedBy }}</td> }
                      @case ('app_events') { <td class="font-medium">{{ eventLabel(r.type) }}</td><td class="text-slate-600">{{ r.detail }}</td> }
                    }
                  </tr>
                }
              </tbody>
            </table>
          }
        </div>
      </div>
    </div>
  `,
})
export class PersonPage {
  private route = inject(ActivatedRoute);

  readonly today = localDay();
  readonly tabs = TABS;
  readonly fmt = formatDuration;

  uid = signal(this.route.snapshot.paramMap.get('uid') ?? '');
  day = signal(this.today);
  tab = signal<LogCollection>('activities');

  user = liveDoc<UserProfile & { id: string }>();
  logs = liveQuery<LogRow>();
  dayActivities = liveQuery<LogRow>();
  dayEvents = liveQuery<LogRow>();
  zoneMode = signal<'employee' | 'mine'>('employee');
  readonly myZone = zoneLabel();
  /** Employee's zone from their PC (heartbeat), if known. */
  employeeTz = computed(() => this.user.value()?.timeZone);
  employeeZone = computed(() => (this.employeeTz() ? zoneLabel(this.employeeTz()) : ''));
  month = liveQuery<SummaryRow>();

  constructor() {
    this.route.paramMap.subscribe((p) => this.uid.set(p.get('uid') ?? ''));
    effect(() => this.user.watch('users', this.uid()), { allowSignalWrites: true });
    effect(() => this.logs.watch(userLogsQuery(this.tab(), this.uid(), this.day())), { allowSignalWrites: true });
    effect(() => this.dayActivities.watch(userLogsQuery('activities', this.uid(), this.day())), { allowSignalWrites: true });
    effect(() => this.dayEvents.watch(userLogsQuery('app_events', this.uid(), this.day())), { allowSignalWrites: true });
    effect(() => this.month.watch(userSummariesQuery(this.uid(), addDays(this.today, -29), this.today)), { allowSignalWrites: true });
  }

  setDay(v: string): void {
    if (v) this.day.set(v);
  }

  setTab(t: LogCollection): void {
    this.tab.set(t);
  }

  status(u: UserProfile) {
    return effectiveStatus(u);
  }

  /** Zone used for display: the record's own zone (employee mode) or the admin's browser zone. */
  private zoneFor(r?: LogRow): string | undefined {
    return this.zoneMode() === 'employee' ? (r?.tz ?? this.employeeTz()) : undefined;
  }

  time(r: LogRow, k: 'startedAt' | 'endedAt'): string {
    return timeInZone(r[k].toMillis(), this.zoneFor(r), true);
  }

  eventLabel(type?: string): string {
    return EVENT_LABELS[type ?? ''] ?? type ?? '';
  }

  totals = computed(() => {
    const t: Record<ActivityType, number> = { app: 0, browser: 0, call: 0, idle: 0, pause: 0 };
    this.dayActivities.rows().forEach((a) => a.type && (t[a.type] += a.durationSec));
    return t;
  });

  strip = computed(() => {
    const rows = this.dayActivities.rows();
    if (rows.length === 0) return null;
    const start = Math.min(...rows.map((r) => r.startedAt.toMillis()));
    const end = Math.max(...rows.map((r) => r.endedAt.toMillis()));
    const span = Math.max(end - start, 60_000);
    const zone = this.zoneFor(rows[0]);
    const hm = (ms: number) => timeInZone(ms, zone);
    const seg = (r: LogRow): Segment => ({
      id: r.id,
      left: ((r.startedAt.toMillis() - start) / span) * 100,
      width: Math.max(((r.endedAt.toMillis() - r.startedAt.toMillis()) / span) * 100, 0.2),
      color: TYPE_COLORS[r.type ?? 'app'],
      title: `${r.label} · ${hm(r.startedAt.toMillis())}–${hm(r.endedAt.toMillis())}`,
    });
    const eventColor = (t?: string) => (t === 'app_quit' || t === 'signed_out' ? '#e11d48' : t === 'tracking_paused' ? '#94a3b8' : '#10b981');
    const events = this.dayEvents
      .rows()
      .filter((e) => e.startedAt.toMillis() >= start && e.startedAt.toMillis() <= end)
      .map((e) => ({
        id: e.id,
        left: ((e.startedAt.toMillis() - start) / span) * 100,
        color: eventColor(e.type),
        title: `${this.eventLabel(e.type)} · ${hm(e.startedAt.toMillis())}`,
      }));
    return {
      start: hm(start),
      end: hm(end),
      events,
      lanes: [
        { name: 'Work', segments: rows.filter((r) => r.type !== 'call').map(seg) },
        { name: 'Calls', segments: rows.filter((r) => r.type === 'call').map(seg) },
      ],
    };
  });

  chart = computed(() => {
    const byDay = new Map(this.month.rows().map((s) => [s.day, s]));
    const days = Array.from({ length: 30 }, (_, i) => addDays(this.today, i - 29));
    const pick = (k: 'app' | 'browser' | 'call' | 'idle') => days.map((d) => hours(byDay.get(d)?.totals?.[k] ?? 0));
    const series: BarSeries[] = [
      { label: 'Apps', data: pick('app'), color: TYPE_COLORS.app, stack: 'focus' },
      { label: 'Browser', data: pick('browser'), color: TYPE_COLORS.browser, stack: 'focus' },
      { label: 'Idle', data: pick('idle'), color: TYPE_COLORS.idle, stack: 'focus' },
      { label: 'Calls', data: pick('call'), color: TYPE_COLORS.call, stack: 'calls' },
    ];
    return { labels: days.map((d) => d.slice(5)), series };
  });

  exportCsv(): void {
    const name = `${this.user.value()?.displayName ?? this.uid()}-${this.tab()}-${this.day()}.csv`.replace(/\s+/g, '_');
    const rows = this.logs.rows();
    const base = (r: LogRow) => [r.day, r.startedAt.toDate().toISOString(), r.endedAt.toDate().toISOString(), r.durationSec];
    switch (this.tab()) {
      case 'activities':
        return downloadCsv(name, ['day', 'start', 'end', 'seconds', 'type', 'label'], rows.map((r) => [...base(r), r.type, r.label]));
      case 'application_logs':
        return downloadCsv(name, ['day', 'start', 'end', 'seconds', 'app', 'window title', 'exe'], rows.map((r) => [...base(r), r.appName, r.windowTitle, r.exePath]));
      case 'browser_logs':
        return downloadCsv(name, ['day', 'start', 'end', 'seconds', 'browser', 'domain', 'url', 'page title'], rows.map((r) => [...base(r), r.browser, r.domain, r.url, r.pageTitle]));
      case 'calls':
        return downloadCsv(name, ['day', 'start', 'end', 'seconds', 'provider', 'detected by', 'title'], rows.map((r) => [...base(r), r.provider, r.detectedBy, r.title]));
      case 'app_events':
        return downloadCsv(name, ['day', 'time', 'event', 'detail', 'time zone'], rows.map((r) => [r.day, r.startedAt.toDate().toISOString(), this.eventLabel(r.type), r.detail, r.tz]));
    }
  }
}
