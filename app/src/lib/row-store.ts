import { create, type StoreApi, type UseBoundStore } from 'zustand';

import { createLatestRequestGuard } from '@/lib/latest-request';
import type { Result } from '@/lib/result';

interface Row {
  id: string;
  active: boolean;
  updated_at: string;
}

export interface RowStoreState<T> {
  rows: T[];
  /** 'unavailable': the database does not have this table yet (its migration is not pushed). */
  status: 'idle' | 'loading' | 'ready' | 'error' | 'unavailable';
}

/** What a fetch reports when the table itself is missing, so the screen can say so instead of "try again". */
export const TABLE_MISSING = 'table_missing';

export function isMissingTable(error: { code?: string }): boolean {
  return error.code === 'PGRST205' || error.code === '42P01';
}

export interface RowStore<T extends Row> {
  use: UseBoundStore<StoreApi<RowStoreState<T>>>;
  load: () => Promise<Result<T[]>>;
  /** The user's own save: replaces or adds the row, or drops it once it is deleted (active = false). */
  put: (row: T) => void;
  /** A realtime change. An older echo of a row already held is ignored. */
  applyRemote: (id: string, row: T | null) => void;
  reset: () => void;
}

/** The active rows of one table: loading, the user's own writes, and realtime changes that race a load. */
export function createRowStore<T extends Row>(fetchRows: () => Promise<Result<T[]>>): RowStore<T> {
  const use = create<RowStoreState<T>>(() => ({ rows: [], status: 'idle' }));
  const guard = createLatestRequestGuard();
  // Changes that arrive while a fetch is in flight are replayed over its result, so a response the server produced
  // before the change cannot put the older row back.
  const during = new Map<string, T | null>();
  let loads = 0;

  function merge(rows: T[], id: string, row: T | null): T[] {
    const others = rows.filter((existing) => existing.id !== id);
    if (row === null || !row.active) return others;
    const held = rows.find((existing) => existing.id === id);
    if (held !== undefined && Date.parse(held.updated_at) > Date.parse(row.updated_at)) return rows;
    return [...others, row];
  }

  function change(id: string, row: T | null): void {
    if (loads > 0) during.set(id, row);
    use.setState((state) => ({ rows: merge(state.rows, id, row) }));
  }

  return {
    use,
    async load() {
      if (use.getState().status !== 'ready') use.setState({ status: 'loading' });
      const isLatest = guard.begin();
      loads += 1;
      const result = await fetchRows();
      loads -= 1;
      if (isLatest()) {
        if (result.data) {
          let rows = result.data;
          for (const [id, row] of during) rows = merge(rows, id, row);
          use.setState({ rows, status: 'ready' });
        } else if (result.error === TABLE_MISSING) {
          use.setState({ rows: [], status: 'unavailable' });
        } else if (use.getState().status !== 'ready') {
          use.setState({ status: 'error' });
        }
      }
      if (loads === 0) during.clear();
      return result;
    },
    put: (row) => change(row.id, row),
    applyRemote: change,
    reset() {
      guard.invalidate();
      during.clear();
      use.setState({ rows: [], status: 'idle' });
    },
  };
}
