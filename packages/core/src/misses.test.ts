import { describe, expect, it } from 'vitest';

import { missReasonsFor, summarizeMisses, withoutMissed } from './misses';
import { PRAYER_LATER_MINUTES, prayerDeferralChoices, prayerTimesOnDay, prayerWindowEnd, resolvePrayerConfig } from './prayer-times';

const done = (done_at: string) => ({ event_id: 'e1', occurrence_at: '2026-12-15T15:00:00+00:00', done_at });
const miss = { event_id: 'e1', occurrence_at: '2026-12-15T15:00:00.000Z', created_at: '2026-12-15T16:00:00Z' };

describe('misses', () => {
  it('cancels a Done that was later marked as not done, whatever the instant format', () => {
    expect(withoutMissed([done('2026-12-15T15:01:00Z')], [miss])).toEqual([]);
  });

  it('counts a completion made after the miss (qada) again', () => {
    expect(withoutMissed([done('2026-12-15T20:00:00Z')], [miss])).toHaveLength(1);
  });

  it('offers janaba for prayers only', () => {
    expect(missReasonsFor(true).map((r) => r.id)).toContain('janaba');
    expect(missReasonsFor(false).map((r) => r.id)).not.toContain('janaba');
  });

  it('ranks reasons and alarms, inside the period only', () => {
    const at = (day: string, event_id: string, reason: string) => ({ event_id, reason, occurrence_at: `${day}T10:00:00Z` });
    const summary = summarizeMisses(
      [at('2026-12-01', 'a', 'work'), at('2026-12-02', 'a', 'work'), at('2026-12-03', 'b', 'tired'), at('2026-01-01', 'b', 'sick')],
      Date.parse('2026-11-01T00:00:00Z')
    );
    expect(summary.total).toBe(3);
    expect(summary.byReason).toEqual([{ id: 'work', count: 2 }, { id: 'tired', count: 1 }]);
    expect(summary.byEvent[0]).toEqual({ id: 'a', count: 2, topReason: 'work' });
  });
});

describe('prayer Later never runs into the next prayer (Ariana, a year)', () => {
  const config = resolvePrayerConfig({ prayers_enabled: true, latitude: 36.8625, longitude: 10.1956, fajr_angle: 18, isha_angle: 18, asr_factor: 1 })!;

  it('keeps every offered Maghrib Later at least 10 minutes before Isha', () => {
    const first = Math.floor(Date.parse('2026-01-01') / 86_400_000);
    for (let day = first; day < first + 365; day++) {
      const { maghrib, isha } = prayerTimesOnDay(config, day);
      const end = prayerWindowEnd(config, 'maghrib', maghrib, 'Africa/Tunis')!;
      expect(end.getTime()).toBe(isha.getTime());
      expect(prayerDeferralChoices(maghrib.getTime(), end.getTime(), maghrib.getTime(), false).laterMinutes).toContain(60);
      for (let now = maghrib.getTime(); now < end.getTime(); now += 5 * 60_000) {
        for (const minutes of prayerDeferralChoices(maghrib.getTime(), end.getTime(), now, false).laterMinutes) {
          expect(PRAYER_LATER_MINUTES).toContain(minutes);
          expect(now + minutes * 60_000).toBeLessThanOrEqual(isha.getTime() - 10 * 60_000);
        }
      }
    }
  });
});
