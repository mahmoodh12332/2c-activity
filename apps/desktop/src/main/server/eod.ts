import type { QueueItem } from '@shared';
import type { EodContent, EodResponse, MyDayResponse } from '../../common/contract';
import {
  cleanEod,
  editableDays,
  EOD_LIMITS,
  eodProblem,
  inEditWindow,
  isDay,
  type DayView,
  type EodDayList,
  type EodDayRow,
  type EodLoadResult,
  type EodSaveResult,
} from '../../common/eod';
import type { SessionUser } from '../../common/serverState';
import { mergeQueuedRecords } from '../eodDay';
import { ApiError, type ApiClient } from './apiClient';
import { eodErrorMessage } from './messages';

export interface EodServiceDeps {
  api: Pick<ApiClient, 'getMyDay' | 'listEod' | 'getEod' | 'putEod'>;
  /** The signed-in employee (null when signed out). */
  user: () => SessionUser | null;
  /** The records waiting in the local queue (read only). */
  queueItems: () => readonly QueueItem[];
  today: () => string;
  addDays: (day: string, n: number) => string;
  now?: () => number;
}

/** Outcome of the EOD check at Stop / Sign out. */
export type EodCheck = { result: 'done' } | { result: 'missing'; day: string } | { result: 'unreachable'; message: string } | { result: 'not_signed_in' };

/** Stop / Sign out waits at most this long for `GET /me/eod/{today}`. */
export const SIGN_OUT_CHECK_TIMEOUT_MS = 8_000;
/** After "can't check", "Sign out anyway" is accepted for this long. */
export const FORCE_SIGN_OUT_MS = 2 * 60_000;
const MAX_DRAFTS = 20;

/** The latest EOD a `version_conflict` answer carries in `error.details` (`{ latest }`, or the EOD itself). */
export function conflictLatest(details: unknown): EodResponse | null {
  const looksLikeEod = (v: unknown): v is EodResponse => !!v && typeof v === 'object' && typeof (v as EodResponse).version === 'number' && !!(v as EodResponse).content;
  if (looksLikeEod(details)) return details;
  const inner = details && typeof details === 'object' ? (details as { latest?: unknown; eod?: unknown }) : null;
  if (looksLikeEod(inner?.latest)) return inner.latest;
  if (looksLikeEod(inner?.eod)) return inner.eod;
  return null;
}

/** An EOD from the server with its content cleaned (anything unexpected becomes empty). */
function fromServer(e: EodResponse): EodResponse {
  return { day: e.day, version: Number(e.version) || 0, savedAt: Number(e.savedAt) || 0, editable: e.editable !== false, content: cleanEod(e.content) };
}

/**
 * The employee's end-of-day report in the main process (Client-Session 3), through the
 * Client-Session 1 API client:
 *
 * - the 7-day list (`GET /me/eod?from&to`), one day (`GET /me/eod/{day}`), saving a new
 *   version (`PUT /me/eod/{day}` with `baseVersion`), with the newer version on
 *   `version_conflict` so the employee can merge;
 * - the day's activity beside the editor: `GET /me/days/{day}` plus the queued records;
 * - the check at Stop / Sign out (`GET /me/eod/{today}`);
 * - drafts kept in memory only (they may hold patient data), per user and day, so
 *   closing the window or an automatic sign-out does not lose what was typed.
 */
export class EodService {
  private readonly now: () => number;
  private drafts = new Map<string, EodContent>();
  /** "user|day" of EODs saved from this computer since the app started: the sign-out check needs no call for them. */
  private saved = new Set<string>();
  private unreachableAt: { uid: string; at: number } | null = null;

  constructor(private readonly deps: EodServiceDeps) {
    this.now = deps.now ?? Date.now;
  }

  get today(): string {
    return this.deps.today();
  }

  private editableByClock(day: string): boolean {
    return inEditWindow(day, this.deps.today(), this.deps.addDays);
  }

  /** Today and the 6 days before, newest first, with what the server has for each. */
  async list(): Promise<EodDayList> {
    const today = this.deps.today();
    const days = editableDays(today, this.deps.addDays);
    const local = (status: EodDayRow['status']): EodDayRow[] => days.map((day) => ({ day, status, editable: true }));
    if (!this.deps.user()) return { today, days: local('unknown'), error: 'You are signed out.' };
    try {
      const res = await this.deps.api.listEod(days[days.length - 1], today);
      const byDay = new Map((Array.isArray(res?.days) ? res.days : []).map((d) => [d.day, d]));
      return {
        today,
        days: days.map((day) => {
          const d = byDay.get(day);
          if (!d) return { day, status: 'missing', editable: true };
          return {
            day,
            status: d.status === 'saved' ? 'saved' : 'missing',
            ...(typeof d.version === 'number' ? { version: d.version } : {}),
            ...(typeof d.savedAt === 'number' ? { savedAt: d.savedAt } : {}),
            editable: d.editable !== false,
          };
        }),
      };
    } catch (err) {
      console.warn(`[eod] could not load the list (${err instanceof ApiError ? err.code : String(err)})`);
      return { today, days: local('unknown'), error: eodErrorMessage(err, 'load') };
    }
  }

  /** The latest saved version of a day, or null when there is none (`not_found`). */
  async load(day: string): Promise<EodLoadResult> {
    if (!isDay(day)) return { ok: false, error: 'Not a valid day.' };
    if (!this.deps.user()) return { ok: false, error: 'You are signed out.' };
    try {
      const eod = fromServer(await this.deps.api.getEod(day));
      return { ok: true, day, eod, editable: eod.editable && this.editableByClock(day) };
    } catch (err) {
      if (err instanceof ApiError && err.code === 'not_found') return { ok: true, day, eod: null, editable: this.editableByClock(day) };
      console.warn(`[eod] could not load ${day} (${err instanceof ApiError ? err.code : String(err)})`);
      return { ok: false, error: eodErrorMessage(err, 'load') };
    }
  }

  /** Save a new version. `baseVersion` is the version the employee started from (0 = new). */
  async save(day: string, baseVersion: number, raw: EodContent): Promise<EodSaveResult> {
    const user = this.deps.user();
    if (!user) return { ok: false, kind: 'error', error: 'You are signed out. Sign in again to save the report.' };
    if (!isDay(day)) return { ok: false, kind: 'error', error: 'Not a valid day.' };
    if (!this.editableByClock(day)) return { ok: false, kind: 'locked', error: eodErrorMessage(new ApiError(403, 'eod_locked', ''), 'save') };
    const content = cleanEod(raw);
    const problem = eodProblem(content);
    if (problem) return { ok: false, kind: 'invalid', error: problem };
    const base = Math.max(0, Math.floor(Number(baseVersion) || 0));
    try {
      const eod = fromServer(await this.deps.api.putEod(day, { baseVersion: base, content }));
      this.saved.add(`${user.id}|${day}`);
      this.drafts.delete(`${user.id}|${day}`);
      console.info(`[eod] ${day} saved (version ${eod.version})`);
      return { ok: true, eod };
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'unknown';
      console.warn(`[eod] ${day} not saved (${code})`);
      if (code === 'version_conflict') {
        let latest = conflictLatest(err instanceof ApiError ? err.details : undefined);
        if (!latest) {
          // The answer did not carry it: ask for it.
          const loaded = await this.load(day);
          latest = loaded.ok ? loaded.eod : null;
        }
        if (latest) return { ok: false, kind: 'conflict', latest: fromServer(latest), error: eodErrorMessage(err, 'save') };
        return { ok: false, kind: 'error', error: 'This report was saved meanwhile on another computer, and that version could not be loaded. Try again.' };
      }
      if (code === 'eod_locked') return { ok: false, kind: 'locked', error: eodErrorMessage(err, 'save') };
      if (code === 'validation_failed') return { ok: false, kind: 'invalid', error: eodErrorMessage(err, 'save') };
      return { ok: false, kind: 'error', error: eodErrorMessage(err, 'save') };
    }
  }

  /** The day's activity: the server's figures plus this user's records still waiting in the queue. */
  async day(day: string): Promise<DayView> {
    const user = this.deps.user();
    if (!user || !isDay(day)) return { ...mergeQueuedRecords(day, null, [], ''), error: user ? 'Not a valid day.' : 'You are signed out.' };
    let server: MyDayResponse | null = null;
    let error: string | undefined;
    try {
      server = await this.deps.api.getMyDay(day);
    } catch (err) {
      // A day the server has nothing for may come back as not_found: that is an empty day.
      if (!(err instanceof ApiError && err.code === 'not_found')) {
        console.warn(`[eod] could not load the activity of ${day} (${err instanceof ApiError ? err.code : String(err)})`);
        error = eodErrorMessage(err, 'day');
      }
    }
    const view = mergeQueuedRecords(day, server, [...this.deps.queueItems()], user.id);
    return error ? { ...view, error } : view;
  }

  /**
   * Stop / Sign out: is today's EOD done? `done` also when it was saved from this
   * computer since the app started (no call needed). Anything other than 200 or
   * `not_found` means the server could not tell: the employee may sign out anyway.
   */
  async checkBeforeSignOut(): Promise<EodCheck> {
    const user = this.deps.user();
    if (!user) return { result: 'not_signed_in' };
    const today = this.deps.today();
    if (this.saved.has(`${user.id}|${today}`)) return { result: 'done' };
    try {
      await this.deps.api.getEod(today, { timeoutMs: SIGN_OUT_CHECK_TIMEOUT_MS });
      this.saved.add(`${user.id}|${today}`);
      return { result: 'done' };
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'unknown';
      if (code === 'not_found') {
        console.info(`[eod] today's report is missing; opening the editor before sign-out`);
        return { result: 'missing', day: today };
      }
      console.warn(`[eod] could not check today's report before sign-out (${code}); the employee may sign out anyway`);
      this.unreachableAt = { uid: user.id, at: this.now() };
      return { result: 'unreachable', message: eodErrorMessage(err, 'check') };
    }
  }

  /** "Sign out anyway" is accepted only shortly after the check could not reach the server. */
  mayForceSignOut(): boolean {
    const user = this.deps.user();
    const u = this.unreachableAt;
    return !!user && !!u && u.uid === user.id && this.now() - u.at <= FORCE_SIGN_OUT_MS;
  }

  /** The unsaved text of a day (memory only), or null. */
  draft(day: string): EodContent | null {
    const user = this.deps.user();
    return (user && this.drafts.get(`${user.id}|${day}`)) || null;
  }

  /** Keep (or with null, forget) the unsaved text of a day. */
  setDraft(day: string, content: EodContent | null): void {
    const user = this.deps.user();
    if (!user || !isDay(day)) return;
    const key = `${user.id}|${day}`;
    this.drafts.delete(key);
    if (!content) return;
    this.drafts.set(key, cleanEodDraft(content));
    while (this.drafts.size > MAX_DRAFTS) this.drafts.delete(this.drafts.keys().next().value as string);
  }
}

/** A draft is kept as typed (empty rows and trailing spaces too); only shapes and limits are enforced. */
function cleanEodDraft(c: EodContent): EodContent {
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  const tasks = Array.isArray(c?.tasks) ? c.tasks.slice(0, EOD_LIMITS.tasks) : [];
  return {
    tasks: tasks.map((t) => ({
      title: str(t?.title, EOD_LIMITS.title),
      minutes: Number.isFinite(Number(t?.minutes)) ? Math.min(EOD_LIMITS.minutes, Math.max(0, Math.round(Number(t.minutes)))) : 0,
      notes: str(t?.notes, EOD_LIMITS.taskNotes),
    })),
    roadblocks: str(c?.roadblocks, EOD_LIMITS.text),
    tomorrowPlan: str(c?.tomorrowPlan, EOD_LIMITS.text),
    notes: str(c?.notes, EOD_LIMITS.text),
  };
}
