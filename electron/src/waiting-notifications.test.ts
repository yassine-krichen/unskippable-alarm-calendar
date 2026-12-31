import { describe, expect, it, vi } from 'vitest';
import type { WaitingItem } from '@alarm-calendar/core';

import { WaitingNotifications, type NotificationLike } from './waiting-notifications';

const item = (over: Partial<WaitingItem> = {}): WaitingItem => ({
  eventId: 'e1',
  occurrenceAt: '2026-03-01T08:00:00.000Z',
  title: 'Nap',
  notes: null,
  level: 'soft',
  skippable: true,
  source: 'soft',
  ...over,
});

function setup(hide = false) {
  const made: Array<{ title: string; body: string; closed: boolean; click?: () => void }> = [];
  const onOpen = vi.fn();
  const notifications = new WaitingNotifications({
    create: ({ title, body }) => {
      const entry: (typeof made)[number] = { title: title ?? '', body: body ?? '', closed: false };
      made.push(entry);
      return {
        on: (_event, listener) => {
          entry.click = listener;
        },
        show: () => undefined,
        close: () => {
          entry.closed = true;
        },
      } satisfies NotificationLike;
    },
    onOpen,
    hideDetails: () => hide,
    log: () => undefined,
  });
  return { notifications, made, onOpen };
}

describe('WaitingNotifications', () => {
  it('shows a soft alarm once, opens the app on a click and closes when it is answered', () => {
    const { notifications, made, onOpen } = setup();
    notifications.update([item()], [item()]);
    notifications.update([item()], []);
    expect(made.map((entry) => entry.title)).toEqual(['Nap']);
    made[0]?.click?.();
    expect(onOpen).toHaveBeenCalledOnce();
    notifications.update([], []);
    expect(made[0]?.closed).toBe(true);
  });

  it('sums up what focus held in one notification', () => {
    const { notifications, made } = setup();
    const held = [item({ source: 'focus' }), item({ source: 'focus', eventId: 'e2' })];
    notifications.update(held, held);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ title: 'Focus is over', body: '2 things waited for you.' });
  });

  it('keeps the title out when details are hidden', () => {
    const { notifications, made } = setup(true);
    notifications.update([item()], [item()]);
    expect(made[0]?.title).not.toContain('Nap');
  });
});
