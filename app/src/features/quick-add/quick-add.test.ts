import { describe, expect, it } from 'vitest';

import { draftToEvent, draftToTask, readDraft } from './quick-add';
import { quickAddKindOf } from './use-quick-add-shortcuts';

const NOW = new Date('2027-01-06T10:00:00Z');
const none = { day: null, time: null };

describe('readDraft', () => {
  it('follows the text until a field is set by hand', () => {
    expect(readDraft('Parcel friday 14:30', none, NOW, 'UTC')).toEqual({ title: 'Parcel', day: '2027-01-08', time: '14:30', durationMin: null });
    expect(readDraft('Parcel friday 14:30', { day: '2027-01-09', time: '' }, NOW, 'UTC')).toMatchObject({ day: '2027-01-09', time: '' });
  });

  it('has no time without a day', () => {
    expect(readDraft('Parcel friday 14:30', { day: '', time: null }, NOW, 'UTC')).toMatchObject({ day: '', time: '' });
  });
});

describe('what a draft becomes', () => {
  const draft = { title: 'Parcel', day: '2027-01-08', time: '14:30', durationMin: 20 };

  it('is a task with its day and instant', () => {
    expect(draftToTask(draft, 'buy', 'Africa/Tunis')).toEqual({
      list: 'buy', title: 'Parcel', scheduled_on: '2027-01-08', scheduled_at: '2027-01-08T13:30:00.000Z', duration_min: 20,
    });
  });

  it('is a one-off alarm', () => {
    expect(draftToEvent(draft, 'UTC')).toMatchObject({ title: 'Parcel', start_at: '2027-01-08T14:30:00.000Z', repeat_unit: 'none', duration_min: 20 });
  });
});

describe('quickAddKindOf', () => {
  const press = (key: string, over: Partial<KeyboardEvent> = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, target: null, ...over });

  it('answers its own keys only, never a shortcut or a key meant for a dialog', () => {
    expect(quickAddKindOf(press('t'), false)).toBe('todo');
    expect(quickAddKindOf(press('B'), false)).toBe('buy');
    expect(quickAddKindOf(press('x'), false)).toBeNull();
    expect(quickAddKindOf(press('t', { ctrlKey: true }), false)).toBeNull();
    expect(quickAddKindOf(press('t'), true)).toBeNull();
  });
});
