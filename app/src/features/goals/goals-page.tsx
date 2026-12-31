import { FEW_GOALS, daysLeft, goalAmount, goalPace, goalProgress, weekStartOf, type GoalPace, type GoalRow, type Settings } from '@alarm-calendar/core';
import { ChevronDownIcon, MinusIcon, PencilIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/features/app-shell/page-header';
import { useEventsStore } from '@/features/events/events-store';
import { useWeek } from '@/features/review/use-week';
import { useSettingsStore } from '@/features/settings/settings-store';
import { useTasksStore } from '@/features/tasks/tasks-store';
import { useNow } from '@/hooks/use-now';
import { formatMinutesLong } from '@/lib/format-minutes';
import { hapticSelection, hapticSuccess } from '@/lib/haptics';
import { formatDay, zonedDate } from '@/lib/zoned-time';

import { GoalSheet, type GoalSheetTarget } from './goal-sheet';
import { GoalTimeBars, NeglectedGoals } from './goal-time';
import { loadGoals, setGoalValue, useGoalsStore } from './goals-store';

const PACE: Record<GoalPace, string | null> = { done: 'Reached', late: 'Past its day', behind: 'Falling behind', on_track: null };

export function GoalsPage() {
  const settings = useSettingsStore((state) => state.settings);
  return settings === null ? null : <GoalsScreen settings={settings} />;
}

/** A few goals, how far each one is, and what this week gave them. */
function GoalsScreen({ settings }: { settings: Settings }) {
  const { rows, status } = useGoalsStore();
  const [target, setTarget] = useState<GoalSheetTarget>(null);
  const [showDone, setShowDone] = useState(false);
  const today = zonedDate(useNow(), settings.timezone);
  const week = useWeek(weekStartOf(today, settings.week_starts_on));
  const byDeadline = [...rows].sort((a, b) => a.deadline.localeCompare(b.deadline));
  const open = byDeadline.filter((goal) => goal.done_at === null);
  const reached = byDeadline.filter((goal) => goal.done_at !== null).reverse();
  const minutes = new Map(week === null || week === 'error' ? [] : week.time.goals.map((row) => [row.goalId, row.minutes]));

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col">
      <PageHeader title="Goals">
        {status === 'ready' && rows.length > 0 ? (
          <Button size="sm" onClick={() => setTarget('new')}>
            <PlusIcon data-icon="inline-start" />
            New goal
          </Button>
        ) : null}
      </PageHeader>
      <div className="flex flex-1 flex-col px-4 py-4 pb-12 md:px-6 md:py-6">
        {status === 'unavailable' ? (
          <Alert>
            <AlertTitle>One step left</AlertTitle>
            <AlertDescription>Goals need a database update that has not been applied yet. Everything else works as before.</AlertDescription>
          </Alert>
        ) : status === 'error' ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't load your goals</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-2">
              Check your connection and try again.
              <Button variant="outline" size="sm" onClick={() => void loadGoals()}>
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        ) : status !== 'ready' ? (
          <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading">
            <Skeleton className="h-36 w-full" />
            <Skeleton className="h-36 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <NoGoals onCreate={() => setTarget('new')} />
        ) : (
          <div className="grid gap-8 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:gap-12">
            <div className="flex min-w-0 flex-col gap-3">
              {open.length === 0 ? <p className="text-sm text-muted-foreground">Every goal is reached. What is next?</p> : null}
              {open.map((goal) => (
                <GoalCard key={goal.id} goal={goal} today={today} tz={settings.timezone} minutes={minutes.get(goal.id) ?? null} onEdit={() => setTarget(goal)} />
              ))}
              {open.length > FEW_GOALS ? <p className="text-sm text-muted-foreground">{open.length} at once is a lot. Fewer goals get more of your time each.</p> : null}
              {reached.length > 0 ? (
                <section aria-label="Reached" className="flex flex-col gap-3">
                  <button
                    type="button"
                    aria-expanded={showDone}
                    onClick={() => setShowDone((shown) => !shown)}
                    className="flex min-h-11 items-center gap-1 self-start rounded-lg text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    Reached ({reached.length})
                    <ChevronDownIcon aria-hidden="true" className={`size-4 transition-transform ${showDone ? 'rotate-180' : ''}`} />
                  </button>
                  {showDone
                    ? reached.map((goal) => <GoalCard key={goal.id} goal={goal} today={today} tz={settings.timezone} minutes={null} onEdit={() => setTarget(goal)} />)
                    : null}
                </section>
              ) : null}
            </div>
            <section aria-label="This week" className="flex min-w-0 flex-col gap-4">
              <h2 className="font-medium">Where this week went</h2>
              {week === null || week === 'error' ? (
                <Skeleton className="h-24 w-full" />
              ) : (
                <>
                  <GoalTimeBars time={week.time} goals={week.goals} />
                  <NeglectedGoals time={week.time} goals={week.goals} />
                </>
              )}
              <p className="text-xs text-muted-foreground">Link a habit or a to-do to a goal when you edit it, and its time is counted here.</p>
            </section>
          </div>
        )}
      </div>
      <GoalSheet target={target} settings={settings} onClose={() => setTarget(null)} />
    </div>
  );
}

function NoGoals({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
      <h2 className="text-lg font-semibold tracking-tight">What are you working towards?</h2>
      <p className="max-w-sm text-sm text-muted-foreground">
        Set a few goals with a number and a day. Link habits and to-dos to them, and see each week whether your time went there.
      </p>
      <Button onClick={onCreate}>
        <PlusIcon data-icon="inline-start" />
        Set a goal
      </Button>
    </div>
  );
}

function deadlineText(goal: GoalRow, today: string): string {
  const left = daysLeft(goal, today);
  if (goal.done_at !== null) return `Reached, ${formatDay(goal.deadline)} was the day`;
  if (left < 0) return `${formatDay(goal.deadline)}, ${-left === 1 ? '1 day' : `${-left} days`} ago`;
  if (left === 0) return 'Today is the day';
  return `${left === 1 ? '1 day' : `${left} days`} left, until ${formatDay(goal.deadline, { year: goal.deadline.slice(0, 4) !== today.slice(0, 4) })}`;
}

interface GoalCardProps {
  goal: GoalRow;
  today: string;
  tz: string;
  minutes: number | null;
  onEdit: () => void;
}

function GoalCard({ goal, today, tz, minutes, onEdit }: GoalCardProps) {
  const [saving, setSaving] = useState(false);
  const habits = useEventsStore((state) => state.events.filter((event) => event.goal_id === goal.id).length);
  const todos = useTasksStore((state) => state.rows.filter((task) => task.goal_id === goal.id && task.done_at === null).length);
  const progress = goalProgress(goal);
  const pace = PACE[goalPace(goal, today, zonedDate(new Date(goal.created_at), tz))];
  const links = [habits > 0 ? `${habits} ${habits === 1 ? 'habit' : 'habits'}` : null, todos > 0 ? `${todos} open ${todos === 1 ? 'to-do' : 'to-dos'}` : null].filter((part) => part !== null);

  async function change(delta: number): Promise<void> {
    setSaving(true);
    const result = await setGoalValue(goal, goal.current_value + delta);
    setSaving(false);
    if (result.data === null) toast.error("Couldn't save that. Check your connection and try again.");
    else if (result.data.done_at !== null && goal.done_at === null) {
      hapticSuccess();
      toast.success(`Reached: ${goal.title}`);
    } else hapticSelection();
  }

  return (
    <article className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="font-medium text-balance">{goal.title}</h3>
          <p className="text-sm text-muted-foreground tabular-nums">{deadlineText(goal, today)}</p>
        </div>
        <Button type="button" variant="ghost" size="icon" className="-mt-1 -mr-1" aria-label={`Edit ${goal.title}`} onClick={onEdit}>
          <PencilIcon />
        </Button>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={goal.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-valuetext={goalAmount(goal)}>
        <div className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out" style={{ width: `${progress}%` }} />
      </div>
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-sm tabular-nums">
          <span className="font-medium">{goalAmount(goal)}</span>
          <span className="text-muted-foreground"> · {progress}%</span>
        </p>
        <Button type="button" variant="outline" size="icon" disabled={saving || goal.current_value <= 0} aria-label={`One less on ${goal.title}`} onClick={() => void change(-1)}>
          <MinusIcon />
        </Button>
        <Button type="button" variant="outline" size="icon" disabled={saving || goal.done_at !== null} aria-label={`One more on ${goal.title}`} onClick={() => void change(1)}>
          <PlusIcon />
        </Button>
      </div>
      <div className="flex min-h-5 items-center gap-2">
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">
          {links.length === 0 ? 'Nothing linked yet.' : `${links.join(', ')}.`}
          {minutes === null || minutes === 0 ? '' : ` ${formatMinutesLong(minutes)} this week.`}
        </p>
        {pace === null ? null : <Badge variant={pace === PACE.done ? 'default' : 'outline'}>{pace}</Badge>}
      </div>
    </article>
  );
}
