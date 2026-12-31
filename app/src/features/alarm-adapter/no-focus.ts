import type { AlarmAdapter } from '@alarm-calendar/core';

/** The focus half of an adapter with no focus support: the browser build, and tests that are about something else. */
export const NO_FOCUS_SUPPORT: Pick<AlarmAdapter, 'getFocusStatus' | 'startFocus' | 'stopFocus' | 'answerWaiting'> = {
  getFocusStatus: () => Promise.resolve(null),
  startFocus: () => Promise.resolve(),
  stopFocus: () => Promise.resolve(),
  answerWaiting: () => Promise.resolve(false)
};
