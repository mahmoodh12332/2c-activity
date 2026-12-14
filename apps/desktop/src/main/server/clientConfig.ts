import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';

/**
 * The install config (Q28): which organization this computer belongs to and where
 * the server is. The installer writes `C:\ProgramData\Activity Monitor Pro\client.json`
 * (IT can pass the key as an installer option, Client-Session 4). If it is missing,
 * the app asks for the key once on first start and saves it.
 *
 *   { "clientKey": "…", "baseUrl": "https://…/api/v1" }
 *
 * The client key identifies an organization; it is not a password, but it is still
 * never written to the app log.
 */
export interface ClientConfig {
  clientKey: string;
  /** Normalised: no trailing slash. */
  baseUrl: string;
}

export const CLIENT_CONFIG_FILE = 'client.json';

/**
 * Built-in server address for installed builds when `client.json` has none.
 * Empty until DevOps 1 gives the production URL (`https://{existing url}/api/v1`);
 * until then the address must come from `client.json` or the first-start screen.
 */
export const PRODUCTION_API_BASE_URL = '';

/** Dev builds talk to the local mock API (`npm run mock-api -w apps/desktop`). */
export const DEV_API_BASE_URL = 'http://127.0.0.1:4010/api/v1';

/** `C:\ProgramData\Activity Monitor Pro`, shared by every Windows user of the computer. */
export function machineConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  return join(env.ProgramData || env.PROGRAMDATA || 'C:\\ProgramData', 'Activity Monitor Pro');
}

const KEY_RE = /^[\x21-\x7e]{8,200}$/;

/** A client key as typed or pasted: trimmed; printable ASCII without spaces, 8–200 characters. */
export function cleanClientKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim();
  return KEY_RE.test(key) ? key : null;
}

/**
 * Check and normalise a server address. HTTPS is required, except for this computer
 * (localhost / 127.0.0.1) so the dev mock works: an employee's password goes to this
 * address.
 */
export function cleanBaseUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return url.toString().replace(/\/+$/, '');
}

export interface ClientConfigStoreOptions {
  /** Machine-wide folder (ProgramData), written by the installer. Read first. */
  machineDir: string;
  /** This Windows user's app-data folder: fallback when ProgramData cannot be written. */
  userDir: string;
  /** Used when the file has no `baseUrl`. */
  defaultBaseUrl: string;
}

export class ClientConfigStore {
  constructor(private readonly opts: ClientConfigStoreOptions) {}

  get defaultBaseUrl(): string {
    return this.opts.defaultBaseUrl;
  }

  /**
   * The newer of the two files wins (the user file is only written when ProgramData
   * could not be, e.g. a revoked key the installer wrote; a later reinstall with a new
   * key makes the machine file newer again). A file without a usable key is ignored.
   */
  load(): ClientConfig | null {
    let best: { config: ClientConfig; mtime: number } | null = null;
    for (const dir of [this.opts.machineDir, this.opts.userDir]) {
      const config = this.read(join(dir, CLIENT_CONFIG_FILE));
      if (config && (!best || config.mtime > best.mtime)) best = config;
    }
    return best?.config ?? null;
  }

  private read(file: string): { config: ClientConfig; mtime: number } | null {
    if (!existsSync(file)) return null;
    try {
      // The installer may write a UTF-8 BOM.
      const parsed = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as { clientKey?: unknown; baseUrl?: unknown };
      const clientKey = cleanClientKey(parsed.clientKey);
      if (!clientKey) {
        console.warn(`[config] ${file} has no valid client key; ignored`);
        return null;
      }
      const baseUrl = parsed.baseUrl === undefined || parsed.baseUrl === '' ? cleanBaseUrl(this.opts.defaultBaseUrl) : cleanBaseUrl(parsed.baseUrl);
      if (!baseUrl) {
        console.warn(`[config] ${file} has no usable server address (https required); ignored`);
        return null;
      }
      return { config: { clientKey, baseUrl }, mtime: statSync(file).mtimeMs };
    } catch (err) {
      console.warn(`[config] could not read ${file}`, err instanceof Error ? err.message : err);
      return null;
    }
  }

  /**
   * Save the key typed on the first-start screen: to ProgramData if this user may
   * write there (so other Windows users of the computer get it too), otherwise to the
   * user's app-data folder. Returns the file written.
   */
  save(config: ClientConfig): string {
    // The address the key was checked against is always written, so a later change of
    // the built-in address cannot point this key at another server.
    const body = JSON.stringify({ clientKey: config.clientKey, baseUrl: config.baseUrl, savedAt: new Date().toISOString() }, null, 2);
    let lastErr: unknown = null;
    for (const dir of [this.opts.machineDir, this.opts.userDir]) {
      const file = join(dir, CLIENT_CONFIG_FILE);
      try {
        mkdirSync(dirname(file), { recursive: true });
        const tmp = `${file}.tmp`;
        writeFileSync(tmp, body);
        renameSync(tmp, file);
        return file;
      } catch (err) {
        lastErr = err;
        console.warn(`[config] could not write ${file}`, err instanceof Error ? err.message : err);
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Could not save the client key');
  }
}
