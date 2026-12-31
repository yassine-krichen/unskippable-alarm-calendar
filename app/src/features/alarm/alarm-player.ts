import { alarmVolumeAt, type AlarmLevel } from '@alarm-calendar/core';

import { DEFAULT_SOUND_ID, soundUrl } from './alarm-sounds';

const VOLUME_STEP_MS = 250;

/**
 * Loops one alarm sound with its volume ramp. The alarm window and the previews in Settings both use it, so a preview
 * sounds like the alarm.
 */
export class AlarmPlayer {
  private audio: HTMLAudioElement | null = null;
  private volumeTimer: ReturnType<typeof setInterval> | null = null;

  /** `onProblem` hears about a sound that could not start at all; an undecodable file falls back to the default first. */
  constructor(private readonly onProblem: () => void) {}

  /** Starts `source` from the beginning. `startedAtMs` is where the ramp began, so a redraw does not make it quiet again. */
  play(source: string, level: AlarmLevel, startedAtMs: number = Date.now()): void {
    this.stop();
    const audio = new Audio(source);
    this.audio = audio;
    audio.loop = true;
    const applyVolume = (): void => {
      audio.volume = alarmVolumeAt(level, Date.now() - startedAtMs);
    };
    applyVolume();
    this.volumeTimer = setInterval(applyVolume, VOLUME_STEP_MS);
    audio.addEventListener(
      'error',
      () => {
        // A chosen file that will not decode must not leave the alarm silent.
        const fallback = soundUrl(DEFAULT_SOUND_ID);
        if (this.audio !== audio) return;
        if (source === fallback) this.onProblem();
        else this.play(fallback, level, startedAtMs);
      },
      { once: true }
    );
    audio.play().catch(() => {
      // The error listener handles an undecodable file, and stopping rejects a play still starting.
      if (this.audio === audio && audio.error === null) this.onProblem();
    });
  }

  stop(): void {
    if (this.volumeTimer !== null) clearInterval(this.volumeTimer);
    this.volumeTimer = null;
    this.audio?.pause();
    this.audio = null;
  }
}
