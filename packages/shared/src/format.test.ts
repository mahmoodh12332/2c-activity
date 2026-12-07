import { describe, expect, it } from 'vitest';
import { addDays, domainOf, formatClock, formatDuration, summaryKey, timeInZone } from './format';
import { DEFAULT_SETTINGS, mergeSettings } from './constants';

describe('format helpers', () => {
  it('formats durations', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(59)).toBe('59s');
    expect(formatDuration(125)).toBe('2m');
    expect(formatDuration(3725)).toBe('1h 2m');
    expect(formatClock(3725)).toBe('01:02:05');
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('extracts domains', () => {
    expect(domainOf('https://www.github.com/x?y=1')).toBe('github.com');
    expect(domainOf('chrome://newtab')).toBe('newtab');
    expect(domainOf('not a url')).toBe('');
  });

  it('makes Firestore-safe summary keys', () => {
    expect(summaryKey('github.com')).toBe('github_com');
    expect(summaryKey('')).toBe('unknown');
  });

  it('formats times in a given zone', () => {
    const ms = Date.UTC(2026, 11, 7, 7, 30, 0); // 07:30 UTC
    expect(timeInZone(ms, 'Asia/Karachi')).toBe('12:30');
    expect(timeInZone(ms, 'UTC')).toBe('07:30');
  });
});

describe('mergeSettings', () => {
  it('fills fields missing from older settings documents', () => {
    const s = mergeSettings({ idleThresholdSec: 120, callPatterns: { zoomProcesses: ['zoom.exe'] } as never });
    expect(s.idleThresholdSec).toBe(120);
    expect(s.workHours).toEqual(DEFAULT_SETTINGS.workHours);
    expect(s.callPatterns.ringcentralWebHosts.length).toBeGreaterThan(0);
    expect(s.allowQuit).toBe(true);
  });
});
