import { autoUpdater } from 'electron-updater';

export type UpdateState = { status: 'idle' | 'checking' | 'downloading' | 'ready' | 'error'; version?: string; error?: string };

/** "No update has been published yet" (latest.yml missing on the server) is normal, not an error. */
function isNothingPublished(message: string): boolean {
  return /latest\.yml|404|Cannot find channel/i.test(message);
}

/**
 * Auto-update from https://desktop-activity.web.app/updates (Firebase Hosting).
 * The feed is set in resources/app-update.yml by the installer build. Checks on start
 * and every 4 hours; a downloaded update installs silently when the app next quits,
 * or right away from "Restart to update".
 */
export function setupAutoUpdate(onState: (s: UpdateState) => void): { installNow: () => void } {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  // Our own one-line logging below; electron-updater's logger prints full stack traces.
  autoUpdater.logger = null;

  autoUpdater.on('checking-for-update', () => onState({ status: 'checking' }));
  autoUpdater.on('update-available', (info) => {
    console.info(`[updater] downloading version ${info.version}`);
    onState({ status: 'downloading', version: info.version });
  });
  autoUpdater.on('update-not-available', () => onState({ status: 'idle' }));
  autoUpdater.on('update-downloaded', (info) => {
    console.info(`[updater] version ${info.version} ready; installs on next restart`);
    onState({ status: 'ready', version: info.version });
  });
  autoUpdater.on('error', (err) => {
    const message = err?.message ?? String(err);
    if (isNothingPublished(message)) {
      onState({ status: 'idle' });
      return;
    }
    console.warn('[updater] error:', message.split('\n')[0]);
    onState({ status: 'error', error: message.split('\n')[0] });
  });

  const check = () =>
    autoUpdater.checkForUpdates().catch((err) => {
      const message = err?.message ?? String(err);
      if (isNothingPublished(message)) console.info('[updater] no update published yet');
      else console.warn('[updater] check failed:', message.split('\n')[0]);
    });
  setTimeout(check, 30_000);
  setInterval(check, 4 * 60 * 60 * 1000);

  return { installNow: () => autoUpdater.quitAndInstall(true, true) };
}
