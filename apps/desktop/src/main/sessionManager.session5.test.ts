import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, mergeSettings, type QueueItem } from '@shared';
import { SessionManager, type WindowSnapshot } from './sessionManager';
import { DayTimer, type SavedTimer } from './dayTimer';
import type { LocalQueue } from './queue';

function fakeQueue() {
  const items: QueueItem[] = [];
  const q = { push: (x: QueueItem[]) => items.push(...x), get size() { return items.length; } };
  return { items, queue: q as unknown as LocalQueue };
}

const code: WindowSnapshot = { appName: 'Visual Studio Code', processName: 'code.exe', exePath: 'C:/code.exe', title: 'index.ts' };
const zoom = { provider: 'zoom' as const, detectedBy: 'window' as const, title: 'Zoom Meeting' };
const device = { id: '11111111-2222-3333-4444-555555555555', name: 'FRONTDESK-07' };
const of = (items: QueueItem[], col: QueueItem['collection']) => items.filter((i) => i.collection === col).map((i) => i.data as unknown as Record<string, unknown>);

describe('SessionManager: Session 5 sign-outs, timer and device', () => {
  let items: QueueItem[];
  let sm: SessionManager;
  let saved: SavedTimer | null;
  const store = { load: () => saved, save: (t: SavedTimer) => (saved = { ...t }) };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 7, 10, 0, 0));
    saved = null;
    const f = fakeQueue();
    items = f.items;
    sm = new SessionManager(f.queue, new DayTimer(store));
    sm.setDevice(device);
  });
  afterEach(() => {
    sm.stop();
    vi.useRealTimers();
  });

  const advance = (sec: number) => vi.advanceTimersByTime(sec * 1000);
  const events = () => of(items, 'app_events');
  const at = (h: number, m: number) => new Date(2026, 11, 7, h, m, 0).getTime();

  it('automatic sign-out: the idle time is discarded and the timeout is a period from the last input', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    sm.onWindow(code);
    advance(120); // works until 10:02
    advance(300); // no input until the 5-minute threshold (10:07)
    sm.onIdleChange(true, at(10, 2)); // idle engine: idle since the last input
    advance(60); // the 60 s warning runs out
    sm.endSession('timeout', 'No input since 10:02');

    expect(of(items, 'application_logs').map((a) => a.durationSec)).toEqual([120]);
    expect(of(items, 'activities').some((a) => a.type === 'idle')).toBe(false); // discarded, not saved as idle
    const timeout = events().at(-1)!;
    expect(timeout).toMatchObject({ type: 'session_timeout', startedAt: at(10, 2), endedAt: at(10, 8), durationSec: 360, detail: 'No input since 10:02' });
    expect(timeout).toMatchObject({ deviceId: device.id, deviceName: device.name });
    expect(sm.getStatus()).toMatchObject({ state: 'stopped', sessionStartedAt: null, warning: null });
    expect(sm.getStatus().timer).toMatchObject({ workedMs: 120_000, mode: null });
  });

  it('cuts calls at the start of the discarded idle time', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    sm.onCalls([zoom]);
    advance(600); // call exemption covered these 10 minutes
    sm.onIdleChange(true, Date.now()); // exemption ran out now
    advance(60);
    sm.endSession('timeout', 'x');
    expect(of(items, 'calls')[0]).toMatchObject({ provider: 'zoom', durationSec: 600 });
  });

  it('lock and sleep end the session at once, keeping the time up to that moment', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    sm.onWindow(code);
    advance(90);
    sm.endSession('locked', 'The screen was locked');
    expect(of(items, 'application_logs')[0].durationSec).toBe(90);
    expect(events().at(-1)).toMatchObject({ type: 'session_locked', durationSec: 0, detail: 'The screen was locked', deviceName: device.name });

    sm.start('u1', DEFAULT_SETTINGS);
    sm.pause('Lunch');
    advance(600);
    sm.endSession('sleep', 'The computer went to sleep');
    expect(of(items, 'activities').filter((a) => a.type === 'pause').at(-1)).toMatchObject({ durationSec: 600, reason: 'Lunch' });
    expect(events().at(-1)!.type).toBe('session_sleep');
  });

  it('records each kind of sign-out with its own event type, and nothing when not running', () => {
    const kinds = [
      ['signed_out', 'signed_out'],
      ['remote', 'session_ended_remotely'],
      ['device_revoked', 'device_revoked'],
      ['os_logoff', 'session_os_logoff'],
    ] as const;
    for (const [reason, type] of kinds) {
      sm.start('u1', DEFAULT_SETTINGS);
      advance(5);
      sm.endSession(reason, reason);
      expect(events().at(-1)!.type).toBe(type);
    }
    const before = items.length;
    sm.endSession('remote', 'again');
    expect(items.length).toBe(before);
  });

  it('timer: counts work and breaks, never idle, and keeps today\'s totals across a sign-out', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    expect(sm.getStatus().sessionStartedAt).toBe(at(10, 0));
    advance(30 * 60); // work 10:00-10:30
    sm.pause('Break');
    advance(15 * 60); // break 10:30-10:45
    sm.resume();
    advance(10 * 60); // work 10:45-10:55
    let t = sm.getStatus().timer;
    expect(t).toMatchObject({ day: '2026-12-07', workedMs: 30 * 60_000, breakMs: 15 * 60_000, mode: 'work', since: at(10, 45) });

    advance(5 * 60); // 10:55-11:00 without input
    sm.onIdleChange(true, at(10, 55));
    advance(60);
    sm.onIdleChange(false, Date.now()); // "Still here": the idle stretch stays idle, not work
    t = sm.getStatus().timer;
    expect(t.workedMs).toBe(40 * 60_000);

    sm.endSession('signed_out', 'Stop');
    expect(saved).toMatchObject({ uid: 'u1', day: '2026-12-07', workedMs: 40 * 60_000, breakMs: 15 * 60_000 });
    sm.start('u1', DEFAULT_SETTINGS); // same person, same day: continues
    expect(sm.getStatus().timer.workedMs).toBe(40 * 60_000);
    sm.endSession('signed_out', 'Stop');
    sm.start('u2', DEFAULT_SETTINGS); // someone else on this computer: from zero
    expect(sm.getStatus().timer).toMatchObject({ workedMs: 0, breakMs: 0, mode: 'work' });
  });

  it('timer starts from zero at local midnight', () => {
    vi.setSystemTime(new Date(2026, 11, 7, 23, 50, 0));
    sm.start('u1', DEFAULT_SETTINGS);
    advance(20 * 60); // 23:50 -> 00:10
    const t = sm.getStatus().timer;
    expect(t.day).toBe('2026-12-08');
    expect(t.workedMs + (Date.now() - (t.since ?? Date.now()))).toBe(10 * 60_000);
  });

  it('adds the device to every app event, including events for a previous user', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    sm.recordPastEvent('u9', 'app_killed', 'killed', Date.now() - 60_000);
    for (const e of events()) expect(e).toMatchObject({ deviceId: device.id, deviceName: device.name });
  });

  it('activity level off: no input seconds on records; turning it on starts measuring', () => {
    const input = (sec: number) => {
      for (let i = 0; i < sec; i++) {
        sm.onInputSample(Date.now());
        advance(1);
      }
    };
    sm.start('u1', mergeSettings({ trackActivityLevel: false }));
    sm.onWindow(code);
    input(30);
    sm.onWindow(null);
    const first = of(items, 'activities').find((a) => a.type === 'app')!;
    expect(first).not.toHaveProperty('activeSec');
    expect(first).not.toHaveProperty('activeMinutes');

    sm.updateSettings(DEFAULT_SETTINGS);
    sm.onWindow(code);
    input(20);
    sm.onWindow(null);
    expect(of(items, 'activities').filter((a) => a.type === 'app').at(-1)).toMatchObject({ activeSec: 20 });
  });

  it('shows the idle warning in the status', () => {
    sm.start('u1', DEFAULT_SETTINGS);
    sm.setWarning({ lastInputAt: at(9, 55), endsAt: at(10, 1) });
    expect(sm.getStatus().warning).toEqual({ lastInputAt: at(9, 55), endsAt: at(10, 1) });
    sm.setWarning(null);
    expect(sm.getStatus().warning).toBeNull();
  });
});
