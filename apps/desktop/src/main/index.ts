import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, powerMonitor, safeStorage, screen, shell, Tray } from 'electron';
import { join } from 'path';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { hostname, userInfo } from 'os';
import { addDays, CONSENT_VERSION, currentTimeZone, localDay, type AppEventType, type IdleWarning, type LiveStatus, type OrgSettings, type SessionEndReason } from '@shared';
import { LocalQueue } from './queue';
import { SessionManager } from './sessionManager';
import { WindowTracker } from './trackers/windowTracker';
import { CallDetector } from './trackers/callDetector';
import { ActivitySampler } from './trackers/activitySampler';
import { IdleEngine, MIN_THRESHOLD_SEC, type IdleLogoffReason } from './idleEngine';
import { WarningGuard, WARNING_SIZE } from './warningGuard';
import { DayTimer, type SavedTimer } from './dayTimer';
import { loadDevice } from './device';
import { ConnectivityMonitor } from './trackers/connectivity';
import { probeServer } from './trackers/internetProbe';
import { startBridge } from './bridge';
import { setupAutoUpdate, type UpdateState } from './updater';
import { logDir, setupFileLogging } from './logger';
import { LoginGuard, REMINDER_SIZE, type GuardDisplay } from './loginGuard';
import { RunState, killedDetail, launchSource } from './runState';
import { ensureWatchdog } from './watchdog';
import { SessionsToday } from './sessionsToday';
import { ClientConfigStore, DEV_API_BASE_URL, PRODUCTION_API_BASE_URL, machineConfigDir } from './server/clientConfig';
import { TokenStore } from './server/tokenStore';
import { ServerSession, fileOrgCache } from './server/serverSession';
import { Uploader } from './server/uploader';
import { Heartbeat } from './server/heartbeat';
import { dropFirebaseRecords } from './legacyRecords';
import { EodService } from './server/eod';
import type { ServerState } from '../common/serverState';
import { isDay, type EodContent, type EodWindowContext, type SignOutResult } from '../common/eod';

const isDev = !app.isPackaged;
const startHidden = process.argv.includes('--hidden');
/** Set AMP_LOGIN_GUARD=off to stop the topmost sign-in window while developing. */
const guardEnabled = process.env.AMP_LOGIN_GUARD !== 'off';

/** What the renderer is showing: decides whether the sign-in window must stay on top. */
type GateState = 'loading' | 'signed_out' | 'consent' | 'signed_in';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let updateState: UpdateState = { status: 'idle' };
let installUpdate: (() => void) | null = null;
let guard: LoginGuard | null = null;
let warningGuard: WarningGuard | null = null;
let watchdogEnsured = false;
/** The last automatic or remote sign-out, shown on the sign-in window. */
let lastLogoff: { reason: SessionEndReason; at: number; idleMinutes: number } | null = null;

const userData = app.getPath('userData');
const device = loadDevice(userData);
const timerFile = join(userData, 'timer.json');
const timerStore = {
  load(): SavedTimer | null {
    try {
      return existsSync(timerFile) ? (JSON.parse(readFileSync(timerFile, 'utf8')) as SavedTimer) : null;
    } catch {
      return null;
    }
  },
  save(t: SavedTimer): void {
    writeFileSync(timerFile, JSON.stringify(t));
  },
};

const queue = new LocalQueue();
const sessionsToday = new SessionsToday(userData);
queue.onPush = (items) => sessionsToday.onQueued(items);
const sessions = new SessionManager(queue, new DayTimer(timerStore));
sessions.setDevice(device);
const windowTracker = new WindowTracker(sessions);
const callDetector = new CallDetector(sessions);
const timers = {
  setInterval: (fn: () => void, ms: number) => setInterval(fn, ms),
  clearInterval: (h: unknown) => clearInterval(h as NodeJS.Timeout),
  now: () => Date.now(),
};
const activitySampler = new ActivitySampler((at) => sessions.onInputSample(at), {
  ...timers,
  getIdleSeconds: () => powerMonitor.getSystemIdleTime(),
});
const connectivity = new ConnectivityMonitor(
  (online, at) => {
    console.info(online ? '[network] internet reachable again' : `[network] internet unreachable since ${new Date(at).toLocaleTimeString()}`);
    sessions.onConnectivity(online, at);
    // Back online: upload what was queued during the outage straight away.
    if (online) uploader?.nudge();
  },
  // The company server is the backend the app needs (any HTTP answer counts).
  { ...timers, probe: () => probeServer(server?.baseUrl ?? null) },
);

/** The one idle engine: warning, "Still here", automatic sign-out, lock and sleep (Session 5). */
const idleEngine = new IdleEngine(
  {
    ...timers,
    getIdleSeconds: () => powerMonitor.getSystemIdleTime(),
    settings: () => sessions.currentSettings,
    trackerState: () => sessions.trackerState,
    hasCall: () => sessions.hasCall,
  },
  {
    onIdle: (at) => sessions.onIdleChange(true, at),
    onActive: () => sessions.onIdleChange(false, Date.now()),
    onInputIdle: (sec) => sessions.setInputIdleSeconds(sec),
    onWarning: (w) => showWarning(w),
    onLogoff: (reason, info) => endSession(reason, info),
  },
);

/** Start or stop every tracker together (sign-in / sign-out / quit). */
function startTrackers(): void {
  windowTracker.start();
  callDetector.start();
  idleEngine.start();
  applySamplerSetting();
  connectivity.start();
}
function stopTrackers(): void {
  windowTracker.stop();
  callDetector.stop();
  idleEngine.stop();
  activitySampler.stop();
  connectivity.stop();
  warningGuard?.hide();
}
/** "Activity level" off in the admin settings: the sampler does not run at all. */
function applySamplerSetting(): void {
  if (sessions.isRunning && sessions.currentSettings.trackActivityLevel !== false) activitySampler.start();
  else activitySampler.stop();
}
const runState = new RunState(userData);

/** Organization and server sign-in (Client-Session 1); created in boot(), after DPAPI is ready. */
let server: ServerSession | null = null;
/** Queue → `POST /ingest` and `POST /me/heartbeat` while signed in (Client-Session 2); created in boot(). */
let uploader: Uploader | null = null;
let heartbeat: Heartbeat | null = null;
/** The end-of-day report (Client-Session 3); created in boot(). */
let eod: EodService | null = null;
/** The EOD editor window (opened from the timer window, or by Stop / Sign out when today's EOD is missing). */
let eodWindow: BrowserWindow | null = null;
let eodContext: EodWindowContext = { day: localDay(), signOutPending: false };
/** Stop / Sign out in progress (the EOD check can take a few seconds). */
let signOutCheck: Promise<SignOutResult> | null = null;
/** The last upload before a sign-out, quit or update takes at most this long. */
const FINAL_UPLOAD_MS = 5_000;

function createServerSession(): ServerSession {
  const defaultBaseUrl = isDev ? process.env.AMP_API_URL || DEV_API_BASE_URL : PRODUCTION_API_BASE_URL;
  const s = new ServerSession({
    // Dev builds keep their "machine" file in their own app-data folder, so a dev key never
    // lands in the real ProgramData file that installed builds read.
    config: new ClientConfigStore({ machineDir: isDev ? join(userData, 'dev-programdata') : machineConfigDir(), userDir: userData, defaultBaseUrl }),
    tokens: new TokenStore(userData, safeStorage),
    orgCache: fileOrgCache(userData),
    // Chromium's network stack: uses the Windows proxy settings and certificate store.
    fetch: ((input: string, init?: RequestInit) => net.fetch(input, init)) as typeof fetch,
    appVersion: app.getVersion(),
    device,
    timeZone: currentTimeZone,
  });
  let lastPhase = '';
  s.on('state', (state: ServerState) => {
    if (state.phase !== lastPhase) {
      lastPhase = state.phase;
      console.info(`[auth] ${state.phase}`);
    }
    // New settings from the server reach the running trackers at once.
    if ((state.phase === 'signed_in' || state.phase === 'signed_out') && sessions.isRunning) applySettings(state.settings);
    // Upload and heartbeat run while someone is signed in.
    if (state.phase === 'signed_in') {
      uploader?.start();
      heartbeat?.start();
    } else {
      uploader?.stop();
      heartbeat?.stop();
      // The EOD window shows the employee's own report: never while nobody is signed in.
      closeEodWindow();
    }
    for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('server:state', state);
  });
  // The server ended the session (refresh refused, key revoked): stop tracking like a remote end.
  s.on('ended', () => {
    if (sessions.isRunning) endSession('remote');
  });
  return s;
}

/* ------------------------------ single instance ------------------------------ */

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // The watchdog task starts a second copy every few minutes; it just exits, silently.
  app.on('second-instance', (_e, argv) => {
    if (!argv.includes('--watchdog')) showWindow();
  });
  app.whenReady().then(boot);
}

function resource(file: string): string {
  return isDev ? join(__dirname, '../../resources', file) : join(process.resourcesPath, 'app.asar.unpacked/resources', file);
}

function boot(): void {
  setupFileLogging();
  const source = launchSource(process.argv);
  const previous = runState.readPrevious();
  // The employee chose Quit last time (allowed by the admin): the watchdog must not undo it.
  // The app starts again at the next Windows logon or when opened by hand.
  if (source === 'watchdog' && previous.userQuit) {
    console.info('[watchdog] app was quit by the user; not starting');
    app.quit();
    return;
  }
  app.setAppUserModelId('com.activitymonitorpro.desktop');
  queue.load();
  runState.begin(source);
  if (previous.unclean) {
    const { uid, lastAliveAt } = previous.unclean;
    const detail = killedDetail(lastAliveAt, Date.now(), source);
    console.warn(`[watchdog] previous run ended unexpectedly (last alive ${new Date(lastAliveAt).toISOString()}, user ${uid ?? 'none'})`);
    // Reported as a tamper event for the user who was signed in; the admin gets an alert.
    if (uid) sessions.recordPastEvent(uid, 'app_killed', detail, lastAliveAt);
  }
  // Records queued under old Firebase user ids can never be uploaded (Q11): drop them once.
  dropFirebaseRecords(queue, userData);
  server = createServerSession();
  createSync(server);
  const s = server;
  eod = new EodService({
    api: s.api,
    user: () => s.signedInUser,
    queueItems: () => queue.peek(),
    today: () => localDay(),
    addDays,
  });
  registerIpc();
  server.start();
  powerMonitor.on('resume', () => connectivity.onWake());
  // Lock (also when another Windows user signs in) and sleep end the session at once.
  powerMonitor.on('lock-screen', () => idleEngine.onLock());
  powerMonitor.on('suspend', () => idleEngine.onSleep());
  startBridge(sessions, callDetector);
  createWindow();
  createGuard();
  createWarningGuard();
  createTray();
  console.info(`[device] ${device.name} (${device.id})`);
  if (!isDev) {
    installUpdate = setupAutoUpdate((state) => {
      updateState = state;
      mainWindow?.webContents.send('update:state', state);
      updateTray(sessions.getStatus());
    }).installNow;
  }

  // Log every change of tracking state, and a summary every 10 minutes, so the log
  // shows what the app was doing in the background.
  let lastState = '';
  let lastPause: string | null = null;
  sessions.on('status', (status: LiveStatus) => {
    mainWindow?.webContents.send('status', status);
    updateTray(status);
    // The admin panel's live status: a heartbeat on every change of state or pause reason.
    if (status.state !== lastState || status.pauseReason !== lastPause) heartbeat?.stateChanged();
    lastPause = status.pauseReason;
    if (status.state !== lastState) {
      lastState = status.state;
      console.info(`[tracking] ${status.state}${status.state === 'paused' && status.pauseReason ? ` (${status.pauseReason})` : ''}`);
    }
  });
  setInterval(() => {
    const s = sessions.getStatus();
    console.info(
      `[tracking] ${s.state} · now: ${s.current ?? '-'} · calls: ${s.activeCalls.length} · waiting to upload: ${s.queueSize} · ` +
        `last upload: ${s.lastSyncAt ? new Date(s.lastSyncAt).toLocaleTimeString() : 'never'}${s.lastSyncError ? ` (error: ${s.lastSyncError})` : ''} · ` +
        `extension: ${s.extensionConnected ? 'connected' : 'not connected'}`,
    );
  }, 10 * 60 * 1000);
  sessions.on('queued', (size: number) => {
    if (size >= 50) uploader?.nudge();
  });
}

/** Upload and heartbeat (Client-Session 2), through the Client-Session 1 API client. */
function createSync(s: ServerSession): void {
  uploader = new Uploader({
    queue,
    ingest: (body, opts) => s.api.ingest(body, opts),
    deviceId: device.id,
    target: () => {
      const user = s.signedInUser;
      return user ? { uid: user.id, tokens: s.tokensFor(user.id) } : null;
    },
    intervalSec: () => s.state.phase === 'signed_in' ? s.state.settings.syncIntervalSec : sessions.currentSettings.syncIntervalSec,
    onResult: (result, at) => {
      if (result.ok) sessions.lastSyncAt = at;
      sessions.lastSyncError = result.ok ? null : result.error;
      sessions.emitStatus();
    },
  });
  heartbeat = new Heartbeat({
    send: (body, opts) => s.api.heartbeat(body, opts),
    status: () => sessions.getStatus(),
    device,
    appVersion: app.getVersion(),
    timeZone: currentTimeZone,
    onSettingsVersion: (version) => void s.checkSettingsVersion(version),
  });
}

/**
 * The last upload for `uid` before a sign-out, quit or update, while that user's token
 * still works, plus an "offline" heartbeat: a few seconds at most. What is not sent
 * stays in the encrypted queue for the user's next sign-in.
 */
async function finalUpload(uid: string): Promise<void> {
  if (!server || !uploader || !heartbeat) return;
  const tokens = server.tokensFor(uid);
  const [result] = await Promise.all([
    uploader.upload({ uid, tokens }, Date.now() + FINAL_UPLOAD_MS),
    heartbeat.sendOffline({ tokens, timeoutMs: FINAL_UPLOAD_MS }),
  ]);
  if (!result.complete) console.info('[upload] not everything was sent before signing out; the rest waits in the queue for the next sign-in');
}

/* ------------------------------ window ------------------------------ */

function createWindow(): void {
  // Session 5: a small timer window (timer, Pause / Resume, Stop / Sign out).
  mainWindow = new BrowserWindow({
    width: 440,
    height: 640,
    minWidth: 400,
    minHeight: 560,
    show: false,
    title: 'Activity Monitor Pro',
    icon: resource('icon.png'),
    autoHideMenuBar: true,
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Keep sync and heartbeats running while the window is hidden in the tray.
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!startHidden && !guard?.active) mainWindow?.show();
  });

  // Windows is logging off, restarting or shutting down: not tampering. End the tracker
  // session too, saving the queue to disk before Windows closes the app.
  mainWindow.on('session-end', () => {
    runState.markClean('os_shutdown');
    if (sessions.isRunning) endSession('os_logoff');
  });

  // Closing the window hides it to the tray; tracking keeps running.
  mainWindow.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

function showWindow(): void {
  if (!mainWindow) return;
  if (guard?.active) {
    guard.focusLoginOn();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/* ------------------------------ EOD window ------------------------------ */

/** True when the signed-in employee has accepted the current consent (the EOD needs a working sign-in). */
function canUseEod(): boolean {
  const state = server?.state;
  return state?.phase === 'signed_in' && state.user.consentVersionAccepted >= CONSENT_VERSION;
}

/**
 * Open (or bring forward) the EOD editor on `day`. A window of its own: the editor
 * needs room for the day's activity beside it, and the timer window is small (and is
 * moved and resized by the sign-in guard).
 */
function openEodWindow(day: string, signOutPending: boolean): void {
  if (!canUseEod()) return;
  eodContext = { day: isDay(day) ? day : localDay(), signOutPending };
  if (eodWindow && !eodWindow.isDestroyed()) {
    eodWindow.webContents.send('eod:context', eodContext);
    if (eodWindow.isMinimized()) eodWindow.restore();
    eodWindow.show();
    eodWindow.focus();
    return;
  }
  const w = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 860,
    minHeight: 560,
    show: false,
    title: 'End-of-day report - Activity Monitor Pro',
    icon: resource('icon.png'),
    autoHideMenuBar: true,
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  eodWindow = w;
  w.once('ready-to-show', () => {
    w.show();
    w.focus();
  });
  w.on('closed', () => {
    if (eodWindow === w) eodWindow = null;
    eodContext = { ...eodContext, signOutPending: false };
  });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}#/eod`);
  } else {
    void w.loadFile(join(__dirname, '../renderer/index.html'), { hash: '/eod' });
  }
}

function closeEodWindow(): void {
  const w = eodWindow;
  eodWindow = null;
  eodContext = { day: localDay(), signOutPending: false };
  if (w && !w.isDestroyed()) w.destroy(); // drafts stay in memory (EodService)
}

/**
 * Stop / Sign out (Client-Session 3): checks that today's EOD is done first. Missing →
 * the editor opens and the employee signs out once it is saved. Server not reachable →
 * the timer window says so and offers to sign out anyway. Automatic sign-outs (idle,
 * lock, sleep, Windows sign-out) call endSession directly and never wait for this.
 */
function signOutWithCheck(): Promise<SignOutResult> {
  if (signOutCheck) return signOutCheck;
  signOutCheck = (async (): Promise<SignOutResult> => {
    if (!server?.signedInUser) {
      if (sessions.isRunning) {
        endSession('signed_out');
        return { outcome: 'signed_out' };
      }
      return { outcome: 'not_signed_in' };
    }
    const check = (await eod?.checkBeforeSignOut()) ?? { result: 'done' as const };
    switch (check.result) {
      case 'missing':
        openEodWindow(check.day, true);
        return { outcome: 'eod_missing', day: check.day };
      case 'unreachable':
        return { outcome: 'unreachable', message: check.message };
      default:
        endSession('signed_out');
        return { outcome: 'signed_out' };
    }
  })().finally(() => {
    signOutCheck = null;
  });
  return signOutCheck;
}

/* ------------------------------ sign-in guard ------------------------------ */

function displays(): GuardDisplay[] {
  return screen.getAllDisplays().map((d) => ({ id: d.id, workArea: d.workArea }));
}

/** Small topmost "you are signed out" window for a monitor without the sign-in window. */
function createReminderWindow(d: GuardDisplay): BrowserWindow {
  const w = new BrowserWindow({
    ...REMINDER_SIZE,
    x: d.workArea.x,
    y: d.workArea.y,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    closable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: 'Signed out - Activity Monitor Pro',
    icon: resource('icon.png'),
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  w.setMenu(null);
  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}#/reminder`);
  } else {
    void w.loadFile(join(__dirname, '../renderer/index.html'), { hash: '/reminder' });
  }
  return w;
}

function createGuard(): void {
  if (!guardEnabled || !mainWindow) return;
  guard = new LoginGuard({
    main: mainWindow,
    getDisplays: displays,
    primaryDisplayId: () => screen.getPrimaryDisplay().id,
    cursorDisplayId: () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id,
    createReminder: createReminderWindow,
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (h) => clearInterval(h as NodeJS.Timeout),
  });
  const changed = () => guard?.onDisplaysChanged();
  screen.on('display-added', changed);
  screen.on('display-removed', changed);
  screen.on('display-metrics-changed', changed);
}

function applyGate(state: GateState): void {
  if (!guard || state === 'loading') return;
  if (state === 'signed_out' || state === 'consent') {
    if (!guard.active) console.info(`[guard] sign-in window on top (${state})`);
    guard.activate();
  } else {
    if (guard.active) console.info('[guard] signed in; normal window');
    guard.deactivate();
  }
}

/* ------------------------------ idle warning ------------------------------ */

/** Small topmost "Still here?" window for one monitor (built like the reminder windows). */
function createWarningWindow(d: GuardDisplay): BrowserWindow {
  const w = new BrowserWindow({
    ...WARNING_SIZE,
    x: d.workArea.x,
    y: d.workArea.y,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    closable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: 'Are you still there? - Activity Monitor Pro',
    icon: resource('icon.png'),
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  w.setMenu(null);
  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}#/warning`);
  } else {
    void w.loadFile(join(__dirname, '../renderer/index.html'), { hash: '/warning' });
  }
  return w;
}

function createWarningGuard(): void {
  warningGuard = new WarningGuard({
    getDisplays: displays,
    cursorDisplayId: () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id,
    createWindow: createWarningWindow,
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (h) => clearInterval(h as NodeJS.Timeout),
  });
  const changed = () => warningGuard?.onDisplaysChanged();
  screen.on('display-added', changed);
  screen.on('display-removed', changed);
  screen.on('display-metrics-changed', changed);
}

function showWarning(w: IdleWarning | null): void {
  sessions.setWarning(w);
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('warning:state', w);
  if (w) {
    console.info(`[idle] no input since ${new Date(w.lastInputAt).toLocaleTimeString()}; warning until ${new Date(w.endsAt).toLocaleTimeString()}`);
    warningGuard?.show();
  } else {
    warningGuard?.hide();
  }
}

/* ------------------------------ end of session ------------------------------ */

const clockTime = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function endDetail(reason: SessionEndReason, settings: OrgSettings, lastInputAt?: number): string {
  switch (reason) {
    case 'timeout':
      return `No keyboard or mouse input since ${lastInputAt ? clockTime(lastInputAt) : 'earlier'}; signed out after the ${settings.logoffWarningSec}-second warning. The idle time was not counted.`;
    case 'locked':
      return 'The screen was locked (Windows also locks when another user signs in).';
    case 'sleep':
      return 'The computer went to sleep.';
    case 'os_logoff':
      return 'Windows was signing out, restarting or shutting down.';
    case 'remote':
      return 'An administrator ended the session from the admin panel.';
    case 'device_revoked':
      return 'An administrator removed this computer from the account.';
    default:
      return 'Stop / Sign out pressed.';
  }
}

/**
 * End the tracker session (every kind of sign-out). Works offline: the open records
 * are closed into the encrypted queue and the queue is written to disk at once. Then
 * the server sign-out: the stored tokens go at once (the S6 sign-in guard takes over),
 * the queue is uploaded for a few seconds with that user's token, and
 * `POST /auth/logout` follows with the reason.
 */
function endSession(reason: SessionEndReason | IdleLogoffReason, info?: { lastInputAt: number }): void {
  const settings = sessions.currentSettings;
  const wasRunning = sessions.isRunning;
  stopTrackers();
  if (wasRunning) sessions.endSession(reason, endDetail(reason, settings, info?.lastInputAt));
  runState.setUid(null);
  try {
    queue.saveSync();
  } catch (err) {
    console.warn('[session] could not save the queue', err);
  }
  lastLogoff = reason === 'signed_out' ? null : { reason, at: Date.now(), idleMinutes: Math.round(Math.max(MIN_THRESHOLD_SEC, settings.idleThresholdSec) / 60) };
  console.info(`[session] ended: ${reason}${wasRunning ? '' : ' (tracking was not running)'}`);
  mainWindow?.webContents.send('session:ended', reason);
  closeEodWindow();
  // Sign out of the server too: the stored tokens go at once; the last upload runs while
  // the token still works, then the logout call.
  void server?.logout(reason, (uid) => finalUpload(uid));
}

/** Create or refresh the watchdog task (installed app on Windows, after consent). */
function ensureWatchdogTask(): void {
  if (isDev || process.platform !== 'win32' || watchdogEnsured) return;
  watchdogEnsured = true;
  const user = userInfo().username;
  ensureWatchdog({
    exePath: process.execPath,
    windowsUser: user,
    userId: `${process.env.USERDOMAIN || hostname()}\\${user}`,
    tempDir: app.getPath('temp'),
  })
    .then(() => console.info('[watchdog] scheduled task is in place'))
    .catch((err) => {
      watchdogEnsured = false; // try again at the next sign-in
      console.warn('[watchdog] could not create the scheduled task', err);
    });
}

/* ------------------------------ tray ------------------------------ */

function trayIcon(paused: boolean) {
  const img = nativeImage.createFromPath(resource(paused ? 'tray-paused.png' : 'tray.png'));
  return img.isEmpty() ? nativeImage.createEmpty() : img.resize({ width: 16, height: 16 });
}

function createTray(): void {
  tray = new Tray(trayIcon(false));
  tray.setToolTip('Activity Monitor Pro');
  tray.on('click', () => showWindow());
  updateTray(sessions.getStatus());
}

function updateTray(status: LiveStatus): void {
  if (!tray) return;
  const paused = status.state === 'paused';
  const running = status.state !== 'stopped';
  const stateLabel = {
    stopped: 'Not tracking (sign in)',
    active: 'Tracking',
    idle: 'Idle',
    paused: status.pauseReason ? `Paused: ${status.pauseReason}` : 'Paused',
  }[status.state];

  tray.setImage(trayIcon(paused || !running));
  tray.setToolTip(`Activity Monitor Pro - ${stateLabel}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: stateLabel, enabled: false },
      { type: 'separator' },
      { label: running ? 'Open timer' : 'Sign in', click: () => showWindow() },
      paused
        ? { label: 'Resume', click: () => sessions.resume() }
        : {
            label: 'Pause',
            enabled: running,
            submenu: sessions.currentSettings.breakReasons.map((reason) => ({ label: reason, click: () => sessions.pause(reason) })),
          },
      ...(updateState.status === 'ready'
        ? [{ type: 'separator' as const }, { label: `Restart to update (v${updateState.version})`, click: () => restartToUpdate() }]
        : []),
      ...(sessions.currentSettings.allowQuit ? [{ type: 'separator' as const }, { label: 'Quit', click: () => void quit() }] : []),
    ]),
  );
}

/* ------------------------------ IPC ------------------------------ */

function registerIpc(): void {
  ipcMain.handle('status:get', () => sessions.getStatus());

  // Start tracking for the signed-in employee, once consent is given (the renderer asks;
  // main checks, using the user and settings from the server).
  ipcMain.handle('tracking:start', () => {
    const state = server?.state;
    if (state?.phase !== 'signed_in' || state.user.consentVersionAccepted < CONSENT_VERSION) return sessions.getStatus();
    if (sessions.isRunning) return sessions.getStatus();
    const uid = state.user.id;
    applyLaunchPolicy(state.settings);
    sessions.start(uid, state.settings);
    runState.setUid(uid);
    ensureWatchdogTask();
    startTrackers();
    return sessions.getStatus();
  });

  // Not signed in any more without a sign-out (e.g. not set up): stop quietly.
  ipcMain.handle('tracking:stop', () => {
    stopTrackers();
    sessions.stop();
    runState.setUid(null);
    return sessions.getStatus();
  });

  // Stop / Sign out: today's EOD is checked first (Client-Session 3).
  ipcMain.handle('session:signOut', () => signOutWithCheck());
  // "Sign out anyway" after the check could not reach the server.
  ipcMain.handle('session:signOutAnyway', (): Promise<SignOutResult> | SignOutResult => {
    if (!eod?.mayForceSignOut()) return signOutWithCheck();
    endSession('signed_out');
    return { outcome: 'signed_out' };
  });
  ipcMain.handle('session:lastLogoff', () => lastLogoff);
  ipcMain.handle('session:clearNotice', () => {
    lastLogoff = null;
  });

  ipcMain.handle('warning:get', () => sessions.getStatus().warning);
  ipcMain.handle('warning:stillHere', () => idleEngine.stillHere());

  ipcMain.handle('server:get', () => server?.state ?? { phase: 'starting' });
  ipcMain.handle('server:saveKey', (_e, key: string, baseUrl: string) => server!.saveClientKey(String(key ?? ''), String(baseUrl ?? '')));
  ipcMain.handle('server:changeKey', () => server?.changeKey());
  ipcMain.handle('server:retry', () => server?.retry());
  ipcMain.handle('server:login', (_e, username: string, password: string) => server!.login(String(username ?? ''), String(password ?? '')));
  ipcMain.handle('server:consent', async () => {
    const result = await server!.acceptConsent(CONSENT_VERSION);
    const user = server?.signedInUser;
    // Tracking has not started yet, so the event is queued for the user directly.
    if (result.ok && user) sessions.recordPastEvent(user.id, 'consent_accepted', `Consent version ${CONSENT_VERSION} accepted`, Date.now());
    return result;
  });
  ipcMain.handle('sessions:today', () => {
    const user = server?.signedInUser;
    return user ? sessionsToday.list(user.id) : [];
  });

  // The end-of-day report (Client-Session 3). Main checks the sign-in on every call.
  // forSignOut: "Open the report" while Stop / Sign out waits for today's report.
  ipcMain.handle('eod:open', (_e, day?: string, forSignOut?: boolean) => openEodWindow(isDay(day) ? day : localDay(), forSignOut === true));
  ipcMain.handle('eod:context', () => eodContext);
  ipcMain.handle('eod:list', () => eod!.list());
  ipcMain.handle('eod:load', (_e, day: string) => eod!.load(String(day ?? '')));
  ipcMain.handle('eod:day', (_e, day: string) => eod!.day(String(day ?? '')));
  ipcMain.handle('eod:save', async (_e, day: string, baseVersion: number, content: EodContent) => {
    const result = await eod!.save(String(day ?? ''), Number(baseVersion), content);
    if (result.ok) for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('eod:saved', result.eod.day);
    return result;
  });
  ipcMain.handle('eod:draft', (_e, day: string) => eod!.draft(String(day ?? '')));
  ipcMain.handle('eod:setDraft', (_e, day: string, content: EodContent | null) => eod!.setDraft(String(day ?? ''), content ?? null));

  ipcMain.on('gate:state', (_e, state: GateState) => applyGate(state));
  // "Sign in on this screen" in a reminder window.
  ipcMain.handle('gate:signInHere', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (w) guard?.moveLoginToReminder(w);
  });

  ipcMain.handle('event:record', (_e, type: AppEventType, detail: string) => sessions.recordEvent(type, detail));
  ipcMain.handle('app:openLogs', () => shell.openPath(logDir()));
  ipcMain.handle('update:get', () => updateState);
  ipcMain.handle('update:install', () => restartToUpdate());

  ipcMain.handle('tracking:pause', (_e, reason: string) => sessions.pause(String(reason ?? '')));
  ipcMain.handle('tracking:resume', () => sessions.resume());

  ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, deviceId: device.id, deviceName: device.name }));
}

/** Settings changed on the server while tracking. */
function applySettings(settings: OrgSettings): void {
  applyLaunchPolicy(settings);
  sessions.updateSettings(settings);
  applySamplerSetting();
  updateTray(sessions.getStatus());
}

/** Company policy: keep "start with Windows" on when the admin enforces it (installed app only). */
function applyLaunchPolicy(settings: OrgSettings): void {
  if (isDev || !settings.enforceLaunchAtLogin) return;
  if (!app.getLoginItemSettings().openAtLogin) app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] });
}

/* ------------------------------ quit ------------------------------ */

async function quit(): Promise<void> {
  if (sessions.isRunning) {
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['Keep tracking', 'Quit'],
      defaultId: 0,
      cancelId: 0,
      title: 'Quit Activity Monitor Pro?',
      message: 'Quitting stops activity tracking on this computer.',
      detail: 'Your administrator will see that the app was closed. To take a break, use "Pause tracking" instead.',
    });
    if (response !== 1) return;
  }
  quitting = true;
  runState.markClean('user_quit');
  guard?.deactivate();
  // Close open sessions (and record the quit) so the last minutes are not lost.
  stopTrackers();
  sessions.stop('app_quit');
  await queue.saveNow().catch(() => undefined);
  await uploadBeforeExit();
  app.quit();
}

/** Quit and update keep the employee signed in: upload (for a few seconds) and save the queue. */
async function uploadBeforeExit(): Promise<void> {
  const user = server?.signedInUser;
  uploader?.stop();
  heartbeat?.stop();
  if (user) await finalUpload(user.id).catch((err) => console.warn('[upload] before exit failed', err));
  await queue.saveNow().catch(() => undefined);
}

async function restartToUpdate(): Promise<void> {
  if (!installUpdate) return;
  quitting = true;
  runState.markClean('update');
  guard?.deactivate();
  sessions.stop();
  await queue.saveNow().catch(() => undefined);
  await uploadBeforeExit();
  installUpdate();
}

app.on('before-quit', () => {
  quitting = true;
});

// Any other orderly exit is clean too (no-op if a reason was already recorded,
// or in a second copy that never started recording).
app.on('will-quit', () => runState.markClean('app_exit'));

app.on('window-all-closed', () => {
  // Stay in the tray.
});
