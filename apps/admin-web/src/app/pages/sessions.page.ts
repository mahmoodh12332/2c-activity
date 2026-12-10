import { Component, computed, effect, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SESSION_EVENT_GROUPS, dateTimeInZone, eventLabel, formatDuration, localDay, zoneLabel, type SessionEventGroup } from '@shared';
import { rangeEventsQuery, usersQuery, type LogRow, type UserRow } from '../core/data';
import { liveQuery } from '../core/live';
import { downloadCsv } from '../core/csv';
import { ErrorNoteComponent } from '../shared/ui';

/** Event types that are periods: show their length. */
const PERIODS = new Set(['session_timeout', 'internet_outage']);

/**
 * Session audit (Session 5): sign-ins, sign-outs (by the employee, automatic,
 * by an admin), app closed or killed, and internet outages, with the computer and
 * the reason. Built from the desktop app's app_events.
 */
@Component({
  selector: 'app-sessions',
  standalone: true,
  imports: [RouterLink, ErrorNoteComponent],
  template: `
    <div class="mx-auto max-w-6xl">
      <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl font-semibold">Sessions</h1>
          <p class="text-sm text-slate-500">Sign-ins, sign-outs and their reasons, app closures and internet outages, per computer</p>
        </div>
        <div class="flex gap-2">
          <div class="flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
            <button (click)="zoneMode.set('employee')" [class]="zoneMode() === 'employee' ? 'rounded-md px-2.5 py-1.5 bg-brand-600 text-white' : 'rounded-md px-2.5 py-1.5 text-slate-600'">Their time</button>
            <button (click)="zoneMode.set('mine')" [class]="zoneMode() === 'mine' ? 'rounded-md px-2.5 py-1.5 bg-brand-600 text-white' : 'rounded-md px-2.5 py-1.5 text-slate-600'">My time ({{ myZone }})</button>
          </div>
          <button class="btn-primary" (click)="exportCsv()" [disabled]="!shown().length">Export CSV</button>
        </div>
      </div>
      <app-error-note [error]="events.error()" />

      <div class="card mb-6 flex flex-wrap items-end gap-4">
        <div class="min-w-[200px]">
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
        <div class="min-w-[200px]">
          <label class="label" for="kind">Show</label>
          <select id="kind" class="input" [value]="group()" (change)="group.set($any($event.target).value)">
            @for (g of groups; track g.key) {
              <option [value]="g.key">{{ g.label }}</option>
            }
          </select>
        </div>
        <div class="min-w-[160px]">
          <label class="label" for="device">Computer</label>
          <select id="device" class="input" [value]="device()" (change)="device.set($any($event.target).value)">
            <option value="">Any</option>
            @for (d of devices(); track d) {
              <option [value]="d">{{ d }}</option>
            }
          </select>
        </div>
      </div>

      <div class="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        @for (c of counts(); track c.label) {
          <div class="card">
            <p class="text-sm text-slate-500">{{ c.label }}</p>
            <p class="mt-1 text-2xl font-semibold">{{ c.value }}</p>
          </div>
        }
      </div>

      <div class="card overflow-x-auto p-0">
        @if (shown().length === 0) {
          <p class="py-8 text-center text-sm text-slate-500">{{ events.loading() ? 'Loading…' : 'No session events in this range.' }}</p>
        } @else {
          <table class="table">
            <thead>
              <tr>
                <th>When</th>
                <th>Person</th>
                <th>Event</th>
                <th>Computer</th>
                <th class="text-right">Length</th>
                <th>Reason / detail</th>
              </tr>
            </thead>
            <tbody>
              @for (r of shown(); track r.id) {
                <tr>
                  <td class="whitespace-nowrap text-slate-600">{{ when(r) }}</td>
                  <td class="whitespace-nowrap"><a [routerLink]="['/people', r.userId]" class="font-medium text-brand-700 hover:underline">{{ name(r.userId) }}</a></td>
                  <td class="whitespace-nowrap font-medium" [class.text-rose-700]="isBad(r.type)">{{ label(r.type) }}</td>
                  <td class="whitespace-nowrap text-slate-600">{{ r.deviceName || '-' }}</td>
                  <td class="whitespace-nowrap text-right">{{ length(r) }}</td>
                  <td class="max-w-md text-xs text-slate-600">{{ r.detail }}</td>
                </tr>
              }
            </tbody>
          </table>
          @if (capped()) {
            <p class="px-4 py-2 text-xs text-slate-500">Showing the newest 1,000 events. Narrow the dates or pick one person to see the rest.</p>
          }
        }
      </div>
      <p class="mt-2 text-xs text-slate-400">"Signed out: no activity" lengths are the idle time that was discarded. Events recorded before Session 5 have no computer name.</p>
    </div>
  `,
})
export class SessionsPage {
  readonly today = localDay();
  readonly groups = SESSION_EVENT_GROUPS;
  readonly myZone = zoneLabel();

  uid = signal('');
  from = signal(this.today);
  to = signal(this.today);
  group = signal<SessionEventGroup>('all');
  device = signal('');
  zoneMode = signal<'employee' | 'mine'>('employee');

  users = liveQuery<UserRow>();
  events = liveQuery<LogRow>();

  constructor() {
    this.users.watch(usersQuery());
    effect(() => this.events.watch(rangeEventsQuery(this.from(), this.to(), this.uid() || undefined)), { allowSignalWrites: true });
  }

  people = computed(() => this.users.rows().filter((u) => !u.disabled));
  private byUid = computed(() => new Map(this.users.rows().map((u) => [u.uid, u])));

  private sessionRows = computed(() => {
    const types = new Set<string>(SESSION_EVENT_GROUPS[0].types);
    return this.events
      .rows()
      .filter((r) => types.has(r.type ?? ''))
      .sort((a, b) => b.startedAt.toMillis() - a.startedAt.toMillis());
  });

  devices = computed(() => [...new Set(this.sessionRows().map((r) => r.deviceName).filter((d): d is string => !!d))].sort());

  private filtered = computed(() => {
    const types = new Set<string>(SESSION_EVENT_GROUPS.find((g) => g.key === this.group())?.types ?? []);
    const device = this.device();
    return this.sessionRows().filter((r) => types.has(r.type ?? '') && (!device || r.deviceName === device));
  });

  shown = computed(() => this.filtered().slice(0, 1000));
  capped = computed(() => this.filtered().length > 1000);

  counts = computed(() => {
    const rows = this.filtered();
    const n = (...types: string[]) => rows.filter((r) => types.includes(r.type ?? '')).length;
    return [
      { label: 'Sign-ins', value: String(n('signed_in', 'app_started')) },
      { label: 'Automatic sign-outs', value: String(n('session_timeout', 'session_locked', 'session_sleep', 'session_os_logoff')) },
      { label: 'Ended by admin', value: String(n('session_ended_remotely', 'device_revoked')) },
      { label: 'App closed unexpectedly', value: String(n('app_killed')) },
    ];
  });

  setFrom(v: string): void {
    if (v) this.from.set(v);
  }
  setTo(v: string): void {
    if (v) this.to.set(v);
  }

  name(uid: string): string {
    return this.byUid().get(uid)?.displayName ?? uid.slice(0, 8);
  }
  label(type?: string): string {
    return eventLabel(type);
  }
  isBad(type?: string): boolean {
    return type === 'app_killed' || type === 'session_ended_remotely' || type === 'device_revoked';
  }
  private zone(r: LogRow): string | undefined {
    return this.zoneMode() === 'employee' ? (r.tz ?? this.byUid().get(r.userId)?.timeZone) : undefined;
  }
  when(r: LogRow): string {
    return dateTimeInZone(r.startedAt.toMillis(), this.zone(r));
  }
  length(r: LogRow): string {
    return PERIODS.has(r.type ?? '') ? formatDuration(r.durationSec) : '';
  }

  exportCsv(): void {
    const fromTo = this.from() === this.to() ? this.from() : `${this.from()}-to-${this.to()}`;
    downloadCsv(
      `sessions-${fromTo}.csv`,
      ['day', 'time (UTC)', 'name', 'email', 'event', 'computer', 'device id', 'length seconds', 'detail', 'time zone'],
      this.filtered().map((r) => [
        r.day,
        r.startedAt.toDate().toISOString(),
        this.name(r.userId),
        this.byUid().get(r.userId)?.email ?? '',
        this.label(r.type),
        r.deviceName ?? '',
        r.deviceId ?? '',
        PERIODS.has(r.type ?? '') ? r.durationSec : '',
        r.detail ?? '',
        r.tz ?? '',
      ]),
    );
  }
}
