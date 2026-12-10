import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadDevice } from './device';

describe('loadDevice', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'amp-device-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('creates a random id once and keeps it', () => {
    const a = loadDevice(dir, 'PC-1');
    const b = loadDevice(dir, 'PC-1');
    expect(a.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(b.id).toBe(a.id);
    expect(a.name).toBe('PC-1');
  });

  it('replaces an unreadable file with a new id, and cleans the name', () => {
    writeFileSync(join(dir, 'device.json'), 'not json');
    const d = loadDevice(dir, '   ');
    expect(d.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(d.name).toBe('Unknown computer');
  });
});
