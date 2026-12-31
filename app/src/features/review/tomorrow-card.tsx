import type { Settings } from '@alarm-calendar/core';
import { WandSparklesIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useNavigate } from 'react-router';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { expandOccurrences } from '@/features/calendar/calendar-events';
import { AlarmGlyph } from '@/features/events/alarm-glyph';
import { useEventsStore } from '@/features/events/events-store';
import { useModeTimeline } from '@/features/modes/use-modes';
import { usePassesStore } from '@/features/passes/passes-store';
import { dayTasks } from '@/features/tasks/task-days';
import { useTasksStore } from '@/features/tasks/tasks-store';
import { addDays, formatDay, formatTimeInZone, startOfZonedDay } from '@/lib/zoned-time';

const SHOWN = 6;

/** What tomorrow already holds, so the evening ends with knowing it. */
export function TomorrowCard({ settings, today }: { settings: Settings; today: string }) {
  const navigate = useNavigate();
  const tz = settings.timezone;
  const tomorrow = addDays(today, 1);
  const events = useEventsStore((state) => state.events);
  const cheatDays = usePassesStore((state) => state.cheatDays);
  const modes = useModeTimeline();
  const tasks = useTasksStore((state) => state.rows);

  const alarms = useMemo(
    () =>
      expandOccurrences(events, { from: startOfZonedDay(tomorrow, tz), to: startOfZonedDay(addDays(tomorrow, 1), tz) }, settings, cheatDays, undefined, modes)
        .filter((item) => item.day === tomorrow && !item.paused && !item.silenced && !item.hidden)
        .sort((a, b) => a.start.getTime() - b.start.getTime()),
    [events, tomorrow, tz, settings, cheatDays, modes]
  );
  const todos = dayTasks(tasks).get(tomorrow) ?? [];
  const first = alarms[0];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tomorrow</CardTitle>
        <CardDescription>
          {formatDay(tomorrow)}
          {first === undefined ? ', nothing set to ring' : `, starts at ${formatTimeInZone(first.start, tz)}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {alarms.length + todos.length > 0 ? (
          <ul className="flex flex-col gap-2 text-sm">
            {alarms.slice(0, SHOWN).map((item) => (
              <li key={item.key} className="flex items-center gap-3">
                <span className="w-11 shrink-0 text-muted-foreground tabular-nums">{formatTimeInZone(item.start, tz)}</span>
                <AlarmGlyph event={events.find((event) => event.id === item.eventId)} title={item.title} className="size-4 shrink-0" />
                <span className="min-w-0 truncate">{item.title}</span>
              </li>
            ))}
            {alarms.length > SHOWN ? <li className="text-muted-foreground">and {alarms.length - SHOWN} more</li> : null}
            {todos.map((task) => (
              <li key={task.id} className="flex items-center gap-3">
                <span className="w-11 shrink-0 text-muted-foreground">to do</span>
                <span className="min-w-0 truncate">{task.title}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <Button type="button" variant="outline" className="self-start" onClick={() => navigate('/plan', { state: { day: tomorrow } })}>
          <WandSparklesIcon data-icon="inline-start" />
          Plan tomorrow
        </Button>
      </CardContent>
    </Card>
  );
}
