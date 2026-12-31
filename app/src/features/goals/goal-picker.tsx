import type { GoalRow } from '@alarm-calendar/core';

import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

import { useGoalsStore } from './goals-store';

const NONE = 'none';

interface GoalPickerProps {
  id: string;
  value: string | null;
  onChange: (goalId: string | null) => void;
}

/** Which goal a habit or a to-do works towards. Shown only to someone who has a goal. */
export function GoalPicker({ id, value, onChange }: GoalPickerProps) {
  const goals = useGoalsStore((state) => state.rows);
  // A finished goal stays offered where it is already chosen, so saving does not silently unlink it.
  const offered = goals.filter((goal: GoalRow) => goal.done_at === null || goal.id === value);
  if (offered.length === 0) return null;
  const items = [{ value: NONE, label: 'No goal' }, ...offered.map((goal) => ({ value: goal.id, label: goal.title }))];
  return (
    <Field>
      <FieldLabel htmlFor={id}>Goal</FieldLabel>
      <Select value={value !== null && offered.some((goal) => goal.id === value) ? value : NONE} items={items} onValueChange={(next) => onChange(next === NONE || next === null ? null : next)}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription>Time spent on this counts towards the goal.</FieldDescription>
    </Field>
  );
}
