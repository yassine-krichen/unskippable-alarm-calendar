import {
  classifyRings,
  completionKey,
  habitRecords,
  indexCompletions,
  isHabit,
  recordsByDay,
  REVIEW_REMINDER_KEY,
  scoredSinceMs,
  type HabitCompletion,
  type HabitSettings,
  type PrayerTiming,
} from './habits';
import { instantMs } from './instant';
import { SKIPPED_REASON, missReasonLabel, summarizeMisses, type MissCount } from './misses';
import { buildModeTimeline } from './modes';
import { eventKindOf } from './occurrences';
import { isOverdue, type TaskRow } from './tasks';
import type { CompletionRow, EventRow, MissRow, ModeConfig } from './types';
import { addDays, startOfZonedDay, weekdayOfDate, zonedDate } from './wall-time';

/**
 * What became of everything that rang, day by day. The evening review corrects it, the weekly review and a chat
 * assistant read it. Pure: the app, the command line and the MCP server say the same thing.
 */

/** What a review reads of a completion: what scoring does, and why it was not all of it. */
export type ReviewCompletion = HabitCompletion & Partial<Pick<CompletionRow, 'partial_reason'>>;

export interface ReviewData {
  events: readonly EventRow[];
  completions: readonly ReviewCompletion[];
  misses: readonly MissRow[];
  cheatDays: readonly string[];
  settings: HabitSettings;
  modes?: ModeConfig | undefined;
}

/** 'open': still inside its time. 'excused' and 'paused' never count against anyone. */
export type ReviewOutcome = 'done' | 'partial' | 'missed' | 'excused' | 'paused' | 'open';

export interface ReviewEntry {
  eventId: string;
  title: string;
  /** When it rang. */
  at: Date;
  /** The instant its record is kept under, so a correction replaces it instead of adding another. */
  recordAt: string;
  outcome: ReviewOutcome;
  /** 25, 50 or 75 for a partial one. */
  percent: number | null;
  /** Why it was missed or not all of it: a MISS_REASONS id, or free text for a partial one. */
  reason: string | null;
  /** The person's own words for "Other". */
  note: string | null;
  /** False for one nobody answered: it counts as missed, but nobody said so. */
  answered: boolean;
  /** Somebody said how much of it was done, rather than only pressing Done on the alarm. */
  rated: boolean;
  /** Length of its block in the calendar. */
  minutes: number;
  /** Set for one of the five prayers. */
  prayer: boolean;
  timing: PrayerTiming | null;
  repeating: boolean;
}

/** Everything that rang from `from` through `to` (days, both included) up to `now`, oldest first. */
export function reviewEntries(data: ReviewData, from: string, to: string, now: Date): ReviewEntry[] {
  const { events, completions, misses, cheatDays, settings } = data;
  const tz = settings.timezone;
  const fromMs = startOfZonedDay(from, tz).getTime();
  const toMs = Math.min(startOfZonedDay(addDays(to, 1), tz).getTime(), now.getTime() + 1);
  const index = indexCompletions(habitRecords(completions, misses));
  const cheat = new Set(cheatDays);
  const timeline = buildModeTimeline(data.modes, settings);
  const missByKey = new Map(misses.map((miss) => [completionKey(miss.event_id, instantMs(miss.occurrence_at)), miss]));

  const entries: ReviewEntry[] = [];
  for (const event of events) {
    const kind = eventKindOf(event);
    if (!event.active || kind === 'pre_prayer' || event.agent_key === REVIEW_REMINDER_KEY) continue;
    // A one-off alarm was there before its row existed only in a restored backup; it still rang once.
    const since = event.repeat_unit === 'none' ? -Infinity : scoredSinceMs(event, settings);
    let rings;
    try {
      rings = classifyRings(event, index, cheat, settings, now, timeline, Math.max(fromMs, since), toMs);
    } catch {
      continue;
    }
    const missAt = (ms: number): MissRow | undefined => missByKey.get(completionKey(event.id, ms));
    const taken = new Set(rings.flatMap((ring) => [ring.at.getTime(), ring.original.getTime()]).filter((ms) => missAt(ms) !== undefined));
    const missByDay = recordsByDay(event, misses, taken, tz);
    for (const ring of rings) {
      const done = ring.outcome === 'done' ? (ring.completion as ReviewCompletion | undefined) : undefined;
      const miss =
        done !== undefined ? undefined : (missAt(ring.at.getTime()) ?? missAt(ring.original.getTime()) ?? missByDay.get(zonedDate(ring.original, tz)));
      const percent = ring.percent ?? 100;
      const outcome: ReviewOutcome =
        ring.outcome === 'done'
          ? percent < 100
            ? 'partial'
            : 'done'
          : ring.outcome === 'pending'
            ? // Said to be missed before its time was even over.
              miss !== undefined && miss.reason !== SKIPPED_REASON
              ? 'missed'
              : 'open'
            : ring.outcome;
      entries.push({
        eventId: event.id,
        title: event.title,
        at: ring.at,
        recordAt: done?.occurrence_at ?? miss?.occurrence_at ?? ring.at.toISOString(),
        outcome,
        percent: outcome === 'partial' ? percent : null,
        reason: outcome === 'partial' ? (done?.partial_reason ?? null) : (miss?.reason ?? null),
        note: miss?.note ?? null,
        answered: done !== undefined || miss !== undefined,
        rated: done?.percent != null,
        minutes: event.duration_min,
        prayer: kind === 'prayer',
        timing: ring.timing ?? null,
        repeating: event.repeat_unit !== 'none',
      });
    }
  }
  return entries.sort((a, b) => a.at.getTime() - b.at.getTime() || a.title.localeCompare(b.title));
}

/** The ones worth asking about: missed as far as anyone knows, but nobody said so. */
export function needsAnswer(entry: ReviewEntry): boolean {
  return entry.outcome === 'missed' && !entry.answered;
}

export interface OutcomeCounts {
  done: number;
  partial: number;
  missed: number;
  /** Excused, skipped on purpose or paused by a mode. */
  left_out: number;
}

export interface HabitWeek extends OutcomeCounts {
  eventId: string;
  title: string;
  /** Most frequent first. */
  reasons: MissCount[];
}

export interface WeekReview {
  /** 'yyyy-MM-dd', both included. */
  from: string;
  to: string;
  total: OutcomeCounts;
  /** 0 to 100: how much of what counted was done, a partial one by its share. Null when nothing counted. */
  rate: number | null;
  /** The same for the week before, to compare. */
  previousRate: number | null;
  days: Array<OutcomeCounts & { day: string }>;
  /** Repeating alarms, most missed first. The five prayers are one entry named Prayer. */
  habits: HabitWeek[];
  /** Why things were missed, most frequent first; the ones nobody answered are left out. */
  reasons: MissCount[];
  /** What was missed or done in part, oldest first. */
  notDone: ReviewEntry[];
  unanswered: number;
  tasksDone: TaskRow[];
  tasksLate: TaskRow[];
}

const emptyCounts = (): OutcomeCounts => ({ done: 0, partial: 0, missed: 0, left_out: 0 });

function count(counts: OutcomeCounts, entry: ReviewEntry): void {
  if (entry.outcome === 'excused' || entry.outcome === 'paused') counts.left_out += 1;
  else if (entry.outcome !== 'open') counts[entry.outcome] += 1;
}

function rateOf(entries: readonly ReviewEntry[]): number | null {
  const counted = entries.filter((entry) => ['done', 'partial', 'missed'].includes(entry.outcome));
  if (counted.length === 0) return null;
  const earned = counted.reduce((sum, entry) => sum + (entry.outcome === 'done' ? 100 : (entry.percent ?? 0)), 0);
  return Math.round(earned / counted.length);
}

const PRAYER_GROUP = 'prayer';

/** The first day of the week `day` is in; `weekStartsOn` is 0 for Monday, as in the settings. */
export function weekStartOf(day: string, weekStartsOn: number): string {
  return addDays(day, -((weekdayOfDate(day) - weekStartsOn + 7) % 7));
}

/** One week: what was done, what was not and why. */
export function weekReview(data: ReviewData, tasks: readonly TaskRow[], weekStart: string, now: Date): WeekReview {
  const tz = data.settings.timezone;
  const to = addDays(weekStart, 6);
  const entries = reviewEntries(data, weekStart, to, now);
  const previous = reviewEntries(data, addDays(weekStart, -7), addDays(weekStart, -1), now);

  const total = emptyCounts();
  const days = Array.from({ length: 7 }, (_, index) => ({ day: addDays(weekStart, index), ...emptyCounts() }));
  const byDay = new Map(days.map((day) => [day.day, day]));
  const repeating = new Set(data.events.filter(isHabit).map((event) => event.id));
  const habits = new Map<string, HabitWeek>();
  for (const entry of entries) {
    count(total, entry);
    const day = byDay.get(zonedDate(entry.at, tz));
    if (day !== undefined) count(day, entry);
    if (!repeating.has(entry.eventId)) continue;
    const key = entry.prayer ? PRAYER_GROUP : entry.eventId;
    const habit = habits.get(key) ?? { eventId: key, title: entry.prayer ? 'Prayer' : entry.title, ...emptyCounts(), reasons: [] };
    count(habit, entry);
    if (entry.outcome === 'missed' && entry.reason !== null) {
      const reason = habit.reasons.find((candidate) => candidate.id === entry.reason);
      if (reason === undefined) habit.reasons.push({ id: entry.reason, count: 1 });
      else reason.count += 1;
    }
    habits.set(key, habit);
  }
  for (const habit of habits.values()) habit.reasons.sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));

  const notDone = entries.filter((entry) => entry.outcome === 'missed' || entry.outcome === 'partial');
  const fromMs = startOfZonedDay(weekStart, tz).getTime();
  const toMs = startOfZonedDay(addDays(to, 1), tz).getTime();
  const summary = summarizeMisses(
    notDone.flatMap((entry) => (entry.outcome === 'missed' && entry.reason !== null ? [{ event_id: entry.eventId, occurrence_at: entry.recordAt, reason: entry.reason }] : []))
  );
  return {
    from: weekStart,
    to,
    total,
    rate: rateOf(entries),
    previousRate: rateOf(previous),
    days,
    habits: [...habits.values()].sort((a, b) => b.missed - a.missed || b.partial - a.partial || a.title.localeCompare(b.title)),
    reasons: summary.byReason,
    notDone,
    unanswered: entries.filter(needsAnswer).length,
    tasksDone: tasks
      .filter((task) => task.active && task.done_at !== null && Date.parse(task.done_at) >= fromMs && Date.parse(task.done_at) < toMs)
      .sort((a, b) => Date.parse(a.done_at ?? '') - Date.parse(b.done_at ?? '')),
    tasksLate: tasks.filter((task) => task.active && isOverdue(task, now, tz)),
  };
}

/** "Work", the person's own words for "Other", or "No answer". */
export function whyText(entry: Pick<ReviewEntry, 'reason' | 'note' | 'outcome'>): string {
  if (entry.note !== null && entry.note !== '') return entry.note;
  if (entry.reason === null) return entry.outcome === 'partial' ? '' : 'No answer';
  // The reason of a partial one is free text already.
  return entry.outcome === 'partial' ? entry.reason : missReasonLabel(entry.reason);
}
