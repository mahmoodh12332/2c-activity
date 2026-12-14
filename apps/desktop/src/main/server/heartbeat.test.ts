import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveStatus } from '@shared';
import type { HeartbeatRequest } from '../../common/contract';
import { ApiError, type CallOptions } from './apiClient';
import { HEARTBEAT_EVERY_MS, Heartbeat, STATE_CHANGE_DELAY_MS, userStatus } from './heartbeat';

const T0 = 1_797_200_000_000;

function liveStatus(over: Partial<LiveStatus> = {}): LiveStatus {
  return {
    state: 'active',
    current: 'Google Chrome - emr.2chealth.com',
    currentSince: T0,
    activeCalls: [],
    online: true,
    pauseReason: null,
    sessionStartedAt: T0 - 3_600_000,
    timer: { day: '2026-12-16', workMs: 0, breakMs: 0, mode: 'work', since: T0 } as unknown as LiveStatus['timer'],
    warning: null,
    queueSize: 0,
    extensionConnected: false,
    lastSyncAt: null,
    lastSyncError: null,
    ...over,
  };
}

function setup() {
  let status = liveStatus();
  const sent: { body: HeartbeatRequest; opts: CallOptions }[] = [];
  const versions: number[] = [];
  let reply: () => Promise<{ settingsVersion: number; serverTime: number }> = async () => ({ settingsVersion: 7, serverTime: T0 });
  const hb = new Heartbeat({
    send: (body, opts) => {
      sent.push({ body, opts });
      return reply();
    },
    status: () => status,
    device: { id: 'dev-1', name: 'PC-123' },
    appVersion: '0.3.0',
    timeZone: () => 'Asia/Karachi',
    onSettingsVersion: (v) => versions.push(v),
  });
  return {
    hb,
    sent,
    versions,
    setStatus: (s: Partial<LiveStatus>) => (status = liveStatus(s)),
    setReply: (r: typeof reply) => (reply = r),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Heartbeat', () => {
  it('maps the tracker state to the server status', () => {
    expect(userStatus('active')).toBe('active');
    expect(userStatus('idle')).toBe('idle');
    expect(userStatus('paused')).toBe('paused');
    expect(userStatus('stopped')).toBe('offline');
  });

  it('sends the contract body at once and then every 60 s, and passes on the settings version', async () => {
    const { hb, sent, versions } = setup();
    hb.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toEqual({
      deviceId: 'dev-1',
      deviceName: 'PC-123',
      appVersion: '0.3.0',
      timeZone: 'Asia/Karachi',
      status: 'active',
      currentActivity: 'Google Chrome - emr.2chealth.com',
      pauseReason: null,
      sessionStartedAt: T0 - 3_600_000,
    });
    expect(versions).toEqual([7]);
    await vi.advanceTimersByTimeAsync(HEARTBEAT_EVERY_MS);
    expect(sent).toHaveLength(2);
    hb.stop();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_EVERY_MS * 3);
    expect(sent).toHaveLength(2);
  });

  it('sends once shortly after a burst of state changes, with the pause reason', async () => {
    const { hb, sent, setStatus } = setup();
    hb.start();
    await vi.advanceTimersByTimeAsync(0);
    setStatus({ state: 'paused', pauseReason: 'Lunch', current: 'Paused · Lunch' });
    hb.stateChanged();
    hb.stateChanged();
    await vi.advanceTimersByTimeAsync(STATE_CHANGE_DELAY_MS);
    expect(sent).toHaveLength(2);
    expect(sent[1].body).toMatchObject({ status: 'paused', pauseReason: 'Lunch' });
  });

  it('ignores state changes while not started (signed out)', async () => {
    const { hb, sent } = setup();
    hb.stateChanged();
    await vi.advanceTimersByTimeAsync(STATE_CHANGE_DELAY_MS * 2);
    expect(sent).toHaveLength(0);
  });

  it('sends the newest state right after a call in flight, not two at once', async () => {
    const { hb, sent, setReply, setStatus } = setup();
    let answer!: () => void;
    setReply(() => new Promise((resolve) => (answer = () => resolve({ settingsVersion: 7, serverTime: T0 }))));
    hb.start();
    await vi.advanceTimersByTimeAsync(0);
    setStatus({ state: 'idle' });
    hb.stateChanged();
    await vi.advanceTimersByTimeAsync(STATE_CHANGE_DELAY_MS);
    expect(sent).toHaveLength(1);
    answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(2);
    expect(sent[1].body.status).toBe('idle');
  });

  it('keeps going after a failure, logging it once', async () => {
    const { hb, sent, setReply } = setup();
    setReply(() => Promise.reject(new ApiError(0, 'network_error', 'offline')));
    hb.start();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_EVERY_MS * 2);
    expect(sent).toHaveLength(3);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it('says "offline" at sign-out, with the tokens it is given', async () => {
    const { hb, sent, setStatus } = setup();
    setStatus({ state: 'stopped', current: null, sessionStartedAt: null });
    const tokens = { get: () => null, refreshed: () => undefined, refused: () => undefined };
    await hb.sendOffline({ tokens, timeoutMs: 5000 });
    expect(sent[0].body).toMatchObject({ status: 'offline', currentActivity: null, pauseReason: null, sessionStartedAt: null });
    expect(sent[0].opts).toEqual({ tokens, timeoutMs: 5000 });
  });
});
