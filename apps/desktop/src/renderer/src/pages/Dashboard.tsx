import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, orderBy, query, where, type Timestamp } from 'firebase/firestore';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { db } from '@shared/firebase';
import {
  addDays,
  formatClock,
  formatDuration,
  localDay,
  sumTotals,
  type ActivityType,
  type DailySummary,
  type LiveStatus,
} from '@shared';
import { useAuth } from '../auth';

interface ActivityDoc {
  id: string;
  type: ActivityType;
  label: string;
  startedAt: Timestamp;
  endedAt: Timestamp;
  durationSec: number;
}

const TYPE_COLORS: Record<ActivityType, string> = {
  app: 'bg-brand-500',
  browser: 'bg-sky-400',
  call: 'bg-violet-500',
  idle: 'bg-amber-300',
  pause: 'bg-slate-300',
};
const TYPE_LABELS: Record<ActivityType, string> = {
  app: 'Apps',
  browser: 'Browser',
  call: 'Calls',
  idle: 'Idle',
  pause: 'Paused',
};

function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export default function Dashboard({ status }: { status: LiveStatus | null }) {
  const { user } = useAuth();
  const uid = user!.uid;
  const today = localDay();
  const now = useNow();
  const [activities, setActivities] = useState<ActivityDoc[]>([]);
  const [week, setWeek] = useState<DailySummary[]>([]);

  // Today's records, straight from activities (works even before summaries are computed).
  useEffect(() => {
    const q = query(collection(db, 'activities'), where('userId', '==', uid), where('day', '==', today), orderBy('startedAt'));
    return onSnapshot(
      q,
      (snap) => setActivities(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityDoc, 'id'>) }))),
      (err) => console.error('activities query failed', err),
    );
  }, [uid, today]);

  // Last 7 days from the daily_summaries written by Cloud Functions.
  useEffect(() => {
    const q = query(
      collection(db, 'daily_summaries'),
      where('userId', '==', uid),
      where('day', '>=', addDays(today, -6)),
      orderBy('day'),
    );
    return onSnapshot(
      q,
      (snap) => setWeek(snap.docs.map((d) => d.data() as DailySummary)),
      (err) => console.error('summaries query failed', err),
    );
  }, [uid, today]);

  const totals = useMemo(() => {
    const t: Record<ActivityType, number> = { app: 0, browser: 0, call: 0, idle: 0, pause: 0 };
    for (const a of activities) t[a.type] += a.durationSec;
    return t;
  }, [activities]);

  const top = useMemo(() => {
    const apps = new Map<string, number>();
    const sites = new Map<string, number>();
    for (const a of activities) {
      if (a.type === 'app') apps.set(a.label, (apps.get(a.label) ?? 0) + a.durationSec);
      if (a.type === 'browser') {
        const site = a.label.split(' - ').slice(1).join(' - ') || a.label;
        sites.set(site, (sites.get(site) ?? 0) + a.durationSec);
      }
    }
    const sort = (m: Map<string, number>) => [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 8);
    return { apps: sort(apps), sites: sort(sites) };
  }, [activities]);

  const weekData = useMemo(() => {
    const byDay = new Map(week.map((s) => [s.day, s]));
    return Array.from({ length: 7 }, (_, i) => {
      const day = addDays(today, i - 6);
      const s = byDay.get(day);
      const worked = day === today ? totals.app + totals.browser : sumTotals(s?.totals);
      return {
        day: new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' }),
        hours: Math.round((worked / 3600) * 10) / 10,
      };
    });
  }, [week, today, totals]);

  const currentSec = status?.currentSince ? (now - status.currentSince) / 1000 : 0;
  const worked = totals.app + totals.browser + (status?.state === 'active' ? currentSec : 0);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <LiveCard status={status} now={now} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Active time today" value={formatDuration(worked)} />
        <Stat label="In calls" value={formatDuration(totals.call)} />
        <Stat label="Idle" value={formatDuration(totals.idle)} />
        <Stat label="Paused" value={formatDuration(totals.pause)} />
      </div>

      <div className="card">
        <h2 className="mb-3 font-semibold">Today's timeline</h2>
        <Timeline activities={activities} />
        <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-600">
          {(Object.keys(TYPE_COLORS) as ActivityType[]).map((t) => (
            <span key={t} className="flex items-center gap-1.5">
              <span className={`h-2.5 w-2.5 rounded-sm ${TYPE_COLORS[t]}`} /> {TYPE_LABELS[t]}
            </span>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <TopList title="Top applications" rows={top.apps} empty="No application time yet today." />
        <TopList title="Top websites" rows={top.sites} empty="No browser time yet. Is the browser extension installed?" />
      </div>

      <div className="card">
        <h2 className="mb-3 font-semibold">Last 7 days (hours active)</h2>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={weekData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={12} />
              <YAxis tickLine={false} axisLine={false} fontSize={12} width={30} />
              <Tooltip formatter={(v: number) => [`${v} h`, 'Active']} />
              <Bar dataKey="hours" fill="#3b6fe0" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

function LiveCard({ status, now }: { status: LiveStatus | null; now: number }) {
  const [menu, setMenu] = useState(false);
  if (!status) return null;
  const since = status.currentSince ? formatClock((now - status.currentSince) / 1000) : '00:00:00';
  const headline = {
    active: status.current ?? 'Waiting for activity…',
    idle: 'You are idle',
    paused: status.pausedUntil ? `Paused until ${new Date(status.pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Tracking is paused',
    stopped: 'Tracking is not running',
  }[status.state];

  return (
    <div className="card flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Right now</p>
        <p className="truncate text-lg font-semibold">{headline}</p>
        <p className="text-sm text-slate-500">
          {status.state === 'active' || status.state === 'idle' ? `for ${since}` : ''}
          {status.activeCalls.length > 0 && (
            <span className="ml-2 rounded bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800">
              In {status.activeCalls.map((c) => (c.provider === 'zoom' ? 'Zoom' : 'RingCentral')).join(' + ')} call
            </span>
          )}
        </p>
      </div>
      <div className="flex items-center gap-4">
        <div className="text-right text-xs text-slate-500">
          <p>{status.queueSize > 0 ? `${status.queueSize} records waiting to sync` : 'All records synced'}</p>
          <p>{status.lastSyncError ? <span className="text-rose-600">Sync issue: {status.lastSyncError}</span> : status.lastSyncAt ? `Last sync ${new Date(status.lastSyncAt).toLocaleTimeString()}` : ''}</p>
        </div>
        {status.state === 'paused' ? (
          <button className="btn-primary" onClick={() => void window.api.resume()}>
            Resume tracking
          </button>
        ) : (
          <div className="relative">
            <button className="btn-secondary" disabled={status.state === 'stopped'} onClick={() => setMenu((m) => !m)}>
              Pause tracking ▾
            </button>
            {menu && (
              <div className="absolute right-0 z-10 mt-1 w-44 overflow-hidden rounded-lg border border-slate-200 bg-white text-sm shadow-lg">
                {[
                  [15, 'For 15 minutes'],
                  [30, 'For 30 minutes'],
                  [60, 'For 1 hour'],
                  [null, 'Until I resume'],
                ].map(([m, label]) => (
                  <button
                    key={String(label)}
                    className="block w-full px-3 py-2 text-left hover:bg-slate-50"
                    onClick={() => {
                      setMenu(false);
                      void window.api.pause(m as number | null);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
    </div>
  );
}

function TopList({ title, rows, empty }: { title: string; rows: [string, number][]; empty: string }) {
  const max = rows[0]?.[1] ?? 1;
  return (
    <div className="card">
      <h2 className="mb-3 font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">{empty}</p>
      ) : (
        <ul className="space-y-2.5">
          {rows.map(([name, sec]) => (
            <li key={name}>
              <div className="flex justify-between text-sm">
                <span className="truncate pr-3">{name}</span>
                <span className="text-slate-500">{formatDuration(sec)}</span>
              </div>
              <div className="mt-1 h-1.5 rounded bg-slate-100">
                <div className="h-1.5 rounded bg-brand-500" style={{ width: `${(sec / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Timeline({ activities }: { activities: ActivityDoc[] }) {
  if (activities.length === 0) return <p className="text-sm text-slate-500">Nothing recorded yet today.</p>;
  const start = Math.min(...activities.map((a) => a.startedAt.toMillis()));
  const end = Math.max(Date.now(), ...activities.map((a) => a.endedAt.toMillis()));
  const span = Math.max(end - start, 60_000);
  const fmt = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  // Calls overlap focus time, so draw them on their own lane.
  const lanes: [string, ActivityDoc[]][] = [
    ['Work', activities.filter((a) => a.type !== 'call')],
    ['Calls', activities.filter((a) => a.type === 'call')],
  ];
  return (
    <div className="space-y-1.5">
      {lanes.map(([name, rows]) => (
        <div key={name} className="flex items-center gap-3">
          <span className="w-10 text-xs text-slate-500">{name}</span>
          <div className="relative h-6 flex-1 overflow-hidden rounded bg-slate-100">
            {rows.map((a) => (
              <div
                key={a.id}
                title={`${a.label} · ${fmt(a.startedAt.toMillis())}–${fmt(a.endedAt.toMillis())} · ${formatDuration(a.durationSec)}`}
                className={`absolute top-0 h-full ${TYPE_COLORS[a.type]}`}
                style={{
                  left: `${((a.startedAt.toMillis() - start) / span) * 100}%`,
                  width: `${Math.max(((a.endedAt.toMillis() - a.startedAt.toMillis()) / span) * 100, 0.2)}%`,
                }}
              />
            ))}
          </div>
        </div>
      ))}
      <div className="flex justify-between pl-[52px] text-xs text-slate-500">
        <span>{fmt(start)}</span>
        <span>{fmt(end)}</span>
      </div>
    </div>
  );
}
