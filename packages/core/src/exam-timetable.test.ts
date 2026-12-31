import { describe, expect, it } from 'vitest';

import type { ExamFormValues } from './exam-plan';
import { planTimetable } from './exam-timetable';
import { zonedParts } from './wall-time';

const TZ = 'Europe/London';
const NOW = new Date('2027-01-04T09:00:00.000Z');

const exam = (title: string, examDate: string, extra: Partial<ExamFormValues> = {}): ExamFormValues => ({
  title,
  notes: '',
  examDate,
  examTime: '09:00',
  difficulty: 2,
  sessionTime: '18:00',
  sessionMinutes: 60,
  leadMinutes: 60,
  showInCalendar: true,
  ...extra,
});

const sessionsAt = (timetable: ReturnType<typeof planTimetable>, index: number): string[] =>
  (timetable.exams[index]?.sessions ?? []).map((session) => {
    const parts = zonedParts(new Date(session.input.start_at), TZ);
    return `${parts.date} ${parts.time}`;
  });

describe('planTimetable', () => {
  it('covers the lead-in before the first exam through the last one, in any order', () => {
    const { modeRange } = planTimetable([exam('Biology', '2027-01-29'), exam('Algebra', '2027-01-20'), exam('Chemistry', '2027-01-25')], 7, [], TZ, NOW);
    expect(modeRange).toEqual({ from: '2027-01-13', to: '2027-01-29' });
  });

  it('never starts Exam mode in the past, and a lead of 0 starts it on the first exam', () => {
    expect(planTimetable([exam('Algebra', '2027-01-06')], 7, [], TZ, NOW).modeRange).toEqual({ from: '2027-01-04', to: '2027-01-06' });
    expect(planTimetable([exam('Algebra', '2027-01-20')], 0, [], TZ, NOW).modeRange).toEqual({ from: '2027-01-20', to: '2027-01-20' });
  });

  it('puts sessions that would ring together one after another, the nearest exam first', () => {
    // Algebra on the 20th has a session on the 17th (3 days to go); Biology on the 24th has one there too (7 to go).
    const timetable = planTimetable([exam('Biology', '2027-01-24'), exam('Algebra', '2027-01-20')], 7, [], TZ, NOW);
    expect(sessionsAt(timetable, 1)).toEqual(['2027-01-13 18:00', '2027-01-17 18:00', '2027-01-19 18:00']);
    expect(sessionsAt(timetable, 0)).toEqual(['2027-01-17 19:10', '2027-01-21 18:00', '2027-01-23 18:00']);
    expect(timetable.movedSessions).toBe(1);
  });

  it('keeps clear of sessions that are already there, unless that would run into the night', () => {
    const taken = [{ start: '2027-01-13T18:00:00.000Z', end: '2027-01-13T18:30:00.000Z' }];
    expect(sessionsAt(planTimetable([exam('Algebra', '2027-01-20')], 7, taken, TZ, NOW), 0)[0]).toBe('2027-01-13 18:40');
    const evening = [{ start: '2027-01-13T17:00:00.000Z', end: '2027-01-13T22:30:00.000Z' }];
    const full = planTimetable([exam('Algebra', '2027-01-20')], 7, evening, TZ, NOW);
    expect(sessionsAt(full, 0)[0]).toBe('2027-01-13 18:00');
    expect(full.movedSessions).toBe(0);
  });

  it('refuses an empty timetable', () => {
    expect(() => planTimetable([], 7, [], TZ, NOW)).toThrow(RangeError);
  });
});
