import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_FILE, TokenStore, type Cipher, type StoredSession } from './tokenStore';

/** Stand-in for DPAPI: reversible, and the stored bytes do not contain the plain text. */
const fakeDpapi = (available = true): Cipher => ({
  isEncryptionAvailable: () => available,
  encryptString: (s) => Buffer.from(Buffer.from(s, 'utf8').toString('base64').split('').reverse().join(''), 'utf8'),
  decryptString: (b) => Buffer.from(b.toString('utf8').split('').reverse().join(''), 'base64').toString('utf8'),
});

const session: StoredSession = {
  tokens: { accessToken: 'access-secret', accessExpiresAt: 2, refreshToken: 'refresh-secret', refreshExpiresAt: 3 },
  user: { id: 'u_1', displayName: 'Jane Doe', email: 'jane@example.com', consentVersionAccepted: 4 },
  baseUrl: 'https://api.test/api/v1',
  tenantId: 't_2chealth',
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'amp-tokens-'));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('TokenStore', () => {
  it('keeps the session encrypted on disk and reads it back after a restart', () => {
    new TokenStore(dir, fakeDpapi()).save(session);
    const raw = readFileSync(join(dir, SESSION_FILE), 'utf8');
    expect(raw).not.toContain('refresh-secret');
    expect(raw).not.toContain('access-secret');
    const again = new TokenStore(dir, fakeDpapi());
    expect(again.load()).toEqual(session);
    expect(again.session).toEqual(session);
  });

  it('deletes the file on clear', () => {
    const store = new TokenStore(dir, fakeDpapi());
    store.save(session);
    store.clear();
    expect(store.session).toBeNull();
    expect(existsSync(join(dir, SESSION_FILE))).toBe(false);
    expect(new TokenStore(dir, fakeDpapi()).load()).toBeNull();
  });

  it('never writes tokens in plain text when DPAPI is not available', () => {
    const store = new TokenStore(dir, fakeDpapi(false));
    store.save(session);
    expect(store.session).toEqual(session);
    expect(existsSync(join(dir, SESSION_FILE))).toBe(false);
  });

  it('drops an unreadable file', () => {
    writeFileSync(join(dir, SESSION_FILE), 'garbage');
    const store = new TokenStore(dir, fakeDpapi());
    expect(store.load()).toBeNull();
    expect(existsSync(join(dir, SESSION_FILE))).toBe(false);
  });
});
