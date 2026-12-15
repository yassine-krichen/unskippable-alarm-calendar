import { eventKindOf, missReasonLabel, type MissRow } from '@alarm-calendar/core';
import { CheckIcon, Undo2Icon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { ResponsiveDialog } from '@/components/responsive-dialog';
import { Button } from '@/components/ui/button';
import { useAuthStore } from '@/features/auth/auth-store';
import type { Occurrence } from '@/features/calendar/calendar-events';
import { useCompletionsStore } from '@/features/completions/completions-store';
import { AlarmGlyph } from '@/features/events/alarm-glyph';
import { useEventsStore } from '@/features/events/events-store';
import { formatDay, formatTimeInZone } from '@/lib/zoned-time';

import { markNotDone, removeMiss, useMissesStore } from './misses-store';
import { ReasonPicker } from './reason-picker';

interface EarlierListProps {
  /** Occurrences already past, any order. */
  occurrences: readonly Occurrence[];
  today: string;
  tz: string;
}

/** What already rang, newest first, each with "Didn't do it" (and its reason once said). */
export function EarlierList({ occurrences, today, tz }: EarlierListProps) {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const events = useEventsStore((state) => state.events);
  const completions = useCompletionsStore((state) => state.completions);
  const misses = useMissesStore((state) => state.misses);
  const [asking, setAsking] = useState<Occurrence | null>(null);

  const eventsById = new Map(events.map((event) => [event.id, event]));
  const keyOf = (eventId: string, at: string | Date): string => `${eventId}@${new Date(at).getTime()}`;
  const done = new Set(completions.map((row) => keyOf(row.event_id, row.occurrence_at)));
  const missed = new Map(misses.map((row) => [keyOf(row.event_id, row.occurrence_at), row]));
  const rows = [...occurrences].sort((a, b) => b.start.getTime() - a.start.getTime());

  async function undo(miss: MissRow): Promise<void> {
    const result = await removeMiss(miss);
    if (result.error !== null) toast.error("Couldn't undo that. Check your connection and try again.");
  }

  async function save(occurrence: Occurrence, reason: string, note: string | null): Promise<void> {
    if (userId === null) return;
    setAsking(null);
    await markNotDone({ userId, eventId: occurrence.eventId, occurrenceAt: occurrence.start.toISOString(), reason, note });
    toast.success(`${occurrence.title}: marked as not done`);
  }

  if (rows.length === 0) return <p className="text-sm text-muted-foreground">Nothing has rung yet.</p>;

  return (
    <>
      <ul className="flex flex-col divide-y rounded-lg border">
        {rows.map((occurrence) => {
          const key = keyOf(occurrence.eventId, occurrence.start);
          const miss = missed.get(key);
          return (
            <li key={occurrence.key} className="flex items-center gap-3 px-3 py-2">
              <AlarmGlyph event={eventsById.get(occurrence.eventId)} title={occurrence.title} className="size-4" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm">{occurrence.title}</span>
                <span className="truncate text-xs text-muted-foreground tabular-nums">
                  {occurrence.day === today ? '' : `${formatDay(occurrence.day)}, `}
                  {formatTimeInZone(occurrence.start, tz)}
                  {miss ? (
                    <span className="text-destructive"> · Not done: {miss.note ?? missReasonLabel(miss.reason)}</span>
                  ) : done.has(key) ? (
                    <span>
                      {' '}
                      · <CheckIcon aria-hidden="true" className="inline size-3" /> Done
                    </span>
                  ) : null}
                </span>
              </span>
              {miss ? (
                <Button variant="ghost" size="icon" aria-label={`Undo not done for ${occurrence.title}`} onClick={() => void undo(miss)}>
                  <Undo2Icon />
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`I didn't do ${occurrence.title}`}
                  onClick={() => setAsking(occurrence)}
                >
                  <XIcon data-icon="inline-start" />
                  Didn't
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <ResponsiveDialog
        open={asking !== null}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
        title="What got in the way?"
        description={asking === null ? '' : `${asking.title}, ${formatTimeInZone(asking.start, tz)}`}
      >
        {asking !== null ? (
          <ReasonPicker
            key={asking.key}
            prayer={eventKindOf(eventsById.get(asking.eventId) ?? { kind: 'normal' }) === 'prayer'}
            onPick={(reason, note) => void save(asking, reason, note)}
          />
        ) : null}
      </ResponsiveDialog>
    </>
  );
}

/** The part of a period's occurrences that has already rung and can be said to be not done. */
export function pastOccurrences(occurrences: readonly Occurrence[], now: Date): Occurrence[] {
  return occurrences.filter((item) => item.start.getTime() <= now.getTime() && !item.paused && !item.silenced);
}
