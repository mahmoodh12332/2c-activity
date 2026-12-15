import { net } from 'electron';

const PROBE_TIMEOUT_MS = 8000;

/**
 * True when the company server answers within 8 s (Client-Session 2: was Firestore).
 * `url` is the API base URL from the install config (`https://…/api/v1`); any HTTP
 * answer, even 401 or 404, means it can be reached. No client key or token is sent.
 * Without a server address (no key yet), only the network adapter is checked.
 * Uses Chromium's network stack, so the Windows proxy settings apply.
 *
 * To agree with Dev 1: a `GET /health` in the contract (no key, 204) to probe instead.
 */
export async function probeServer(url: string | null): Promise<boolean> {
  if (!net.isOnline()) return false; // no network adapter connected at all
  if (!url) return true;
  try {
    await net.fetch(url, { method: 'HEAD', headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    return true;
  } catch {
    return false;
  }
}
