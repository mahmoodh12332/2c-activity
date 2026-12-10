import { Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ORG_ID, activityLevel, addDays, afterHoursSec, formatDuration, formatLevel, localDay, mergeSettings, sumActivity, timeInZone, zoneLabel, type OrgSettings, type UserProfile } from '@shared';
import { activeSec, hours, orgSummariesQuery, rangeActivitiesQuery, userRangeLogsQuery, usersQuery, type LogRow, type SummaryRow, type UserRow } from '../core/data';
import { liveDoc, liveQuery } from '../core/live';
import { downloadCsv } from '../core/csv';
import { BarChartComponent, type BarSeries } from '../shared/bar-chart.component';
import { ErrorNoteComponent, StatComponent } from '../shared/ui';

type Kind = 'app' | 'browser' | 'call' | 'idle' | 'pause';
const KINDS: Kind[] = ['app', 'browser', 'call', 'idle', 'pause'];

/** One person's totals for one day. */
interface DayTotals {
  uid: string;
  day: string;
  t: Record<Kind, number>;
  start: number | null;
  end: number | null;
  apps: Map<string, number>;
  sites: Map<string, number>;
  /** Activity level inputs: input seconds over measured app/browser seconds (Session 4 records only). */
  input: Measured;
  /** Active (app + browser) seconds outside work hours (Q5). */
  after: number;
}

interface Measured {
  activeSec: number;
  trackedSec: number;
}
const emptyMeasured = (): Measured => ({ activeSec: 0, trackedSec: 0 });
const addMeasured = (to: Measured, m: Measured) => {
  to.activeSec += m.activeSec;
  to.trackedSec += m.trackedSec;
};

const emptyTotals = (): Record<Kind, number> => ({ app: 0, browser: 0, call: 0, idle: 0, pause: 0 });
const addTo = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
const topOf = (m: Map<string, number>, n = 8) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);

@Component({
  selector: 'app-reports',
  standalone: true,
  imports: [RouterLink, BarChartComponent, ErrorNoteComponent, StatComponent],
  template: `
    <div class="mx-auto max-w-6xl">
      <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl font-semibold">Reports</h1>
          <p class="text-sm text-slate-500">{{ person() ? 'Day-by-day activity for ' + person()!.displayName : 'Totals per person for a date range' }}</p>
        </div>
        <div class="flex flex-wrap gap-2">
          @if (person()) {
            <button class="btn-primary" (click)="exportPerson()" [disabled]="!personDays().length">Export CSV</button>
          } @else {
            <button class="btn-secondary" (click)="exportDaily()" [disabled]="!dayTotals().length">Export daily CSV</button>
            <button class="btn-primary" (click)="exportSummary()" [disabled]="!perUser().length">Export summary CSV</button>
          }
        </div>
      </div>
      <app-error-note [error]="acts.error() ?? web.error()" />

      <div class="card mb-6 flex flex-wrap items-end gap-4">
        <div class="min-w-[220px]">
          <label class="label" for="person">Person</label>
          <select id="person" class="input" [value]="uid()" (change)="uid.set($any($event.target).value)">
            <option value="">Everyone</option>
            @for (u of people(); track u.uid) {
              <option [value]="u.uid">{{ u.displayName }}</option>
            }
          </select>
        </div>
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

      @if (acts.loading() && !dayTotals().length) {
        <div class="card"><p class="py-8 text-center text-sm text-slate-500">Loading…</p></div>
      } @else if (person()) {
        @if (person(); as p) {
        <!-- ===================== One person ===================== -->
        <div class="mb-4 flex items-center justify-between">
          <p class="text-sm text-slate-500">{{ p.email }} · times in {{ zone(p) }}</p>
          <a [routerLink]="['/people', p.uid]" class="text-sm text-brand-600 hover:underline">Open full timeline →</a>
        </div>
        <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <app-stat label="Active" [value]="fmt(personSum().t.app + personSum().t.browser)" />
          <app-stat label="Activity level" [value]="level(personSum().input)" />
          <app-stat label="After hours" [value]="fmt(personSum().after)" [hint]="hoursHint()" />
          <app-stat label="Calls" [value]="fmt(personSum().t.call)" />
          <app-stat label="Idle" [value]="fmt(personSum().t.idle)" />
          <app-stat label="Paused" [value]="fmt(personSum().t.pause)" />
          <app-stat label="Days active" [value]="'' + personSum().days" />
          <app-stat label="Average per active day" [value]="fmt(personSum().avg)" />
        </div>

        @if (!personDays().length) {
          <div class="card"><p class="py-8 text-center text-sm text-slate-500">No activity for {{ p.displayName }} in this range.</p></div>
        } @else {
          <div class="card mb-6">
            <h2 class="mb-3 font-semibold">Hours per day</h2>
            <app-bar-chart [labels]="personChart().labels" [series]="personChart().series" [height]="260" />
          </div>

          <div class="card mb-6 overflow-x-auto p-0">
            <table class="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Started</th>
                  <th>Ended</th>
                  <th class="text-right">Active</th>
                  <th class="text-right">Calls</th>
                  <th class="text-right">Idle</th>
                  <th class="text-right">Paused</th>
                  <th class="text-right" title="Share of active time with keyboard or mouse input">Activity</th>
                  <th class="text-right" [title]="'Active time outside work hours (' + hoursHint() + ')'">After hours</th>
                  <th>Top app</th>
                  <th>Top website</th>
                </tr>
              </thead>
              <tbody>
                @for (d of personDays(); track d.day) {
                  <tr>
                    <td class="whitespace-nowrap font-medium">
                      <a [routerLink]="['/people', p.uid]" class="hover:underline">{{ dayLabel(d.day) }}</a>
                    </td>
                    <td class="whitespace-nowrap">{{ d.start ? time(d.start, p) : '-' }}</td>
                    <td class="whitespace-nowrap">{{ d.end ? time(d.end, p) : '-' }}</td>
                    <td class="text-right font-medium">{{ fmt(d.t.app + d.t.browser) }}</td>
                    <td class="text-right">{{ fmt(d.t.call) }}</td>
                    <td class="text-right">{{ fmt(d.t.idle) }}</td>
                    <td class="text-right">{{ fmt(d.t.pause) }}</td>
                    <td class="text-right">{{ level(d.input) }}</td>
                    <td class="text-right">{{ d.after ? fmt(d.after) : '-' }}</td>
                    <td class="max-w-[180px] truncate text-xs text-slate-600">{{ firstKey(d.apps) }}</td>
                    <td class="max-w-[180px] truncate text-xs text-slate-600">{{ firstKey(d.sites) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <div class="grid gap-4 lg:grid-cols-2">
            <div class="card">
              <h2 class="mb-3 font-semibold">Top applications</h2>
              @if (!personApps().length) {
                <p class="text-sm text-slate-500">No application time in this range.</p>
              } @else {
                <ul class="space-y-2.5">
                  @for (a of personApps(); track a[0]) {
                    <li>
                      <div class="flex justify-between gap-3 text-sm"><span class="truncate">{{ a[0] }}</span><span class="shrink-0 text-slate-600">{{ fmt(a[1]) }}</span></div>
                      <div class="mt-1 h-1.5 rounded bg-slate-100"><div class="h-1.5 rounded bg-brand-500" [style.width.%]="(a[1] / personApps()[0][1]) * 100"></div></div>
                    </li>
                  }
                </ul>
              }
            </div>
            <div class="card">
              <h2 class="mb-3 font-semibold">Top websites</h2>
              @if (!personSites().length) {
                <p class="text-sm text-slate-500">No website time in this range.</p>
              } @else {
                <ul class="space-y-1">
                  @for (s of personSites(); track s.domain) {
                    <li>
                      <details class="group rounded-lg px-2 py-1.5 hover:bg-slate-50">
                        <summary class="cursor-pointer list-none">
                          <div class="flex items-center justify-between gap-3 text-sm">
                            <span class="flex min-w-0 items-center gap-2">
                              <span class="w-3 text-slate-400 transition group-open:rotate-90">›</span>
                              <span class="truncate font-medium">{{ s.domain || 'Pages without an address' }}</span>
                              <span class="shrink-0 text-xs text-slate-400">{{ s.pages.length }} {{ s.pages.length === 1 ? 'page' : 'pages' }}</span>
                            </span>
                            <span class="shrink-0 text-slate-600">{{ fmt(s.sec) }}</span>
                          </div>
                          <div class="ml-5 mt-1 h-1.5 rounded bg-slate-100"><div class="h-1.5 rounded bg-sky-400" [style.width.%]="(s.sec / personSites()[0].sec) * 100"></div></div>
                        </summary>
                        <ul class="ml-5 mt-2 space-y-1.5 border-l border-slate-200 pl-3">
                          @for (pg of s.pages.slice(0, 15); track pg.url + pg.title) {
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
          </div>
        }
        }
      } @else if (!perUser().length) {
        <div class="card"><p class="py-8 text-center text-sm text-slate-500">No activity in this range.</p></div>
      } @else {
        <!-- ===================== Everyone ===================== -->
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
                <th class="text-right" title="Share of active time with keyboard or mouse input">Activity</th>
                <th class="text-right" [title]="'Active time outside work hours (' + hoursHint() + ')'">After hours</th>
                <th>Top apps</th>
                <th>Top websites</th>
              </tr>
            </thead>
            <tbody>
              @for (t of perUser(); track t.uid) {
                <tr class="hover:bg-slate-50">
                  <td>
                    <button class="font-medium text-brand-700 hover:underline" (click)="uid.set(t.uid)">{{ name(t.uid) }}</button>
                  </td>
                  <td class="text-right">{{ t.days }}</td>
                  <td class="text-right font-medium">{{ fmt(t.t.app + t.t.browser) }}</td>
                  <td class="text-right">{{ fmt(t.t.call) }}</td>
                  <td class="text-right">{{ fmt(t.t.idle) }}</td>
                  <td class="text-right">{{ fmt(t.t.pause) }}</td>
                  <td class="text-right">{{ level(t.input) }}</td>
                  <td class="text-right">{{ t.after ? fmt(t.after) : '-' }}</td>
                  <td class="max-w-[220px] text-xs text-slate-600">{{ topText(t.apps) || '-' }}</td>
                  <td class="max-w-[220px] text-xs text-slate-600">{{ topText(t.sites) || '-' }}</td>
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

  private route = inject(ActivatedRoute);
  /** Pre-selected from the Team page's "Report" button (?person=<uid>). */
  uid = signal(this.route.snapshot.queryParamMap.get('person') ?? '');
  from = signal(addDays(this.today, -6));
  to = signal(this.today);

  users = liveQuery<UserRow>();
  /** Raw activity records: the source of truth, works without Cloud Functions. */
  acts = liveQuery<LogRow>();
  /** Summaries from Cloud Functions, used where raw records are missing. */
  summaries = liveQuery<SummaryRow>();
  /** Website records for the selected person (pages detail). */
  web = liveQuery<LogRow>();
  /** Company settings: work hours decide what is "after hours" (Q5). */
  settingsDoc = liveDoc<Partial<OrgSettings>>();
  workHours = computed(() => mergeSettings(this.settingsDoc.value()).workHours);

  constructor() {
    this.settingsDoc.watch('settings', ORG_ID);
    this.users.watch(usersQuery());
    effect(() => this.acts.watch(rangeActivitiesQuery(this.from(), this.to(), this.uid() || undefined)), { allowSignalWrites: true });
    effect(() => this.summaries.watch(orgSummariesQuery(this.from(), this.to())), { allowSignalWrites: true });
    effect(() => this.web.watch(this.uid() ? userRangeLogsQuery('browser_logs', this.uid(), this.from(), this.to()) : null), { allowSignalWrites: true });
  }

  people = computed(() => this.users.rows().filter((u) => !u.disabled));
  private byUid = computed(() => new Map(this.users.rows().map((u) => [u.uid, u])));
  person = computed(() => (this.uid() ? this.byUid().get(this.uid()) ?? null : null));

  name(uid: string): string {
    return this.byUid().get(uid)?.displayName ?? uid.slice(0, 8);
  }
  zone(u: UserProfile): string {
    return u.timeZone ? `${u.timeZone} (${zoneLabel(u.timeZone)})` : 'your time zone';
  }
  time(ms: number, u: UserProfile): string {
    return timeInZone(ms, u.timeZone);
  }
  dayLabel(day: string): string {
    return new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  }
  /** Activity level as "64%", or "-" when nothing in the range was measured. */
  level(m: Measured): string {
    return formatLevel(activityLevel(m.activeSec, m.trackedSec));
  }
  private levelValue(m: Measured): number | string {
    return activityLevel(m.activeSec, m.trackedSec) ?? '';
  }

  hoursHint(): string {
    const wh = this.workHours();
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].filter((_, i) => wh.days.includes(i)).join(', ');
    return `work hours ${wh.start}–${wh.end} ${days}, ${wh.timeZone}`;
  }

  firstKey(m: Map<string, number>): string {
    return topOf(m, 1)[0]?.[0] ?? '-';
  }
  topText(m: Map<string, number>): string {
    return topOf(m, 3)
      .map(([k, v]) => `${k} (${formatDuration(v)})`)
      .join(', ');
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

  /** Per person per day, from raw records, topped up from summaries where raw data is missing. */
  dayTotals = computed<DayTotals[]>(() => {
    const m = new Map<string, DayTotals>();
    const get = (uid: string, day: string) => {
      const key = `${uid}|${day}`;
      let d = m.get(key);
      if (!d) m.set(key, (d = { uid, day, t: emptyTotals(), start: null, end: null, apps: new Map(), sites: new Map(), input: emptyMeasured(), after: 0 }));
      return d;
    };
    const wh = this.workHours();
    for (const a of this.acts.rows()) {
      if (!a.type) continue;
      const d = get(a.userId, a.day);
      d.t[a.type] += a.durationSec;
      addMeasured(d.input, sumActivity([a]));
      const s = a.startedAt?.toMillis?.();
      const e = a.endedAt?.toMillis?.();
      if ((a.type === 'app' || a.type === 'browser') && s && e) d.after += afterHoursSec(s, e, wh);
      if (s && (d.start === null || s < d.start)) d.start = s;
      if (e && (d.end === null || e > d.end)) d.end = e;
      if (a.type === 'app' && a.label) addTo(d.apps, a.label, a.durationSec);
      if (a.type === 'browser' && a.label) addTo(d.sites, a.label.split(' - ').slice(1).join(' - ') || a.label, a.durationSec);
    }
    const uid = this.uid();
    for (const sm of this.summaries.rows()) {
      if (uid && sm.userId !== uid) continue;
      const d = get(sm.userId, sm.day);
      for (const k of KINDS) d.t[k] = Math.max(d.t[k], sm.totals?.[k] ?? 0);
      if (!d.apps.size) for (const [k, v] of Object.entries(sm.apps ?? {})) addTo(d.apps, k, v);
      if (!d.sites.size) for (const [k, v] of Object.entries(sm.domains ?? {})) addTo(d.sites, k, v);
    }
    return [...m.values()].filter((d) => KINDS.some((k) => d.t[k] > 0));
  });

  /* ---------------- Everyone ---------------- */

  perUser = computed(() => {
    const m = new Map<string, { uid: string; t: Record<Kind, number>; days: number; apps: Map<string, number>; sites: Map<string, number>; input: Measured; after: number }>();
    for (const d of this.dayTotals()) {
      const u = m.get(d.uid) ?? { uid: d.uid, t: emptyTotals(), days: 0, apps: new Map(), sites: new Map(), input: emptyMeasured(), after: 0 };
      KINDS.forEach((k) => (u.t[k] += d.t[k]));
      u.after += d.after;
      addMeasured(u.input, d.input);
      if (d.t.app + d.t.browser > 0) u.days++;
      d.apps.forEach((v, k) => addTo(u.apps, k, v));
      d.sites.forEach((v, k) => addTo(u.sites, k, v));
      m.set(d.uid, u);
    }
    return [...m.values()].sort((a, b) => b.t.app + b.t.browser - (a.t.app + a.t.browser));
  });

  chart = computed(() => {
    const list = this.perUser();
    const series: BarSeries[] = [
      { label: 'Active', data: list.map((t) => hours(t.t.app + t.t.browser)), color: '#3b6fe0', stack: 'focus' },
      { label: 'Idle', data: list.map((t) => hours(t.t.idle)), color: '#fcd34d', stack: 'focus' },
      { label: 'Calls', data: list.map((t) => hours(t.t.call)), color: '#8b5cf6', stack: 'calls' },
    ];
    return { labels: list.map((t) => this.name(t.uid)), series };
  });

  chartHeight = computed(() => Math.max(220, this.perUser().length * 44 + 60));

  /* ---------------- One person ---------------- */

  personDays = computed(() =>
    this.dayTotals()
      .filter((d) => d.uid === this.uid())
      .sort((a, b) => (a.day < b.day ? 1 : -1)),
  );

  personSum = computed(() => {
    const t = emptyTotals();
    const input = emptyMeasured();
    let days = 0;
    let after = 0;
    for (const d of this.personDays()) {
      KINDS.forEach((k) => (t[k] += d.t[k]));
      addMeasured(input, d.input);
      after += d.after;
      if (d.t.app + d.t.browser > 0) days++;
    }
    return { t, days, avg: days ? (t.app + t.browser) / days : 0, input, after };
  });

  personChart = computed(() => {
    const byDay = new Map(this.personDays().map((d) => [d.day, d]));
    const days: string[] = [];
    for (let d = this.from(); d <= this.to() && days.length < 120; d = addDays(d, 1)) days.push(d);
    const pick = (k: Kind) => days.map((d) => hours(byDay.get(d)?.t[k] ?? 0));
    const series: BarSeries[] = [
      { label: 'Apps', data: pick('app'), color: '#3b6fe0', stack: 'focus' },
      { label: 'Browser', data: pick('browser'), color: '#38bdf8', stack: 'focus' },
      { label: 'Idle', data: pick('idle'), color: '#fcd34d', stack: 'focus' },
      { label: 'Calls', data: pick('call'), color: '#8b5cf6', stack: 'calls' },
    ];
    return { labels: days.map((d) => d.slice(5)), series };
  });

  personApps = computed(() => {
    const m = new Map<string, number>();
    this.personDays().forEach((d) => d.apps.forEach((v, k) => addTo(m, k, v)));
    return topOf(m, 10);
  });

  /** Websites for the selected person over the range, with the pages visited on each. */
  personSites = computed(() => {
    const m = new Map<string, { sec: number; pages: Map<string, { url: string; title: string; sec: number }> }>();
    for (const r of this.web.rows()) {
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
      .slice(0, 15);
  });

  /* ---------------- CSV ---------------- */

  exportPerson(): void {
    const p = this.person();
    if (!p) return;
    downloadCsv(
      `${p.displayName.replace(/\s+/g, '_')}-activity-${this.from()}-to-${this.to()}.csv`,
      ['date', `started (${p.timeZone ?? 'local'})`, `ended (${p.timeZone ?? 'local'})`, 'active hours', 'app hours', 'browser hours', 'call hours', 'idle hours', 'paused hours', 'top apps', 'top websites', 'activity level %', 'after hours (h)'],
      [...this.personDays()].reverse().map((d) => [
        d.day,
        d.start ? this.time(d.start, p) : '',
        d.end ? this.time(d.end, p) : '',
        hours(d.t.app + d.t.browser),
        hours(d.t.app),
        hours(d.t.browser),
        hours(d.t.call),
        hours(d.t.idle),
        hours(d.t.pause),
        this.topText(d.apps),
        this.topText(d.sites),
        this.levelValue(d.input),
        hours(d.after),
      ]),
    );
  }

  exportSummary(): void {
    downloadCsv(
      `activity-summary-${this.from()}-to-${this.to()}.csv`,
      ['name', 'email', 'days active', 'active hours', 'app hours', 'browser hours', 'call hours', 'idle hours', 'paused hours', 'top apps', 'top websites', 'activity level %', 'after hours (h)'],
      this.perUser().map((t) => [
        this.name(t.uid),
        this.byUid().get(t.uid)?.email ?? '',
        t.days,
        hours(t.t.app + t.t.browser),
        hours(t.t.app),
        hours(t.t.browser),
        hours(t.t.call),
        hours(t.t.idle),
        hours(t.t.pause),
        this.topText(t.apps),
        this.topText(t.sites),
        this.levelValue(t.input),
        hours(t.after),
      ]),
    );
  }

  exportDaily(): void {
    downloadCsv(
      `activity-daily-${this.from()}-to-${this.to()}.csv`,
      ['day', 'name', 'email', 'started', 'ended', 'active hours', 'app hours', 'browser hours', 'call hours', 'idle hours', 'paused hours', 'activity level %', 'after hours (h)'],
      [...this.dayTotals()]
        .sort((a, b) => (a.day === b.day ? this.name(a.uid).localeCompare(this.name(b.uid)) : a.day < b.day ? -1 : 1))
        .map((d) => {
          const u = this.byUid().get(d.uid);
          return [
            d.day,
            this.name(d.uid),
            u?.email ?? '',
            d.start && u ? this.time(d.start, u) : '',
            d.end && u ? this.time(d.end, u) : '',
            hours(activeSec(d.t)),
            hours(d.t.app),
            hours(d.t.browser),
            hours(d.t.call),
            hours(d.t.idle),
            hours(d.t.pause),
            this.levelValue(d.input),
            hours(d.after),
          ];
        }),
    );
  }
}
