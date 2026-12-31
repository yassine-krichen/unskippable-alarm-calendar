import type { MissRow, ReviewEntry } from '@alarm-calendar/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fake } from '@/test/fake-supabase';

vi.mock('@/lib/supabase', async () => {
  const { fakeClient } = await import('@/test/fake-supabase');
  return { supabase: fakeClient };
});

import { useAuthStore } from '@/features/auth/auth-store';
import { useHabitCompletionsStore } from '@/features/habits/habits-store';
import { useMissesStore } from '@/features/misses/misses-store';

import { doneAtOf, rateEntry } from './rate';

const AT = '2027-01-20T08:00:00.000Z';
const NOW = new Date('2027-01-20T21:00:00.000Z');

const entry = (over: Partial<ReviewEntry> = {}): ReviewEntry => ({
  eventId: 'e1', title: 'Read', at: new Date(AT), recordAt: AT, outcome: 'missed', percent: null, reason: null, note: null,
  answered: false, rated: false, minutes: 30, prayer: false, timing: null, repeating: true, ...over,
});
const miss: MissRow = { id: 'm1', user_id: 'u1', event_id: 'e1', occurrence_at: AT, reason: 'work', note: null, created_at: '2027-01-20T09:00:00.000Z' };
const completion = { id: 'c1', user_id: 'u1', event_id: 'e1', occurrence_at: AT, status: 'done', snoozes_used: 0, done_at: AT, percent: 50, partial_reason: 'Tired' };

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) });
  fake.reset();
  useAuthStore.setState({ session: { user: { id: 'u1' } } as never });
  useMissesStore.setState({ misses: [], waiting: 0 });
  useHabitCompletionsStore.setState({ completions: [] });
  fake.responses['upsert:completions'] = { data: completion, error: null };
  fake.responses['upsert:misses'] = { data: null, error: null };
  fake.responses['delete:misses'] = { data: null, error: null };
});

describe('rateEntry', () => {
  it('records a part with its reason and shows it at once', async () => {
    const result = await rateEntry(entry(), { kind: 'done', percent: 50, reason: 'Tired' }, NOW);
    expect(result.error).toBeNull();
    expect(fake.payloadOf('upsert:completions')).toMatchObject({ event_id: 'e1', occurrence_at: AT, percent: 50, partial_reason: 'Tired', done_at: AT });
    expect(fake.names()).not.toContain('delete:misses');
  });

  it('drops the reason once all of it was done', async () => {
    await rateEntry(entry(), { kind: 'done', percent: 100, reason: 'Tired' }, NOW);
    expect(fake.payloadOf('upsert:completions')).toMatchObject({ percent: 100, partial_reason: null });
  });

  it('removes the miss it corrects, which would outrank it', async () => {
    useMissesStore.setState({ misses: [miss], waiting: 0 });
    await rateEntry(entry({ answered: true, reason: 'work' }), { kind: 'done', percent: 100, reason: null }, NOW);
    expect(fake.names()).toEqual(['upsert:completions', 'delete:misses']);
  });

  it('keeps the miss when the completion could not be saved', async () => {
    useMissesStore.setState({ misses: [miss], waiting: 0 });
    fake.responses['upsert:completions'] = { data: null, error: { message: 'Failed to fetch' } };
    const result = await rateEntry(entry(), { kind: 'done', percent: 100, reason: null }, NOW);
    expect(result.error).toBe('Failed to fetch');
    expect(fake.names()).not.toContain('delete:misses');
  });

  it('marks a misclicked Done as not done, under the same instant', async () => {
    const earlier = '2027-01-20T07:30:00.000Z';
    await rateEntry(entry({ outcome: 'done', recordAt: earlier }), { kind: 'missed', reason: 'forgot', note: null }, NOW);
    expect(fake.payloadOf('upsert:misses')).toMatchObject({ user_id: 'u1', event_id: 'e1', occurrence_at: earlier, reason: 'forgot', created_at: NOW.toISOString() });
  });
});

describe('when a prayer counts as prayed', () => {
  const prayer = entry({ prayer: true });
  it('is its own time, a little after, or now', () => {
    expect(doneAtOf(prayer, { kind: 'prayed', timing: 'on_time' }, NOW).toISOString()).toBe(AT);
    expect(doneAtOf(prayer, { kind: 'prayed', timing: 'late' }, NOW).toISOString()).toBe('2027-01-20T08:16:00.000Z');
    expect(doneAtOf(prayer, { kind: 'prayed', timing: 'qada' }, NOW)).toBe(NOW);
  });
  it('is never in the future', () => {
    const now = new Date('2027-01-20T08:05:00.000Z');
    expect(doneAtOf(prayer, { kind: 'prayed', timing: 'late' }, now)).toEqual(now);
  });
});
