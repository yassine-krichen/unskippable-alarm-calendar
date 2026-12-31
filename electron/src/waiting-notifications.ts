import type { NotificationConstructorOptions } from 'electron';
import type { WaitingItem } from '@alarm-calendar/core';

import type { Logger } from './logger';
import { hiddenTitle } from './scheduler';

/** The part of Electron's Notification used here, so tests need no Electron. */
export interface NotificationLike {
  on(event: 'click', listener: () => void): unknown;
  show(): void;
  close(): void;
}

interface WaitingNotificationsOptions {
  /** Null when the system has no notifications. */
  create(options: NotificationConstructorOptions): NotificationLike | null;
  onOpen(): void;
  hideDetails(): boolean;
  log: Logger;
}

const FOCUS_KEY = 'focus';
const keyOf = (item: WaitingItem): string => `${item.eventId}@${item.occurrenceAt}`;

/**
 * Tells the person about soft alarms (one quiet notification each) and about the end of a focus session (one for all
 * it held). Answering happens in the app, which a click opens. A notification goes away once its item is answered.
 */
export class WaitingNotifications {
  // Held so they are not garbage collected, which would drop their click handler.
  private readonly shown = new Map<string, NotificationLike>();

  constructor(private readonly options: WaitingNotificationsOptions) {}

  update(waiting: readonly WaitingItem[], fresh: readonly WaitingItem[]): void {
    const open = new Set(waiting.map(keyOf));
    if (waiting.some((item) => item.source === 'focus')) open.add(FOCUS_KEY);
    for (const [key, notification] of this.shown) {
      if (open.has(key)) continue;
      notification.close();
      this.shown.delete(key);
    }

    for (const item of fresh) {
      if (item.source !== 'soft') continue;
      const title = this.options.hideDetails() ? hiddenTitle(item.kind) : item.title;
      this.show(keyOf(item), title, 'Open the app to tick it off, or let it pass.');
    }
    const held = fresh.filter((item) => item.source === 'focus');
    if (held.length > 0) {
      this.show(
        FOCUS_KEY,
        'Focus is over',
        held.length === 1 ? '1 thing waited for you.' : `${held.length} things waited for you.`
      );
    }
  }

  private show(key: string, title: string, body: string): void {
    try {
      const notification = this.options.create({ title, body, silent: false });
      if (notification === null) return;
      notification.on('click', () => this.options.onOpen());
      this.shown.get(key)?.close();
      this.shown.set(key, notification);
      notification.show();
    } catch (error) {
      // The item is still in the app's list; a notification that cannot be shown must not disturb the scheduler.
      this.options.log('notification.failed', { error: String(error) });
    }
  }
}
