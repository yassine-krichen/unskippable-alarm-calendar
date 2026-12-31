import { dayNumberFromDateString, prayerTimesOnDay, resolvePrayerConfig, type Settings } from '@alarm-calendar/core';

import { instantFromZoned, zonedDate, zonedParts } from '@/lib/zoned-time';

export type Phase = 'night' | 'dawn' | 'day' | 'dusk';

export interface DayPhase {
  phase: Phase;
  /** 0 to 1: how far the sun (or, at night, the moon) is along its way across the sky. */
  progress: number;
}

const MINUTE = 60_000;
const DAY = 86_400_000;
/** Around sunrise and sunset, in minutes: the sky colors before the sun is up and stays colored after it. */
const DAWN = { before: 45, after: 60 };
const DUSK = { before: 75, after: 35 };

export function phaseAt(now: Date, sunrise: Date, sunset: Date): DayPhase {
  const at = now.getTime();
  const rise = sunrise.getTime();
  const set = sunset.getTime();
  const up = at >= rise && at <= set;
  // Before sunrise it is still last night, which began at about the same time as this one will.
  const nightStart = at < rise ? set - DAY : set;
  const nightEnd = at < rise ? rise : rise + DAY;
  const progress = up ? (at - rise) / (set - rise) : (at - nightStart) / (nightEnd - nightStart);
  const phase =
    at >= rise - DAWN.before * MINUTE && at < rise + DAWN.after * MINUTE
      ? 'dawn'
      : at >= set - DUSK.before * MINUTE && at < set + DUSK.after * MINUTE
        ? 'dusk'
        : up
          ? 'day'
          : 'night';
  return { phase, progress: Math.min(1, Math.max(0, progress)) };
}

/** Today's sunrise and sunset at the place in Settings; six to six where the sun has no such times (far north). */
export function sunOn(day: string, settings: Pick<Settings, 'timezone' | 'latitude' | 'longitude'>): { sunrise: Date; sunset: Date } {
  try {
    const config = resolvePrayerConfig({ prayers_enabled: true, latitude: settings.latitude, longitude: settings.longitude });
    if (config !== null) {
      const times = prayerTimesOnDay(config, dayNumberFromDateString(day));
      return { sunrise: times.sunrise, sunset: times.maghrib };
    }
  } catch {
    // No sunrise or twilight there today.
  }
  return { sunrise: instantFromZoned(day, '06:00', settings.timezone), sunset: instantFromZoned(day, '18:00', settings.timezone) };
}

export function dayPhase(now: Date, settings: Pick<Settings, 'timezone' | 'latitude' | 'longitude'>): DayPhase {
  const { sunrise, sunset } = sunOn(zonedDate(now, settings.timezone), settings);
  return phaseAt(now, sunrise, sunset);
}

export function greeting(now: Date, tz: string): string {
  const hour = Number(zonedParts(now, tz).time.slice(0, 2));
  if (hour < 5) return 'Good night';
  if (hour < 12) return 'Good morning';
  return hour < 17 ? 'Good afternoon' : 'Good evening';
}
