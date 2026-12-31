import { describe, expect, it } from 'vitest';

import { alarmLevelOf, defaultAlarmLevel, isFreelySkippable } from './alarm-levels';

describe('defaultAlarmLevel', () => {
  it.each([
    [{ title: 'Fajr', kind: 'prayer' as const }, 'hard'],
    [{ title: 'Fajr in 15 minutes', kind: 'pre_prayer' as const }, 'normal'],
    [{ title: 'Exam: Algebra', exam_role: 'exam' as const }, 'hard'],
    [{ title: 'Revise Algebra, 2 days to go', exam_role: 'session' as const }, 'normal'],
    [{ title: 'Wake up' }, 'hard'],
    [{ title: 'WAKE-UP call' }, 'hard'],
    [{ title: 'Time to wake' }, 'hard'],
    [{ title: 'Waking up slowly' }, 'hard'],
    [{ title: 'Wake up from nap' }, 'hard'],
    [{ title: 'Nap' }, 'soft'],
    [{ title: 'Power naps' }, 'soft'],
    [{ title: 'Napkins for the party' }, 'normal'],
    [{ title: 'Awake study group' }, 'normal'],
    [{ title: 'Take medication' }, 'normal'],
  ])('%o is %s', (event, level) => {
    expect(defaultAlarmLevel(event)).toBe(level);
  });

  it('follows the chosen level and ignores one it does not know', () => {
    expect(alarmLevelOf({ title: 'Nap', alarm_level: 'hard' })).toBe('hard');
    expect(alarmLevelOf({ title: 'Nap', alarm_level: null })).toBe('soft');
    expect(alarmLevelOf({ title: 'Nap', alarm_level: 'loud' as never })).toBe('soft');
  });
});

describe('isFreelySkippable', () => {
  it('is a soft alarm or one marked fine to skip, never a prayer', () => {
    expect(isFreelySkippable({ title: 'Nap' })).toBe(true);
    expect(isFreelySkippable({ title: 'Stretch', skippable: true })).toBe(true);
    expect(isFreelySkippable({ title: 'Stretch' })).toBe(false);
    expect(isFreelySkippable({ title: 'Asr', kind: 'prayer', skippable: true, alarm_level: 'soft' })).toBe(false);
  });
});
