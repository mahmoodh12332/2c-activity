import { collection, limit, orderBy, query, where, type Timestamp } from 'firebase/firestore';
import { ORG_ID, type ActivityType, type AlertType, type LogCollection, type UserProfile, type UserStatus } from '@shared';
export { mergeSettings } from '@shared';
import { db } from './firebase';

export type UserRow = UserProfile & { id: string };

export interface SummaryRow {
  id: string;
  userId: string;
  orgId: string;
  day: string;
  totals?: { app?: number; browser?: number; call?: number; idle?: number; pause?: number };
  apps?: Record<string, number>;
  domains?: Record<string, number>;
}

export interface LogRow {
  id: string;
  userId: string;
  day: string;
  startedAt: Timestamp;
  endedAt: Timestamp;
  durationSec: number;
  type?: ActivityType;
  label?: string;
  appName?: string;
  exePath?: string;
  windowTitle?: string;
  browser?: string;
  url?: string;
  domain?: string;
  pageTitle?: string;
  provider?: string;
  detectedBy?: string;
  title?: string;
  /** IANA zone of the employee's PC when recorded. */
  tz?: string;
  /** application_logs: every window title in the session, longest first. */
  titles?: { title: string; sec: number }[];
  /** browser_logs: pages visited on the site in the session, longest first. */
  pages?: { url: string; title: string; sec: number }[];
  /** browser_logs: where the address came from. */
  source?: 'extension' | 'address_bar' | 'window_title';
  /** app_events */
  detail?: string;
  /** activities (Session 4): seconds with keyboard/mouse input, and per minute. */
  activeSec?: number;
  activeMinutes?: number[];
  /** calls detected by microphone: the program using it. */
  app?: string;
  /** app_events (Session 5): the computer the event happened on. */
  deviceId?: string;
  deviceName?: string;
  /** pause activities (Session 5): the break reason. */
  reason?: string;
}

export interface AlertRow {
  id: string;
  type: AlertType;
  userId: string;
  day: string;
  message: string;
  createdAt?: Timestamp;
  resolved: boolean;
  resolvedAt?: Timestamp | null;
  resolvedBy?: string | null;
}

export interface AuditRow {
  id: string;
  action: string;
  actorUid: string;
  actorEmail?: string;
  targetUid?: string;
  targetEmail?: string;
  details?: Record<string, unknown>;
  day: string;
  createdAt?: Timestamp;
}

export const openAlertsQuery = () => query(collection(db, 'alerts'), where('resolved', '==', false), orderBy('createdAt', 'desc'), limit(200));
export const recentAlertsQuery = () => query(collection(db, 'alerts'), orderBy('createdAt', 'desc'), limit(300));
export const auditQuery = () => query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(300));

export const usersQuery = () => query(collection(db, 'users'), orderBy('displayName'));

export const orgSummariesQuery = (from: string, to: string) =>
  query(collection(db, 'daily_summaries'), where('orgId', '==', ORG_ID), where('day', '>=', from), where('day', '<=', to), orderBy('day'));

export const userSummariesQuery = (uid: string, from: string, to: string) =>
  query(collection(db, 'daily_summaries'), where('userId', '==', uid), where('day', '>=', from), where('day', '<=', to), orderBy('day'));

/** Activity records for a date range: everyone, or one person (admins only). */
export const rangeActivitiesQuery = (from: string, to: string, uid?: string) =>
  uid
    ? query(collection(db, 'activities'), where('userId', '==', uid), where('day', '>=', from), where('day', '<=', to))
    : query(collection(db, 'activities'), where('day', '>=', from), where('day', '<=', to));

/** One person's records of a kind (e.g. browser_logs) for a date range. */
export const userRangeLogsQuery = (col: LogCollection, uid: string, from: string, to: string) =>
  query(collection(db, col), where('userId', '==', uid), where('day', '>=', from), where('day', '<=', to));

/** App events for a date range (Sessions tab): everyone, or one person. */
export const rangeEventsQuery = (from: string, to: string, uid?: string) =>
  uid
    ? query(collection(db, 'app_events'), where('userId', '==', uid), where('day', '>=', from), where('day', '<=', to))
    : query(collection(db, 'app_events'), where('day', '>=', from), where('day', '<=', to));

/** Everyone's activity records for one day (admins only). */
export const orgDayActivitiesQuery = (day: string) => query(collection(db, 'activities'), where('day', '==', day));

export const userLogsQuery = (col: LogCollection, uid: string, day: string) =>
  query(collection(db, col), where('userId', '==', uid), where('day', '==', day), orderBy('startedAt'));

/** Active time = app + browser focus time (calls run alongside it). */
export const activeSec = (t?: SummaryRow['totals']) => (t?.app ?? 0) + (t?.browser ?? 0);

/** A user whose heartbeat is older than 10 minutes is shown as offline. */
export function effectiveStatus(u: UserProfile): UserStatus {
  const seen = u.lastSeenAt?.toMillis?.() ?? 0;
  if (Date.now() - seen > 10 * 60 * 1000) return 'offline';
  return u.status ?? 'offline';
}


export function hours(sec: number): number {
  return Math.round((sec / 3600) * 100) / 100;
}

export const TYPE_COLORS: Record<ActivityType, string> = {
  app: '#3b6fe0',
  browser: '#38bdf8',
  call: '#8b5cf6',
  idle: '#fcd34d',
  pause: '#cbd5e1',
};
