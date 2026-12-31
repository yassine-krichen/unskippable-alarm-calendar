import { REVIEW_REMINDER_KEY, defaultEventFormValues, eventFormToWriteInput, type Settings } from '@alarm-calendar/core';
import { useState } from 'react';
import { toast } from 'sonner';

import { TimeInput } from '@/components/time-input';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import { saveKeyedEvent } from '@/features/events/events-api';
import { addEventsToStore, removeEvent, useEventsStore } from '@/features/events/events-store';
import { useHasColumn } from '@/lib/optional-columns';
import { zonedDate, zonedParts } from '@/lib/zoned-time';

const DEFAULT_TIME = '21:30';

/**
 * The optional reminder: an ordinary soft alarm (a quiet notification) every evening, kept off the calendar and out of
 * the habits. Being an alarm, it reaches every device the way all of them do.
 */
export function ReviewReminder({ settings }: { settings: Settings }) {
  const tz = settings.timezone;
  const reminder = useEventsStore((state) => state.events.find((event) => event.agent_key === REVIEW_REMINDER_KEY)) ?? null;
  // Before the migrations there is no soft alarm: the reminder would ring full screen every evening.
  const canBeQuiet = useHasColumn('events', 'alarm_level');
  const canBeFound = useHasColumn('events', 'agent_key');
  const [saving, setSaving] = useState(false);
  const time = reminder === null ? DEFAULT_TIME : zonedParts(new Date(reminder.start_at), tz).time;

  async function save(at: string): Promise<void> {
    setSaving(true);
    const input = eventFormToWriteInput(
      {
        ...defaultEventFormValues(zonedDate(new Date(), tz), at),
        title: 'Evening review',
        repeatPreset: 'daily',
        alarmLevel: 'soft',
        skippable: true,
        showInCalendar: false,
      },
      tz
    );
    const result = await saveKeyedEvent(REVIEW_REMINDER_KEY, input);
    setSaving(false);
    if (result.data === null) toast.error("Couldn't save the reminder. Check your connection and try again.");
    else addEventsToStore([result.data]);
  }

  async function toggle(on: boolean): Promise<void> {
    if (on) return save(time);
    if (reminder === null) return;
    setSaving(true);
    const result = await removeEvent(reminder.id);
    setSaving(false);
    if (result.error !== null) toast.error("Couldn't switch the reminder off. Check your connection and try again.");
  }

  if (!canBeQuiet || !canBeFound) return null;

  return (
    <div className="flex flex-col gap-3">
      <Field orientation="horizontal">
        <div className="flex flex-1 flex-col gap-1">
          <FieldLabel htmlFor="review-reminder">Remind me every evening</FieldLabel>
          <FieldDescription>A quiet notification, never a full-screen alarm.</FieldDescription>
        </div>
        <Switch id="review-reminder" checked={reminder !== null} disabled={saving} onCheckedChange={(on) => void toggle(on)} />
      </Field>
      {reminder !== null ? (
        <Field orientation="horizontal">
          <FieldLabel htmlFor="review-reminder-time" className="flex-1">
            At
          </FieldLabel>
          <div className="w-32">
            <ReminderTime key={time} time={time} onSave={(at) => void save(at)} />
          </div>
        </Field>
      ) : null}
    </div>
  );
}

/** Saves once the typed time is a whole one, not on every keystroke. */
function ReminderTime({ time, onSave }: { time: string; onSave: (time: string) => void }) {
  const [value, setValue] = useState(time);
  return (
    <TimeInput
      id="review-reminder-time"
      value={value}
      onChange={(next) => {
        setValue(next);
        if (/^([01]\d|2[0-3]):[0-5]\d$/.test(next) && next !== time) onSave(next);
      }}
    />
  );
}
