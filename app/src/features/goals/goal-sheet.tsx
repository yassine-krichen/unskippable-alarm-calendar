import { zodResolver } from '@hookform/resolvers/zod';
import type { GoalRow, Settings } from '@alarm-calendar/core';
import { Trash2Icon } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { DatePicker } from '@/components/date-picker';
import { DecimalInput } from '@/components/decimal-input';
import { FormFooter, FormFooterActions } from '@/components/form-footer';
import { ResponsiveSheet } from '@/components/responsive-sheet';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { hapticSuccess, hapticWarning } from '@/lib/haptics';
import { pickerWeekStart, zonedDate } from '@/lib/zoned-time';

import { goalFormSchema, goalFormToWriteInput, goalToFormValues, type GoalFormValues } from './goal-form';
import { saveGoal } from './goals-store';

/** 'new' for an empty form, the goal to edit it, null when closed. */
export type GoalSheetTarget = GoalRow | 'new' | null;

export function GoalSheet({ target, settings, onClose }: { target: GoalSheetTarget; settings: Settings; onClose: () => void }) {
  return (
    <ResponsiveSheet
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={target === 'new' || target === null ? 'New goal' : 'Edit goal'}
      description="Something you can measure, and a day to reach it by."
    >
      {target === null ? null : (
        <GoalForm key={target === 'new' ? 'new' : target.id} goal={target === 'new' ? null : target} settings={settings} onDone={onClose} />
      )}
    </ResponsiveSheet>
  );
}

function GoalForm({ goal, settings, onDone }: { goal: GoalRow | null; settings: Settings; onDone: () => void }) {
  const form = useForm<GoalFormValues>({
    resolver: zodResolver(goalFormSchema),
    defaultValues: goalToFormValues(goal, zonedDate(new Date(), settings.timezone)),
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  async function onSubmit(values: GoalFormValues): Promise<void> {
    const result = await saveGoal(goal?.id ?? null, goalFormToWriteInput(values, goal, new Date()));
    if (result.error !== null) {
      toast.error("Couldn't save the goal. Your changes are still here, try again.");
      return;
    }
    hapticSuccess();
    onDone();
  }

  async function onDelete(): Promise<void> {
    if (goal === null) return;
    const result = await saveGoal(goal.id, { active: false });
    if (result.error !== null) {
      toast.error("Couldn't delete it. Check your connection and try again.");
      return;
    }
    hapticWarning();
    toast.success(`Deleted "${goal.title}"`, { action: { label: 'Undo', onClick: () => void saveGoal(goal.id, { active: true }) } });
    onDone();
  }

  return (
    <>
      <form id="goal-form" noValidate onSubmit={(event) => void form.handleSubmit(onSubmit)(event)} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <FieldGroup>
          <Controller
            name="title"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="goal-title">Goal</FieldLabel>
                <Input {...field} id="goal-title" autoComplete="off" placeholder="Run 10 km without stopping" aria-invalid={fieldState.invalid} />
                {fieldState.invalid ? <FieldError errors={[fieldState.error]} /> : null}
              </Field>
            )}
          />

          <FieldSet>
            <FieldLegend variant="label">How you will know</FieldLegend>
            <div className="grid grid-cols-3 gap-3">
              <Controller
                name="current"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="goal-current">Now at</FieldLabel>
                    <DecimalInput id="goal-current" value={field.value} onChange={field.onChange} invalid={fieldState.invalid} />
                  </Field>
                )}
              />
              <Controller
                name="target"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="goal-target">Target</FieldLabel>
                    <DecimalInput id="goal-target" value={field.value} onChange={field.onChange} invalid={fieldState.invalid} />
                  </Field>
                )}
              />
              <Controller
                name="unit"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="goal-unit">Unit</FieldLabel>
                    <Input {...field} id="goal-unit" autoComplete="off" placeholder="km" aria-invalid={fieldState.invalid} />
                  </Field>
                )}
              />
            </div>
            {(['current', 'target', 'unit'] as const).map((name) =>
              form.formState.errors[name] ? <FieldError key={name} errors={[form.formState.errors[name]]} /> : null
            )}
            <FieldDescription>0 of 10 km, 2 of 3 chapters, or 0 of 1 for something that is simply done or not.</FieldDescription>
          </FieldSet>

          <Controller
            name="deadline"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="goal-deadline">Reach it by</FieldLabel>
                <DatePicker
                  id="goal-deadline"
                  value={field.value}
                  onChange={field.onChange}
                  weekStartsOn={pickerWeekStart(settings.week_starts_on)}
                  invalid={fieldState.invalid}
                />
                {fieldState.invalid ? <FieldError errors={[fieldState.error]} /> : null}
              </Field>
            )}
          />

          <Controller
            name="notes"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="goal-notes">Why it matters (optional)</FieldLabel>
                <Textarea {...field} id="goal-notes" rows={3} aria-invalid={fieldState.invalid} />
                {fieldState.invalid ? <FieldError errors={[fieldState.error]} /> : null}
              </Field>
            )}
          />
        </FieldGroup>
      </form>
      <FormFooter>
        {goal === null ? null : (
          <Button type="button" variant="destructive" onClick={() => void onDelete()}>
            <Trash2Icon data-icon="inline-start" />
            Delete
          </Button>
        )}
        <FormFooterActions>
          <Button type="button" variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" form="goal-form" disabled={form.formState.isSubmitting}>
            {goal === null ? 'Add goal' : 'Save'}
          </Button>
        </FormFooterActions>
      </FormFooter>
    </>
  );
}
