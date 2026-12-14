import type { AppEventType, IdleWarning, LiveStatus, QueueItem, SessionEndReason } from '@shared';
import type { ActionResult, OrgInfo, ServerState, SessionEventRow, SessionUser } from '../common/serverState';

export type { ActionResult, OrgInfo, ServerState, SessionEventRow, SessionUser };

export type UpdateState = { status: 'idle' | 'checking' | 'downloading' | 'ready' | 'error'; version?: string; error?: string };

export interface DesktopApi {
  getStatus(): Promise<LiveStatus>;
  onStatus(cb: (s: LiveStatus) => void): () => void;
  startTracking(): Promise<LiveStatus>;
  stopTracking(): Promise<LiveStatus>;
  endSession(reason: Extract<SessionEndReason, 'signed_out' | 'remote' | 'device_revoked'>): Promise<LiveStatus>;
  onSessionEnded(cb: (reason: SessionEndReason) => void): () => void;
  getLastLogoff(): Promise<{ reason: SessionEndReason; at: number; idleMinutes: number } | null>;
  clearLogoffNotice(): Promise<void>;
  recordEvent(type: AppEventType, detail: string): Promise<void>;
  pause(reason: string): Promise<void>;
  resume(): Promise<void>;
  getWarning(): Promise<IdleWarning | null>;
  onWarning(cb: (w: IdleWarning | null) => void): () => void;
  stillHere(): Promise<void>;
  queueTake(uid: string, max: number): Promise<QueueItem[]>;
  queueAck(ids: string[]): Promise<void>;
  queueRelease(ids: string[]): Promise<void>;
  onQueueReady(cb: () => void): () => void;
  reportSync(ok: boolean, error: string | null): Promise<void>;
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
}

declare global {
  interface Window {
    api: DesktopApi;
  }
}
