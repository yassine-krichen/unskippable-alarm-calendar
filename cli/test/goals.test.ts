import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createHarness, type Harness } from './harness';

// Clock: Sunday 2026-11-08 11:00 in Tunis.
let h: Harness;
beforeEach(() => {
  h = createHarness();
});
afterEach(() => h.cleanup());

const goalId = (): string => h.store.goals[0]?.id as string;

describe('goals', () => {
  it('adds, moves along, reaches, and undo puts it back', async () => {
    const added = await h.run(['goals', 'add', 'Run 10 km', '--by', '2027-04-01', '--target', '10', '--unit', 'km', '--json']);
    expect(added.json['goal']).toMatchObject({ title: 'Run 10 km', amount: '0 of 10 km', percent: 0, pace: 'on track' });
    await h.run(['goals', 'update', goalId(), '--current', '4']);
    expect(h.store.goals[0]).toMatchObject({ current_value: 4, done_at: null });
    await h.run(['goals', 'update', goalId(), '--current', '10']);
    expect(h.store.goals[0]?.done_at).not.toBeNull();
    expect((await h.run(['goals', 'list', '--json'])).json['goals']).toEqual([]);
    expect((await h.run(['goals', 'list', '--all', '--json'])).json['goals']).toHaveLength(1);
    await h.run(['undo']);
    expect(h.store.goals[0]).toMatchObject({ current_value: 4, done_at: null });
    await h.run(['goals', 'remove', goalId()]);
    expect(h.store.goals[0]?.active).toBe(false);
    await h.run(['undo']);
    expect(h.store.goals[0]?.active).toBe(true);
  });

  it('refuses a goal without a day, or with a target of nothing', async () => {
    expect((await h.run(['goals', 'add', 'Run'])).code).toBe(5);
    expect((await h.run(['goals', 'add', 'Run', '--by', '2027-04-01', '--target', '0'])).code).toBe(5);
    expect(h.store.goals).toEqual([]);
  });

  it('links alarms and to-dos, survives an edit of the alarm, and unlinks', async () => {
    await h.run(['goals', 'add', 'Run 10 km', '--by', '2027-04-01', '--target', '10']);
    await h.run(['events', 'add', '--title', 'Run', '--time', '07:30', '--days', 'mon,wed', '--key', 'workout/run']);
    await h.run(['tasks', 'add', 'Buy shoes']);
    const run = await h.run(['goals', 'link', goalId(), '--alarms', 'workout/run', '--tasks', h.store.tasks[0]?.id as string, '--json']);
    expect(run.json['changes']).toHaveLength(2);
    expect(h.store.events[0]?.goal_id).toBe(goalId());
    await h.run(['events', 'update', 'workout/run', '--time', '08:00', '--min-version', '10 minutes']);
    expect(h.store.events[0]).toMatchObject({ goal_id: goalId(), min_version: '10 minutes' });
    expect((await h.run(['goals', 'list', '--json'])).json['goals'][0]).toMatchObject({ linked_alarms: ['Run'], linked_todos: ['Buy shoes'] });
    await h.run(['events', 'update', 'workout/run', '--min-version', 'none']);
    expect(h.store.events[0]?.min_version).toBeNull();
    await h.run(['goals', 'unlink', '--alarms', 'workout/run']);
    expect(h.store.events[0]?.goal_id).toBeNull();
    await h.run(['undo']);
    expect(h.store.events[0]?.goal_id).toBe(goalId());
  });
});

describe('the weekly review', () => {
  it('says what was done, what was not and why, and where the time went', async () => {
    await h.run(['goals', 'add', 'Read more', '--by', '2027-04-01']);
    await h.run(['events', 'add', '--title', 'Read', '--time', '08:00', '--repeat', 'daily', '--start', '2026-11-01', '--duration', '30']);
    const event = h.store.events[0] as (typeof h.store.events)[number];
    event.created_at = '2026-10-01T00:00:00.000Z';
    await h.run(['goals', 'link', goalId(), '--alarms', event.id]);
    const at = (day: number): string => `2026-11-${String(day).padStart(2, '0')}T07:00:00.000Z`;
    const base = { user_id: h.store.userId, event_id: event.id, snoozes_used: 0, status: 'done' as const };
    h.store.completions = [
      { ...base, id: 'c2', occurrence_at: at(2), done_at: at(2) },
      { ...base, id: 'c3', occurrence_at: at(3), done_at: at(3), percent: 50, partial_reason: 'Tired' },
    ];
    h.store.misses = [{ id: 'm4', user_id: h.store.userId, event_id: event.id, occurrence_at: at(4), reason: 'work', note: null, created_at: at(4) }];
    const { json, stdout, code } = await h.run(['review', 'week', '--json']);
    expect(code, stdout).toBe(0);
    expect(json).toMatchObject({ from: '2026-11-02', to: '2026-11-08', in_progress: true, totals: { done: 1, partial: 1, missed: 5, no_answer: 4 }, reasons: { Work: 1 } });
    expect(json['time_by_goal']).toEqual([{ goal: 'Read more', minutes: 45, habits_done: 2, todos_done: 0 }]);
    expect(json['not_done'][0]).toMatchObject({ outcome: 'partial', percent: 50, why: 'Tired' });
    expect((await h.run(['review', 'week', '--week', '2026-12-01'])).code).toBe(5);
  });
});

describe('the stats start setting', () => {
  it('takes a date or none', async () => {
    await h.run(['settings', 'set', 'stats_start', '2026-11-01']);
    expect(h.store.settings.stats_start).toBe('2026-11-01');
    await h.run(['settings', 'set', 'stats_start', 'none']);
    expect(h.store.settings.stats_start).toBeNull();
    expect((await h.run(['settings', 'set', 'stats_start', '2026-02-30'])).code).toBe(5);
  });
});
