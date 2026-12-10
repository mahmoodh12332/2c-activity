import type { AppEventType, IdleWarning, LiveStatus, OrgSettings, QueueItem, SessionEndReason } from '@shared';

export type UpdateState = { status: 'idle' | 'checking' | 'downloading' | 'ready' | 'error'; version?: string; error?: string };

export interface DesktopApi {
  getStatus(): Promise<LiveStatus>;
  onStatus(cb: (s: LiveStatus) => void): () => void;
  startTracking(uid: string, settings: OrgSettings): Promise<LiveStatus>;
  stopTracking(): Promise<LiveStatus>;
  endSession(reason: Extract<SessionEndReason, 'signed_out' | 'remote' | 'device_revoked'>): Promise<LiveStatus>;
  onSessionEnded(cb: (reason: SessionEndReason) => void): () => void;
  getLastLogoff(): Promise<{ reason: SessionEndReason; at: number; idleMinutes: number } | null>;
  clearLogoffNotice(): Promise<void>;
  recordEvent(type: AppEventType, detail: string): Promise<void>;
  updateSettings(settings: OrgSettings): Promise<void>;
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
  onFlush(cb: (reason: 'quit' | 'update') => Promise<void>): () => void;
}

declare global {
  interface Window {
    api: DesktopApi;
  }
}
