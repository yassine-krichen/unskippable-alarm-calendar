import type { Settings } from '@alarm-calendar/core';
import { UmbrellaIcon, ShirtIcon } from 'lucide-react';

import { useNow } from '@/hooks/use-now';
import { cn } from '@/lib/utils';
import { addDays, formatDay, zonedDate, zonedParts } from '@/lib/zoned-time';

import { adviceFor, feelingWord } from './advice';
import { outHours, SKY_LABELS } from './forecast';
import { SkyArt } from './sky-art';
import { useForecast } from './weather-store';

const degrees = (value: number): string => `${Math.round(value)}°`;

/**
 * The weather of one day as something to act on: what it feels like, what to wear, whether to take an
 * umbrella. Today also shows now, and judges only the hours still to come; late in the evening it moves to
 * tomorrow. Shows nothing for a day outside the forecast.
 */
export function WeatherCard({ settings, day, className }: { settings: Settings; day: string; className?: string }) {
  const now = useNow();
  const { forecast, failed } = useForecast(settings);
  const tz = settings.timezone;
  const today = zonedDate(now, tz);
  const hour = Number(zonedParts(now, tz).time.slice(0, 2));
  const evening = day === today && hour >= 21;
  const shownDay = evening ? addDays(today, 1) : day;
  const found = forecast?.days.find((item) => item.day === shownDay);

  if (forecast === null) {
    return failed ? (
      <p role="status" className={cn('text-sm text-muted-foreground', className)}>
        No weather right now. It comes back with the connection.
      </p>
    ) : null;
  }
  if (found === undefined) return null;
  const out = outHours(found, shownDay === today ? hour : undefined);
  if (out === null) return null;
  const advice = adviceFor(out);
  const current = shownDay === today ? forecast.current : null;
  const sky = current?.sky ?? found.sky;

  return (
    <section
      aria-label={`Weather for ${shownDay === today ? 'today' : formatDay(shownDay)}`}
      className={cn('flex gap-3 rounded-xl border bg-card p-3 text-card-foreground', className)}
    >
      <SkyArt sky={sky} night={current !== null && !current.isDay} className="size-16" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-sm text-muted-foreground tabular-nums">
          {current !== null ? (
            <>
              <span className="text-2xl font-semibold text-foreground">{degrees(current.temp)}</span> feels{' '}
              {degrees(current.feels)}, {feelingWord(current.feels).toLowerCase()}
            </>
          ) : (
            <>
              <span className="font-medium text-foreground">{evening ? 'Tomorrow' : formatDay(shownDay)}</span>{' '}
              {SKY_LABELS[found.sky].toLowerCase()}, feels {degrees(out.feelsMin)} to {degrees(out.feelsMax)}
            </>
          )}
        </p>
        <p className="flex items-start gap-2 font-medium">
          <ShirtIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {advice.headline}
        </p>
        {advice.umbrella ? (
          <p className="flex items-start gap-2 font-medium">
            <UmbrellaIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-(--sky-water)" />
            {advice.tips[0]}
          </p>
        ) : null}
        {advice.tips.slice(advice.umbrella ? 1 : 0).map((tip) => (
          <p key={tip} className="text-sm text-muted-foreground">
            {tip}
          </p>
        ))}
        <p className="text-xs text-muted-foreground tabular-nums">
          {degrees(found.tempMin)} to {degrees(found.tempMax)} in {settings.location_label ?? 'your area'} · Open-Meteo
        </p>
      </div>
    </section>
  );
}
