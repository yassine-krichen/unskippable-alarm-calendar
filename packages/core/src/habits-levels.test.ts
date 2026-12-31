import { describe, expect, it } from 'vitest';

import { DEFAULT_STATS_START, computeHabitsReport, habitRecords, statsStartOf, type HabitEvent, type HabitSettings } from './habits';
import type { CompletionRow, MissRow } from './types';

const SETTINGS: HabitSettings = { timezone: 'UTC', grace_minutes: 30 };
const NOW = new Date('2026-03-10T12:00:00.000Z');

const habit = (over: Partial<HabitEvent> = {}): HabitEvent => ({
  id: 'e1',
  title: 'Stretch',
  start_at: '2026-03-01T08:00:00.000Z',
  repeat_unit: 'day',
  repeat_interval: 1,
  repeat_weekdays: null,
  ends_at: null,
  created_at: '2026-02-01T00:00:00.000Z',
  duration_min: 15,
  active: true,
  kind: 'normal',
  color: null,
  passable: true,
  ...over,
} as HabitEvent);

const at = (day: number): string => `2026-03-${String(day).padStart(2, '0')}T08:00:00.000Z`;
const done = (day: number, over: Partial<CompletionRow> = {}): CompletionRow => ({
  id: `c${day}`, user_id: 'u', event_id: 'e1', occurrence_at: at(day), status: 'done', snoozes_used: 0, done_at: at(day), ...over,
});
const miss = (day: number, reason: string): MissRow => ({
  id: `m${day}`, user_id: 'u', event_id: 'e1', occurrence_at: at(day), reason, note: null, created_at: at(day),
});

const score = (event: HabitEvent, completions: CompletionRow[], misses: MissRow[] = [], settings: HabitSettings = SETTINGS) => {
  const stats = computeHabitsReport([event], habitRecords(completions, misses), [], settings, NOW).habits[0];
  if (stats === undefined) throw new Error('missing habit');
  return stats;
};

describe('free skips and soft alarms', () => {
  const allBut3 = [1, 2, 4, 5, 6, 7, 8, 9, 10].map((day) => done(day));

  it('leaves a skip of a skippable alarm out of the score and the streak', () => {
    const stats = score(habit({ skippable: true }), allBut3, [miss(3, 'skipped')]);
    expect(stats).toMatchObject({ done: 9, missed: 0, excused: 1, score: 100, currentStreak: 9 });
  });

  it('counts the same skip as missed when the alarm is not fine to skip', () => {
    expect(score(habit(), allBut3, [miss(3, 'skipped')])).toMatchObject({ missed: 1, excused: 0 });
  });

  it('still counts a skippable alarm that was simply ignored, or missed for a reason', () => {
    expect(score(habit({ skippable: true }), allBut3)).toMatchObject({ missed: 1, excused: 0 });
    expect(score(habit({ skippable: true }), allBut3, [miss(3, 'work')])).toMatchObject({ missed: 1, excused: 0 });
  });

  it('never scores a soft alarm as missed', () => {
    expect(score(habit({ alarm_level: 'soft' }), [done(1)])).toMatchObject({ done: 1, missed: 0 });
  });
});

describe('partial completion', () => {
  const days = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  it('counts half as half and keeps the streak', () => {
    const half = score(habit(), days.map((day) => done(day, { percent: 50 })));
    expect(half).toMatchObject({ done: 10, missed: 0, currentStreak: 10 });
    expect(half.score).toBeCloseTo(50, 6);
    expect(half.occurrences.at(-1)?.percent).toBe(50);
  });

  it('reads a completion without a percent as all of it', () => {
    expect(score(habit(), days.map((day) => done(day))).score).toBeCloseTo(100, 6);
  });
});

describe('stats start', () => {
  it('counts only from the chosen day, in the person\'s zone', () => {
    const stats = score(habit(), [done(9), done(10)], [], { ...SETTINGS, stats_start: '2026-03-08' });
    expect(stats.occurrences.map((occurrence) => occurrence.at.toISOString())).toEqual([at(8), at(9), at(10)].map((iso) => iso));
    expect(stats).toMatchObject({ done: 2, missed: 1 });
  });

  it('has no floor when the setting is null and the default when it is not there yet', () => {
    expect(score(habit(), [], [], { ...SETTINGS, stats_start: null }).missed).toBe(score(habit(), []).missed);
    expect(statsStartOf({})).toBe(DEFAULT_STATS_START);
    expect(statsStartOf({ stats_start: null })).toBeNull();
    expect(statsStartOf({ stats_start: '2026-05-01' })).toBe('2026-05-01');
  });

  it('has nothing to score before the start', () => {
    expect(score(habit(), [done(1)], [], { ...SETTINGS, stats_start: '2027-01-01' })).toMatchObject({ done: 0, missed: 0, score: null });
  });
});
