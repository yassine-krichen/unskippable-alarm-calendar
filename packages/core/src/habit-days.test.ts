import { describe, expect, it } from 'vitest';

import { habitDays } from './habit-days';
import type { HabitOccurrence, OccurrenceOutcome } from './habits';

const ring = (at: string, outcome: OccurrenceOutcome, percent?: number): HabitOccurrence => ({
  at: new Date(at),
  outcome,
  snoozesUsed: 0,
  ...(percent === undefined ? {} : { percent }),
});

const strip = (occurrences: HabitOccurrence[], count = 3, timezone = 'UTC') =>
  habitDays({ occurrences }, '2027-01-20', count, timezone).map((day) => `${day.day.slice(8)} ${day.state} ${Math.round(day.share * 100)}`);

describe('habitDays', () => {
  it('lists the days oldest first, today last, with quiet days in place', () => {
    expect(strip([ring('2027-01-18T07:00:00Z', 'done'), ring('2027-01-20T07:00:00Z', 'missed')])).toEqual(['18 done 100', '19 none 0', '20 missed 0']);
  });

  it('puts a ring on the day it had in the zone', () => {
    expect(strip([ring('2027-01-19T23:30:00Z', 'done')], 2, 'Africa/Tunis')).toEqual(['19 none 0', '20 done 100']);
  });

  it('shares a day out over its rings and how much of each was done', () => {
    expect(strip([ring('2027-01-20T06:00:00Z', 'done'), ring('2027-01-20T12:00:00Z', 'missed')], 1)).toEqual(['20 partial 50']);
    expect(strip([ring('2027-01-20T06:00:00Z', 'done', 25)], 1)).toEqual(['20 partial 25']);
  });

  it('leaves what did not count, or is not settled, out of the share', () => {
    expect(strip([ring('2027-01-20T06:00:00Z', 'excused'), ring('2027-01-20T12:00:00Z', 'done')], 1)).toEqual(['20 done 100']);
    expect(strip([ring('2027-01-20T06:00:00Z', 'paused')], 1)).toEqual(['20 off 0']);
    expect(strip([ring('2027-01-20T06:00:00Z', 'excused'), ring('2027-01-20T12:00:00Z', 'pending')], 1)).toEqual(['20 open 0']);
  });

  it('crosses a month without a gap', () => {
    expect(habitDays({ occurrences: [] }, '2027-03-01', 2, 'UTC').map((day) => day.day)).toEqual(['2027-02-28', '2027-03-01']);
  });
});
