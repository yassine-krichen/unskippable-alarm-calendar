import {
  DECISION_SILENCE_MS,
  MAX_MOVE_MINUTES,
  MAX_OPEN_FOCUS_MS,
  MIN_VERSION_PERCENT,
  MISS_NOTE_MAX,
  MISS_REASONS,
  applySnooze,
  buildModeTimeline,
  expandSchedule,
  MAX_LOOKBACK_MINUTES,
  PRAYER_LATER_MINUTES,
  SKIPPED_REASON,
  WAITING_RETENTION_MS,
  prayerDayKey,
  prayerDeferralChoices,
  prayerFinalCallAt,
  refireAfterDismissal,
  shouldRingMissedOccurrence,
  snoozeUi,
} from '@alarm-calendar/core';
import type {
  AlarmSettings,
  CantNowChoice,
  CompletionRow,
  EngineRecord,
  FocusStatus,
  MissRecord,
  ModeConfig,
  ModeTimeline,
  ScheduleEventInfo,
  ScheduleOccurrence,
  SchedulePayload,
  WaitingAnswer,
  WaitingItem,
} from '@alarm-calendar/core';

import { makeOccurrenceId, parseOccurrenceId } from './alarm-ipc';
import type { AlarmView } from './alarm-ipc';
import type { CacheData, OccurrenceState, StoredWaitingItem } from './cache';

/**
 * Pure alarm scheduler: no Electron, no timers or clock of its own. The main
 * process injects the real ones, tests inject fakes.
 *
 * It rings what is in the precomputed schedule list (core's expandSchedule) and applies no
 * recurrence or cheat day rules to events itself. The one place it calls core to expand is
 * refillIfStale, which extends the list when the current one is running out.
 */

export const REEVALUATE_INTERVAL_MS = 30_000;

const MS_PER_MINUTE = 60_000;

// Far longer than any grace window, short enough that the cache cannot grow without bound.
export const KNOWN_COMPLETION_RETENTION_MS = 7 * 24 * 60 * MS_PER_MINUTE;

// Main extends the list on its own when less than this much horizon is left...
export const REFILL_WHEN_HORIZON_LEFT_MS = 7 * 24 * 60 * MS_PER_MINUTE;
// ...and at the latest once the list is this old...
export const REFILL_MAX_AGE_MS = 24 * 60 * MS_PER_MINUTE;
// ...but, for the horizon rule, not more often than this, so a horizon that a size cap keeps short
// does not re-expand every 30 seconds.
export const REFILL_MIN_GAP_MS = 60 * MS_PER_MINUTE;

// setTimeout stores the delay in a signed 32-bit int and fires at once beyond it.
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

// Only used if an alarm somehow rings before settings were ever cached.
const FALLBACK_REFIRE_SECONDS = 120;

export interface Timers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export const realTimers: Timers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
  setInterval: (callback, ms) => setInterval(callback, ms),
  clearInterval: (handle) => clearInterval(handle as NodeJS.Timeout),
};

export type SchedulerLogger = (event: string, fields?: Record<string, unknown>) => void;

export interface SchedulerDeps {
  /** Mutated in place by the scheduler; persist() is called after every change. */
  cache: CacheData;
  persist(cache: CacheData): void;
  now(): Date;
  timers: Timers;
  newId(): string;
  /** Show (or re-show) the alarm UI and start the sound. */
  onRing(view: AlarmView): void;
  /** Close the alarm UI of an occurrence that no longer exists. */
  onDismiss(occurrenceId: string): void;
  /**
   * The waiting list or the focus session changed. `fresh` holds the items the person has not been told about yet
   * (each is reported once); an item that left the list was answered and its notification can go.
   */
  onWaiting?(waiting: readonly WaitingItem[], fresh: readonly WaitingItem[]): void;
  /**
   * Called at the end of every evaluation (and so after every state change):
   * the host re-fronts open alarm windows and refreshes the tray menu.
   */
  afterEvaluate?(): void;
  log: SchedulerLogger;
}

function compareOccurrences(a: ScheduleOccurrence, b: ScheduleOccurrence): number {
  const byTime = Date.parse(a.at) - Date.parse(b.at);
  if (byTime !== 0) return byTime;
  return a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0;
}

/** Index of the first occurrence at or after `ms` in a list ascending by time. */
function firstAtOrAfter(list: readonly ScheduleOccurrence[], ms: number): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (Date.parse(list[middle]!.at) < ms) low = middle + 1;
    else high = middle;
  }
  return low;
}

export class AlarmScheduler {
  private timeoutHandle: unknown = null;
  private intervalHandle: unknown = null;

  constructor(private readonly deps: SchedulerDeps) {}

  /** Starts the 30 second re-evaluation loop and evaluates immediately. */
  start(): void {
    const now = this.deps.now();
    // An alarm that was on screen when the app died has no window any more.
    // Ring it again at once instead of waiting out a refire delay.
    for (const state of this.deps.cache.occurrences) {
      if (state.phase === 'ringing' && state.wakeAt === null) {
        state.wakeAt = now.toISOString();
      }
    }
    this.intervalHandle = this.deps.timers.setInterval(
      () => this.evaluate('interval'),
      REEVALUATE_INTERVAL_MS
    );
    this.evaluate('start');
  }

  stop(): void {
    this.clearTimeoutHandle();
    if (this.intervalHandle !== null) {
      this.deps.timers.clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  /**
   * Replaces the cached schedule (what AlarmAdapter.setSchedule delivers). Completions flagged in
   * the list are merged into the known completions, never replacing them: a completion seen once
   * stays known until it ages out, even if a later push flags fewer.
   */
  setSchedule(payload: SchedulePayload): void {
    const cache = this.deps.cache;
    cache.events = payload.refillSource.events;
    cache.cheatDays = payload.refillSource.cheatDays;
    cache.modes = payload.refillSource.modes ?? null;
    cache.settings = payload.settings;
    cache.schedule = {
      generatedAt: payload.generatedAt,
      horizonEnd: payload.horizonEnd,
      truncated: payload.truncated,
      // The lookups below need ascending order; for a list core built this is a cheap no-op sort.
      occurrences: [...payload.occurrences].sort(compareOccurrences),
      eventInfo: payload.eventInfo,
    };
    if (payload.truncated) {
      this.deps.log('schedule.truncated', {
        occurrences: payload.occurrences.length,
        horizonEnd: payload.horizonEnd,
      });
    }
    this.mergeKnownCompletions(
      payload.occurrences
        .filter((occurrence) => occurrence.completed)
        .map((occurrence) => occurrence.id)
    );

    const isActive = (eventId: string): boolean => Object.hasOwn(payload.eventInfo, eventId);
    const gone = cache.occurrences.filter((state) => !isActive(state.eventId));
    cache.occurrences = cache.occurrences.filter((state) => isActive(state.eventId));
    for (const state of gone) {
      this.deps.onDismiss(makeOccurrenceId(state.eventId, new Date(state.occurrenceAt)));
    }
    cache.waiting = cache.waiting.filter((item) => isActive(item.eventId));
    if (cache.focus !== null) cache.focus.held = cache.focus.held.filter((item) => isActive(item.eventId));
    this.refreshStatesFromSchedule(payload.eventInfo, cache.schedule.occurrences);
    // Forget watermarks of events that left the schedule so the cache cannot grow forever.
    const knownIds = new Set(cache.events.map((event) => event.id));
    for (const eventId of Object.keys(cache.handledThrough)) {
      if (!knownIds.has(eventId)) delete cache.handledThrough[eventId];
    }
    this.deps.persist(cache);
    this.evaluate('set-schedule');
  }

  /** Records a completion the server accepted. Caller persists. */
  markCompleted(completion: EngineRecord): void {
    this.mergeKnownCompletions([
      makeOccurrenceId(completion.event_id, new Date(completion.occurrence_at)),
    ]);
  }

  /**
   * An edit that lands while an alarm is ringing or snoozed (new title, snooze rules) applies to it.
   * A state with its own text (a pre-prayer label) takes the text of its occurrence in the new list
   * when that is still there, and keeps what it has when the occurrence has aged out.
   */
  private refreshStatesFromSchedule(
    eventInfo: Record<string, ScheduleEventInfo>,
    occurrences: readonly ScheduleOccurrence[]
  ): void {
    const byId = new Map<string, ScheduleOccurrence>();
    for (const state of this.deps.cache.occurrences) {
      const info = eventInfo[state.eventId];
      if (info === undefined) continue;
      if (state.labelled === true) {
        if (byId.size === 0) for (const occurrence of occurrences) byId.set(occurrence.id, occurrence);
        const occurrence = byId.get(makeOccurrenceId(state.eventId, new Date(state.occurrenceAt)));
        if (occurrence !== undefined) state.title = this.textFor(occurrence, info).title;
      } else {
        state.title = info.title;
      }
      state.notes = info.notes;
      state.maxSnoozes = info.maxSnoozes;
      state.snoozeMinutes = info.snoozeMinutes;
      state.soundId = info.soundId;
      state.kind = info.kind;
      state.level = info.level;
      state.skippable = info.skippable;
      state.minVersion = info.minVersion;
    }
  }

  /**
   * What an occurrence says when it rings. Its own label if it has one; if it says "unless this other
   * occurrence is completed" (a pre-prayer alarm whose previous prayer was still to come when the list
   * was built), the alternative text applies when that one is not known to be completed now.
   */
  private textFor(occurrence: ScheduleOccurrence, info: ScheduleEventInfo): { title: string; labelled: boolean } {
    const unlogged = occurrence.labelIfUnlogged;
    if (unlogged !== undefined) {
      const previous = parseOccurrenceId(unlogged.id);
      if (previous !== null && !this.isKnownCompleted(previous.eventId, new Date(previous.occurrenceAt))) {
        return { title: unlogged.label, labelled: true };
      }
    }
    if (occurrence.label !== undefined) return { title: occurrence.label, labelled: true };
    return { title: info.title, labelled: false };
  }

  private mergeKnownCompletions(occurrenceIds: readonly string[]): void {
    const cutoffMs = this.deps.now().getTime() - KNOWN_COMPLETION_RETENTION_MS;
    const known = new Set(this.deps.cache.knownCompletions);
    for (const id of occurrenceIds) known.add(id);
    this.deps.cache.knownCompletions = [...known].filter((id) => {
      const parsed = parseOccurrenceId(id);
      return parsed !== null && Date.parse(parsed.occurrenceAt) >= cutoffMs;
    });
  }

  /**
   * Done on this device (not yet flushed) or already synced from any device. A normal alarm matches by
   * exact instant. A prayer matches by event and prayer-day (core's prayerDayKey): its alarm moves by
   * minutes when the user edits an offset or the location, and "prayed at 05:59" must still cover the
   * 06:01 alarm that replaces it.
   */
  private isKnownCompleted(eventId: string, occurrenceAt: Date): boolean {
    const cache = this.deps.cache;
    // A normal alarm also matches at the instants its shift rules could have moved it to (a Done at the shifted
    // 08:30 covers the 09:00 occurrence once the mode is over, and the reverse). Without modes that is just itself.
    const event = cache.modes === null ? undefined : cache.events.find((candidate) => candidate.id === eventId);
    const instants =
      event === undefined || cache.settings === null
        ? [occurrenceAt.getTime()]
        : this.modeTimeline(cache.modes, cache.settings).matchInstants(event, occurrenceAt.getTime());
    for (const ms of instants) {
      const at = new Date(ms);
      const iso = at.toISOString();
      if (
        cache.knownCompletions.includes(makeOccurrenceId(eventId, at)) ||
        cache.pendingCompletions.some(
          (pending) => pending.event_id === eventId && new Date(pending.occurrence_at).toISOString() === iso
        )
      ) {
        return true;
      }
    }
    return this.isCompletedByPrayerDay(eventId, occurrenceAt);
  }

  private timelineMemo: { modes: ModeConfig | null; settings: AlarmSettings; timeline: ModeTimeline } | null = null;

  /** The resolved modes of the cache, rebuilt only when a push or a refill replaced them. */
  private modeTimeline(modes: ModeConfig | null, settings: AlarmSettings): ModeTimeline {
    if (this.timelineMemo?.modes !== modes || this.timelineMemo.settings !== settings) {
      this.timelineMemo = { modes, settings, timeline: buildModeTimeline(modes, settings) };
    }
    return this.timelineMemo.timeline;
  }

  private isCompletedByPrayerDay(eventId: string, occurrenceAt: Date): boolean {
    const { events, settings, knownCompletions, pendingCompletions } = this.deps.cache;
    const event = events.find((candidate) => candidate.id === eventId);
    if (event === undefined || settings === null || (event.kind ?? 'normal') === 'normal') return false;
    try {
      const key = prayerDayKey(event, occurrenceAt, settings);
      if (key === null) return false;
      const instants: Date[] = [];
      for (const id of knownCompletions) {
        const parsed = parseOccurrenceId(id);
        if (parsed !== null && parsed.eventId === eventId) instants.push(new Date(parsed.occurrenceAt));
      }
      for (const pending of pendingCompletions) {
        if (pending.event_id === eventId) instants.push(new Date(pending.occurrence_at));
      }
      return instants.some(
        (instant) => !Number.isNaN(instant.getTime()) && prayerDayKey(event, instant, settings) === key
      );
    } catch {
      // Unusable prayer settings: the schedule refuses those events too, so there is nothing to match.
      return false;
    }
  }

  /**
   * Extends the list from the cached events when it is running out, so alarms keep a future while
   * the app window stays closed for weeks. Returns true when the list was replaced. Refills when
   * there is no list yet (first start after a version 1 cache), the list is a day old, or less than
   * 7 days of horizon remain (then at most hourly). A list stamped in the future, after the clock
   * moved back, counts as stale.
   */
  private refillIfStale(now: Date): boolean {
    const cache = this.deps.cache;
    const { settings, schedule } = cache;
    if (settings === null) return false;
    if (schedule !== null) {
      const ageMs = now.getTime() - Date.parse(schedule.generatedAt);
      const leftMs = Date.parse(schedule.horizonEnd) - now.getTime();
      const due =
        ageMs < 0 ||
        ageMs >= REFILL_MAX_AGE_MS ||
        leftMs <= 0 ||
        (leftMs < REFILL_WHEN_HORIZON_LEFT_MS && ageMs >= REFILL_MIN_GAP_MS);
      if (!due) return false;
    }

    try {
      const expanded = expandSchedule({
        events: cache.events,
        cheatDays: cache.cheatDays,
        // The modes the list was computed with: a refill must skip and shift exactly as the app's push did.
        ...(cache.modes === null ? {} : { modes: cache.modes }),
        settings,
        // What is known to be done, including what was done here and is still waiting to be flushed.
        completions: [
          ...cache.knownCompletions.flatMap((id) => {
            const parsed = parseOccurrenceId(id);
            return parsed === null
              ? []
              : [{ event_id: parsed.eventId, occurrence_at: parsed.occurrenceAt }];
          }),
          ...cache.pendingCompletions.map((pending) => ({
            event_id: pending.event_id,
            occurrence_at: pending.occurrence_at,
          })),
        ],
        now,
        onEventFailed: (eventId, error) =>
          this.deps.log('scheduler.event_failed', { eventId, error: String(error) }),
      });
      cache.schedule = {
        generatedAt: now.toISOString(),
        horizonEnd: expanded.horizonEnd,
        truncated: expanded.truncated,
        occurrences: expanded.occurrences,
        eventInfo: expanded.eventInfo,
      };
      this.deps.log('schedule.refilled', {
        occurrences: expanded.occurrences.length,
        horizonEnd: expanded.horizonEnd,
        truncated: expanded.truncated,
      });
      return true;
    } catch (error) {
      // A cached time zone that stopped being valid must not take the evaluation loop down.
      this.deps.log('schedule.refill_failed', { error: String(error) });
      return false;
    }
  }

  /** True while any occurrence is ringing or snoozed, i.e. an alarm is not finished yet. */
  hasActiveOccurrences(): boolean {
    return this.deps.cache.occurrences.length > 0;
  }

  /**
   * Re-checks everything against the clock: refills a running-out schedule, wakes snoozed and
   * re-firing alarms, rings due occurrences, then re-arms the single timeout. Call it on
   * powerMonitor resume and unlock-screen as well as from the timers.
   */
  evaluate(reason: string): void {
    const now = this.deps.now();
    // First: a prayer whose time is over must not ring or wake again, whatever else is due.
    const closed = this.closeExpiredPrayerWindows(now);
    const refilled = this.refillIfStale(now);
    // Before anything rings, so an alarm due at the very end of a focus session rings instead of being held.
    const focusEnded = this.endFocusIfOver(now);
    const woke = this.wakeWaitingOccurrences(now);
    const rang = this.ringDueOccurrences(now);
    const resumed = this.resumeAfterSilence(now);
    const waitingChanged = this.settleWaiting(now);
    if (closed || refilled || focusEnded || woke || rang || resumed || waitingChanged) this.deps.persist(this.deps.cache);
    if (woke || rang) this.deps.log('scheduler.evaluated', { reason });
    this.armTimeout(now);
    this.deps.afterEvaluate?.();
  }

  /** What the alarm screen shows; null unless the occurrence is ringing. */
  getAlarm(occurrenceId: string): AlarmView | null {
    const state = this.findRingingState(occurrenceId);
    return state === null ? null : this.buildView(state);
  }

  /** Records a pending completion and ends the occurrence. False if it was not ringing. */
  done(occurrenceId: string): boolean {
    const state = this.findRingingState(occurrenceId);
    if (state === null) return false;
    this.recordDone(state);
    this.removeState(state);
    this.deps.persist(this.deps.cache);
    this.deps.log('alarm.done', { occurrenceId, snoozesUsed: state.snoozesUsed });
    this.evaluate('done');
    return true;
  }

  /** The alarm's minimum version was done: a partial completion. False if it was not ringing or has none. */
  doneMinimum(occurrenceId: string): boolean {
    const state = this.findRingingState(occurrenceId);
    if (state === null || state.minVersion === undefined) return false;
    this.recordDone(state, MIN_VERSION_PERCENT);
    this.removeState(state);
    this.deps.persist(this.deps.cache);
    this.deps.log('alarm.done_minimum', { occurrenceId });
    this.evaluate('done');
    return true;
  }

  private recordDone(item: AnsweredItem, percent = 100): void {
    this.queueRecord({
      id: this.deps.newId(),
      user_id: item.userId,
      event_id: item.eventId,
      occurrence_at: item.occurrenceAt,
      status: 'done',
      snoozes_used: item.snoozesUsed,
      done_at: this.deps.now().toISOString(),
      // Left out for a full one, so the row still fits a database without the column.
      ...(percent === 100 ? {} : { percent }),
    });
  }

  private recordMiss(item: AnsweredItem, reason: string, note: string | null): void {
    this.queueRecord({
      id: this.deps.newId(),
      user_id: item.userId,
      event_id: item.eventId,
      occurrence_at: item.occurrenceAt,
      status: 'not_done',
      snoozes_used: item.snoozesUsed,
      done_at: this.deps.now().toISOString(),
      reason,
      note: note === null ? null : note.trim().slice(0, MISS_NOTE_MAX) || null,
    });
  }

  /** Upserts are keyed by (event_id, occurrence_at), so one pending row per key is kept, the latest answer. */
  private queueRecord(record: CompletionRow | MissRecord): void {
    const cache = this.deps.cache;
    cache.pendingCompletions = cache.pendingCompletions.filter(
      (existing) => existing.event_id !== record.event_id || existing.occurrence_at !== record.occurrence_at
    );
    cache.pendingCompletions.push(record);
    this.advanceHandledThrough(record.event_id, new Date(record.occurrence_at));
  }

  /**
   * "I can't do it": ends the occurrence and queues the reason (table misses). False if it was not ringing, the
   * reason is not one the app knows, or it is a free skip of an alarm that is not skippable.
   */
  skip(occurrenceId: string, reason: string, note: string | null): boolean {
    const state = this.findRingingState(occurrenceId);
    if (state === null) return false;
    const allowed = reason === SKIPPED_REASON ? isSkippable(state) : MISS_REASONS.some((known) => known.id === reason);
    if (!allowed) return false;
    this.recordMiss(state, reason, note);
    this.removeState(state);
    this.deps.persist(this.deps.cache);
    this.deps.log('alarm.not_done', { occurrenceId, reason });
    this.evaluate('skip');
    return true;
  }

  /** Snoozes if the occurrence still allows it. False if it was not ringing or no snoozes are left. */
  snooze(occurrenceId: string): boolean {
    const state = this.findRingingState(occurrenceId);
    // A prayer with a window has Later / Can't now instead of snoozes, whatever the rules say.
    if (state === null || state.windowEnd !== undefined) return false;

    let result;
    try {
      result = applySnooze(snoozeRules(state), state.snoozesUsed, this.deps.now());
    } catch (error) {
      if (error instanceof RangeError) return false;
      throw error;
    }
    state.snoozesUsed = result.snoozesUsed;
    state.phase = 'snoozed';
    state.wakeAt = result.refireAt.toISOString();
    this.deps.persist(this.deps.cache);
    this.deps.log('alarm.snoozed', { occurrenceId, snoozesUsed: state.snoozesUsed });
    this.evaluate('snooze');
    return true;
  }

  /**
   * Later on a prayer with a window: quiet for `minutes` (one of PRAYER_LATER_MINUTES, and only while it still
   * ends 10 minutes before the window does), then ring again. Unlimited and not counted as a snooze. False if the
   * occurrence is not ringing, has no window, or that choice no longer fits.
   */
  later(occurrenceId: string, minutes: number): boolean {
    const state = this.findRingingState(occurrenceId);
    if (state === null || state.windowEnd === undefined) return false;
    const now = this.deps.now();
    const choices = prayerDeferralChoices(
      Date.parse(state.occurrenceAt),
      Date.parse(state.windowEnd),
      now.getTime(),
      state.lastCall === true
    );
    if (!PRAYER_LATER_MINUTES.includes(minutes) || !choices.laterMinutes.includes(minutes)) return false;
    state.phase = 'snoozed';
    state.wakeAt = new Date(now.getTime() + minutes * MS_PER_MINUTE).toISOString();
    this.deps.persist(this.deps.cache);
    this.deps.log('alarm.later', { occurrenceId, minutes });
    this.evaluate('later');
    return true;
  }

  /**
   * Can't now on a prayer with a window. Before the last call it quiets the prayer until then (and the next
   * Can't now gives up); from a minute before the last call on, or at the last call itself, it ends the alarm
   * with no completion: the prayer becomes missed when the window closes, and can be made up afterwards (qada).
   * False if the occurrence is not ringing or has no window.
   */
  cantNow(occurrenceId: string, shown: CantNowChoice): boolean {
    const state = this.findRingingState(occurrenceId);
    if (state === null || state.windowEnd === undefined) return false;
    const now = this.deps.now();
    const atMs = Date.parse(state.occurrenceAt);
    const endMs = Date.parse(state.windowEnd);
    const choices = prayerDeferralChoices(atMs, endMs, now.getTime(), state.lastCall === true);
    // The button the person pressed said one thing; if the clock has made it the other, do nothing and let the screen
    // redraw. Otherwise a stale "Can't now · last call" would give the prayer up without the person seeing that.
    if (choices.cantNow !== shown) {
      this.deps.log('alarm.cant_now_refused', { occurrenceId, shown, now: choices.cantNow });
      return false;
    }
    if (choices.cantNow === 'give_up') {
      this.removeState(state);
      this.deps.persist(this.deps.cache);
      this.deps.log('alarm.gave_up', { occurrenceId });
    } else {
      state.phase = 'snoozed';
      state.lastCall = true;
      state.wakeAt = prayerFinalCallAt(new Date(atMs), new Date(endMs)).toISOString();
      this.deps.persist(this.deps.cache);
      this.deps.log('alarm.cant_now', { occurrenceId, lastCallAt: state.wakeAt });
    }
    this.evaluate('cant-now');
    return true;
  }

  /** The alarm window went away. If no choice was made, schedule the re-ring. */
  windowClosed(occurrenceId: string): void {
    const state = this.findRingingState(occurrenceId);
    if (state === null || state.wakeAt !== null) return;
    const refireSeconds = this.deps.cache.settings?.refire_seconds ?? FALLBACK_REFIRE_SECONDS;
    const refireAt = refireAfterDismissal({ refire_seconds: refireSeconds }, this.deps.now());
    state.wakeAt = refireAt.toISOString();
    this.deps.persist(this.deps.cache);
    this.deps.log('alarm.closed_without_choice', { occurrenceId, refireAt: state.wakeAt });
    this.evaluate('window-closed');
  }

  /**
   * A prayer's time is over at its window end: any ringing or snoozed state of it goes, its window closes and
   * nothing is recorded (it is missed from here on, and can be made up).
   */
  private closeExpiredPrayerWindows(now: Date): boolean {
    let changed = false;
    for (const state of [...this.deps.cache.occurrences]) {
      if (state.windowEnd === undefined || Date.parse(state.windowEnd) > now.getTime()) continue;
      this.removeState(state);
      this.deps.onDismiss(makeOccurrenceId(state.eventId, new Date(state.occurrenceAt)));
      this.deps.log('alarm.window_closed', { eventId: state.eventId, occurrenceAt: state.occurrenceAt });
      changed = true;
    }
    return changed;
  }

  private wakeWaitingOccurrences(now: Date): boolean {
    let changed = false;
    for (const state of [...this.deps.cache.occurrences]) {
      if (state.wakeAt === null || Date.parse(state.wakeAt) > now.getTime()) continue;
      changed = true;
      // A soft alarm that was moved never rings, and focus holds what would come back during it.
      if (state.level === 'soft' || this.isHeldByFocus(state)) {
        this.removeState(state);
        this.putAside(state, state.level === 'soft' ? 'soft' : 'focus');
        continue;
      }
      state.phase = 'ringing';
      state.wakeAt = null;
      this.startSound(state, now);
      this.deps.log('alarm.ringing_again', { eventId: state.eventId });
      this.ring(state, now);
    }
    return changed;
  }

  private ringDueOccurrences(now: Date): boolean {
    const { settings, schedule, handledThrough } = this.deps.cache;
    if (settings === null || schedule === null) return false;

    // Only the grace window and the watermark matter: walk the occurrences due now and keep the
    // latest per event. After a long sleep several can be due; only the latest is worth ringing.
    const nowMs = now.getTime();
    const graceStartMs = nowMs - graceMinutesOf(settings) * MS_PER_MINUTE;
    const list = schedule.occurrences;
    const latestByEvent = new Map<string, ScheduleOccurrence>();
    for (let i = firstAtOrAfter(list, graceStartMs); i < list.length; i++) {
      const occurrence = list[i]!;
      const atMs = Date.parse(occurrence.at);
      if (atMs > nowMs) break;
      const watermark = handledThrough[occurrence.eventId];
      if (watermark !== undefined && atMs <= Date.parse(watermark)) continue;
      latestByEvent.set(occurrence.eventId, occurrence);
    }

    let changed = false;
    for (const occurrence of latestByEvent.values()) {
      changed = this.handleLatestDue(occurrence, now) || changed;
    }
    return changed;
  }

  /** Rings, silences or drops the latest due occurrence of one event. Returns true if the cache changed. */
  private handleLatestDue(occurrence: ScheduleOccurrence, now: Date): boolean {
    const cache = this.deps.cache;
    const settings = cache.settings;
    if (settings === null) return false;
    const at = new Date(occurrence.at);

    this.advanceHandledThrough(occurrence.eventId, at);
    // Done on another device (flagged in the list or synced earlier) or here (pending): do not
    // ring it again on resume.
    const alreadyCompleted =
      occurrence.completed ||
      this.isKnownCompleted(occurrence.eventId, at) ||
      // A shifted occurrence is also done if it was done at the time it had before the shift.
      (occurrence.originalAt !== undefined && this.isKnownCompleted(occurrence.eventId, new Date(occurrence.originalAt)));
    if (!shouldRingMissedOccurrence(at, now, graceMinutesOf(settings), alreadyCompleted)) {
      if (alreadyCompleted) {
        this.deps.log('alarm.skipped_already_completed', { eventId: occurrence.eventId });
      }
      return true;
    }
    if (occurrence.silenced) {
      this.deps.log('alarm.silenced_by_cheat_day', { eventId: occurrence.eventId });
      return true;
    }
    // A prayer whose time is already over (the device slept through it, or restarted after it) does not ring.
    if (occurrence.windowEnd !== undefined && Date.parse(occurrence.windowEnd) <= now.getTime()) {
      this.deps.log('alarm.skipped_window_closed', { eventId: occurrence.eventId });
      return true;
    }
    // Rule 7: a new occurrence of an event that is still ringing is dropped. A
    // snoozed occurrence is part of the same ringing lifecycle, so it counts too.
    const alreadyRinging = cache.occurrences.some((state) => state.eventId === occurrence.eventId);
    if (alreadyRinging) {
      this.deps.log('alarm.dropped_already_ringing', { eventId: occurrence.eventId });
      return true;
    }

    const info = cache.schedule?.eventInfo[occurrence.eventId];
    if (info === undefined) {
      // Cannot happen for a list that passed validation or came from core; never ring blind.
      this.deps.log('scheduler.event_info_missing', { eventId: occurrence.eventId });
      return true;
    }
    const text = this.textFor(occurrence, info);
    const state: OccurrenceState = {
      eventId: occurrence.eventId,
      occurrenceAt: occurrence.at,
      snoozesUsed: 0,
      phase: 'ringing',
      wakeAt: null,
      userId: settings.user_id,
      title: text.title,
      notes: info.notes,
      maxSnoozes: info.maxSnoozes,
      snoozeMinutes: info.snoozeMinutes,
      soundId: info.soundId,
      soundFrom: now.toISOString(),
      ...(info.kind === undefined ? {} : { kind: info.kind }),
      ...(info.level === undefined ? {} : { level: info.level }),
      ...(info.skippable === true ? { skippable: true } : {}),
      ...(info.minVersion === undefined ? {} : { minVersion: info.minVersion }),
      ...(text.labelled ? { labelled: true } : {}),
      ...(occurrence.windowEnd === undefined ? {} : { windowEnd: occurrence.windowEnd }),
    };
    if (state.level === 'soft' || this.isHeldByFocus(state)) {
      this.putAside(state, state.level === 'soft' ? 'soft' : 'focus');
      return true;
    }
    // One lifecycle per event: what was still waiting of it is replaced by the one that rings now.
    if (cache.waiting.some((item) => item.eventId === state.eventId)) {
      cache.waiting = cache.waiting.filter((item) => item.eventId !== state.eventId);
      this.waitingDirty = true;
    }
    cache.occurrences.push(state);
    this.deps.log('alarm.ringing', { eventId: state.eventId, occurrenceAt: state.occurrenceAt });
    this.ring(state, now);
    return true;
  }

  // Focus mode and the waiting list -----------------------------------------------------------------------------

  /** What the app shows. */
  getFocusStatus(): FocusStatus {
    const { focus, waiting } = this.deps.cache;
    return {
      session:
        focus === null ? null : { startedAt: focus.startedAt, endsAt: focus.endsAt, openEnded: focus.openEnded },
      held: (focus?.held ?? []).map(publicItem),
      waiting: waiting.map(publicItem),
    };
  }

  /**
   * Starts focus mode, or changes the end of the running session (what it holds stays held). Null minutes means until
   * stopped, which still ends after MAX_OPEN_FOCUS_MS. False for a length that makes no sense.
   */
  startFocus(minutes: number | null): boolean {
    const maxMinutes = MAX_OPEN_FOCUS_MS / MS_PER_MINUTE;
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > maxMinutes)) return false;
    const cache = this.deps.cache;
    const now = this.deps.now();
    cache.focus = {
      startedAt: cache.focus?.startedAt ?? now.toISOString(),
      endsAt: new Date(now.getTime() + (minutes ?? maxMinutes) * MS_PER_MINUTE).toISOString(),
      openEnded: minutes === null,
      held: cache.focus?.held ?? [],
    };
    this.deps.persist(cache);
    this.deps.log('focus.started', { endsAt: cache.focus.endsAt });
    this.evaluate('focus-start');
    return true;
  }

  /** Ends focus mode now; what it held becomes the waiting list. False if none was running. */
  stopFocus(): boolean {
    const { focus } = this.deps.cache;
    if (focus === null) return false;
    focus.endsAt = this.deps.now().toISOString();
    this.evaluate('focus-stop');
    return true;
  }

  /**
   * Answers a waiting item: done, skipped (recorded as a free skip; whether it costs score is decided by the alarm's
   * own rules), or moved, which rings it again at its level after `minutes`. False if it is not waiting.
   */
  answerWaiting(occurrenceId: string, answer: WaitingAnswer): boolean {
    const cache = this.deps.cache;
    const parsed = parseOccurrenceId(occurrenceId);
    const item = cache.waiting.find(
      (candidate) => candidate.eventId === parsed?.eventId && candidate.occurrenceAt === parsed.occurrenceAt
    );
    if (item === undefined) return false;
    if (answer.kind === 'move' && !(Number.isInteger(answer.minutes) && answer.minutes >= 1 && answer.minutes <= MAX_MOVE_MINUTES)) {
      return false;
    }
    cache.waiting = cache.waiting.filter((candidate) => candidate !== item);
    if (answer.kind === 'done') this.recordDone(item);
    else if (answer.kind === 'skip') this.recordMiss(item, SKIPPED_REASON, null);
    else {
      cache.occurrences.push(movedState(item, new Date(this.deps.now().getTime() + answer.minutes * MS_PER_MINUTE)));
    }
    this.deps.persist(cache);
    this.deps.log('waiting.answered', { occurrenceId, answer: answer.kind });
    this.notifyWaiting();
    this.evaluate('waiting-answered');
    return true;
  }

  /**
   * Only an alarm known to be normal or soft is held: a hard one, one without a level (an older push) and a prayer
   * inside its window always ring.
   */
  private isHeldByFocus(state: OccurrenceState): boolean {
    return (
      this.deps.cache.focus !== null &&
      state.windowEnd === undefined &&
      (state.level === 'normal' || state.level === 'soft')
    );
  }

  private putAside(state: OccurrenceState, source: 'soft' | 'focus'): void {
    const cache = this.deps.cache;
    const item: StoredWaitingItem = {
      eventId: state.eventId,
      occurrenceAt: state.occurrenceAt,
      title: state.title,
      notes: state.notes,
      level: state.level ?? 'normal',
      skippable: isSkippable(state),
      source: cache.focus === null ? source : 'focus',
      ...(state.kind === undefined ? {} : { kind: state.kind }),
      ...(state.minVersion === undefined ? {} : { minVersion: state.minVersion }),
      userId: state.userId,
      snoozesUsed: state.snoozesUsed,
      maxSnoozes: state.maxSnoozes,
      snoozeMinutes: state.snoozeMinutes,
      soundId: state.soundId,
      announced: false,
    };
    // A newer occurrence of the same alarm replaces the one nobody answered.
    const others = (list: StoredWaitingItem[]): StoredWaitingItem[] => list.filter((other) => other.eventId !== item.eventId);
    cache.waiting = others(cache.waiting);
    if (cache.focus === null) cache.waiting.push(item);
    else cache.focus.held = [...others(cache.focus.held), item];
    this.deps.log(cache.focus === null ? 'alarm.soft' : 'alarm.held_by_focus', { eventId: item.eventId });
    this.waitingDirty = true;
  }

  private endFocusIfOver(now: Date): boolean {
    const cache = this.deps.cache;
    const focus = cache.focus;
    if (focus === null) return false;
    // A start in the future means the clock moved back: end it rather than hold alarms for an unknown time.
    if (Date.parse(focus.endsAt) > now.getTime() && Date.parse(focus.startedAt) <= now.getTime() + MS_PER_MINUTE) return false;
    cache.focus = null;
    const heldEvents = new Set(focus.held.map((item) => item.eventId));
    cache.waiting = [...cache.waiting.filter((item) => !heldEvents.has(item.eventId)), ...focus.held];
    this.deps.log('focus.ended', { held: focus.held.length });
    this.waitingDirty = true;
    return true;
  }

  private waitingDirty = false;

  /** Drops what was answered elsewhere or is a day old, then tells the host what is new. True when the cache changed. */
  private settleWaiting(now: Date): boolean {
    const cache = this.deps.cache;
    const keep = (item: StoredWaitingItem): boolean =>
      Date.parse(item.occurrenceAt) > now.getTime() - WAITING_RETENTION_MS &&
      !this.isKnownCompleted(item.eventId, new Date(item.occurrenceAt));
    const waiting = cache.waiting.filter(keep);
    const held = cache.focus?.held.filter(keep) ?? [];
    if (waiting.length === cache.waiting.length && held.length === (cache.focus?.held.length ?? 0) && !this.waitingDirty) {
      return false;
    }
    cache.waiting = waiting;
    if (cache.focus !== null) cache.focus.held = held;
    this.notifyWaiting();
    return true;
  }

  private notifyWaiting(): void {
    this.waitingDirty = false;
    const { waiting } = this.deps.cache;
    const fresh = waiting.filter((item) => !item.announced);
    for (const item of fresh) item.announced = true;
    this.deps.onWaiting?.(waiting.map(publicItem), fresh.map(publicItem));
  }

  // Silence while a choice is open ------------------------------------------------------------------------------

  /**
   * A choice opened on the alarm screen: silent for up to DECISION_SILENCE_MS (each further choice starts the time
   * again). Leaving it without choosing sounds the alarm again, from the quiet start. False if it is not ringing.
   */
  deciding(occurrenceId: string, open: boolean): boolean {
    const state = this.findRingingState(occurrenceId);
    if (state === null || state.wakeAt !== null) return false;
    const now = this.deps.now();
    if (open) state.quietUntil = new Date(now.getTime() + DECISION_SILENCE_MS).toISOString();
    else if (state.quietUntil !== undefined) this.startSound(state, now);
    this.deps.persist(this.deps.cache);
    this.armTimeout(now);
    return true;
  }

  private startSound(state: OccurrenceState, now: Date): void {
    delete state.quietUntil;
    state.soundFrom = now.toISOString();
  }

  private resumeAfterSilence(now: Date): boolean {
    let changed = false;
    for (const state of this.deps.cache.occurrences) {
      if (state.quietUntil === undefined) continue;
      const left = Date.parse(state.quietUntil) - now.getTime();
      // More left than a silence can last means the clock moved back: sound now instead of staying quiet for hours.
      if (left > 0 && left <= DECISION_SILENCE_MS) continue;
      this.startSound(state, now);
      changed = true;
    }
    return changed;
  }

  /** If the host cannot show the alarm, try again after the refire delay instead of losing it. */
  private ring(state: OccurrenceState, now: Date): void {
    try {
      this.deps.onRing(this.buildView(state));
    } catch (error) {
      const refireSeconds = this.deps.cache.settings?.refire_seconds ?? FALLBACK_REFIRE_SECONDS;
      state.wakeAt = refireAfterDismissal({ refire_seconds: refireSeconds }, now).toISOString();
      this.deps.log('alarm.show_failed', {
        eventId: state.eventId,
        error: String(error),
        retryAt: state.wakeAt,
      });
    }
  }

  /** One setTimeout, aimed at the soonest of: next occurrence in the list, any wakeAt. */
  private armTimeout(now: Date): void {
    this.clearTimeoutHandle();
    const { schedule, handledThrough, occurrences } = this.deps.cache;

    let soonestMs = Infinity;
    for (const state of occurrences) {
      if (state.wakeAt !== null) soonestMs = Math.min(soonestMs, Date.parse(state.wakeAt));
      // A prayer's window closing is an event of its own: it dismisses the state.
      if (state.windowEnd !== undefined) soonestMs = Math.min(soonestMs, Date.parse(state.windowEnd));
      if (state.quietUntil !== undefined) soonestMs = Math.min(soonestMs, Date.parse(state.quietUntil));
    }
    if (this.deps.cache.focus !== null) soonestMs = Math.min(soonestMs, Date.parse(this.deps.cache.focus.endsAt));
    if (this.deps.cache.settings !== null && schedule !== null) {
      // First occurrence strictly after now that its event has not handled yet.
      const list = schedule.occurrences;
      for (let i = firstAtOrAfter(list, now.getTime() + 1); i < list.length; i++) {
        const occurrence = list[i]!;
        const watermark = handledThrough[occurrence.eventId];
        const atMs = Date.parse(occurrence.at);
        if (watermark !== undefined && atMs <= Date.parse(watermark)) continue;
        soonestMs = Math.min(soonestMs, atMs);
        break;
      }
    }
    if (soonestMs === Infinity) return;

    const delay = Math.min(Math.max(soonestMs - now.getTime(), 1), MAX_TIMEOUT_MS);
    this.timeoutHandle = this.deps.timers.setTimeout(() => this.evaluate('timeout'), delay);
  }

  private clearTimeoutHandle(): void {
    if (this.timeoutHandle !== null) {
      this.deps.timers.clearTimeout(this.timeoutHandle);
      this.timeoutHandle = null;
    }
  }

  private advanceHandledThrough(eventId: string, occurrenceAt: Date): void {
    const current = this.deps.cache.handledThrough[eventId];
    if (current === undefined || Date.parse(current) < occurrenceAt.getTime()) {
      this.deps.cache.handledThrough[eventId] = occurrenceAt.toISOString();
    }
  }

  private removeState(state: OccurrenceState): void {
    this.deps.cache.occurrences = this.deps.cache.occurrences.filter((s) => s !== state);
  }

  private findRingingState(occurrenceId: string): OccurrenceState | null {
    const parsed = parseOccurrenceId(occurrenceId);
    if (parsed === null) return null;
    return (
      this.deps.cache.occurrences.find(
        (state) =>
          state.eventId === parsed.eventId &&
          state.occurrenceAt === parsed.occurrenceAt &&
          state.phase === 'ringing'
      ) ?? null
    );
  }

  private buildView(state: OccurrenceState): AlarmView {
    // A prayer with a window offers Later / Can't now instead of snoozing.
    const ui = state.windowEnd === undefined ? snoozeUi(snoozeRules(state), state.snoozesUsed) : { label: null, notice: null };
    const atMs = Date.parse(state.occurrenceAt);
    const endMs = state.windowEnd === undefined ? Number.NaN : Date.parse(state.windowEnd);
    const hidden = this.deps.cache.settings?.hideDetails === true;
    return {
      occurrenceId: makeOccurrenceId(state.eventId, new Date(state.occurrenceAt)),
      title: hidden ? hiddenTitle(state.kind) : state.title,
      notes: hidden ? null : state.notes,
      level: state.level ?? 'hard',
      soundFrom: state.soundFrom ?? state.occurrenceAt,
      quietUntil: state.quietUntil ?? null,
      ...(isSkippable(state) ? { skippable: true } : {}),
      ...(state.minVersion === undefined ? {} : { minVersion: hidden ? HIDDEN_MIN_VERSION : state.minVersion }),
      occurrenceAt: state.occurrenceAt,
      snoozeLabel: ui.label,
      snoozeNotice: ui.notice,
      soundId: state.soundId,
      ...(state.kind === undefined ? {} : { kind: state.kind }),
      ...(state.windowEnd === undefined
        ? {}
        : {
            prayerChoices: {
              ...prayerDeferralChoices(atMs, endMs, this.deps.now().getTime(), state.lastCall === true),
              windowEnd: state.windowEnd,
              lastCallAt: prayerFinalCallAt(new Date(atMs), new Date(endMs)).toISOString(),
            },
          }),
    };
  }
}

type AnsweredItem = Pick<OccurrenceState, 'eventId' | 'occurrenceAt' | 'userId' | 'snoozesUsed'>;

function isSkippable(state: Pick<OccurrenceState, 'level' | 'skippable'>): boolean {
  return state.skippable === true || state.level === 'soft';
}

/** Stands for the person's own words for it, which say as much as a title. */
const HIDDEN_MIN_VERSION = 'the smallest version';

/** What is shown instead of a title when the person hides details on the alarm screen. */
export function hiddenTitle(kind: OccurrenceState['kind']): string {
  return kind === 'prayer' || kind === 'pre_prayer' ? 'Prayer' : 'Alarm';
}

/** The app sees an item without the engine's own fields. */
function publicItem(item: StoredWaitingItem): WaitingItem {
  return {
    eventId: item.eventId,
    occurrenceAt: item.occurrenceAt,
    title: item.title,
    notes: item.notes,
    level: item.level,
    skippable: item.skippable,
    source: item.source,
    ...(item.kind === undefined ? {} : { kind: item.kind }),
  };
}

function movedState(item: StoredWaitingItem, wakeAt: Date): OccurrenceState {
  return {
    eventId: item.eventId,
    occurrenceAt: item.occurrenceAt,
    snoozesUsed: item.snoozesUsed,
    phase: 'snoozed',
    wakeAt: wakeAt.toISOString(),
    userId: item.userId,
    title: item.title,
    notes: item.notes,
    maxSnoozes: item.maxSnoozes,
    snoozeMinutes: item.snoozeMinutes,
    soundId: item.soundId,
    level: item.level,
    ...(item.skippable ? { skippable: true } : {}),
    ...(item.minVersion === undefined ? {} : { minVersion: item.minVersion }),
    ...(item.kind === undefined ? {} : { kind: item.kind }),
  };
}

function snoozeRules(state: OccurrenceState): { max_snoozes: number; snooze_minutes: number } {
  return { max_snoozes: state.maxSnoozes, snooze_minutes: state.snoozeMinutes };
}

// A timer or an alarm is never delivered at the exact millisecond, so even grace_minutes = 0 must ring an
// occurrence that is a moment late (the Android engine has the same floor, and shared vectors pin both).
export const DELIVERY_TOLERANCE_MINUTES = 1;

/** The grace window the list can serve (core's look-back caps it; an older cache may hold more), never under the delivery tolerance. */
function graceMinutesOf(settings: { grace_minutes: number }): number {
  return Math.max(Math.min(settings.grace_minutes, MAX_LOOKBACK_MINUTES), DELIVERY_TOLERANCE_MINUTES);
}
