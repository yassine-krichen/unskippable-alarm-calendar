import { describe, expect, it } from 'vitest';

import vectors from '../test-vectors/alarm-sound.json';
import { ALARM_SOUNDS, DECISION_SILENCE_MS, DEFAULT_SOUND_ID, alarmVolumeAt } from './alarm-sound';
import type { AlarmLevel } from './types';

describe('alarm sound vectors', () => {
  it('lists the bundled sounds and the silence while deciding', () => {
    expect(ALARM_SOUNDS.map((sound) => sound.id)).toEqual(vectors.sounds);
    expect(DEFAULT_SOUND_ID).toBe(vectors.default);
    expect(DECISION_SILENCE_MS).toBe(vectors.decisionSilenceMs);
  });

  it.each(vectors.volume)('$level after $elapsedMs ms plays at $volume', ({ level, elapsedMs, volume }) => {
    expect(alarmVolumeAt(level as AlarmLevel, elapsedMs)).toBeCloseTo(volume, 6);
  });
});
