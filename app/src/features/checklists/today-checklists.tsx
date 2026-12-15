import { parseChecklist, type EventRow } from '@alarm-calendar/core';
import { ChevronDownIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Occurrence } from '@/features/calendar/calendar-events';
import { AlarmGlyph } from '@/features/events/alarm-glyph';
import { formatTimeInZone } from '@/lib/zoned-time';
import { cn } from '@/lib/utils';

import { ChecklistView } from './checklist-view';
import { useOpenChecklistStore } from './open-checklist';
import { tickKey, useTicksStore } from './ticks-store';

interface TodayChecklistsProps {
  day: string;
  tz: string;
  now: Date;
  events: readonly EventRow[];
  /** Today's occurrences. */
  occurrences: readonly Occurrence[];
}

/**
 * Today's alarms that carry a checklist (workout, wake up, sleep...). The one that rang last starts open, so
 * picking up the phone during a workout shows what to do.
 */
export function TodayChecklists({ day, tz, now, events, occurrences }: TodayChecklistsProps) {
  const eventsById = new Map(events.map((event) => [event.id, event]));
  const ticks = useTicksStore((state) => state.ticks);
  const chosen = useOpenChecklistStore((state) => state.chosen);
  const setChosen = useOpenChecklistStore((state) => state.choose);

  const rows = occurrences.flatMap((occurrence) => {
    const event = eventsById.get(occurrence.eventId);
    const items = event === undefined || occurrence.paused ? [] : parseChecklist(event.notes).items;
    return event === undefined || items.length === 0 ? [] : [{ occurrence, event, items }];
  });
  if (rows.length === 0) return null;

  const rang = rows.filter((row) => row.occurrence.start.getTime() <= now.getTime()).at(-1);
  // An hour after it rang a list is still the one being worked through.
  const current = rang !== undefined && now.getTime() - rang.occurrence.start.getTime() < 3_600_000 ? rang.event.id : null;
  const open = chosen !== undefined ? chosen : current;

  return (
    <section aria-label="Checklists" className="flex flex-col gap-2 px-4 pb-2">
      <h2 className="text-sm font-medium">Checklists</h2>
      {rows.map(({ occurrence, event, items }) => {
        const expanded = open === event.id;
        const count = (ticks[tickKey(day, event.id)] ?? []).filter((item) => items.includes(item)).length;
        return (
          <div key={occurrence.key} className="rounded-xl border bg-card">
            <Button
              variant="ghost"
              className="h-auto min-h-12 w-full justify-start gap-3 rounded-xl px-3 py-2 text-left font-normal"
              aria-expanded={expanded}
              onClick={() => setChosen(expanded ? null : event.id)}
            >
              <AlarmGlyph event={event} title={event.title} className="size-4" />
              <span className="min-w-0 flex-1 truncate">{event.title}</span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {formatTimeInZone(occurrence.start, tz)} · {count}/{items.length}
              </span>
              <ChevronDownIcon className={cn('size-4 shrink-0 text-muted-foreground', expanded && 'rotate-180')} />
            </Button>
            {expanded ? (
              <div className="border-t px-3 py-2">
                <ChecklistView eventId={event.id} day={day} notes={event.notes} />
              </div>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
