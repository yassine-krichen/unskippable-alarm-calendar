import { describe, expect, it } from 'vitest';

import { busySlotsOf, plannableTasks, planDay, suggestedForDay, type BusySlot, type FlexibleItem } from './day-plan';
import type { TaskRow } from './tasks';
import type { EventRow, Settings } from './types';

const DAY = '2027-01-06';
const at = (time: string): string => `${DAY}T${time}:00.000Z`;
const slot = (start: string, end: string, title = 'busy'): BusySlot => ({ title, start: at(start), end: at(end), prayer: false });
const item = (id: string, durationMin: number, deadline: string | null = null): FlexibleItem => ({
  id,
  title: id,
  durationMin,
  deadline: deadline === null ? null : at(deadline),
});
const plan = (items: FlexibleItem[], busy: BusySlot[] = [], over: { now?: string; to?: string; breakMin?: number } = {}) => {
  const result = planDay({
    day: DAY,
    tz: 'UTC',
    now: new Date(over.now ?? '2027-01-05T12:00:00Z'),
    window: { from: '09:00', to: over.to ?? '12:00', breakMin: over.breakMin ?? 0 },
    busy,
    items,
  });
  return {
    placed: result.planned.map((entry) => `${entry.id} ${entry.start.slice(11, 16)}-${entry.end.slice(11, 16)}`),
    left: result.unplanned.map((entry) => `${entry.id} ${entry.reason}`),
  };
};

describe('planDay', () => {
  it('fills the free time around what is fixed, in the given order', () => {
    expect(plan([item('a', 60), item('b', 30), item('c', 30)], [slot('09:30', '10:00')])).toEqual({
      placed: ['b 09:00-09:30', 'a 10:00-11:00', 'c 11:00-11:30'],
      left: [],
    });
  });

  it('puts the nearest deadline first and says when one cannot be met', () => {
    expect(plan([item('later', 60), item('soon', 60, '10:00'), item('tight', 60, '09:30')])).toEqual({
      placed: ['soon 09:00-10:00', 'later 10:00-11:00'],
      left: ['tight deadline'],
    });
  });

  it('says when the day has no room, and still places what fits', () => {
    expect(plan([item('long', 200), item('short', 20)])).toEqual({ placed: ['short 09:00-09:20'], left: ['long no_room'] });
  });

  it('keeps a break after each item and starts on five minute marks', () => {
    expect(plan([item('a', 32), item('b', 20)], [slot('08:00', '09:03')], { breakMin: 10 })).toEqual({
      placed: ['a 09:05-09:37', 'b 09:50-10:10'],
      left: [],
    });
  });

  it('never plans into the past, and plans nothing once the day is over', () => {
    expect(plan([item('a', 30)], [], { now: at('10:12') }).placed).toEqual(['a 10:15-10:45']);
    expect(plan([item('a', 30)], [], { now: at('13:00') })).toEqual({ placed: [], left: ['a no_room'] });
  });

  it('still places an item whose deadline is already behind it', () => {
    expect(planDay({
      day: DAY, tz: 'UTC', now: new Date(at('07:00')), window: { from: '09:00', to: '12:00', breakMin: 0 }, busy: [],
      items: [{ id: 'late', title: 'late', durationMin: 30, deadline: '2027-01-04T10:00:00Z' }],
    }).planned).toHaveLength(1);
  });

  it('copes with overlapping fixed blocks and ones that reach past the window', () => {
    expect(plan([item('a', 60)], [slot('08:00', '09:30'), slot('09:15', '09:45'), slot('11:30', '13:00')]).placed).toEqual(['a 09:45-10:45']);
  });

  it('never overlaps anything, whatever the mix', () => {
    const busy = [slot('09:20', '09:40'), slot('10:30', '10:50'), slot('11:10', '11:15')];
    const result = plan([item('a', 25), item('b', 15), item('c', 10, '11:00'), item('d', 40)], busy, { breakMin: 5 });
    const blocks = [...busy.map((entry) => [entry.start.slice(11, 16), entry.end.slice(11, 16)] as const), ...result.placed.map((text) => text.split(' ')[1]!.split('-') as unknown as readonly [string, string])].sort();
    blocks.slice(1).forEach(([start], index) => expect(start >= blocks[index]![1]).toBe(true));
  });
});

describe('busySlotsOf', () => {
  const event = (over: Partial<EventRow>): EventRow => ({
    id: 'e', user_id: 'u', title: 'Class', notes: null, start_at: at('10:00'), duration_min: 60, repeat_unit: 'none', repeat_interval: 1,
    repeat_weekdays: null, ends_at: null, max_snoozes: 3, snooze_minutes: 5, passable: true, color: null, active: true, updated_at: at('00:00'),
    ...over,
  });
  const settings = { timezone: 'UTC' } as Settings;

  it('counts fixed alarms, not nudges, hidden ones, switched off ones or the tasks being moved', () => {
    const slots = busySlotsOf(
      [
        event({ id: 'class' }),
        event({ id: 'nap', title: 'Nap' }),
        event({ id: 'water', show_in_calendar: false }),
        event({ id: 'off', active: false }),
        event({ id: 'mine', task_id: 't1' }),
        event({ id: 'other', title: 'Other task', task_id: 't2', start_at: at('14:00') }),
      ],
      DAY, settings, [], undefined, new Set(['t1'])
    );
    expect(slots.map((entry) => entry.title)).toEqual(['Class', 'Other task']);
  });

  it('leaves out what a cheat day silences, but not what always rings', () => {
    const slots = busySlotsOf([event({ id: 'a' }), event({ id: 'b', title: 'Exam', passable: false })], DAY, settings, [DAY]);
    expect(slots.map((entry) => entry.title)).toEqual(['Exam']);
  });

  it('keeps a block that began the evening before', () => {
    expect(busySlotsOf([event({ start_at: '2027-01-05T23:30:00Z' })], DAY, settings, [])).toHaveLength(1);
  });
});

describe('which to-dos a plan offers', () => {
  const now = new Date(at('08:00'));
  const task = (id: string, over: Partial<TaskRow>): TaskRow => ({
    id, user_id: 'u', list: 'todo', title: id, notes: null, scheduled_on: null, scheduled_at: null, alarm_level: null, duration_min: null,
    deadline_at: null, done_at: null, goal_id: null, active: true, created_at: at('00:00'), updated_at: at('00:00'), ...over,
  });
  const tasks = [
    task('someday', {}),
    task('today', { scheduled_on: DAY }),
    task('fixed', { scheduled_on: DAY, scheduled_at: at('15:00') }),
    task('late', { scheduled_on: '2027-01-04', scheduled_at: '2027-01-04T10:00:00Z' }),
    task('due', { deadline_at: at('20:00') }),
    task('next week', { scheduled_on: '2027-01-12', scheduled_at: '2027-01-12T10:00:00Z' }),
    task('milk', { list: 'buy', scheduled_on: DAY }),
    task('done', { scheduled_on: DAY, done_at: at('07:00') }),
  ];

  it('offers every open to-do that is not fixed on another day', () => {
    expect(plannableTasks(tasks, DAY, now).map((entry) => entry.id)).toEqual(['someday', 'today', 'fixed', 'late', 'due']);
  });

  it('starts with what belongs to the day, is late or is due', () => {
    expect([...suggestedForDay(tasks, DAY, now, 'UTC')]).toEqual(['today', 'late', 'due']);
  });
});
