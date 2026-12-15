import { describe, expect, it } from 'vitest';

import type { Occurrence } from './calendar-events';
import { monthMarks } from './month-marks';

const item = (title: string, day: string, extra: Partial<Occurrence> = {}): Occurrence =>
  ({ title, day, kind: 'normal', paused: false, color: null, ...extra }) as Occurrence;

describe('monthMarks', () => {
  it('leaves everyday routine and prayers unmarked and keeps what is unusual', () => {
    const routine = Array.from({ length: 20 }, (_, i) => item('Breakfast', `2026-12-${String(i + 1).padStart(2, '0')}`));
    const marks = monthMarks(
      [...routine, item('Exam: ISS', '2026-12-18'), item('Fajr', '2026-12-18', { kind: 'prayer' }), item('Exam: AI', '2027-01-02')],
      '2026-12'
    );
    expect([...marks.keys()]).toEqual(['2026-12-18']);
    expect(marks.get('2026-12-18')!.map((mark) => mark.title)).toEqual(['Exam: ISS']);
  });
});
