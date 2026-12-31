import { missReasonLabel, summarizeMisses } from '@alarm-calendar/core';
import { useState } from 'react';

import { EmptyState } from '@/components/art/illustration';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useReviewEntries } from '@/features/review/use-review';
import { useEventsStore } from '@/features/events/events-store';
import { useSettingsStore } from '@/features/settings/settings-store';
import { useNow } from '@/hooks/use-now';
import { addDays, zonedDate } from '@/lib/zoned-time';

import { EarlierList } from './earlier-list';
import { useMissesStore } from './misses-store';

const PERIODS = [
  { days: 7, label: '7 days' },
  { days: 28, label: '4 weeks' },
  { days: 90, label: '3 months' },
] as const;
const MS_PER_DAY = 86_400_000;

/** Why things didn't happen, over a period, so the cause can be seen; and the last two days to log one. */
export function MissSummarySection() {
  const settings = useSettingsStore((state) => state.settings);
  const events = useEventsStore((state) => state.events);
  const misses = useMissesStore((state) => state.misses);
  const waiting = useMissesStore((state) => state.waiting);
  const now = useNow();
  const [days, setDays] = useState<number>(28);
  const tz = settings?.timezone ?? 'UTC';
  const today = zonedDate(now, tz);
  const recent = useReviewEntries(addDays(today, -1), today) ?? [];
  if (settings === null) return null;

  const summary = summarizeMisses(misses, now.getTime() - days * MS_PER_DAY);
  const titles = new Map(events.map((event) => [event.id, event.title]));
  const worst = summary.byReason[0]?.count ?? 1;

  return (
    <section aria-labelledby="misses-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h2 id="misses-heading" className="text-base font-semibold">
          Why things didn't happen
        </h2>
        <Tabs value={String(days)} onValueChange={(next) => setDays(Number(next))}>
          <TabsList className="w-full">
            {PERIODS.map((period) => (
              <TabsTrigger key={period.days} value={String(period.days)} className="flex-1">
                {period.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {summary.total === 0 ? (
        <EmptyState compact art="clear" title="Nothing logged in this period">
          When something doesn't happen, say why with "I can't do it" on the alarm, or in the evening review.
        </EmptyState>
      ) : (
        <div className="grid items-start gap-6 md:grid-cols-2">
          <ul className="flex flex-col gap-3" aria-label="Reasons">
            {summary.byReason.map((reason) => (
              <li key={reason.id} className="flex flex-col gap-1">
                <span className="flex justify-between gap-2 text-sm">
                  <span>{missReasonLabel(reason.id)}</span>
                  <span className="text-muted-foreground tabular-nums">{reason.count}</span>
                </span>
                <Progress value={(reason.count / worst) * 100} aria-label={`${missReasonLabel(reason.id)}: ${reason.count}`} />
              </li>
            ))}
          </ul>
          <ul className="flex flex-col divide-y rounded-lg border" aria-label="Most missed">
            {summary.byEvent.slice(0, 6).map((entry) => (
              <li key={entry.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{titles.get(entry.id) ?? 'Removed alarm'}</span>
                <span className="shrink-0 text-xs text-muted-foreground">mostly {missReasonLabel(entry.topReason).toLowerCase()}</span>
                <span className="shrink-0 tabular-nums">{entry.count}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {waiting > 0 ? (
        <p role="status" className="text-xs text-muted-foreground">
          {waiting} saved on this device, not uploaded yet.
        </p>
      ) : null}

      <details>
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">
          Log one from today or yesterday
        </summary>
        <EarlierList entries={recent} tz={tz} showDay />
      </details>
    </section>
  );
}
