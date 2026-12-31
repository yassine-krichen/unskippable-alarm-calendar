import { describe, expect, it } from 'vitest';

import { groupTasks, isOverdue, parseQuickAdd, scheduleColumns, type TaskRow } from './tasks';

const TZ = 'Africa/Tunis';
// A Wednesday, 11:00 in Tunis.
const NOW = new Date('2027-01-06T10:00:00.000Z');

const task = (id: string, over: Partial<TaskRow> = {}): TaskRow => ({
  id,
  user_id: 'u',
  list: 'todo',
  title: id,
  notes: null,
  scheduled_on: null,
  scheduled_at: null,
  alarm_level: null,
  duration_min: null,
  deadline_at: null,
  done_at: null,
  goal_id: null,
  active: true,
  created_at: '2027-01-01T00:00:00.000Z',
  updated_at: '2027-01-01T00:00:00.000Z',
  ...over,
});

describe('parseQuickAdd', () => {
  it.each([
    ['Parcel tomorrow 14:30 for 20m', { title: 'Parcel', day: '2027-01-07', time: '14:30', durationMin: 20 }],
    ['call the bank friday at 9', { title: 'Call the bank', day: '2027-01-08', time: '09:00', durationMin: null }],
    ['Gym wednesday 6pm for 1h30', { title: 'Gym', day: '2027-01-13', time: '18:00', durationMin: 90 }],
    ['Lunch 12:15 pm', { title: 'Lunch', day: '2027-01-06', time: '12:15', durationMin: null }],
    ['Water plants 08:00', { title: 'Water plants', day: '2027-01-07', time: '08:00', durationMin: null }],
    ['Pay rent 2027-02-01', { title: 'Pay rent', day: '2027-02-01', time: null, durationMin: null }],
    ['Dentist in 3 days', { title: 'Dentist', day: '2027-01-09', time: null, durationMin: null }],
    ['Movie tonight 8:30pm', { title: 'Movie', day: '2027-01-06', time: '20:30', durationMin: null }],
    ['Visit on sat', { title: 'Visit', day: '2027-01-09', time: null, durationMin: null }],
    ['Read for 2 hours', { title: 'Read', day: null, time: null, durationMin: 120 }],
  ])('%s', (text, expected) => {
    expect(parseQuickAdd(text, NOW, TZ)).toEqual(expected);
  });

  it.each(['Sun cream', 'Sat nav mount', 'Eggs for 10 people', 'Card for Mum', 'Chapter 12', '25:00 marathon', 'Room 2027-02-31'])(
    'leaves "%s" alone',
    (text) => {
      expect(parseQuickAdd(text, NOW, TZ)).toEqual({ title: text, day: null, time: null, durationMin: null });
    }
  );

  it('keeps a text that is only a date as the title', () => {
    expect(parseQuickAdd('Friday', NOW, TZ)).toEqual({ title: 'Friday', day: null, time: null, durationMin: null });
  });
});

describe('scheduleColumns', () => {
  it('stores the day, and the instant only with a time', () => {
    expect(scheduleColumns(null, '10:00', TZ)).toEqual({ scheduled_on: null, scheduled_at: null });
    expect(scheduleColumns('2027-01-07', null, TZ)).toEqual({ scheduled_on: '2027-01-07', scheduled_at: null });
    expect(scheduleColumns('2027-01-07', '10:00', TZ)).toEqual({ scheduled_on: '2027-01-07', scheduled_at: '2027-01-07T09:00:00.000Z' });
  });
});

describe('isOverdue', () => {
  it('is late once its time, its day or its deadline has passed', () => {
    expect(isOverdue(task('a', scheduleColumns('2027-01-06', '10:59', TZ)), NOW, TZ)).toBe(true);
    expect(isOverdue(task('a', scheduleColumns('2027-01-06', '11:01', TZ)), NOW, TZ)).toBe(false);
    expect(isOverdue(task('a', scheduleColumns('2027-01-06', null, TZ)), NOW, TZ)).toBe(false);
    expect(isOverdue(task('a', scheduleColumns('2027-01-05', null, TZ)), NOW, TZ)).toBe(true);
    expect(isOverdue(task('a', { deadline_at: '2027-01-06T09:59:00Z' }), NOW, TZ)).toBe(true);
    expect(isOverdue(task('a', { ...scheduleColumns('2027-01-05', null, TZ), done_at: '2027-01-05T10:00:00Z' }), NOW, TZ)).toBe(false);
  });
});

describe('groupTasks', () => {
  it('sorts one list into late, scheduled, unscheduled and done', () => {
    const groups = groupTasks(
      [
        task('no-date'),
        task('newer', { created_at: '2027-01-02T00:00:00.000Z' }),
        task('due', { deadline_at: '2027-01-10T00:00:00Z' }),
        task('day', scheduleColumns('2027-01-08', null, TZ)),
        task('timed', scheduleColumns('2027-01-08', '18:00', TZ)),
        task('late', scheduleColumns('2027-01-04', null, TZ)),
        task('done', { done_at: '2027-01-05T00:00:00Z' }),
        task('gone', { active: false }),
        task('milk', { list: 'buy' }),
      ],
      'todo',
      NOW,
      TZ
    );
    const ids = Object.fromEntries(Object.entries(groups).map(([key, list]) => [key, (list as TaskRow[]).map((item) => item.id)]));
    expect(ids).toEqual({ overdue: ['late'], scheduled: ['timed', 'day'], unscheduled: ['due', 'newer', 'no-date'], done: ['done'] });
  });
});
