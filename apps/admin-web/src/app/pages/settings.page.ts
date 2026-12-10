import { Component, NgZone, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { DEFAULT_SETTINGS, ORG_ID, type OrgSettings } from '@shared';
import { AuthService } from '../core/auth.service';
import { db } from '../core/firebase';
import { mergeSettings } from '../core/data';

/** Form model: lists edited as text, idle in minutes. */
interface SettingsForm {
  trackApps: boolean;
  trackBrowser: boolean;
  trackCalls: boolean;
  urlMode: 'full' | 'domain';
  idleMinutes: number;
  syncIntervalSec: number;
  retentionDays: number;
  excludedApps: string;
  excludedDomains: string;
  zoomProcesses: string;
  zoomMeetingWindow: string;
  ringcentralProcesses: string;
  ringcentralCallWindow: string;
  ringcentralWebHosts: string;
  workStart: string;
  workEnd: string;
  workDays: boolean[];
  workTimeZone: string;
  offlineAlertMinutes: number;
  enforceLaunchAtLogin: boolean;
  allowQuit: boolean;
  allowedExtensionIds: string;
  trackActivityLevel: boolean;
  logoffWarningSec: number;
  callExemptionMaxMin: number;
  breakReasons: string;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function zones(): string[] {
  try {
    return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf('timeZone');
  } catch {
    return ['Asia/Karachi', 'Asia/Dubai', 'Europe/London', 'America/New_York', 'UTC'];
  }
}

const list = (s: string) =>
  s
    .split(/[\n,]/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);

function toForm(s: OrgSettings): SettingsForm {
  return {
    trackApps: s.trackApps,
    trackBrowser: s.trackBrowser,
    trackCalls: s.trackCalls,
    urlMode: s.urlMode,
    idleMinutes: Math.round(s.idleThresholdSec / 60),
    syncIntervalSec: s.syncIntervalSec,
    retentionDays: s.retentionDays,
    excludedApps: s.excludedApps.join('\n'),
    excludedDomains: s.excludedDomains.join('\n'),
    zoomProcesses: s.callPatterns.zoomProcesses.join(', '),
    zoomMeetingWindow: s.callPatterns.zoomMeetingWindow,
    ringcentralProcesses: s.callPatterns.ringcentralProcesses.join(', '),
    ringcentralCallWindow: s.callPatterns.ringcentralCallWindow,
    ringcentralWebHosts: s.callPatterns.ringcentralWebHosts.join(', '),
    workStart: s.workHours.start,
    workEnd: s.workHours.end,
    workDays: DAY_NAMES.map((_, i) => s.workHours.days.includes(i)),
    workTimeZone: s.workHours.timeZone,
    offlineAlertMinutes: s.offlineAlertMinutes,
    enforceLaunchAtLogin: s.enforceLaunchAtLogin,
    allowQuit: s.allowQuit,
    allowedExtensionIds: s.allowedExtensionIds.join('\n'),
    trackActivityLevel: s.trackActivityLevel,
    logoffWarningSec: s.logoffWarningSec,
    callExemptionMaxMin: s.callExemptionMaxMin,
    breakReasons: s.breakReasons.join('\n'),
  };
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Number(v) || min));
/** 0 is a valid value (e.g. "calls don't postpone sign-out"). */
const clamp0 = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(Number(v)) ? Number(v) : min));

/** Break reasons: one per line, case kept, no duplicates, at most 12 of up to 40 characters. */
function reasons(text: string): string[] {
  const out: string[] = [];
  for (const r of text.split('\n').map((x) => x.trim().slice(0, 40))) if (r && !out.includes(r)) out.push(r);
  return out.slice(0, 12);
}

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="mx-auto max-w-3xl">
      <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl font-semibold">Settings</h1>
          <p class="text-sm text-slate-500">Company-wide tracking policy, applied to every desktop app</p>
        </div>
        <div class="flex gap-2">
          <button class="btn-secondary" (click)="resetDefaults()">Reset to defaults</button>
          <button class="btn-primary" (click)="save()" [disabled]="saving() || !f">{{ saving() ? 'Saving…' : 'Save' }}</button>
        </div>
      </div>
      @if (msg(); as m) {
        <p class="mb-4 rounded-lg p-3 text-sm" [class]="m.ok ? 'mb-4 rounded-lg p-3 text-sm bg-emerald-50 text-emerald-800' : 'mb-4 rounded-lg p-3 text-sm bg-rose-50 text-rose-700'">{{ m.text }}</p>
      }

      @if (f) {
        <section class="card mb-6 space-y-4">
          <h2 class="font-semibold">What is tracked</h2>
          <label class="flex items-center justify-between">
            <span><span class="block text-sm font-medium">Applications</span><span class="text-sm text-slate-500">App name and window title</span></span>
            <input type="checkbox" class="h-5 w-5" [(ngModel)]="f.trackApps" />
          </label>
          <label class="flex items-center justify-between">
            <span><span class="block text-sm font-medium">Websites</span><span class="text-sm text-slate-500">Needs the browser extension</span></span>
            <input type="checkbox" class="h-5 w-5" [(ngModel)]="f.trackBrowser" />
          </label>
          <label class="flex items-center justify-between">
            <span><span class="block text-sm font-medium">Zoom and RingCentral calls</span><span class="text-sm text-slate-500">Start, end and length only</span></span>
            <input type="checkbox" class="h-5 w-5" [(ngModel)]="f.trackCalls" />
          </label>
          <label class="flex items-center justify-between">
            <span><span class="block text-sm font-medium">Activity level</span><span class="text-sm text-slate-500">Seconds per minute with any keyboard or mouse input (never which keys). Off: not measured at all.</span></span>
            <input type="checkbox" class="h-5 w-5" [(ngModel)]="f.trackActivityLevel" />
          </label>
          <div>
            <label class="label" for="urlMode">Website detail</label>
            <select id="urlMode" class="input" [(ngModel)]="f.urlMode">
              <option value="full">Full address and page title</option>
              <option value="domain">Domain only (e.g. github.com)</option>
            </select>
          </div>
        </section>

        <section class="card mb-6 grid gap-4 md:grid-cols-3">
          <h2 class="font-semibold md:col-span-3">Timing and retention</h2>
          <div>
            <label class="label" for="idle">Idle after (minutes)</label>
            <input id="idle" type="number" min="1" max="60" class="input" [(ngModel)]="f.idleMinutes" aria-describedby="idle-help" />
          </div>
          <div>
            <label class="label" for="sync">Sync every (seconds)</label>
            <input id="sync" type="number" min="15" max="600" class="input" [(ngModel)]="f.syncIntervalSec" />
          </div>
          <div>
            <label class="label" for="keep">Keep records (days)</label>
            <input id="keep" type="number" min="7" max="730" class="input" [(ngModel)]="f.retentionDays" />
          </div>
        </section>

        <section class="card mb-6 grid gap-4 md:grid-cols-3">
          <h2 class="font-semibold md:col-span-3">Automatic sign-out and breaks</h2>
          <p id="idle-help" class="-mt-2 text-sm text-slate-500 md:col-span-3">
            After "Idle after" without keyboard or mouse input, a "Still here?" warning appears on every screen. If nobody answers, the employee is signed out and
            the time since their last input is not counted. Locking the PC, sleep and signing out of Windows sign them out at once.
          </p>
          <div>
            <label class="label" for="warn">Warning length (seconds)</label>
            <input id="warn" type="number" min="15" max="300" class="input" [(ngModel)]="f.logoffWarningSec" />
          </div>
          <div>
            <label class="label" for="cap">Calls postpone sign-out for up to (minutes)</label>
            <input id="cap" type="number" min="0" max="480" class="input" [(ngModel)]="f.callExemptionMaxMin" />
            <p class="mt-1 text-xs text-slate-500">Zoom, RingCentral or the microphone in use. Counted from the last input; 0 = calls don't postpone it.</p>
          </div>
          <div>
            <label class="label" for="reasons">Break reasons</label>
            <textarea id="reasons" class="input h-28" [(ngModel)]="f.breakReasons"></textarea>
            <p class="mt-1 text-xs text-slate-500">One per line, shown when an employee presses Pause.</p>
          </div>
        </section>

        <section class="card mb-6 grid gap-4 md:grid-cols-3">
          <h2 class="font-semibold md:col-span-3">Work hours and alerts</h2>
          <p class="-mt-2 text-sm text-slate-500 md:col-span-3">Alerts are raised only inside these hours: when someone's app goes offline, isn't started 30 minutes after work begins, or someone is signed out for inactivity. Time tracked outside these hours shows as "after hours" in Reports.</p>
          <div>
            <label class="label" for="ws">Work starts</label>
            <input id="ws" type="time" class="input" [(ngModel)]="f.workStart" />
          </div>
          <div>
            <label class="label" for="we">Work ends</label>
            <input id="we" type="time" class="input" [(ngModel)]="f.workEnd" />
          </div>
          <div>
            <label class="label" for="oa">Alert when offline for (minutes)</label>
            <input id="oa" type="number" min="5" max="240" class="input" [(ngModel)]="f.offlineAlertMinutes" />
          </div>
          <div class="md:col-span-2">
            <span class="label">Workdays</span>
            <div class="flex flex-wrap gap-2">
              @for (d of dayNames; track d; let i = $index) {
                <label class="flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                  <input type="checkbox" [(ngModel)]="f.workDays[i]" /> {{ d }}
                </label>
              }
            </div>
          </div>
          <div>
            <label class="label" for="tz">Time zone</label>
            <select id="tz" class="input" [(ngModel)]="f.workTimeZone">
              @for (z of zoneList; track z) {
                <option [value]="z">{{ z }}</option>
              }
            </select>
          </div>
        </section>

        <section class="card mb-6 space-y-4">
          <h2 class="font-semibold">Desktop app policy</h2>
          <label class="flex items-center justify-between gap-4">
            <span><span class="block text-sm font-medium">Start with Windows (required)</span><span class="text-sm text-slate-500">The app opens in the tray at every sign-in; employees can't turn it off.</span></span>
            <input type="checkbox" class="h-5 w-5" [(ngModel)]="f.enforceLaunchAtLogin" />
          </label>
          <label class="flex items-center justify-between gap-4">
            <span><span class="block text-sm font-medium">Allow "Quit" in the tray</span><span class="text-sm text-slate-500">When off, employees can only pause. Quitting is always recorded and alerted.</span></span>
            <input type="checkbox" class="h-5 w-5" [(ngModel)]="f.allowQuit" />
          </label>
          <div>
            <label class="label" for="ext">Allowed browser extension IDs</label>
            <textarea id="ext" class="input h-20 font-mono" placeholder="abcdefghijklmnopabcdefghijklmnop" [(ngModel)]="f.allowedExtensionIds"></textarea>
            <p class="mt-1 text-xs text-slate-500">One per line. Leave empty while testing; add your published extension's ID before rollout so no other extension can send data.</p>
          </div>
        </section>

        <section class="card mb-6 grid gap-4 md:grid-cols-2">
          <h2 class="font-semibold md:col-span-2">Exclusions</h2>
          <div>
            <label class="label" for="exApps">Excluded applications</label>
            <textarea id="exApps" class="input h-28 font-mono" placeholder="keepass.exe" [(ngModel)]="f.excludedApps"></textarea>
            <p class="mt-1 text-xs text-slate-500">One process name per line. Time in these apps is not recorded.</p>
          </div>
          <div>
            <label class="label" for="exSites">Excluded websites</label>
            <textarea id="exSites" class="input h-28 font-mono" placeholder="mybank.com" [(ngModel)]="f.excludedDomains"></textarea>
            <p class="mt-1 text-xs text-slate-500">One domain per line; subdomains are excluded too.</p>
          </div>
        </section>

        <section class="card grid gap-4">
          <h2 class="font-semibold">Call detection patterns</h2>
          <p class="text-sm text-slate-500">Change these if Zoom or RingCentral rename their windows, without shipping a new app version.</p>
          <div><label class="label" for="zp">Zoom processes</label><input id="zp" class="input font-mono" [(ngModel)]="f.zoomProcesses" /></div>
          <div><label class="label" for="zw">Zoom meeting window (regex)</label><input id="zw" class="input font-mono" [(ngModel)]="f.zoomMeetingWindow" /></div>
          <div><label class="label" for="rp">RingCentral processes</label><input id="rp" class="input font-mono" [(ngModel)]="f.ringcentralProcesses" /></div>
          <div><label class="label" for="rw">RingCentral call window (regex)</label><input id="rw" class="input font-mono" [(ngModel)]="f.ringcentralCallWindow" /></div>
          <div><label class="label" for="rh">RingCentral web addresses</label><input id="rh" class="input font-mono" [(ngModel)]="f.ringcentralWebHosts" /></div>
        </section>
      } @else {
        <p class="text-slate-500">Loading…</p>
      }
    </div>
  `,
})
export class SettingsPage {
  private zone = inject(NgZone);
  private auth = inject(AuthService);
  readonly dayNames = DAY_NAMES;
  readonly zoneList = zones();

  f: SettingsForm | null = null;
  saving = signal(false);
  msg = signal<{ ok: boolean; text: string } | null>(null);
  private unsub: () => void;

  constructor() {
    // Load once; later remote changes don't overwrite unsaved edits.
    this.unsub = onSnapshot(doc(db, 'settings', ORG_ID), (s) =>
      this.zone.run(() => {
        if (!this.f) this.f = toForm(mergeSettings((s.data() ?? null) as Partial<OrgSettings> | null));
      }),
    );
  }

  ngOnDestroy(): void {
    this.unsub();
  }

  resetDefaults(): void {
    this.f = toForm(DEFAULT_SETTINGS);
    this.msg.set({ ok: true, text: 'Defaults loaded. Click Save to apply them.' });
  }

  async save(): Promise<void> {
    const f = this.f;
    if (!f) return;
    for (const re of [f.zoomMeetingWindow, f.ringcentralCallWindow]) {
      try {
        new RegExp(re, 'i');
      } catch {
        this.msg.set({ ok: false, text: `Invalid pattern: ${re}` });
        return;
      }
    }
    const settings: OrgSettings = {
      trackApps: f.trackApps,
      trackBrowser: f.trackBrowser,
      trackCalls: f.trackCalls,
      urlMode: f.urlMode,
      idleThresholdSec: clamp(f.idleMinutes, 1, 60) * 60,
      syncIntervalSec: clamp(f.syncIntervalSec, 15, 600),
      retentionDays: clamp(f.retentionDays, 7, 730),
      excludedApps: list(f.excludedApps),
      excludedDomains: list(f.excludedDomains),
      callPatterns: {
        zoomProcesses: list(f.zoomProcesses),
        zoomMeetingWindow: f.zoomMeetingWindow.trim(),
        ringcentralProcesses: list(f.ringcentralProcesses),
        ringcentralCallWindow: f.ringcentralCallWindow.trim(),
        ringcentralWebHosts: list(f.ringcentralWebHosts),
      },
      workHours: {
        start: f.workStart || '09:00',
        end: f.workEnd || '18:00',
        days: f.workDays.map((on, i) => (on ? i : -1)).filter((i) => i >= 0),
        timeZone: f.workTimeZone || 'Asia/Karachi',
      },
      offlineAlertMinutes: clamp(f.offlineAlertMinutes, 5, 240),
      enforceLaunchAtLogin: f.enforceLaunchAtLogin,
      allowQuit: f.allowQuit,
      // Extension IDs are case-sensitive lowercase a-p; keep as typed but trimmed.
      allowedExtensionIds: f.allowedExtensionIds.split(/[\n,]/).map((x) => x.trim()).filter(Boolean),
      trackActivityLevel: f.trackActivityLevel,
      logoffWarningSec: clamp(f.logoffWarningSec, 15, 300),
      callExemptionMaxMin: clamp0(f.callExemptionMaxMin, 0, 480),
      breakReasons: reasons(f.breakReasons),
    };
    if (settings.breakReasons.length === 0) {
      this.msg.set({ ok: false, text: 'Add at least one break reason.' });
      return;
    }
    if (settings.workHours.start >= settings.workHours.end) {
      this.msg.set({ ok: false, text: 'Work must end after it starts.' });
      return;
    }
    this.saving.set(true);
    try {
      // updatedBy is required by the security rules and names you in the audit log.
      await setDoc(doc(db, 'settings', ORG_ID), { ...settings, updatedAt: serverTimestamp(), updatedBy: this.auth.user()?.uid ?? '' });
      this.msg.set({ ok: true, text: 'Saved. Desktop apps pick up the change within seconds.' });
    } catch (err) {
      this.msg.set({ ok: false, text: (err as Error).message });
    } finally {
      this.saving.set(false);
    }
  }
}
