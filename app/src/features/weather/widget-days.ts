import { adviceFor } from './advice';
import { outHours, SKY_LABELS, type Forecast } from './forecast';

/** One entry per forecast day, as the home screen widget prints it. */
export function widgetDays(forecast: Forecast): Array<{ day: string; top: string; headline: string; tip: string }> {
  return forecast.days.flatMap((day) => {
    const out = outHours(day);
    if (out === null) return [];
    const advice = adviceFor(out);
    return [
      {
        day: day.day,
        top: `${SKY_LABELS[day.sky]} · ${Math.round(day.tempMax)}°/${Math.round(day.tempMin)}° · feels ${Math.round(out.feelsMin)} to ${Math.round(out.feelsMax)}°`,
        headline: advice.headline,
        tip: advice.tips[0] ?? 'No umbrella needed',
      },
    ];
  });
}
