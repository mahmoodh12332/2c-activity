import { Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { httpsCallable } from 'firebase/functions';
import {
  activityLevel,
  addDays,
  callDetectedByLabel,
  callProviderLabel,
  dateTimeInZone,
  eventLabel,
  formatDuration,
  formatLevel,
  localDay,
  outagesFromEvents,
  sumActivity,
  timeInZone,
  zoneLabel,
  type ActivityType,
  type LogCollection,
  type UserProfile,
} from '@shared';
import { functions } from '../core/firebase';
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

const endUserSessionFn = httpsCallable<{ uid: string; deviceId?: string | null }, { ok: boolean }>(functions, 'endUserSession');
const setDeviceRevokedFn = httpsCallable<{ uid: string; deviceId: string; revoked: boolean }, { ok: boolean }>(functions, 'setDeviceRevoked');

/** Turn a Cloud Functions error into something an admin can act on. */
function callableMessage(err: unknown): string {
  const e = err as { code?: string; message?: string };
  const code = (e.code ?? '').replace('functions/', '');
  if ((code === 'internal' && (!e.message || e.message === 'internal')) || code === 'not-found' || code === 'unavailable') {
    return 'Could not reach the Cloud Functions. Deploy them with "npm run deploy:functions", then try again.';
  }
  if (code === 'permission-denied') return 'Your account is not an admin.';
  return e.message || 'Something went wrong.';
}

interface DeviceRow {
  id: string;
  name: string;
  appVersion?: string;
  lastSeen: number | null;
  firstSeen: number | null;
  revoked: boolean;
  current: boolean;
}

/** Colour of one minute on the activity lane: stronger green = more seconds with input. */
const levelColor = (sec: number) => `rgba(16, 185, 129, ${(0.15 + 0.85 * Math.min(sec, 60) / 60).toFixed(2)})`;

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
          @if (user.value(); as u) {
            <button class="btn-danger" [disabled]="busy() || status(u) === 'offline'" [title]="status(u) === 'offline' ? 'Not signed in on any computer' : 'Sign this person out on every computer'" (click)="endSession(null)">End session</button>
          }
        </div>
      </div>
      <app-error-note [error]="logs.error() ?? month.error() ?? actionError()" />
      @if (notice()) {
        <p class="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{{ notice() }}</p>
      }

      <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-6">
        <app-stat label="Apps" [value]="fmt(totals().app)" />
        <app-stat label="Browser" [value]="fmt(totals().browser)" />
        <app-stat label="Calls" [value]="fmt(totals().call)" />
        <app-stat label="Idle" [value]="fmt(totals().idle)" />
        <app-stat label="Paused" [value]="fmt(totals().pause)" />
        <app-stat label="Activity level" [value]="levelText(dayLevel())" />
      </div>

      <div class="mb-6 grid gap-4 lg:grid-cols-2">
        <div class="card">
          <h2 class="mb-3 font-semibold">Websites</h2>
          @if (topSites().length === 0) {
            <p class="text-sm text-slate-500">No website time on this day.</p>
          } @else {
            <ul class="space-y-1">
              @for (site of topSites(); track site.domain) {
                <li>
                  <details class="group rounded-lg px-2 py-1.5 hover:bg-slate-50">
                    <summary class="cursor-pointer list-none">
                      <div class="flex items-center justify-between gap-3 text-sm">
                        <span class="flex min-w-0 items-center gap-2">
                          <span class="w-3 text-slate-400 transition group-open:rotate-90">›</span>
                          @if (site.domain) {
                            <img [src]="favicon(site.domain)" alt="" class="h-4 w-4 rounded-sm" (error)="$any($event.target).style.display = 'none'" />
                          }
                          <span class="truncate font-medium">{{ site.domain || 'Pages without an address' }}</span>
                          <span class="shrink-0 text-xs text-slate-400">{{ site.pages.length }} {{ site.pages.length === 1 ? 'page' : 'pages' }}</span>
                        </span>
                        <span class="shrink-0 text-slate-600">{{ fmt(site.sec) }}</span>
                      </div>
                      <div class="ml-5 mt-1 h-1.5 rounded bg-slate-100"><div class="h-1.5 rounded bg-sky-400" [style.width.%]="(site.sec / topSites()[0].sec) * 100"></div></div>
                    </summary>
                    <ul class="ml-5 mt-2 space-y-1.5 border-l border-slate-200 pl-3">
                      @for (pg of site.pages.slice(0, 15); track pg.url + pg.title) {
                        <li class="flex justify-between gap-3 text-xs">
                          <span class="min-w-0">
                            <span class="block truncate text-slate-700">{{ pg.title || pg.url }}</span>
                            @if (pg.url) {
                              <a [href]="pg.url" target="_blank" rel="noopener noreferrer" class="block truncate text-brand-600 hover:underline">{{ pg.url }}</a>
                            }
                          </span>
                          <span class="shrink-0 text-slate-500">{{ fmt(pg.sec) }}</span>
                        </li>
                      }
                    </ul>
                  </details>
                </li>
              }
            </ul>
          }
        </div>

        <div class="card">
          <h2 class="mb-3 font-semibold">Applications</h2>
          @if (topApps().length === 0) {
            <p class="text-sm text-slate-500">No application time on this day.</p>
          } @else {
            <ul class="space-y-1">
              @for (a of topApps(); track a.name) {
                <li>
                  <details class="group rounded-lg px-2 py-1.5 hover:bg-slate-50">
                    <summary class="cursor-pointer list-none">
                      <div class="flex items-center justify-between gap-3 text-sm">
                        <span class="flex min-w-0 items-center gap-2">
                          <span class="w-3 text-slate-400 transition group-open:rotate-90">›</span>
                          <span class="truncate font-medium">{{ a.name }}</span>
                          <span class="shrink-0 text-xs text-slate-400">{{ a.titles.length }} {{ a.titles.length === 1 ? 'window' : 'windows' }}</span>
                        </span>
                        <span class="shrink-0 text-slate-600">{{ fmt(a.sec) }}</span>
                      </div>
                      <div class="ml-5 mt-1 h-1.5 rounded bg-slate-100"><div class="h-1.5 rounded bg-brand-500" [style.width.%]="(a.sec / topApps()[0].sec) * 100"></div></div>
                    </summary>
                    <ul class="ml-5 mt-2 space-y-1 border-l border-slate-200 pl-3">
                      @for (t of a.titles.slice(0, 15); track t.title) {
                        <li class="flex justify-between gap-3 text-xs">
                          <span class="truncate text-slate-700">{{ t.title || '(no title)' }}</span>
                          <span class="shrink-0 text-slate-500">{{ fmt(t.sec) }}</span>
                        </li>
                      }
                    </ul>
                  </details>
                </li>
              }
            </ul>
          }
        </div>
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
            @if (s.activity.length) {
              <div class="flex items-center gap-3">
                <span class="w-10 text-xs text-slate-500" title="Seconds per minute with keyboard or mouse input">Input</span>
                <div class="relative h-6 flex-1 overflow-hidden rounded bg-slate-100">
                  @for (seg of s.activity; track seg.id) {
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
        <div class="mb-3 flex items-baseline justify-between gap-3">
          <h2 class="font-semibold">Internet outages</h2>
          @if (outages().length) {
            <span class="text-sm text-slate-500">{{ outages().length }} on this day · {{ fmt(outageTotal()) }} offline</span>
          }
        </div>
        @if (!outages().length) {
          <p class="text-sm text-slate-500">No internet outages recorded on this day.</p>
        } @else {
          <table class="table">
            <thead>
              <tr><th>Lost</th><th>Back</th><th class="text-right">Duration</th><th>How it ended</th></tr>
            </thead>
            <tbody>
              @for (o of outages(); track o.id) {
                <tr>
                  <td class="whitespace-nowrap">{{ clock(o.startedAt) }}</td>
                  <td class="whitespace-nowrap">{{ o.endedAt === null ? '-' : clock(o.endedAt) }}</td>
                  <td class="whitespace-nowrap text-right">{{ o.durationSec === null ? 'unknown' : fmt(o.durationSec) }}</td>
                  <td class="text-slate-600">{{ o.detail }}</td>
                </tr>
              }
            </tbody>
          </table>
          <p class="mt-2 text-xs text-slate-400">Times when the app could not reach the server. Tracking kept going; records were uploaded once the connection was back.</p>
        }
      </div>

      <div class="card mb-6">
        <div class="mb-3 flex items-baseline justify-between gap-3">
          <h2 class="font-semibold">Computers</h2>
          <a routerLink="/sessions" class="text-sm text-brand-600 hover:underline">All sessions →</a>
        </div>
        @if (!devices().length) {
          <p class="text-sm text-slate-500">No computer has reported yet (needs desktop app 0.3 or later).</p>
        } @else {
          <table class="table">
            <thead>
              <tr><th>Computer</th><th>Last seen</th><th>First seen</th><th>App</th><th class="text-right">Actions</th></tr>
            </thead>
            <tbody>
              @for (d of devices(); track d.id) {
                <tr [class.opacity-60]="d.revoked">
                  <td class="font-medium">
                    {{ d.name }}
                    @if (d.current && !d.revoked) { <span class="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-normal text-slate-600">latest</span> }
                    @if (d.revoked) { <span class="ml-1 rounded bg-rose-100 px-1.5 py-0.5 text-xs font-normal text-rose-700">removed</span> }
                  </td>
                  <td class="whitespace-nowrap text-slate-600">{{ d.lastSeen ? when(d.lastSeen) : '-' }}</td>
                  <td class="whitespace-nowrap text-slate-600">{{ d.firstSeen ? when(d.firstSeen) : '-' }}</td>
                  <td class="text-slate-600">{{ d.appVersion ?? '-' }}</td>
                  <td class="space-x-2 whitespace-nowrap text-right">
                    @if (!d.revoked) {
                      <button class="btn-secondary py-1" [disabled]="busy()" (click)="endSession(d)">End session here</button>
                      <button class="btn-danger py-1" [disabled]="busy()" (click)="setRevoked(d, true)">Remove</button>
                    } @else {
                      <button class="btn-secondary py-1" [disabled]="busy()" (click)="setRevoked(d, false)">Allow again</button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
          <p class="mt-2 text-xs text-slate-400">A removed computer signs this person out and can't be used to sign in until you allow it again.</p>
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
                    @case ('activities') { <th>Type</th><th>What</th><th class="text-right">Activity</th> }
                    @case ('application_logs') { <th>Application</th><th>Window titles</th> }
                    @case ('browser_logs') { <th>Website</th><th>Pages</th> }
                    @case ('calls') { <th>Provider</th><th>Detected by</th> }
                    @case ('app_events') { <th>Event</th><th>Computer</th><th>Detail</th> }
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
                      @case ('activities') {
                        <td class="capitalize">{{ r.type }}</td><td>{{ r.label }}</td>
                        <td class="whitespace-nowrap text-right" [title]="r.activeSec !== undefined ? r.activeSec + ' s with input' : 'Not measured'">{{ levelText(recordLevel(r)) }}</td>
                      }
                      @case ('application_logs') {
                        <td class="whitespace-nowrap font-medium">{{ r.appName }}</td>
                        <td class="max-w-xl">
                          @if ((r.titles?.length ?? 0) > 1) {
                            <details>
                              <summary class="cursor-pointer truncate text-slate-700">{{ r.windowTitle || '(no title)' }} <span class="text-xs text-slate-400">+{{ r.titles!.length - 1 }} more</span></summary>
                              <ul class="mt-1 space-y-0.5 text-xs text-slate-600">
                                @for (t of r.titles; track t.title) {
                                  <li class="flex justify-between gap-3"><span class="truncate">{{ t.title }}</span><span class="shrink-0">{{ fmt(t.sec) }}</span></li>
                                }
                              </ul>
                            </details>
                          } @else {
                            <span class="block truncate text-slate-700" [title]="r.windowTitle ?? ''">{{ r.windowTitle || '(no title)' }}</span>
                          }
                        </td>
                      }
                      @case ('browser_logs') {
                        <td class="whitespace-nowrap">
                          <span class="flex items-center gap-2">
                            @if (r.domain) {
                              <img [src]="favicon(r.domain)" alt="" class="h-4 w-4 rounded-sm" (error)="$any($event.target).style.display = 'none'" />
                            }
                            <span class="font-medium">{{ r.domain || 'No address' }}</span>
                          </span>
                          <span class="text-xs text-slate-400">{{ browserName(r.browser) }} · {{ sourceLabel(r.source) }}</span>
                        </td>
                        <td class="max-w-xl">
                          @if ((r.pages?.length ?? 0) > 1) {
                            <details>
                              <summary class="cursor-pointer text-slate-700"><span class="truncate">{{ r.pageTitle || r.url }}</span> <span class="text-xs text-slate-400">+{{ r.pages!.length - 1 }} more</span></summary>
                              <ul class="mt-1 space-y-1 text-xs">
                                @for (pg of r.pages; track pg.url + pg.title) {
                                  <li class="flex justify-between gap-3">
                                    <span class="min-w-0">
                                      <span class="block truncate text-slate-700">{{ pg.title || pg.url }}</span>
                                      @if (pg.url) { <a [href]="pg.url" target="_blank" rel="noopener noreferrer" class="block truncate text-brand-600 hover:underline">{{ pg.url }}</a> }
                                    </span>
                                    <span class="shrink-0 text-slate-500">{{ fmt(pg.sec) }}</span>
                                  </li>
                                }
                              </ul>
                            </details>
                          } @else {
                            <span class="block truncate text-slate-700">{{ r.pageTitle || '-' }}</span>
                            @if (r.url && r.url !== r.domain) {
                              <a [href]="r.url" target="_blank" rel="noopener noreferrer" class="block truncate text-xs text-brand-600 hover:underline">{{ r.url }}</a>
                            }
                          }
                        </td>
                      }
                      @case ('calls') { <td>{{ providerLabel(r) }}</td><td>{{ detectedLabel(r.detectedBy) }}</td> }
                      @case ('app_events') { <td class="font-medium">{{ eventLabel(r.type) }}</td><td class="whitespace-nowrap text-slate-600">{{ r.deviceName || '-' }}</td><td class="text-slate-600">{{ r.detail }}</td> }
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
  dayWeb = liveQuery<LogRow>();
  dayApps = liveQuery<LogRow>();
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
    effect(() => this.dayWeb.watch(userLogsQuery('browser_logs', this.uid(), this.day())), { allowSignalWrites: true });
    effect(() => this.dayApps.watch(userLogsQuery('application_logs', this.uid(), this.day())), { allowSignalWrites: true });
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

  favicon(domain: string): string {
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`;
  }

  browserName(b?: string): string {
    return b === 'edge' ? 'Edge' : b === 'chrome' ? 'Chrome' : b ?? '';
  }

  sourceLabel(src?: string): string {
    return src === 'extension' ? 'from extension' : src === 'address_bar' ? 'from address bar' : src === 'window_title' ? 'title only' : '';
  }

  /** Websites for the day, longest first, each with its pages merged across sessions. */
  topSites = computed(() => {
    const m = new Map<string, { sec: number; pages: Map<string, { url: string; title: string; sec: number }> }>();
    for (const r of this.dayWeb.rows()) {
      const site = m.get(r.domain ?? '') ?? { sec: 0, pages: new Map() };
      site.sec += r.durationSec;
      const pages = r.pages?.length ? r.pages : [{ url: r.url ?? '', title: r.pageTitle ?? '', sec: r.durationSec }];
      for (const p of pages) {
        const k = p.url || p.title;
        if (!k) continue;
        const pg = site.pages.get(k) ?? { url: p.url, title: p.title, sec: 0 };
        pg.sec += p.sec;
        if (p.title) pg.title = p.title;
        site.pages.set(k, pg);
      }
      m.set(r.domain ?? '', site);
    }
    return [...m.entries()]
      .map(([domain, v]) => ({ domain, sec: v.sec, pages: [...v.pages.values()].sort((a, b) => b.sec - a.sec) }))
      .sort((a, b) => b.sec - a.sec)
      .slice(0, 20);
  });

  /** Applications for the day, longest first, each with its window titles. */
  topApps = computed(() => {
    const m = new Map<string, { sec: number; titles: Map<string, number> }>();
    for (const r of this.dayApps.rows()) {
      const name = r.appName ?? 'Unknown';
      const app = m.get(name) ?? { sec: 0, titles: new Map() };
      app.sec += r.durationSec;
      const titles = r.titles?.length ? r.titles : [{ title: r.windowTitle ?? '', sec: r.durationSec }];
      for (const t of titles) app.titles.set(t.title, (app.titles.get(t.title) ?? 0) + t.sec);
      m.set(name, app);
    }
    return [...m.entries()]
      .map(([name, v]) => ({ name, sec: v.sec, titles: [...v.titles.entries()].map(([title, sec]) => ({ title, sec })).sort((a, b) => b.sec - a.sec) }))
      .sort((a, b) => b.sec - a.sec)
      .slice(0, 20);
  });

  eventLabel(type?: string): string {
    return eventLabel(type);
  }

  /* ---------------- Session 5: computers, end session ---------------- */

  busy = signal(false);
  notice = signal<string | null>(null);
  actionError = signal<string | null>(null);

  devices = computed<DeviceRow[]>(() => {
    const u = this.user.value();
    if (!u?.devices) return [];
    const revoked = new Set(u.revokedDevices ?? []);
    return Object.entries(u.devices)
      .map(([id, d]) => ({
        id,
        name: d.name || 'Unknown computer',
        appVersion: d.appVersion,
        lastSeen: d.lastSeenAt?.toMillis?.() ?? null,
        firstSeen: d.firstSeenAt?.toMillis?.() ?? null,
        revoked: revoked.has(id),
        current: u.currentDeviceId === id,
      }))
      .sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0));
  });

  when(ms: number): string {
    return dateTimeInZone(ms, this.zoneFor());
  }

  private async act(fn: () => Promise<unknown>, ok: string): Promise<void> {
    this.busy.set(true);
    this.actionError.set(null);
    this.notice.set(null);
    try {
      await fn();
      this.notice.set(ok);
    } catch (err) {
      this.actionError.set(callableMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  /** Sign the person out on every computer (d = null) or on one. Recorded in the audit log. */
  endSession(d: DeviceRow | null): void {
    const who = this.user.value()?.displayName ?? 'this person';
    const where = d ? ` on ${d.name}` : ' on every computer';
    if (!confirm(`End ${who}'s session${where}? Their timer stops and they see the sign-in window. Records already made are kept.`)) return;
    void this.act(() => endUserSessionFn({ uid: this.uid(), deviceId: d?.id ?? null }), `Session end sent${where}. The app signs out within seconds when it is online.`);
  }

  setRevoked(d: DeviceRow, revoked: boolean): void {
    if (revoked && !confirm(`Remove ${d.name} from this account? It signs out now and can't be used to sign in until you allow it again.`)) return;
    void this.act(() => setDeviceRevokedFn({ uid: this.uid(), deviceId: d.id, revoked }), revoked ? `${d.name} removed.` : `${d.name} can be used again.`);
  }

  providerLabel(r: LogRow): string {
    return callProviderLabel(r.provider, r.app);
  }

  detectedLabel(by?: string): string {
    return callDetectedByLabel(by);
  }

  levelText(level: number | null): string {
    return formatLevel(level);
  }

  /** Activity level of one record, or null for idle/pause and records made before Session 4. */
  recordLevel(r: LogRow): number | null {
    return typeof r.activeSec === 'number' ? activityLevel(r.activeSec, r.durationSec) : null;
  }

  clock(ms: number): string {
    return timeInZone(ms, this.zoneFor(), true);
  }

  /** Activity level for the day over app and browser time (calls run alongside it). */
  dayLevel = computed(() => {
    const { activeSec, trackedSec } = sumActivity(this.dayActivities.rows());
    return activityLevel(activeSec, trackedSec);
  });

  outages = computed(() =>
    outagesFromEvents(
      this.dayEvents.rows().map((e) => ({
        id: e.id,
        type: e.type,
        startedAt: e.startedAt.toMillis(),
        endedAt: e.endedAt.toMillis(),
        durationSec: e.durationSec,
        detail: e.detail,
      })),
    ),
  );

  outageTotal = computed(() => this.outages().reduce((n, o) => n + (o.durationSec ?? 0), 0));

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
    const eventColor = (t?: string) =>
      t === 'app_quit' || t === 'signed_out' || t === 'app_killed' || t?.startsWith('session_') || t === 'device_revoked'
        ? '#e11d48'
        : t === 'internet_lost' || t === 'internet_outage'
          ? '#f59e0b'
          : t === 'tracking_paused'
            ? '#94a3b8'
            : '#10b981';
    // One segment per minute that had input, on the app/browser records.
    const activity: Segment[] = [];
    for (const r of rows) {
      if ((r.type !== 'app' && r.type !== 'browser') || !r.activeMinutes) continue;
      const s0 = r.startedAt.toMillis();
      const e0 = r.endedAt.toMillis();
      r.activeMinutes.forEach((sec, i) => {
        if (!sec) return;
        const from = s0 + i * 60_000;
        const to = Math.min(from + 60_000, e0);
        activity.push({
          id: `${r.id}-${i}`,
          left: ((from - start) / span) * 100,
          width: Math.max(((to - from) / span) * 100, 0.1),
          color: levelColor(sec),
          title: `${hm(from)} · ${sec} s of input in this minute`,
        });
      });
    }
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
      activity,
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
        return downloadCsv(
          name,
          ['day', 'start', 'end', 'seconds', 'type', 'label', 'active seconds', 'activity level %'],
          rows.map((r) => [...base(r), r.type, r.label, r.activeSec ?? '', this.recordLevel(r) ?? '']),
        );
      case 'application_logs':
        return downloadCsv(name, ['day', 'start', 'end', 'seconds', 'app', 'main window title', 'all window titles', 'exe'], rows.map((r) => [...base(r), r.appName, r.windowTitle, (r.titles ?? []).map((t) => `${t.title} (${t.sec}s)`).join(' | '), r.exePath]));
      case 'browser_logs':
        return downloadCsv(name, ['day', 'start', 'end', 'seconds', 'browser', 'domain', 'main url', 'main page title', 'all pages', 'source'], rows.map((r) => [...base(r), r.browser, r.domain, r.url, r.pageTitle, (r.pages ?? []).map((p) => `${p.title} <${p.url}> (${p.sec}s)`).join(' | '), r.source]));
      case 'calls':
        return downloadCsv(name, ['day', 'start', 'end', 'seconds', 'provider', 'detected by', 'title', 'program'], rows.map((r) => [...base(r), r.provider, r.detectedBy, r.title, r.app ?? '']));
      case 'app_events':
        return downloadCsv(name, ['day', 'time', 'event', 'detail', 'time zone', 'computer', 'seconds'], rows.map((r) => [r.day, r.startedAt.toDate().toISOString(), this.eventLabel(r.type), r.detail, r.tz, r.deviceName ?? '', r.durationSec]));
    }
  }
}
