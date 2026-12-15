import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { SessionUser } from '../../common/serverState';
import type { TokenPair } from './apiClient';

/** Electron `safeStorage` (Windows DPAPI), injected so tests can run without Electron. */
export interface Cipher {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

/** What is kept between app starts for the signed-in employee. */
export interface StoredSession {
  tokens: TokenPair;
  user: SessionUser;
  /** Which server and organization issued the tokens; a different client key means sign in again. */
  baseUrl: string;
  tenantId: string;
}

export const SESSION_FILE = 'session.bin';

/**
 * The access and refresh tokens, encrypted with DPAPI in this Windows user's app-data
 * folder. Without DPAPI (should not happen on Windows) nothing is written to disk:
 * the employee stays signed in until the app closes, and tokens are never stored in
 * plain text.
 */
export class TokenStore {
  private current: StoredSession | null = null;
  private readonly file: string;

  constructor(
    dir: string,
    private readonly cipher: Cipher,
  ) {
    this.file = join(dir, SESSION_FILE);
  }

  get session(): StoredSession | null {
    return this.current;
  }

  load(): StoredSession | null {
    this.current = null;
    if (!existsSync(this.file)) return null;
    try {
      if (!this.cipher.isEncryptionAvailable()) return null;
      const parsed = JSON.parse(this.cipher.decryptString(readFileSync(this.file))) as StoredSession;
      if (!parsed?.tokens?.refreshToken || !parsed?.tokens?.accessToken || !parsed?.user?.id) throw new Error('incomplete');
      this.current = parsed;
    } catch (err) {
      console.warn('[auth] stored session unreadable; sign in again', err instanceof Error ? err.message : err);
      this.clear();
    }
    return this.current;
  }

  /** Keep a new session (sign-in, refresh, consent) and write it at once, synchronously. */
  save(session: StoredSession): void {
    this.current = session;
    if (!this.cipher.isEncryptionAvailable()) {
      console.warn('[auth] DPAPI not available: the sign-in is kept in memory only');
      return;
    }
    try {
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, this.cipher.encryptString(JSON.stringify(session)));
      renameSync(tmp, this.file);
    } catch (err) {
      console.warn('[auth] could not save the sign-in', err instanceof Error ? err.message : err);
    }
  }

  /** Forget the session, in memory and on disk (synchronously: sleep and shutdown don't wait). */
  clear(): void {
    this.current = null;
    try {
      rmSync(this.file, { force: true });
    } catch (err) {
      console.warn('[auth] could not delete the stored sign-in', err instanceof Error ? err.message : err);
    }
  }
}
