import type { Settings } from '@alarm-calendar/core';
import { ChevronDownIcon, HistoryIcon } from 'lucide-react';
import { useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { AddFab } from '@/features/app-shell/add-fab';
import { TodayChecklists } from '@/features/checklists/today-checklists';
import { AlarmGlyph } from '@/features/events/alarm-glyph';
import { EarlierList } from '@/features/misses/earlier-list';
import { ReviewPrompt } from '@/features/review/review-prompt';
import { useReviewEntries } from '@/features/review/use-review';
import { WeatherCard } from '@/features/weather/weather-card';
import { useForecast } from '@/features/weather/weather-store';
import { AgendaView } from '@/features/calendar/agenda-view';
import { AGENDA_DAYS } from '@/features/calendar/calendar-range';
import { useCalendarData } from '@/features/calendar/use-calendar-data';
import { EventSheet } from '@/features/events/event-sheet';
import { FocusPanel, FocusStarter } from '@/features/focus/focus-panel';
import { useFocusStatus } from '@/features/focus/focus-store';
import { loadEvents, useEventsStore } from '@/features/events/events-store';
import { openQuickAdd } from '@/features/quick-add/quick-add-store';
import { LateTasks } from '@/features/tasks/late-tasks';
import { useEventSheet } from '@/features/events/use-event-sheet';
import { ModeChip } from '@/features/modes/mode-chip';
import { ModeDialog } from '@/features/modes/mode-dialog';
import { PassChip } from '@/features/passes/pass-chip';
import { PassDialog } from '@/features/passes/pass-dialog';
import { PermissionChip } from '@/features/permissions/permission-chip';
import { useSettingsStore } from '@/features/settings/settings-store';
import { UpdateBanner } from '@/features/updates/update-banner';
import { useIsPhoneLayout, useMediaQuery } from '@/hooks/use-media-query';
import { useNow } from '@/hooks/use-now';
import { cn } from '@/lib/utils';
import { formatDay, formatTimeInZone, zonedDate } from '@/lib/zoned-time';

import { findNextOccurrence, formatCountdown } from './next-alarm';
import { NextAlarmCard, NothingNext, TodayHeader } from './today-header';

/** Today and the two days after it; the rest is one tap away. */
const NEXT_DAYS = 3;

/**
 * The day at a glance: the sky and what rings next, then what wants an answer (focus, the review, what is late), then
 * what is still to come. The phone's home, in one column; a wide window puts the weather, the checklists and what
 * already rang beside the list.
 */
export function TodayPage() {
  const settings = useSettingsStore((state) => state.settings);
  return settings === null ? null : <TodayScreen settings={settings} />;
}

function TodayScreen({ settings }: { settings: Settings }) {
  const phone = useIsPhoneLayout();
  const now = useNow();
  const events = useEventsStore((state) => state.events);
  const eventsStatus = useEventsStore((state) => state.status);
  const [passDialogOpen, setPassDialogOpen] = useState(false);
  const [modeDialogOpen, setModeDialogOpen] = useState(false);
  const [weatherOpen, setWeatherOpen] = useState(false);
  const [allDays, setAllDays] = useState(false);
  const wide = useMediaQuery('(min-width: 1100px)');
  const sheet = useEventSheet(settings);

  const tz = settings.timezone;
  const today = zonedDate(now, tz);
  const data = useCalendarData('agenda', today, settings);
  const next = findNextOccurrence(data.allOccurrences, now);
  const focus = useFocusStatus();
  const { forecast } = useForecast(settings);
  const todays = data.allOccurrences.filter((item) => item.day === today);
  const rang = useReviewEntries(today, today) ?? [];
  const loading = eventsStatus === 'idle' || eventsStatus === 'loading';

  function openAlarm(eventId: string, key: string): void {
    sheet.openEdit(eventId, data.allOccurrences.find((item) => item.key === key) ?? null);
  }

  const actions = (
    <div className="grid auto-cols-fr grid-flow-col gap-2">
      <ModeChip block onOpen={() => setModeDialogOpen(true)} />
      <PassChip block onOpen={() => setPassDialogOpen(true)} />
      {focus !== null && focus.session === null ? <FocusStarter className="w-full" /> : null}
    </div>
  );
  // What wants an answer now, before anything that is only information.
  const urgent = (
    <>
      <FocusPanel status={focus} tz={tz} now={now} />
      <ReviewPrompt now={now} tz={tz} />
      <LateTasks now={now} tz={tz} />
      {data.skipped !== null ? (
        <p role="status" className="text-sm text-destructive">
          {data.skipped}
        </p>
      ) : null}
    </>
  );
  const checklists = <TodayChecklists day={today} tz={tz} now={now} events={events} occurrences={todays} />;
  const earlier =
    rang.length === 0 ? null : (
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
          <HistoryIcon aria-hidden="true" className="size-4" />
          Earlier today
          <span className="font-normal text-muted-foreground tabular-nums">{rang.length}</span>
          <ChevronDownIcon aria-hidden="true" className="ml-auto size-4 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <EarlierList entries={rang} tz={tz} />
      </details>
    );
  const days = allDays ? AGENDA_DAYS : NEXT_DAYS;
  const agenda = (
    <AgendaView
      forecast={forecast?.days}
      start={today}
      days={days}
      today={today}
      tz={tz}
      events={events}
      // What already rang today is under Earlier today.
      occurrences={data.occurrences.filter((item) => item.day !== today || item.start.getTime() > now.getTime())}
      hiddenCount={allDays ? data.hiddenInRange : 0}
      cheatDays={data.cheatDaySet}
      modeDays={data.modeDays}
      holidayDays={data.holidayDays}
      stretchDays={data.stretchDays}
      tasksByDay={data.tasksByDay}
      onEdit={openAlarm}
      onCreate={() => sheet.openCreate()}
      footer={
        next === null && data.occurrences.length === 0 ? undefined : (
        <Button variant="outline" className="w-full" onClick={() => setAllDays(!allDays)}>
          {allDays ? 'Show less' : 'Show the next two weeks'}
        </Button>
        )
      }
    />
  );
  const hero = (
    <TodayHeader
      settings={settings}
      now={now}
      forecast={forecast}
      weather={wide ? undefined : { open: weatherOpen, onToggle: () => setWeatherOpen(!weatherOpen) }}
      className={phone ? 'min-h-56' : 'mx-4 mt-4 min-h-64 rounded-2xl'}
    >
      {loading || eventsStatus === 'error' ? null : next === null ? (
        <NothingNext />
      ) : (
        <NextAlarmCard
          time={formatTimeInZone(next.start, tz)}
          title={next.title}
          when={`${next.day === today ? 'Today' : formatDay(next.day)}, ${formatCountdown(next.start.getTime() - now.getTime())}`}
          glyph={<AlarmGlyph event={events.find((event) => event.id === next.eventId)} title={next.title} className="size-4" />}
          onOpen={() => openAlarm(next.eventId, next.key)}
        />
      )}
    </TodayHeader>
  );

  return (
    <div className={cn('mx-auto flex min-h-[calc(100dvh-var(--tab-bar-h,0px))] w-full flex-col', wide ? 'max-w-6xl' : 'max-w-2xl')}>
      {hero}
      <UpdateBanner />
      <PermissionChip />

      {eventsStatus === 'error' ? (
        <div className="px-4 pt-3">
          <Alert variant="destructive">
            <AlertTitle>Couldn't load your alarms</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-2">
              Check your connection and try again.
              <Button variant="outline" size="sm" onClick={() => void loadEvents()}>
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        </div>
      ) : loading ? (
        <div className="flex flex-col gap-3 px-4 pt-3" aria-busy="true" aria-label="Loading alarms">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : wide ? (
        <div className="grid flex-1 grid-cols-[minmax(0,1fr)_22rem] items-start gap-6 px-4 py-4">
          <main className="flex flex-col gap-3">
            {urgent}
            <div className="-mx-6">{agenda}</div>
          </main>
          <aside className="flex flex-col gap-4 pb-8" aria-label="Today at a glance">
            {actions}
            <WeatherCard settings={settings} day={today} />
            {checklists}
            {earlier}
          </aside>
        </div>
      ) : (
        <main className="flex flex-1 flex-col">
          <div className="flex flex-col gap-3 px-4 pt-3">
            {weatherOpen ? <WeatherCard settings={settings} day={today} /> : null}
            {urgent}
            {actions}
            {checklists}
            {earlier}
          </div>
          {agenda}
        </main>
      )}

      {phone ? <AddFab label="Quick add" onClick={() => openQuickAdd('todo')} /> : null}

      <EventSheet target={sheet.target} settings={settings} onClose={sheet.close} />
      <PassDialog open={passDialogOpen} onOpenChange={setPassDialogOpen} />
      <ModeDialog open={modeDialogOpen} onOpenChange={setModeDialogOpen} />
    </div>
  );
}
