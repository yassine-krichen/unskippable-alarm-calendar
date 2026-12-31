import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createHarness, type Harness } from './harness';

// Clock: Sunday 2026-11-08 11:00 in Tunis.
let h: Harness;
beforeEach(() => {
  h = createHarness();
});
afterEach(() => h.cleanup());

const open = () => h.store.tasks.filter((task) => task.active && task.done_at === null);

describe('tasks', () => {
  it('reads a day, a time and a length from the text, and flags win', async () => {
    const run = await h.run(['tasks', 'add', 'Parcel', 'tomorrow', '14:30', 'for', '20m', '--json']);
    expect(run.code).toBe(0);
    expect(run.json['tasks'][0]).toMatchObject({ title: 'Parcel', day: '2026-11-09', duration_min: 20, at: { local: '2026-11-09 14:30' } });
    await h.run(['tasks', 'add', 'Call the bank tomorrow', '--day', '2026-11-12', '--deadline', '2026-11-13']);
    expect(h.store.tasks[1]).toMatchObject({ title: 'Call the bank', scheduled_on: '2026-11-12', scheduled_at: null, deadline_at: '2026-11-13T22:59:00.000Z' });
    await h.run(['tasks', 'add', 'Buy the Friday paper tomorrow', '--exact', '--list', 'buy']);
    expect(h.store.tasks[2]).toMatchObject({ title: 'Buy the Friday paper tomorrow', list: 'buy', scheduled_on: null });
  });

  it('lists late ones first and marks them', async () => {
    await h.run(['tasks', 'add', 'Someday']);
    await h.run(['tasks', 'add', 'Old thing', '--day', '2026-11-01']);
    const { json } = await h.run(['tasks', 'list', '--json']);
    expect(json['tasks'].map((task: { title: string; late: boolean }) => [task.title, task.late])).toEqual([
      ['Old thing', true],
      ['Someday', false],
    ]);
  });

  it('changes only what was given; clearing the day clears the time', async () => {
    await h.run(['tasks', 'add', 'Dentist form', '--day', '2026-11-10', '--time', '09:00', '--duration', '30']);
    const id = h.store.tasks[0]?.id as string;
    await h.run(['tasks', 'update', id, '--day', '2026-11-11']);
    expect(h.store.tasks[0]).toMatchObject({ scheduled_on: '2026-11-11', scheduled_at: '2026-11-11T08:00:00.000Z', duration_min: 30 });
    await h.run(['tasks', 'update', id, '--time', 'none']);
    expect(h.store.tasks[0]).toMatchObject({ scheduled_on: '2026-11-11', scheduled_at: null });
    await h.run(['tasks', 'update', id, '--time', '10:00']);
    await h.run(['tasks', 'update', id, '--day', 'none']);
    expect(h.store.tasks[0]).toMatchObject({ scheduled_on: null, scheduled_at: null });
    const writes = h.store.writes;
    expect((await h.run(['tasks', 'update', id, '--duration', '30'])).stdout).toContain('No changes');
    expect(h.store.writes).toBe(writes);
    expect((await h.run(['tasks', 'update', id, '--time', '10:00'])).code).toBe(5);
  });

  it('ticks, unticks and deletes, and undo brings each back', async () => {
    await h.run(['tasks', 'add', 'One']);
    await h.run(['tasks', 'add', 'Two']);
    const ids = h.store.tasks.map((task) => task.id);
    await h.run(['tasks', 'done', ...ids]);
    expect(open()).toHaveLength(0);
    await h.run(['undo']);
    expect(open()).toHaveLength(2);
    await h.run(['tasks', 'remove', ids[0] as string]);
    expect(open().map((task) => task.title)).toEqual(['Two']);
    expect((await h.run(['undo'])).code).toBe(0);
    expect(open()).toHaveLength(2);
    // Undoing the adds deletes them.
    await h.run(['undo', '--steps', '2']);
    expect(open()).toHaveLength(0);
  });

  it('refuses to edit the alarm of a to-do on its own', async () => {
    const [event] = await h.store.insertEvents([
      { title: 'Parcel', notes: null, start_at: '2026-11-09T13:30:00.000Z', duration_min: 15, repeat_unit: 'none', repeat_interval: 1, repeat_weekdays: null, ends_at: null, max_snoozes: 3, snooze_minutes: 5, passable: true, color: null, show_in_calendar: true },
    ]);
    const row = h.store.events.find((candidate) => candidate.id === event?.id);
    if (row !== undefined) row.task_id = '11111111-1111-4111-8111-111111111111';
    const run = await h.run(['events', 'update', event?.id as string, '--time', '15:00', '--json']);
    expect(run.code).toBe(5);
    expect(run.json['error'].hint).toContain('tasks update 11111111');
    expect((await h.run(['events', 'disable', event?.id as string])).code).toBe(5);
  });
});

describe('day plan', () => {
  it('shows the plan without writing, then writes it, and undo takes the times away again', async () => {
    await h.run(['tasks', 'add', 'Report', '--day', '2026-11-08', '--duration', '60']);
    await h.run(['tasks', 'add', 'Someday']);
    await h.run(['events', 'add', '--title', 'Lunch', '--at', '2026-11-08 11:30', '--duration', '60']);
    const writes = h.store.writes;
    const shown = await h.run(['day', 'plan', '--json']);
    expect(shown.json).toMatchObject({ applied: false, day: '2026-11-08' });
    expect(shown.json['planned']).toMatchObject([{ title: 'Report', start: { local: '2026-11-08 12:30' }, end: { local: '2026-11-08 13:30' } }]);
    expect(shown.json['other_tasks']).toMatchObject([{ title: 'Someday' }]);
    expect(h.store.writes).toBe(writes);

    const applied = await h.run(['day', 'plan', '--apply', '--json']);
    expect(applied.json['applied']).toBe(true);
    expect(h.store.tasks[0]).toMatchObject({ scheduled_at: '2026-11-08T11:30:00.000Z', duration_min: 60 });
    await h.run(['undo']);
    expect(h.store.tasks[0]).toMatchObject({ scheduled_on: '2026-11-08', scheduled_at: null });
  });

  it('refuses a past day and hours the wrong way round', async () => {
    expect((await h.run(['day', 'plan', '2026-11-07'])).code).toBe(5);
    expect((await h.run(['day', 'plan', '--from', '18:00', '--to', '09:00'])).code).toBe(5);
  });
});

describe('exams timetable', () => {
  const timetable = {
    exams: [
      { title: 'Algebra', date: '2026-12-07', difficulty: 'hard', key: 'exams/algebra' },
      { title: 'Biology', date: '2026-12-10', time: '14:00' },
    ],
  };
  const file = (value: unknown): string => {
    h.files.set('/exams.json', JSON.stringify(value));
    return '/exams.json';
  };

  it('adds every exam with its sessions and puts Exam mode on from a week before the first through the last', async () => {
    const path = file(timetable);
    const shown = await h.run(['exams', 'timetable', path, '--json']);
    expect(shown.json['applied']).toBe(false);
    expect(shown.json['exam_mode']).toEqual({ from: '2026-11-30', to: '2026-12-10' });
    expect(h.store.exams).toHaveLength(0);

    const applied = await h.run(['exams', 'timetable', path, '--apply', '--json']);
    expect(applied.code).toBe(0);
    expect(h.store.exams.map((exam) => exam.title)).toEqual(['Algebra', 'Biology']);
    // Hard: 14, 7, 3 and 1 days before; normal: 7, 3 and 1; one alarm for each exam.
    expect(h.store.events.filter((event) => event.exam_role === 'session')).toHaveLength(7);
    expect(h.store.events.filter((event) => event.exam_role === 'exam')).toHaveLength(2);
    expect(h.store.activations).toMatchObject([{ source: 'range', starts_at: '2026-11-29T23:00:00.000Z', ends_at: '2026-12-10T23:00:00.000Z' }]);
    // The automatic start, 10 days before, would have come first.
    expect(h.store.settings.exam_mode_days_before).toBe(7);

    await h.run(['undo']);
    expect(h.store.exams.every((exam) => !exam.active)).toBe(true);
    expect(h.store.events.every((event) => !event.active)).toBe(true);
    expect(h.store.activations).toHaveLength(0);
    expect(h.store.settings.exam_mode_days_before).toBe(10);
  });

  it('adds only what is new when a corrected timetable is sent again', async () => {
    await h.run(['exams', 'timetable', file(timetable), '--apply']);
    const again = await h.run(['exams', 'timetable', file(timetable), '--apply', '--json']);
    expect(again.json['changes']).toEqual([]);
    const longer = { ...timetable, exams: [...timetable.exams, { title: 'Chemistry', date: '2026-12-14' }] };
    const more = await h.run(['exams', 'timetable', file(longer), '--apply', '--json']);
    expect(more.json['changes']).toHaveLength(2);
    expect(h.store.exams).toHaveLength(3);
  });

  it('takes another lead-in, or leaves Exam mode alone', async () => {
    await h.run(['exams', 'timetable', file({ ...timetable, leadInDays: 14 }), '--apply']);
    expect(h.store.activations[0]?.starts_at).toBe('2026-11-22T23:00:00.000Z');
    expect(h.store.settings.exam_mode_days_before).toBe(10);
    await h.run(['undo']);
    await h.run(['exams', 'timetable', file({ exams: [{ title: 'Physics', date: '2026-12-20' }], examMode: false }), '--apply']);
    expect(h.store.activations).toHaveLength(0);
  });

  it('reports every problem and writes nothing', async () => {
    const run = await h.run(['exams', 'timetable', file({ exams: [{ title: 'Late', date: '2026-01-10' }, { title: 'Fine', date: '2026-12-10', key: 'Not A Key' }] }), '--apply', '--json']);
    expect(run.code).toBe(5);
    expect(run.json['error'].details.problems).toHaveLength(2);
    expect(h.store.writes).toBe(0);
  });
});
