import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { hashPin, isPin, matchesPin, waitAfterMs } from './pin';
import { shouldLock } from './use-auto-lock';

const store = new Map<string, string>();
const storage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
};

describe('the PIN', () => {
  it('is four digits', () => {
    expect(['1234', '0000'].every(isPin)).toBe(true);
    expect(['123', '12345', '12a4', '', '१२३४'].some(isPin)).toBe(false);
  });

  it('is kept salted and hashed, never as it is', async () => {
    const [a, b] = await Promise.all([hashPin('1234'), hashPin('1234')]);
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
    expect(JSON.stringify(a)).not.toContain('1234');
    expect(await matchesPin('1234', a)).toBe(true);
    expect(await matchesPin('1235', a)).toBe(false);
  });

  it('makes the wait after wrong tries grow, up to an hour', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 20].map((failures) => waitAfterMs(failures) / 1000)).toEqual([0, 0, 0, 30, 60, 300, 900, 3600, 3600]);
  });
});

describe('when it locks', () => {
  it('waits for the set time, or for leaving', () => {
    expect(shouldLock(4 * 60_000, 5, true)).toBe(false);
    expect(shouldLock(5 * 60_000, 5, false)).toBe(true);
    expect(shouldLock(0, 0, true)).toBe(true);
    expect(shouldLock(10 * 60_000, 0, false)).toBe(false);
  });
});

describe('the lock of this device', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('window', { localStorage: storage });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    store.clear();
  });
  const load = () => import('./lock-store');
  const NOW = Date.parse('2027-01-20T10:00:00Z');

  it('is locked at launch once there is a PIN', async () => {
    const first = await load();
    expect(first.useLockStore.getState().locked).toBe(false);
    expect(await first.setPin('1234')).toBe(true);
    expect(first.useLockStore.getState().locked).toBe(false);

    vi.resetModules();
    const next = await load();
    expect(next.useLockStore.getState().locked).toBe(true);
    expect(await next.tryPin('1234', NOW)).toBe('ok');
    next.unlock();
    expect(next.useLockStore.getState().locked).toBe(false);
  });

  it('makes wrong tries wait, also across a restart, and even for the right PIN', async () => {
    const first = await load();
    await first.setPin('1234');
    for (const pin of ['0000', '1111', '2222']) expect(await first.tryPin(pin, NOW)).toBe('wrong');
    vi.resetModules();
    const next = await load();
    expect(next.waitLeftMs(next.useLockStore.getState().record, NOW)).toBe(30_000);
    expect(await next.tryPin('1234', NOW + 29_000)).toBe('wait');
    expect(await next.tryPin('1234', NOW + 30_000)).toBe('ok');
    expect(next.useLockStore.getState().record?.failures).toBe(0);
  });

  it('never waits longer than its longest wait, whatever the clock says', async () => {
    const { setPin, tryPin, useLockStore, waitLeftMs } = await load();
    await setPin('1234');
    for (const pin of ['0000', '1111', '2222']) await tryPin(pin, NOW);
    expect(waitLeftMs(useLockStore.getState().record, NOW - 365 * 86_400_000)).toBe(30_000);
  });

  it('counts a try before its answer is known', async () => {
    const { setPin, tryPin } = await load();
    await setPin('1234');
    const pending = tryPin('0000', NOW);
    expect(JSON.parse(store.get('alarm-calendar.lock') ?? '{}')).toMatchObject({ failures: 1 });
    await pending;
  });

  it('keeps the other choices when the PIN changes, and forgets them all when it is taken off', async () => {
    const { setPin, updateLock, removeLock, useLockStore } = await load();
    await setPin('1234');
    updateLock({ lockAfterMin: 15, biometric: true });
    await setPin('4321');
    expect(useLockStore.getState().record).toMatchObject({ lockAfterMin: 15, biometric: true });
    removeLock();
    expect(store.size).toBe(0);
    expect(useLockStore.getState()).toEqual({ record: null, locked: false });
  });

  it('is no lock at all when the stored one is unreadable, instead of one that cannot be opened', async () => {
    store.set('alarm-calendar.lock', '{"salt":"x"}');
    expect((await load()).useLockStore.getState()).toEqual({ record: null, locked: false });
  });
});
