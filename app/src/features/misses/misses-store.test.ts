import { beforeEach, describe, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({
  upsertError: null as { message: string; code?: string } | null,
  refusedEvent: null as string | null,
  sent: [] as unknown[],
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      upsert: (row: { event_id: string }) => {
        const error =
          row.event_id === server.refusedEvent ? { message: 'violates foreign key', code: '23503' } : server.upsertError;
        if (error === null) server.sent.push(row);
        return Promise.resolve({ error, status: error === null ? 201 : 404 });
      },
    }),
  },
}));

const miss = { userId: 'u', eventId: 'e', occurrenceAt: '2026-12-15T15:00:00.000Z', reason: 'work', note: null };

async function signedIn(userId: string) {
  const { useAuthStore } = await import('@/features/auth/auth-store');
  useAuthStore.setState({ session: { user: { id: userId } } as never });
  return import('./misses-store');
}

describe('misses outbox', () => {
  beforeEach(() => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    });
    vi.resetModules();
    server.upsertError = null;
    server.refusedEvent = null;
    server.sent = [];
  });

  it('keeps a record the server cannot take yet, and uploads it once it can', async () => {
    const store = await signedIn('u');
    server.upsertError = { message: "Could not find the table 'public.misses'" };
    await store.markNotDone(miss);
    expect(store.useMissesStore.getState()).toMatchObject({ waiting: 1 });
    expect(store.useMissesStore.getState().misses).toHaveLength(1);

    server.upsertError = null;
    await store.flushMisses();
    expect(server.sent).toHaveLength(1);
    expect(store.useMissesStore.getState()).toMatchObject({ waiting: 0 });
    expect(store.useMissesStore.getState().misses).toHaveLength(1);
  });

  it('drops a row refused for good without blocking the ones behind it', async () => {
    const store = await signedIn('u');
    server.upsertError = { message: 'offline' };
    await store.markNotDone({ ...miss, eventId: 'gone' });
    await store.markNotDone(miss);

    server.upsertError = null;
    server.refusedEvent = 'gone';
    await store.flushMisses();
    expect(server.sent).toHaveLength(1);
    expect(store.useMissesStore.getState()).toMatchObject({ waiting: 0 });
    expect(store.useMissesStore.getState().misses.map((row) => row.event_id)).toEqual(['e']);
  });

  it('keeps what was not uploaded through a sign-out, for the same account only', async () => {
    const store = await signedIn('u');
    server.upsertError = { message: 'offline' };
    await store.markNotDone(miss);
    store.resetMisses();

    server.upsertError = null;
    await signedIn('someone-else');
    await store.flushMisses();
    expect(server.sent).toHaveLength(0);

    await signedIn('u');
    await store.flushMisses();
    expect(server.sent).toHaveLength(1);
  });
});
