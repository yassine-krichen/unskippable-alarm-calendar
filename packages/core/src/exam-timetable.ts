import { planExam, type ExamFormValues, type ExamPlan } from './exam-plan';
import { addDays, instantFromZoned, zonedDate } from './wall-time';

/**
 * A whole exam calendar in one go: every exam with its revision sessions, and the days Exam mode covers. Pure, so the
 * command line and the MCP server preview exactly what applying writes.
 */

/** Exam mode begins this many days before the first exam unless the person says otherwise. */
export const DEFAULT_TIMETABLE_LEAD_DAYS = 7;
export const MAX_TIMETABLE_LEAD_DAYS = 60;

const MS_PER_MINUTE = 60_000;
/** Between two revision sessions that would have rung together. */
const SESSION_BREAK_MINUTES = 10;
/** A session is not pushed past this: two at once is better than one at midnight. */
const LATEST_SESSION_END = '23:00';

export interface TakenTime {
  /** ISO instants. */
  start: string;
  end: string;
}

export interface Timetable {
  /** In the order given. */
  exams: ExamPlan[];
  /** Whole days, both included ('yyyy-MM-dd'). */
  modeRange: { from: string; to: string };
  /** Sessions rung later than asked because another one is at that time. */
  movedSessions: number;
}

/**
 * Plans every exam as the exam form does. Sessions of different exams often land on the same evening at the same time, so
 * they are put one after another; the one whose exam is nearest keeps its time.
 */
export function planTimetable(
  exams: readonly ExamFormValues[],
  leadDays: number,
  taken: readonly TakenTime[],
  tz: string,
  now: Date
): Timetable {
  if (exams.length === 0) throw new RangeError('A timetable needs at least one exam.');
  const plans = exams.map((exam) => planExam(exam, tz, now));
  const busy = taken.map((slot) => ({ start: Date.parse(slot.start), end: Date.parse(slot.end) }));
  let movedSessions = 0;

  const sessions = plans
    .flatMap((plan) => plan.sessions.map((session) => ({ session, examAt: Date.parse(plan.exam.exam_at) })))
    .sort((a, b) => Date.parse(a.session.input.start_at) - Date.parse(b.session.input.start_at) || a.examAt - b.examAt);
  for (const { session } of sessions) {
    const wanted = Date.parse(session.input.start_at);
    const length = session.input.duration_min * MS_PER_MINUTE;
    const latest = instantFromZoned(zonedDate(new Date(wanted), tz), LATEST_SESSION_END, tz).getTime();
    let start = wanted;
    for (;;) {
      const clash = busy.find((slot) => slot.start < start + length && slot.end > start);
      if (clash === undefined) break;
      start = clash.end + SESSION_BREAK_MINUTES * MS_PER_MINUTE;
    }
    if (start !== wanted && start + length <= latest) {
      session.input = { ...session.input, start_at: new Date(start).toISOString() };
      movedSessions += 1;
    } else {
      start = wanted;
    }
    busy.push({ start, end: start + length });
  }

  const days = plans.map((plan) => zonedDate(new Date(plan.exam.exam_at), tz)).sort();
  const first = days[0] as string;
  const last = days[days.length - 1] as string;
  const today = zonedDate(now, tz);
  const from = addDays(first, -leadDays);
  return { exams: plans, modeRange: { from: from < today ? today : from, to: last }, movedSessions };
}
