import { UmbrellaIcon } from 'lucide-react';

import { adviceFor, type Wear } from './advice';
import { outHours, type DayForecast } from './forecast';
import { SkyArt } from './sky-art';

export const WEAR_SHORT: Record<Wear, string> = {
  tshirt: 'T-shirt',
  light: 'Light layer',
  jacket: 'Jacket',
  coat: 'Coat',
};

/** One line for a day in a list: the sky, the high and low, and what to take. */
export function DayWeather({ day }: { day: DayForecast }) {
  const out = outHours(day);
  if (out === null) return null;
  const advice = adviceFor(out);
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
      <SkyArt sky={day.sky} className="size-5" />
      {Math.round(day.tempMax)}°/{Math.round(day.tempMin)}° {WEAR_SHORT[advice.wear]}
      {advice.umbrella ? <UmbrellaIcon aria-label="Take an umbrella" className="size-3.5 text-(--sky-water)" /> : null}
    </span>
  );
}
