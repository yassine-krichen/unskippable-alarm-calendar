import type { EventRow } from '@alarm-calendar/core';
import {
  AlarmClockIcon,
  BedIcon,
  BookOpenCheckIcon,
  BriefcaseIcon,
  DumbbellIcon,
  MoonStarIcon,
  SunriseIcon,
  UtensilsIcon,
  type LucideIcon,
} from 'lucide-react';

import { cn } from '@/lib/utils';

import { CategoryIcon } from './category-icon';
import { alarmCategoryOf } from './category-colors';

/** Matched against the title; the first hit wins, so the narrower words come first. */
const BY_TITLE: ReadonlyArray<[RegExp, LucideIcon]> = [
  [/\b(workout|gym|train(ing)?|pull-?ups?|push-?ups?|run(ning)?|sport)\b/i, DumbbellIcon],
  [/\b(wake|get up|nap over)\b/i, SunriseIcon],
  [/\b(sleep|bed|nap|wind down|lights off)\b/i, BedIcon],
  [/\b(breakfast|lunch|dinner|meal|eat)\b/i, UtensilsIcon],
  [/\b(quran|qur'an|dhikr|adhkar)\b/i, BookOpenCheckIcon],
  [/\b(work|career|review|deep work|class|study|meeting)\b/i, BriefcaseIcon],
];

export function glyphForTitle(title: string): LucideIcon {
  return BY_TITLE.find(([pattern]) => pattern.test(title))?.[1] ?? AlarmClockIcon;
}

/** The icon that says what kind of thing an alarm is, in every list of alarms. */
export function AlarmGlyph({ event, title, className }: { event?: EventRow; title: string; className?: string }) {
  if (event !== undefined && (event.kind === 'prayer' || event.kind === 'pre_prayer')) {
    return <MoonStarIcon aria-label="Prayer" className={cn('shrink-0', className)} />;
  }
  const category = event === undefined ? null : alarmCategoryOf(event);
  if (category !== null) return <CategoryIcon category={category} className={className} />;
  const Icon = glyphForTitle(title);
  return <Icon aria-hidden="true" className={cn('shrink-0', className)} />;
}
