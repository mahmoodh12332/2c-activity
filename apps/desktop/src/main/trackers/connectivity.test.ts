import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectivityMonitor, PROBE_EVERY_MS, WAKE_GRACE_MS } from './connectivity';
import { ActivitySampler } from './activitySampler';

const fakeTimers = () => ({
  setInterval: (fn: () => void, ms: number) => setInterval(fn, ms),
  clearInterval: (h: unknown) => clearInterval(h as NodeJS.Timeout),
  now: () => Date.now(),
});

describe('ConnectivityMonitor', () => {
  let up: boolean;
  let changes: [boolean, number][];
  let mon: ConnectivityMonitor;
  const t0 = new Date(2026, 11, 7, 10, 0, 0).getTime();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(t0);
    up = true;
    changes = [];
    mon = new ConnectivityMonitor((online, at) => changes.push([online, at]), { ...fakeTimers(), probe: async () => up });
  });
  afterEach(() => {
    mon.stop();
    vi.useRealTimers();
  });

  /** Run the next scheduled check(s) and let the probe promise settle. */
  const next = async (n = 1) => {
    for (let i = 0; i < n; i++) await vi.advanceTimersByTimeAsync(PROBE_EVERY_MS);
  };

  it('declares an outage after two failed checks, dated from the first, and reports the return', async () => {
    mon.start();
    await vi.advanceTimersByTimeAsync(0);
    up = false;
    await next(); // first failure at t0 + 15 s: could be a blip
    expect(changes).toEqual([]);
    await next(); // second failure: outage
    expect(changes).toEqual([[false, t0 + PROBE_EVERY_MS]]);
    expect(mon.isOnline).toBe(false);
    await next(3); // still down: no repeats
    up = true;
    await next();
    expect(changes).toEqual([
      [false, t0 + PROBE_EVERY_MS],
      [true, t0 + 6 * PROBE_EVERY_MS],
    ]);
  });

  it('ignores a single failed check', async () => {
    mon.start();
    up = false;
    await next();
    up = true;
    await next(2);
    expect(changes).toEqual([]);
  });

  it('gives the network time to come back after the PC wakes up', async () => {
    mon.start();
    await vi.advanceTimersByTimeAsync(0);
    mon.onWake();
    up = false;
    await vi.advanceTimersByTimeAsync(WAKE_GRACE_MS - 1000); // Wi-Fi still connecting
    expect(changes).toEqual([]);
    up = true;
    await next(2);
    expect(changes).toEqual([]);
  });

  it('treats a probe that throws as a failure, and stops reporting after stop()', async () => {
    let calls = 0;
    mon = new ConnectivityMonitor((online, at) => changes.push([online, at]), {
      ...fakeTimers(),
      probe: async () => {
        calls++;
        throw new Error('boom');
      },
    });
    mon.start();
    await next();
    expect(changes).toHaveLength(1);
    mon.stop();
    const before = calls;
    await next(3);
    expect(calls).toBe(before);
  });
});

describe('ActivitySampler', () => {
  afterEach(() => vi.useRealTimers());

  it('reports a second as active only when there was input in the last second', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 7, 10, 0, 0));
    const idle = [0, 0, 3, 1, 0];
    const active: number[] = [];
    const sampler = new ActivitySampler((at) => active.push(at), { ...fakeTimers(), getIdleSeconds: () => idle.shift() ?? 99 });
    sampler.start();
    vi.advanceTimersByTime(7000);
    sampler.stop();
    const start = new Date(2026, 11, 7, 10, 0, 0).getTime();
    expect(active).toEqual([start + 1000, start + 2000, start + 5000]);
  });
});
