import type { AlarmLevel } from '@alarm-calendar/core';
import { PlayIcon, SquareIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlarmPlayer } from '@/features/alarm/alarm-player';
import { soundUrl } from '@/features/alarm/alarm-sounds';

import { SOUND_OPTIONS } from './settings-options';
import { getNormalSoundId, getSoundId, setNormalSoundId, setSoundId } from './sound-preference';

/** Long enough to hear the melody twice and the volume come up. */
const PREVIEW_MS = 24_000;

/** One preview at a time, with the same ramp as the real alarm. Returns which key is playing and the toggle. */
export function useSoundPreview(): { playing: string | null; toggle: (key: string, source: string, level: AlarmLevel) => void; stop: () => void } {
  const [playing, setPlaying] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [player] = useState(
    () =>
      new AlarmPlayer(() => {
        setPlaying(null);
        toast.error("Couldn't play that sound.");
      })
  );

  function stop(): void {
    if (timer.current !== null) clearTimeout(timer.current);
    player.stop();
    setPlaying(null);
  }

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
      player.stop();
    },
    [player]
  );

  function toggle(key: string, source: string, level: AlarmLevel): void {
    const wasPlaying = playing === key;
    stop();
    if (wasPlaying) return;
    player.play(source, level);
    setPlaying(key);
    timer.current = setTimeout(stop, PREVIEW_MS);
  }

  return { playing, toggle, stop };
}

export function PreviewButton({ playing, label, onClick }: { playing: boolean; label: string; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-pressed={playing}
      aria-label={playing ? `Stop the ${label} preview` : `Preview the ${label}`}
      onClick={onClick}
    >
      {playing ? <SquareIcon /> : <PlayIcon />}
    </Button>
  );
}

const LEVEL_FIELDS = [
  {
    level: 'hard',
    label: 'Hard alarms',
    help: 'Prayers, waking up, exams. Reaches full volume in 30 seconds.',
    read: getSoundId,
    write: setSoundId,
  },
  {
    level: 'normal',
    label: 'Normal alarms',
    help: 'Everything else. Starts quieter and takes a minute to reach full volume.',
    read: getNormalSoundId,
    write: setNormalSoundId,
  },
] as const;

/** The sound of each alarm level on this device, with a preview that sounds like the alarm. Soft alarms play no melody. */
export function AlarmSoundFields() {
  const [choices, setChoices] = useState<Record<string, string>>(() =>
    Object.fromEntries(LEVEL_FIELDS.map((field) => [field.level, field.read()]))
  );
  const preview = useSoundPreview();

  function change(field: (typeof LEVEL_FIELDS)[number], next: string): void {
    preview.stop();
    setChoices((current) => ({ ...current, [field.level]: next }));
    if (!field.write(next)) toast.error("Couldn't remember the sound on this device. The browser blocked storage.");
  }

  return (
    <>
      {LEVEL_FIELDS.map((field) => {
        const chosen = choices[field.level] ?? field.read();
        return (
          <Field key={field.level}>
            <FieldLabel htmlFor={`settings-sound-${field.level}`}>{field.label}</FieldLabel>
            <div className="flex gap-2">
              <Select
                value={chosen}
                items={SOUND_OPTIONS.map((option) => ({ value: option.id, label: option.label }))}
                onValueChange={(next) => {
                  if (typeof next === 'string') change(field, next);
                }}
              >
                <SelectTrigger id={`settings-sound-${field.level}`} className="min-w-0 flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SOUND_OPTIONS.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <PreviewButton
                playing={preview.playing === field.level}
                label={`${field.label} sound`}
                onClick={() => preview.toggle(field.level, soundUrl(chosen), field.level)}
              />
            </div>
            <FieldDescription>{field.help}</FieldDescription>
          </Field>
        );
      })}
      <FieldDescription>Sounds are remembered on this device only. Soft alarms are a quiet notification.</FieldDescription>
    </>
  );
}
