import {
  DEFAULT_EXAM_LEAD_MINUTES,
  DEFAULT_EXAM_MODE_DAYS_BEFORE,
  DEFAULT_SESSION_MINUTES,
  DEFAULT_SESSION_TIME,
  DEFAULT_TIMETABLE_LEAD_DAYS,
  MAX_LEAD_MINUTES,
  MAX_TIMETABLE_LEAD_DAYS,
  addDays,
  diffExamAlarms,
  examToFormValues,
  instantFromZoned,
  isRealDate,
  planExam,
  planTimetable,
  startOfZonedDay,
  zonedDate,
  type ExamDifficulty,
  type ExamFormValues,
  type ExamRow,
  type EventRow,
} from '@alarm-calendar/core';
import { z } from 'zod';

import { booleanOption, numberOption, stringOption, type OptionSpec } from '../args';
import { CliError } from '../errors';
import { dateString } from '../events/event-spec';
import { Recorder } from '../journal/recorder';
import { longLocal, viewInstant } from '../output/time-format';
import type { Runtime } from '../runtime';

import { defineCommand, type CommandOutput } from './command';
import { resolveMode } from './mode-commands';
import { assertKey, findExamRef, journalJson, journalled, openWorld, undoHint, type WriteOutcome } from './support';

const DEFAULT_EXAM_TIME = '09:00';
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const EXAM_FLAGS: readonly OptionSpec[] = [
  { name: 'title', type: 'string', description: 'Exam name (1 to 100 characters).' },
  { name: 'date', type: 'string', value: 'yyyy-MM-dd', description: 'Exam day in the settings timezone.' },
  { name: 'time', type: 'string', value: 'HH:mm', description: `Exam start time. Default ${DEFAULT_EXAM_TIME}.` },
  { name: 'difficulty', type: 'string', value: '1|2|3|easy|normal|hard', description: 'Hard exams get one more, earlier, revision session. Default normal.' },
  { name: 'session-time', type: 'string', value: 'HH:mm', description: `When each revision session rings. Default ${DEFAULT_SESSION_TIME}.` },
  { name: 'session-minutes', type: 'number', value: '5-480', description: `Revision session length. Default ${DEFAULT_SESSION_MINUTES}.` },
  { name: 'lead', type: 'number', value: '0-1440', description: `Minutes before the exam its own alarm rings. Default ${DEFAULT_EXAM_LEAD_MINUTES}.` },
  { name: 'notes', type: 'string', description: 'Notes copied onto the exam alarms.' },
  { name: 'show-in-calendar', type: 'boolean', description: 'Draw the exam alarms on the calendar (default true).' },
  { name: 'key', type: 'string', value: 'exams/maths-final', description: 'Agent key: a stable name to find this exam again.' },
];

function parseDifficulty(value: string): ExamDifficulty {
  const map: Record<string, ExamDifficulty> = { '1': 1, easy: 1, '2': 2, normal: 2, '3': 3, hard: 3 };
  const difficulty = map[value.toLowerCase()];
  if (difficulty === undefined) throw new CliError('invalid_input', `Difficulty must be 1, 2, 3, easy, normal or hard, got "${value}".`);
  return difficulty;
}

function valuesFromFlags(base: ExamFormValues, args: Parameters<typeof stringOption>[0]): ExamFormValues {
  const values = { ...base };
  const title = stringOption(args, 'title');
  if (title !== undefined) values.title = title;
  const notes = stringOption(args, 'notes');
  if (notes !== undefined) values.notes = notes;
  const date = stringOption(args, 'date');
  if (date !== undefined) values.examDate = date;
  const time = stringOption(args, 'time');
  if (time !== undefined) values.examTime = time;
  const difficulty = stringOption(args, 'difficulty');
  if (difficulty !== undefined) values.difficulty = parseDifficulty(difficulty);
  const sessionTime = stringOption(args, 'session-time');
  if (sessionTime !== undefined) values.sessionTime = sessionTime;
  const sessionMinutes = numberOption(args, 'session-minutes');
  if (sessionMinutes !== undefined) values.sessionMinutes = sessionMinutes;
  const lead = numberOption(args, 'lead');
  if (lead !== undefined) values.leadMinutes = lead;
  const show = booleanOption(args, 'show-in-calendar');
  if (show !== undefined) values.showInCalendar = show;
  return values;
}

function validate(values: ExamFormValues, tz: string, now: Date, isNew: boolean): void {
  const problems: string[] = [];
  if (values.title.trim() === '' || values.title.trim().length > 100) problems.push('the title must be 1 to 100 characters');
  if (values.notes.length > 2000) problems.push('notes are at most 2000 characters');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.examDate) || !isRealDate(values.examDate)) problems.push('--date must be a real date like 2026-12-10');
  if (!TIME.test(values.examTime)) problems.push('--time must look like 09:00');
  if (!TIME.test(values.sessionTime)) problems.push('--session-time must look like 18:00');
  if (!Number.isInteger(values.sessionMinutes) || values.sessionMinutes < 5 || values.sessionMinutes > 480) problems.push('--session-minutes must be a whole number from 5 to 480');
  if (!Number.isInteger(values.leadMinutes) || values.leadMinutes < 0 || values.leadMinutes > MAX_LEAD_MINUTES) problems.push(`--lead must be a whole number from 0 to ${MAX_LEAD_MINUTES}`);
  if (problems.length === 0 && isNew && instantFromZoned(values.examDate, values.examTime, tz).getTime() <= now.getTime()) {
    problems.push('that exam time has already passed');
  }
  if (problems.length > 0) throw new CliError('invalid_input', problems.join('; '));
}

async function writeNewAlarms(recorder: Recorder, exam: ExamRow, alarms: Array<Parameters<Recorder['createEvents']>[0][number]>): Promise<EventRow[]> {
  if (alarms.length === 0) return [];
  try {
    return await recorder.createEvents(alarms.map((alarm) => ({ ...alarm, exam_id: exam.id })));
  } catch (error) {
    // Leave nothing half-made: an exam with no alarms would sit in the list doing nothing.
    await recorder.updateExam(exam, { active: false }).catch(() => undefined);
    throw error;
  }
}

export const examsAdd = defineCommand({
  path: ['exams', 'add'],
  summary: 'Create an exam with its alarm and revision sessions, planned the way the app plans them.',
  options: EXAM_FLAGS,
  writes: true,
  needsLogin: true,
  examples: ['alarm-cal exams add --title "Maths final" --date 2026-12-10 --time 09:00 --difficulty hard --key exams/maths-final'],
  async run({ rt, args }) {
    const { store, tz, now } = await openWorld(rt);
    const base: ExamFormValues = {
      title: '',
      notes: '',
      examDate: '',
      examTime: DEFAULT_EXAM_TIME,
      difficulty: 2,
      sessionTime: DEFAULT_SESSION_TIME,
      sessionMinutes: DEFAULT_SESSION_MINUTES,
      leadMinutes: DEFAULT_EXAM_LEAD_MINUTES,
      showInCalendar: true,
    };
    const values = valuesFromFlags(base, args);
    validate(values, tz, now, true);
    const key = stringOption(args, 'key');
    if (key !== undefined) {
      assertKey(key);
      if ((await store.listExams()).some((exam) => exam.agent_key === key)) throw new CliError('conflict', `The key "${key}" is already used by an exam.`);
    }
    const plan = planExam(values, tz, now);
    const result = await journalled(rt, store, async (recorder): Promise<WriteOutcome<{ exam: ExamRow; alarms: EventRow[] }>> => {
      const exam = await recorder.createExam({ ...plan.exam, ...(key === undefined ? {} : { agent_key: key }) });
      const planned = [...(Date.parse(plan.examAlarm.start_at) > now.getTime() ? [plan.examAlarm] : []), ...plan.sessions.map((session) => session.input)];
      const alarms = await writeNewAlarms(recorder, exam, planned);
      return {
        value: { exam, alarms },
        changes: [`created exam "${exam.title}" on ${longLocal(exam.exam_at, tz)} with ${alarms.length} alarm(s) (${plan.sessions.length} revision session(s)${plan.skippedSessions > 0 ? `, ${plan.skippedSessions} already past and skipped` : ''})`],
      };
    });
    return {
      data: { timezone: tz, exam_id: result.value.exam.id, agent_key: key ?? null, alarms: result.value.alarms.length, sessions: plan.sessions.length, skipped_sessions: plan.skippedSessions, changes: result.changes, ...journalJson(result.entry) },
      text: `${result.changes.join('\n')}\nid ${result.value.exam.id}${undoHint(result.entry)}`,
    };
  },
});

export const examsUpdate = defineCommand({
  path: ['exams', 'update'],
  summary: 'Change an exam; its alarms are regenerated by diff (finished sessions stay, future ones move).',
  positionals: [{ name: 'ref', description: 'Exam id (or prefix) or agent key.', required: true }],
  options: EXAM_FLAGS,
  writes: true,
  needsLogin: true,
  async run({ rt, args }) {
    const ref = args.positionals[0];
    if (ref === undefined) throw new CliError('usage', 'Give an exam id or agent key.');
    const { store, tz, now } = await openWorld(rt);
    const [exams, events] = await Promise.all([store.listExams(), store.listEvents()]);
    const exam = findExamRef(exams, ref);
    if (!exam.active) throw new CliError('invalid_input', 'That exam was removed.', 'Create a new one with `alarm-cal exams add`.');
    const key = stringOption(args, 'key');
    if (key !== undefined) {
      assertKey(key);
      if (exams.some((other) => other.agent_key === key && other.id !== exam.id)) throw new CliError('conflict', `The key "${key}" is already used by another exam.`);
    }
    const values = valuesFromFlags(examToFormValues(exam, events, tz), args);
    validate(values, tz, now, false);
    const plan = planExam(values, tz, now);
    const result = await journalled(rt, store, async (recorder) => {
      const examPatch = { ...plan.exam, ...(key === undefined ? {} : { agent_key: key }) };
      const updated = await recorder.updateExam(exam, examPatch);
      const changes = diffExamAlarms(exam.id, plan, events, now);
      const byId = new Map(events.map((event) => [event.id, event]));
      if (changes.insert.length > 0) await recorder.createEvents(changes.insert);
      for (const change of changes.update) {
        const row = byId.get(change.id);
        if (row !== undefined) await recorder.updateEvent(row, change.input);
      }
      for (const id of changes.deactivate) {
        const row = byId.get(id);
        if (row !== undefined) await recorder.updateEvent(row, { active: false });
      }
      return {
        value: updated,
        changes: [`updated exam "${updated.title}" on ${longLocal(updated.exam_at, tz)}: ${changes.insert.length} alarm(s) added, ${changes.update.length} updated, ${changes.deactivate.length} switched off`],
      };
    });
    return {
      data: { timezone: tz, exam_id: exam.id, changes: result.changes, ...journalJson(result.entry) },
      text: `${result.changes.join('\n')}${undoHint(result.entry)}`,
    };
  },
});

export const examsRemove = defineCommand({
  path: ['exams', 'remove'],
  summary: 'Remove an exam: switches off all its alarms, then the exam (history stays).',
  positionals: [{ name: 'ref', description: 'Exam id (or prefix) or agent key.', required: true }],
  writes: true,
  needsLogin: true,
  async run({ rt, args }) {
    const ref = args.positionals[0];
    if (ref === undefined) throw new CliError('usage', 'Give an exam id or agent key.');
    const { store, tz } = await openWorld(rt);
    const [exams, events] = await Promise.all([store.listExams(), store.listEvents()]);
    const exam = findExamRef(exams, ref);
    const alarms = events.filter((event) => event.exam_id === exam.id && event.active);
    const result = await journalled(rt, store, async (recorder) => {
      // Alarms first, so nothing keeps ringing if the last step fails.
      for (const alarm of alarms) await recorder.updateEvent(alarm, { active: false });
      if (exam.active) await recorder.updateExam(exam, { active: false });
      return { value: alarms.length, changes: [`removed exam "${exam.title}" and switched off ${alarms.length} alarm(s)`] };
    });
    return { data: { timezone: tz, exam_id: exam.id, alarms_switched_off: alarms.length, changes: result.changes, ...journalJson(result.entry) }, text: `${result.changes.join('\n')}${undoHint(result.entry)}` };
  },
});

const timeField = z.string().regex(TIME, 'must be a 24-hour time like "09:00"');
export const MAX_TIMETABLE_EXAMS = 40;
/** Far more than a real timetable needs. */
const MAX_TIMETABLE_BYTES = 262_144;

export const timetableSchema = z.strictObject({
  exams: z
    .array(
      z.strictObject({
        title: z.string().trim().min(1).max(100).describe('Exam name.'),
        date: dateString.describe('Exam day, yyyy-MM-dd.'),
        time: timeField.optional().describe(`Start time, 24-hour HH:mm. Default ${DEFAULT_EXAM_TIME}.`),
        difficulty: z.enum(['easy', 'normal', 'hard']).optional().describe('Hard exams get one more, earlier, revision session. Default normal.'),
        notes: z.string().max(2000).optional().describe('Room, topics, what to bring.'),
        key: z.string().optional().describe('A stable name to find this exam again, like exams/algebra.'),
      })
    )
    .min(1)
    .max(MAX_TIMETABLE_EXAMS),
  examMode: z.boolean().optional().describe('Put Exam mode on from the lead-in through the last exam. Default true.'),
  leadInDays: z
    .number()
    .int()
    .min(0)
    .max(MAX_TIMETABLE_LEAD_DAYS)
    .optional()
    .describe(`Days before the first exam that Exam mode begins. Default ${DEFAULT_TIMETABLE_LEAD_DAYS}.`),
  sessionTime: timeField.optional().describe(`When revision sessions ring. Default ${DEFAULT_SESSION_TIME}.`),
  sessionMinutes: z.number().int().min(5).max(480).optional().describe(`Length of a revision session. Default ${DEFAULT_SESSION_MINUTES}.`),
  examAlarmLead: z.number().int().min(0).max(MAX_LEAD_MINUTES).optional().describe(`Minutes before each exam that its own alarm rings. Default ${DEFAULT_EXAM_LEAD_MINUTES}.`),
});
export type TimetableInput = z.infer<typeof timetableSchema>;

const TIMETABLE_DIFFICULTY: Record<'easy' | 'normal' | 'hard', ExamDifficulty> = { easy: 1, normal: 2, hard: 3 };

/**
 * A whole exam calendar: every exam with its alarm and revision sessions, and Exam mode over all of it. An exam with the
 * same name on the same day is left alone, so sending a corrected timetable again adds only what is new.
 */
export async function addTimetable(rt: Runtime, input: TimetableInput, apply: boolean): Promise<CommandOutput> {
  const { store, settings, tz, now } = await openWorld(rt);
  const [exams, events, activations] = await Promise.all([store.listExams(), store.listEvents(), store.listActivations()]);
  const values = input.exams.map(
    (exam): ExamFormValues => ({
      title: exam.title,
      notes: exam.notes ?? '',
      examDate: exam.date,
      examTime: exam.time ?? DEFAULT_EXAM_TIME,
      difficulty: TIMETABLE_DIFFICULTY[exam.difficulty ?? 'normal'],
      sessionTime: input.sessionTime ?? DEFAULT_SESSION_TIME,
      sessionMinutes: input.sessionMinutes ?? DEFAULT_SESSION_MINUTES,
      leadMinutes: input.examAlarmLead ?? DEFAULT_EXAM_LEAD_MINUTES,
      showInCalendar: true,
    })
  );
  const problems: string[] = [];
  const keys = new Set(exams.flatMap((exam) => (exam.agent_key == null ? [] : [exam.agent_key])));
  const sameExam = (title: string, date: string): string => `${date} ${title.trim().toLowerCase()}`;
  const known = new Set(exams.filter((exam) => exam.active).map((exam) => sameExam(exam.title, zonedDate(new Date(exam.exam_at), tz))));
  const fresh: Array<{ values: ExamFormValues; key: string | undefined }> = [];
  const existing: string[] = [];
  for (const [index, exam] of values.entries()) {
    const id = sameExam(exam.title, exam.examDate);
    if (known.has(id)) {
      existing.push(exam.title);
      continue;
    }
    known.add(id);
    const key = input.exams[index]?.key;
    try {
      validate(exam, tz, now, true);
      if (key !== undefined) assertKey(key);
      if (key !== undefined && keys.has(key)) problems.push(`${exam.title}: the key "${key}" is already used by an exam`);
      if (key !== undefined) keys.add(key);
    } catch (error) {
      problems.push(`${exam.title}: ${error instanceof Error ? error.message : String(error)}`);
    }
    fresh.push({ values: exam, key });
  }
  if (problems.length > 0) throw new CliError('invalid_input', problems.join('; '), undefined, { problems });

  const leadDays = input.leadInDays ?? DEFAULT_TIMETABLE_LEAD_DAYS;
  const taken = events
    .filter((event) => event.active && event.exam_role === 'session')
    .map((event) => ({ start: event.start_at, end: new Date(Date.parse(event.start_at) + event.duration_min * 60_000).toISOString() }));
  const timetable = fresh.length === 0 ? null : planTimetable(fresh.map((exam) => exam.values), leadDays, taken, tz, now);

  // Exam mode covers every exam of the timetable, those that were already there included.
  const days = values.map((exam) => exam.examDate).sort();
  const today = zonedDate(now, tz);
  const leadStart = addDays(days[0] as string, -leadDays);
  const range = { from: leadStart < today ? today : leadStart, to: days[days.length - 1] as string };
  const startsAt = startOfZonedDay(range.from, tz).toISOString();
  const endsAt = startOfZonedDay(addDays(range.to, 1), tz).toISOString();
  const wantsMode = input.examMode !== false && range.to >= range.from;
  const examMode = wantsMode ? await resolveMode(store, 'exam') : null;
  const covered =
    examMode !== null &&
    activations.some(
      (row) =>
        row.mode_id === examMode.id && row.source === 'range' && Date.parse(row.starts_at) <= Date.parse(startsAt) && row.ends_at !== null && Date.parse(row.ends_at) >= Date.parse(endsAt)
    );
  const addsRange = examMode !== null && !covered;
  // Each exam also switches the mode on by itself, some days before. When that is earlier than the lead-in asked for,
  // it would win, so the setting comes down to it.
  const autoDays = settings.exam_mode_days_before ?? DEFAULT_EXAM_MODE_DAYS_BEFORE;
  const lowersLead = examMode !== null && leadDays > 0 && autoDays > leadDays;

  const lines = (timetable?.exams ?? []).map(
    (plan) =>
      `exam "${plan.exam.title}" ${longLocal(plan.exam.exam_at, tz)}, revision ${plan.sessions.length === 0 ? 'none (too close)' : plan.sessions.map((session) => viewInstant(session.input.start_at, tz).local).join(', ')}`
  );
  if (addsRange) lines.push(`Exam mode from ${range.from} through ${range.to}`);
  if (lowersLead) lines.push(`setting exam_mode_days_before: ${autoDays} -> ${leadDays}, or Exam mode would begin earlier than asked`);
  const warnings = [
    ...(existing.length > 0 ? [`Already in the calendar, left as they are: ${existing.join(', ')}`] : []),
    ...((timetable?.movedSessions ?? 0) > 0 ? [`${timetable?.movedSessions} revision session(s) moved later, because another one is at that time.`] : []),
    ...(examMode !== null && !examMode.active ? ['Exam mode is switched off in the app, so it will have no effect until it is switched on there.'] : []),
  ];
  const data = {
    timezone: tz,
    exams: (timetable?.exams ?? []).map((plan) => ({
      title: plan.exam.title,
      exam_at: viewInstant(plan.exam.exam_at, tz),
      alarm_at: viewInstant(plan.examAlarm.start_at, tz),
      sessions: plan.sessions.map((session) => viewInstant(session.input.start_at, tz)),
    })),
    exam_mode: examMode === null ? null : range,
    warnings,
  };
  const tail = warnings.map((warning) => `\nwarning: ${warning}`).join('');
  if (lines.length === 0) return { data: { applied: apply, ...data, changes: [], ...journalJson(null) }, text: `Nothing to do: it is all in the calendar already.${tail}` };
  if (!apply) return { data: { applied: false, ...data }, text: `Exam calendar (nothing written yet; add --apply to do it)\n${lines.join('\n')}${tail}` };

  const result = await journalled(rt, store, async (recorder) => {
    for (const [index, plan] of (timetable?.exams ?? []).entries()) {
      const key = fresh[index]?.key;
      const exam = await recorder.createExam({ ...plan.exam, ...(key === undefined ? {} : { agent_key: key }) });
      const alarms = [...(Date.parse(plan.examAlarm.start_at) > now.getTime() ? [plan.examAlarm] : []), ...plan.sessions.map((session) => session.input)];
      await writeNewAlarms(recorder, exam, alarms);
    }
    if (addsRange && examMode !== null) await recorder.addRange(examMode.id, startsAt, endsAt);
    if (lowersLead) await recorder.updateSettings(settings, { exam_mode_days_before: leadDays });
    return { value: null, changes: lines };
  });
  return { data: { applied: true, ...data, changes: result.changes, ...journalJson(result.entry) }, text: `${result.changes.join('\n')}${tail}${undoHint(result.entry)}` };
}

export const examsTimetable = defineCommand({
  path: ['exams', 'timetable'],
  summary: 'A whole exam calendar in one go: exams, revision sessions, and Exam mode from the lead-in through the last exam. Shows it; --apply writes it.',
  positionals: [{ name: 'file', description: 'Path to a JSON file, or - for standard input. See `alarm-cal schema timetable`.', required: true }],
  options: [{ name: 'apply', type: 'boolean', description: 'Write it. Without this nothing changes.' }],
  writes: true,
  needsLogin: true,
  examples: ['alarm-cal exams timetable exams.json', 'alarm-cal exams timetable exams.json --apply'],
  async run({ rt, args }) {
    const file = args.positionals[0] as string;
    const text = file === '-' ? await rt.readStdin(MAX_TIMETABLE_BYTES) : rt.readTextFile(file, MAX_TIMETABLE_BYTES);
    let raw: unknown;
    try {
      raw = JSON.parse(text.replace(/^\uFEFF/, '')) as unknown;
    } catch {
      throw new CliError('invalid_input', 'The timetable is not valid JSON.', 'See `alarm-cal schema timetable`.');
    }
    const parsed = timetableSchema.safeParse(raw);
    if (!parsed.success) {
      const problems = parsed.error.issues.map((issue) => `${issue.path.map(String).join('.') || 'timetable'}: ${issue.message}`);
      throw new CliError('invalid_input', problems.join('; '), 'See `alarm-cal schema timetable`.', { problems });
    }
    return addTimetable(rt, parsed.data, booleanOption(args, 'apply') === true);
  },
});
