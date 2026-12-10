import { execFile } from 'child_process';
import { prettyProgramName, type OrgSettings } from '@shared';
import type { ActiveCall } from '../sessionManager';

/**
 * Windows records, per program, when it last started and stopped using the
 * microphone. A program whose LastUsedTimeStop is 0 (and start is not) is using
 * the microphone right now. Store apps are subkeys by package name; desktop
 * programs sit under NonPackaged, by exe path with "\" written as "#".
 */
export const MIC_REGISTRY_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone';

/** A program using the microphone now. */
export interface MicUser {
  /** Lower-case exe name ("zoom.exe") or Store package name without publisher id ("msteams"). Never a full path. */
  id: string;
  packaged: boolean;
}

const OWN_PROCESS = 'activity monitor pro.exe';

/**
 * Store apps are reported by package name, but admins exclude programs by exe name.
 * A package is excluded when its own name, or one of these exe names, is excluded.
 */
const PACKAGE_EXES: Record<string, string[]> = {
  msteams: ['ms-teams.exe', 'teams.exe'],
  '5319275a.whatsappdesktop': ['whatsapp.exe'],
};

const isZero = (hex: string | undefined) => !hex || /^0x0+$/i.test(hex);

/** Parse `reg query <MIC_REGISTRY_KEY> /s` output into the programs using the microphone now. */
export function parseMicRegistry(output: string): MicUser[] {
  const users: MicUser[] = [];
  const blocks = output.split(/\r?\n(?=HKEY_)/);
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const key = lines[0]?.trim() ?? '';
    const at = key.toLowerCase().indexOf('\\microphone\\');
    if (at < 0) continue;
    const sub = key.slice(at + '\\microphone\\'.length);
    const value = (name: string) => lines.find((l) => l.trim().startsWith(`${name} `))?.trim().split(/\s+/).pop();
    const start = value('LastUsedTimeStart');
    const stop = value('LastUsedTimeStop');
    if (start === undefined || isZero(start) || !isZero(stop)) continue;
    if (/^nonpackaged\\/i.test(sub)) {
      const path = sub.slice('NonPackaged\\'.length);
      const exe = path.split('#').pop()?.toLowerCase() ?? '';
      if (exe) users.push({ id: exe, packaged: false });
    } else if (!sub.includes('\\')) {
      // "MSTeams_8wekyb3d8bbwe" -> "msteams" (drop the 13-character publisher id).
      users.push({ id: sub.replace(/_[a-z0-9]{13}$/i, '').toLowerCase(), packaged: true });
    }
  }
  return users;
}

/** Programs using the microphone now (Windows only; [] elsewhere or on any error). */
export function readMicrophoneUsers(): Promise<MicUser[]> {
  if (process.platform !== 'win32') return Promise.resolve([]);
  return new Promise((resolve) => {
    execFile('reg.exe', ['query', MIC_REGISTRY_KEY, '/s'], { windowsHide: true, timeout: 4000, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      resolve(err ? [] : parseMicRegistry(String(stdout)));
    });
  });
}

/**
 * The call to record because the microphone is in use, if no other method sees a
 * call already (so one call is never counted twice). Excluded apps and this app
 * are ignored. Zoom and RingCentral keep their provider; anything else is 'other'
 * with the program's friendly name.
 */
export function micCall(users: MicUser[], otherCalls: ActiveCall[], settings: OrgSettings): ActiveCall | null {
  if (otherCalls.length > 0) return null;
  const excluded = new Set(settings.excludedApps.map((a) => a.toLowerCase()));
  const zoom = new Set(settings.callPatterns.zoomProcesses.map((s) => s.toLowerCase()));
  const rc = new Set(settings.callPatterns.ringcentralProcesses.map((s) => s.toLowerCase()));
  const isExcluded = (u: MicUser) => excluded.has(u.id) || (PACKAGE_EXES[u.id] ?? []).some((exe) => excluded.has(exe));
  const candidates = users.filter((u) => u.id !== OWN_PROCESS && !isExcluded(u));
  if (!candidates.length) return null;
  const rank = (u: MicUser) => (zoom.has(u.id) || rc.has(u.id) ? 0 : 1);
  const user = [...candidates].sort((a, b) => rank(a) - rank(b))[0];
  const provider = zoom.has(user.id) ? 'zoom' : rc.has(user.id) ? 'ringcentral' : 'other';
  const app = prettyProgramName(user.id);
  return { provider, detectedBy: 'microphone', title: `Microphone in use by ${app}`, app };
}
