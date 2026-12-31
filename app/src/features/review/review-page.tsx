import { needsAnswer, weekdayOfDate, type ReviewEntry, type Settings } from '@alarm-calendar/core';
import { ArrowRightIcon, CheckCheckIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';

import { EmptyState } from '@/components/art/illustration';
import { ResponsiveDialog } from '@/components/responsive-dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/features/app-shell/page-header';
import { useEventsStore } from '@/features/events/events-store';
import { ReasonPicker } from '@/features/misses/reason-picker';
import { useSettingsStore } from '@/features/settings/settings-store';
import { hapticSelection, hapticSuccess } from '@/lib/haptics';
import { cn } from '@/lib/utils';
import { addDays, formatDay, weekdayName, weekdayShortName, zonedDate } from '@/lib/zoned-time';

import { EntryRow } from './entry-row';
import { rateEntry, type Rating } from './rate';
import { ReviewReminder } from './reminder';
import { TomorrowCard } from './tomorrow-card';
import { REVIEW_DAYS, useRecentEntries } from './use-review';

export function ReviewPage() {
  const settings = useSettingsStore((state) => state.settings);
  return settings === null ? null : <ReviewScreen settings={settings} />;
}

/** Two minutes in the evening: put the last days right, say how things went, see tomorrow. */
function ReviewScreen({ settings }: { settings: Settings }) {
  const tz = settings.timezone;
  const { today, entries } = useRecentEntries();
  const [day, setDay] = useState(today);
  const days = Array.from({ length: REVIEW_DAYS }, (_, index) => addDays(today, index + 1 - REVIEW_DAYS));
  const shownDay = days.includes(day) ? day : today;
  const byDay = new Map<string, ReviewEntry[]>(days.map((date) => [date, []]));
  for (const entry of entries ?? []) byDay.get(zonedDate(entry.at, tz))?.push(entry);
  const shown = byDay.get(shownDay) ?? [];

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col">
      <PageHeader title="Evening review" />
      <div className="grid gap-6 px-4 py-4 pb-12 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:gap-10 md:px-6 md:py-6">
        <div className="flex min-w-0 flex-col gap-4">
          <div role="group" aria-label="Which day" className="grid grid-cols-7 gap-1">
            {days.map((date) => (
              <DayButton key={date} date={date} today={today} selected={date === shownDay} open={(byDay.get(date) ?? []).filter(needsAnswer).length} onSelect={() => setDay(date)} />
            ))}
          </div>
          {entries === null ? (
            <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : (
            <DayList key={shownDay} day={shownDay} today={today} entries={shown} tz={tz} />
          )}
        </div>
        <aside className="flex min-w-0 flex-col gap-6">
          <TomorrowCard settings={settings} today={today} />
          <ReviewReminder settings={settings} />
          <Link to="/week" className="flex min-h-11 items-center gap-2 self-start text-sm font-medium underline-offset-4 hover:underline">
            Look at the whole week
            <ArrowRightIcon aria-hidden="true" className="size-4" />
          </Link>
        </aside>
      </div>
    </div>
  );
}

function DayButton({ date, today, selected, open, onSelect }: { date: string; today: string; selected: boolean; open: number; onSelect: () => void }) {
  const weekday = weekdayOfDate(date);
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${date === today ? 'Today' : `${weekdayName(weekday)}, ${formatDay(date)}`}${open > 0 ? `, ${open} without an answer` : ', all answered'}`}
      onClick={() => {
        hapticSelection();
        onSelect();
      }}
      className={cn(
        'flex h-16 flex-col items-center justify-center gap-0.5 rounded-xl text-xs outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50',
        selected ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
      )}
    >
      <span>{date === today ? 'Today' : weekdayShortName(weekday)}</span>
      <span className={cn('text-base font-semibold tabular-nums', !selected && 'text-foreground')}>{Number(date.slice(8))}</span>
      {open > 0 ? <span className="size-1.5 rounded-full bg-destructive" /> : <span className="size-1.5" />}
    </button>
  );
}

function DayList({ day, today, entries, tz }: { day: string; today: string; entries: readonly ReviewEntry[]; tz: string }) {
  const events = useEventsStore((state) => state.events);
  const [askingAll, setAskingAll] = useState(false);
  const [saving, setSaving] = useState(false);
  // Which ones were open when the day was opened: answering one leaves it in its place instead of making the list jump.
  const [first] = useState(() => new Set(entries.filter(needsAnswer).map(keyOf)));
  const eventOf = (entry: ReviewEntry) => events.find((event) => event.id === entry.eventId);
  const unanswered = entries.filter(needsAnswer);
  const asked = entries.filter((entry) => first.has(keyOf(entry)) || needsAnswer(entry));
  const rest = entries.filter((entry) => !asked.includes(entry));

  async function rateAll(ratingOf: (entry: ReviewEntry) => Rating): Promise<void> {
    setAskingAll(false);
    setSaving(true);
    let failed = 0;
    for (const entry of unanswered) {
      const result = await rateEntry(entry, ratingOf(entry));
      if (result.error !== null) failed += 1;
    }
    setSaving(false);
    if (failed > 0) toast.error(`${failed} couldn't be saved. Check your connection and try again.`);
    else hapticSuccess();
  }

  if (entries.length === 0) {
    return <EmptyState compact art="review" title={day === today ? 'Nothing has rung yet today' : 'Nothing rang on this day'} />;
  }

  return (
    <div className="flex flex-col gap-5">
      {asked.length > 0 ? (
        <section aria-label="Without an answer" className="flex flex-col gap-2">
          <h2 className="text-sm font-medium" aria-live="polite">
            {unanswered.length === 0 ? 'All answered. Nice.' : unanswered.length === 1 ? 'How did this one go?' : `How did these ${unanswered.length} go?`}
          </h2>
          <ul className="flex flex-col divide-y rounded-xl border">
            {asked.map((entry) => (
              <EntryRow key={keyOf(entry)} entry={entry} event={eventOf(entry)} tz={tz} startOpen={needsAnswer(entry)} />
            ))}
          </ul>
          {unanswered.length > 1 ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() => void rateAll((entry) => (entry.prayer ? { kind: 'prayed', timing: 'on_time' } : { kind: 'done', percent: 100, reason: null }))}
              >
                <CheckCheckIcon data-icon="inline-start" />
                All {unanswered.length} were done
              </Button>
              <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => setAskingAll(true)}>
                None of them
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}
      {rest.length > 0 ? (
        <section aria-label="Already answered" className="flex flex-col gap-2">
          <h2 className="text-sm font-medium text-muted-foreground">{asked.length > 0 ? 'Already answered' : 'All answered. Tap one to change it.'}</h2>
          <ul className="flex flex-col divide-y rounded-xl border">
            {rest.map((entry) => (
              <EntryRow key={keyOf(entry)} entry={entry} event={eventOf(entry)} tz={tz} />
            ))}
          </ul>
        </section>
      ) : null}
      <ResponsiveDialog open={askingAll} onOpenChange={setAskingAll} title="What got in the way?" description={`The same reason for all ${unanswered.length}. You can change each one after.`}>
        <ReasonPicker prayer={false} onPick={(reason, note) => void rateAll(() => ({ kind: 'missed', reason, note }))} />
      </ResponsiveDialog>
    </div>
  );
}

const keyOf = (entry: ReviewEntry): string => `${entry.eventId}@${entry.at.getTime()}`;
