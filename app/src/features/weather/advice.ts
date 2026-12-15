/**
 * Turns a day's forecast into what to do about it: what to wear, whether to take an umbrella, and how it
 * feels. Temperatures are "feels like" (apparent) Celsius, over the hours a person is out (07:00 to 21:00).
 */
export interface OutHours {
  feelsMin: number;
  feelsMax: number;
  /** Highest chance of rain, percent. */
  rainChance: number;
  /** Total rain expected, mm. */
  rainMm: number;
  /** Highest wind, km/h. */
  wind: number;
  uv: number;
}

export type Wear = 'tshirt' | 'light' | 'jacket' | 'coat';

export interface Advice {
  wear: Wear;
  /** The one line to act on. */
  headline: string;
  umbrella: boolean;
  /** Further things worth knowing, most important first. */
  tips: string[];
}

export function feelingWord(feels: number): string {
  if (feels >= 35) return 'Very hot';
  if (feels >= 28) return 'Hot';
  if (feels >= 23) return 'Warm';
  if (feels >= 18) return 'Mild';
  if (feels >= 13) return 'Cool';
  if (feels >= 7) return 'Cold';
  return 'Very cold';
}

function wearFor(min: number, max: number): { wear: Wear; headline: string } {
  if (max < 13 || min < 7) return { wear: 'coat', headline: 'Wear a coat' };
  if (max < 18) return { wear: 'jacket', headline: 'Wear a jacket' };
  if (min < 14) {
    return max >= 22
      ? { wear: 'light', headline: 'T-shirt by day, jacket for morning and evening' }
      : { wear: 'jacket', headline: 'Take a jacket' };
  }
  if (min < 19 && max < 24) return { wear: 'light', headline: 'T-shirt, with a light layer to put on' };
  return { wear: 'tshirt', headline: 'T-shirt weather' };
}

export function adviceFor(day: OutHours): Advice {
  const { wear, headline } = wearFor(day.feelsMin, day.feelsMax);
  const umbrella = day.rainChance >= 50 || day.rainMm >= 1;
  const tips: string[] = [];
  if (umbrella) tips.push(`Take an umbrella (${Math.round(day.rainChance)}% rain)`);
  else if (day.rainChance >= 30) tips.push(`Rain is possible (${Math.round(day.rainChance)}%): umbrella if you're out long`);
  if (day.wind >= 35) tips.push(umbrella ? 'Windy: a hooded jacket beats an umbrella' : 'Windy: something that stops the wind');
  if (day.feelsMax >= 32) tips.push('Drink water and stay in the shade from 12:00 to 16:00');
  else if (day.uv >= 7) tips.push('Strong sun: sunscreen or a cap');
  return { wear, headline, umbrella, tips };
}
