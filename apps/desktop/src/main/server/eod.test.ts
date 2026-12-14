import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, type QueueItem } from '@shared';
import type { EodContent, EodResponse } from '../../common/contract';
import type { SessionUser } from '../../common/serverState';
import { ApiClient } from './apiClient';
import { conflictLatest, EodService, FORCE_SIGN_OUT_MS, SIGN_OUT_CHECK_TIMEOUT_MS } from './eod';
import { apiError, fakeServer } from './testServer';

const NOW = 1_797_200_000_000;
const TODAY = '2026-12-14';
const USER: SessionUser = { id: 'u_1', displayName: 'Jane Doe', email: 'jane@example.com', consentVersionAccepted: 4 };
const CONTENT: EodContent = { tasks: [{ title: 'Called 12 patients', minutes: 120, notes: '' }], roadblocks: '', tomorrowPlan: 'Audit', notes: '' };

function eod(version: number, content: EodContent = CONTENT, day = TODAY): EodResponse {
  return { day, version, savedAt: NOW - 1000, editable: true, content };
}

function setup(opts: { user?: SessionUser | null; queue?: QueueItem[] } = {}) {
  const server = fakeServer();
  let now = NOW;
  const state = { user: opts.user === undefined ? USER : opts.user };
  const timeouts: (number | undefined)[] = [];
  const api = new ApiClient({
    fetch: server.fetch,
    config: () => ({ clientKey: 'ck_test_12345678', baseUrl: 'https://api.test/api/v1' }),
    appVersion: '0.3.0',
    now: () => now,
    getTokens: () => (state.user ? { accessToken: 'access-1', accessExpiresAt: NOW + 3_600_000, refreshToken: 'refresh-1', refreshExpiresAt: NOW + 86_400_000 } : null),
    onRefreshed: () => undefined,
    onSessionRefused: () => undefined,
  });
  const getEod = api.getEod.bind(api);
  api.getEod = (day, o) => {
    timeouts.push(o?.timeoutMs);
    return getEod(day, o);
  };
  const service = new EodService({
    api,
    user: () => state.user,
    queueItems: () => opts.queue ?? [],
    today: () => TODAY,
    addDays,
    now: () => now,
  });
  return { server, service, state, timeouts, advance: (ms: number) => (now += ms) };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('EodService.list', () => {
  it('asks for today and the 6 days before and fills every day', async () => {
    const { server, service } = setup();
    server.on('GET /me/eod?from=2026-12-08&to=2026-12-14', () => ({
      status: 200,
      body: { days: [{ day: TODAY, status: 'saved', version: 3, savedAt: NOW, editable: true }, { day: '2026-12-13', status: 'missing', editable: true }] },
    }));
    const l = await service.list();
    expect(l.today).toBe(TODAY);
    expect(l.error).toBeUndefined();
    expect(l.days).toHaveLength(7);
    expect(l.days[0]).toEqual({ day: TODAY, status: 'saved', version: 3, savedAt: NOW, editable: true });
    expect(l.days[1]).toEqual({ day: '2026-12-13', status: 'missing', editable: true });
    expect(l.days[6]).toEqual({ day: '2026-12-08', status: 'missing', editable: true }); // not in the answer
  });

  it('offline: the 7 days from this computer clock, status unknown, with a message', async () => {
    const { server, service } = setup();
    server.setOffline(true);
    const l = await service.list();
    expect(l.days.map((d) => d.status)).toEqual(Array(7).fill('unknown'));
    expect(l.error).toMatch(/Can't reach the server/);
  });
});

describe('EodService.load', () => {
  it('returns the latest version, or null for a day without a report', async () => {
    const { server, service } = setup();
    server.on(`GET /me/eod/${TODAY}`, () => ({ status: 200, body: eod(2) }));
    server.on('GET /me/eod/2026-12-13', () => apiError(404, 'not_found'));
    expect(await service.load(TODAY)).toEqual({ ok: true, day: TODAY, eod: eod(2), editable: true });
    expect(await service.load('2026-12-13')).toEqual({ ok: true, day: '2026-12-13', eod: null, editable: true });
  });

  it('older days are read-only even if the server says editable', async () => {
    const { server, service } = setup();
    server.on('GET /me/eod/2026-12-01', () => ({ status: 200, body: eod(1, CONTENT, '2026-12-01') }));
    server.on('GET /me/eod/2026-11-30', () => apiError(404, 'not_found'));
    expect(await service.load('2026-12-01')).toMatchObject({ ok: true, editable: false });
    expect(await service.load('2026-11-30')).toMatchObject({ ok: true, eod: null, editable: false });
  });

  it('refuses bad days and reports errors in plain words', async () => {
    const { server, service } = setup();
    expect(await service.load('../settings')).toEqual({ ok: false, error: 'Not a valid day.' });
    server.on(`GET /me/eod/${TODAY}`, () => apiError(500, 'server_error'));
    expect(await service.load(TODAY)).toEqual({ ok: false, error: 'Could not load the report (server_error). Please try again.' });
    expect(server.calls).toHaveLength(1);
  });
});

describe('EodService.save', () => {
  it('sends the cleaned content with baseVersion and returns the new version', async () => {
    const { server, service } = setup();
    server.on(`PUT /me/eod/${TODAY}`, (c) => ({ status: 200, body: eod(4, (c.body as { content: EodContent }).content) }));
    const res = await service.save(TODAY, 3, { ...CONTENT, tasks: [...CONTENT.tasks, { title: '', minutes: 0, notes: '' }], tomorrowPlan: 'Audit  ' });
    expect(res).toEqual({ ok: true, eod: eod(4) });
    expect(server.callsTo(`PUT /me/eod/${TODAY}`)[0].body).toEqual({ baseVersion: 3, content: CONTENT });
  });

  it('checks the content first and never sends an invalid report or a day outside the window', async () => {
    const { server, service } = setup();
    expect(await service.save(TODAY, 0, { ...CONTENT, tasks: [] })).toMatchObject({ ok: false, kind: 'invalid', error: expect.stringMatching(/at least one task/) });
    expect(await service.save('2026-12-07', 0, CONTENT)).toMatchObject({ ok: false, kind: 'locked' });
    expect(await service.save('2026-12-15', 0, CONTENT)).toMatchObject({ ok: false, kind: 'locked' });
    expect(server.calls).toHaveLength(0);
  });

  it('version_conflict: returns the newer version from error.details', async () => {
    const { server, service } = setup();
    const theirs = eod(5, { ...CONTENT, notes: 'From the laptop' });
    server.on(`PUT /me/eod/${TODAY}`, () => ({ status: 409, body: { error: { code: 'version_conflict', message: 'latest is 5', details: { latest: theirs } } } }));
    const res = await service.save(TODAY, 3, CONTENT);
    expect(res).toMatchObject({ ok: false, kind: 'conflict', latest: theirs, error: expect.stringMatching(/another computer/) });
    expect(server.calls).toHaveLength(1);
  });

  it('version_conflict without the EOD in the body: loads it', async () => {
    const { server, service } = setup();
    server.on(`PUT /me/eod/${TODAY}`, () => apiError(409, 'version_conflict'));
    server.on(`GET /me/eod/${TODAY}`, () => ({ status: 200, body: eod(6) }));
    expect(await service.save(TODAY, 3, CONTENT)).toMatchObject({ ok: false, kind: 'conflict', latest: { version: 6 } });
  });

  it('eod_locked, validation_failed and offline become plain messages', async () => {
    const { server, service } = setup();
    server.on(`PUT /me/eod/${TODAY}`, () => apiError(403, 'eod_locked'));
    expect(await service.save(TODAY, 0, CONTENT)).toMatchObject({ ok: false, kind: 'locked', error: expect.stringMatching(/6 days before/) });
    server.on(`PUT /me/eod/${TODAY}`, () => apiError(400, 'validation_failed'));
    expect(await service.save(TODAY, 0, CONTENT)).toMatchObject({ ok: false, kind: 'invalid' });
    server.setOffline(true);
    expect(await service.save(TODAY, 0, CONTENT)).toMatchObject({ ok: false, kind: 'error', error: expect.stringMatching(/not saved/) });
  });

  it('signed out: nothing is sent', async () => {
    const { server, service } = setup({ user: null });
    expect(await service.save(TODAY, 0, CONTENT)).toMatchObject({ ok: false, kind: 'error' });
    expect(server.calls).toHaveLength(0);
  });
});

describe('conflictLatest', () => {
  it('finds the EOD in details.latest, details.eod or details itself', () => {
    expect(conflictLatest({ latest: eod(2) })?.version).toBe(2);
    expect(conflictLatest({ eod: eod(3) })?.version).toBe(3);
    expect(conflictLatest(eod(4))?.version).toBe(4);
    expect(conflictLatest({ latest: null })).toBeNull();
    expect(conflictLatest(undefined)).toBeNull();
  });
});

describe('EodService.day', () => {
  const queued: QueueItem = {
    id: 'q1',
    collection: 'activities',
    uid: 'u_1',
    queuedAt: NOW,
    data: { day: TODAY, type: 'app', label: 'Word', startedAt: NOW - 60_000, endedAt: NOW, durationSec: 60 },
  };

  it('adds the queued records to the server day', async () => {
    const { server, service } = setup({ queue: [queued] });
    server.on(`GET /me/days/${TODAY}`, () => ({
      status: 200,
      body: { day: TODAY, totals: { app: 100, browser: 0, call: 0, idle: 0, pause: 0 }, firstStartedAt: NOW - 600_000, lastEndedAt: NOW - 500_000, apps: [], sites: [], calls: [], timeline: [] },
    }));
    const v = await service.day(TODAY);
    expect(v.totals.app).toBe(160);
    expect(v.pendingRecords).toBe(1);
    expect(v.error).toBeUndefined();
  });

  it('server unreachable: the queued records only, with a message; not_found is an empty day', async () => {
    const { server, service } = setup({ queue: [queued] });
    server.setOffline(true);
    const v = await service.day(TODAY);
    expect(v.totals.app).toBe(60);
    expect(v.error).toMatch(/only the activity still waiting on this computer/);
    server.setOffline(false);
    server.on(`GET /me/days/${TODAY}`, () => apiError(404, 'not_found'));
    expect((await service.day(TODAY)).error).toBeUndefined();
  });
});

describe('EodService.checkBeforeSignOut', () => {
  it('done when today has a report (short timeout); missing on not_found', async () => {
    const { server, service, timeouts } = setup();
    server.on(`GET /me/eod/${TODAY}`, () => apiError(404, 'not_found'));
    expect(await service.checkBeforeSignOut()).toEqual({ result: 'missing', day: TODAY });
    server.on(`GET /me/eod/${TODAY}`, () => ({ status: 200, body: eod(1) }));
    expect(await service.checkBeforeSignOut()).toEqual({ result: 'done' });
    expect(timeouts).toEqual([SIGN_OUT_CHECK_TIMEOUT_MS, SIGN_OUT_CHECK_TIMEOUT_MS]);
  });

  it('done without a call once today was saved from this computer', async () => {
    const { server, service } = setup();
    server.on(`PUT /me/eod/${TODAY}`, () => ({ status: 200, body: eod(1) }));
    await service.save(TODAY, 0, CONTENT);
    server.setOffline(true);
    expect(await service.checkBeforeSignOut()).toEqual({ result: 'done' });
  });

  it('unreachable or a server error: may sign out anyway, for a short time and only this user', async () => {
    const { server, service, state, advance } = setup();
    expect(service.mayForceSignOut()).toBe(false);
    server.setOffline(true);
    expect(await service.checkBeforeSignOut()).toMatchObject({ result: 'unreachable', message: expect.stringMatching(/Can't reach the server/) });
    expect(service.mayForceSignOut()).toBe(true);
    advance(FORCE_SIGN_OUT_MS + 1);
    expect(service.mayForceSignOut()).toBe(false);

    server.setOffline(false);
    server.on(`GET /me/eod/${TODAY}`, () => apiError(503, 'server_error'));
    expect(await service.checkBeforeSignOut()).toMatchObject({ result: 'unreachable', message: expect.stringMatching(/could not check/) });
    expect(service.mayForceSignOut()).toBe(true);
    state.user = { ...USER, id: 'u_2' };
    expect(service.mayForceSignOut()).toBe(false);
  });

  it('nobody signed in', async () => {
    const { service } = setup({ user: null });
    expect(await service.checkBeforeSignOut()).toEqual({ result: 'not_signed_in' });
  });
});

describe('EodService drafts', () => {
  it('kept per user and day in memory, cleared by a save', async () => {
    const { server, service, state } = setup();
    const typing: EodContent = { ...CONTENT, tasks: [{ title: 'Half typed ', minutes: 15, notes: '' }, { title: '', minutes: 0, notes: '' }] };
    service.setDraft(TODAY, typing);
    expect(service.draft(TODAY)).toEqual(typing); // kept as typed
    state.user = { ...USER, id: 'u_2' };
    expect(service.draft(TODAY)).toBeNull(); // another employee never sees it
    state.user = USER;
    server.on(`PUT /me/eod/${TODAY}`, () => ({ status: 200, body: eod(1) }));
    await service.save(TODAY, 0, CONTENT);
    expect(service.draft(TODAY)).toBeNull();
    service.setDraft(TODAY, typing);
    service.setDraft(TODAY, null);
    expect(service.draft(TODAY)).toBeNull();
  });
});
