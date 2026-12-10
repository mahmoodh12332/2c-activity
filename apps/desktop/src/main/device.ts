import { randomUUID } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { hostname } from 'os';
import { join } from 'path';

export interface DeviceIdentity {
  /** Random id created once per Windows account on this computer (kept in the app-data folder). */
  id: string;
  /** Windows computer name, shown to admins. */
  name: string;
}

const FILE = 'device.json';
const ID_RE = /^[0-9a-f-]{36}$/i;

/**
 * This computer's id for session events and the admin devices list. The id is random
 * (never derived from hardware or the Windows user name) and survives restarts and
 * updates; uninstalling and deleting the app-data folder makes a new one.
 */
export function loadDevice(dir: string, name: string = hostname()): DeviceIdentity {
  const file = join(dir, FILE);
  try {
    if (existsSync(file)) {
      const saved = JSON.parse(readFileSync(file, 'utf8')) as { id?: unknown };
      if (typeof saved.id === 'string' && ID_RE.test(saved.id)) return { id: saved.id, name: cleanName(name) };
    }
  } catch {
    // Unreadable file: make a new id below.
  }
  const id = randomUUID();
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify({ id, createdAt: new Date().toISOString() }));
  } catch (err) {
    console.warn('[device] could not save the device id', err);
  }
  return { id, name: cleanName(name) };
}

function cleanName(name: string): string {
  return (name || 'Unknown computer').trim().slice(0, 64) || 'Unknown computer';
}
