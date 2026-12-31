import {
  MIN_VERSION_PERCENT,
  PARTIAL_REASON_MAX,
  SKIPPED_REASON,
  eventKindOf,
  isFreelySkippable,
  missReasonLabel,
  parseChecklist,
  suggestedPercent,
  type EventRow,
  type ReviewEntry,
} from '@alarm-calendar/core';
import { useState } from 'react';
import { toast } from 'sonner';

import { ResponsiveDialog } from '@/components/responsive-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { tickKey, useTicksStore } from '@/features/checklists/ticks-store';
import { AlarmGlyph } from '@/features/events/alarm-glyph';
import { ReasonPicker } from '@/features/misses/reason-picker';
import { hapticSuccess } from '@/lib/haptics';
import { cn } from '@/lib/utils';
import { formatDay, formatTimeInZone, zonedDate } from '@/lib/zoned-time';

import { rateEntry, type Rating } from './rate';
import { RateBar } from './rate-bar';

/** What the ticked items of its checklist that day say was done; null without a checklist or a tick. */
export function useTickedPercent(entry: ReviewEntry, event: EventRow | undefined, tz: string): number | null {
  const ticked = useTicksStore((state) => state.ticks[tickKey(zonedDate(entry.at, tz), entry.eventId)]);
  const { items } = parseChecklist(event?.notes ?? null);
  return suggestedPercent(items.filter((item) => ticked?.includes(item)).length, items.length);
}

const OUTCOME_TEXT: Record<ReviewEntry['outcome'], string> = {
  done: 'Done',
  partial: '',
  missed: 'Not done',
  excused: 'Left out',
  paused: 'Paused',
  open: 'Still open',
};

const TIMING_TEXT = { on_time: 'Prayed on time', late: 'Prayed late', qada: 'Made up' } as const;

export function outcomeText(entry: ReviewEntry): string {
  if (entry.outcome === 'partial') return `${entry.percent}% done`;
  if (entry.outcome === 'done' && entry.timing !== null) return TIMING_TEXT[entry.timing];
  if (entry.outcome === 'missed' && !entry.answered) return 'No answer';
  if (entry.outcome === 'excused' && entry.reason === SKIPPED_REASON) return 'Skipped';
  return OUTCOME_TEXT[entry.outcome];
}

function whyOf(entry: ReviewEntry): string | null {
  if (entry.outcome === 'partial') return entry.reason;
  if (entry.outcome === 'missed' && entry.reason !== null) return entry.note ?? missReasonLabel(entry.reason);
  return null;
}

interface EntryRowProps {
  entry: ReviewEntry;
  event: EventRow | undefined;
  tz: string;
  /** Shown before the time when the list covers more than one day. */
  showDay?: boolean;
  /** Open with the choices showing, for the ones nobody answered. */
  startOpen?: boolean;
}

/** One ring and how it went, correctable on the spot. */
export function EntryRow({ entry, event, tz, showDay = false, startOpen = false }: EntryRowProps) {
  const [open, setOpen] = useState(startOpen);
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const ticked = useTickedPercent(entry, event, tz);
  const suggested = ticked !== null && ticked < 100 ? ticked : null;
  // Pressed Done on the alarm with items still open: worth a second look, but only a hint.
  const hint = suggested !== null && !entry.rated && entry.outcome !== 'partial';
  const why = whyOf(entry);
  const changeable = entry.outcome !== 'paused';

  async function rate(rating: Rating): Promise<void> {
    setAsking(false);
    setSaving(true);
    const result = await rateEntry(entry, rating);
    setSaving(false);
    if (result.error !== null) {
      toast.error("Couldn't save that. Check your connection and try again.");
      return;
    }
    hapticSuccess();
    // A part done stays open for the optional why; everything else is answered.
    setOpen(rating.kind === 'done' && rating.percent < 100);
  }

  return (
    <li className="flex flex-col gap-2 px-3 py-2">
      <div className="flex min-h-10 items-center gap-3">
        <AlarmGlyph event={event} title={entry.title} className="size-4" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm">{entry.title}</span>
          <span className="truncate text-xs text-muted-foreground tabular-nums">
            {showDay ? `${formatDay(zonedDate(entry.at, tz))}, ` : ''}
            {formatTimeInZone(entry.at, tz)}
            {why !== null && why !== '' ? ` · ${why}` : ''}
          </span>
        </span>
        {changeable ? (
          <Button
            type="button"
            variant={open ? 'ghost' : 'outline'}
            size="sm"
            aria-expanded={open}
            aria-label={`${entry.title}: ${outcomeText(entry)}. Change`}
            onClick={() => setOpen((shown) => !shown)}
            className={cn('shrink-0', entry.outcome === 'missed' && 'text-destructive')}
          >
            {outcomeText(entry)}
          </Button>
        ) : (
          <Badge variant="secondary">{outcomeText(entry)}</Badge>
        )}
      </div>
      {hint || (open && event?.min_version) ? (
        <p className="text-xs text-muted-foreground">
          {hint ? `Your checklist says ${suggested}%.` : `"${event?.min_version}" counts as ${MIN_VERSION_PERCENT}%.`}
        </p>
      ) : null}
      {open ? (
        <div className="flex flex-col gap-2 pb-1 duration-200 animate-in fade-in slide-in-from-top-1">
          <RateBar entry={entry} suggested={suggested} disabled={saving} onRate={(rating) => void rate(rating)} onMissed={() => setAsking(true)} />
          {entry.outcome === 'partial' ? <PartialReason key={entry.percent} entry={entry} onSave={(reason) => void rate({ kind: 'done', percent: entry.percent ?? 50, reason })} /> : null}
        </div>
      ) : null}
      <ResponsiveDialog
        open={asking}
        onOpenChange={setAsking}
        title="What got in the way?"
        description={`${entry.title}, ${formatTimeInZone(entry.at, tz)}`}
      >
        {event !== undefined && isFreelySkippable(event) ? (
          <Button type="button" variant="secondary" className="mb-2 min-h-11 w-full" onClick={() => void rate({ kind: 'missed', reason: SKIPPED_REASON, note: null })}>
            Skipped on purpose, no reason
          </Button>
        ) : null}
        <ReasonPicker prayer={eventKindOf(event ?? { kind: 'normal' }) === 'prayer'} onPick={(reason, note) => void rate({ kind: 'missed', reason, note })} />
      </ResponsiveDialog>
    </li>
  );
}

function PartialReason({ entry, onSave }: { entry: ReviewEntry; onSave: (reason: string | null) => void }) {
  const [text, setText] = useState(entry.reason ?? '');
  const changed = text.trim() !== (entry.reason ?? '');
  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(text.trim() === '' ? null : text.trim());
      }}
    >
      <Input value={text} onChange={(event) => setText(event.target.value)} maxLength={PARTIAL_REASON_MAX} aria-label="Why not all of it" placeholder="Why not all of it? (optional)" autoComplete="off" />
      {changed ? (
        <Button type="submit" variant="outline">
          Save
        </Button>
      ) : null}
    </form>
  );
}
