import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

import { arc } from './ring';

/**
 * The app's drawings. One vocabulary, taken from the logo (docs/brand): days are rounded squares, time is a ring, all in
 * tints of the text color so they sit in both themes, and one orange thing per picture, the one that matters. They are
 * decoration: hidden from screen readers, and the words next to them say everything.
 */
export type IllustrationName =
  | 'calendar'
  | 'habits'
  | 'goals'
  | 'tasks'
  | 'shopping'
  | 'review'
  | 'week'
  | 'clear'
  | 'exams'
  | 'plan'
  | 'lock';

const Day = ({ x, y, size = 22, className = 'fill-foreground/12' }: { x: number; y: number; size?: number; className?: string }) => (
  <rect x={x} y={y} width={size} height={size} rx={size * 0.26} className={className} />
);
const Ground = ({ y = 122 }: { y?: number }) => <rect x="22" y={y} width="156" height="3" rx="1.5" className="fill-foreground/15" />;
const Tick = ({ x, y, className }: { x: number; y: number; className: string }) => (
  <path d={`M${x - 4} ${y}l3 3.2l5.6-6.6`} fill="none" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className={className} />
);

const SCENES: Record<IllustrationName, ReactNode> = {
  // A month of quiet days, and one that will not stay down.
  calendar: (
    <>
      <Ground />
      {[0, 1, 2, 3, 4].flatMap((column) =>
        [0, 1, 2].map((row) =>
          column === 3 && row === 0 ? null : <Day key={`${column}${row}`} x={38 + column * 26} y={40 + row * 26} className={row === 1 ? 'fill-foreground/20' : 'fill-foreground/12'} />
        )
      )}
      <g className="art-hop">
        <rect x="116" y="18" width="22" height="22" rx="5.7" className="fill-brand" transform="rotate(12 127 29)" />
        <path d="M146 16l5-6M150 25l8-3M140 9l1-7" strokeWidth="3" strokeLinecap="round" className="stroke-brand" />
      </g>
    </>
  ),
  // Days stacked into stairs.
  habits: (
    <>
      <Ground />
      {[1, 2, 3, 4].flatMap((height, column) =>
        Array.from({ length: height }, (_, row) => (
          <g key={`${column}${row}`} className="art-rise" style={{ animationDelay: `${(column + row) * 70}ms` }}>
            <Day x={48 + column * 27} y={96 - row * 26} className={column === 3 && row === 3 ? 'fill-brand' : row === height - 1 ? 'fill-foreground/40' : 'fill-foreground/12'} />
          </g>
        ))
      )}
    </>
  ),
  // A mountain, a trail of days up it, a flag on top.
  goals: (
    <>
      <path d="M26 122l44-58q6-8 12 0l14 18 20-32q6-9 12 0l46 72z" className="fill-foreground/12" />
      <path d="M103 71l13-21q6-9 12 0l14 22q-9 8-19 1-10 7-20-2z" className="fill-foreground/25" />
      {[[52, 112], [66, 101], [82, 97], [97, 88], [108, 74]].map(([x, y], index) => (
        <rect key={x} x={x} y={y} width="6" height="6" rx="1.7" className="fill-foreground/60 art-rise" style={{ animationDelay: `${index * 90}ms` }} />
      ))}
      <rect x="120.6" y="14" width="3" height="32" rx="1.5" className="fill-foreground/70" />
      <path d="M123.6 15h20q3 0 1.4 2.6L141 24l4 6.4q1.6 2.6-1.4 2.6h-20z" className="fill-brand art-wave" />
      <Ground />
    </>
  ),
  tasks: (
    <>
      <Ground />
      {[0, 1, 2].map((row) => (
        <g key={row} className="art-rise" style={{ animationDelay: `${row * 90}ms` }}>
          <rect x={48 + row * 4} y={26 + row * 32} width="100" height="26" rx="8" className="fill-foreground/10" />
          <circle cx={63 + row * 4} cy={39 + row * 32} r="7" className={row === 0 ? 'fill-brand' : 'fill-foreground/25'} />
          <rect x={77 + row * 4} y={36 + row * 32} width={[52, 38, 58][row]} height="6" rx="3" className="fill-foreground/25" />
          {row === 0 ? <Tick x={62.5} y={39.5} className="stroke-background" /> : null}
        </g>
      ))}
    </>
  ),
  shopping: (
    <>
      <Ground />
      <g className="art-rise">
        <Day x={70} y={38} size={24} className="fill-foreground/20" />
      </g>
      <g className="art-rise" style={{ animationDelay: '90ms' }}>
        <rect x="92" y="24" width="20" height="36" rx="6" className="fill-foreground/35" />
      </g>
      <g className="art-rise" style={{ animationDelay: '180ms' }}>
        <circle cx="124" cy="48" r="12" className="fill-brand" />
        <path d="M124 36q1-6 6-7" fill="none" strokeWidth="2.6" strokeLinecap="round" className="stroke-foreground/50" />
      </g>
      <path d="M54 60h92q6 0 5 6l-8 48q-1 8-9 8H66q-8 0-9-8l-8-48q-1-6 5-6z" className="fill-background" />
      <path d="M54 60h92q6 0 5 6l-8 48q-1 8-9 8H66q-8 0-9-8l-8-48q-1-6 5-6z" className="fill-foreground/15" />
      <path d="M78 76v28M100 76v28M122 76v28" strokeWidth="5" strokeLinecap="round" className="stroke-background" />
    </>
  ),
  // The moon over the seven days, the last one waiting for an answer.
  review: (
    <>
      <path d="M108 16a26 26 0 1 0 22 40a22 22 0 0 1-22-40z" className="fill-foreground/30" />
      {[[62, 26], [148, 30], [76, 58], [154, 62]].map(([x, y], index) => (
        <circle key={x} cx={x} cy={y} r={index % 2 === 0 ? 2.2 : 1.6} className="fill-foreground/50 art-twinkle" style={{ animationDelay: `${index * 500}ms` }} />
      ))}
      {[0, 1, 2, 3, 4, 5, 6].map((day) => (
        <g key={day}>
          <Day x={30 + day * 20.5} y={94} size={17} className={day === 6 ? 'fill-brand' : 'fill-foreground/15'} />
          {day < 6 ? <Tick x={38 + day * 20.5} y={102.5} className="stroke-foreground/50" /> : null}
        </g>
      ))}
      <Ground />
    </>
  ),
  week: (
    <>
      {[34, 52, 28, 64, 46, 78, 58].map((height, day) => (
        <rect key={day} x={34 + day * 19.5} y={118 - height} width="14" height={height} rx="4.5" className={cn('grow-y [transform-box:fill-box]', day === 5 ? 'fill-brand' : 'fill-foreground/18')} style={{ animationDelay: `${day * 60}ms` }} />
      ))}
      <Ground />
    </>
  ),
  // The week closed into a ring: nothing jumped out.
  clear: (
    <g transform="translate(42 12) scale(1.16)" fill="none" strokeWidth="13">
      {[0, 1, 2, 3, 4, 5, 6].map((day) => (
        <path key={day} d={arc(34, day / 7 + 0.012, (day + 1) / 7 - 0.012)} className={cn('art-rise', day === 0 ? 'stroke-brand' : 'stroke-foreground/18')} style={{ animationDelay: `${day * 60}ms` }} />
      ))}
    </g>
  ),
  exams: (
    <>
      <Ground />
      <rect x="52" y="100" width="96" height="20" rx="6" className="fill-foreground/30" />
      <rect x="60" y="78" width="84" height="20" rx="6" className="fill-foreground/15" />
      <rect x="54" y="56" width="80" height="20" rx="6" className="fill-foreground/22" />
      <path d="M116 56h11v27l-5.5-4.5-5.5 4.5z" className="fill-brand" />
      <path d="M66 107h40M74 85h34M68 63h30" strokeWidth="3" strokeLinecap="round" className="stroke-background" />
      <path d="M94 24l30 12-30 12-30-12z" className="fill-foreground/60 art-hop" />
    </>
  ),
  // A day laid out: blocks on a line, one being set down.
  plan: (
    <>
      <rect x="56" y="14" width="3" height="108" rx="1.5" className="fill-foreground/20" />
      {[22, 50, 78, 106].map((y) => (
        <circle key={y} cx="57.5" cy={y} r="4.5" className="fill-foreground/40" />
      ))}
      <rect x="72" y="14" width="76" height="18" rx="6" className="fill-foreground/15" />
      <rect x="72" y="70" width="58" height="18" rx="6" className="fill-foreground/15" />
      <rect x="72" y="98" width="76" height="18" rx="6" className="fill-foreground/22" />
      <rect x="78" y="42" width="66" height="18" rx="6" className="fill-brand art-hop" />
    </>
  ),
  lock: (
    <>
      <path d="M76 66V50a24 24 0 0 1 48 0v16" fill="none" strokeWidth="11" strokeLinecap="round" className="stroke-foreground/25" />
      <rect x="62" y="62" width="76" height="60" rx="16" className="fill-foreground/18" />
      <circle cx="100" cy="87" r="9" className="fill-brand" />
      <rect x="96.5" y="90" width="7" height="17" rx="3.5" className="fill-brand" />
    </>
  ),
};

export function Illustration({ name, className }: { name: IllustrationName; className?: string }) {
  return (
    <svg viewBox="0 0 200 132" aria-hidden="true" className={cn('h-32 w-auto overflow-visible', className)}>
      {SCENES[name]}
    </svg>
  );
}

/** An empty screen or section: a drawing, what is missing, and what to do about it. */
export function EmptyState({ art, title, children, action, compact = false, className }: {
  art: IllustrationName;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 text-center', compact ? 'py-6' : 'flex-1 py-12', className)}>
      <Illustration name={art} className={compact ? 'h-24' : undefined} />
      <h2 className={compact ? 'text-base font-medium' : 'text-lg font-semibold tracking-tight'}>{title}</h2>
      {children === undefined ? null : <p className="max-w-sm text-sm text-muted-foreground">{children}</p>}
      {action}
    </div>
  );
}
