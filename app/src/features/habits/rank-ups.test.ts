import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { rankUps, readSeenRanks, writeSeenRanks } from './rank-ups';

const habit = (eventId: string, tier: 'unranked' | 'bronze' | 'silver' | 'gold' | 'diamond') => ({ eventId, title: eventId, tier });

describe('rankUps', () => {
  it('tells what rose, highest first', () => {
    const seen = { read: 'silver', gym: 'gold', nap: 'gold' } as const;
    expect(rankUps(seen, [habit('read', 'gold'), habit('gym', 'diamond'), habit('nap', 'silver')]).map((up) => `${up.eventId} ${up.from} ${up.to}`)).toEqual([
      'gym gold diamond',
      'read silver gold',
    ]);
  });

  it('is quiet the first time, on a new habit and on a first bronze', () => {
    expect(rankUps(null, [habit('read', 'gold')])).toEqual([]);
    expect(rankUps({}, [habit('read', 'gold')])).toEqual([]);
    expect(rankUps({ read: 'unranked' }, [habit('read', 'bronze')])).toEqual([]);
    expect(rankUps({ read: 'unranked' }, [habit('read', 'gold')])).toHaveLength(1);
  });
});

describe('the ranks seen on this device', () => {
  const store = new Map<string, string>();
  beforeEach(() => vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) }));
  afterEach(() => {
    vi.unstubAllGlobals();
    store.clear();
  });

  it('are kept for a habit that is not in the report right now', () => {
    writeSeenRanks({ read: 'gold' }, [habit('gym', 'silver')]);
    expect(readSeenRanks()).toEqual({ read: 'gold', gym: 'silver' });
  });

  it('ignore anything unreadable', () => {
    store.set('alarm-calendar.ranks', '{"read":"emperor","gym":"gold"}');
    expect(readSeenRanks()).toEqual({ gym: 'gold' });
    store.set('alarm-calendar.ranks', 'nonsense');
    expect(readSeenRanks()).toBeNull();
  });
});
