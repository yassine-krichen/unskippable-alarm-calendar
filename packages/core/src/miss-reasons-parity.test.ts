import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { MISS_REASONS } from './misses';

describe('the Android alarm screen', () => {
  it('offers the same reasons, ids and labels, as the app', () => {
    const kotlin = readFileSync(
      new URL('../../../android/app/src/main/java/com/yassine/alarmcalendar/alarm/MissReasons.kt', import.meta.url),
      'utf8'
    );
    const reasons = [...kotlin.matchAll(/Reason\("([^"]+)", "([^"]+)", "([^"]+)"\)/g)].map(([, id, label, audience]) => ({
      id,
      label,
      for: audience,
    }));
    expect(reasons).toEqual(MISS_REASONS);
  });
});
