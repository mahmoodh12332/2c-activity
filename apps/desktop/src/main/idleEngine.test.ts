import { beforeEach, describe, expect, it } from 'vitest';
import type { IdleWarning, TrackerState } from '@shared';
import { IDLE_POLL_MS, IdleEngine, type IdleLogoffReason, type IdleSettings } from './idleEngine';

/**
 * Idle engine tests with a fake clock: `tick(sec)` moves time forward one poll at a
 * time; `input()` is a keyboard/mouse event (Windows idle time back to 0).
 */
describe('IdleEngine', () => {
  let now: number;
  let lastInput: number;
  let poll: (() => void) | null;
  let settings: IdleSettings;
  let state: TrackerState;
  let call: boolean;
  let log: string[];
  let warnings: (IdleWarning | null)[];
  let logoffs: { reason: IdleLogoffReason; lastInputAt: number; idleStartAt: number | null }[];
  let idleAt: number[];
  let engine: IdleEngine;

  const T0 = Date.UTC(2026, 11, 7, 5, 0, 0);

  beforeEach(() => {
    now = T0;
    lastInput = T0;
    poll = null;
    settings = { idleThresholdSec: 300, logoffWarningSec: 60, callExemptionMaxMin: 120 };
    state = 'active';
    call = false;
    log = [];
    warnings = [];
    logoffs = [];
    idleAt = [];
    engine = new IdleEngine(
      {
        now: () => now,
        getIdleSeconds: () => Math.floor((now - lastInput) / 1000),
        setInterval: (fn) => {
          poll = fn;
          return 1;
        },
        clearInterval: () => {
          poll = null;
        },
        settings: () => settings,
        trackerState: () => state,
        hasCall: () => call,
      },
      {
        onIdle: (at) => {
          idleAt.push(at);
          log.push('idle');
          state = 'idle';
        },
        onActive: () => {
          log.push('active');
          state = 'active';
        },
        onInputIdle: () => undefined,
        onWarning: (w) => {
          warnings.push(w);
          log.push(w ? 'warn' : 'unwarn');
        },
        onLogoff: (reason, info) => {
          logoffs.push({ reason, ...info });
          log.push(`logoff:${reason}`);
          state = 'stopped';
        },
      },
    );
    engine.start();
  });

  /** Advance the fake clock `sec` seconds, polling every second like the real engine. */
  const tick = (sec: number) => {
    for (let i = 0; i < (sec * 1000) / IDLE_POLL_MS; i++) {
      now += IDLE_POLL_MS;
      poll?.();
    }
  };
  const input = () => {
    lastInput = now;
  };

  it('shows the warning at the threshold, idle back-dated to the last input', () => {
    tick(299);
    expect(log).toEqual([]);
    tick(1);
    expect(log).toEqual(['idle', 'warn']);
    expect(idleAt).toEqual([T0]);
    expect(warnings[0]).toEqual({ lastInputAt: T0, endsAt: T0 + 360_000 });
  });

  it('signs out when the countdown reaches zero, reporting the last input', () => {
    tick(300 + 59);
    expect(logoffs).toEqual([]);
    tick(1);
    expect(log).toEqual(['idle', 'warn', 'unwarn', 'logoff:timeout']);
    expect(logoffs[0]).toEqual({ reason: 'timeout', lastInputAt: T0, idleStartAt: T0 });
    expect(engine.running).toBe(false);
    tick(600);
    expect(logoffs).toHaveLength(1); // stops after signing out
  });

  it('any input during the warning cancels it; the idle stretch is kept as idle', () => {
    tick(330);
    input();
    tick(1);
    expect(log).toEqual(['idle', 'warn', 'unwarn', 'active']);
    tick(299);
    expect(logoffs).toEqual([]);
  });

  it('"Still here" cancels the warning even if Windows saw no input', () => {
    tick(320);
    engine.stillHere();
    expect(log).toEqual(['idle', 'warn', 'unwarn', 'active']);
    tick(60);
    expect(logoffs).toEqual([]);
    tick(240); // a full threshold after "Still here": warns again
    expect(log.filter((l) => l === 'warn')).toHaveLength(2);
  });

  it('a call postpones the warning up to the cap, counted from the last input', () => {
    call = true;
    tick(300 + 120 * 60 - 1);
    expect(log).toEqual([]);
    tick(1);
    expect(log).toEqual(['idle', 'warn']);
    // Idle starts when the exemption ran out, not at the last input: the call time counts as work.
    expect(idleAt[0]).toBe(T0 + (300 + 120 * 60 - 1) * 1000);
    tick(60);
    expect(logoffs[0].reason).toBe('timeout');
  });

  it('when a call ends without input, idle starts when the call ended', () => {
    call = true;
    tick(1200); // 20 min call, no input
    call = false;
    tick(1);
    expect(log).toEqual(['idle', 'warn']);
    expect(idleAt[0]).toBe(T0 + 1200 * 1000);
  });

  it('a call that starts during the warning (within the cap) cancels it', () => {
    tick(310);
    call = true;
    tick(1);
    expect(log).toEqual(['idle', 'warn', 'unwarn', 'active']);
  });

  it('cap 0: calls do not postpone anything', () => {
    settings = { ...settings, callExemptionMaxMin: 0 };
    call = true;
    tick(300);
    expect(log).toEqual(['idle', 'warn']);
  });

  it('lock and sleep sign out at once, from any state', () => {
    tick(10);
    engine.onLock();
    expect(logoffs[0]).toMatchObject({ reason: 'locked', lastInputAt: T0 + 10_000 - 10_000, idleStartAt: null });

    engine.start();
    state = 'paused';
    engine.onSleep();
    expect(logoffs[1].reason).toBe('sleep');

    engine.start();
    state = 'active';
    lastInput = now;
    tick(305); // in the warning
    engine.onLock();
    expect(logoffs[2]).toMatchObject({ reason: 'locked', idleStartAt: lastInput });
    expect(warnings.at(-1)).toBeNull();
  });

  it('does nothing while paused, and clears a warning when the user pauses', () => {
    state = 'paused';
    tick(3600);
    expect(log).toEqual([]);
    state = 'active';
    lastInput = now;
    tick(300);
    expect(log).toEqual(['idle', 'warn']);
    state = 'paused';
    tick(1);
    expect(log).toEqual(['idle', 'warn', 'unwarn']);
    tick(600);
    expect(logoffs).toEqual([]);
  });

  it('uses the admin settings live, with a 30-second minimum threshold', () => {
    settings = { ...settings, idleThresholdSec: 5, logoffWarningSec: 10 };
    tick(29);
    expect(log).toEqual([]);
    tick(1);
    expect(warnings[0]!.endsAt).toBe(now + 10_000);
    tick(10);
    expect(logoffs[0].reason).toBe('timeout');
  });

  it('warning length 0 signs out at the threshold', () => {
    settings = { ...settings, logoffWarningSec: 0 };
    tick(300);
    expect(log).toEqual(['idle', 'warn', 'unwarn', 'logoff:timeout']);
  });

  it('stop() hides an open warning and nothing fires afterwards', () => {
    tick(301);
    engine.stop();
    expect(warnings.at(-1)).toBeNull();
    engine.onLock();
    expect(logoffs).toEqual([]);
  });
});
