import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WATCHDOG_INTERVAL_MIN, createTaskArgs, deleteTaskArgs, ensureWatchdog, removeWatchdog, watchdogTaskName, watchdogTaskXml } from './watchdog';

describe('watchdog task', () => {
  it('has one task name per Windows user, safe for schtasks', () => {
    expect(watchdogTaskName('fahad')).toBe('Activity Monitor Pro Watchdog (fahad)');
    expect(watchdogTaskName('a\\b:c')).toBe('Activity Monitor Pro Watchdog (a_b_c)');
    expect(watchdogTaskName('  ')).toBe('Activity Monitor Pro Watchdog (user)');
  });

  it('builds a per-user, no-admin task that starts the app hidden every few minutes', () => {
    const xml = watchdogTaskXml({ exePath: 'C:\\Users\\A&B\\AppData\\Local\\Programs\\Activity Monitor Pro\\Activity Monitor Pro.exe', userId: 'PC\\fahad' });
    expect(xml).toContain(`<Interval>PT${WATCHDOG_INTERVAL_MIN}M</Interval>`);
    expect(xml).toContain('<LogonType>InteractiveToken</LogonType>');
    expect(xml).toContain('<RunLevel>LeastPrivilege</RunLevel>');
    expect(xml).toContain('<UserId>PC\\fahad</UserId>');
    // Laptops on battery must still be covered, and the restarted app must not be time-limited.
    expect(xml).toContain('<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>');
    expect(xml).toContain('<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>');
    expect(xml).toContain('<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>');
    expect(xml).toContain('<Arguments>--hidden --watchdog</Arguments>');
    // XML-escaped path.
    expect(xml).toContain('C:\\Users\\A&amp;B\\');
    expect(xml).not.toContain('A&B');
  });

  it('passes schtasks arguments without a shell', () => {
    expect(createTaskArgs('T (u)', 'C:\\t.xml')).toEqual(['/Create', '/TN', 'T (u)', '/XML', 'C:\\t.xml', '/F']);
    expect(deleteTaskArgs('T (u)')).toEqual(['/Delete', '/TN', 'T (u)', '/F']);
  });
});

describe('ensureWatchdog / removeWatchdog', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'amp-wd-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('writes UTF-16 XML, calls schtasks /Create, then removes the temp file', async () => {
    const calls: string[][] = [];
    let xmlSeen = '';
    await ensureWatchdog({
      exePath: 'C:\\app.exe',
      userId: 'PC\\u',
      windowsUser: 'u',
      tempDir: dir,
      run: async (args) => {
        calls.push(args);
        const buf = readFileSync(args[4]);
        expect(buf[0]).toBe(0xff); // UTF-16 LE byte-order mark
        expect(buf[1]).toBe(0xfe);
        xmlSeen = buf.toString('utf16le');
      },
    });
    expect(calls[0].slice(0, 3)).toEqual(['/Create', '/TN', 'Activity Monitor Pro Watchdog (u)']);
    expect(xmlSeen).toContain('<Command>C:\\app.exe</Command>');
    expect(readdirSync(dir)).toEqual([]);
  });

  it('cleans up the temp file even when schtasks fails', async () => {
    await expect(
      ensureWatchdog({ exePath: 'C:\\app.exe', userId: 'PC\\u', windowsUser: 'u', tempDir: dir, run: async () => { throw new Error('Access is denied.'); } }),
    ).rejects.toThrow('Access is denied.');
    expect(readdirSync(dir)).toEqual([]);
  });

  it('deletes the task for this user', async () => {
    const calls: string[][] = [];
    await removeWatchdog({ windowsUser: 'u', run: async (a) => void calls.push(a) });
    expect(calls).toEqual([['/Delete', '/TN', 'Activity Monitor Pro Watchdog (u)', '/F']]);
  });
});
