import { missReasonLabel, weekStartOf, whyText, type HabitWeek, type OutcomeCounts, type Settings, type WeekReview } from '@alarm-calendar/core';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';

import { EmptyState } from '@/components/art/illustration';
import { ProgressRing } from '@/components/art/ring';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/features/app-shell/page-header';
import { GoalTimeBars, NeglectedGoals } from '@/features/goals/goal-time';
import { SuggestionCards } from '@/features/review/suggestion-cards';
import { useSettingsStore } from '@/features/settings/settings-store';
import { useNow } from '@/hooks/use-now';
import { addDays, formatDay, formatTimeInZone, weekdayOfDate, weekdayShortName, zonedDate } from '@/lib/zoned-time';

import { useWeek, type Week } from './use-week';

const LIST_LIMIT = 8;

export function WeekPage() {
  const settings = useSettingsStore((state) => state.settings);
  return settings === null ? null : <WeekScreen settings={settings} />;
}

/** The weekly review: what was done, what was not and why, and where the time went. */
function WeekScreen({ settings }: { settings: Settings }) {
  const today = zonedDate(useNow(), settings.timezone);
  const thisWeek = weekStartOf(today, settings.week_starts_on);
  const [start, setStart] = useState(thisWeek);
  const week = useWeek(start);
  const label = start === thisWeek ? 'This week' : start === addDays(thisWeek, -7) ? 'Last week' : `Week of ${formatDay(start)}`;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col">
      <PageHeader title="Weekly review" />
      <div className="flex flex-col gap-6 px-4 py-4 pb-12 md:px-6 md:py-6">
        <div className="flex items-center gap-1">
          <Button type="button" variant="outline" size="icon" aria-label="The week before" onClick={() => setStart(addDays(start, -7))}>
            <ChevronLeftIcon />
          </Button>
          <div className="flex min-w-0 flex-1 flex-col items-center md:flex-none md:px-6" aria-live="polite">
            <h2 className="font-medium">{label}</h2>
            <p className="text-xs text-muted-foreground tabular-nums">
              {formatDay(start)} to {formatDay(addDays(start, 6))}
            </p>
          </div>
          <Button type="button" variant="outline" size="icon" aria-label="The week after" disabled={start >= thisWeek} onClick={() => setStart(addDays(start, 7))}>
            <ChevronRightIcon />
          </Button>
        </div>
        {week === null ? (
          <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading">
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-56 w-full" />
          </div>
        ) : week === 'error' ? (
          <p role="alert" className="text-sm text-destructive">
            Couldn't load that week. Check your connection and try again.
          </p>
        ) : (
          <WeekBody week={week} tz={settings.timezone} current={start === thisWeek} />
        )}
      </div>
    </div>
  );
}

function WeekBody({ week, tz, current }: { week: Week; tz: string; current: boolean }) {
  const { review, time, goals } = week;
  const nothing = review.rate === null && review.tasksDone.length === 0;
  if (nothing) return <EmptyState art="week" title="A quiet week">Nothing rang and nothing was ticked off.</EmptyState>;
  return (
    <div className="grid gap-8 md:grid-cols-2 md:gap-x-12">
      <Overview review={review} />
      <DayBars review={review} />
      {current ? <SuggestionCards className="md:col-span-2" /> : null}
      <Section title="Where the time went">
        <GoalTimeBars time={time} goals={goals} />
        <NeglectedGoals time={time} goals={goals} />
        {goals.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <Link to="/goals" className="font-medium text-foreground underline underline-offset-4">
              Set a goal
            </Link>{' '}
            to see how much of your week goes towards it.
          </p>
        ) : null}
      </Section>
      <Section title="Why things didn't happen">
        <Reasons review={review} />
      </Section>
      <Section title="By habit">
        <HabitTable habits={review.habits} />
      </Section>
      <Section title="Not done, or not all of it">
        <NotDone review={review} tz={tz} />
      </Section>
      {review.tasksDone.length + (current ? review.tasksLate.length : 0) > 0 ? (
        <Section title="To-dos">
          <p className="text-sm">
            {review.tasksDone.length === 1 ? '1 ticked off' : `${review.tasksDone.length} ticked off`}
            {current && review.tasksLate.length > 0 ? (
              <span className="text-destructive">, {review.tasksLate.length === 1 ? '1 is late' : `${review.tasksLate.length} are late`}</span>
            ) : null}
            .
          </p>
          <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
            {review.tasksDone.slice(0, LIST_LIMIT).map((task) => (
              <li key={task.id} className="truncate">
                {task.title}
              </li>
            ))}
            {review.tasksDone.length > LIST_LIMIT ? <li>and {review.tasksDone.length - LIST_LIMIT} more</li> : null}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-3">
      <h3 className="font-medium">{title}</h3>
      {children}
    </section>
  );
}

function compareText(rate: number, previous: number | null): string {
  if (previous === null) return 'Nothing to compare with the week before.';
  const change = rate - previous;
  if (change === 0) return 'The same as the week before.';
  return `${Math.abs(change)} points ${change > 0 ? 'better' : 'lower'} than the week before (${previous}%).`;
}

function Overview({ review }: { review: WeekReview }) {
  const { total, rate } = review;
  return (
    <section aria-label="Overall" className="flex flex-col gap-3">
      {rate === null ? null : (
        <div className="flex items-center gap-5">
          <ProgressRing share={rate / 100} label="Done this week" className="size-28" barClassName="stroke-brand">
            <span className="text-3xl font-semibold tracking-tight tabular-nums">{rate}%</span>
          </ProgressRing>
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">{compareText(rate, review.previousRate)}</p>
        </div>
      )}
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <Count label="done" value={total.done} />
        <Count label="partly" value={total.partial} />
        <Count label="missed" value={total.missed} />
        {total.left_out > 0 ? <Count label="left out" value={total.left_out} /> : null}
      </dl>
      {review.unanswered > 0 ? (
        <p className="text-sm text-muted-foreground">
          {review.unanswered === 1 ? '1 of them has' : `${review.unanswered} of them have`} no answer yet.{' '}
          <Link to="/review" className="font-medium text-foreground underline underline-offset-4">
            Put them right
          </Link>
        </p>
      ) : null}
    </section>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="order-2 text-muted-foreground">{label}</dt>
      <dd className="order-1 text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

/** Done, partly and missed of each day, stacked; the words are in the label of each bar. */
function DayBars({ review }: { review: WeekReview }) {
  const totalOf = (counts: OutcomeCounts): number => counts.done + counts.partial + counts.missed;
  const most = Math.max(1, ...review.days.map(totalOf));
  return (
    <section aria-label="Day by day" className="flex flex-col gap-2">
      <ul className="grid h-40 grid-cols-7 gap-2">
        {review.days.map((day) => (
          <li key={day.day} className="flex min-w-0 flex-col items-center gap-1.5" aria-label={`${formatDay(day.day)}: ${day.done} done, ${day.partial} partly, ${day.missed} missed`}>
            <span className="flex w-full flex-1 flex-col-reverse items-center justify-start gap-0.5" aria-hidden="true">
              <Bar size={day.done / most} className="bg-primary" />
              <Bar size={day.partial / most} className="bg-primary/45" />
              <Bar size={day.missed / most} className="border border-dashed border-muted-foreground/70" />
            </span>
            <span className="text-xs text-muted-foreground" aria-hidden="true">
              {weekdayShortName(weekdayOfDate(day.day))}
            </span>
          </li>
        ))}
      </ul>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-hidden="true">
        <Key className="bg-primary">Done</Key>
        <Key className="bg-primary/45">Partly</Key>
        <Key className="border border-dashed border-muted-foreground/70">Missed</Key>
      </p>
    </section>
  );
}

function Bar({ size, className }: { size: number; className: string }) {
  if (size === 0) return null;
  return <span className={`grow-y w-full max-w-8 rounded-sm ${className}`} style={{ height: `${size * 100}%`, minHeight: 3 }} />;
}

function Key({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`size-2.5 rounded-sm ${className}`} />
      {children}
    </span>
  );
}

function Reasons({ review }: { review: WeekReview }) {
  if (review.total.missed === 0) return <p className="text-sm text-muted-foreground">Nothing was missed.</p>;
  if (review.reasons.length === 0) return <p className="text-sm text-muted-foreground">No reasons given this week.</p>;
  const most = review.reasons[0]?.count ?? 1;
  return (
    <ul className="flex flex-col gap-2.5">
      {review.reasons.map((reason) => (
        <li key={reason.id} className="grid grid-cols-[8.5rem_1fr_1.5rem] items-center gap-3 text-sm">
          <span className="truncate">{missReasonLabel(reason.id)}</span>
          <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <span className="grow-x block h-full rounded-full bg-primary" style={{ width: `${(reason.count / most) * 100}%` }} />
          </span>
          <span className="text-right text-muted-foreground tabular-nums">{reason.count}</span>
        </li>
      ))}
    </ul>
  );
}

function HabitTable({ habits }: { habits: readonly HabitWeek[] }) {
  if (habits.length === 0) return <p className="text-sm text-muted-foreground">No repeating alarm rang.</p>;
  return (
    <ul className="flex flex-col divide-y text-sm">
      {habits.map((habit) => {
        const reason = habit.reasons[0];
        const counted = habit.done + habit.partial + habit.missed;
        return (
          <li key={habit.eventId} className="flex items-center gap-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate">{habit.title}</span>
              {reason === undefined ? null : <span className="block truncate text-xs text-muted-foreground">mostly {missReasonLabel(reason.id).toLowerCase()}</span>}
            </span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {counted === 0 ? 'left out' : `${habit.done + habit.partial} of ${counted}${habit.partial > 0 ? `, ${habit.partial} partly` : ''}`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function NotDone({ review, tz }: { review: WeekReview; tz: string }) {
  const [all, setAll] = useState(false);
  if (review.notDone.length === 0) return <p className="text-sm text-muted-foreground">Everything that rang was done.</p>;
  const shown = all ? review.notDone : review.notDone.slice(-LIST_LIMIT);
  return (
    <>
      <ul className="flex flex-col divide-y text-sm">
        {[...shown].reverse().map((entry) => (
          <li key={`${entry.eventId}-${entry.recordAt}`} className="flex items-baseline gap-3 py-2">
            <span className="min-w-0 flex-1 truncate">{entry.title}</span>
            <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground tabular-nums">
              {entry.outcome === 'partial' ? `${entry.percent}% ` : ''}
              {whyText(entry)}
            </span>
            <span className="w-24 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
              {weekdayShortName(weekdayOfDate(zonedDate(entry.at, tz)))} {formatTimeInZone(entry.at, tz)}
            </span>
          </li>
        ))}
      </ul>
      {review.notDone.length > LIST_LIMIT ? (
        <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => setAll((shownAll) => !shownAll)}>
          {all ? 'Show fewer' : `Show all ${review.notDone.length}`}
        </Button>
      ) : null}
    </>
  );
}
