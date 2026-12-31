import {
  DEFAULT_ITEM_MINUTES,
  busySlotsOf,
  flexibleItemOf,
  planDay,
  plannableTasks,
  suggestedForDay,
  type BusySlot,
  type DayPlan,
  type DayWindow,
  type Settings,
  type UnplannedItem,
} from '@alarm-calendar/core';
import { MoonStarIcon, Undo2Icon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import { toast } from 'sonner';

import { EmptyState } from '@/components/art/illustration';
import { DatePicker } from '@/components/date-picker';
import { NumberStepper } from '@/components/number-stepper';
import { TickButton } from '@/components/tick-button';
import { TimeInput } from '@/components/time-input';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { PageHeader } from '@/features/app-shell/page-header';
import { useEventsStore } from '@/features/events/events-store';
import { useModeTimeline } from '@/features/modes/use-modes';
import { usePassesStore } from '@/features/passes/passes-store';
import { openQuickAdd } from '@/features/quick-add/quick-add-store';
import { useSettingsStore } from '@/features/settings/settings-store';
import { describeTask } from '@/features/tasks/task-labels';
import { useTasksStore } from '@/features/tasks/tasks-store';
import { useNow } from '@/hooks/use-now';
import { hapticSuccess } from '@/lib/haptics';
import { addDays, formatDay, formatTimeInZone, pickerWeekStart, zonedDate } from '@/lib/zoned-time';

import { applyDayPlan, readPlanUndo, undoDayPlan, type PlanUndo } from './plan-actions';
import { isUsableWindow, readDayWindow, writeDayWindow } from './day-window';

const REASONS: Record<UnplannedItem['reason'], string> = {
  no_room: 'no free stretch is long enough',
  deadline: "doesn't fit before its deadline",
};

const PRESSED = 'flex-1 aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/80';

export function PlanPage() {
  const settings = useSettingsStore((state) => state.settings);
  return settings === null ? null : <PlanScreen settings={settings} />;
}

/** "Plan my day": pick what to do and how long it takes, see where it fits around prayers and fixed alarms, apply. */
function PlanScreen({ settings }: { settings: Settings }) {
  const tz = settings.timezone;
  const now = useNow();
  const today = zonedDate(now, tz);
  const tomorrow = addDays(today, 1);
  // The evening review opens this for tomorrow.
  const asked: unknown = (useLocation().state as { day?: unknown } | null)?.day;
  const [day, setDay] = useState(typeof asked === 'string' && asked > today ? asked : today);
  const [window, setWindow] = useState<DayWindow>(readDayWindow);
  // What the person changed from the suggestion, per to-do.
  const [picks, setPicks] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [minutes, setMinutes] = useState<ReadonlyMap<string, number>>(new Map());
  const [undo, setUndo] = useState<PlanUndo | null>(readPlanUndo);
  const [busyApplying, setBusyApplying] = useState(false);
  const tasks = useTasksStore((state) => state.rows);
  const tasksStatus = useTasksStore((state) => state.status);
  const events = useEventsStore((state) => state.events);
  const cheatDays = usePassesStore((state) => state.cheatDays);
  const modes = useModeTimeline();

  const offered = useMemo(() => plannableTasks(tasks, day, now), [tasks, day, now]);
  const suggested = useMemo(() => suggestedForDay(tasks, day, now, tz), [tasks, day, now, tz]);
  const chosen = offered.filter((task) => picks.get(task.id) ?? suggested.has(task.id));
  const chosenIds = new Set(chosen.map((task) => task.id));
  const lengthOf = (id: string, saved: number | null): number => minutes.get(id) ?? saved ?? DEFAULT_ITEM_MINUTES;

  const plan = planDay({
    day,
    tz,
    now,
    // The last good hours while one is being typed.
    window: isUsableWindow(window) ? window : readDayWindow(),
    busy: busySlotsOf(events, day, settings, cheatDays, modes, chosenIds),
    items: chosen.map((task) => ({ ...flexibleItemOf(task), durationMin: lengthOf(task.id, task.duration_min) })),
  });

  function changeDay(next: string): void {
    setDay(next);
    setPicks(new Map());
  }

  function changeWindow(patch: Partial<DayWindow>): void {
    const next = { ...window, ...patch };
    setWindow(next);
    writeDayWindow(next);
  }

  async function apply(): Promise<void> {
    setBusyApplying(true);
    const outcome = await applyDayPlan(plan, tasks);
    setBusyApplying(false);
    const stored = readPlanUndo();
    setUndo(stored);
    // Everything placed is now fixed at its time; the next preview starts fresh.
    setPicks(new Map());
    if (outcome.failed > 0) {
      toast.error(`${outcome.failed} of ${plan.planned.length} couldn't be saved. Check your connection and try again.`);
      return;
    }
    hapticSuccess();
    toast.success(outcome.changed === 1 ? '1 to-do planned' : `${outcome.changed} to-dos planned`);
  }

  async function revert(): Promise<void> {
    if (undo === null) return;
    setBusyApplying(true);
    const outcome = await undoDayPlan(undo);
    setBusyApplying(false);
    setUndo(readPlanUndo());
    if (outcome.failed > 0) toast.error("Some couldn't be put back. Check your connection and try again.");
    else toast.success('Plan undone');
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col">
      <PageHeader title="Plan my day" />
      <div className="grid gap-8 px-4 py-4 pb-28 md:grid-cols-2 md:px-6 md:py-6">
        <div className="flex min-w-0 flex-col gap-6">
          <div className="flex flex-col gap-3">
            <ToggleGroup
              variant="outline"
              aria-label="Which day"
              className="w-full"
              value={[day === today ? 'today' : day === tomorrow ? 'tomorrow' : '']}
              onValueChange={(next) => {
                if (next[0] === 'today') changeDay(today);
                if (next[0] === 'tomorrow') changeDay(tomorrow);
              }}
            >
              <ToggleGroupItem value="today" className={PRESSED}>
                Today
              </ToggleGroupItem>
              <ToggleGroupItem value="tomorrow" className={PRESSED}>
                Tomorrow
              </ToggleGroupItem>
            </ToggleGroup>
            <DatePicker id="plan-day" value={day} onChange={(next) => changeDay(next < today ? today : next)} weekStartsOn={pickerWeekStart(settings.week_starts_on)} />
            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel htmlFor="plan-from">From</FieldLabel>
                <TimeInput id="plan-from" value={window.from} onChange={(from) => changeWindow({ from })} />
              </Field>
              <Field>
                <FieldLabel htmlFor="plan-to">Until</FieldLabel>
                <TimeInput id="plan-to" value={window.to} onChange={(to) => changeWindow({ to })} />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="plan-break">Break after each</FieldLabel>
              <NumberStepper id="plan-break" label="break" value={window.breakMin} onChange={(breakMin) => changeWindow({ breakMin })} min={0} max={60} step={5} unit="min" />
            </Field>
          </div>

          <section aria-label="What to fit in" className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-medium">What to fit in</h2>
              <Button type="button" variant="outline" size="sm" onClick={() => openQuickAdd('todo')}>
                Add a to-do
              </Button>
            </div>
            {tasksStatus === 'unavailable' ? (
              <p className="text-sm text-muted-foreground">To-dos need a database update that has not been applied yet.</p>
            ) : offered.length === 0 ? (
              <EmptyState compact art="plan" title="No open to-dos">
                Add what you want to get done and it is fitted in here.
              </EmptyState>
            ) : (
              <ul className="flex flex-col divide-y">
                {offered.map((task) => {
                  const picked = chosenIds.has(task.id);
                  return (
                    <li key={task.id} className="flex flex-col gap-1 py-1">
                      <div className="flex items-center gap-1">
                        <TickButton
                          checked={picked}
                          label={`Plan ${task.title}`}
                          onChange={() => setPicks((current) => new Map(current).set(task.id, !picked))}
                        />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm">{task.title}</span>
                          <span className="truncate text-xs text-muted-foreground tabular-nums">{describeTask({ ...task, duration_min: null }, now, tz)}</span>
                        </span>
                      </div>
                      {picked ? (
                        <div className="pb-2 pl-12">
                          <NumberStepper
                            id={`plan-minutes-${task.id}`}
                            label={`minutes for ${task.title}`}
                            value={lengthOf(task.id, task.duration_min)}
                            onChange={(value) => setMinutes((current) => new Map(current).set(task.id, value))}
                            min={5}
                            max={720}
                            step={5}
                            unit="min"
                          />
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <section aria-label="Preview" className="flex min-w-0 flex-col gap-3">
          <h2 className="font-medium">{day === today ? 'Today' : day === tomorrow ? 'Tomorrow' : formatDay(day)}, as it would be</h2>
          <PlanTimeline plan={plan} tz={tz} now={now} />
          {plan.unplanned.length > 0 ? (
            <div className="rounded-lg border border-dashed p-3 text-sm">
              <p className="font-medium">Left out</p>
              <ul className="mt-1 flex flex-col gap-0.5 text-muted-foreground">
                {plan.unplanned.map((item) => (
                  <li key={item.id}>
                    {item.title}: {REASONS[item.reason]}.
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={plan.planned.length === 0 || busyApplying} onClick={() => void apply()}>
              {plan.planned.length === 0 ? 'Nothing to plan' : plan.planned.length === 1 ? 'Plan 1 to-do' : `Plan ${plan.planned.length} to-dos`}
            </Button>
            {undo !== null ? (
              <Button type="button" variant="outline" disabled={busyApplying} onClick={() => void revert()}>
                <Undo2Icon data-icon="inline-start" />
                Undo the last plan
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">Nothing changes until you press the button. Each planned to-do then rings at its time.</p>
        </section>
      </div>
    </div>
  );
}

type Line = { key: string; title: string; start: string; end: string; planned: boolean; prayer: boolean };

function linesOf(plan: DayPlan): Line[] {
  const fixed = plan.busy.map((slot: BusySlot, index) => ({ key: `busy-${index}`, ...slot, planned: false }));
  const planned = plan.planned.map((item) => ({ key: item.id, title: item.title, start: item.start, end: item.end, planned: true, prayer: false }));
  return [...fixed, ...planned].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

function PlanTimeline({ plan, tz, now }: { plan: DayPlan; tz: string; now: Date }) {
  const lines = linesOf(plan).filter((line) => line.planned || Date.parse(line.end) > now.getTime());
  if (lines.length === 0) return <p className="text-sm text-muted-foreground">Nothing on this day yet.</p>;
  return (
    <ol className="flex flex-col gap-1">
      {lines.map((line) => (
        <li
          key={line.key}
          className={
            line.planned
              ? 'flex items-center gap-3 rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground'
              : 'flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted-foreground'
          }
        >
          <span className="w-28 shrink-0 whitespace-nowrap tabular-nums">
            {formatTimeInZone(new Date(line.start), tz)} - {formatTimeInZone(new Date(line.end), tz)}
          </span>
          <span className="min-w-0 flex-1 truncate">{line.title}</span>
          {line.prayer ? <MoonStarIcon aria-label="Prayer" className="size-4 shrink-0" /> : null}
        </li>
      ))}
    </ol>
  );
}

