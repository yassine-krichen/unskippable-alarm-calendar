import { zodResolver } from '@hookform/resolvers/zod';
import { alarmLevelOf, type Settings, type TaskRow } from '@alarm-calendar/core';
import { Trash2Icon } from 'lucide-react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';

import { DatePicker } from '@/components/date-picker';
import { FormFooter, FormFooterActions } from '@/components/form-footer';
import { LevelPicker } from '@/components/level-picker';
import { NumberStepper } from '@/components/number-stepper';
import { OptionalTime } from '@/components/optional-time';
import { ResponsiveSheet } from '@/components/responsive-sheet';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ChecklistEditor } from '@/features/checklists/checklist-editor';
import { GoalPicker } from '@/features/goals/goal-picker';
import { hapticSuccess, hapticWarning } from '@/lib/haptics';
import { pickerWeekStart } from '@/lib/zoned-time';

import { taskFormSchema, taskFormToWriteInput, taskToFormValues, type TaskFormValues } from './task-form';
import { LIST_LABELS } from './task-labels';
import { closeTask, useOpenTaskStore } from './open-task-store';
import { removeTask, saveTask, useTasksStore } from './tasks-store';

const PRESSED = 'flex-1 aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/80';

/** Edits one to-do or shopping item: when, how it rings, how long it takes, by when. */
export function TaskSheet({ settings }: { settings: Settings }) {
  const taskId = useOpenTaskStore((state) => state.taskId);
  const task = useTasksStore((state) => state.rows.find((row) => row.id === taskId)) ?? null;
  return (
    <ResponsiveSheet
      open={task !== null}
      onOpenChange={(open) => {
        if (!open) closeTask();
      }}
      title={task?.list === 'buy' ? 'Edit item' : 'Edit to-do'}
      description="Give it a day to put it on the calendar, and a time to make it ring."
    >
      {task === null ? null : <TaskForm key={task.id} task={task} settings={settings} onDone={closeTask} />}
    </ResponsiveSheet>
  );
}

function TaskForm({ task, settings, onDone }: { task: TaskRow; settings: Settings; onDone: () => void }) {
  const tz = settings.timezone;
  const form = useForm<TaskFormValues>({
    resolver: zodResolver(taskFormSchema),
    defaultValues: taskToFormValues(task, tz),
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const values = useWatch({ control: form.control });
  const { errors } = form.formState;

  async function onSubmit(submitted: TaskFormValues): Promise<void> {
    const result = await saveTask(task.id, taskFormToWriteInput(submitted, tz));
    if (result.error !== null) {
      toast.error("Couldn't save it. Your changes are still here, try again.");
      return;
    }
    hapticSuccess();
    onDone();
  }

  async function onDelete(): Promise<void> {
    const result = await removeTask(task.id);
    if (result.error !== null) {
      toast.error("Couldn't delete it. Check your connection and try again.");
      return;
    }
    hapticWarning();
    toast.success(`Deleted "${task.title}"`, { action: { label: 'Undo', onClick: () => void saveTask(task.id, { active: true }) } });
    onDone();
  }

  return (
    <>
      <form id="task-form" noValidate onSubmit={(event) => void form.handleSubmit(onSubmit)(event)} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <FieldGroup>
          <Controller
            name="title"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="task-title">Name</FieldLabel>
                <Input {...field} id="task-title" autoComplete="off" aria-invalid={fieldState.invalid} />
                {fieldState.invalid ? <FieldError errors={[fieldState.error]} /> : null}
              </Field>
            )}
          />

          <Controller
            name="list"
            control={form.control}
            render={({ field }) => (
              <Field>
                <FieldLabel id="task-list-label">List</FieldLabel>
                <ToggleGroup
                  variant="outline"
                  aria-labelledby="task-list-label"
                  className="w-full"
                  value={[field.value]}
                  onValueChange={(next) => {
                    if (next[0] !== undefined) field.onChange(next[0]);
                  }}
                >
                  <ToggleGroupItem value="todo" className={PRESSED}>
                    {LIST_LABELS.todo}
                  </ToggleGroupItem>
                  <ToggleGroupItem value="buy" className={PRESSED}>
                    {LIST_LABELS.buy}
                  </ToggleGroupItem>
                </ToggleGroup>
              </Field>
            )}
          />

          <FieldSet>
            <FieldLegend variant="label">When</FieldLegend>
            <div className="grid grid-cols-2 gap-3">
              <Controller
                name="day"
                control={form.control}
                render={({ field }) => (
                  <Field data-invalid={errors.day !== undefined}>
                    <FieldLabel htmlFor="task-day">Day</FieldLabel>
                    <DatePicker
                      id="task-day"
                      value={field.value}
                      onChange={(day) => {
                        field.onChange(day);
                        // Without a day there is no time either.
                        if (day === '') form.setValue('time', '');
                      }}
                      weekStartsOn={pickerWeekStart(settings.week_starts_on)}
                      placeholder="No day"
                      clearable
                      invalid={errors.day !== undefined}
                    />
                  </Field>
                )}
              />
              <Controller
                name="time"
                control={form.control}
                render={({ field }) => (
                  <Field data-invalid={errors.time !== undefined}>
                    <FieldLabel htmlFor="task-time">Time</FieldLabel>
                    <OptionalTime id="task-time" value={field.value} onChange={field.onChange} invalid={errors.time !== undefined} />
                  </Field>
                )}
              />
            </div>
            {errors.day ? <FieldError errors={[errors.day]} /> : null}
            {errors.time ? <FieldError errors={[errors.time]} /> : null}
            <FieldDescription>
              {values.time !== '' ? 'Rings at this time.' : values.day !== '' ? 'Shows on that day, without ringing.' : 'Stays in "No date" until you plan it.'}
            </FieldDescription>
          </FieldSet>

          {values.time !== '' ? (
            <Controller
              name="alarmLevel"
              control={form.control}
              render={({ field }) => (
                <LevelPicker id="task-level" value={alarmLevelOf({ title: values.title ?? '', alarm_level: field.value })} onChange={field.onChange} />
              )}
            />
          ) : null}

          <Controller
            name="durationMin"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="task-duration">Takes about</FieldLabel>
                <NumberStepper id="task-duration" label="duration" value={field.value} onChange={field.onChange} min={0} max={1440} step={5} unit="min" />
                <FieldDescription>Used by Plan my day. 0 = not said, counted as 30 minutes.</FieldDescription>
                {fieldState.invalid ? <FieldError errors={[fieldState.error]} /> : null}
              </Field>
            )}
          />

          <FieldSet>
            <FieldLegend variant="label">Finish by (optional)</FieldLegend>
            <div className="grid grid-cols-2 gap-3">
              <Controller
                name="deadlineDay"
                control={form.control}
                render={({ field }) => (
                  <DatePicker
                    id="task-deadline-day"
                    value={field.value}
                    onChange={(day) => {
                      field.onChange(day);
                      if (day === '') form.setValue('deadlineTime', '');
                    }}
                    weekStartsOn={pickerWeekStart(settings.week_starts_on)}
                    placeholder="No deadline"
                    clearable
                    invalid={errors.deadlineDay !== undefined}
                  />
                )}
              />
              <Controller
                name="deadlineTime"
                control={form.control}
                render={({ field }) => (
                  <OptionalTime id="task-deadline-time" value={field.value} onChange={field.onChange} invalid={errors.deadlineTime !== undefined} />
                )}
              />
            </div>
            {errors.deadlineDay ? <FieldError errors={[errors.deadlineDay]} /> : null}
            {errors.deadlineTime ? <FieldError errors={[errors.deadlineTime]} /> : null}
          </FieldSet>

          {values.list === 'todo' ? (
            <Controller name="goalId" control={form.control} render={({ field }) => <GoalPicker id="task-goal" value={field.value} onChange={field.onChange} />} />
          ) : null}

          <Controller
            name="notes"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <ChecklistEditor value={field.value} onChange={field.onChange} notesId="task-notes" />
                {fieldState.invalid ? <FieldError errors={[fieldState.error]} /> : null}
              </Field>
            )}
          />
        </FieldGroup>
      </form>
      <FormFooter>
        <Button type="button" variant="destructive" onClick={() => void onDelete()}>
          <Trash2Icon data-icon="inline-start" />
          Delete
        </Button>
        <FormFooterActions>
          <Button type="button" variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" form="task-form" disabled={form.formState.isSubmitting}>
            Save
          </Button>
        </FormFooterActions>
      </FormFooter>
    </>
  );
}
