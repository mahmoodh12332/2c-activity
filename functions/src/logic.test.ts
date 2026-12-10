import { describe, expect, it } from 'vitest';
import { appKilledMessage, isWithinWorkHours, minutesSinceStart, summaryKey, workDayKey, type WorkHours } from './logic';

const wh: WorkHours = { start: '09:00', end: '18:00', days: [1, 2, 3, 4, 5], timeZone: 'Asia/Karachi' };
// Monday 7 Dec 2026. Karachi is UTC+5.
const at = (h: number, m = 0, dayOfMonth = 7) => Date.UTC(2026, 11, dayOfMonth, h - 5, m);

describe('work hours (Asia/Karachi)', () => {
  it('is inside hours on a weekday between start and end', () => {
    expect(isWithinWorkHours(at(9, 0), wh)).toBe(true);
    expect(isWithinWorkHours(at(17, 59), wh)).toBe(true);
  });

  it('is outside hours before start, at end, and on weekends', () => {
    expect(isWithinWorkHours(at(8, 59), wh)).toBe(false);
    expect(isWithinWorkHours(at(18, 0), wh)).toBe(false);
    expect(isWithinWorkHours(at(10, 0, 12), wh)).toBe(false); // Saturday
    expect(isWithinWorkHours(at(10, 0, 13), wh)).toBe(false); // Sunday
  });

  it('counts minutes since work started', () => {
    expect(minutesSinceStart(at(9, 30), wh)).toBe(30);
    expect(minutesSinceStart(at(8, 0), wh)).toBe(-60);
  });

  it('uses the zone for the day key, not UTC', () => {
    // 02:00 Karachi on 8 Dec is still 7 Dec in UTC.
    expect(workDayKey(at(2, 0, 8), 'Asia/Karachi')).toBe('2026-12-08');
    expect(workDayKey(at(2, 0, 8), 'UTC')).toBe('2026-12-07');
  });

  it('sanitises summary keys', () => {
    expect(summaryKey('mail.google.com')).toBe('mail_google_com');
    expect(summaryKey(undefined)).toBe('unknown');
  });
});

describe('appKilledMessage', () => {
  it('names the person, the local time and the desktop detail', () => {
    const msg = appKilledMessage('Sara', 'Not running for about 6 min; restarted by the watchdog.', at(14, 5), 'Asia/Karachi');
    expect(msg).toBe("Sara's app was closed unexpectedly around 14:05. Not running for about 6 min; restarted by the watchdog.");
    expect(appKilledMessage('Sara', '', at(9, 0), 'Asia/Karachi')).toBe("Sara's app was closed unexpectedly around 09:00.");
    expect(appKilledMessage('Sara', 'x'.repeat(500), at(9, 0), 'Asia/Karachi').length).toBeLessThan(370);
  });
});
