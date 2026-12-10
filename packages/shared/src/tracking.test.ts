import { describe, expect, it } from 'vitest';
import { activityLevel, callDetectedByLabel, callProviderLabel, formatLevel, outagesFromEvents, prettyProgramName, sumActivity } from './tracking';

describe('activity level', () => {
  it('turns active seconds into a percentage, or null when nothing was measured', () => {
    expect(activityLevel(30, 60)).toBe(50);
    expect(activityLevel(0, 600)).toBe(0);
    expect(activityLevel(70, 60)).toBe(100);
    expect(activityLevel(10, 0)).toBeNull();
    expect(formatLevel(64)).toBe('64%');
    expect(formatLevel(null)).toBe('-');
  });

  it('sums only measured focus records, leaving calls and older records out', () => {
    const sum = sumActivity([
      { type: 'app', durationSec: 600, activeSec: 300 },
      { type: 'browser', durationSec: 200, activeSec: 100 },
      { type: 'call', durationSec: 900, activeSec: 50 }, // runs alongside focus time
      { type: 'app', durationSec: 1000 }, // recorded before Session 4: no measurement
      { type: 'idle', durationSec: 300 },
    ]);
    expect(sum).toEqual({ activeSec: 400, trackedSec: 800 });
    expect(activityLevel(sum.activeSec, sum.trackedSec)).toBe(50);
  });
});

describe('call labels', () => {
  it('names providers, microphone programs and detection methods', () => {
    expect(callProviderLabel('zoom')).toBe('Zoom');
    expect(callProviderLabel('other', 'Microsoft Teams')).toBe('Microsoft Teams');
    expect(callProviderLabel('other')).toBe('Other');
    expect(callDetectedByLabel('microphone')).toBe('Microphone in use');
    expect(prettyProgramName('MSTeams')).toBe('Microsoft Teams');
    expect(prettyProgramName('chrome.exe')).toBe('Google Chrome');
    expect(prettyProgramName('obs64.exe')).toBe('Obs64');
    expect(prettyProgramName('Contoso.Dialer')).toBe('Dialer');
  });
});

describe('internet outages', () => {
  it('lists finished outages and lost events whose end was never recorded', () => {
    const t = Date.UTC(2026, 11, 7, 5, 0, 0);
    const out = outagesFromEvents([
      { id: 'a', type: 'internet_lost', startedAt: t, endedAt: t, durationSec: 0 },
      { id: 'b', type: 'internet_outage', startedAt: t, endedAt: t + 120_000, durationSec: 120, detail: 'Connection restored' },
      { id: 'c', type: 'signed_in', startedAt: t + 1000, endedAt: t + 1000, durationSec: 0 },
      { id: 'd', type: 'internet_lost', startedAt: t + 3_600_000, endedAt: t + 3_600_000, durationSec: 0 },
    ]);
    expect(out).toEqual([
      { id: 'b', startedAt: t, endedAt: t + 120_000, durationSec: 120, detail: 'Connection restored' },
      { id: 'd', startedAt: t + 3_600_000, endedAt: null, durationSec: null, detail: expect.stringContaining('End not recorded') },
    ]);
  });
});
