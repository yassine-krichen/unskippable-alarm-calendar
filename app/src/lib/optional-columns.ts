import { OptionalColumns } from '@alarm-calendar/core';
import { create } from 'zustand';

/** Optional columns found missing in this session, as 'table.column'. */
const useMissingColumns = create<{ missing: readonly string[] }>(() => ({ missing: [] }));

/** The optional columns of one table; what is found missing hides the controls that need it (useHasColumn). */
export function optionalColumnsOf(table: string, base: string, optional: readonly string[]): OptionalColumns {
  return new OptionalColumns(base, optional, (column) =>
    useMissingColumns.setState((state) => ({ missing: [...state.missing, `${table}.${column}`] }))
  );
}

/** False once the database turned out not to have the column yet (its migration is not pushed). */
export function hasColumn(table: string, column: string): boolean {
  return !useMissingColumns.getState().missing.includes(`${table}.${column}`);
}

export function useHasColumn(table: string, column: string): boolean {
  return useMissingColumns((state) => !state.missing.includes(`${table}.${column}`));
}

/** Test hook. */
export function resetMissingColumns(): void {
  useMissingColumns.setState({ missing: [] });
}
