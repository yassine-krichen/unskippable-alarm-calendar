import type { ReviewEntry } from '@alarm-calendar/core';

import { useEventsStore } from '@/features/events/events-store';
import { EntryRow } from '@/features/review/entry-row';

interface EarlierListProps {
  /** What already rang, any order. */
  entries: readonly ReviewEntry[];
  tz: string;
  showDay?: boolean;
}

/** What already rang, newest first, each correctable on the spot. */
export function EarlierList({ entries, tz, showDay = false }: EarlierListProps) {
  const events = useEventsStore((state) => state.events);
  if (entries.length === 0) return <p className="text-sm text-muted-foreground">Nothing has rung yet.</p>;
  return (
    <ul className="flex flex-col divide-y rounded-xl border">
      {[...entries]
        .sort((a, b) => b.at.getTime() - a.at.getTime())
        .map((entry) => (
          <EntryRow key={`${entry.eventId}@${entry.at.getTime()}`} entry={entry} event={events.find((event) => event.id === entry.eventId)} tz={tz} showDay={showDay} />
        ))}
    </ul>
  );
}
