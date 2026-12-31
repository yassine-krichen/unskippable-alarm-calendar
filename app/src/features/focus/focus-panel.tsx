import { FOCUS_PRESET_MINUTES, type FocusSession, type FocusStatus, type WaitingItem } from '@alarm-calendar/core';
import { CheckIcon, ClockArrowUpIcon, HourglassIcon, SkipForwardIcon, SquareIcon } from 'lucide-react';
import { useState } from 'react';

import { ProgressRing, SegmentRing } from '@/components/art/ring';
import { ResponsiveDialog } from '@/components/responsive-dialog';
import { Button } from '@/components/ui/button';
import { formatTimeInZone } from '@/lib/zoned-time';

import { answerWaiting, startFocus, stopFocus, waitingId } from './focus-store';

const MOVE_OPTIONS = [
  { minutes: 15, label: 'In 15 minutes' },
  { minutes: 30, label: 'In 30 minutes' },
  { minutes: 60, label: 'In an hour' },
  { minutes: 180, label: 'In 3 hours' },
] as const;

function presetLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  return minutes % 60 === 0 ? `${minutes / 60} h` : `${Math.floor(minutes / 60)} h ${minutes % 60}`;
}

/** The button that starts focus, with the choice of how long. */
export function FocusStarter({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);

  function begin(minutes: number | null): void {
    setOpen(false);
    void startFocus(minutes);
  }

  return (
    <>
      <Button type="button" variant="outline" className={className} onClick={() => setOpen(true)}>
        <HourglassIcon data-icon="inline-start" />
        Focus
      </Button>
      <ResponsiveDialog
        open={open}
        onOpenChange={setOpen}
        title="Start focus"
        description="Normal and soft alarms wait and come back as one list when you finish. Hard alarms still ring."
      >
        <div className="grid grid-cols-2 gap-2">
          {FOCUS_PRESET_MINUTES.map((minutes) => (
            <Button key={minutes} type="button" variant="outline" className="h-12" onClick={() => begin(minutes)}>
              {presetLabel(minutes)}
            </Button>
          ))}
          <Button type="button" className="col-span-2 h-12" onClick={() => begin(null)}>
            Until I stop it
          </Button>
        </div>
      </ResponsiveDialog>
    </>
  );
}

/** The session as the ring of the logo: a breath for one without an end, the minutes left for the others. */
function FocusRing({ share, minutesLeft }: { share: number | null; minutesLeft: number }) {
  if (share === null) {
    return (
      <SegmentRing segments={Array.from({ length: 7 }, () => 'stroke-brand')} className="focus-breath size-16">
        <HourglassIcon aria-hidden="true" className="size-5" />
      </SegmentRing>
    );
  }
  return (
    <ProgressRing share={share} label="Focus time gone" className="size-16" barClassName="stroke-brand">
      <span aria-hidden="true" className="flex flex-col items-center leading-none">
        <span className="text-lg font-semibold tabular-nums">{minutesLeft}</span>
        <span className="text-[0.625rem] text-muted-foreground">min</span>
      </span>
    </ProgressRing>
  );
}

function RunningFocus({ session, held, tz, now }: { session: FocusSession; held: number; tz: string; now: Date }) {
  const startedMs = Date.parse(session.startedAt);
  const endsMs = Date.parse(session.endsAt);
  const share = Math.min(1, Math.max(0, (now.getTime() - startedMs) / (endsMs - startedMs)));
  return (
    <section aria-label="Focus" className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground">
      <div className="flex items-center gap-3">
        <FocusRing share={session.openEnded ? null : share} minutesLeft={Math.max(0, Math.ceil((endsMs - now.getTime()) / 60_000))} />
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="font-medium">Focusing</p>
          <p className="text-sm text-muted-foreground tabular-nums">
            {session.openEnded ? `Since ${formatTimeInZone(new Date(startedMs), tz)}` : `Until ${formatTimeInZone(new Date(endsMs), tz)}`}
            {held > 0 ? ` · ${held} waiting` : ''}
          </p>
        </div>
        <Button type="button" size="sm" onClick={() => void stopFocus()}>
          <SquareIcon data-icon="inline-start" />
          Stop
        </Button>
      </div>
    </section>
  );
}

function WaitingList({ items, tz }: { items: readonly WaitingItem[]; tz: string }) {
  const [moving, setMoving] = useState<WaitingItem | null>(null);
  return (
    <section aria-label="Waiting for you" className="flex flex-col gap-2 rounded-xl border bg-card p-4 text-card-foreground">
      <h2 className="font-medium">
        {items.length === 1 ? 'One thing waited for you' : `${items.length} things waited for you`}
      </h2>
      <ul className="flex flex-col divide-y">
        {items.map((item) => (
          <li key={waitingId(item)} className="flex items-center gap-2 py-2">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm">{item.title}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{formatTimeInZone(new Date(item.occurrenceAt), tz)}</span>
            </span>
            <Button type="button" size="icon" aria-label={`Done: ${item.title}`} onClick={() => void answerWaiting(item, { kind: 'done' })}>
              <CheckIcon />
            </Button>
            <Button type="button" variant="outline" size="icon" aria-label={`Move ${item.title}`} onClick={() => setMoving(item)}>
              <ClockArrowUpIcon />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={item.skippable ? `Skip ${item.title}` : `Skip ${item.title}, counts as missed`}
              onClick={() => void answerWaiting(item, { kind: 'skip' })}
            >
              <SkipForwardIcon />
            </Button>
          </li>
        ))}
      </ul>
      {items.some((item) => !item.skippable) ? (
        <p className="text-xs text-muted-foreground">Skipping something that isn't marked fine to skip counts as missed.</p>
      ) : null}
      <ResponsiveDialog
        open={moving !== null}
        onOpenChange={(open) => {
          if (!open) setMoving(null);
        }}
        title="Move it to"
        description={moving?.title ?? ''}
      >
        <div className="grid grid-cols-2 gap-2">
          {MOVE_OPTIONS.map((option) => (
            <Button
              key={option.minutes}
              type="button"
              variant="outline"
              className="h-12"
              onClick={() => {
                if (moving !== null) void answerWaiting(moving, { kind: 'move', minutes: option.minutes });
                setMoving(null);
              }}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </ResponsiveDialog>
    </section>
  );
}

/** The running focus session and what waits to be answered. Nothing when there is neither. */
export function FocusPanel({ status, tz, now, className }: { status: FocusStatus | null; tz: string; now: Date; className?: string }) {
  if (status === null || (status.session === null && status.waiting.length === 0)) return null;
  return (
    <div className={className}>
      <div className="flex flex-col gap-3">
        {status.session === null ? null : <RunningFocus session={status.session} held={status.held.length} tz={tz} now={now} />}
        {status.waiting.length === 0 ? null : <WaitingList items={status.waiting} tz={tz} />}
      </div>
    </div>
  );
}
