/**
 * The end-of-day report in the desktop (Client-Session 3): shapes sent between main and
 * the renderer over IPC, and small pure helpers used by both. Plain JSON only.
 */
import type { EodContent, EodResponse, EodTask, MyDayResponse } from './contract';

export type { EodContent, EodResponse, EodTask } from './contract';

/** The employee can create or edit the EOD of today and the 6 days before (Q24). */
export const EOD_EDIT_DAYS = 7;
/** Field limits in the editor (the server's limits must be at least these). */
export const EOD_LIMITS = { tasks: 50, title: 200, taskNotes: 1000, text: 4000, minutes: 24 * 60 } as const;

/** One row of the day list in the EOD window. */
export interface EodDayRow {
  day: string;
  /** `unknown` when the server could not be asked. */
  status: 'saved' | 'missing' | 'unknown';
  version?: number;
  savedAt?: number;
  editable: boolean;
}

export interface EodDayList {
  today: string;
  days: EodDayRow[];
  /** Set when the server could not be asked (the list then comes from this computer's clock). */
  error?: string;
}

/** `eod:get`: the latest saved version, or null when the day has none yet. */
export type EodLoadResult = { ok: true; day: string; eod: EodResponse | null; editable: boolean } | { ok: false; error: string };

export type EodSaveResult =
  | { ok: true; eod: EodResponse }
  /** Saved meanwhile from another computer: the newer version, to merge. */
  | { ok: false; kind: 'conflict'; latest: EodResponse; error: string }
  /** Outside the 7-day window (or in the future): read-only now. */
  | { ok: false; kind: 'locked'; error: string }
  | { ok: false; kind: 'invalid' | 'error'; error: string };

/** The day's activity beside the editor: the server's day plus records still waiting on this computer. */
export interface DayView extends MyDayResponse {
  /** Records of this day still in the local queue, added to the server's figures. */
  pendingRecords: number;
  /** Set when the server's day could not be loaded (only this computer's records are shown). */
  error?: string;
}

/** What Stop / Sign out found when it checked today's EOD. */
export type SignOutResult =
  /** Signed out (today's EOD was there). */
  | { outcome: 'signed_out' }
  /** Today's EOD is missing: the editor was opened; sign out once it is saved. */
  | { outcome: 'eod_missing'; day: string }
  /** The server could not be asked: say so and let the employee sign out anyway. */
  | { outcome: 'unreachable'; message: string }
  /** Nobody is signed in (nothing to do). */
  | { outcome: 'not_signed_in' };

/** What the EOD window is open for. */
export interface EodWindowContext {
  /** Day to show when the window opens. */
  day: string;
  /** Opened by Stop / Sign out because today's EOD is missing. */
  signOutPending: boolean;
}

export function emptyEod(): EodContent {
  return { tasks: [], roadblocks: '', tomorrowPlan: '', notes: '' };
}

export function emptyTask(): EodTask {
  return { title: '', minutes: 0, notes: '' };
}

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v : '').slice(0, max);

function minutes(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(EOD_LIMITS.minutes, Math.max(0, n)) : 0;
}

/**
 * The content as it is sent: strings trimmed at the end and cut to the limits,
 * minutes whole and between 0 and 24 h, task rows left completely empty dropped.
 * Also used on content from the server or a draft (anything not a string becomes '').
 */
export function cleanEod(raw: Partial<EodContent> | null | undefined): EodContent {
  const tasks = Array.isArray(raw?.tasks) ? raw!.tasks : [];
  return {
    tasks: tasks
      .map((t) => ({ title: text(t?.title, EOD_LIMITS.title).trim(), minutes: minutes(t?.minutes), notes: text(t?.notes, EOD_LIMITS.taskNotes).trimEnd() }))
      .filter((t) => t.title || t.minutes || t.notes)
      .slice(0, EOD_LIMITS.tasks),
    roadblocks: text(raw?.roadblocks, EOD_LIMITS.text).trimEnd(),
    tomorrowPlan: text(raw?.tomorrowPlan, EOD_LIMITS.text).trimEnd(),
    notes: text(raw?.notes, EOD_LIMITS.text).trimEnd(),
  };
}

/** Why this content cannot be saved yet (a plain sentence), or null when it can. Takes cleaned content. */
export function eodProblem(c: EodContent): string | null {
  if (c.tasks.length === 0) return 'Add at least one task you worked on today.';
  const untitled = c.tasks.findIndex((t) => !t.title);
  if (untitled >= 0) return `Task ${untitled + 1} needs a title.`;
  return null;
}

export function totalMinutes(c: EodContent): number {
  return c.tasks.reduce((sum, t) => sum + (Number(t.minutes) || 0), 0);
}

export function sameEod(a: EodContent, b: EodContent): boolean {
  return JSON.stringify(cleanEod(a)) === JSON.stringify(cleanEod(b));
}

function joinText(mine: string, theirs: string): string {
  const a = mine.trim();
  const b = theirs.trim();
  if (!a) return theirs;
  if (!b || a === b) return mine;
  if (a.includes(b)) return mine;
  if (b.includes(a)) return theirs;
  return `${mine.trimEnd()}\n\n${theirs.trim()}`;
}

/**
 * Both versions combined, for a `version_conflict`: every task of either (identical
 * tasks once), and each text field joined when they differ (one empty → the other).
 */
export function combineEod(mine: EodContent, theirs: EodContent): EodContent {
  const a = cleanEod(mine);
  const b = cleanEod(theirs);
  const key = (t: EodTask) => `${t.title}\u0000${t.minutes}\u0000${t.notes}`;
  const seen = new Set(a.tasks.map(key));
  return cleanEod({
    tasks: [...a.tasks, ...b.tasks.filter((t) => !seen.has(key(t)))],
    roadblocks: joinText(a.roadblocks, b.roadblocks),
    tomorrowPlan: joinText(a.tomorrowPlan, b.tomorrowPlan),
    notes: joinText(a.notes, b.notes),
  });
}

/** Days the employee can edit, newest first: today and the 6 days before. */
export function editableDays(today: string, addDays: (day: string, n: number) => string): string[] {
  return Array.from({ length: EOD_EDIT_DAYS }, (_, i) => addDays(today, -i));
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(v: unknown): v is string {
  return typeof v === 'string' && DAY_RE.test(v);
}

/** Inside the 7-day window by this computer's clock ("YYYY-MM-DD" strings compare as dates). */
export function inEditWindow(day: string, today: string, addDays: (day: string, n: number) => string): boolean {
  return isDay(day) && day <= today && day >= addDays(today, -(EOD_EDIT_DAYS - 1));
}
