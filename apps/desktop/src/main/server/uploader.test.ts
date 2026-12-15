import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueueItem } from '@shared';

// The real encrypted queue, with Electron replaced: plain files in a temp folder.
vi.mock('electron', () => ({
  app: { getPath: () => process.env.AMP_TEST_USERDATA },
  safeStorage: { isEncryptionAvailable: () => false },
}));

import { LocalQueue } from '../queue';
import { ApiClient, type TokenPair, type TokenSource } from './apiClient';
import { BATCH_MAX, MAX_BATCHES_PER_RUN, NUDGE_GAP_MS, Uploader, type UploadResult } from './uploader';
import { apiError, fakeServer, type FakeCall } from './testServer';

const T0 = new Date(2026, 11, 16, 10, 0, 0).getTime();
const config = { clientKey: 'ck_test_12345678', baseUrl: 'https://api.test/api/v1' };

function item(n: number, uid = 'u_1'): QueueItem {
  return {
    id: `id-${uid}-${n}`,
    collection: n % 2 ? 'activities' : 'app_events',
    uid,
    queuedAt: T0,
    data: { day: '2026-12-16', startedAt: T0, endedAt: T0 + 1000, durationSec: 1, tz: 'Asia/Karachi', type: 'app', label: `Secret patient title ${n}` },
  } as QueueItem;
}

function source(n = 1): TokenSource & { pair: TokenPair } {
  const s = {
    pair: { accessToken: `access-${n}`, accessExpiresAt: T0 + 3_600_000, refreshToken: `refresh-${n}`, refreshExpiresAt: T0 + 86_400_000 },
    get: () => s.pair,
    refreshed: vi.fn(),
    refused: vi.fn(),
  };
  return s;
}

/** Answer every id as accepted (or as the test says). */
const acceptAll = (c: FakeCall) => ({ status: 200, body: { accepted: (c.body as { items: { id: string }[] }).items.map((i) => i.id), duplicate: [], rejected: [] } });

let dir: string;
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  dir = mkdtempSync(join(tmpdir(), 'amp-upload-'));
  process.env.AMP_TEST_USERDATA = dir;
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

function setup(opts: { signedIn?: string | null; interval?: number } = {}) {
  const server = fakeServer();
  const queue = new LocalQueue();
  const stored = source(1);
  const api = new ApiClient({
    fetch: server.fetch,
    config: () => config,
    appVersion: '0.3.0',
    getTokens: () => stored.pair,
    onRefreshed: () => undefined,
    onSessionRefused: () => undefined,
  });
  const results: UploadResult[] = [];
  const signedIn = opts.signedIn === undefined ? 'u_1' : opts.signedIn;
  const uploader = new Uploader({
    queue,
    ingest: (body, o) => api.ingest(body, o),
    deviceId: 'dev-1',
    target: () => (signedIn ? { uid: signedIn, tokens: stored } : null),
    intervalSec: () => opts.interval ?? 60,
    onResult: (r) => results.push(r),
  });
  return { server, queue, uploader, results, stored };
}

const ingestCalls = (server: ReturnType<typeof fakeServer>) => server.callsTo('POST /ingest');
const sentIds = (c: FakeCall) => (c.body as { items: { id: string }[] }).items.map((i) => i.id);

describe('Uploader: POST /ingest', () => {
  it('sends the signed-in user\'s records with the device id and the token, without uid or queuedAt', async () => {
    const { server, queue, uploader, results } = setup();
    server.on('POST /ingest', acceptAll);
    queue.push([item(1), item(2), item(1, 'u_other')]);
    const r = await uploader.upload();
    expect(r).toMatchObject({ ok: true, stored: 2, complete: true });
    const [call] = ingestCalls(server);
    expect(call.headers.authorization).toBe('Bearer access-1');
    expect(call.headers['x-client-key']).toBe('ck_test_12345678');
    const body = call.body as { deviceId: string; items: Record<string, unknown>[] };
    expect(body.deviceId).toBe('dev-1');
    expect(body.items).toHaveLength(2);
    expect(Object.keys(body.items[0]).sort()).toEqual(['collection', 'data', 'id']);
    expect(queue.size).toBe(1); // the other user's record waits for that user
    expect(results).toEqual([r]);
  });

  it('sends batches of at most 500', async () => {
    const { server, queue, uploader } = setup();
    server.on('POST /ingest', acceptAll);
    queue.push(Array.from({ length: 1200 }, (_, n) => item(n)));
    const r = await uploader.upload();
    expect(ingestCalls(server).map((c) => sentIds(c).length)).toEqual([BATCH_MAX, BATCH_MAX, 200]);
    expect(r).toMatchObject({ ok: true, stored: 1200, complete: true });
    expect(queue.size).toBe(0);
  });

  it(`stops after ${MAX_BATCHES_PER_RUN} batches in one run; the rest goes next time`, async () => {
    const { server, queue, uploader } = setup();
    server.on('POST /ingest', acceptAll);
    queue.push(Array.from({ length: BATCH_MAX * MAX_BATCHES_PER_RUN + 1 }, (_, n) => item(n)));
    const r = await uploader.upload();
    expect(ingestCalls(server)).toHaveLength(MAX_BATCHES_PER_RUN);
    expect(r.complete).toBe(false);
    expect(queue.size).toBe(1);
  });

  it('removes accepted and duplicate ids; logs and drops rejected ones without their content; keeps ids not answered', async () => {
    const { server, queue, uploader } = setup();
    server.on('POST /ingest', () => ({
      status: 200,
      body: { accepted: ['id-u_1-1'], duplicate: ['id-u_1-2'], rejected: [{ id: 'id-u_1-3', code: 'validation_failed', message: 'bad durationSec' }] },
    }));
    queue.push([item(1), item(2), item(3), item(4)]);
    const r = await uploader.upload();
    expect(r).toMatchObject({ stored: 2, rejected: 1, complete: false });
    expect(queue.take('u_1', 10).map((i) => i.id)).toEqual(['id-u_1-4']);
    const logged = warn.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(logged).toContain('id-u_1-3');
    expect(logged).toContain('validation_failed');
    expect(logged).not.toContain('Secret patient');
    expect(logged).not.toContain('bad durationSec');
  });

  it('keeps everything on any other answer and reports a plain error', async () => {
    const { server, queue, uploader, results } = setup();
    server.on('POST /ingest', () => apiError(503, 'server_error'));
    queue.push([item(1), item(2)]);
    const r = await uploader.upload();
    expect(r.ok).toBe(false);
    expect(r.error).toContain('server_error');
    expect(queue.take('u_1', 10)).toHaveLength(2); // released, not stuck in flight
    expect(results).toHaveLength(1);
  });

  it('is offline-safe: nothing leaves the queue while the server cannot be reached', async () => {
    const { server, queue, uploader } = setup();
    server.setOffline(true);
    queue.push([item(1)]);
    const r = await uploader.upload();
    expect(r).toMatchObject({ ok: false, error: "can't reach the server; records are kept on this computer and sent later." });
    server.setOffline(false);
    server.on('POST /ingest', acceptAll);
    expect(await uploader.upload()).toMatchObject({ ok: true, stored: 1 });
    expect(queue.size).toBe(0);
  });

  it('waits for Retry-After after rate_limited', async () => {
    const { server, queue, uploader } = setup();
    server.on('POST /ingest', () => apiError(429, 'rate_limited', { 'Retry-After': '120' }));
    queue.push([item(1)]);
    await uploader.upload();
    server.on('POST /ingest', acceptAll);
    expect((await uploader.upload()).ok).toBe(false);
    expect(ingestCalls(server)).toHaveLength(1);
    vi.setSystemTime(T0 + 121_000);
    expect((await uploader.upload()).ok).toBe(true);
    expect(ingestCalls(server)).toHaveLength(2);
  });

  it('runs one upload at a time', async () => {
    const { server, queue, uploader } = setup();
    let answer!: () => void;
    server.on('POST /ingest', (c) => new Promise((resolve) => (answer = () => resolve(acceptAll(c)))));
    queue.push([item(1)]);
    const a = uploader.upload();
    const b = uploader.upload();
    await vi.advanceTimersByTimeAsync(0);
    answer();
    expect(await a).toBe(await b);
    expect(ingestCalls(server)).toHaveLength(1);
  });
});

describe('Uploader: timer and nudges', () => {
  it('uploads at once when started, then every syncIntervalSec', async () => {
    const { server, queue, uploader } = setup({ interval: 30 });
    server.on('POST /ingest', acceptAll);
    queue.push([item(1)]);
    uploader.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(ingestCalls(server)).toHaveLength(1);
    queue.push([item(2)]);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(ingestCalls(server)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ingestCalls(server)).toHaveLength(2);
    uploader.stop();
    queue.push([item(3)]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(ingestCalls(server)).toHaveLength(2);
  });

  it('keeps a sane interval when the setting is out of range', async () => {
    const { server, queue, uploader } = setup({ interval: 1 });
    server.on('POST /ingest', acceptAll);
    uploader.start();
    await vi.advanceTimersByTimeAsync(0);
    queue.push([item(1)]);
    await vi.advanceTimersByTimeAsync(14_000);
    expect(ingestCalls(server)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ingestCalls(server)).toHaveLength(1);
  });

  it('keeps the timer going while nobody is signed in, and uploads nothing', async () => {
    const { server, queue, uploader } = setup({ signedIn: null });
    server.on('POST /ingest', acceptAll);
    queue.push([item(1)]);
    uploader.start();
    await vi.advanceTimersByTimeAsync(180_000);
    expect(ingestCalls(server)).toHaveLength(0);
  });

  it('uploads early on a nudge, at most every 10 s', async () => {
    const { server, queue, uploader } = setup();
    server.on('POST /ingest', acceptAll);
    uploader.start();
    await vi.advanceTimersByTimeAsync(0); // first run: empty queue
    queue.push([item(1)]);
    uploader.nudge();
    await vi.advanceTimersByTimeAsync(0);
    expect(ingestCalls(server)).toHaveLength(0); // the run a moment ago counts
    await vi.advanceTimersByTimeAsync(NUDGE_GAP_MS);
    uploader.nudge();
    await vi.advanceTimersByTimeAsync(0);
    expect(ingestCalls(server)).toHaveLength(1);
  });
});

describe('Uploader: the last upload before a sign-out', () => {
  it('uses the given user and tokens', async () => {
    const { server, queue, uploader } = setup({ signedIn: null });
    server.on('POST /ingest', acceptAll);
    queue.push([item(1, 'u_9'), item(2)]);
    const r = await uploader.upload({ uid: 'u_9', tokens: source(9) }, Date.now() + 5000);
    expect(r).toMatchObject({ ok: true, stored: 1, complete: true });
    expect(ingestCalls(server)[0].headers.authorization).toBe('Bearer access-9');
    expect(queue.size).toBe(1);
  });

  it('waits for a run in progress, then sends what is left', async () => {
    const { server, queue, uploader } = setup();
    let answer!: () => void;
    server.on('POST /ingest', (c) => new Promise((resolve) => (answer = () => resolve(acceptAll(c)))));
    queue.push([item(1)]);
    void uploader.upload();
    await vi.advanceTimersByTimeAsync(0);
    queue.push([item(2)]);
    const last = uploader.upload(undefined, Date.now() + 5000);
    await vi.advanceTimersByTimeAsync(10);
    answer(); // first run
    await vi.advanceTimersByTimeAsync(10);
    answer(); // the last upload
    expect(await last).toMatchObject({ ok: true, stored: 1 });
    expect(ingestCalls(server).map(sentIds)).toEqual([['id-u_1-1'], ['id-u_1-2']]);
    expect(queue.size).toBe(0);
  });

  it('gives up at the deadline; the records stay queued', async () => {
    const { server, queue, uploader } = setup();
    server.on('POST /ingest', () => new Promise(() => undefined)); // never answers
    queue.push([item(1)]);
    const last = uploader.upload(undefined, Date.now() + 5000);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await last).toMatchObject({ ok: false, complete: false });
    await vi.advanceTimersByTimeAsync(1000); // the request's own timeout (what was left of the 5 s)
    expect(queue.take('u_1', 10)).toHaveLength(1);
  });
});
