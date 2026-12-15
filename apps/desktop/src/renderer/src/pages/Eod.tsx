import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { addDays, callProviderLabel, formatDuration, localDay } from '@shared';
import {
  cleanEod,
  combineEod,
  EOD_LIMITS,
  emptyEod,
  eodProblem,
  inEditWindow,
  sameEod,
  totalMinutes,
  type EodContent,
  type EodDayList,
  type EodResponse,
} from '../../../common/eod';
import type { DayView } from '../../../preload/api';

/* ---------------------------------- form ---------------------------------- */

/** The editor's state: minutes as typed (a field may be empty while typing). */
interface TaskForm {
  title: string;
  minutes: string;
  notes: string;
}
interface Form {
  tasks: TaskForm[];
  roadblocks: string;
  tomorrowPlan: string;
  notes: string;
}

const blankTask = (): TaskForm => ({ title: '', minutes: '', notes: '' });

function toForm(c: EodContent): Form {
  return {
    tasks: c.tasks.map((t) => ({ title: t.title, minutes: t.minutes ? String(t.minutes) : '', notes: t.notes })),
    roadblocks: c.roadblocks,
    tomorrowPlan: c.tomorrowPlan,
    notes: c.notes,
  };
}

function fromForm(f: Form): EodContent {
  return {
    tasks: f.tasks.map((t) => ({ title: t.title, minutes: Math.max(0, Math.round(Number(t.minutes) || 0)), notes: t.notes })),
    roadblocks: f.roadblocks,
    tomorrowPlan: f.tomorrowPlan,
    notes: f.notes,
  };
}

/* -------------------------------- formatting ------------------------------- */

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function dayDate(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function dayLabel(day: string, today: string): string {
  if (day === today) return 'Today';
  if (day === addDays(today, -1)) return 'Yesterday';
  return dayDate(day).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}

function savedWhen(ms: number, today: string): string {
  if (!ms) return '';
  return localDay(ms) === today ? `today at ${clock(ms)}` : `${dayDate(localDay(ms)).toLocaleDateString([], { day: 'numeric', month: 'short' })} at ${clock(ms)}`;
}

const longDay = (day: string) => dayDate(day).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const minutesText = (min: number) => formatDuration(min * 60);

/* ---------------------------------- page ---------------------------------- */

type Loaded =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | {
      state: 'ready';
      /** The latest saved version (null: none yet). */
      saved: EodResponse | null;
      /** Version the next save is based on (0 = new). */
      baseVersion: number;
      editable: boolean;
    };

/**
 * The end-of-day report window (Client-Session 3): the last 7 days to choose from, the
 * editor (tasks with minutes, roadblocks, plan for tomorrow, notes) and, beside it, the
 * day's activity from the server plus what is still waiting on this computer. Every
 * save is a new version on the server; when another computer saved meanwhile, both
 * versions are shown and the employee merges them. Unsaved text is kept in main's
 * memory (never on disk), so closing this window loses nothing.
 */
export default function Eod() {
  const [today, setToday] = useState(localDay());
  const [day, setDay] = useState(localDay());
  const [signOutPending, setSignOutPending] = useState(false);
  const [list, setList] = useState<EodDayList | null>(null);
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const [form, setForm] = useState<Form>(toForm(emptyEod()));
  /** The day `form` belongs to (it lags behind `day` while another day loads). */
  const [formDay, setFormDay] = useState<string | null>(null);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [conflict, setConflict] = useState<EodResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [justSavedToday, setJustSavedToday] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [view, setView] = useState<DayView | null>(null);
  const [viewLoading, setViewLoading] = useState(false);
  const loadSeq = useRef(0);
  /** Unsaved text not yet handed to main (sent half a second after the last change). */
  const pendingDraft = useRef<{ day: string; content: EodContent | null } | null>(null);
  const flushDraft = useCallback(() => {
    const p = pendingDraft.current;
    pendingDraft.current = null;
    if (p) void window.api.setEodDraft(p.day, p.content);
  }, []);

  useEffect(() => {
    document.title = 'End-of-day report - Activity Monitor Pro';
    void window.api.getEodContext().then((c) => {
      setDay(c.day);
      setSignOutPending(c.signOutPending);
    });
    return window.api.onEodContext((c) => {
      setDay(c.day);
      setSignOutPending(c.signOutPending);
    });
  }, []);

  const refreshList = useCallback(async () => {
    const l = await window.api.listEod();
    setList(l);
    setToday(l.today);
  }, []);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  const loadActivity = useCallback(async (d: string) => {
    setViewLoading(true);
    const v = await window.api.getDay(d);
    setView((cur) => (v.day === d ? v : cur));
    setViewLoading(false);
  }, []);

  // Load the chosen day: the saved report, any unsaved draft, and the day's activity.
  const loadDay = useCallback(
    async (d: string) => {
      flushDraft(); // the day being left keeps its last keystrokes
      const seq = ++loadSeq.current;
      setLoaded({ state: 'loading' });
      setConflict(null);
      setMessage(null);
      setRestoredDraft(false);
      setJustSavedToday(false);
      setView(null);
      void loadActivity(d);
      const [res, draft] = await Promise.all([window.api.loadEod(d), window.api.getEodDraft(d)]);
      if (seq !== loadSeq.current) return;
      if (!res.ok) {
        setLoaded({ state: 'error', message: res.error });
        return;
      }
      setFormDay(d);
      const savedContent = res.eod?.content ?? null;
      const start = savedContent ?? { ...emptyEod(), tasks: [] };
      if (draft && res.editable && !sameEod(draft, start)) {
        setForm(toForm(draft));
        setRestoredDraft(true);
      } else {
        const f = toForm(start);
        if (f.tasks.length === 0 && res.editable) f.tasks.push(blankTask());
        setForm(f);
      }
      setLoaded({ state: 'ready', saved: res.eod, baseVersion: res.eod?.version ?? 0, editable: res.editable });
    },
    [loadActivity, flushDraft],
  );

  useEffect(() => {
    void loadDay(day);
  }, [day, loadDay]);

  const ready = loaded.state === 'ready' ? loaded : null;
  const editable = !!ready?.editable;
  const content = fromForm(form);
  const savedContent = ready?.saved?.content ?? emptyEod();
  const dirty = !!ready && editable && !sameEod(content, savedContent);

  // Keep unsaved text in main's memory (half a second after the last change, and when the window closes).
  useEffect(() => {
    if (!ready || !editable || formDay !== day) return;
    const next = { day, content: dirty ? fromForm(form) : null };
    pendingDraft.current = next;
    const t = setTimeout(() => {
      pendingDraft.current = null;
      void window.api.setEodDraft(next.day, next.content);
    }, 500);
    return () => clearTimeout(t);
  }, [form, formDay, dirty, day, ready, editable]);
  useEffect(() => {
    window.addEventListener('beforeunload', flushDraft);
    return () => window.removeEventListener('beforeunload', flushDraft);
  }, [flushDraft]);

  const update = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const updateTask = (i: number, patch: Partial<TaskForm>) => setForm((f) => ({ ...f, tasks: f.tasks.map((t, j) => (j === i ? { ...t, ...patch } : t)) }));
  const removeTask = (i: number) => setForm((f) => ({ ...f, tasks: f.tasks.filter((_, j) => j !== i) }));
  const addTask = () => setForm((f) => ({ ...f, tasks: [...f.tasks, blankTask()] }));

  const save = async () => {
    if (!ready || saving) return;
    const cleaned = cleanEod(content);
    const problem = eodProblem(cleaned);
    if (problem) {
      setMessage({ kind: 'error', text: problem });
      return;
    }
    setSaving(true);
    setMessage(null);
    const seq = loadSeq.current;
    const res = await window.api.saveEod(day, ready.baseVersion, cleaned);
    setSaving(false);
    if (seq !== loadSeq.current) {
      // Another day was opened meanwhile: only the list changes.
      void refreshList();
      return;
    }
    if (res.ok) {
      setLoaded({ state: 'ready', saved: res.eod, baseVersion: res.eod.version, editable: res.eod.editable && editable });
      setForm(toForm(res.eod.content));
      setConflict(null);
      setRestoredDraft(false);
      setMessage({ kind: 'ok', text: `Saved at ${clock(res.eod.savedAt || Date.now())} (version ${res.eod.version}).` });
      if (day === today) setJustSavedToday(true);
      void refreshList();
      return;
    }
    if (res.kind === 'conflict') {
      setConflict(res.latest);
      setMessage({ kind: 'error', text: res.error });
    } else if (res.kind === 'locked') {
      setLoaded({ ...ready, editable: false });
      setMessage({ kind: 'error', text: res.error });
    } else {
      setMessage({ kind: 'error', text: res.error });
    }
  };

  /** Merge choices after a `version_conflict`: the next save is based on the newer version. */
  const resolve = (choice: 'combine' | 'theirs' | 'mine') => {
    if (!ready || !conflict) return;
    if (choice === 'combine') setForm(toForm(combineEod(content, conflict.content)));
    if (choice === 'theirs') setForm(toForm(conflict.content));
    // The newer version is now the latest saved one: unsaved changes are measured against it.
    setLoaded({ ...ready, saved: conflict, baseVersion: conflict.version });
    setConflict(null);
    setMessage({
      kind: 'info',
      text:
        choice === 'combine'
          ? 'Both versions are combined below. Check the text, then save.'
          : choice === 'theirs'
            ? 'The newer version is now in the editor. Your changes were discarded.'
            : 'Your version is kept. Saving replaces the newer version (it stays in the history).',
    });
  };

  const signOutNow = async () => {
    setSigningOut(true);
    const r = await window.api.signOut();
    // Signed out: main closes this window. Otherwise say what happened.
    if (r.outcome === 'unreachable') setMessage({ kind: 'error', text: r.message });
    setSigningOut(false);
  };

  const olderMax = addDays(today, -7);
  const tracked = view ? view.totals.app + view.totals.browser + view.totals.call : 0;
  const taskMin = totalMinutes(content);

  return (
    <div className="flex h-screen flex-col bg-slate-50">
      <header className="border-b border-slate-200 bg-white px-5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-lg font-semibold text-slate-900">End-of-day report</h1>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Look at an older day
            <input
              type="date"
              className="input w-auto py-1"
              max={olderMax}
              value={day < addDays(today, -6) ? day : ''}
              onChange={(e) => e.target.value && setDay(e.target.value)}
            />
          </label>
        </div>
        <nav aria-label="Days" className="mt-2 flex flex-wrap gap-1.5">
          {(list?.days ?? []).map((d) => (
            <button
              key={d.day}
              className={`rounded-lg border px-3 py-1.5 text-left text-xs ${d.day === day ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
              aria-current={d.day === day ? 'date' : undefined}
              onClick={() => setDay(d.day)}
            >
              <span className="block font-medium">{dayLabel(d.day, list!.today)}</span>
              <span className={d.status === 'missing' ? 'text-amber-700' : d.status === 'saved' ? 'text-emerald-700' : 'text-slate-400'}>
                {d.status === 'saved' ? 'Saved' : d.status === 'missing' ? 'Not written' : '-'}
              </span>
            </button>
          ))}
        </nav>
        {list?.error && <p className="mt-1 text-xs text-amber-700">{list.error}</p>}
      </header>

      {signOutPending && day === today && !justSavedToday && (
        <div role="alert" className="border-b border-amber-200 bg-amber-50 px-5 py-2 text-sm text-amber-900">
          Write and save today's report to sign out. You can also close this window and keep working.
        </div>
      )}
      {justSavedToday && signOutPending && (
        <div role="status" className="flex items-center justify-between gap-3 border-b border-emerald-200 bg-emerald-50 px-5 py-2 text-sm text-emerald-900">
          <span>Today's report is saved. You can sign out now.</span>
          <span className="flex gap-2">
            <button className="btn-secondary py-1" onClick={() => window.close()}>
              Keep working
            </button>
            <button className="btn bg-rose-600 py-1 text-white hover:bg-rose-700" disabled={signingOut} onClick={() => void signOutNow()}>
              {signingOut ? 'Signing out…' : 'Stop and sign out'}
            </button>
          </span>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1 overflow-y-auto p-5" aria-labelledby="eod-day">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="eod-day" className="text-base font-semibold text-slate-900">
              {longDay(day)}
            </h2>
            <p className="text-xs text-slate-500">
              {ready?.saved ? `Version ${ready.saved.version}, saved ${savedWhen(ready.saved.savedAt, today)}` : ready ? 'Not saved yet' : ''}
              {ready && !editable ? ' · Read only' : ''}
            </p>
          </div>

          {loaded.state === 'loading' && <p className="text-sm text-slate-500">Loading…</p>}
          {loaded.state === 'error' && (
            <div className="card space-y-3 border-rose-200 p-4" role="alert">
              <p className="text-sm text-rose-700">{loaded.message}</p>
              <button className="btn-secondary" onClick={() => void loadDay(day)}>
                Try again
              </button>
            </div>
          )}

          {ready && !editable && !inEditWindow(day, today, addDays) && (
            <p className="mb-3 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-600">
              Reports can be written or changed for today and the 6 days before. This day is read only.
            </p>
          )}
          {restoredDraft && (
            <p className="mb-3 flex items-center justify-between gap-2 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-700">
              <span>Your unsaved changes were restored.</span>
              <button
                className="link-button"
                onClick={() => {
                  const f = toForm(savedContent);
                  if (f.tasks.length === 0) f.tasks.push(blankTask());
                  setForm(f);
                  setRestoredDraft(false);
                  void window.api.setEodDraft(day, null);
                }}
              >
                Discard changes
              </button>
            </p>
          )}

          {conflict && ready && <ConflictPanel latest={conflict} onResolve={resolve} />}

          {ready && (
            <form
              className="space-y-5"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <fieldset className="card space-y-3 p-4" disabled={!editable}>
                <legend className="px-1 text-sm font-semibold text-slate-800">Tasks</legend>
                {form.tasks.length === 0 && <p className="text-sm text-slate-500">No tasks.</p>}
                {form.tasks.map((t, i) => (
                  <div key={i} className="grid grid-cols-[1fr_6.5rem_auto] gap-2 border-b border-slate-100 pb-3 last:border-0 last:pb-0">
                    <div>
                      <label className="label" htmlFor={`task-${i}-title`}>
                        Task {i + 1}
                      </label>
                      <input
                        id={`task-${i}-title`}
                        className="input"
                        value={t.title}
                        maxLength={EOD_LIMITS.title}
                        placeholder="What you worked on"
                        onChange={(e) => updateTask(i, { title: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="label" htmlFor={`task-${i}-min`}>
                        Minutes
                      </label>
                      <input
                        id={`task-${i}-min`}
                        className="input"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={EOD_LIMITS.minutes}
                        step={5}
                        value={t.minutes}
                        onChange={(e) => updateTask(i, { minutes: e.target.value })}
                      />
                    </div>
                    <div className="flex items-end">
                      {editable && (
                        <button type="button" className="btn-secondary px-3" aria-label={`Remove task ${i + 1}`} onClick={() => removeTask(i)}>
                          Remove
                        </button>
                      )}
                    </div>
                    <div className="col-span-3">
                      <label className="sr-only" htmlFor={`task-${i}-notes`}>
                        Notes for task {i + 1}
                      </label>
                      <input
                        id={`task-${i}-notes`}
                        className="input"
                        value={t.notes}
                        maxLength={EOD_LIMITS.taskNotes}
                        placeholder="Notes (optional)"
                        onChange={(e) => updateTask(i, { notes: e.target.value })}
                      />
                    </div>
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {editable ? (
                    <button type="button" className="btn-secondary" onClick={addTask} disabled={form.tasks.length >= EOD_LIMITS.tasks}>
                      Add task
                    </button>
                  ) : (
                    <span />
                  )}
                  <p className="text-xs text-slate-500">
                    Tasks total {minutesText(taskMin)}
                    {view ? ` · Tracked on computers ${formatDuration(tracked)}` : ''}
                  </p>
                </div>
              </fieldset>

              <TextField id="roadblocks" label="Roadblocks" hint="Anything that slowed you down or needs help" value={form.roadblocks} disabled={!editable} onChange={(v) => update({ roadblocks: v })} />
              <TextField id="tomorrow" label="Plan for tomorrow" value={form.tomorrowPlan} disabled={!editable} onChange={(v) => update({ tomorrowPlan: v })} />
              <TextField id="notes" label="Notes" value={form.notes} disabled={!editable} onChange={(v) => update({ notes: v })} />

              {editable && (
                <div className="sticky bottom-0 -mx-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/95 px-5 py-3">
                  <p className="text-xs text-slate-500">{dirty ? 'Unsaved changes (kept until you save or the app closes).' : 'No unsaved changes.'}</p>
                  <button type="submit" className="btn-primary" disabled={saving || !!conflict || (!dirty && !!ready.saved)}>
                    {saving ? 'Saving…' : ready.saved ? 'Save new version' : 'Save report'}
                  </button>
                </div>
              )}
            </form>
          )}

          <div aria-live="polite">
            {message && (
              <p className={`mt-3 rounded-lg px-3 py-2 text-sm ${message.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : message.kind === 'error' ? 'bg-rose-50 text-rose-700' : 'bg-brand-50 text-brand-700'}`}>
                {message.text}
              </p>
            )}
          </div>
        </main>

        <aside className="w-[420px] shrink-0 overflow-y-auto border-l border-slate-200 bg-white p-5" aria-label="The day's activity">
          <DayReference view={view} loading={viewLoading} onRefresh={() => void loadActivity(day)} />
        </aside>
      </div>
    </div>
  );
}

function TextField({ id, label, hint, value, disabled, onChange }: { id: string; label: string; hint?: string; value: string; disabled: boolean; onChange: (v: string) => void }) {
  return (
    <div className="card p-4">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="mb-1 text-xs text-slate-500">
          {hint}
        </p>
      )}
      <textarea
        id={id}
        className="input min-h-[4.5rem]"
        rows={3}
        value={value}
        maxLength={EOD_LIMITS.text}
        disabled={disabled}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** Shown on `version_conflict`: the newer version from another computer, and the merge choices. */
function ConflictPanel({ latest, onResolve }: { latest: EodResponse; onResolve: (c: 'combine' | 'theirs' | 'mine') => void }) {
  const c = latest.content;
  return (
    <section className="card mb-4 space-y-3 border-amber-300 bg-amber-50 p-4" aria-labelledby="conflict-title">
      <h3 id="conflict-title" className="text-sm font-semibold text-amber-900">
        Saved meanwhile on another computer: version {latest.version}, {clock(latest.savedAt)}
      </h3>
      <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border border-amber-200 bg-white p-3 text-sm text-slate-700">
        {c.tasks.length === 0 ? (
          <p className="text-slate-500">No tasks.</p>
        ) : (
          <ul className="list-disc space-y-1 pl-5">
            {c.tasks.map((t, i) => (
              <li key={i}>
                <span className="font-medium">{t.title}</span> · {minutesText(t.minutes)}
                {t.notes ? <span className="block text-slate-500">{t.notes}</span> : null}
              </li>
            ))}
          </ul>
        )}
        {c.roadblocks && <ConflictText label="Roadblocks" text={c.roadblocks} />}
        {c.tomorrowPlan && <ConflictText label="Plan for tomorrow" text={c.tomorrowPlan} />}
        {c.notes && <ConflictText label="Notes" text={c.notes} />}
      </div>
      <p className="text-sm text-amber-900">Your text is still in the editor below. Choose how to merge, then save.</p>
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" onClick={() => onResolve('combine')}>
          Combine both
        </button>
        <button className="btn-secondary" onClick={() => onResolve('theirs')}>
          Use the newer version
        </button>
        <button className="btn-secondary" onClick={() => onResolve('mine')}>
          Keep mine
        </button>
      </div>
    </section>
  );
}

function ConflictText({ label, text }: { label: string; text: string }) {
  return (
    <p>
      <span className="font-medium">{label}: </span>
      <span className="whitespace-pre-wrap">{text}</span>
    </p>
  );
}

/* ----------------------------- activity panel ----------------------------- */

const TIMELINE_ROWS = 300;

/** The day's activity beside the editor: totals, apps, websites, calls and the timeline. */
function DayReference({ view, loading, onRefresh }: { view: DayView | null; loading: boolean; onRefresh: () => void }) {
  return (
    <div className="space-y-4 text-sm">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-slate-900">The day's activity</h2>
        <button className="link-button text-xs" onClick={onRefresh} disabled={loading}>
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>
      {!view ? (
        <p className="text-slate-500">{loading ? 'Loading…' : ''}</p>
      ) : (
        <>
          {view.error && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{view.error}</p>}
          {view.pendingRecords > 0 && <p className="text-xs text-slate-500">Includes {view.pendingRecords} records from this computer not uploaded yet.</p>}
          <dl className="grid grid-cols-3 gap-2">
            <Total label="Apps" sec={view.totals.app} />
            <Total label="Websites" sec={view.totals.browser} />
            <Total label="Calls" sec={view.totals.call} />
            <Total label="Idle" sec={view.totals.idle} />
            <Total label="Breaks" sec={view.totals.pause} />
            <div className="rounded-lg bg-slate-50 p-2">
              <dt className="text-xs text-slate-500">First – last</dt>
              <dd className="font-medium text-slate-800">{view.firstStartedAt && view.lastEndedAt ? `${clock(view.firstStartedAt)} – ${clock(view.lastEndedAt)}` : '-'}</dd>
            </div>
          </dl>

          <Section title={`Apps (${view.apps.length})`} open>
            {view.apps.length === 0 ? (
              <Empty />
            ) : (
              <ul className="space-y-1">
                {view.apps.map((a) => (
                  <li key={a.name}>
                    <details>
                      <summary className="flex cursor-pointer justify-between gap-2">
                        <span className="truncate">{a.name}</span>
                        <span className="shrink-0 text-slate-500">{formatDuration(a.sec)}</span>
                      </summary>
                      <ul className="ml-4 mt-1 space-y-0.5 text-xs text-slate-600">
                        {a.titles.map((t, i) => (
                          <li key={i} className="flex justify-between gap-2">
                            <span className="truncate" title={t.title}>
                              {t.title || '(no title)'}
                            </span>
                            <span className="shrink-0">{formatDuration(t.sec)}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={`Websites (${view.sites.length})`} open>
            {view.sites.length === 0 ? (
              <Empty />
            ) : (
              <ul className="space-y-1">
                {view.sites.map((s) => (
                  <li key={s.domain}>
                    <details>
                      <summary className="flex cursor-pointer justify-between gap-2">
                        <span className="truncate">{s.domain}</span>
                        <span className="shrink-0 text-slate-500">{formatDuration(s.sec)}</span>
                      </summary>
                      <ul className="ml-4 mt-1 space-y-0.5 text-xs text-slate-600">
                        {s.pages.length === 0 && <li className="text-slate-400">Pages are not recorded (domain only).</li>}
                        {s.pages.map((p, i) => (
                          <li key={i} className="flex justify-between gap-2">
                            <span className="truncate" title={p.url}>
                              {p.title || p.url}
                            </span>
                            <span className="shrink-0">{formatDuration(p.sec)}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={`Calls (${view.calls.length})`}>
            {view.calls.length === 0 ? (
              <Empty />
            ) : (
              <ul className="space-y-0.5">
                {view.calls.map((c, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span>
                      {clock(c.startedAt)} – {clock(c.endedAt)} · {callProviderLabel(c.provider, c.app)}
                    </span>
                    <span className="shrink-0 text-slate-500">{formatDuration(c.durationSec)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={`Timeline (${view.timeline.length})`}>
            {view.timeline.length === 0 ? (
              <Empty />
            ) : (
              <ol className="space-y-0.5 text-xs">
                {view.timeline.slice(0, TIMELINE_ROWS).map((t, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="shrink-0 tabular-nums text-slate-500">
                      {clock(t.startedAt)}–{clock(t.endedAt)}
                    </span>
                    <span className={`truncate ${t.type === 'idle' || t.type === 'pause' ? 'text-slate-400' : 'text-slate-700'}`} title={t.label}>
                      {t.label}
                    </span>
                  </li>
                ))}
                {view.timeline.length > TIMELINE_ROWS && <li className="text-slate-400">… and {view.timeline.length - TIMELINE_ROWS} more</li>}
              </ol>
            )}
          </Section>
        </>
      )}
    </div>
  );
}

function Total({ label, sec }: { label: string; sec: number }) {
  return (
    <div className="rounded-lg bg-slate-50 p-2">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="font-medium text-slate-800">{formatDuration(sec)}</dd>
    </div>
  );
}

function Section({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="border-t border-slate-100 pt-3">
      <summary className="cursor-pointer font-medium text-slate-800">{title}</summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}

const Empty = () => <p className="text-xs text-slate-400">Nothing recorded.</p>;
