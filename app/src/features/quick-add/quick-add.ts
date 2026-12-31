import {
  DEFAULT_DURATION_MIN,
  defaultEventFormValues,
  eventFormToWriteInput,
  parseQuickAdd,
  scheduleColumns,
  type EventWriteInput,
  type TaskList,
  type TaskWriteInput,
} from '@alarm-calendar/core';

export interface QuickDraft {
  title: string;
  /** 'yyyy-MM-dd', or '' for none. */
  day: string;
  /** 'HH:mm', or '' for none. */
  time: string;
  durationMin: number | null;
}

/** What the text says, with the day and time fields winning where the person set them (null = not touched). */
export function readDraft(text: string, picked: { day: string | null; time: string | null }, now: Date, tz: string): QuickDraft {
  const parsed = parseQuickAdd(text, now, tz);
  const day = picked.day ?? parsed.day ?? '';
  return { title: parsed.title, day, time: day === '' ? '' : (picked.time ?? parsed.time ?? ''), durationMin: parsed.durationMin };
}

export function draftToTask(draft: QuickDraft, list: TaskList, tz: string): TaskWriteInput {
  return {
    list,
    title: draft.title,
    ...scheduleColumns(draft.day === '' ? null : draft.day, draft.time === '' ? null : draft.time, tz),
    duration_min: draft.durationMin,
  };
}

/** A one-off alarm. Needs a day and a time: an alarm without one cannot ring. */
export function draftToEvent(draft: QuickDraft, tz: string): EventWriteInput {
  return eventFormToWriteInput(
    { ...defaultEventFormValues(draft.day, draft.time), title: draft.title, durationMin: draft.durationMin ?? DEFAULT_DURATION_MIN },
    tz
  );
}
