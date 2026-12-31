import { ALARM_SOUNDS, DEFAULT_SOUND_ID, type AlarmSoundOption } from '@alarm-calendar/core';

export type SoundOption = AlarmSoundOption;
export const SOUND_OPTIONS: readonly SoundOption[] = ALARM_SOUNDS;
export { DEFAULT_SOUND_ID };

/**
 * The prayer alarms' sound can be a file the user chose on this computer (desktop only). It is not a
 * URL: the alarm window asks the main process for its bytes (see alarm-screen.tsx).
 */
export const CUSTOM_SOUND_ID = 'custom';

/** The file of a bundled sound (scripts/generate-sounds.mjs); an unknown id plays the default. */
export function soundUrl(soundId: string | null): string {
  const known = SOUND_OPTIONS.some((option) => option.id === soundId) ? soundId : DEFAULT_SOUND_ID;
  return `/sounds/${known}.wav`;
}
