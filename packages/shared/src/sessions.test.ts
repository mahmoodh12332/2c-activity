import { describe, expect, it } from 'vitest';
import { EVENT_LABELS, SESSION_EVENT_GROUPS, afterHoursSec, eventLabel, isSessionEvent, offlineReasonLabel, signedOutNotice } from './sessions';
import type { WorkHours } from './types';

const wh: WorkHours = { start: '09:00', end: '18:00', days: [1, 2, 3, 4, 5], timeZone: 'Asia/Karachi' }; // UTC+5, no DST
// 2026-12-07 is a Monday. 09:00 Karachi = 04:00 UTC.
const pkt = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+05:00`);

describe('afterHoursSec (Q5)', () => {
  it('counts nothing inside work hours', () => {
    expect(afterHoursSec(pkt('2026-12-07', '10:00'), pkt('2026-12-07', '11:00'), wh)).toBe(0);
  });

  it('counts the part before start and after end', () => {
    expect(afterHoursSec(pkt('2026-12-07', '08:30'), pkt('2026-12-07', '09:30'), wh)).toBe(1800);
    expect(afterHoursSec(pkt('2026-12-07', '17:50'), pkt('2026-12-07', '18:20'), wh)).toBe(1200);
  });

  it('counts a whole weekend day as after hours', () => {
    expect(afterHoursSec(pkt('2026-12-12', '10:00'), pkt('2026-12-12', '12:00'), wh)).toBe(7200); // Saturday
  });

  it('handles a record that crosses midnight into a workday', () => {
    // Sunday 23:30 -> Monday 09:30: 30 min Sunday + 9 h Monday before 09:00 = 9.5 h outside.
    expect(afterHoursSec(pkt('2026-12-06', '23:30'), pkt('2026-12-07', '09:30'), wh)).toBe(9.5 * 3600);
  });

  it('uses the work-hours time zone, not the computer zone', () => {
    const ny: WorkHours = { ...wh, timeZone: 'America/New_York' };
    // 10:00-11:00 Karachi on Monday = 00:00-01:00 New York: outside.
    expect(afterHoursSec(pkt('2026-12-07', '10:00'), pkt('2026-12-07', '11:00'), ny)).toBe(3600);
  });

  it('falls back to UTC for an unknown zone instead of throwing', () => {
    expect(() => afterHoursSec(0, 3_600_000, { ...wh, timeZone: 'Not/AZone' })).not.toThrow();
  });
});

describe('session event helpers', () => {
  it('labels every event type and every sign-out reason', () => {
    for (const t of Object.keys(EVENT_LABELS)) expect(eventLabel(t)).not.toBe('');
    expect(eventLabel('session_timeout')).toBe('Signed out: no activity');
    expect(eventLabel('something_new')).toBe('something_new');
    expect(offlineReasonLabel('locked')).toBe('Signed out: screen locked');
    expect(offlineReasonLabel('weird')).toBeNull();
    expect(signedOutNotice('timeout', 5)).toContain('5 minutes');
  });

  it('keeps pauses out of the Sessions tab but includes internet events', () => {
    expect(isSessionEvent('tracking_paused')).toBe(false);
    expect(isSessionEvent('internet_outage')).toBe(true);
    expect(isSessionEvent('app_killed')).toBe(true);
    const all = SESSION_EVENT_GROUPS.find((g) => g.key === 'all')!.types;
    for (const g of SESSION_EVENT_GROUPS) for (const t of g.types) expect(all).toContain(t);
  });
});
