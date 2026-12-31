import type { FocusStatus, WaitingAnswer } from './focus';
import type { CantNowChoice } from './prayer-times';
import type { AlarmLevel, EngineRecord, EventKind, SchedulePayload } from './types';

/**
 * Types shared by the Electron main process, its preload scripts and the React
 * app, so the three cannot drift apart. Types only: no runtime code.
 */

/** Everything the alarm screen needs to draw one ringing occurrence. */
export interface AlarmView {
  occurrenceId: string;
  title: string;
  notes: string | null;
  /** ISO 8601 scheduled time of the occurrence. */
  occurrenceAt: string;
  /** Snooze button text, or null when the button must not be shown. */
  snoozeLabel: string | null;
  /** Shown instead of the button when the snooze limit is used up. */
  snoozeNotice: string | null;
  /** Id of the alarm sound to loop (settings payload `sound`), or null for the default. */
  soundId: string | null;
  /** Absent for a normal alarm; the alarm screen says "Prayed" instead of "Done" for a prayer. */
  kind?: EventKind;
  /**
   * Only for a prayer that has a window (ScheduleOccurrence.windowEnd): the screen then shows Later and
   * Can't now instead of the snooze button, and `snoozeLabel` / `snoozeNotice` are null.
   */
  prayerChoices?: PrayerChoices;
  /** Absent means 'hard'. Decides how the sound rises (alarmVolumeAt). */
  level?: AlarmLevel;
  /** One tap on Skip ends it without a reason. */
  skippable?: boolean;
  /** Offered next to the reasons: doing this much counts as partly done. */
  minVersion?: string;
  /** ISO 8601: when the current stretch of sound started, i.e. where the volume ramp begins. */
  soundFrom: string;
  /** ISO 8601 while a choice is open: silent until then. Null while it sounds. */
  quietUntil: string | null;
}

/** What the alarm screen of a prayer with a window offers (see prayerDeferralChoices). */
export interface PrayerChoices {
  /** The Later buttons, in minutes, ascending; may be empty near the end of the window. */
  laterMinutes: number[];
  /** 'until_last_call': Can't now quiets it until the last call; 'give_up': it ends the alarm, the prayer becomes a qada. */
  cantNow: CantNowChoice;
  /** ISO 8601: when the prayer's window closes. */
  windowEnd: string;
  /** ISO 8601: when the last call rings. */
  lastCallAt: string;
}

/** The audio file the user chose for the prayer alarms, as main holds it. */
export interface CustomSoundData {
  /** A media type main checked against the file's bytes: audio/mpeg, audio/wav, audio/ogg or audio/mp4. */
  mime: string;
  data: Uint8Array;
}

/** What the settings screen shows about the chosen file. */
export interface CustomSoundInfo {
  /** The file's original name, for display only. */
  name: string;
  bytes: number;
}

export type ChooseCustomSoundResult =
  | { status: 'chosen'; info: CustomSoundInfo }
  | { status: 'cancelled' }
  /** The file was refused (wrong type, too large, unreadable); `reason` is fit to show the user. */
  | { status: 'rejected'; reason: string };

export interface ActionResult {
  ok: boolean;
}

/** The only surface the preload exposes to the alarm window. */
export interface AlarmApi {
  getAlarm(occurrenceId: string): Promise<AlarmView | null>;
  done(occurrenceId: string): Promise<ActionResult>;
  snooze(occurrenceId: string): Promise<ActionResult>;
  /** A prayer with a window: ring again after `minutes` (one of PRAYER_LATER_MINUTES). Not counted as a snooze. */
  later(occurrenceId: string, minutes: number): Promise<ActionResult>;
  /**
   * A prayer with a window: quiet until the last call, or end the alarm unprayed once it is that late. `shown` is
   * the variant of the button the person pressed; if the clock has moved to the other one since, the engine
   * refuses (`ok: false`) and the screen redraws, so a stale "last call" button never gives the prayer up.
   */
  cantNow(occurrenceId: string, shown: CantNowChoice): Promise<ActionResult>;
  /**
   * The user's own prayer sound, for the window of a ringing occurrence only. The renderer never
   * names a file: main reads the one it copied into its own data folder.
   */
  readCustomSound(occurrenceId: string): Promise<CustomSoundData | null>;
  /** "I can't do it": ends the alarm and records why. */
  skip(occurrenceId: string, reason: string, note: string | null): Promise<ActionResult>;
  /** The minimum version was done: ends the alarm as a partial completion. */
  doneMinimum(occurrenceId: string): Promise<ActionResult>;
  /**
   * A choice opened (`open`) or was left again: the alarm goes silent for up to DECISION_SILENCE_MS, or sounds again
   * from its quiet start. Returns the updated view.
   */
  deciding(occurrenceId: string, open: boolean): Promise<AlarmView | null>;
}

/** How many rows main refused from one schedule push; all zero when everything was accepted. */
export interface ScheduleDropped {
  occurrences: number;
  events: number;
  cheatDays: number;
  /** Only a push in the old events-based format carries completions. */
  completions: number;
  /** Mode, rule, activation and exam rows refused from the modes in `refillSource`; absent when none was. */
  modeRows?: number;
}

export interface ScheduleResult {
  dropped: ScheduleDropped;
}

/**
 * What the main process needs to flush pending completions as the signed-in
 * user. The refresh token is deliberately absent: only the renderer refreshes
 * the session, so two clients can never race on a rotating refresh token.
 */
export interface DesktopSession {
  /** Supabase project URL; main refuses any origin other than the one built in. */
  url: string;
  /** Publishable key (designed to ship in clients, RLS enforces access). Never a secret key. */
  publishableKey: string;
  userId: string;
  accessToken: string;
  /** Access token expiry, unix seconds. */
  expiresAt: number;
}

/** The only surface the preload exposes to the main (React app) window. */
export interface DesktopApi {
  /** Rejects when the payload as a whole is unusable; otherwise reports rows it had to drop. */
  setSchedule(payload: SchedulePayload): Promise<ScheduleResult>;
  drainCompletions(): Promise<EngineRecord[]>;
  /** Occurrence ids (`<event id>@<instant>`) marked Done on this device that the server has not accepted yet. */
  getPendingDoneOccurrences(): Promise<string[]>;
  /** Null signs out: main forgets the token and stops flushing. */
  setSession(session: DesktopSession | null): Promise<void>;
  getAutostart(): Promise<boolean>;
  setAutostart(enabled: boolean): Promise<boolean>;
  /** The chosen custom prayer sound, or null when there is none. */
  getCustomSound(): Promise<CustomSoundInfo | null>;
  /** Opens the system file dialog in main; the file is checked and copied into main's data folder. */
  chooseCustomSound(): Promise<ChooseCustomSoundResult>;
  clearCustomSound(): Promise<void>;
  /** The chosen file's bytes, for the preview button in Settings. */
  readCustomSound(): Promise<CustomSoundData | null>;
  /** The installed app's version (`app.getVersion()`), `x.y.z`. */
  getAppVersion(): Promise<string>;
  /** Asks GitHub from main (the renderer's CSP does not allow it) whether a newer release exists. Never rejects for a network problem. */
  checkForUpdate(): Promise<DesktopUpdateCheck>;
  /**
   * Opens the project's latest-release page in the browser. Takes no address: main opens one fixed URL, so the
   * renderer can never make it open anything else.
   */
  openReleasePage(): Promise<void>;
  getFocusStatus(): Promise<FocusStatus>;
  startFocus(minutes: number | null): Promise<void>;
  stopFocus(): Promise<void>;
  answerWaiting(occurrenceId: string, answer: WaitingAnswer): Promise<boolean>;
}

/** What main found out about updates; `available` is only ever returned for a version newer than the installed one. */
export type DesktopUpdateCheck =
  | { status: 'available'; latestVersion: string; notes: string; htmlUrl: string }
  | { status: 'current' }
  | { status: 'unavailable'; reason: 'not-packaged' | 'offline' | 'rate-limited' | 'invalid' };
