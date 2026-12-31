import type { AlarmLevel, EventKind } from './types';

/**
 * Focus mode and the "waiting" list. Both live in the alarm engine of one device (electron/src/scheduler.ts and
 * android EngineCore.kt), so they work offline and with the app closed.
 */

/** A focus nobody ends stops by itself after this long: forgetting it must not silence every alarm for days. */
export const MAX_OPEN_FOCUS_MS = 12 * 60 * 60_000;

/** An item nobody answered leaves the waiting list after a day. */
export const WAITING_RETENTION_MS = 24 * 60 * 60_000;

/** How far ahead "move" can put a waiting item. */
export const MAX_MOVE_MINUTES = 24 * 60;

/** Lengths offered when starting focus, in minutes. */
export const FOCUS_PRESET_MINUTES: readonly number[] = [25, 50, 90, 120];

/** An alarm that did not ring out loud and waits to be answered: a soft one, or one focus mode held. */
export interface WaitingItem {
  eventId: string;
  /** ISO 8601 scheduled time; with eventId it identifies the occurrence. */
  occurrenceAt: string;
  title: string;
  notes: string | null;
  level: AlarmLevel;
  /** Skipping it needs no reason and costs nothing. */
  skippable: boolean;
  source: 'soft' | 'focus';
  kind?: EventKind;
}

export interface FocusSession {
  /** ISO 8601. */
  startedAt: string;
  /** ISO 8601. Always set; `openEnded` says the person did not choose it. */
  endsAt: string;
  openEnded: boolean;
}

/** What the app shows about focus mode and the waiting list. */
export interface FocusStatus {
  session: FocusSession | null;
  /** Held so far in the running session. */
  held: WaitingItem[];
  /** To answer now: soft alarms, and what the last focus session held. */
  waiting: WaitingItem[];
}

export type WaitingAnswer = { kind: 'done' } | { kind: 'skip' } | { kind: 'move'; minutes: number };

export const NO_FOCUS: FocusStatus = { session: null, held: [], waiting: [] };
