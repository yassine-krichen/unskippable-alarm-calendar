import { HABIT_MAX_WINDOW_DAYS, HABIT_MIN_SCORED, HABIT_WINDOW_DAYS, displayScore, habitDays, tierForScore, type HabitTier, type HabitsReport } from '@alarm-calendar/core';
import { ChevronRightIcon, HistoryIcon, InfoIcon } from 'lucide-react';
import { useState } from 'react';

import { Flame } from '@/components/art/flame';
import { ProgressRing } from '@/components/art/ring';
import { ResponsiveDialog } from '@/components/responsive-dialog';
import { Button } from '@/components/ui/button';
import { SuggestionCards } from '@/features/review/suggestion-cards';
import { cn } from '@/lib/utils';
import { formatDay, weekdayOfDate, weekdayShortName } from '@/lib/zoned-time';

import { weeksLabel } from './habit-view';
import { TierBadge } from './tier-badge';
import { RANKED_TIERS_DESCENDING, TIER_META } from './tier-meta';
import { TierMedal } from './tier-medal';

const MIN_WEEKS = weeksLabel(HABIT_WINDOW_DAYS);
const MAX_WEEKS = weeksLabel(HABIT_MAX_WINDOW_DAYS);
const STREAKS_SHOWN = 4;

/** '4 points to Gold', from the whole-number score shown. Null at the top. */
export function nextRankText(score: number): string | null {
  const shown = displayScore(score);
  const tier = tierForScore(shown);
  for (let target = shown + 1; target <= 100; target++) {
    const next: HabitTier = tierForScore(target);
    if (next !== tier) return `${target - shown} ${target - shown === 1 ? 'point' : 'points'} to ${TIER_META[next].label}`;
  }
  return null;
}

interface OverviewProps {
  report: HabitsReport;
  today: string;
  tz: string;
  openQada: number;
  onSelect: (eventId: string) => void;
}

/** How it is going, on one screen: the overall rank, the last seven days, the live streaks and what could change. */
export function HabitsOverview({ report, today, tz, openQada, onSelect }: OverviewProps) {
  const [explaining, setExplaining] = useState(false);
  const week = habitDays({ occurrences: report.habits.flatMap((habit) => habit.occurrences) }, today, 7, tz);
  const streaks = report.habits.filter((habit) => habit.currentStreak > 1).sort((a, b) => b.currentStreak - a.currentStreak);
  const unranked = report.habits.filter((habit) => habit.score === null).length;
  const score = report.overallScore;

  return (
    <div className="grid items-start gap-6 md:grid-cols-2">
      <section aria-label="Overall" className="flex flex-col gap-5 rounded-2xl border bg-card p-5 text-card-foreground">
        <div className="flex items-center gap-5">
          <ProgressRing share={(score ?? 0) / 100} label="Overall score" className="size-28" barClassName="stroke-brand">
            <span className="flex flex-col items-center leading-none">
              <span className="text-4xl font-semibold tracking-tight tabular-nums">{score === null ? '-' : displayScore(score)}</span>
              <span className="mt-1 text-xs text-muted-foreground">of 100</span>
            </span>
          </ProgressRing>
          <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
            <TierMedal tier={report.overallTier} className="size-10" />
            <p className="text-lg font-semibold">{TIER_META[report.overallTier].label}</p>
            <p className="text-sm text-muted-foreground">
              {score === null ? `A repeating alarm gets a rank after ${HABIT_MIN_SCORED} rings.` : (nextRankText(score) ?? 'As high as it goes')}
            </p>
          </div>
        </div>
        <ul aria-label="The last seven days, all habits together" className="grid grid-cols-7 gap-1">
          {week.map((day) => (
            <li key={day.day} className="flex flex-col items-center gap-1 text-xs text-muted-foreground">
              <ProgressRing share={day.share} label={`${formatDay(day.day)}: ${Math.round(day.share * 100)}% done`} width={14} className="size-8">
                {day.day === today ? <span aria-hidden="true" className="size-1.5 rounded-full bg-brand" /> : null}
              </ProgressRing>
              <span aria-hidden="true" className={cn(day.day === today && 'font-medium text-foreground')}>
                {weekdayShortName(weekdayOfDate(day.day))}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2">
          <p className="flex-1 text-sm text-muted-foreground">
            {unranked === 0 ? null : unranked === 1 ? '1 habit has no rank yet.' : `${unranked} habits have no rank yet.`}
          </p>
          <Button variant="ghost" size="sm" onClick={() => setExplaining(true)}>
            <InfoIcon data-icon="inline-start" />
            How ranks work
          </Button>
        </div>
      </section>

      <div className="flex flex-col gap-6">
        {openQada > 0 ? (
          <button
            type="button"
            onClick={() => onSelect('prayer')}
            className="flex min-h-12 w-full items-center gap-3 rounded-xl border px-4 py-2 text-left text-sm font-medium outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <HistoryIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="flex-1">{openQada === 1 ? '1 prayer to make up' : `${openQada} prayers to make up`}</span>
            <ChevronRightIcon aria-hidden="true" className="size-4 text-muted-foreground" />
          </button>
        ) : null}
        <section aria-label="Streaks" className="flex flex-col gap-3">
          <h2 className="font-medium">Streaks</h2>
          {streaks.length === 0 ? (
            <p className="flex items-center gap-3 text-sm text-muted-foreground">
              <Flame days={0} className="size-9" />
              No fire burning yet. Two in a row lights one.
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-2">
              {streaks.slice(0, STREAKS_SHOWN).map((habit) => (
                <li key={habit.eventId}>
                  <button
                    type="button"
                    onClick={() => onSelect(habit.eventId)}
                    className="flex w-full items-center gap-2.5 rounded-xl border bg-card p-3 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <Flame days={habit.currentStreak} className="size-9" />
                    <span className="min-w-0">
                      <span className="block text-xl leading-tight font-semibold tabular-nums">{habit.currentStreak}</span>
                      <span className="block truncate text-xs text-muted-foreground">{habit.title}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <SuggestionCards className="md:col-span-2" />

      <ResponsiveDialog open={explaining} onOpenChange={setExplaining} title="How ranks work" description="What a score counts, and what each rank takes.">
        <HowRanksWork />
      </ResponsiveDialog>
    </div>
  );
}

function HowRanksWork() {
  return (
    <>
      <ul className="flex flex-col gap-2">
        {RANKED_TIERS_DESCENDING.map((tier) => (
          <li key={tier} className="flex items-center gap-3 text-sm">
            <TierBadge tier={tier} className="w-28 justify-start" />
            <span className="text-muted-foreground">{TIER_META[tier].range}</span>
          </li>
        ))}
      </ul>
      <div className="flex max-w-prose flex-col gap-3 text-sm text-muted-foreground">
        <p>
          Only repeating alarms count, over the last {MIN_WEEKS}, or over five of their own repeats if that is longer (up to {MAX_WEEKS}). Done earns
          full credit, done partly earns its part, each snooze costs a little, and a miss counts double. Recent alarms weigh more.
        </p>
        <p>
          Cheat days, free skips, alarms a mode paused and alarms still inside their late window are left out. A streak is a run of done alarms; what is
          left out keeps it going without adding to it.
        </p>
        <p>
          The five daily prayers are one habit. Within 15 minutes of its time a prayer is full credit, later inside its time 80%, and made up after its
          time (qada) 50%. A prayer stays open until its time ends: Fajr at sunrise, Isha at Islamic midnight, the others at the next prayer.
        </p>
      </div>
    </>
  );
}
