import { needsAnswer } from '@alarm-calendar/core';
import { ChevronRightIcon, MoonIcon } from 'lucide-react';
import { Link } from 'react-router';

import { zonedDate, zonedParts } from '@/lib/zoned-time';

import { useRecentEntries } from './use-review';

const EVENING_FROM = '18:00';

/**
 * A quiet way into the evening review: in the evening when something is unanswered, and in the day only for what earlier
 * days left open.
 */
export function ReviewPrompt({ now, tz, className }: { now: Date; tz: string; className?: string }) {
  const { today, entries } = useRecentEntries();
  const evening = zonedParts(now, tz).time >= EVENING_FROM;
  const open = (entries ?? []).filter((entry) => needsAnswer(entry) && (evening || zonedDate(entry.at, tz) < today)).length;
  if (open === 0) return null;
  return (
    <div className={className}>
      <Link
        to="/review"
        className="flex min-h-12 items-center gap-3 rounded-xl border px-4 py-2 text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <MoonIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="font-medium">{open === 1 ? 'One alarm has no answer yet' : `${open} alarms have no answer yet`}</span>
        </span>
        <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Link>
    </div>
  );
}
