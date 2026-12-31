import { describe, expect, it } from 'vitest';

import { suggestedPercent } from './checklist';
import { goalPace, goalProgress, timeByGoal, type GoalRow } from './goals';
import { REVIEW_REMINDER_KEY } from './habits';
import { needsAnswer, reviewEntries, weekReview, weekStartOf, type ReviewData } from './review';
import { habitSuggestions, snoozeSuggestionUntil } from './suggestions';
import type { TaskRow } from './tasks';
import type { CompletionRow, EventRow, MissRow } from './types';

// Wednesday 27 January 2027, noon.
const NOW = new Date('2027-01-27T12:00:00.000Z');

const event = (over: Partial<EventRow> = {}): EventRow =>
  ({
    id: 'e1', user_id: 'u', title: 'Stretch', notes: null, start_at: '2027-01-01T08:00:00.000Z', duration_min: 30, repeat_unit: 'day', repeat_interval: 1,
    repeat_weekdays: null, ends_at: null, max_snoozes: 3, snooze_minutes: 5, passable: true, color: null, active: true, show_in_calendar: true,
    updated_at: '2027-01-01T00:00:00.000Z', created_at: '2026-12-31T00:00:00.000Z', kind: 'normal', prayer: null, group_id: null, ...over,
  }) as EventRow;
const at = (day: number, time = '08:00'): string => `2027-01-${String(day).padStart(2, '0')}T${time}:00.000Z`;
const done = (day: number, over: Partial<CompletionRow> = {}): CompletionRow => ({
  id: `c${day}`, user_id: 'u', event_id: 'e1', occurrence_at: at(day), status: 'done', snoozes_used: 0, done_at: at(day, '08:05'), ...over,
});
const miss = (day: number, reason: string, over: Partial<MissRow> = {}): MissRow => ({
  id: `m${day}`, user_id: 'u', event_id: 'e1', occurrence_at: at(day), reason, note: null, created_at: at(day, '08:10'), ...over,
});
const data = (over: Partial<ReviewData> = {}): ReviewData => ({
  events: [event()], completions: [], misses: [], cheatDays: [], settings: { timezone: 'UTC', grace_minutes: 30, stats_start: '2027-01-01' }, ...over,
});
const task = (over: Partial<TaskRow> = {}): TaskRow => ({
  id: 't1', user_id: 'u', list: 'todo', title: 'Post it', notes: null, scheduled_on: null, scheduled_at: null, alarm_level: null, duration_min: null,
  deadline_at: null, done_at: null, goal_id: null, active: true, created_at: at(1), updated_at: at(1), ...over,
});

describe('a checklist suggests how much was done', () => {
  it.each([
    [0, 4, null], [1, 4, 25], [2, 4, 50], [3, 4, 75], [4, 4, 100], [1, 20, 25], [19, 20, 75], [1, 3, 25], [2, 3, 75], [0, 0, null],
  ])('%i of %i ticked is %s', (ticked, total, percent) => {
    expect(suggestedPercent(ticked, total)).toBe(percent);
  });
});

describe('the evening review', () => {
  it('tells done, partial, missed with its reason, and never answered apart', () => {
    const entries = reviewEntries(
      data({ completions: [done(24), done(25, { percent: 50, partial_reason: 'Back pain' })], misses: [miss(26, 'work')] }),
      '2027-01-23', '2027-01-27', NOW
    );
    expect(entries.map((entry) => [entry.outcome, entry.percent, entry.reason, needsAnswer(entry)])).toEqual([
      ['missed', null, null, true],
      ['done', null, null, false],
      ['partial', 50, 'Back pain', false],
      ['missed', null, 'work', false],
      ['missed', null, null, true],
    ]);
  });

  it('lets a later correction win and keeps the instant of the record', () => {
    const [undone] = reviewEntries(data({ completions: [done(26)], misses: [miss(26, 'forgot')] }), '2027-01-26', '2027-01-26', NOW);
    expect(undone).toMatchObject({ outcome: 'missed', reason: 'forgot', recordAt: at(26) });
    const [redone] = reviewEntries(data({ completions: [done(26, { done_at: at(26, '21:00') })], misses: [miss(26, 'forgot')] }), '2027-01-26', '2027-01-26', NOW);
    expect(redone).toMatchObject({ outcome: 'done', reason: null });
  });

  it('shows days from before the stats start too', () => {
    const settings = { timezone: 'UTC', grace_minutes: 30, stats_start: '2027-02-01' };
    expect(reviewEntries(data({ completions: [done(26)], settings }), '2027-01-26', '2027-01-26', NOW)).toHaveLength(1);
  });

  it('keeps the records of an alarm that was moved to another time', () => {
    const moved = event({ start_at: at(1, '10:00') });
    const entries = reviewEntries(data({ events: [moved], completions: [done(25)], misses: [miss(26, 'work')] }), '2027-01-25', '2027-01-27', NOW);
    expect(entries.map((entry) => [entry.outcome, entry.recordAt])).toEqual([['done', at(25)], ['missed', at(26)], ['missed', at(27, '10:00')]]);
  });

  it('leaves its own reminder and what has not rung yet out', () => {
    const events = [event({ start_at: at(1, '20:00') }), event({ id: 'e2', agent_key: REVIEW_REMINDER_KEY })];
    expect(reviewEntries(data({ events }), '2027-01-27', '2027-01-27', NOW)).toEqual([]);
  });

  it('includes a one-off alarm', () => {
    const events = [event({ repeat_unit: 'none', start_at: at(26, '10:00') })];
    expect(reviewEntries(data({ events }), '2027-01-20', '2027-01-27', NOW)).toMatchObject([{ outcome: 'missed', repeating: false }]);
  });
});

describe('the weekly review', () => {
  it('finds the first day of the week either way round', () => {
    expect(weekStartOf('2027-01-27', 0)).toBe('2027-01-25');
    expect(weekStartOf('2027-01-27', 6)).toBe('2027-01-24');
    expect(weekStartOf('2027-01-25', 0)).toBe('2027-01-25');
  });

  it('adds a week up and compares it with the one before', () => {
    const review = weekReview(
      data({
        completions: [done(11), done(18), done(19), done(20, { percent: 50 })],
        misses: [miss(21, 'work'), miss(22, 'work'), miss(23, 'tired')],
      }),
      [task({ done_at: at(20) }), task({ id: 't2', done_at: at(26) }), task({ id: 't3', deadline_at: at(20) })],
      '2027-01-18', NOW
    );
    expect(review.total).toEqual({ done: 2, partial: 1, missed: 4, left_out: 0 });
    // (100 + 100 + 50) / 7
    expect(review.rate).toBe(36);
    expect(review.previousRate).toBe(14);
    expect(review.reasons).toEqual([{ id: 'work', count: 2 }, { id: 'tired', count: 1 }]);
    expect(review.unanswered).toBe(1);
    expect(review.days.map((day) => day.missed)).toEqual([0, 0, 0, 1, 1, 1, 1]);
    expect(review.tasksDone.map((entry) => entry.id)).toEqual(['t1']);
    expect(review.tasksLate.map((entry) => entry.id)).toEqual(['t3']);
  });

  it('has no rate for a week in which nothing counted', () => {
    expect(weekReview(data({ events: [] }), [], '2027-01-18', NOW)).toMatchObject({ rate: null, previousRate: null, habits: [] });
  });
});

describe('goals', () => {
  const goal = (over: Partial<GoalRow> = {}): GoalRow => ({
    id: 'g1', user_id: 'u', title: 'Run 10 km', notes: null, deadline: '2027-01-31', target_value: 10, current_value: 5, unit: 'km', done_at: null,
    active: true, created_at: at(1), updated_at: at(1), ...over,
  });

  it('never rounds up to reached', () => {
    expect(goalProgress(goal({ current_value: 9.99 }))).toBe(99);
    expect(goalProgress(goal({ current_value: 12 }))).toBe(100);
  });

  it('compares progress with the time that went by', () => {
    expect(goalPace(goal(), '2027-01-16', '2027-01-01')).toBe('on_track');
    expect(goalPace(goal(), '2027-01-27', '2027-01-01')).toBe('behind');
    expect(goalPace(goal(), '2027-02-01', '2027-01-01')).toBe('late');
    expect(goalPace(goal({ current_value: 10 }), '2027-02-01', '2027-01-01')).toBe('done');
  });

  it('shows where the time went, and the goals that got none', () => {
    const events = [event({ goal_id: 'g1' }), event({ id: 'e2', title: 'Read', duration_min: 20 }), event({ id: 'e3', task_id: 't1', repeat_unit: 'none', start_at: at(26) })];
    const completions = [done(25), done(26, { percent: 50 }), done(26, { id: 'x', event_id: 'e2' }), done(26, { id: 'y', event_id: 'e3' })];
    const entries = reviewEntries(data({ events, completions }), '2027-01-25', '2027-01-27', NOW);
    const time = timeByGoal([{ id: 'g1' }, { id: 'g2' }], events, entries, [task({ goal_id: 'g1', duration_min: 40, done_at: at(26) })]);
    expect(time).toEqual({
      goals: [
        { goalId: 'g1', minutes: 85, habitsDone: 2, tasksDone: 1 },
        { goalId: 'g2', minutes: 0, habitsDone: 0, tasksDone: 0 },
      ],
      unlinkedMinutes: 20,
    });
  });
});

describe('suggestions after three failing weeks', () => {
  const days = Array.from({ length: 21 }, (_, index) => 6 + index);

  it('says nothing when even one of the three weeks went well', () => {
    expect(habitSuggestions(data({ completions: [13, 14, 15, 16, 17].map((day) => done(day)) }), NOW)).toEqual([]);
  });

  it('suggests dropping what was not done once', () => {
    expect(habitSuggestions(data(), NOW)).toMatchObject([{ kind: 'drop', done: 0, missed: 21 }]);
  });

  it('suggests another time when the time was the problem', () => {
    const completions = [done(8), done(15), done(22)];
    const misses = days.filter((day) => ![8, 15, 22].includes(day)).map((day) => miss(day, 'work'));
    expect(habitSuggestions(data({ completions, misses }), NOW)).toMatchObject([{ kind: 'move', from: '08:00', to: '10:00', why: 'mostly "Work"' }]);
  });

  it('suggests less of it otherwise', () => {
    const misses = days.filter((day) => day !== 8).map((day) => miss(day, 'not_motivated'));
    expect(habitSuggestions(data({ completions: [done(8)], misses }), NOW)).toMatchObject([{ kind: 'shrink', fromMinutes: 30, toMinutes: 15 }]);
  });

  it('never suggests dropping or shrinking an alarm that must always ring', () => {
    expect(habitSuggestions(data({ events: [event({ passable: false })] }), NOW)).toMatchObject([{ kind: 'move' }]);
  });

  it('stays quiet about one that was answered, is fine to skip, or is younger than three weeks', () => {
    expect(habitSuggestions(data({ events: [event({ suggestion_snoozed_until: snoozeSuggestionUntil('2027-01-20') })] }), NOW)).toEqual([]);
    expect(habitSuggestions(data({ events: [event({ skippable: true })] }), NOW)).toEqual([]);
    expect(habitSuggestions(data({ events: [event({ created_at: at(20) })] }), NOW)).toEqual([]);
  });

  it('does not judge weeks from before the stats start', () => {
    expect(habitSuggestions(data({ settings: { timezone: 'UTC', grace_minutes: 30, stats_start: '2027-01-20' } }), NOW)).toEqual([]);
  });
});
