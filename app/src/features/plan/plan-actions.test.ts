import type { DayPlan, TaskRow } from '@alarm-calendar/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ok, fail } from '@/lib/result';

const storage = new Map<string, string>();
vi.mock('@/lib/device-preference', () => ({
  readDevicePreference: (key: string) => storage.get(key) ?? null,
  writeDevicePreference: (key: string, value: string) => {
    storage.set(key, value);
    return true;
  },
}));
const rows: TaskRow[] = [];
const saveTask = vi.fn();
vi.mock('@/features/tasks/tasks-store', () => ({
  saveTask: (...args: unknown[]) => saveTask(...args),
  useTasksStore: { getState: () => ({ rows }) },
}));

import { applyDayPlan, readPlanUndo, undoDayPlan } from './plan-actions';

const task = (id: string): TaskRow => ({ id, title: id, scheduled_on: null, scheduled_at: null, duration_min: null, done_at: null }) as TaskRow;
const plan: DayPlan = {
  day: '2027-01-06',
  planned: ['a', 'b'].map((id, index) => ({ id, title: id, start: `2027-01-06T1${index}:00:00.000Z`, end: `2027-01-06T1${index}:30:00.000Z` })),
  unplanned: [],
  busy: [],
};

beforeEach(() => {
  storage.clear();
  rows.length = 0;
  saveTask.mockReset();
  saveTask.mockImplementation((id: string, input: Partial<TaskRow>) => {
    const row = rows.find((candidate) => candidate.id === id);
    if (row) Object.assign(row, input);
    return Promise.resolve(ok(row));
  });
});

describe('applyDayPlan and undoDayPlan', () => {
  it('writes each time, and puts everything back', async () => {
    rows.push(task('a'), task('b'));
    expect(await applyDayPlan(plan, rows.map((row) => ({ ...row })))).toEqual({ changed: 2, failed: 0 });
    expect(rows[0]).toMatchObject({ scheduled_on: '2027-01-06', scheduled_at: '2027-01-06T10:00:00.000Z', duration_min: 30 });
    const undo = readPlanUndo();
    expect(undo?.items).toHaveLength(2);
    expect(await undoDayPlan(undo!)).toEqual({ changed: 2, failed: 0 });
    expect(rows[0]).toMatchObject({ scheduled_on: null, scheduled_at: null, duration_min: null });
    expect(readPlanUndo()).toBeNull();
  });

  it('counts what could not be saved and undoes only the rest', async () => {
    rows.push(task('a'), task('b'));
    saveTask.mockResolvedValueOnce(fail('offline'));
    expect(await applyDayPlan(plan, rows.map((row) => ({ ...row })))).toEqual({ changed: 1, failed: 1 });
    expect(readPlanUndo()?.items.map((item) => item.id)).toEqual(['b']);
  });

  it('leaves a to-do alone that was moved or done since', async () => {
    rows.push(task('a'), task('b'));
    await applyDayPlan(plan, rows.map((row) => ({ ...row })));
    Object.assign(rows[0]!, { scheduled_at: '2027-01-07T10:00:00.000Z' });
    Object.assign(rows[1]!, { done_at: '2027-01-06T11:10:00.000Z' });
    expect(await undoDayPlan(readPlanUndo()!)).toEqual({ changed: 0, failed: 0 });
  });
});
