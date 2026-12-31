import type { Settings } from '@alarm-calendar/core';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import { EmptyState } from '@/components/art/illustration';
import { ResponsiveSheet } from '@/components/responsive-sheet';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageHeader } from '@/features/app-shell/page-header';
import { EventSheet } from '@/features/events/event-sheet';
import { useEventsStore } from '@/features/events/events-store';
import { useEventSheet } from '@/features/events/use-event-sheet';
import { MissSummarySection } from '@/features/misses/miss-summary';
import { useSettingsStore } from '@/features/settings/settings-store';
import { useIsPhoneLayout } from '@/hooks/use-media-query';
import { useNow } from '@/hooks/use-now';
import { zonedDate } from '@/lib/zoned-time';

import { HabitDetail } from './habit-detail';
import { HabitList } from './habit-list';
import { sortHabits } from './habit-view';
import { loadHabitCompletions, useHabitCompletionsStore } from './habits-store';
import { HabitsOverview } from './habits-overview';
import { useHabitsReport, type HabitsView } from './use-habits-report';
import { useOpenQadaCount } from './use-prayer-log';

const VIEWS = [
  { id: 'overview', label: 'Overview' },
  { id: 'habits', label: 'Habits' },
  { id: 'why', label: 'Why missed' },
] as const;
type View = (typeof VIEWS)[number]['id'];

/** Habits and ranks in three screens: how it is going, each habit, and why things were missed. */
export function StatsPage() {
  const navigate = useNavigate();
  const phone = useIsPhoneLayout();
  const settings = useSettingsStore((state) => state.settings);
  const view = useHabitsReport();
  const completionsStatus = useHabitCompletionsStore((state) => state.status);
  const completionsError = useHabitCompletionsStore((state) => state.error);
  const eventsStatus = useEventsStore((state) => state.status);

  const loading =
    settings === null || view === null || eventsStatus !== 'ready' || completionsStatus === 'idle' || completionsStatus === 'loading';

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-var(--tab-bar-h,0px))] w-full max-w-5xl flex-col">
      <PageHeader title="Habits" tabRoot />
      <main className="flex flex-1 flex-col px-4 py-4 pb-8 md:px-6">
        {completionsStatus === 'error' ? (
          // Without completions every alarm would look missed, so show no numbers at all.
          <Alert variant="destructive">
            <AlertTitle>Couldn't load your history</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-2">
              {completionsError ?? 'Check your connection and try again.'}
              <Button variant="outline" size="sm" onClick={() => void loadHabitCompletions()}>
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        ) : loading ? (
          <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading habits">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-56 w-full" />
          </div>
        ) : view.report.habits.length + view.pending.length + view.report.failed.length === 0 ? (
          <EmptyState
            art="habits"
            title="No repeating alarms yet"
            action={<Button onClick={() => navigate(phone ? '/calendar' : '/', { replace: phone })}>Open the calendar</Button>}
          >
            A habit is an alarm that repeats. Make one, and after five rings it gets a rank.
          </EmptyState>
        ) : (
          <HabitsTabs view={view} settings={settings} phone={phone} />
        )}
      </main>
    </div>
  );
}

function HabitsTabs({ view, settings, phone }: { view: HabitsView; settings: Settings; phone: boolean }) {
  const [params, setParams] = useSearchParams();
  const shown: View = VIEWS.find((item) => item.id === params.get('view'))?.id ?? 'overview';
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const sheet = useEventSheet(settings);
  const openQada = useOpenQadaCount() ?? 0;
  const tz = settings.timezone;
  const today = zonedDate(useNow(), tz);
  const habits = sortHabits(view.report.habits);
  // A wide window always has one open beside the list.
  const selected = habits.find((habit) => habit.eventId === selectedId) ?? (phone ? undefined : habits[0]);

  function show(next: View): void {
    setParams(next === 'overview' ? {} : { view: next }, { replace: true });
  }

  function select(eventId: string): void {
    setSelectedId(eventId);
    if (phone) setDetailOpen(true);
    else if (shown !== 'habits') show('habits');
  }

  const detail =
    selected === undefined ? null : (
      <HabitDetail
        habit={selected}
        today={today}
        tz={tz}
        onEdit={
          selected.pooled === 'prayer'
            ? undefined
            : () => {
                setDetailOpen(false);
                sheet.openEdit(selected.eventId, null);
              }
        }
      />
    );

  return (
    <>
      <Tabs value={shown} onValueChange={(next) => show(next as View)} className="gap-5">
        <TabsList className="w-full md:w-96">
          {VIEWS.map((item) => (
            <TabsTrigger key={item.id} value={item.id}>
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {view.report.failed.length > 0 ? (
          <p role="status" className="text-sm text-destructive">
            {view.report.failed.some((habit) => habit.kind === 'prayer')
              ? "Prayer times couldn't be calculated, so the prayers are left out. Check your location in Settings."
              : "Some habits couldn't be scored because their settings are not valid."}
          </p>
        ) : null}
        <TabsContent value="overview">
          <HabitsOverview report={view.report} today={today} tz={tz} openQada={openQada} onSelect={select} />
        </TabsContent>
        <TabsContent value="habits" className="grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <HabitList habits={habits} pending={view.pending} loading={view.loading} today={today} tz={tz} selected={phone ? null : (selected?.eventId ?? null)} onSelect={select} />
          {phone || selected === undefined ? null : (
            <section aria-label={selected.title} className="sticky top-4 flex flex-col gap-5 rounded-2xl border bg-card p-5 text-card-foreground">
              <h2 className="text-lg font-semibold">{selected.title}</h2>
              {detail}
            </section>
          )}
        </TabsContent>
        <TabsContent value="why">
          <MissSummarySection />
        </TabsContent>
      </Tabs>
      {phone ? (
        <ResponsiveSheet open={detailOpen && selected !== undefined} onOpenChange={setDetailOpen} title={selected?.title ?? ''} description="Rank, last four weeks and streaks">
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{detail}</div>
        </ResponsiveSheet>
      ) : null}
      <EventSheet target={sheet.target} settings={settings} onClose={sheet.close} />
    </>
  );
}
