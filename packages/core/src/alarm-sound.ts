import type { AlarmLevel } from './types';

/**
 * How an alarm sounds. The Android engine has its own copy (engine/AlarmSound.kt); test-vectors/alarm-sound.json
 * pins the two to each other.
 */

export interface AlarmSoundOption {
  id: string;
  label: string;
}

/** The bundled melodies (scripts/generate-sounds.mjs), then the three loud tones from before v0.4. */
export const ALARM_SOUNDS: readonly AlarmSoundOption[] = [
  { id: 'dawn', label: 'Dawn' },
  { id: 'harbor', label: 'Harbor' },
  { id: 'lantern', label: 'Lantern' },
  { id: 'meadow', label: 'Meadow' },
  { id: 'bell', label: 'Classic bell (loud)' },
  { id: 'chime', label: 'Rising chime (loud)' },
  { id: 'pulse', label: 'Digital pulse (loud)' },
];

export const DEFAULT_LEVEL_SOUND: Readonly<Record<Exclude<AlarmLevel, 'soft'>, string>> = {
  hard: 'dawn',
  normal: 'harbor',
};

export const DEFAULT_SOUND_ID = DEFAULT_LEVEL_SOUND.hard;

/** While a choice is open on the alarm screen (reasons, Later) the alarm is silent for at most this long. */
export const DECISION_SILENCE_MS = 60_000;

interface Ramp {
  /** Volume at the start, 0 to 1. */
  from: number;
  /** Milliseconds until full volume. */
  overMs: number;
}

const RAMPS: Readonly<Record<AlarmLevel, Ramp>> = {
  hard: { from: 0.3, overMs: 30_000 },
  normal: { from: 0.12, overMs: 60_000 },
  soft: { from: 0.12, overMs: 60_000 },
};

/** Player volume (0 to 1) `elapsedMs` after the sound started: it rises in a straight line to full. */
export function alarmVolumeAt(level: AlarmLevel, elapsedMs: number): number {
  const { from, overMs } = RAMPS[level];
  if (!(elapsedMs > 0)) return from;
  return Math.min(1, from + ((1 - from) * elapsedMs) / overMs);
}
