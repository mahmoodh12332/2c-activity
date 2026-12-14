import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIENT_CONFIG_FILE, ClientConfigStore, cleanBaseUrl, cleanClientKey, machineConfigDir } from './clientConfig';

let root: string;
let machineDir: string;
let userDir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'amp-config-'));
  machineDir = join(root, 'ProgramData', 'Activity Monitor Pro');
  userDir = join(root, 'AppData');
  mkdirSync(userDir, { recursive: true });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const store = (defaultBaseUrl = 'https://activity.example.com/api/v1') => new ClientConfigStore({ machineDir, userDir, defaultBaseUrl });

function writeConfig(dir: string, body: unknown, mtimeSec?: number): void {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, CLIENT_CONFIG_FILE);
  writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body));
  if (mtimeSec) utimesSync(file, mtimeSec, mtimeSec);
}

describe('client key and server address checks', () => {
  it('accepts a printable key without spaces, trimmed', () => {
    expect(cleanClientKey('  ck_live_1234567890  ')).toBe('ck_live_1234567890');
    expect(cleanClientKey('short')).toBeNull();
    expect(cleanClientKey('has a space in it')).toBeNull();
    expect(cleanClientKey(42)).toBeNull();
  });

  it('requires https, except on this computer (dev mock)', () => {
    expect(cleanBaseUrl('https://activity.example.com/api/v1/')).toBe('https://activity.example.com/api/v1');
    expect(cleanBaseUrl('http://activity.example.com/api/v1')).toBeNull();
    expect(cleanBaseUrl('http://127.0.0.1:4010/api/v1')).toBe('http://127.0.0.1:4010/api/v1');
    expect(cleanBaseUrl('http://localhost:4010/api/v1')).toBe('http://localhost:4010/api/v1');
    expect(cleanBaseUrl('https://user:pw@activity.example.com/api')).toBeNull();
    expect(cleanBaseUrl('https://activity.example.com/api?x=1')).toBeNull();
    expect(cleanBaseUrl('not a url')).toBeNull();
    expect(cleanBaseUrl('')).toBeNull();
  });

  it('puts the machine file in ProgramData', () => {
    expect(machineConfigDir({ ProgramData: 'C:\\ProgramData' })).toBe(join('C:\\ProgramData', 'Activity Monitor Pro'));
  });
});

describe('ClientConfigStore', () => {
  it('reads the installer file from ProgramData (with a BOM, default server address)', () => {
    writeConfig(machineDir, '\uFEFF{"clientKey":"ck_test_12345678"}');
    expect(store().load()).toEqual({ clientKey: 'ck_test_12345678', baseUrl: 'https://activity.example.com/api/v1' });
  });

  it('uses the server address from the file when given', () => {
    writeConfig(machineDir, { clientKey: 'ck_test_12345678', baseUrl: 'https://test.example.com/api/v1/' });
    expect(store().load()?.baseUrl).toBe('https://test.example.com/api/v1');
  });

  it('returns null without a file, or with a file that has no usable key or address', () => {
    expect(store().load()).toBeNull();
    writeConfig(machineDir, { clientKey: 'x' });
    expect(store().load()).toBeNull();
    writeConfig(machineDir, { clientKey: 'ck_test_12345678', baseUrl: 'http://insecure.example.com' });
    expect(store().load()).toBeNull();
    writeConfig(machineDir, '{not json');
    expect(store().load()).toBeNull();
  });

  it('has no server address when there is no built-in one and the file names none', () => {
    writeConfig(machineDir, { clientKey: 'ck_test_12345678' });
    expect(store('').load()).toBeNull();
  });

  it('prefers the newer file when both exist', () => {
    writeConfig(machineDir, { clientKey: 'ck_machine_1234' }, 1_700_000_000);
    writeConfig(userDir, { clientKey: 'ck_user_12345678' }, 1_700_000_100);
    expect(store().load()?.clientKey).toBe('ck_user_12345678');
    writeConfig(machineDir, { clientKey: 'ck_reinstalled_1' }, 1_700_000_200);
    expect(store().load()?.clientKey).toBe('ck_reinstalled_1');
  });

  it('saves the key and the address it was checked against to ProgramData', () => {
    const file = store().save({ clientKey: 'ck_test_12345678', baseUrl: 'https://activity.example.com/api/v1' });
    expect(file).toBe(join(machineDir, CLIENT_CONFIG_FILE));
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    expect(saved.clientKey).toBe('ck_test_12345678');
    expect(saved.baseUrl).toBe('https://activity.example.com/api/v1');
    expect(store().load()).toEqual({ clientKey: 'ck_test_12345678', baseUrl: 'https://activity.example.com/api/v1' });
  });

  it("falls back to the user's folder when ProgramData cannot be written", () => {
    // A file where the folder should be: creating the folder fails, like a folder this user may not write to.
    mkdirSync(join(root, 'ProgramData'), { recursive: true });
    writeFileSync(machineDir, 'not a folder');
    const file = store().save({ clientKey: 'ck_test_12345678', baseUrl: 'https://other.example.com/api/v1' });
    expect(file).toBe(join(userDir, CLIENT_CONFIG_FILE));
    expect(existsSync(file)).toBe(true);
    expect(store().load()).toEqual({ clientKey: 'ck_test_12345678', baseUrl: 'https://other.example.com/api/v1' });
  });
});
