import { contextBridge, ipcRenderer } from 'electron';
import type { AppEventType, IdleWarning, LiveStatus, OrgSettings, QueueItem, SessionEndReason } from '@shared';

type UpdateState = { status: 'idle' | 'checking' | 'downloading' | 'ready' | 'error'; version?: string; error?: string };

/** The only surface the React app can use to talk to the main process. */
const api = {
  getStatus: (): Promise<LiveStatus> => ipcRenderer.invoke('status:get'),
  onStatus: (cb: (s: LiveStatus) => void): (() => void) => {
    const listener = (_e: unknown, s: LiveStatus) => cb(s);
    ipcRenderer.on('status', listener);
    return () => ipcRenderer.removeListener('status', listener);
  },
  startTracking: (uid: string, settings: OrgSettings): Promise<LiveStatus> =>
    ipcRenderer.invoke('tracking:start', uid, settings),
  /** Stop quietly (the Firebase session ended). */
  stopTracking: (): Promise<LiveStatus> => ipcRenderer.invoke('tracking:stop'),
  /** End the tracker session: Stop / Sign out, or a remote end / revoked device. Main answers with "session:ended". */
  endSession: (reason: Extract<SessionEndReason, 'signed_out' | 'remote' | 'device_revoked'>): Promise<LiveStatus> => ipcRenderer.invoke('session:end', reason),
  /** Main ended the session (any reason): upload, mark offline, sign out. */
  onSessionEnded: (cb: (reason: SessionEndReason) => void): (() => void) => {
    const listener = (_e: unknown, reason: SessionEndReason) => cb(reason);
    ipcRenderer.on('session:ended', listener);
    return () => ipcRenderer.removeListener('session:ended', listener);
  },
  /** The last automatic or remote sign-out, for the notice on the sign-in window. */
  getLastLogoff: (): Promise<{ reason: SessionEndReason; at: number; idleMinutes: number } | null> => ipcRenderer.invoke('session:lastLogoff'),
  clearLogoffNotice: (): Promise<void> => ipcRenderer.invoke('session:clearNotice'),
  recordEvent: (type: AppEventType, detail: string): Promise<void> => ipcRenderer.invoke('event:record', type, detail),
  updateSettings: (settings: OrgSettings): Promise<void> => ipcRenderer.invoke('settings:update', settings),
  /** Pause with a break reason, until resumed. */
  pause: (reason: string): Promise<void> => ipcRenderer.invoke('tracking:pause', reason),
  resume: (): Promise<void> => ipcRenderer.invoke('tracking:resume'),

  /** The "Still here?" warning (warning windows and the timer window). */
  getWarning: (): Promise<IdleWarning | null> => ipcRenderer.invoke('warning:get'),
  onWarning: (cb: (w: IdleWarning | null) => void): (() => void) => {
    const listener = (_e: unknown, w: IdleWarning | null) => cb(w);
    ipcRenderer.on('warning:state', listener);
    return () => ipcRenderer.removeListener('warning:state', listener);
  },
  stillHere: (): Promise<void> => ipcRenderer.invoke('warning:stillHere'),

  queueTake: (uid: string, max: number): Promise<QueueItem[]> => ipcRenderer.invoke('queue:take', uid, max),
  queueAck: (ids: string[]): Promise<void> => ipcRenderer.invoke('queue:ack', ids),
  queueRelease: (ids: string[]): Promise<void> => ipcRenderer.invoke('queue:release', ids),
  onQueueReady: (cb: () => void): (() => void) => {
    const listener = () => cb();
    ipcRenderer.on('queue:ready', listener);
    return () => ipcRenderer.removeListener('queue:ready', listener);
  },
  reportSync: (ok: boolean, error: string | null): Promise<void> => ipcRenderer.invoke('sync:report', ok, error),

  getAppInfo: (): Promise<{ version: string; platform: string; deviceId: string; deviceName: string }> => ipcRenderer.invoke('app:info'),
  openLogs: (): Promise<string> => ipcRenderer.invoke('app:openLogs'),

  getUpdate: (): Promise<UpdateState> => ipcRenderer.invoke('update:get'),
  onUpdateState: (cb: (s: UpdateState) => void): (() => void) => {
    const listener = (_e: unknown, s: UpdateState) => cb(s);
    ipcRenderer.on('update:state', listener);
    return () => ipcRenderer.removeListener('update:state', listener);
  },
  installUpdate: (): Promise<void> => ipcRenderer.invoke('update:install'),

  /** Tell main what is on screen; while signed out or on consent the sign-in window stays on top. */
  setGate: (state: 'loading' | 'signed_out' | 'consent' | 'signed_in'): void => ipcRenderer.send('gate:state', state),
  /** From a reminder window: bring the sign-in window to this monitor. */
  signInHere: (): Promise<void> => ipcRenderer.invoke('gate:signInHere'),

  /** Main asks the renderer to upload queued records and mark the user offline before quitting. */
  onFlush: (cb: (reason: 'quit' | 'update') => Promise<void>): (() => void) => {
    const listener = (_e: unknown, reason: 'quit' | 'update') => {
      void cb(reason).finally(() => ipcRenderer.send('app:flushed'));
    };
    ipcRenderer.on('app:flush', listener);
    return () => ipcRenderer.removeListener('app:flush', listener);
  },
};

export type DesktopApi = typeof api;

contextBridge.exposeInMainWorld('api', api);
