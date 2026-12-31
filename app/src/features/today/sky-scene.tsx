import type { ReactNode } from 'react';

import { arc } from '@/components/art/ring';
import type { Sky } from '@/features/weather/forecast';
import { cn } from '@/lib/utils';

import type { DayPhase, Phase } from './day-phase';

interface Palette {
  /** Top, two thirds down, horizon. White text sits on the first two: 4.5:1 or more on both. */
  sky: readonly [string, string, string];
  far: string;
  near: string;
}

const CLEAR: Record<Phase, Palette> = {
  night: { sky: ['#0b1030', '#1a2352', '#34407c'], far: '#161d45', near: '#0a0f26' },
  dawn: { sky: ['#3a3470', '#85476f', '#f0936a'], far: '#4e3464', near: '#2b2147' },
  day: { sky: ['#1b5a97', '#2f76b2', '#9ccbe8'], far: '#37806f', near: '#1c5a50' },
  dusk: { sky: ['#2c2c63', '#823b64', '#f07f45'], far: '#47295c', near: '#241a3c' },
};
const GREY: Record<Phase, Palette> = {
  night: { sky: ['#131724', '#232a3b', '#3a4358'], far: '#1b2130', near: '#0e111a' },
  dawn: { sky: ['#3c4056', '#5a566c', '#a58d8d'], far: '#434459', near: '#282a3b' },
  day: { sky: ['#43546a', '#5b6d83', '#a4b2bf'], far: '#465f66', near: '#2c4046' },
  dusk: { sky: ['#33364c', '#544c61', '#a07f77'], far: '#3b394e', near: '#242433' },
};

const STARS = [[48, 52], [40, 40], [34, 12], [46, 30], [58, 10], [63, 44], [71, 22], [88, 14], [93, 38], [14, 58], [52, 54]] as const;
const FALLING = Array.from({ length: 16 }, (_, index) => ({ left: (index * 37) % 100, top: (index * 29) % 60, delay: -((index * 53) % 100) / 100, slow: index % 3 }));

function Sun({ low }: { low: boolean }) {
  return (
    <svg viewBox="0 0 100 100" className="size-full overflow-visible" aria-hidden="true">
      <circle cx="50" cy="50" r="46" fill={low ? '#ffb27a' : '#ffe9a8'} opacity="0.18" />
      <g className="sky-turn" fill="none" stroke={low ? '#ff8a3d' : '#ffd35c'} strokeWidth="7" opacity="0.9">
        {[0, 1, 2, 3, 4, 5, 6].map((day) => (
          <path key={day} d={arc(36, day / 7 + 0.022, (day + 1) / 7 - 0.022)} />
        ))}
      </g>
      <circle cx="50" cy="50" r="24" fill={low ? '#ff7a26' : '#ffc633'} />
    </svg>
  );
}

const Moon = () => (
  <svg viewBox="0 0 100 100" className="size-full" aria-hidden="true">
    <circle cx="50" cy="50" r="42" fill="#dfe5ff" opacity="0.1" />
    <path d="M58 24a28 28 0 1 0 20 43a24 24 0 0 1-20-43z" fill="#e6eaff" />
  </svg>
);

const Cloud = ({ dark, className }: { dark: boolean; className: string }) => (
  <svg viewBox="0 0 120 50" aria-hidden="true" className={cn('absolute overflow-visible sky-drift', className)}>
    <path d="M24 48a18 18 0 0 1-1-36a24 24 0 0 1 45-3a19 19 0 0 1 29 13a13.5 13.5 0 0 1 2 26z" fill={dark ? '#c3cad8' : '#ffffff'} />
  </svg>
);

interface SkySceneProps {
  time: DayPhase;
  /** What it is doing outside; null when the weather is not known, which shows a clear sky. */
  sky: Sky | null;
  className?: string;
  children: ReactNode;
}

/**
 * The sky behind the Today header: the sun or moon where it really is on its way, over two hills, with the weather
 * outside. Everything is placed in percentages, so one drawing serves a phone and a wide window.
 */
export function SkyScene({ time, sky, className, children }: SkySceneProps) {
  const { phase, progress } = time;
  const covered = sky !== null && sky !== 'clear' && sky !== 'partly';
  const { sky: colors, far, near } = (covered ? GREY : CLEAR)[phase];
  // Which of the two is up: the sun crosses at dawn and dusk too, just low.
  const sun = phase === 'day' || (phase === 'dawn' && progress < 0.5) || (phase === 'dusk' && progress > 0.5);
  // Falling weather hides them; a grey sky or fog lets them glow through.
  const hidden = covered && sky !== 'cloudy' && sky !== 'fog';
  const clouds = sky === null || sky === 'clear' ? 0 : sky === 'partly' ? 2 : 4;
  return (
    <div className={cn('relative isolate overflow-hidden text-white', className)} style={{ background: `linear-gradient(${colors[0]}, ${colors[1]} 66%, ${colors[2]})` }}>
      <div aria-hidden="true" className="absolute inset-0 -z-10">
        {phase === 'night' && !covered
          ? STARS.map(([left, top], index) => (
              <span
                key={left}
                className="art-twinkle absolute rounded-full bg-white"
                style={{ left: `${left}%`, top: `${top}%`, width: index % 3 === 0 ? 3 : 2, height: index % 3 === 0 ? 3 : 2, animationDelay: `${index * -700}ms` }}
              />
            ))
          : null}
        <div
          className={cn('absolute size-24 -translate-x-1/2 -translate-y-1/2', covered && 'opacity-40', hidden && 'opacity-0')}
          style={{ left: `${60 + progress * 30}%`, top: `${74 - Math.sin(Math.PI * progress) * 46}%` }}
        >
          {sun ? <Sun low={phase !== 'day'} /> : <Moon />}
        </div>
        {clouds > 0 ? <Cloud dark={covered} className="top-[16%] left-[62%] w-32 opacity-55" /> : null}
        {clouds > 1 ? <Cloud dark={covered} className="top-[38%] left-[82%] w-24 opacity-40 [animation-delay:-9s]" /> : null}
        {clouds > 2 ? <Cloud dark className="top-[4%] left-[36%] w-28 opacity-25 [animation-delay:-4s]" /> : null}
        {clouds > 3 ? <Cloud dark className="top-[30%] left-[46%] w-36 opacity-20 [animation-delay:-13s]" /> : null}
        <svg viewBox="0 0 400 90" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-[38%] w-full">
          <path d="M0 52C50 20 96 22 146 44S250 70 300 38S380 22 400 30V90H0z" fill={far} />
          <path d="M0 74C60 50 120 56 180 68S310 84 400 54V90H0z" fill={near} />
        </svg>
        {sky === 'rain' || sky === 'storm'
          ? FALLING.map(({ left, top, delay, slow }) => (
              <span key={left} className="sky-fall absolute h-3.5 w-px bg-white/45" style={{ left: `${left}%`, top: `${top}%`, animationDelay: `${delay}s`, animationDuration: `${0.9 + slow * 0.15}s` }} />
            ))
          : null}
        {sky === 'snow'
          ? FALLING.map(({ left, top, delay, slow }) => (
              <span key={left} className="sky-fall absolute size-1 rounded-full bg-white/80" style={{ left: `${left}%`, top: `${top}%`, animationDelay: `${delay * 7}s`, animationDuration: `${6 + slow}s` }} />
            ))
          : null}
        {sky === 'fog'
          ? [44, 58, 72].map((top, index) => (
              <span key={top} className="sky-drift absolute left-[20%] h-3 w-[90%] rounded-full bg-white/15" style={{ top: `${top}%`, animationDelay: `${index * -6}s` }} />
            ))
          : null}
        {sky === 'storm' ? (
          <svg viewBox="0 0 30 50" className="absolute top-[34%] left-[72%] h-14">
            <path d="M17 0L2 27h10L8 50l20-31H17z" fill="#ffc633" />
          </svg>
        ) : null}
      </div>
      {children}
    </div>
  );
}
