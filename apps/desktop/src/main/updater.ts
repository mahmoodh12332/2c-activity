import { autoUpdater } from 'electron-updater';

export type UpdateState = { status: 'idle' | 'checking' | 'downloading' | 'ready' | 'error'; version?: string; error?: string };

/**
 * Auto-update from https://desktop-activity.web.app/updates (Firebase Hosting).
 * The feed is set in resources/app-update.yml by the installer build. Checks on start
 * and every 4 hours; a downloaded update installs silently when the app next quits,
 * or right away from "Restart to update".
 */
export function setupAutoUpdate(onState: (s: UpdateState) => void): { installNow: () => void } {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = console;

  autoUpdater.on('checking-for-update', () => onState({ status: 'checking' }));
  autoUpdater.on('update-available', (info) => onState({ status: 'downloading', version: info.version }));
  autoUpdater.on('update-not-available', () => onState({ status: 'idle' }));
  autoUpdater.on('update-downloaded', (info) => onState({ status: 'ready', version: info.version }));
  autoUpdater.on('error', (err) => {
    console.warn('[updater]', err?.message ?? err);
    onState({ status: 'error', error: err?.message ?? String(err) });
  });

  const check = () => autoUpdater.checkForUpdates().catch((err) => console.warn('[updater] check failed', err?.message ?? err));
  setTimeout(check, 30_000);
  setInterval(check, 4 * 60 * 60 * 1000);

  return { installNow: () => autoUpdater.quitAndInstall(true, true) };
}
