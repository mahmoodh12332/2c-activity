import { describe, expect, it } from 'vitest';
import { addDays } from '@shared';
import { cleanEod, combineEod, editableDays, emptyEod, eodProblem, inEditWindow, sameEod, totalMinutes } from './eod';

describe('cleanEod', () => {
  it('drops empty task rows, trims, rounds and caps minutes, and fixes wrong types', () => {
    const c = cleanEod({
      tasks: [
        { title: '  Called patients  ', minutes: 59.6, notes: 'follow-ups  ' },
        { title: '', minutes: 0, notes: '' },
        { title: 'Charting', minutes: 5000, notes: '' },
        { title: 'Negative', minutes: -5, notes: '' },
        { title: 42 as unknown as string, minutes: 'x' as unknown as number, notes: null as unknown as string },
      ],
      roadblocks: 'EHR slow  \n',
      tomorrowPlan: undefined as unknown as string,
      notes: 'ok',
    });
    expect(c.tasks).toEqual([
      { title: 'Called patients', minutes: 60, notes: 'follow-ups' },
      { title: 'Charting', minutes: 1440, notes: '' },
      { title: 'Negative', minutes: 0, notes: '' },
    ]);
    expect(c.roadblocks).toBe('EHR slow');
    expect(c.tomorrowPlan).toBe('');
    expect(c.notes).toBe('ok');
  });

  it('cuts long text to the limits and handles null', () => {
    expect(cleanEod(null)).toEqual(emptyEod());
    const c = cleanEod({ tasks: [{ title: 'a'.repeat(500), minutes: 1, notes: 'n'.repeat(5000) }], roadblocks: 'r'.repeat(9000), tomorrowPlan: '', notes: '' });
    expect(c.tasks[0].title).toHaveLength(200);
    expect(c.tasks[0].notes).toHaveLength(1000);
    expect(c.roadblocks).toHaveLength(4000);
  });
});

describe('eodProblem', () => {
  it('needs at least one task, each with a title', () => {
    expect(eodProblem(cleanEod(emptyEod()))).toMatch(/at least one task/);
    expect(eodProblem({ ...emptyEod(), tasks: [{ title: 'A', minutes: 10, notes: '' }, { title: '', minutes: 30, notes: '' }] })).toBe('Task 2 needs a title.');
    expect(eodProblem(cleanEod({ ...emptyEod(), tasks: [{ title: 'A', minutes: 0, notes: '' }] }))).toBeNull();
  });
});

describe('totalMinutes and sameEod', () => {
  it('adds the minutes and compares cleaned content', () => {
    const a = { ...emptyEod(), tasks: [{ title: 'A', minutes: 30, notes: '' }, { title: 'B', minutes: 45, notes: '' }] };
    expect(totalMinutes(a)).toBe(75);
    expect(sameEod(a, { ...a, notes: '   ' })).toBe(true);
    expect(sameEod(a, { ...a, notes: 'x' })).toBe(false);
  });
});

describe('combineEod', () => {
  it('keeps every task once and joins different texts', () => {
    const mine = { tasks: [{ title: 'Calls', minutes: 60, notes: '' }, { title: 'Charting', minutes: 30, notes: '' }], roadblocks: 'EHR slow', tomorrowPlan: '', notes: 'same' };
    const theirs = { tasks: [{ title: 'Calls', minutes: 60, notes: '' }, { title: 'Training', minutes: 45, notes: '' }], roadblocks: 'VPN down', tomorrowPlan: 'Audit', notes: 'same' };
    const c = combineEod(mine, theirs);
    expect(c.tasks.map((t) => t.title)).toEqual(['Calls', 'Charting', 'Training']);
    expect(c.roadblocks).toBe('EHR slow\n\nVPN down');
    expect(c.tomorrowPlan).toBe('Audit');
    expect(c.notes).toBe('same');
  });

  it('does not repeat a text that already contains the other', () => {
    const c = combineEod({ ...emptyEod(), roadblocks: 'EHR slow. VPN down.' }, { ...emptyEod(), roadblocks: 'VPN down.' });
    expect(c.roadblocks).toBe('EHR slow. VPN down.');
  });
});

describe('7-day window', () => {
  it('lists today and the 6 days before, newest first', () => {
    expect(editableDays('2026-12-03', addDays)).toEqual(['2026-12-03', '2026-12-02', '2026-12-01', '2026-11-30', '2026-11-29', '2026-11-28', '2026-11-27']);
  });

  it('accepts only days inside the window', () => {
    expect(inEditWindow('2026-12-14', '2026-12-14', addDays)).toBe(true);
    expect(inEditWindow('2026-12-08', '2026-12-14', addDays)).toBe(true);
    expect(inEditWindow('2026-12-07', '2026-12-14', addDays)).toBe(false);
    expect(inEditWindow('2026-12-15', '2026-12-14', addDays)).toBe(false);
    expect(inEditWindow('14-12-2026', '2026-12-14', addDays)).toBe(false);
  });
});
