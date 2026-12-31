import { describe, expect, it } from 'vitest';

import { adviceFor, type OutHours } from './advice';
import { outHours, parseForecast } from './forecast';

const day: OutHours = { feelsMin: 20, feelsMax: 26, rainChance: 0, rainMm: 0, wind: 10, uv: 4 };

describe('adviceFor', () => {
  it('says T-shirt on a warm dry day, with no umbrella', () => {
    expect(adviceFor(day)).toEqual({ wear: 'tshirt', headline: 'T-shirt weather', umbrella: false, tips: [] });
  });

  it('asks for a coat when it feels cold, and a jacket in between', () => {
    expect(adviceFor({ ...day, feelsMin: 4, feelsMax: 11 }).wear).toBe('coat');
    expect(adviceFor({ ...day, feelsMin: 12, feelsMax: 17 }).wear).toBe('jacket');
    expect(adviceFor({ ...day, feelsMin: 11, feelsMax: 23 }).headline).toContain('jacket for morning and evening');
  });

  it('asks for an umbrella from 50% rain or 1 mm, and only mentions it from 30%', () => {
    expect(adviceFor({ ...day, rainChance: 60 }).umbrella).toBe(true);
    expect(adviceFor({ ...day, rainMm: 2 }).umbrella).toBe(true);
    const maybe = adviceFor({ ...day, rainChance: 35 });
    expect(maybe.umbrella).toBe(false);
    expect(maybe.tips[0]).toContain('Rain is possible');
  });
});

describe('parseForecast', () => {
  const body = {
    current: { temperature_2m: 27, apparent_temperature: 29.4, weather_code: 0, is_day: 1 },
    daily: {
      time: ['2026-12-15', '2026-12-16'],
      weather_code: [61, null],
      temperature_2m_max: [18, null],
      temperature_2m_min: [11, null],
      uv_index_max: [3, null],
    },
    hourly: {
      time: ['2026-12-15T06:00', '2026-12-15T09:00', '2026-12-15T18:00'],
      apparent_temperature: [5, 12, 15],
      precipitation_probability: [90, 20, 60],
      precipitation: [3, 0, 0.5],
      wind_speed_10m: [50, 10, 20],
    },
  };

  it('keeps the days that have values and judges only the hours a person is out', () => {
    const forecast = parseForecast(body)!;
    expect(forecast.days.map((item) => item.day)).toEqual(['2026-12-15']);
    expect(forecast.days[0]!.sky).toBe('rain');
    expect(outHours(forecast.days[0]!)).toMatchObject({ feelsMin: 12, feelsMax: 15, rainChance: 60, rainMm: 0.5, wind: 20 });
    expect(outHours(forecast.days[0]!, 17)).toMatchObject({ feelsMin: 15 });
  });

  it('is null for anything unusable', () => {
    expect(parseForecast(null)).toBeNull();
    expect(parseForecast({ error: true })).toBeNull();
  });
});
