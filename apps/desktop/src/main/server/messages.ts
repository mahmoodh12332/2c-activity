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
