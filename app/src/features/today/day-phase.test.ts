import { describe, expect, it } from 'vitest';

import { dayPhase, greeting, phaseAt, sunOn } from './day-phase';

const sunrise = new Date('2027-01-20T07:00:00Z');
const sunset = new Date('2027-01-20T17:00:00Z');
const at = (time: string) => phaseAt(new Date(`2027-01-20T${time}:00Z`), sunrise, sunset);

describe('phaseAt', () => {
  it('goes through the day', () => {
    expect(['03:00', '06:30', '07:59', '08:00', '12:00', '15:45', '17:34', '17:35', '23:00'].map((time) => at(time).phase)).toEqual([
      'night',
      'dawn',
      'dawn',
      'day',
      'day',
      'dusk',
      'dusk',
      'night',
      'night',
    ]);
  });

  it('moves the sun across the day and the moon across the night', () => {
    expect(at('12:00').progress).toBeCloseTo(0.5);
    expect(at('17:00').progress).toBeCloseTo(1);
    expect(at('00:00').progress).toBeCloseTo(0.5);
    expect(at('18:24').progress).toBeCloseTo(0.1);
  });
});

describe('sunOn', () => {
  it('uses the place in Settings', () => {
    const { sunrise: rise, sunset: set } = sunOn('2027-06-20', { timezone: 'Europe/London', latitude: 51.5, longitude: -0.12 });
    expect(rise.toISOString().slice(11, 13)).toBe('03');
    expect(set.toISOString().slice(11, 13)).toBe('20');
  });

  it('still gives a day where the sun does not rise', () => {
    const settings = { timezone: 'UTC', latitude: 78, longitude: 15 };
    expect(dayPhase(new Date('2027-01-01T12:00:00Z'), settings).progress).toBeGreaterThanOrEqual(0);
  });
});

it('greets by the clock of the zone', () => {
  const now = new Date('2027-01-20T16:30:00Z');
  expect(greeting(now, 'UTC')).toBe('Good afternoon');
  expect(greeting(now, 'Africa/Tunis')).toBe('Good evening');
});
