import { describe, expect, it } from 'vitest';

import { fail, ok, type Result } from './result';
import { TABLE_MISSING, createRowStore } from './row-store';

interface Item {
  id: string;
  active: boolean;
  updated_at: string;
}
const item = (id: string, minute = 0, active = true): Item => ({ id, active, updated_at: `2027-01-01T00:${String(minute).padStart(2, '0')}:00Z` });

function setup() {
  const answers: Array<(result: Result<Item[]>) => void> = [];
  const store = createRowStore<Item>(() => new Promise((resolve) => answers.push(resolve)));
  return { store, answers, ids: () => store.use.getState().rows.map((row) => row.id).sort() };
}

describe('createRowStore', () => {
  it('replays what changed while a load was under way over its older answer', async () => {
    const { store, answers, ids } = setup();
    const loading = store.load();
    store.put(item('new', 5));
    store.applyRemote('gone', null);
    answers[0]?.(ok([item('old'), item('gone')]));
    await loading;
    expect(ids()).toEqual(['new', 'old']);
  });

  it('ignores an answer that a newer load overtook, and an older echo of a row', async () => {
    const { store, answers, ids } = setup();
    const first = store.load();
    const second = store.load();
    answers[1]?.(ok([item('b', 9)]));
    await second;
    answers[0]?.(ok([item('a')]));
    await first;
    expect(ids()).toEqual(['b']);
    store.applyRemote('b', item('b', 1));
    expect(store.use.getState().rows[0]?.updated_at).toContain('00:09');
  });

  it('drops a deleted row and tells a missing table from a failed load', async () => {
    const { store, answers, ids } = setup();
    store.put(item('a'));
    store.put(item('a', 2, false));
    expect(ids()).toEqual([]);
    const loading = store.load();
    answers[0]?.(fail(TABLE_MISSING));
    await loading;
    expect(store.use.getState().status).toBe('unavailable');
    const again = store.load();
    answers[1]?.(fail('offline'));
    await again;
    expect(store.use.getState().status).toBe('error');
  });
});
