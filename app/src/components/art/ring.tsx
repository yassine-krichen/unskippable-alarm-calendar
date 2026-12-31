import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

const TURN = 2 * Math.PI;
const point = (radius: number, turn: number): string => `${50 + radius * Math.sin(turn * TURN)} ${50 - radius * Math.cos(turn * TURN)}`;

/** An arc on a 100 canvas, clockwise from the top; `from` and `to` are fractions of a turn. */
export function arc(radius: number, from: number, to: number): string {
  return `M${point(radius, from)}A${radius} ${radius} 0 ${to - from > 0.5 ? 1 : 0} 1 ${point(radius, to)}`;
}

/** The logo's ring as a frame: one segment per class given, with the gap of the mark between them. */
export function SegmentRing({ segments, width = 13, className, children }: { segments: readonly string[]; width?: number; className?: string; children?: ReactNode }) {
  const radius = 49 - width / 2;
  const step = 1 / segments.length;
  const gap = 5 / (TURN * radius);
  return (
    <span className={cn('relative inline-flex shrink-0 items-center justify-center', className)}>
      <svg viewBox="0 0 100 100" fill="none" strokeWidth={width} aria-hidden="true" className="absolute inset-0 size-full">
        {segments.map((segment, index) => (
          <path key={index} d={arc(radius, index * step + gap / 2, (index + 1) * step - gap / 2)} className={segment} />
        ))}
      </svg>
      {children}
    </span>
  );
}

/** How far along something is, as a ring that fills once when it appears. `share` is 0 to 1. */
export function ProgressRing({ share, label, width = 9, className, barClassName = 'stroke-foreground', children }: {
  share: number;
  label: string;
  width?: number;
  className?: string;
  barClassName?: string;
  children?: ReactNode;
}) {
  const filled = Math.min(1, Math.max(0, share));
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(filled * 100)}
      className={cn('relative inline-flex shrink-0 items-center justify-center', className)}
    >
      <svg viewBox="0 0 100 100" fill="none" strokeWidth={width} aria-hidden="true" className="absolute inset-0 size-full -rotate-90">
        <circle cx="50" cy="50" r={50 - width / 2} className="stroke-foreground/10" />
        {filled > 0 ? (
          <circle
            cx="50"
            cy="50"
            r={50 - width / 2}
            pathLength={1}
            strokeLinecap="round"
            strokeDasharray="1 1.1"
            strokeDashoffset={1 - filled}
            className={cn('ring-fill transition-[stroke-dashoffset] duration-700 ease-out', barClassName)}
          />
        ) : null}
      </svg>
      {children}
    </span>
  );
}
