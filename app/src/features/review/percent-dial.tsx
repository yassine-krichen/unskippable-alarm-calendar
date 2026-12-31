import { cn } from '@/lib/utils';

const RADIUS = 7;
const LENGTH = 2 * Math.PI * RADIUS;

/** A small ring filled as far as something was done. */
export function PercentDial({ percent, className }: { percent: number; className?: string }) {
  const full = percent >= 100;
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={cn('size-5', className)} fill="none" stroke="currentColor" strokeLinecap="round">
      <circle cx="10" cy="10" r={RADIUS} strokeWidth="2" className="opacity-25" />
      <circle
        cx="10"
        cy="10"
        r={RADIUS}
        strokeWidth="2.5"
        strokeLinecap="butt"
        transform="rotate(-90 10 10)"
        className="transition-[stroke-dashoffset] duration-300"
        style={{ strokeDasharray: LENGTH, strokeDashoffset: LENGTH * (1 - Math.min(100, percent) / 100) }}
      />
      {full ? <path d="M7 10.2 9.2 12.3 13 7.9" strokeWidth="2" strokeLinejoin="round" /> : null}
    </svg>
  );
}
