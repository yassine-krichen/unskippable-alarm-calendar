import type { Settings } from '@alarm-calendar/core';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';

import { DatePicker } from '@/components/date-picker';
import { OptionalTime } from '@/components/optional-time';
import { ResponsiveDialog } from '@/components/responsive-dialog';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { saveEvent } from '@/features/events/events-store';
import { dayLabel } from '@/features/tasks/task-labels';
import { saveTask, useTasksStore } from '@/features/tasks/tasks-store';
import { useIsPhoneLayout } from '@/hooks/use-media-query';
import { hapticSuccess } from '@/lib/haptics';
import { instantFromZoned, pickerWeekStart, zonedDate } from '@/lib/zoned-time';

import { draftToEvent, draftToTask, readDraft, type QuickDraft } from './quick-add';
import { closeQuickAdd, useQuickAddStore, type QuickAddKind } from './quick-add-store';

const KINDS: ReadonlyArray<{ id: QuickAddKind; label: string; placeholder: string }> = [
  { id: 'todo', label: 'To do', placeholder: 'Call the bank tomorrow 10:00' },
  { id: 'buy', label: 'To buy', placeholder: 'Olive oil' },
  { id: 'event', label: 'One-off alarm', placeholder: 'Delivery Friday 14:30' },
];

const PRESSED = 'flex-1 aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/80';

/** Quick add, from anywhere: type one line, check the day and time it understood, Enter. */
export function QuickAddDialog({ settings }: { settings: Settings }) {
  const { open, kind } = useQuickAddStore();
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) closeQuickAdd();
      }}
      title="Quick add"
      description="Write it with a day and time if it has one."
    >
      {open ? <QuickAddForm key={kind} initialKind={kind} settings={settings} /> : null}
    </ResponsiveDialog>
  );
}

function problemOf(draft: QuickDraft, kind: QuickAddKind, now: Date, tz: string): string | null {
  if (draft.title === '') return 'Write what it is.';
  if (draft.title.length > 120) return 'Keep it under 120 characters.';
  if (kind !== 'event') return null;
  if (draft.day === '' || draft.time === '') return 'An alarm needs a day and a time.';
  return instantFromZoned(draft.day, draft.time, tz) <= now ? 'That time has already passed.' : null;
}

function QuickAddForm({ initialKind, settings }: { initialKind: QuickAddKind; settings: Settings }) {
  const navigate = useNavigate();
  const phone = useIsPhoneLayout();
  const tz = settings.timezone;
  const tasksUnavailable = useTasksStore((state) => state.status === 'unavailable');
  const [kind, setKind] = useState<QuickAddKind>(tasksUnavailable ? 'event' : initialKind);
  const [text, setText] = useState('');
  // Null until the person changes the field; then it wins over what the text says.
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const now = new Date();
  const draft = readDraft(text, { day, time }, now, tz);
  const today = zonedDate(now, tz);

  async function add(): Promise<void> {
    const found = problemOf(draft, kind, new Date(), tz);
    setProblem(found);
    if (found !== null || saving) return;
    setSaving(true);
    const result = kind === 'event' ? await saveEvent(null, draftToEvent(draft, tz)) : await saveTask(null, draftToTask(draft, kind, tz));
    setSaving(false);
    if (result.error !== null) {
      toast.error("Couldn't add it. Check your connection and try again.");
      return;
    }
    hapticSuccess();
    const when = draft.day === '' ? '' : `, ${dayLabel(draft.day, today)}${draft.time === '' ? '' : ` ${draft.time}`}`;
    toast.success(`Added "${draft.title}"${when}`);
    // Stay open for the next one: lists are written in bursts.
    setText('');
    setDay(null);
    setTime(null);
    document.getElementById('quick-add-text')?.focus();
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void add();
      }}
    >
      <ToggleGroup
        variant="outline"
        aria-label="What to add"
        className="w-full"
        value={[kind]}
        onValueChange={(next) => {
          const chosen = KINDS.find((option) => option.id === next[0]);
          if (chosen === undefined) return;
          setKind(chosen.id);
          setProblem(null);
        }}
      >
        {KINDS.map((option) => (
          <ToggleGroupItem key={option.id} value={option.id} disabled={option.id !== 'event' && tasksUnavailable} className={PRESSED}>
            {option.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Field data-invalid={problem !== null}>
        <FieldLabel htmlFor="quick-add-text">What</FieldLabel>
        <Input
          id="quick-add-text"
          autoFocus
          autoComplete="off"
          enterKeyHint="done"
          value={text}
          placeholder={KINDS.find((option) => option.id === kind)?.placeholder}
          aria-invalid={problem !== null}
          onChange={(event) => {
            setText(event.target.value);
            setProblem(null);
          }}
        />
        {problem !== null ? <FieldError>{problem}</FieldError> : null}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field>
          <FieldLabel htmlFor="quick-add-day">Day</FieldLabel>
          <DatePicker
            id="quick-add-day"
            value={draft.day}
            onChange={setDay}
            weekStartsOn={pickerWeekStart(settings.week_starts_on)}
            placeholder={kind === 'event' ? 'Pick a day' : 'No date'}
            clearable={kind !== 'event'}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="quick-add-time">Time</FieldLabel>
          <OptionalTime
            id="quick-add-time"
            value={draft.time}
            onChange={(next) => {
              setTime(next);
              // A time alone means today.
              if (next !== '' && draft.day === '') setDay(today);
            }}
          />
        </Field>
      </div>
      <FieldDescription>
        {kind === 'event' ? 'Rings once, full screen.' : draft.time !== '' ? 'Rings at that time.' : draft.day !== '' ? 'Shows on that day, without ringing.' : 'Goes to the list with no date.'}
      </FieldDescription>
      <div className="flex flex-wrap justify-end gap-2">
        {kind === 'event' ? (
          <Button
            type="button"
            variant="ghost"
            className="mr-auto"
            onClick={() => {
              closeQuickAdd();
              navigate(phone ? '/calendar?new' : '/?new');
            }}
          >
            More options
          </Button>
        ) : null}
        <Button type="button" variant="outline" onClick={closeQuickAdd}>
          Close
        </Button>
        <Button type="submit" disabled={saving}>
          Add
        </Button>
      </div>
    </form>
  );
}
