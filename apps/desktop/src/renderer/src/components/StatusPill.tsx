import type { TrackerState } from '@shared';

const STYLES: Record<TrackerState, [string, string]> = {
  active: ['bg-emerald-100 text-emerald-800', 'Tracking'],
  idle: ['bg-amber-100 text-amber-800', 'Idle'],
  paused: ['bg-slate-200 text-slate-700', 'Paused'],
  stopped: ['bg-rose-100 text-rose-800', 'Not tracking'],
};

export function StatusPill({ state }: { state: TrackerState }) {
  const [cls, label] = STYLES[state];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${state === 'active' ? 'animate-pulse bg-emerald-500' : 'bg-current'}`} />
      {label}
    </span>
  );
}
