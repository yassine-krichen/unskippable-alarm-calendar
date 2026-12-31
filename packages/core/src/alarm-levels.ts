import type { AlarmLevel, EventRow } from './types';

/**
 * How much an alarm insists. 'hard': full screen, rings through focus mode. 'normal': full screen, held during focus.
 * 'soft': a quiet notification that can be ignored; it is never scored as a miss.
 */
export const ALARM_LEVELS: readonly { id: AlarmLevel; label: string; description: string }[] = [
  { id: 'hard', label: 'Hard', description: 'Full screen, and rings even in focus mode.' },
  { id: 'normal', label: 'Normal', description: 'Full screen with a gentler sound. Focus mode holds it.' },
  { id: 'soft', label: 'Soft', description: 'A quiet notification. Skip it freely, it never costs you score.' },
];

export function isAlarmLevel(value: unknown): value is AlarmLevel {
  return value === 'hard' || value === 'normal' || value === 'soft';
}

// The same patterns are in the backfill of supabase/migrations/20261231100000_alarm_levels.sql.
const WAKE_TITLE = /\bwak(?:e|ing)(?:[\s-]?up)?\b/i;
const NAP_TITLE = /\bnaps?\b/i;

type LevelSource = Pick<EventRow, 'title'> & Partial<Pick<EventRow, 'kind' | 'exam_role' | 'alarm_level'>>;

/** The level of an alarm nobody chose one for: prayers, exams and waking up insist, naps do not. */
export function defaultAlarmLevel(event: Omit<LevelSource, 'alarm_level'>): AlarmLevel {
  if (event.kind === 'prayer' || event.exam_role === 'exam') return 'hard';
  if (event.kind === 'pre_prayer') return 'normal';
  // "Wake up from nap" wakes someone, so waking is looked at first.
  if (WAKE_TITLE.test(event.title)) return 'hard';
  return NAP_TITLE.test(event.title) ? 'soft' : 'normal';
}

/** The alarm's level: the one chosen, else the default for what it is. */
export function alarmLevelOf(event: LevelSource): AlarmLevel {
  return isAlarmLevel(event.alarm_level) ? event.alarm_level : defaultAlarmLevel(event);
}

/** Whether skipping it is fine: one tap, no reason, no effect on the score. */
export function isFreelySkippable(event: LevelSource & Partial<Pick<EventRow, 'skippable'>>): boolean {
  if (event.kind === 'prayer') return false;
  return event.skippable === true || alarmLevelOf(event) === 'soft';
}

/** What doing an alarm's minimum version counts as, in percent. */
export const MIN_VERSION_PERCENT = 50;
