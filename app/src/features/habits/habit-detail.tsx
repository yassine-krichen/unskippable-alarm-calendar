import { HABIT_MIN_SCORED, displayScore, habitDays, type HabitStats } from '@alarm-calendar/core';
import { CheckIcon, ClockIcon, HistoryIcon, PauseIcon, PencilIcon, TicketIcon, XIcon, type LucideIcon } from 'lucide-react';

import { Flame } from '@/components/art/flame';
import { ProgressRing } from '@/components/art/ring';
import { Button } from '@/components/ui/button';

import { DayGrid, DayKey } from './day-strip';
import { unrankedProgress, weeksLabel } from './habit-view';
import { QadaList } from './qada-list';
import { TIER_META } from './tier-meta';
import { TierMedal } from './tier-medal';

const DETAIL_DAYS = 28;

interface HabitDetailProps {
  habit: HabitStats;
  today: string;
  tz: string;
  /** Opens the alarm; absent for the five prayers, which are one habit made of five alarms. */
  onEdit?: () => void;
}

/** Everything about one habit: its rank, its last four weeks, its streaks and what became of its rings. */
export function HabitDetail({ habit, today, tz, onEdit }: HabitDetailProps) {
  const prayer = habit.pooled === 'prayer';
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        <TierMedal tier={habit.tier} className="size-16" />
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold">{TIER_META[habit.tier].label}</p>
          <p className="text-sm text-muted-foreground">
            {habit.score === null
              ? `${unrankedProgress(habit)}. A rank needs ${HABIT_MIN_SCORED}${prayer ? ' days' : ''} in ${weeksLabel(habit.windowDays)}.`
              : `Over the last ${weeksLabel(habit.windowDays)}`}
          </p>
        </div>
        {habit.score === null ? null : (
          <ProgressRing share={habit.score / 100} label={`${habit.title} score`} className="size-16">
            <span className="text-lg font-semibold tabular-nums">{displayScore(habit.score)}</span>
          </ProgressRing>
        )}
      </div>

      <section aria-label="The last four weeks" className="flex flex-col gap-3">
        <DayGrid days={habitDays(habit, today, DETAIL_DAYS, tz)} />
        <DayKey />
      </section>

      <div className="flex items-center gap-3 rounded-xl border p-3">
        <Flame days={habit.currentStreak} className="size-11" />
        <p className="text-sm">
          <span className="block text-base font-semibold">{streakText(habit.currentStreak, prayer)}</span>
          <span className="text-muted-foreground tabular-nums">
            Best in {weeksLabel(habit.windowDays)}: {habit.bestStreak}
          </span>
        </p>
      </div>

      <dl className="grid grid-cols-3 gap-x-4 gap-y-3 text-sm">
        {habit.prayerTimings === undefined ? (
          <Stat icon={CheckIcon} label="Done" value={habit.done} />
        ) : (
          <>
            <Stat icon={CheckIcon} label="On time" value={habit.prayerTimings.onTime} />
            <Stat icon={ClockIcon} label="Late" value={habit.prayerTimings.late} />
            <Stat icon={HistoryIcon} label="Made up" value={habit.prayerTimings.qada} />
          </>
        )}
        <Stat icon={XIcon} label="Missed" value={habit.missed} />
        <Stat icon={TicketIcon} label="Excused" value={habit.excused} />
        {habit.paused > 0 ? <Stat icon={PauseIcon} label="Paused" value={habit.paused} /> : null}
      </dl>

      {prayer ? (
        <>
          <p className="text-sm text-muted-foreground">
            Fajr, Dhuhr, Asr, Maghrib and Isha together. A day counts when you prayed all of them within their time.
          </p>
          <QadaList />
        </>
      ) : null}
      {onEdit === undefined ? null : (
        <Button variant="outline" onClick={onEdit}>
          <PencilIcon data-icon="inline-start" />
          Edit this alarm
        </Button>
      )}
    </div>
  );
}

function streakText(streak: number, days: boolean): string {
  if (streak === 0) return 'No streak right now';
  return `${streak} ${days ? (streak === 1 ? 'day' : 'days') : streak === 1 ? 'time' : 'times'} in a row`;
}

/** The term comes first in the markup; the order of the grid shows the number above it. */
function Stat({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: number }) {
  return (
    <div className="flex flex-col">
      <dt className="order-2 flex items-center gap-1.5 text-muted-foreground">
        <Icon className="size-3.5" aria-hidden="true" />
        {label}
      </dt>
      <dd className="text-xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
