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
import { PageHeader } from '@/features/app-shell/page-header';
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
import { useIsPhoneLayout } from '@/hooks/use-media-query';
import { useNow } from '@/hooks/use-now';
import { formatDay, formatTimeInZone, zonedDate } from '@/lib/zoned-time';

import { findNextOccurrence, formatCountdown } from './next-alarm';

/**
 * What rings next, the mode and pass chips, focus, what is late, any update or permission notice, and the next two
 * weeks as a list. The phone's home; a section of the desktop layout, whose home is the calendar.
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

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-var(--tab-bar-h,0px))] w-full max-w-2xl flex-col">
      <PageHeader title="Today" tabRoot />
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
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <>
          {next !== null ? (
            <div className="px-4 pt-3">
              <button
                type="button"
                onClick={() => openAlarm(next.eventId, next.key)}
                className="flex w-full items-center gap-4 rounded-xl border bg-card px-4 py-3 text-left text-card-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span className="text-4xl font-semibold tracking-tight tabular-nums">{formatTimeInZone(next.start, tz)}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-xs text-muted-foreground">Next alarm</span>
                  <span className="flex min-w-0 items-center gap-1.5 text-base font-medium">
                    <AlarmGlyph event={events.find((event) => event.id === next.eventId)} title={next.title} className="size-4" />
                    <span className="truncate">{next.title}</span>
                  </span>
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {next.day === today ? 'Today' : formatDay(next.day)}, {formatCountdown(next.start.getTime() - now.getTime())}
                  </span>
                </span>
              </button>
            </div>
          ) : null}

          <div className="flex flex-wrap items-start gap-2 px-4 py-3">
            <ModeChip onOpen={() => setModeDialogOpen(true)} />
            <PassChip onOpen={() => setPassDialogOpen(true)} />
            {focus !== null && focus.session === null ? <FocusStarter /> : null}
          </div>

          <FocusPanel status={focus} tz={tz} now={now} className="px-4 pb-3" />

          <ReviewPrompt now={now} tz={tz} className="px-4 pb-3" />

          <LateTasks now={now} tz={tz} className="px-4 pb-3" />

          {data.skipped !== null ? (
            <p role="status" className="px-4 pb-2 text-sm text-destructive">
              {data.skipped}
            </p>
          ) : null}

          <WeatherCard settings={settings} day={today} className="mx-4 mb-3" />

          <TodayChecklists day={today} tz={tz} now={now} events={events} occurrences={todays} />

          {rang.length > 0 ? (
            <details className="group px-4 pb-1">
              <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
                <HistoryIcon aria-hidden="true" className="size-4" />
                Earlier today
                <ChevronDownIcon aria-hidden="true" className="ml-auto size-4 text-muted-foreground group-open:rotate-180" />
              </summary>
              <EarlierList entries={rang} tz={tz} />
            </details>
          ) : null}

          <div className="min-h-0 flex-1">
            <AgendaView
              forecast={forecast?.days}
              start={today}
              days={AGENDA_DAYS}
              today={today}
              tz={tz}
              events={events}
              occurrences={data.occurrences}
              hiddenCount={data.hiddenInRange}
              cheatDays={data.cheatDaySet}
              modeDays={data.modeDays}
              holidayDays={data.holidayDays}
              stretchDays={data.stretchDays}
              tasksByDay={data.tasksByDay}
              onEdit={openAlarm}
              onCreate={() => sheet.openCreate()}
            />
          </div>
        </>
      )}

      {phone ? <AddFab label="Quick add" onClick={() => openQuickAdd('todo')} /> : null}

      <EventSheet target={sheet.target} settings={settings} onClose={sheet.close} />
      <PassDialog open={passDialogOpen} onOpenChange={setPassDialogOpen} />
      <ModeDialog open={modeDialogOpen} onOpenChange={setModeDialogOpen} />
    </div>
  );
}
