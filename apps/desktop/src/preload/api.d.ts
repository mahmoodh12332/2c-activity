import type { AppEventType, LiveStatus, OrgSettings, QueueItem } from '@shared';

export type UpdateState = { status: 'idle' | 'checking' | 'downloading' | 'ready' | 'error'; version?: string; error?: string };

export interface DesktopApi {
  getStatus(): Promise<LiveStatus>;
  onStatus(cb: (s: LiveStatus) => void): () => void;
  startTracking(uid: string, settings: OrgSettings): Promise<LiveStatus>;
  stopTracking(reason?: 'signed_out'): Promise<LiveStatus>;
  recordEvent(type: AppEventType, detail: string): Promise<void>;
  updateSettings(settings: OrgSettings): Promise<void>;
  pause(minutes: number | null): Promise<void>;
  resume(): Promise<void>;
  queueTake(uid: string, max: number): Promise<QueueItem[]>;
  queueAck(ids: string[]): Promise<void>;
  queueRelease(ids: string[]): Promise<void>;
  onQueueReady(cb: () => void): () => void;
  reportSync(ok: boolean, error: string | null): Promise<void>;
  getAppInfo(): Promise<{ version: string; platform: string }>;
  getLaunchAtLogin(): Promise<boolean>;
  setLaunchAtLogin(enabled: boolean): Promise<boolean>;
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
