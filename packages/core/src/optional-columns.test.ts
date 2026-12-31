import { describe, expect, it } from 'vitest';

import { OptionalColumns } from './optional-columns';

const missing = (column: string) => ({ data: null, error: { code: '42703', message: `column events.${column} does not exist` } });

describe('OptionalColumns', () => {
  it('drops one missing column after another and remembers them', async () => {
    const found: string[] = [];
    const table = new OptionalColumns('id', ['level', 'skippable'], (column) => found.push(column));
    const asked: string[] = [];
    const result = await table.run<{ data: number[] | null; error: { code: string; message: string } | null }>((columns) => {
      asked.push(columns);
      if (/level/.test(columns)) return Promise.resolve(missing('level'));
      if (/skippable/.test(columns)) return Promise.resolve(missing('skippable'));
      return Promise.resolve({ data: [1], error: null });
    });
    expect(result.data).toEqual([1]);
    expect(asked).toEqual(['id, level, skippable', 'id, skippable', 'id']);
    expect(found).toEqual(['level', 'skippable']);
    expect(table.strip({ id: 1, level: 'hard', skippable: true })).toEqual({ id: 1 });
  });

  it('passes every other error through, also one that only mentions the column', async () => {
    const table = new OptionalColumns('id', ['level']);
    const error = { code: '23514', message: 'violates check constraint on level' };
    expect((await table.run(() => Promise.resolve({ data: null, error }))).error).toBe(error);
    const unknown = { code: '42703', message: 'column events.levels_of does not exist' };
    expect((await table.run(() => Promise.resolve({ data: null, error: unknown }))).error).toBe(unknown);
    expect(table.has('level')).toBe(true);
  });
});
