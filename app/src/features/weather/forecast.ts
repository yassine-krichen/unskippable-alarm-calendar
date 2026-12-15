import type { OutHours } from './advice';

/** Open-Meteo: free, no key, CORS open. https://open-meteo.com/en/docs */
export const WEATHER_ORIGIN = 'https://api.open-meteo.com';
export const FORECAST_DAYS = 16;
const FIRST_HOUR = 7;
const LAST_HOUR = 21;

export type Sky = 'clear' | 'partly' | 'cloudy' | 'fog' | 'rain' | 'storm' | 'snow';

export interface DayForecast {
  /** 'yyyy-MM-dd' in the user's zone. */
  day: string;
  sky: Sky;
  tempMin: number;
  tempMax: number;
  /** Per hour of the day, index = hour. */
  hours: Array<{ feels: number; rainChance: number; rainMm: number; wind: number }>;
  uv: number;
}

export interface Forecast {
  current: { temp: number; feels: number; sky: Sky; isDay: boolean } | null;
  days: DayForecast[];
}

/** WMO weather codes, as Open-Meteo reports them. */
export function skyOf(code: number): Sky {
  if (code === 0 || code === 1) return 'clear';
  if (code === 2) return 'partly';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 95) return 'storm';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 51) return 'rain';
  return 'cloudy';
}

export const SKY_LABELS: Record<Sky, string> = {
  clear: 'Clear sky',
  partly: 'Partly cloudy',
  cloudy: 'Cloudy',
  fog: 'Fog',
  rain: 'Rain',
  storm: 'Thunderstorm',
  snow: 'Snow',
};

export function forecastUrl(latitude: number, longitude: number, timezone: string): string {
  const query = new URLSearchParams({
    latitude: latitude.toFixed(3),
    longitude: longitude.toFixed(3),
    timezone,
    forecast_days: String(FORECAST_DAYS),
    current: 'temperature_2m,apparent_temperature,weather_code,is_day',
    hourly: 'apparent_temperature,precipitation_probability,precipitation,wind_speed_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,uv_index_max',
  });
  return `${WEATHER_ORIGIN}/v1/forecast?${query.toString()}`;
}

const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/** The response is external input: anything unusable yields null, or leaves that day out. */
export function parseForecast(body: unknown): Forecast | null {
  const root = record(body);
  const daily = record(root.daily);
  const hourly = record(root.hourly);
  const hourTimes = list(hourly.time);
  const days: DayForecast[] = [];
  list(daily.time).forEach((value, index) => {
    if (typeof value !== 'string') return;
    const temp = list(daily.temperature_2m_max)[index];
    const hours: DayForecast['hours'] = [];
    hourTimes.forEach((time, i) => {
      if (typeof time !== 'string' || !time.startsWith(value)) return;
      const feels = list(hourly.apparent_temperature)[i];
      if (typeof feels !== 'number') return;
      hours[Number(time.slice(11, 13))] = {
        feels,
        rainChance: num(list(hourly.precipitation_probability)[i]),
        rainMm: num(list(hourly.precipitation)[i]),
        wind: num(list(hourly.wind_speed_10m)[i]),
      };
    });
    // The last days of the horizon can come without values: leave them out rather than showing zeros.
    if (typeof temp !== 'number' || hours.length === 0) return;
    days.push({
      day: value,
      sky: skyOf(num(list(daily.weather_code)[index])),
      tempMax: temp,
      tempMin: num(list(daily.temperature_2m_min)[index]),
      uv: num(list(daily.uv_index_max)[index]),
      hours,
    });
  });
  if (days.length === 0) return null;
  const current = record(root.current);
  return {
    current:
      typeof current.temperature_2m === 'number'
        ? {
            temp: current.temperature_2m,
            feels: num(current.apparent_temperature),
            sky: skyOf(num(current.weather_code)),
            isDay: current.is_day !== 0,
          }
        : null,
    days,
  };
}

/** What the day holds while out, from `fromHour` on (today: what is still to come). Null when no hour is left. */
export function outHours(day: DayForecast, fromHour: number = FIRST_HOUR): OutHours | null {
  const start = Math.min(Math.max(fromHour, FIRST_HOUR), LAST_HOUR);
  const hours = day.hours.slice(start, LAST_HOUR + 1).filter((hour) => hour !== undefined);
  if (hours.length === 0) return null;
  return {
    feelsMin: Math.min(...hours.map((hour) => hour.feels)),
    feelsMax: Math.max(...hours.map((hour) => hour.feels)),
    rainChance: Math.max(...hours.map((hour) => hour.rainChance)),
    rainMm: hours.reduce((sum, hour) => sum + hour.rainMm, 0),
    wind: Math.max(...hours.map((hour) => hour.wind)),
    uv: day.uv,
  };
}
