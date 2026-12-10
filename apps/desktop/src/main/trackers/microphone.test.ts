import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, mergeSettings } from '@shared';
import { micCall, parseMicRegistry } from './microphone';

const KEY = 'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone';

/** Shaped like real `reg query ... /s` output (CRLF line ends, 4-space indents). */
const SAMPLE = [
  KEY,
  '    Value    REG_SZ    Allow',
  '',
  `${KEY}\\5319275A.WhatsAppDesktop_cv1g1gvanyjgm`,
  '    Value    REG_SZ    Allow',
  '    LastUsedTimeStart    REG_QWORD    0x1dd8883ddb85024',
  '    LastUsedTimeStop    REG_QWORD    0x1dd8883f4bf2048',
  '',
  `${KEY}\\MSTeams_8wekyb3d8bbwe`,
  '    Value    REG_SZ    Allow',
  '    LastUsedTimeStart    REG_QWORD    0x1dd75db6d048487',
  '    LastUsedTimeStop    REG_QWORD    0x0',
  '',
  `${KEY}\\Microsoft.WindowsCamera_8wekyb3d8bbwe`,
  '    Value    REG_SZ    Allow',
  '',
  `${KEY}\\NonPackaged`,
  '',
  `${KEY}\\NonPackaged\\C:#Users#someone#AppData#Roaming#Zoom#bin#Zoom.exe`,
  '    LastUsedTimeStart    REG_QWORD    0x1dd75db6d048487',
  '    LastUsedTimeStop    REG_QWORD    0x0',
  '',
  `${KEY}\\NonPackaged\\C:#Program Files#Google#Chrome#Application#chrome.exe`,
  '    LastUsedTimeStart    REG_QWORD    0x1dd75db6d048487',
  '    LastUsedTimeStop    REG_QWORD    0x1dd75dcfdb615f4',
  '',
].join('\r\n');

describe('microphone registry parser', () => {
  it('finds the programs using the microphone now, by exe or package name only', () => {
    expect(parseMicRegistry(SAMPLE)).toEqual([
      { id: 'msteams', packaged: true },
      { id: 'zoom.exe', packaged: false },
    ]);
    // The user's folder name in the path is never kept.
    expect(JSON.stringify(parseMicRegistry(SAMPLE))).not.toContain('someone');
  });

  it('returns nothing for empty or unexpected output', () => {
    expect(parseMicRegistry('')).toEqual([]);
    expect(parseMicRegistry('ERROR: The system was unable to find the specified registry key or value.')).toEqual([]);
  });
});

describe('microphone call', () => {
  it('names the program, keeping Zoom and RingCentral as providers', () => {
    expect(micCall([{ id: 'msteams', packaged: true }], [], DEFAULT_SETTINGS)).toEqual({
      provider: 'other',
      detectedBy: 'microphone',
      title: 'Microphone in use by Microsoft Teams',
      app: 'Microsoft Teams',
    });
    // A known call app wins over a browser that also holds the microphone.
    expect(micCall([{ id: 'chrome.exe', packaged: false }, { id: 'zoom.exe', packaged: false }], [], DEFAULT_SETTINGS)).toMatchObject({ provider: 'zoom', app: 'Zoom' });
  });

  it('adds nothing when another method already sees a call (no double counting)', () => {
    const zoomWindow = { provider: 'zoom' as const, detectedBy: 'window' as const, title: 'Zoom Meeting' };
    expect(micCall([{ id: 'zoom.exe', packaged: false }], [zoomWindow], DEFAULT_SETTINGS)).toBeNull();
  });

  it('ignores excluded apps and this app', () => {
    const settings = mergeSettings({ excludedApps: ['Discord.exe'] });
    expect(micCall([{ id: 'discord.exe', packaged: false }], [], settings)).toBeNull();
    expect(micCall([{ id: 'activity monitor pro.exe', packaged: false }], [], settings)).toBeNull();
    expect(micCall([], [], settings)).toBeNull();
    // New Teams is a Store app ("msteams"): excluding its exe name, or the package name, both work.
    expect(micCall([{ id: 'msteams', packaged: true }], [], mergeSettings({ excludedApps: ['ms-teams.exe'] }))).toBeNull();
    expect(micCall([{ id: 'msteams', packaged: true }], [], mergeSettings({ excludedApps: ['msteams'] }))).toBeNull();
  });
});
