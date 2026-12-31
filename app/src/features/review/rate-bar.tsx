import { PARTIAL_PERCENTS, type ReviewEntry } from '@alarm-calendar/core';
import { XIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { useHasColumn } from '@/lib/optional-columns';
import { cn } from '@/lib/utils';

import { PercentDial } from './percent-dial';
import type { Rating } from './rate';

interface RateBarProps {
  entry: ReviewEntry;
  /** What the ticked checklist items or the minimum version point to; outlined, never chosen by itself. */
  suggested: number | null;
  disabled: boolean;
  onRate: (rating: Rating) => void;
  /** "Not done" asks why first. */
  onMissed: () => void;
}

/** How it went, in one tap: not done, a quarter, half, three quarters, all of it. A prayer says when instead. */
export function RateBar({ entry, suggested, disabled, onRate, onMissed }: RateBarProps) {
  const partialPossible = useHasColumn('completions', 'percent');
  const missed = entry.outcome === 'missed' && entry.answered;
  const chosen = entry.outcome === 'done' ? 100 : entry.percent;

  return (
    <div role="group" aria-label={`How ${entry.title} went`} className="flex w-full gap-1 md:w-auto">
      <RateButton label={entry.prayer ? 'Not prayed' : 'Not done'} pressed={missed} disabled={disabled} onClick={onMissed}>
        <XIcon aria-hidden="true" className="size-4.5" />
        {entry.prayer ? <Words>Not</Words> : null}
      </RateButton>
      {entry.prayer
        ? (
            [
              ['qada', 'Made up later', 'Made up'],
              ['late', 'Prayed late, within its time', 'Late'],
              ['on_time', 'Prayed on time', 'On time'],
            ] as const
          ).map(([timing, label, words]) => (
            <RateButton
              key={timing}
              label={label}
              pressed={entry.outcome === 'done' && entry.timing === timing}
              disabled={disabled}
              onClick={() => onRate({ kind: 'prayed', timing })}
            >
              <Words>{words}</Words>
            </RateButton>
          ))
        : [...(partialPossible ? PARTIAL_PERCENTS : []), 100].map((percent) => (
            <RateButton
              key={percent}
              label={percent === 100 ? 'All of it' : `${percent} percent`}
              pressed={chosen === percent}
              suggested={suggested === percent && chosen !== percent}
              disabled={disabled}
              onClick={() => onRate({ kind: 'done', percent, reason: percent === 100 ? null : entry.reason })}
            >
              <PercentDial percent={percent} />
            </RateButton>
          ))}
    </div>
  );
}

function Words({ children }: { children: ReactNode }) {
  return <span className="text-xs">{children}</span>;
}

interface RateButtonProps {
  label: string;
  pressed: boolean;
  suggested?: boolean;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}

function RateButton({ label, pressed, suggested = false, disabled, onClick, children }: RateButtonProps) {
  return (
    <button
      type="button"
      aria-label={suggested ? `${label}, suggested by your checklist` : label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex h-11 min-w-11 flex-1 items-center justify-center gap-1 rounded-lg border px-1.5 outline-none transition-[background-color,color,transform] focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 disabled:opacity-60 md:min-w-12 md:flex-none',
        pressed ? 'border-primary bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:bg-muted hover:text-foreground',
        suggested && 'border-2 border-dashed border-foreground text-foreground'
      )}
    >
      {children}
    </button>
  );
}
