import { PRAYER_LATER_MINUTES } from '@alarm-calendar/core';
import type { CantNowChoice, WaitingAnswer } from '@alarm-calendar/core';

import { parseOccurrenceId } from './alarm-ipc';

export interface LaterRequest {
  occurrenceId: string;
  minutes: number;
}

export interface CantNowRequest {
  occurrenceId: string;
  /** The variant of the button the person pressed (what the screen showed). */
  shown: CantNowChoice;
}

/**
 * The payload of the alarm window's Later call: exactly an occurrence id and one of the preset minutes. Kept out
 * of alarm-ipc.ts because that file is bundled into the preload, which must not pull in core's prayer code.
 * Null for anything else (the renderer is not trusted).
 */
export function parseLaterRequest(payload: unknown): LaterRequest | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const { occurrenceId, minutes } = payload as Record<string, unknown>;
  if (parseOccurrenceId(occurrenceId) === null) return null;
  if (typeof minutes !== 'number' || !Number.isInteger(minutes) || !PRAYER_LATER_MINUTES.includes(minutes)) return null;
  return { occurrenceId: occurrenceId as string, minutes };
}

/** The payload of the Can't now call: an occurrence id and the variant that was on the button. Null for anything else. */
export function parseCantNowRequest(payload: unknown): CantNowRequest | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const { occurrenceId, shown } = payload as Record<string, unknown>;
  if (parseOccurrenceId(occurrenceId) === null) return null;
  if (shown !== 'until_last_call' && shown !== 'give_up') return null;
  return { occurrenceId: occurrenceId as string, shown };
}

export interface SkipRequest {
  occurrenceId: string;
  reason: string;
  note: string | null;
}

/** The "I can't do it" payload; the reason itself is checked by the scheduler. */
export function parseSkipRequest(payload: unknown): SkipRequest | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const { occurrenceId, reason, note } = payload as Record<string, unknown>;
  if (typeof occurrenceId !== 'string' || typeof reason !== 'string' || reason.length > 40) return null;
  if (note !== null && typeof note !== 'string') return null;
  return { occurrenceId, reason, note };
}

export interface DecidingRequest {
  occurrenceId: string;
  open: boolean;
}

export function parseDecidingRequest(payload: unknown): DecidingRequest | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const { occurrenceId, open } = payload as Record<string, unknown>;
  if (typeof occurrenceId !== 'string' || typeof open !== 'boolean') return null;
  return { occurrenceId, open };
}

/** A focus length in minutes, or null for "until stopped"; undefined for anything else. The scheduler checks the range. */
export function parseFocusMinutes(payload: unknown): number | null | undefined {
  if (payload === null) return null;
  return typeof payload === 'number' && Number.isInteger(payload) ? payload : undefined;
}

export interface AnswerWaitingRequest {
  occurrenceId: string;
  answer: WaitingAnswer;
}

export function parseAnswerWaitingRequest(payload: unknown): AnswerWaitingRequest | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const { occurrenceId, answer } = payload as Record<string, unknown>;
  if (typeof occurrenceId !== 'string' || parseOccurrenceId(occurrenceId) === null) return null;
  if (typeof answer !== 'object' || answer === null) return null;
  const { kind, minutes } = answer as Record<string, unknown>;
  if (kind === 'done' || kind === 'skip') return { occurrenceId, answer: { kind } };
  if (kind === 'move' && typeof minutes === 'number') return { occurrenceId, answer: { kind, minutes } };
  return null;
}
