import { beforeEach, describe, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({ upsertError: null as { message: string } | null, sent: [] as unknown[] }));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      upsert: (rows: unknown[]) => {
        if (server.upsertError === null) server.sent.push(...rows);
        return Promise.resolve({ error: server.upsertError });
      },
    }),
  },
}));

const miss = { userId: 'u', eventId: 'e', occurrenceAt: '2026-12-15T15:00:00.000Z', reason: 'work', note: null };

describe('misses outbox', () => {
  beforeEach(() => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    });
    vi.resetModules();
    server.upsertError = null;
    server.sent = [];
  });

  it('keeps a record the server cannot take yet, and uploads it once it can', async () => {
    const store = await import('./misses-store');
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
});
