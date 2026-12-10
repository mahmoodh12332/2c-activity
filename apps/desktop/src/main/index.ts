import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, powerMonitor, screen, shell, Tray } from 'electron';
import { join } from 'path';
import { hostname, userInfo } from 'os';
import { formatDuration, mergeSettings, type AppEventType, type LiveStatus, type OrgSettings } from '@shared';
import { LocalQueue } from './queue';
import { SessionManager } from './sessionManager';
import { WindowTracker } from './trackers/windowTracker';
import { CallDetector } from './trackers/callDetector';
import { IdleMonitor } from './trackers/idleMonitor';
import { ActivitySampler } from './trackers/activitySampler';
import { ConnectivityMonitor } from './trackers/connectivity';
import { probeInternet } from './trackers/internetProbe';
import { startBridge } from './bridge';
import { setupAutoUpdate, type UpdateState } from './updater';
import { logDir, setupFileLogging } from './logger';
import { LoginGuard, REMINDER_SIZE, type GuardDisplay } from './loginGuard';
import { RunState, killedDetail, launchSource } from './runState';
import { ensureWatchdog } from './watchdog';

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
let watchdogEnsured = false;

const queue = new LocalQueue();
const sessions = new SessionManager(queue);
const windowTracker = new WindowTracker(sessions);
const callDetector = new CallDetector(sessions);
const idleMonitor = new IdleMonitor(sessions);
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
    if (online) mainWindow?.webContents.send('queue:ready');
  },
  { ...timers, probe: probeInternet },
);

/** Start or stop every tracker together (sign-in / sign-out / quit). */
function startTrackers(): void {
  windowTracker.start();
  callDetector.start();
  idleMonitor.start();
  activitySampler.start();
  connectivity.start();
}
function stopTrackers(): void {
  windowTracker.stop();
  callDetector.stop();
  idleMonitor.stop();
  activitySampler.stop();
  connectivity.stop();
}
const runState = new RunState(app.getPath('userData'));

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
  registerIpc();
  powerMonitor.on('resume', () => connectivity.onWake());
  startBridge(sessions, callDetector);
  createWindow();
  createGuard();
  createTray();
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
  sessions.on('status', (status: LiveStatus) => {
    mainWindow?.webContents.send('status', status);
    updateTray(status);
    if (status.state !== lastState) {
      lastState = status.state;
      console.info(`[tracking] ${status.state}${status.state === 'paused' && status.pausedUntil ? ` until ${new Date(status.pausedUntil).toLocaleTimeString()}` : ''}`);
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
    if (size >= 50) mainWindow?.webContents.send('queue:ready');
  });
}

/* ------------------------------ window ------------------------------ */

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 900,
    minHeight: 620,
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

  // Windows is logging off, restarting or shutting down: not tampering.
  mainWindow.on('session-end', () => runState.markClean('os_shutdown'));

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
    paused: status.pausedUntil
      ? `Paused - resumes in ${formatDuration((status.pausedUntil - Date.now()) / 1000)}`
      : 'Paused',
  }[status.state];

  tray.setImage(trayIcon(paused || !running));
  tray.setToolTip(`Activity Monitor Pro - ${stateLabel}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: stateLabel, enabled: false },
      { type: 'separator' },
      { label: running ? 'Open dashboard' : 'Sign in', click: () => showWindow() },
      paused
        ? { label: 'Resume tracking', click: () => sessions.resume() }
        : {
            label: 'Pause tracking',
            enabled: running,
            submenu: [
              { label: 'For 15 minutes', click: () => sessions.pause(15) },
              { label: 'For 30 minutes', click: () => sessions.pause(30) },
              { label: 'For 1 hour', click: () => sessions.pause(60) },
              { label: 'Until I resume', click: () => sessions.pause(null) },
            ],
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

  ipcMain.handle('tracking:start', (_e, uid: string, settings: OrgSettings) => {
    const merged = mergeSettings(settings);
    applyLaunchPolicy(merged);
    sessions.start(uid, merged);
    runState.setUid(uid);
    ensureWatchdogTask();
    startTrackers();
    return sessions.getStatus();
  });

  ipcMain.handle('tracking:stop', (_e, reason?: 'signed_out') => {
    stopTrackers();
    sessions.stop(reason);
    runState.setUid(null);
    queue.releaseAll();
    return sessions.getStatus();
  });

  ipcMain.handle('settings:update', (_e, settings: OrgSettings) => {
    const merged = mergeSettings(settings);
    applyLaunchPolicy(merged);
    sessions.updateSettings(merged);
    updateTray(sessions.getStatus());
  });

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

  ipcMain.handle('tracking:pause', (_e, minutes: number | null) => sessions.pause(minutes));
  ipcMain.handle('tracking:resume', () => sessions.resume());

  ipcMain.handle('queue:take', (_e, uid: string, max: number) => queue.take(uid, Math.min(max, 500)));
  ipcMain.handle('queue:ack', (_e, ids: string[]) => {
    queue.ack(ids);
    sessions.emitStatus();
  });
  ipcMain.handle('queue:release', (_e, ids: string[]) => queue.release(ids));

  ipcMain.handle('sync:report', (_e, ok: boolean, error: string | null) => {
    if (ok) sessions.lastSyncAt = Date.now();
    sessions.lastSyncError = ok ? null : error;
    sessions.emitStatus();
  });

  ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform }));
  ipcMain.handle('app:getLaunchAtLogin', () => app.getLoginItemSettings().openAtLogin);
  ipcMain.handle('app:setLaunchAtLogin', (_e, enabled: boolean) => {
    app.setLoginItemSettings({ openAtLogin: enabled, args: ['--hidden'] });
    return app.getLoginItemSettings().openAtLogin;
  });
}

/** Company policy: keep "start with Windows" on when the admin enforces it (installed app only). */
function applyLaunchPolicy(settings: OrgSettings): void {
  if (isDev || !settings.enforceLaunchAtLogin) return;
  if (!app.getLoginItemSettings().openAtLogin) app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] });
}

/* ------------------------------ quit ------------------------------ */

/** Ask the renderer to upload what is queued and mark the user offline; give up after `ms`. */
function flushRenderer(reason: 'quit' | 'update', ms = 6000): Promise<void> {
  return new Promise((resolve) => {
    if (!mainWindow || mainWindow.isDestroyed()) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      ipcMain.removeListener('app:flushed', done);
      resolve();
    }
    ipcMain.once('app:flushed', done);
    mainWindow.webContents.send('app:flush', reason);
  });
}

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
  await flushRenderer('quit');
  await queue.saveNow().catch(() => undefined);
  app.quit();
}

async function restartToUpdate(): Promise<void> {
  if (!installUpdate) return;
  quitting = true;
  runState.markClean('update');
  guard?.deactivate();
  sessions.stop();
  await flushRenderer('update');
  await queue.saveNow().catch(() => undefined);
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
