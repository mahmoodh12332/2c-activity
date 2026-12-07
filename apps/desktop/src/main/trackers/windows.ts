import { basename } from 'path';

/** Minimal shape of a get-windows result that we use. */
export interface OsWindow {
  /** Native window handle (HWND on Windows). */
  id: number;
  title: string;
  owner: { name: string; path: string; processId: number };
}

type GetWindows = {
  activeWindow: () => Promise<OsWindow | undefined>;
  openWindows: () => Promise<OsWindow[]>;
};

let mod: GetWindows | null = null;

/** get-windows is ESM-only; load it lazily from the CommonJS main bundle. */
async function lib(): Promise<GetWindows> {
  if (!mod) mod = (await import('get-windows')) as unknown as GetWindows;
  return mod;
}

export async function getActiveWindow(): Promise<OsWindow | undefined> {
  try {
    return await (await lib()).activeWindow();
  } catch (err) {
    console.warn('[windows] activeWindow failed', err);
    return undefined;
  }
}

export async function getOpenWindows(): Promise<OsWindow[]> {
  try {
    return await (await lib()).openWindows();
  } catch (err) {
    console.warn('[windows] openWindows failed', err);
    return [];
  }
}

export function processNameOf(w: OsWindow): string {
  return basename(w.owner.path || w.owner.name || '').toLowerCase();
}
