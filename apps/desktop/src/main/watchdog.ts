import { execFile } from 'child_process';
import { promises as fs } from 'fs';
import { join } from 'path';

/**
 * Per-user Windows Scheduled Task that starts the app again if it is no longer running.
 *
 * - Created by the installed app for the signed-in Windows user, after the employee
 *   has accepted the consent notice (which mentions it). No admin rights needed:
 *   the task runs only while the user is logged on, with their normal rights.
 * - Every few minutes it runs "<app>.exe --hidden --watchdog". If the app is already
 *   running, the single-instance lock makes the new copy exit at once; otherwise
 *   the app starts hidden in the tray and reports the unclean exit (app_killed).
 * - If the employee chose Quit (only possible when the admin allows it), the next
 *   watchdog start exits at once, so Quit is respected until the next Windows logon.
 * - The uninstaller deletes the task.
 */

export const WATCHDOG_INTERVAL_MIN = 5;
const TASK_PREFIX = 'Activity Monitor Pro Watchdog';

/** One task per Windows user: tasks in the root folder are shared by every user of the PC. */
export function watchdogTaskName(windowsUser: string): string {
  const safe = windowsUser.replace(/[\\/:*?"<>|]/g, '_').trim() || 'user';
  return `${TASK_PREFIX} (${safe})`;
}

function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** Task Scheduler XML (schema 1.2, Windows 7+). */
export function watchdogTaskXml(opts: { exePath: string; userId: string; intervalMin?: number }): string {
  const interval = opts.intervalMin ?? WATCHDOG_INTERVAL_MIN;
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Author>Activity Monitor Pro</Author>
    <Description>Starts Activity Monitor Pro again if it was closed unexpectedly. Removed when the app is uninstalled.</Description>
  </RegistrationInfo>
  <Triggers>
    <TimeTrigger>
      <Repetition>
        <Interval>PT${interval}M</Interval>
        <StopAtDurationEnd>false</StopAtDurationEnd>
      </Repetition>
      <StartBoundary>2026-01-01T00:00:00</StartBoundary>
      <Enabled>true</Enabled>
    </TimeTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>${xmlEscape(opts.userId)}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>false</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>false</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${xmlEscape(opts.exePath)}</Command>
      <Arguments>--hidden --watchdog</Arguments>
    </Exec>
  </Actions>
</Task>
`;
}

/** schtasks arguments (passed to execFile, so no shell quoting is involved). */
export function createTaskArgs(taskName: string, xmlFile: string): string[] {
  return ['/Create', '/TN', taskName, '/XML', xmlFile, '/F'];
}
export function deleteTaskArgs(taskName: string): string[] {
  return ['/Delete', '/TN', taskName, '/F'];
}

export type RunSchtasks = (args: string[]) => Promise<void>;

const runSchtasks: RunSchtasks = (args) =>
  new Promise((resolve, reject) => {
    execFile('schtasks.exe', args, { windowsHide: true, timeout: 15_000 }, (err, _stdout, stderr) => {
      if (err) reject(new Error(String(stderr || err.message).trim()));
      else resolve();
    });
  });

export interface WatchdogEnv {
  exePath: string;
  /** DOMAIN\user, e.g. from USERDOMAIN and USERNAME. */
  userId: string;
  windowsUser: string;
  tempDir: string;
  run?: RunSchtasks;
}

/** Create or update the task (idempotent: /F replaces an existing task of the same name). */
export async function ensureWatchdog(env: WatchdogEnv): Promise<void> {
  const xmlFile = join(env.tempDir, `amp-watchdog-${process.pid}.xml`);
  // schtasks expects the XML file in UTF-16 LE with a byte-order mark.
  await fs.writeFile(xmlFile, '﻿' + watchdogTaskXml({ exePath: env.exePath, userId: env.userId }), 'utf16le');
  try {
    await (env.run ?? runSchtasks)(createTaskArgs(watchdogTaskName(env.windowsUser), xmlFile));
  } finally {
    await fs.rm(xmlFile, { force: true }).catch(() => undefined);
  }
}

export async function removeWatchdog(env: Pick<WatchdogEnv, 'windowsUser' | 'run'>): Promise<void> {
  await (env.run ?? runSchtasks)(deleteTaskArgs(watchdogTaskName(env.windowsUser)));
}
