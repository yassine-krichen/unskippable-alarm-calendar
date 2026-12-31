import { alarmLevelOf, isFreelySkippable } from './alarm-levels';
import {
  eventKindOf,
  eventOccurrencesBetween,
  isEventPassable,
  prayerDayKey,
  type OccurrenceSettings,
} from './occurrences';
import { instantMs } from './instant';
import {
  PRAYER_ON_TIME_MINUTES,
  PRAYER_WINDOW_TOLERANCE_MINUTES,
  prayerDayOf,
  prayerWindowEnd,
  resolvePrayerConfig,
  type PrayerConfig,
} from './prayer-times';
import {
  MAX_SHIFT_MS,
  applyModesToInstants,
  buildModeTimeline,
  type ModeTimeline,
  type ModeTimelineSettings,
} from './modes';
import { SKIPPED_REASON, withoutMissed } from './misses';
import { nominalPeriodDays } from './period';
import { dateStringFromDayNumber, dayNumberFromDateString, localDateString } from './time-zone';
import type {
  CompletionRow,
  CompletionStatus,
  EventRow,
  MissRow,
  ModeConfig,
  PrayerName,
  Settings,
} from './types';
import { instantFromZoned } from './wall-time';

export { instantMs, nominalPeriodDays };

// Formula and tiers are fixed in docs/roadmap-v2.md, phase 1. Keep the Kotlin mirror identical.

/** The shortest scoring window: this many days before `now`. */
export const HABIT_WINDOW_DAYS = 28;
/** The longest scoring window, reached by very slow habits. */
export const HABIT_MAX_WINDOW_DAYS = 180;
/** A habit's window is at least this many of its own repeat periods, so slow habits can be ranked. */
export const HABIT_WINDOW_PERIODS = 5;
/** A miss weighs this much in the score's denominator. */
export const HABIT_MISS_WEIGHT = 2;
/** Fewer scored occurrences (done + missed) than this means "Unranked". */
export const HABIT_MIN_SCORED = 5;
/** Credit of a done occurrence never drops below this, however many snoozes it used. */
export const HABIT_MIN_CREDIT = 0.5;
const CREDIT_LOST_PER_SNOOZE = 0.1;
/** Credit of a prayer done after its first 15 minutes but inside its window. On time is 1, a qada is HABIT_MIN_CREDIT. */
export const HABIT_PRAYER_LATE_CREDIT = 0.8;

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;

/**
 * 'paused' is an occurrence a mode skipped (roadmap v2, phase 5): it never rang and is left out of the score
 * and the counts that matter, exactly like 'excused'. A completion still wins over it (done anyway is done).
 */
export type OccurrenceOutcome = 'done' | 'missed' | 'excused' | 'paused' | 'pending';

export type HabitTier = 'unranked' | 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond';

export type HabitEvent = Pick<
  EventRow,
  | 'id'
  | 'title'
  | 'start_at'
  | 'repeat_unit'
  | 'repeat_interval'
  | 'repeat_weekdays'
  | 'ends_at'
  | 'active'
  | 'passable'
  | 'color'
  | 'created_at'
  | 'kind'
  | 'prayer'
  | 'group_id'
> &
  Partial<Pick<EventRow, 'alarm_level' | 'skippable' | 'exam_role' | 'agent_key'>>;

/** `done_at` is what tells a prayer's timing apart; a row without it (a test fixture) counts as on time. */
export type HabitCompletion = Pick<CompletionRow, 'event_id' | 'occurrence_at' | 'snoozes_used'> &
  Partial<Pick<CompletionRow, 'done_at' | 'percent'>> & {
    /** 'skipped' stands for a free skip, which is stored as a miss (see habitRecords). */
    status: CompletionStatus | 'skipped';
  };

/**
 * What scoring reads: the completions that still count, plus the free skips among the misses. Every score (app, CLI,
 * MCP server) goes through here, so they agree.
 */
export function habitRecords<T extends HabitCompletion>(
  completions: readonly T[],
  misses: ReadonlyArray<Pick<MissRow, 'event_id' | 'occurrence_at' | 'created_at' | 'reason'>>
): HabitCompletion[] {
  const skips = misses
    .filter((miss) => miss.reason === SKIPPED_REASON)
    .map((miss) => ({ event_id: miss.event_id, occurrence_at: miss.occurrence_at, status: 'skipped' as const, snoozes_used: 0 }));
  return [...skips, ...withoutMissed(completions, misses)];
}

/**
 * When a prayer was prayed, from done_at: within PRAYER_ON_TIME_MINUTES of its time, inside its window
 * (late), or after the window closed (qada, a made-up prayer). Derived, never stored.
 */
export type PrayerTiming = 'on_time' | 'late' | 'qada';

/** The zone and grace window, plus the prayer fields (a prayer is scored from its times in them). */
export type HabitSettings = Pick<Settings, 'timezone' | 'grace_minutes' | 'stats_start'> &
  OccurrenceSettings &
  ModeTimelineSettings;

/** The evening review's own optional reminder: an alarm the app made, not a habit. */
export const REVIEW_REMINDER_KEY = 'app/evening-review';

/** Scores count from here unless the person moved it (settings.stats_start). */
export const DEFAULT_STATS_START = '2027-01-01';

/** The day scores count from: the setting, the default before the setting exists, null for "all of it". */
export function statsStartOf(settings: Pick<Settings, 'stats_start'>): string | null {
  return settings.stats_start === undefined ? DEFAULT_STATS_START : settings.stats_start;
}

export interface HabitOccurrence {
  /** Scheduled instant of the occurrence. */
  at: Date;
  outcome: OccurrenceOutcome;
  /** Snoozes the completion used; 0 when there is none. */
  snoozesUsed: number;
  /** A done occurrence only: how much of it was done, 25 to 100. */
  percent?: number;
  /** A done prayer only: on time, late or made up (qada). Absent for every other occurrence. */
  timing?: PrayerTiming;
}

/** The id of the one pooled "Prayer" habit in a report: it stands for all five prayer events. */
export const PRAYER_HABIT_ID = 'prayer';

export interface HabitStats {
  /** The event's id, or PRAYER_HABIT_ID for the pooled prayer habit. */
  eventId: string;
  title: string;
  color: string | null;
  done: number;
  missed: number;
  excused: number;
  /** Skipped by a mode: left out of the score like an excused one. */
  paused: number;
  pending: number;
  /** done + missed: the occurrences that count towards the score. */
  scored: number;
  /** The scoring window of this habit in days (28 to 180); streaks use it too. */
  windowDays: number;
  /** 0 to 100, or null when the habit is unranked. Not rounded. */
  score: number | null;
  /** Sum of w * credit over scored occurrences: the score's numerator, before the 100. */
  weightedEarned: number;
  /** Sum of w * (done ? 1 : 2): the score's denominator. */
  weightedPossible: number;
  tier: HabitTier;
  /** Run of done occurrences ending at the latest settled one; excused ones keep it alive without adding. */
  currentStreak: number;
  bestStreak: number;
  /** Oldest first, every occurrence in the window up to `now`. */
  occurrences: HabitOccurrence[];
  /** 'prayer' for the habit that pools the five prayers (see pooledPrayerHabit); absent for an ordinary one. */
  pooled?: 'prayer';
  /**
   * Pooled prayer habit only: how many prayer-days were scored (a day with a done or missed prayer). It is what
   * the rank needs HABIT_MIN_SCORED of, so a single day of five prayers does not rank. Streaks count these days.
   */
  scoredDays?: number;
  /** Pooled prayer habit only: the done prayers by timing, and the missed ones that can still be made up. */
  prayerTimings?: PrayerTimings;
}

export interface PrayerTimings {
  onTime: number;
  late: number;
  qada: number;
  /** Prayers whose window closed with no completion at all: they can still be made up. */
  openQada: number;
}

export interface HabitsReport {
  /**
   * Recurring, active events in the order given, except that the five prayers are one entry (pooled, last):
   * one "Prayer" habit instead of five.
   */
  habits: HabitStats[];
  /** Pooled over ranked habits: 100 * sum(earned) / sum(possible); null when none is ranked. */
  overallScore: number | null;
  overallTier: HabitTier;
  /**
   * Habits left out because their occurrences could not be computed (malformed prayer settings, such as a
   * location with no prayer times). The rest of the report is unaffected.
   */
  failed: HabitEvent[];
}

/** Credit of one done occurrence: 1 minus 0.1 per snooze, never below 0.5, times how much of it was done. */
export function doneCredit(snoozesUsed: number, percent: number = 100): number {
  const snoozed = Math.max(HABIT_MIN_CREDIT, 1 - CREDIT_LOST_PER_SNOOZE * Math.max(0, snoozesUsed));
  return snoozed * (percent / 100);
}

/** Credit of a done prayer by timing: on time 1, late 0.8, qada 0.5. Snoozes play no part for a prayer. */
export function prayerCredit(timing: PrayerTiming): number {
  if (timing === 'on_time') return 1;
  return timing === 'late' ? HABIT_PRAYER_LATE_CREDIT : HABIT_MIN_CREDIT;
}

/**
 * Recency weight of an occurrence `daysAgo` days before now: 1 now, 0.5 one half-life ago,
 * 0.25 two half-lives ago. The half-life is half the habit's window (14 days for 28).
 */
export function recencyWeight(daysAgo: number, halfLifeDays: number = HABIT_WINDOW_DAYS / 2): number {
  return Math.pow(0.5, daysAgo / halfLifeDays);
}

/** max(28 days, 5 repeat periods), capped at 180 days. */
export function habitWindowDays(
  event: Pick<EventRow, 'repeat_unit' | 'repeat_interval' | 'repeat_weekdays'>
): number {
  return Math.min(
    HABIT_MAX_WINDOW_DAYS,
    Math.max(HABIT_WINDOW_DAYS, HABIT_WINDOW_PERIODS * nominalPeriodDays(event))
  );
}

/** Bronze below 40, Silver 40, Gold 60, Platinum 75, Diamond 90 and up; null is Unranked. */
export function tierForScore(score: number | null): HabitTier {
  if (score === null) return 'unranked';
  if (score >= 90) return 'diamond';
  if (score >= 75) return 'platinum';
  if (score >= 60) return 'gold';
  if (score >= 40) return 'silver';
  return 'bronze';
}

/** Whole-number score for display. Floors, so a displayed 60 is never a 59.6 sitting in Silver. */
export function displayScore(score: number): number {
  return Math.floor(score);
}

/**
 * A habit is a recurring event; one-off events are not scored. Each of the five prayers is scored (Done means
 * prayed) and the report pools them into one "Prayer" habit; the pre-prayer reminders are not, they are only a
 * nudge towards it. Yearly alarms are not habits (a rank needs 5 occurrences, so 5 years) and neither is
 * anything made by the birthday / anniversary template (`group_id`): a missed birthday wish is not a lapse.
 */
export function isHabit(event: Pick<EventRow, 'repeat_unit' | 'active' | 'kind' | 'group_id'> & Partial<Pick<EventRow, 'agent_key'>>): boolean {
  if (!event.active || event.agent_key === REVIEW_REMINDER_KEY) return false;
  const kind = eventKindOf(event);
  if (kind === 'prayer') return true;
  if (kind !== 'normal' || event.repeat_unit === 'none' || event.repeat_unit === 'year') return false;
  return event.group_id == null;
}

export function completionKey(eventId: string, occurrenceMs: number): string {
  return `${eventId}|${occurrenceMs}`;
}

/**
 * Indexes completions by event and occurrence instant. A 'done' row beats a 'skipped_cheat' row
 * for the same occurrence, so a double write can never turn a done into an excuse.
 */
export function indexCompletions(
  completions: readonly HabitCompletion[]
): Map<string, HabitCompletion> {
  const index = new Map<string, HabitCompletion>();
  for (const completion of completions) {
    const ms = instantMs(completion.occurrence_at);
    if (Number.isNaN(ms)) continue;
    const key = completionKey(completion.event_id, ms);
    const existing = index.get(key);
    if (existing === undefined || (existing.status !== 'done' && completion.status === 'done')) {
      index.set(key, completion);
    }
  }
  return index;
}

export interface ClassifyInput {
  /** Whether a cheat day can excuse it; use isEventPassable, which is false for every prayer. */
  passable: boolean;
  /** A recorded skip excuses it (isFreelySkippable). */
  skippable?: boolean;
  /** Never a miss: not answering it excuses it too (a soft alarm). */
  neverMissed?: boolean;
  at: Date;
  now: Date;
  completion: Pick<HabitCompletion, 'status'> | undefined;
  cheatDays: ReadonlySet<string>;
  timezone: string;
  graceMinutes: number;
  /** A mode skipped it (see applyModesToInstants): it never rang. */
  paused?: boolean;
}

/**
 * Outcome of one occurrence. A done completion always wins. Then a paused one (a mode skipped it) is
 * 'paused', whatever else is true. Then a cheat day (local date in the
 * settings zone) or a skipped_cheat completion excuses it, but only for a passable event, since a
 * non-passable alarm rings through cheat days. Otherwise it is
 * pending until now is more than grace_minutes past it (exactly grace_minutes is still pending,
 * like shouldRingMissedOccurrence), then missed.
 */
export function classifyOccurrence(input: ClassifyInput): OccurrenceOutcome {
  if (input.completion?.status === 'done') return 'done';
  if (input.paused === true) return 'paused';
  if (input.passable) {
    if (input.completion?.status === 'skipped_cheat') return 'excused';
    if (input.cheatDays.has(localDateString(input.at, input.timezone))) return 'excused';
  }
  if (input.skippable === true && input.completion?.status === 'skipped') return 'excused';
  const lateMs = input.now.getTime() - input.at.getTime();
  if (lateMs <= input.graceMinutes * MS_PER_MINUTE) return 'pending';
  return input.neverMissed === true ? 'excused' : 'missed';
}

export interface ClassifyPrayerInput {
  at: Date;
  /** When the prayer's window closes (prayerWindowEnd); null falls back to `at` plus the grace window. */
  windowEnd: Date | null;
  now: Date;
  completion: Pick<HabitCompletion, 'status' | 'done_at'> | undefined;
  graceMinutes: number;
  /** A mode skipped it. Not possible for a prayer today; kept so the two classifiers behave alike. */
  paused?: boolean;
}

/**
 * Timing of a prayer done at `doneAt`: on time up to PRAYER_ON_TIME_MINUTES after `at`, late up to the window
 * end plus PRAYER_WINDOW_TOLERANCE_MINUTES, qada after that. No done_at (or an unreadable one) is on time.
 */
export function prayerTimingOf(at: Date, windowEnd: Date, doneAt: string | undefined): PrayerTiming {
  const doneMs = doneAt === undefined ? Number.NaN : instantMs(doneAt);
  if (Number.isNaN(doneMs) || doneMs <= at.getTime() + PRAYER_ON_TIME_MINUTES * MS_PER_MINUTE) return 'on_time';
  return doneMs <= windowEnd.getTime() + PRAYER_WINDOW_TOLERANCE_MINUTES * MS_PER_MINUTE ? 'late' : 'qada';
}

/**
 * Outcome of one prayer occurrence. A done completion wins, with its timing. Otherwise it is pending while now
 * is not past the window end, and missed after (a missed prayer can still be made up, see prayerLog).
 */
export function classifyPrayerOccurrence(input: ClassifyPrayerInput): {
  outcome: OccurrenceOutcome;
  timing?: PrayerTiming;
} {
  const windowEnd = input.windowEnd ?? new Date(input.at.getTime() + input.graceMinutes * MS_PER_MINUTE);
  if (input.completion?.status === 'done') {
    return { outcome: 'done', timing: prayerTimingOf(input.at, windowEnd, input.completion.done_at) };
  }
  if (input.paused === true) return { outcome: 'paused' };
  return { outcome: input.now.getTime() > windowEnd.getTime() ? 'missed' : 'pending' };
}

/**
 * Longest and trailing runs of done occurrences. Pending ones are skipped and excused ones keep
 * a run alive without lengthening it, so cheat days cannot inflate a streak; a miss resets it.
 */
function streaks(outcomes: readonly OccurrenceOutcome[]): { current: number; best: number } {
  let run = 0;
  let best = 0;
  for (const outcome of outcomes) {
    if (outcome === 'missed') run = 0;
    else if (outcome === 'done') run += 1;
    best = Math.max(best, run);
  }
  return { current: run, best };
}

/** done_at as a sortable number; a row without one (a fixture) counts as the earliest, like "on time". */
function doneAtMs(completion: HabitCompletion): number {
  const ms = completion.done_at === undefined ? Number.NaN : instantMs(completion.done_at);
  return Number.isNaN(ms) ? -Infinity : ms;
}

/**
 * The event's completions keyed by prayer-day; a done row beats a skipped one on the same day, and among several
 * done rows (a settings change can leave two instants for one prayer-day) the earliest done_at wins, so the result
 * does not depend on the order the rows were read in.
 */
function completionsByPrayerDay(
  event: HabitEvent,
  completions: ReadonlyMap<string, HabitCompletion>,
  settings: HabitSettings
): Map<string, HabitCompletion> {
  const byDay = new Map<string, HabitCompletion>();
  for (const completion of completions.values()) {
    if (completion.event_id !== event.id) continue;
    const ms = instantMs(completion.occurrence_at);
    if (Number.isNaN(ms)) continue;
    const key = prayerDayKey(event, new Date(ms), settings);
    if (key === null) continue;
    const existing = byDay.get(key);
    const better =
      existing === undefined ||
      (existing.status !== 'done' && completion.status === 'done') ||
      (existing.status === 'done' && completion.status === 'done' && doneAtMs(completion) < doneAtMs(existing));
    if (better) byDay.set(key, completion);
  }
  return byDay;
}

/**
 * The completion of a normal alarm's occurrence: at its own instant, at its original instant if a mode moved it,
 * or at the instant a shift rule of the alarm would put it (ModeTimeline.matchInstants), so a Done pressed at a
 * shifted time still counts once the mode is over. A done row wins over a skipped one.
 */
function completionNear(
  event: HabitEvent,
  completions: ReadonlyMap<string, HabitCompletion>,
  atMs: number,
  originalMs: number,
  timeline: ModeTimeline
): HabitCompletion | undefined {
  const instants = new Set([...timeline.matchInstants(event, atMs), originalMs]);
  let found: HabitCompletion | undefined;
  for (const ms of instants) {
    const completion = completions.get(completionKey(event.id, ms));
    if (completion?.status === 'done') return completion;
    found ??= completion;
  }
  return found;
}

/**
 * The records of an alarm that no longer sit on one of its rings, by local day. Changing an alarm's time re-times its
 * past rings too; a Done from before the change still belongs to the ring of its day. Only for alarms that ring at most
 * once a day, where the day settles which one is meant.
 */
export function recordsByDay<T extends Pick<CompletionRow, 'event_id' | 'occurrence_at'>>(
  event: Pick<EventRow, 'id' | 'kind' | 'repeat_unit'>,
  records: Iterable<T>,
  taken: ReadonlySet<number>,
  timezone: string
): Map<string, T> {
  const byDay = new Map<string, T>();
  if (eventKindOf(event) !== 'normal' || event.repeat_unit === 'hour' || event.repeat_unit === 'none') return byDay;
  for (const record of records) {
    if (record.event_id !== event.id) continue;
    const ms = instantMs(record.occurrence_at);
    if (Number.isNaN(ms) || taken.has(ms)) continue;
    byDay.set(localDateString(new Date(ms), timezone), record);
  }
  return byDay;
}

/** When an alarm can first be judged: not before it was made, nor a prayer before the prayers were switched on. */
export function scoredSinceMs(event: HabitEvent, settings: HabitSettings): number {
  const createdMs = event.created_at === undefined ? Number.NaN : instantMs(event.created_at);
  // A stretch with prayers off is not scored as missed when they come back.
  const enabledMs =
    eventKindOf(event) === 'normal' || !settings.prayers_enabled_since ? Number.NaN : instantMs(settings.prayers_enabled_since);
  return Math.max(Number.isNaN(createdMs) ? -Infinity : createdMs, Number.isNaN(enabledMs) ? -Infinity : enabledMs);
}

/** The first instant of the stats start day; -Infinity when everything counts. */
export function statsStartMs(settings: HabitSettings): number {
  return settings.stats_start ? instantFromZoned(settings.stats_start, '00:00', settings.timezone).getTime() : -Infinity;
}

/** One ring of an alarm and what became of it: what scores, reviews and suggestions are all made from. */
export interface ClassifiedRing extends HabitOccurrence {
  /** Before a mode moved it; the same as `at` otherwise. */
  original: Date;
  /** The record it was judged by, if there is one. */
  completion: HabitCompletion | undefined;
}

/** Every ring of an alarm from `fromMs` up to but not including `toMs`, oldest first, classified as of `now`. */
export function classifyRings(
  event: HabitEvent,
  completions: ReadonlyMap<string, HabitCompletion>,
  cheatDays: ReadonlySet<string>,
  settings: HabitSettings,
  now: Date,
  timeline: ModeTimeline,
  fromMs: number,
  toMs: number
): ClassifiedRing[] {
  if (fromMs >= toMs) return [];
  // A shift moves an occurrence up to 12 hours, so ask for that much more on both sides and keep what
  // rings inside the range. Without modes (or for a prayer) nothing moves and the range is exact.
  const slack = timeline.active && eventKindOf(event) === 'normal' ? MAX_SHIFT_MS : 0;
  const instants = eventOccurrencesBetween(event, new Date(fromMs - slack), new Date(toMs + slack), settings);
  const moded = applyModesToInstants(event, instants, timeline).filter((m) => m.at.getTime() >= fromMs && m.at.getTime() < toMs);

  // A prayer's completion is matched by prayer-day, not exact instant: an offset or location change after
  // "prayed" moves the alarm by minutes and must not turn that prayer into a miss.
  const prayerCompletions = eventKindOf(event) === 'normal' ? null : completionsByPrayerDay(event, completions, settings);
  // A prayer is scored by its window and timing instead of grace and snoozes.
  const prayerConfig = eventKindOf(event) === 'prayer' && event.prayer != null ? resolvePrayerConfig(settings) : null;

  // A shifted occurrence is matched where it rang, or, for a Done pressed before the shift took effect,
  // by its original instant.
  const exact =
    prayerCompletions === null ? moded.map(({ at, original }) => completionNear(event, completions, at.getTime(), original.getTime(), timeline)) : [];
  const byDay =
    prayerCompletions === null && exact.includes(undefined)
      ? recordsByDay(event, completions.values(), new Set(exact.flatMap((row) => (row === undefined ? [] : [instantMs(row.occurrence_at)]))), settings.timezone)
      : null;

  return moded.map(({ at, original, paused }, index): ClassifiedRing => {
    const completion =
      prayerCompletions === null
        ? (exact[index] ?? byDay?.get(localDateString(original, settings.timezone)))
        : prayerCompletions.get(prayerDayKey(event, at, settings) ?? '');
    const prayer =
      prayerConfig !== null && event.prayer != null
        ? classifyPrayerOccurrence({
            at,
            windowEnd: prayerWindowEnd(prayerConfig, event.prayer, at, settings.timezone),
            now,
            completion,
            graceMinutes: settings.grace_minutes,
            paused,
          })
        : null;
    const outcome =
      prayer?.outcome ??
      classifyOccurrence({
        passable: isEventPassable(event),
        skippable: isFreelySkippable(event),
        neverMissed: eventKindOf(event) === 'normal' && alarmLevelOf(event) === 'soft',
        at,
        now,
        completion,
        cheatDays,
        timezone: settings.timezone,
        graceMinutes: settings.grace_minutes,
        paused,
      });
    return {
      at,
      original,
      completion,
      outcome,
      snoozesUsed: outcome === 'done' ? (completion?.snoozes_used ?? 0) : 0,
      ...(outcome === 'done' ? { percent: completion?.percent ?? 100 } : {}),
      ...(prayer?.timing === undefined ? {} : { timing: prayer.timing }),
    };
  });
}

/**
 * Stats of one recurring event over its window (28 days or more, see habitWindowDays) up to `now`,
 * but never before the event was created: occurrences earlier than created_at are not scored.
 * score = 100 * sum(w * credit) / sum(w * (done ? 1 : 2)), over done and missed occurrences only.
 */
export function computeHabitStats(
  event: HabitEvent,
  completions: ReadonlyMap<string, HabitCompletion>,
  cheatDays: ReadonlySet<string>,
  settings: HabitSettings,
  now: Date,
  /** The modes in effect over the window; paused occurrences are left out of the score, shifted ones are scored where they rang. */
  modes: ModeTimeline | undefined = undefined
): HabitStats {
  const windowDays = habitWindowDays(event);
  const floorMs = Math.max(now.getTime() - windowDays * MS_PER_DAY, statsStartMs(settings), scoredSinceMs(event, settings));
  const timeline = modes ?? buildModeTimeline(undefined, settings);
  const counts = { done: 0, missed: 0, excused: 0, paused: 0, pending: 0 };
  const occurrences: HabitOccurrence[] = [];
  let earned = 0;
  let possible = 0;

  // The range is half-open; +1 ms makes an occurrence exactly at `now` count. A stats start still to come leaves
  // nothing to score yet.
  for (const ring of classifyRings(event, completions, cheatDays, settings, now, timeline, floorMs, now.getTime() + 1)) {
    const { at, outcome, snoozesUsed, percent, timing } = ring;
    counts[outcome] += 1;
    occurrences.push({ at, outcome, snoozesUsed, ...(percent === undefined ? {} : { percent }), ...(timing === undefined ? {} : { timing }) });

    const weight = recencyWeight((now.getTime() - at.getTime()) / MS_PER_DAY, windowDays / 2);
    if (outcome === 'done') {
      earned += weight * (timing === undefined ? doneCredit(snoozesUsed, percent) : prayerCredit(timing));
      possible += weight;
    } else if (outcome === 'missed') {
      possible += weight * HABIT_MISS_WEIGHT;
    }
  }

  const scored = counts.done + counts.missed;
  const score = scored >= HABIT_MIN_SCORED ? (100 * earned) / possible : null;
  const run = streaks(occurrences.map((occurrence) => occurrence.outcome));

  return {
    eventId: event.id,
    title: event.title,
    color: event.color,
    ...counts,
    scored,
    windowDays,
    score,
    weightedEarned: earned,
    weightedPossible: possible,
    tier: tierForScore(score),
    currentStreak: run.current,
    bestStreak: run.best,
    occurrences,
  };
}

/**
 * One prayer-day's outcome from its prayers' outcomes: a miss anywhere breaks it, a prayer still to come (or
 * inside its window) leaves it open, and it is done once every prayer of that day was prayed in time (on time or
 * late). A day whose only shortfall is a qada ('qada' stands for a done prayer made up after its window), and a day
 * with only excused or paused prayers, keeps a streak alive without adding to it.
 */
export function prayerDayOutcome(outcomes: ReadonlyArray<OccurrenceOutcome | 'qada'>): OccurrenceOutcome {
  if (outcomes.includes('missed')) return 'missed';
  if (outcomes.includes('pending')) return 'pending';
  // A made-up prayer is neutral: it keeps the streak alive (so making one up repairs a miss) without adding to it.
  if (outcomes.includes('qada')) return 'excused';
  if (outcomes.includes('done')) return 'done';
  return outcomes.includes('excused') ? 'excused' : 'paused';
}

/**
 * Pools the stats of the prayer events into the single "Prayer" habit. Counts, weighted credit and weighted
 * possible are summed, so the score is the pooled one (100 * sum earned / sum possible, like the overall score).
 * The streak runs over prayer-days, oldest first. A prayer-day is the day a prayer was computed for (`prayerDayOf`,
 * the same day completions are matched by), not the local date of its instant, so an Isha pushed past midnight by an
 * offset stays with its own day. A day is done only when every prayer of that day was prayed, one miss makes it missed
 * and resets the streak, and a day with a prayer still to come or inside its late window is skipped (pending). Two
 * days can be incomplete without being the person's doing, and are left out of the days and the streak altogether:
 * the first day, when the scoring window (or the moment the prayers were switched on, or the alarms created) starts
 * part-way through it, and the last day while its later prayers have not come yet, so a streak does not grow at Fajr.
 * The per-prayer counts and the score still include the prayers that fall inside the window. It is ranked from
 * HABIT_MIN_SCORED scored days, the same "five days of evidence" each prayer needed on its own.
 */
function pooledPrayerHabit(
  prayers: ReadonlyArray<{ event: HabitEvent; stats: HabitStats }>,
  settings: HabitSettings
): HabitStats {
  const parts = prayers.map(({ stats }) => stats);
  const config = resolvePrayerConfig(settings);
  const tagged = prayers
    .flatMap(({ event, stats }) => stats.occurrences.map((occurrence) => ({ event, occurrence })))
    .sort((a, b) => a.occurrence.at.getTime() - b.occurrence.at.getTime());
  const occurrences = tagged.map(({ occurrence }) => occurrence);
  const days = new Map<number, Array<OccurrenceOutcome | 'qada'>>();
  for (const { event, occurrence } of tagged) {
    const day =
      config !== null && event.prayer != null
        ? prayerDayOf(config, event.prayer, occurrence.at, settings.timezone)
        : dayNumberFromDateString(localDateString(occurrence.at, settings.timezone));
    // A made-up prayer is told apart here so the day can stay neutral for the streak (see prayerDayOutcome).
    days.set(day, [...(days.get(day) ?? []), occurrence.timing === 'qada' ? 'qada' : occurrence.outcome]);
  }
  const ordered = [...days].sort(([a], [b]) => a - b);
  const keptDays = ordered
    .filter(([, outcomes], index) => !(index === 0 && outcomes.length < parts.length))
    .map(([, outcomes], index, kept) => {
      const outcome = prayerDayOutcome(outcomes);
      const lastDayOpen = index === kept.length - 1 && outcomes.length < parts.length;
      return {
        outcome: lastDayOpen && outcome !== 'missed' ? ('pending' as const) : outcome,
        hasQada: outcomes.includes('qada'),
      };
    });
  const dayOutcomes = keptDays.map((day) => day.outcome);
  // A day settled with a made-up prayer is evidence too, though it neither adds to nor breaks the streak.
  const scoredDays = keptDays.filter(
    ({ outcome, hasQada }) => outcome === 'done' || outcome === 'missed' || (outcome === 'excused' && hasQada)
  ).length;
  const prayerTimings: PrayerTimings = { onTime: 0, late: 0, qada: 0, openQada: 0 };
  for (const { outcome, timing } of occurrences) {
    if (timing === 'on_time') prayerTimings.onTime += 1;
    else if (timing === 'late') prayerTimings.late += 1;
    else if (timing === 'qada') prayerTimings.qada += 1;
    else if (outcome === 'missed') prayerTimings.openQada += 1;
  }
  const sum = (pick: (part: HabitStats) => number): number => parts.reduce((total, part) => total + pick(part), 0);
  const earned = sum((part) => part.weightedEarned);
  const possible = sum((part) => part.weightedPossible);
  const score = scoredDays >= HABIT_MIN_SCORED && possible > 0 ? (100 * earned) / possible : null;
  const run = streaks(dayOutcomes);
  const done = sum((part) => part.done);
  const missed = sum((part) => part.missed);

  return {
    eventId: PRAYER_HABIT_ID,
    title: 'Prayer',
    color: null,
    done,
    missed,
    excused: sum((part) => part.excused),
    paused: sum((part) => part.paused),
    pending: sum((part) => part.pending),
    scored: done + missed,
    windowDays: Math.max(HABIT_WINDOW_DAYS, ...parts.map((part) => part.windowDays)),
    score,
    weightedEarned: earned,
    weightedPossible: possible,
    tier: tierForScore(score),
    currentStreak: run.current,
    bestStreak: run.best,
    occurrences,
    pooled: 'prayer',
    scoredDays,
    prayerTimings,
  };
}

/**
 * Stats for every recurring active event (the five prayers pooled into one "Prayer" habit), plus the overall score pooled over the ranked habits:
 * 100 * sum(earned) / sum(possible), each habit using its own per-occurrence weights, so a
 * habit with more recent scored occurrences counts for more. Unranked habits do not enter it.
 */
export function computeHabitsReport(
  events: readonly HabitEvent[],
  completions: readonly HabitCompletion[],
  cheatDays: readonly string[],
  settings: HabitSettings,
  now: Date,
  /** The modes: paused occurrences are left out of every habit's score (roadmap v2, phase 5). */
  modes?: ModeConfig
): HabitsReport {
  const index = indexCompletions(completions);
  const timeline = buildModeTimeline(modes, settings);
  const cheatDaySet = new Set(cheatDays);
  const habits: HabitStats[] = [];
  const prayers: Array<{ event: HabitEvent; stats: HabitStats }> = [];
  const failed: HabitEvent[] = [];
  for (const event of events.filter(isHabit)) {
    try {
      const stats = computeHabitStats(event, index, cheatDaySet, settings, now, timeline);
      if (eventKindOf(event) === 'prayer') prayers.push({ event, stats });
      else habits.push(stats);
    } catch {
      // One unusable event must not take the whole Stats screen down.
      failed.push(event);
    }
  }

  if (prayers.length > 0) habits.push(pooledPrayerHabit(prayers, settings));

  // The pooled prayer habit enters once, with its own summed numerator and denominator.
  let earned = 0;
  let possible = 0;
  for (const habit of habits) {
    if (habit.score === null) continue;
    earned += habit.weightedEarned;
    possible += habit.weightedPossible;
  }
  const overallScore = possible > 0 ? (100 * earned) / possible : null;
  return { habits, overallScore, overallTier: tierForScore(overallScore), failed };
}

/** 'pending' is inside its window (or still to come), 'missed' is past it with no completion: a qada is open. */
export type PrayerLogTier = PrayerTiming | 'pending' | 'missed';

export interface PrayerLogEntry {
  eventId: string;
  prayer: PrayerName;
  at: Date;
  /**
   * The prayer-day ('yyyy-MM-dd') the prayer belongs to (prayerDayOf), which is what a person calls its date and what
   * `alarm-cal qada done --date` takes. It differs from the clock date of `at` for an Isha pushed past midnight.
   */
  day: string;
  /** Null when the prayer settings give no usable window (the grace window applies instead). */
  windowEnd: Date | null;
  tier: PrayerLogTier;
}

/**
 * Every prayer occurrence from `fromMs` to `toMs` (default: now), oldest first, with what became of it. One
 * source for the app's Qada list and the CLI: a 'missed' entry is a prayer the person can still make up, a
 * 'qada' one was made up. Starts no earlier than the prayers were switched on or their events created, like the
 * score. A prayer event the settings cannot compute is left out, not an error.
 */
export function prayerLog(
  events: readonly HabitEvent[],
  completions: readonly HabitCompletion[],
  settings: HabitSettings,
  now: Date,
  fromMs: number,
  toMs: number = now.getTime()
): PrayerLogEntry[] {
  const index = indexCompletions(completions);
  const enabledMs = settings.prayers_enabled_since ? instantMs(settings.prayers_enabled_since) : Number.NaN;
  const entries: PrayerLogEntry[] = [];
  for (const event of events) {
    if (!event.active || eventKindOf(event) !== 'prayer' || event.prayer == null) continue;
    try {
      const config: PrayerConfig | null = resolvePrayerConfig(settings);
      if (config === null) continue;
      const createdMs = event.created_at === undefined ? Number.NaN : instantMs(event.created_at);
      const floorMs = Math.max(
        fromMs,
        Number.isNaN(createdMs) ? -Infinity : createdMs,
        Number.isNaN(enabledMs) ? -Infinity : enabledMs
      );
      const byDay = completionsByPrayerDay(event, index, settings);
      // The range is half-open; +1 ms makes an occurrence exactly at `toMs` count.
      for (const at of eventOccurrencesBetween(event, new Date(floorMs), new Date(toMs + 1), settings)) {
        const windowEnd = prayerWindowEnd(config, event.prayer, at, settings.timezone);
        const result = classifyPrayerOccurrence({
          at,
          windowEnd,
          now,
          completion: byDay.get(prayerDayKey(event, at, settings) ?? ''),
          graceMinutes: settings.grace_minutes,
        });
        const tier: PrayerLogTier = result.timing ?? (result.outcome === 'missed' ? 'missed' : 'pending');
        const day = dateStringFromDayNumber(prayerDayOf(config, event.prayer, at, settings.timezone));
        entries.push({ eventId: event.id, prayer: event.prayer, at, day, windowEnd, tier });
      }
    } catch {
      // Same policy as computeHabitsReport: one unusable event must not take the whole screen down.
    }
  }
  return entries.sort((a, b) => a.at.getTime() - b.at.getTime());
}
