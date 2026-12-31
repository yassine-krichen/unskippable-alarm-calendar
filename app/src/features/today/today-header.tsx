import type { Settings } from '@alarm-calendar/core';
import { BellRingIcon, ChevronDownIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { SKY_LABELS, type Forecast } from '@/features/weather/forecast';
import { cn } from '@/lib/utils';
import { formatDay, zonedDate } from '@/lib/zoned-time';

import { dayPhase, greeting } from './day-phase';
import { SkyScene } from './sky-scene';

interface TodayHeaderProps {
  settings: Settings;
  now: Date;
  forecast: Forecast | null;
  /** Phone only: the weather line opens the whole forecast of the day. */
  weather?: { open: boolean; onToggle: () => void };
  className?: string;
  /** What sits over the hills: the next alarm. */
  children: ReactNode;
}

/** The top of Today: the sky as it is outside, a greeting, the date and the weather in one line. */
export function TodayHeader({ settings, now, forecast, weather, className, children }: TodayHeaderProps) {
  const tz = settings.timezone;
  const current = forecast?.current ?? null;
  const line = current === null ? null : `${Math.round(current.temp)}°, ${SKY_LABELS[current.sky].toLowerCase()}`;
  return (
    <SkyScene time={dayPhase(now, settings)} sky={current?.sky ?? null} className={cn('flex flex-col justify-between gap-10 px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-4 sm:px-6', className)}>
      <header className="flex flex-col items-start gap-0.5">
        <h1 className="text-2xl font-semibold tracking-tight">{greeting(now, tz)}</h1>
        <p className="text-sm">{formatDay(zonedDate(now, tz))}</p>
        {line === null ? null : weather === undefined ? (
          <p className="text-sm tabular-nums">{line}</p>
        ) : (
          <button
            type="button"
            aria-expanded={weather.open}
            onClick={weather.onToggle}
            className="-ml-2 flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-white/60"
          >
            {line}
            <ChevronDownIcon aria-hidden="true" className={cn('size-4 transition-transform', weather.open && 'rotate-180')} />
          </button>
        )}
      </header>
      {children}
    </SkyScene>
  );
}

interface NextAlarmCardProps {
  time: string;
  title: string;
  /** 'Today, in 2h 10m'. */
  when: string;
  glyph: ReactNode;
  onOpen: () => void;
}

export function NextAlarmCard({ time, title, when, glyph, onOpen }: NextAlarmCardProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-4 rounded-2xl bg-card/95 px-4 py-3 text-left text-card-foreground shadow-lg outline-none transition-[background-color,transform] hover:bg-card focus-visible:ring-3 focus-visible:ring-white/70 active:scale-[0.99]"
    >
      <span className="text-4xl font-semibold tracking-tight tabular-nums">{time}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5 text-base font-medium">
          {glyph}
          <span className="truncate">{title}</span>
        </span>
        <span className="text-sm text-muted-foreground tabular-nums">
          <span className="sr-only">Next alarm: </span>
          {when}
        </span>
      </span>
      <BellRingIcon aria-hidden="true" className="size-5 shrink-0 text-brand" />
    </button>
  );
}

export function NothingNext() {
  return <p className="rounded-2xl bg-card/95 px-4 py-4 text-sm text-card-foreground shadow-lg">Nothing rings in the next two weeks.</p>;
}
