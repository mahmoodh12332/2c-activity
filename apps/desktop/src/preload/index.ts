import { contextBridge, ipcRenderer } from 'electron';
import type { AppEventType, IdleWarning, LiveStatus, SessionEndReason } from '@shared';
import type { ActionResult, ServerState, SessionEventRow } from '../common/serverState';
import type { DayView, EodContent, EodDayList, EodLoadResult, EodSaveResult, EodWindowContext, SignOutResult } from '../common/eod';

type UpdateState = { status: 'idle' | 'checking' | 'downloading' | 'ready' | 'error'; version?: string; error?: string };

/** The only surface the React app can use to talk to the main process. */
const api = {
  getStatus: (): Promise<LiveStatus> => ipcRenderer.invoke('status:get'),
  onStatus: (cb: (s: LiveStatus) => void): (() => void) => {
    const listener = (_e: unknown, s: LiveStatus) => cb(s);
    ipcRenderer.on('status', listener);
    return () => ipcRenderer.removeListener('status', listener);
  },
  /** Start tracking for the signed-in employee (main checks sign-in and consent). */
  startTracking: (): Promise<LiveStatus> => ipcRenderer.invoke('tracking:start'),
  /** Stop quietly (no longer signed in, without a sign-out). */
  stopTracking: (): Promise<LiveStatus> => ipcRenderer.invoke('tracking:stop'),
  /** Stop / Sign out: main checks today's EOD first (missing → the editor opens; server unreachable → ask). */
  signOut: (): Promise<SignOutResult> => ipcRenderer.invoke('session:signOut'),
  /** Sign out although today's EOD could not be checked (accepted only right after an "unreachable" answer). */
  signOutAnyway: (): Promise<SignOutResult> => ipcRenderer.invoke('session:signOutAnyway'),
  /** Main ended the session (any reason); main uploads, marks the user offline and signs out of the server. */
  onSessionEnded: (cb: (reason: SessionEndReason) => void): (() => void) => {
    const listener = (_e: unknown, reason: SessionEndReason) => cb(reason);
    ipcRenderer.on('session:ended', listener);
    return () => ipcRenderer.removeListener('session:ended', listener);
  },
  /** The last automatic or remote sign-out, for the notice on the sign-in window. */
  getLastLogoff: (): Promise<{ reason: SessionEndReason; at: number; idleMinutes: number } | null> => ipcRenderer.invoke('session:lastLogoff'),
  clearLogoffNotice: (): Promise<void> => ipcRenderer.invoke('session:clearNotice'),
  recordEvent: (type: AppEventType, detail: string): Promise<void> => ipcRenderer.invoke('event:record', type, detail),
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

  /** Organization and server sign-in (Client-Session 1). */
  getServerState: (): Promise<ServerState> => ipcRenderer.invoke('server:get'),
  onServerState: (cb: (s: ServerState) => void): (() => void) => {
    const listener = (_e: unknown, s: ServerState) => cb(s);
    ipcRenderer.on('server:state', listener);
    return () => ipcRenderer.removeListener('server:state', listener);
  },
  /** First start: the client key (and server address) from the IT team; checked with the server, then saved. */
  saveClientKey: (key: string, baseUrl: string): Promise<ActionResult> => ipcRenderer.invoke('server:saveKey', key, baseUrl),
  changeClientKey: (): Promise<void> => ipcRenderer.invoke('server:changeKey'),
  retryServer: (): Promise<void> => ipcRenderer.invoke('server:retry'),
  /** The password goes to main and on to the server only; it is never stored or logged. */
  login: (username: string, password: string): Promise<ActionResult> => ipcRenderer.invoke('server:login', username, password),
  acceptConsent: (): Promise<ActionResult> => ipcRenderer.invoke('server:consent'),
  /** The employee's own session events today on this computer. */
  getSessionsToday: (): Promise<SessionEventRow[]> => ipcRenderer.invoke('sessions:today'),

  /** End-of-day report (Client-Session 3). */
  /** Open the report window on `day` (default today); `forSignOut` while Stop / Sign out waits for today's report. */
  openEod: (day?: string, forSignOut?: boolean): Promise<void> => ipcRenderer.invoke('eod:open', day, forSignOut),
  getEodContext: (): Promise<EodWindowContext> => ipcRenderer.invoke('eod:context'),
  onEodContext: (cb: (c: EodWindowContext) => void): (() => void) => {
    const listener = (_e: unknown, c: EodWindowContext) => cb(c);
    ipcRenderer.on('eod:context', listener);
    return () => ipcRenderer.removeListener('eod:context', listener);
  },
  listEod: (): Promise<EodDayList> => ipcRenderer.invoke('eod:list'),
  loadEod: (day: string): Promise<EodLoadResult> => ipcRenderer.invoke('eod:load', day),
  getDay: (day: string): Promise<DayView> => ipcRenderer.invoke('eod:day', day),
  saveEod: (day: string, baseVersion: number, content: EodContent): Promise<EodSaveResult> => ipcRenderer.invoke('eod:save', day, baseVersion, content),
  /** A report was saved (any window): its day. */
  onEodSaved: (cb: (day: string) => void): (() => void) => {
    const listener = (_e: unknown, day: string) => cb(day);
    ipcRenderer.on('eod:saved', listener);
    return () => ipcRenderer.removeListener('eod:saved', listener);
  },
  /** Unsaved text, kept in main's memory only (never on disk: it may hold patient data). */
  getEodDraft: (day: string): Promise<EodContent | null> => ipcRenderer.invoke('eod:draft', day),
  setEodDraft: (day: string, content: EodContent | null): Promise<void> => ipcRenderer.invoke('eod:setDraft', day, content),
};

export type DesktopApi = typeof api;

contextBridge.exposeInMainWorld('api', api);
