import { SUGGESTION_WEEKS, habitSuggestions, snoozeSuggestionUntil, type EventRow, type Suggestion } from '@alarm-calendar/core';
import { ClockIcon, LeafIcon, Minimize2Icon, type LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { patchEvent, removeEvent, useEventsStore } from '@/features/events/events-store';
import { useNow } from '@/hooks/use-now';
import { hapticSuccess } from '@/lib/haptics';
import { useHasColumn } from '@/lib/optional-columns';
import type { Result } from '@/lib/result';
import { cn } from '@/lib/utils';
import { instantFromZoned, zonedDate, zonedParts } from '@/lib/zoned-time';

import { useReviewData } from './use-review';

const ICONS: Record<Suggestion['kind'], LucideIcon> = { move: ClockIcon, shrink: Minimize2Icon, drop: LeafIcon };

function proposal(suggestion: Suggestion): { text: string; accept: string; done: string } {
  if (suggestion.kind === 'move') {
    return { text: `The time may be the problem. Try ${suggestion.to} instead of ${suggestion.from}?`, accept: `Move to ${suggestion.to}`, done: `Moved to ${suggestion.to}` };
  }
  if (suggestion.kind === 'shrink') {
    return {
      text: `Make it easier to start: ${suggestion.toMinutes} minutes instead of ${suggestion.fromMinutes}?`,
      accept: `Make it ${suggestion.toMinutes} min`,
      done: `Now ${suggestion.toMinutes} minutes`,
    };
  }
  return { text: 'Maybe it is not the right habit for now. Let it go? Its history stays.', accept: 'Let it go', done: 'Let go' };
}

/** The changed columns of an accepted move or shrink. The alarm keeps its first day, so its history stays its own. */
function patchOf(suggestion: Exclude<Suggestion, { kind: 'drop' }>, event: EventRow, tz: string) {
  if (suggestion.kind === 'shrink') return { duration_min: suggestion.toMinutes };
  const { date } = zonedParts(new Date(event.start_at), tz);
  return { start_at: instantFromZoned(date, suggestion.to, tz).toISOString() };
}

/** Habits that failed three weeks in a row, each with one change to take or leave. Nothing changes without a tap. */
export function SuggestionCards({ className }: { className?: string }) {
  const data = useReviewData();
  const now = useNow();
  const possible = useHasColumn('events', 'suggestion_snoozed_until');
  const suggestions = useMemo(() => (data === null || !possible ? [] : habitSuggestions(data, now)), [data, possible, now]);
  if (data === null || suggestions.length === 0) return null;
  return (
    <section aria-label="Suggestions" className={cn('flex flex-col gap-3', className)}>
      {suggestions.map((suggestion) => (
        <SuggestionCard key={suggestion.eventId} suggestion={suggestion} tz={data.settings.timezone} now={now} />
      ))}
    </section>
  );
}

function SuggestionCard({ suggestion, tz, now }: { suggestion: Suggestion; tz: string; now: Date }) {
  const event = useEventsStore((state) => state.events.find((row) => row.id === suggestion.eventId));
  const [saving, setSaving] = useState(false);
  const { text, accept, done } = proposal(suggestion);
  const Icon = ICONS[suggestion.kind];
  const until = snoozeSuggestionUntil(zonedDate(now, tz));
  if (event === undefined) return null;

  async function answer(accepted: boolean): Promise<void> {
    if (event === undefined) return;
    setSaving(true);
    let result: Result<unknown>;
    if (!accepted) result = await patchEvent(event.id, { suggestion_snoozed_until: until });
    else if (suggestion.kind === 'drop') result = await removeEvent(event.id);
    else result = await patchEvent(event.id, { ...patchOf(suggestion, event, tz), suggestion_snoozed_until: until });
    setSaving(false);
    if (result.error !== null) {
      toast.error("Couldn't save that. Check your connection and try again.");
      return;
    }
    if (!accepted) return;
    hapticSuccess();
    // One tap takes any of the three back; the suggestion still stays away, since it was answered.
    const before = { start_at: event.start_at, duration_min: event.duration_min, suggestion_snoozed_until: until, active: true };
    toast.success(`${event.title}: ${done}`, { action: { label: 'Undo', onClick: () => void patchEvent(event.id, before) } });
  }

  return (
    <article className="flex gap-3 rounded-xl border bg-card p-4">
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="font-medium">{suggestion.title} isn't working out</h3>
          <p className="text-sm text-muted-foreground">
            Done {suggestion.done} of {suggestion.done + suggestion.missed} times in {SUGGESTION_WEEKS} weeks{suggestion.why === '' ? '' : `, missed ${suggestion.why}`}. {text}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={saving} onClick={() => void answer(true)}>
            {accept}
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => void answer(false)}>
            Keep it as it is
          </Button>
        </div>
      </div>
    </article>
  );
}
