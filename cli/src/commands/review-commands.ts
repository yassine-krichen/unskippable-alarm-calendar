import {
  addDays,
  habitSuggestions,
  isRealDate,
  missReasonLabel,
  reviewEntries,
  startOfZonedDay,
  statsStartOf,
  timeByGoal,
  weekReview,
  weekStartOf,
  whyText,
  zonedDate,
  type ReviewData,
  type Suggestion,
} from '@alarm-calendar/core';

import { stringOption } from '../args';
import { CliError } from '../errors';
import { plural, renderTable } from '../output/render';
import { shortLocal, viewInstant } from '../output/time-format';

import { defineCommand } from './command';
import { loadModeConfig } from './read-commands';
import { openWorld } from './support';

function suggestionText(suggestion: Suggestion): string {
  const what =
    suggestion.kind === 'move' ? `move it from ${suggestion.from} to ${suggestion.to}` : suggestion.kind === 'shrink' ? `shorten it from ${suggestion.fromMinutes} to ${suggestion.toMinutes} minutes` : 'drop it';
  return `${what} (done ${suggestion.done} of ${suggestion.done + suggestion.missed} in three weeks${suggestion.why === '' ? '' : `, missed ${suggestion.why}`})`;
}

export const reviewWeek = defineCommand({
  path: ['review', 'week'],
  summary: 'One week in full: what was done, partly done and missed and why, where the time went by goal, and habits that keep failing.',
  options: [{ name: 'week', type: 'string', value: 'yyyy-MM-dd', description: 'Any day of the week to look at. Default the week it is.' }],
  writes: false,
  needsLogin: true,
  examples: ['alarm-cal review week --json', 'alarm-cal review week --week 2027-01-11 --json'],
  async run({ rt, args }) {
    const { store, settings, tz, now } = await openWorld(rt);
    const today = zonedDate(now, tz);
    const day = stringOption(args, 'week') ?? today;
    if (!isRealDate(day)) throw new CliError('invalid_input', `--week "${day}" is not a date like 2027-01-11.`);
    if (day > today) throw new CliError('invalid_input', 'That week has not happened yet.');
    const start = weekStartOf(day, settings.week_starts_on);
    // The week before is compared with, and suggestions look at the last three weeks.
    const since = startOfZonedDay(addDays(start < addDays(today, -22) ? start : addDays(today, -22), -8), tz).toISOString();
    const [events, modes, cheatDays, completions, misses, goals, tasks] = await Promise.all([
      store.listEvents(),
      loadModeConfig(store),
      store.listCheatDays(),
      store.listCompletions(since),
      store.listMisses(since),
      store.listGoals(),
      store.listTasks(),
    ]);
    const data: ReviewData = { events, completions: completions.rows, misses, cheatDays, modes, settings: { ...settings, stats_start: statsStartOf(settings) } };
    const review = weekReview(data, tasks, start, now);
    const weekStartMs = startOfZonedDay(start, tz).getTime();
    const shownGoals = goals.filter((goal) => goal.active && (goal.done_at === null || Date.parse(goal.done_at) >= weekStartMs));
    const time = timeByGoal(shownGoals, events, reviewEntries(data, start, review.to, now), review.tasksDone);
    const current = start === weekStartOf(today, settings.week_starts_on);
    const suggestions = current ? habitSuggestions(data, now) : [];
    const titleOfGoal = new Map(shownGoals.map((goal) => [goal.id, goal.title]));

    const json = {
      timezone: tz,
      from: review.from,
      to: review.to,
      in_progress: current,
      percent_done: review.rate,
      percent_done_week_before: review.previousRate,
      totals: { ...review.total, no_answer: review.unanswered },
      days: review.days,
      habits: review.habits.map(({ title, done, partial, missed, left_out, reasons }) => ({
        title,
        done,
        partial,
        missed,
        left_out,
        reasons: Object.fromEntries(reasons.map((reason) => [missReasonLabel(reason.id), reason.count])),
      })),
      reasons: Object.fromEntries(review.reasons.map((reason) => [missReasonLabel(reason.id), reason.count])),
      not_done: review.notDone.map((entry) => ({ title: entry.title, at: viewInstant(entry.at.toISOString(), tz), outcome: entry.outcome, percent: entry.percent, why: whyText(entry) || null })),
      time_by_goal: time.goals.map((row) => ({ goal: titleOfGoal.get(row.goalId), minutes: row.minutes, habits_done: row.habitsDone, todos_done: row.tasksDone })),
      minutes_not_linked_to_a_goal: time.unlinkedMinutes,
      todos_done: review.tasksDone.map((task) => task.title),
      todos_late_now: current ? review.tasksLate.map((task) => task.title) : [],
      suggestions: suggestions.map((suggestion) => ({ alarm_id: suggestion.eventId, title: suggestion.title, suggestion: suggestionText(suggestion) })),
      warnings: completions.complete ? [] : ['The history was too long to read in full, so some of it may read as missed.'],
    };
    const text = [
      `Week ${review.from} to ${review.to}${current ? ' (not over yet)' : ''}: ${review.rate === null ? 'nothing counted' : `${review.rate}% done`}${review.previousRate === null ? '' : `, ${review.previousRate}% the week before`}`,
      `${review.total.done} done, ${review.total.partial} partly, ${review.total.missed} missed (${review.unanswered} without an answer), ${review.total.left_out} left out`,
      json.habits.length === 0 ? '' : renderTable(['habit', 'done', 'partly', 'missed', 'mostly because'], review.habits.map((habit) => [habit.title, String(habit.done), String(habit.partial), String(habit.missed), habit.reasons[0] === undefined ? '' : missReasonLabel(habit.reasons[0].id)])),
      review.notDone.length === 0 ? '' : `Not done:\n${review.notDone.map((entry) => `  ${shortLocal(entry.at.toISOString(), tz)}  ${entry.title}${entry.percent === null ? '' : ` ${entry.percent}%`}${whyText(entry) === '' ? '' : `: ${whyText(entry)}`}`).join('\n')}`,
      time.goals.length === 0 ? '' : `Time by goal: ${json.time_by_goal.map((row) => `${row.goal} ${row.minutes} min`).join(', ')}; ${time.unlinkedMinutes} min not linked`,
      review.tasksDone.length === 0 ? '' : `${plural(review.tasksDone.length, 'to-do')} ticked off: ${json.todos_done.join(', ')}`,
      ...suggestions.map((suggestion) => `Suggestion for ${suggestion.title}: ${suggestionText(suggestion)}`),
      ...json.warnings.map((warning) => `warning: ${warning}`),
    ]
      .filter((line) => line !== '')
      .join('\n');
    return { data: json, text };
  },
});
