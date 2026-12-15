import { DEFAULT_PRAYER_SETTINGS, type Settings } from '@alarm-calendar/core';
import { useEffect } from 'react';
import { create } from 'zustand';

import { AlarmEngine } from '@/features/alarm-adapter/alarm-engine-plugin';
import { detectPlatform } from '@/lib/platform';

import { forecastUrl, parseForecast, type Forecast } from './forecast';
import { widgetDays } from './widget-days';

const STORAGE_KEY = 'alarm-calendar.forecast';
const FRESH_MS = 30 * 60 * 1000;
const RETRY_MS = 60 * 1000;

interface Cached {
  /** Place and zone the forecast is for. */
  place: string;
  fetchedAt: number;
  forecast: Forecast;
}

interface WeatherState {
  cached: Cached | null;
  failed: boolean;
}

function readCache(): Cached | null {
  try {
    const value = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? 'null') as Cached | null;
    return value !== null && Array.isArray(value.forecast?.days) ? value : null;
  } catch {
    return null;
  }
}

export const useWeatherStore = create<WeatherState>(() => ({ cached: readCache(), failed: false }));

let lastAttempt = 0;

/** Android only: the home screen widget shows these until the next refresh. */
function updateWidget(forecast: Forecast): void {
  if (detectPlatform() !== 'android') return;
  AlarmEngine.setWeatherWidget({ days: widgetDays(forecast) }).catch(() => undefined);
}

export async function loadForecast(
  latitude: number,
  longitude: number,
  timezone: string,
  now: number = Date.now()
): Promise<void> {
  const place = `${latitude},${longitude},${timezone}`;
  const { cached } = useWeatherStore.getState();
  if (cached?.place === place && now - cached.fetchedAt < FRESH_MS) return;
  if (now - lastAttempt < RETRY_MS && cached?.place === place) return;
  lastAttempt = now;
  try {
    const response = await fetch(forecastUrl(latitude, longitude, timezone), { signal: AbortSignal.timeout(10_000) });
    const forecast = response.ok ? parseForecast(await response.json()) : null;
    if (forecast === null) throw new Error(`Unusable forecast response (${response.status})`);
    const next = { place, fetchedAt: now, forecast };
    useWeatherStore.setState({ cached: next, failed: false });
    updateWidget(forecast);
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Kept in memory.
    }
  } catch (error) {
    console.warn('Could not load the weather:', error instanceof Error ? error.message : 'unknown');
    useWeatherStore.setState({ failed: true });
  }
}

/** The forecast for the location set in Settings (the one the prayer times use); refreshed when stale. */
export function useForecast(settings: Settings): { forecast: Forecast | null; fetchedAt: number; failed: boolean } {
  const latitude = settings.latitude ?? DEFAULT_PRAYER_SETTINGS.latitude;
  const longitude = settings.longitude ?? DEFAULT_PRAYER_SETTINGS.longitude;
  const { timezone } = settings;
  const cached = useWeatherStore((state) => state.cached);
  const failed = useWeatherStore((state) => state.failed);

  useEffect(() => {
    const load = (): void => void loadForecast(latitude, longitude, timezone);
    load();
    document.addEventListener('visibilitychange', load);
    window.addEventListener('online', load);
    return () => {
      document.removeEventListener('visibilitychange', load);
      window.removeEventListener('online', load);
    };
  }, [latitude, longitude, timezone]);

  const usable = cached?.place === `${latitude},${longitude},${timezone}` ? cached : null;
  return { forecast: usable?.forecast ?? null, fetchedAt: usable?.fetchedAt ?? 0, failed };
}
