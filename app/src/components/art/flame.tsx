import { cn } from '@/lib/utils';

/** A streak as a fire: cold at zero, a spark for a few days, a real flame from a week on. */
export function Flame({ days, className }: { days: number; className?: string }) {
  const lit = days > 0;
  const size = days >= 7 ? 1 : days >= 3 ? 0.85 : 0.7;
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={cn('shrink-0 overflow-visible', className)}>
      <g className={lit ? 'art-flicker' : undefined} style={{ transformOrigin: '24px 44px' }}>
        <g transform={`translate(${24 - 24 * size} ${44 - 44 * size}) scale(${size})`}>
          <path
            d="M24 3c2 8 14 13 14 26a14 14 0 0 1-28 0c0-6 3-9 5-13c1 4 3 5 5 6c-1-7 0-13 4-19z"
            className={lit ? 'fill-brand' : 'fill-foreground/15'}
          />
          <path d="M24 24c1 5 7 7 7 12.5a7 7 0 0 1-14 0c0-5 5-7 7-12.5z" className={lit ? 'fill-amber-300' : 'fill-foreground/10'} />
        </g>
      </g>
    </svg>
  );
}
