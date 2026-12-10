import { net } from 'electron';

/**
 * The address checked for connectivity: the backend the app uploads to. Any HTTP
 * answer (even 404) means it can be reached. Session 3 switches this to the
 * company server's health URL.
 */
export const CONNECTIVITY_PROBE_URL = 'https://firestore.googleapis.com/';
const PROBE_TIMEOUT_MS = 8000;

/** True when the backend answers within 8 s. Uses Chromium's network stack, so the Windows proxy settings apply. */
export async function probeInternet(): Promise<boolean> {
  if (!net.isOnline()) return false; // no network adapter connected at all
  try {
    await net.fetch(CONNECTIVITY_PROBE_URL, { method: 'HEAD', headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    return true;
  } catch {
    return false;
  }
}
