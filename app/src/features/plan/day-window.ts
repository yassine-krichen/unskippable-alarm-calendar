import { DEFAULT_DAY_WINDOW, type DayWindow } from '@alarm-calendar/core';
import { z } from 'zod';

import { readDevicePreference, writeDevicePreference } from '@/lib/device-preference';

const KEY = 'alarm-calendar.day-window';
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const schema = z.object({ from: time, to: time, breakMin: z.number().int().min(0).max(60) });

/** The hours plans may use, remembered on this device. */
export function readDayWindow(): DayWindow {
  try {
    const parsed = schema.safeParse(JSON.parse(readDevicePreference(KEY) ?? 'null'));
    return parsed.success ? parsed.data : DEFAULT_DAY_WINDOW;
  } catch {
    return DEFAULT_DAY_WINDOW;
  }
}

/** False while a time is half typed. */
export function isUsableWindow(window: DayWindow): boolean {
  return schema.safeParse(window).success;
}

export function writeDayWindow(window: DayWindow): void {
  if (isUsableWindow(window)) writeDevicePreference(KEY, JSON.stringify(window));
}
