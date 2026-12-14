import type { AppEventType, IdleWarning, LiveStatus, SessionEndReason } from '@shared';
import type { ActionResult, OrgInfo, ServerState, SessionEventRow, SessionUser } from '../common/serverState';
import type { DayView, EodContent, EodDayList, EodLoadResult, EodSaveResult, EodWindowContext, SignOutResult } from '../common/eod';

export type { ActionResult, OrgInfo, ServerState, SessionEventRow, SessionUser };
export type { DayView, EodContent, EodDayList, EodLoadResult, EodSaveResult, EodWindowContext, SignOutResult };

export type UpdateState = { status: 'idle' | 'checking' | 'downloading' | 'ready' | 'error'; version?: string; error?: string };

export interface DesktopApi {
  getStatus(): Promise<LiveStatus>;
  onStatus(cb: (s: LiveStatus) => void): () => void;
  startTracking(): Promise<LiveStatus>;
  stopTracking(): Promise<LiveStatus>;
  signOut(): Promise<SignOutResult>;
  signOutAnyway(): Promise<SignOutResult>;
  onSessionEnded(cb: (reason: SessionEndReason) => void): () => void;
  getLastLogoff(): Promise<{ reason: SessionEndReason; at: number; idleMinutes: number } | null>;
  clearLogoffNotice(): Promise<void>;
  recordEvent(type: AppEventType, detail: string): Promise<void>;
  pause(reason: string): Promise<void>;
  resume(): Promise<void>;
  getWarning(): Promise<IdleWarning | null>;
  onWarning(cb: (w: IdleWarning | null) => void): () => void;
  stillHere(): Promise<void>;
  getAppInfo(): Promise<{ version: string; platform: string; deviceId: string; deviceName: string }>;
  openLogs(): Promise<string>;
  getUpdate(): Promise<UpdateState>;
  onUpdateState(cb: (s: UpdateState) => void): () => void;
  installUpdate(): Promise<void>;
  setGate(state: 'loading' | 'signed_out' | 'consent' | 'signed_in'): void;
  signInHere(): Promise<void>;
  getServerState(): Promise<ServerState>;
  onServerState(cb: (s: ServerState) => void): () => void;
  saveClientKey(key: string, baseUrl: string): Promise<ActionResult>;
  changeClientKey(): Promise<void>;
  retryServer(): Promise<void>;
  login(username: string, password: string): Promise<ActionResult>;
  acceptConsent(): Promise<ActionResult>;
  getSessionsToday(): Promise<SessionEventRow[]>;
  openEod(day?: string, forSignOut?: boolean): Promise<void>;
  getEodContext(): Promise<EodWindowContext>;
  onEodContext(cb: (c: EodWindowContext) => void): () => void;
  listEod(): Promise<EodDayList>;
  loadEod(day: string): Promise<EodLoadResult>;
  getDay(day: string): Promise<DayView>;
  saveEod(day: string, baseVersion: number, content: EodContent): Promise<EodSaveResult>;
  onEodSaved(cb: (day: string) => void): () => void;
  getEodDraft(day: string): Promise<EodContent | null>;
  setEodDraft(day: string, content: EodContent | null): Promise<void>;
}

declare global {
  interface Window {
    api: DesktopApi;
  }
}
