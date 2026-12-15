import { ApiError } from './apiClient';

/** Plain sentences for the employee; the server's own `message` is for logs only. */

const UNREACHABLE = "Can't reach the server. Check your internet connection and try again.";

function waitText(sec: number | null): string {
  if (!sec) return 'Wait a few minutes';
  const min = Math.ceil(sec / 60);
  return min <= 1 ? 'Wait a minute' : `Wait ${min} minutes`;
}

export function loginErrorMessage(err: unknown, orgName: string): string {
  if (!(err instanceof ApiError)) return 'Sign-in failed. Please try again.';
  if (err.unreachable) return UNREACHABLE;
  switch (err.code) {
    case 'invalid_credentials':
      return 'Username or password is incorrect.';
    case 'user_disabled':
      return 'Your account is disabled. Contact your administrator.';
    case 'upstream_unavailable':
      return `${orgName || 'Your organization'} sign-in is not available right now. Try again in a few minutes.`;
    case 'rate_limited':
      return `Too many sign-in attempts. ${waitText(err.retryAfterSec)} and try again.`;
    case 'invalid_client_key':
    case 'client_key_revoked':
      return 'This computer is not set up for an organization. Contact your IT team.';
    default:
      return 'Sign-in failed. Please try again.';
  }
}

export function clientKeyErrorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Could not check the key. Please try again.';
  if (err.unreachable) return "Can't reach the server at this address. Check the address and your internet connection.";
  switch (err.code) {
    case 'invalid_client_key':
      return 'The server does not recognise this key. Check it with your IT team.';
    case 'client_key_revoked':
      return 'This key has been revoked. Ask your IT team for the current key.';
    case 'rate_limited':
      return `Too many attempts. ${waitText(err.retryAfterSec)} and try again.`;
    default:
      return 'The server could not check the key. Please try again later.';
  }
}

/** The "Upload problem: …" line of the timer window (records stay queued and are sent later). */
export function uploadErrorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return 'upload failed; trying again later.';
  if (err.unreachable) return "can't reach the server; records are kept on this computer and sent later.";
  switch (err.code) {
    case 'rate_limited':
      return 'the server asked the app to wait; uploading again shortly.';
    case 'unauthorized':
    case 'forbidden':
    case 'user_disabled':
      return 'not signed in on the server; records are sent after the next sign-in.';
    case 'invalid_client_key':
    case 'client_key_revoked':
      return 'this computer is not set up for an organization.';
    default:
      return `the server could not take the records (${err.code}); trying again later.`;
  }
}

export function consentErrorMessage(err: unknown): string {
  if (err instanceof ApiError && err.unreachable) return 'Could not save your consent. Check your connection and try again.';
  return 'Could not save your consent. Please try again.';
}

/**
 * EOD report messages. `what`: loading a report or the list, saving one, loading the
 * day's activity, or the check at Stop / Sign out.
 */
export function eodErrorMessage(err: unknown, what: 'load' | 'save' | 'day' | 'check'): string {
  const unreachable = err instanceof ApiError && err.unreachable;
  if (what === 'check') {
    return unreachable
      ? "Can't reach the server to check today's report. You can sign out now and write the report later (within 7 days)."
      : "The server could not check today's report. You can sign out now and write the report later (within 7 days).";
  }
  if (what === 'day') {
    return unreachable
      ? "Can't reach the server: only the activity still waiting on this computer is shown."
      : "The server's activity for this day could not be loaded: only the activity still waiting on this computer is shown.";
  }
  if (unreachable) {
    return what === 'save'
      ? "Can't reach the server, so the report was not saved. Your text is kept in this window; try again when you are online."
      : "Can't reach the server. Check your internet connection and try again.";
  }
  if (!(err instanceof ApiError)) return what === 'save' ? 'The report could not be saved. Please try again.' : 'Could not load the report. Please try again.';
  switch (err.code) {
    case 'eod_locked':
      return 'This day can no longer be edited: reports can be written or changed for today and the 6 days before.';
    case 'version_conflict':
      return 'This report was saved meanwhile on another computer. Compare the two versions, merge them, then save again.';
    case 'validation_failed':
      return 'The server did not accept the report. Check that every task has a title and its minutes, then save again.';
    case 'rate_limited':
      return `The server asked the app to wait. ${waitText(err.retryAfterSec)} and try again.`;
    case 'unauthorized':
    case 'forbidden':
    case 'user_disabled':
      return 'You are not signed in on the server any more. Sign in again.';
    default:
      return what === 'save' ? `The report could not be saved (${err.code}). Please try again.` : `Could not load the report (${err.code}). Please try again.`;
  }
}
