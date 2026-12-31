import { ALARM_LEVELS, isAlarmLevel, type AlarmLevel } from '@alarm-calendar/core';

import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

/** Hard, Normal or Soft, with what the chosen one does. */
export function LevelPicker({ id, value, onChange }: { id: string; value: AlarmLevel; onChange: (level: AlarmLevel) => void }) {
  return (
    <Field>
      <FieldLabel id={`${id}-label`}>How it rings</FieldLabel>
      <ToggleGroup
        variant="outline"
        aria-labelledby={`${id}-label`}
        className="w-full"
        value={[value]}
        onValueChange={(next) => {
          const chosen = next[0];
          if (isAlarmLevel(chosen)) onChange(chosen);
        }}
      >
        {ALARM_LEVELS.map((option) => (
          <ToggleGroupItem
            key={option.id}
            value={option.id}
            className="flex-1 aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/80"
          >
            {option.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <FieldDescription>{ALARM_LEVELS.find((option) => option.id === value)?.description}</FieldDescription>
    </Field>
  );
}
