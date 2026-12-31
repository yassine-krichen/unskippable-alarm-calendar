import { SKIPPED_REASON, type AlarmView, type CantNowChoice } from '@alarm-calendar/core';
import { AlarmClockIcon, CheckIcon, SkipForwardIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';

import { Button } from '@/components/ui/button';
import { ReasonPicker } from '@/features/misses/reason-picker';

import { AlarmPlayer } from './alarm-player';
import { CUSTOM_SOUND_ID, soundUrl } from './alarm-sounds';
import { nextChoiceChangeMs } from './choice-changes';
import { PrayerChoices } from './prayer-choices';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; view: AlarmView }
  | { kind: 'unavailable'; message: string };

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * The desktop alarm window (spec sections 6 and 9): what is ringing, when, and two ways out.
 * Done is the one primary action; Snooze is shown only while snoozes are left, and says how many. A prayer with a
 * window shows Later and Can't now instead (see prayer-choices.tsx).
 * There is deliberately no close control: the window is the alarm, and main re-opens it if it
 * goes away without a choice. Always black and white, whatever the app theme. Laid out for the centered, semi-transparent
 * panel main opens (about 560x540), not for a full screen.
 */
export function AlarmScreen() {
  const [params] = useSearchParams();
  const occurrenceId = params.get('occurrence');
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** A choice is open: why it can't be done, or how much later. The alarm is silent meanwhile (see the sound effect). */
  const [choice, setChoice] = useState<'reasons' | 'later' | null>(null);
  /** Undefined until the user's own sound (if this alarm uses it) has been read; null when there is none. */
  const [customSource, setCustomSource] = useState<string | null | undefined>(undefined);
  const [player] = useState(
    () => new AlarmPlayer(() => setProblem("The alarm sound couldn't start. The alarm is still active."))
  );

  useEffect(() => {
    const api = window.alarmApi;
    if (api === undefined || occurrenceId === null) {
      setState({
        kind: 'unavailable',
        message: 'Alarms ring in the desktop or Android app, not in the browser.',
      });
      return;
    }
    let cancelled = false;
    api
      .getAlarm(occurrenceId)
      .then((view) => {
        if (cancelled) return;
        setState(
          view === null
            ? { kind: 'unavailable', message: 'This alarm is no longer active.' }
            : { kind: 'ready', view }
        );
      })
      .catch(() => {
        if (cancelled) return;
        setState({
          kind: 'unavailable',
          message: "Couldn't load this alarm. Reopen it from the tray.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [occurrenceId]);

  const view = state.kind === 'ready' ? state.view : null;
  const wantsCustomSound = view?.soundId === CUSTOM_SOUND_ID;
  useEffect(() => {
    if (!wantsCustomSound || occurrenceId === null) return;
    // The file belongs to the main process; this window only gets its bytes, never a path. Without it the default
    // sound plays: a silent prayer alarm is worse than the wrong sound.
    let url: string | null = null;
    let cancelled = false;
    void Promise.resolve(window.alarmApi?.readCustomSound(occurrenceId))
      .catch(() => null)
      .then((custom) => {
        if (cancelled) return;
        url = custom ? URL.createObjectURL(new Blob([custom.data as BlobPart], { type: custom.mime })) : null;
        setCustomSource(url);
      });
    return () => {
      cancelled = true;
      if (url !== null) URL.revokeObjectURL(url);
    };
  }, [wantsCustomSound, occurrenceId]);

  // The engine decides when the alarm sounds: `quietUntil` while a choice is open, `soundFrom` for where the ramp
  // starts. When the silence runs out the view is read again, which brings the sound back.
  const quietUntil = view?.quietUntil ?? null;
  const soundFrom = view?.soundFrom;
  const level = view?.level ?? 'hard';
  const source = wantsCustomSound ? customSource : soundUrl(view?.soundId ?? null);
  // An alarm that could not be loaded sounds too: a silent alarm is worse than an unstyled one.
  const audible = state.kind !== 'loading' && (state.kind === 'ready' || window.alarmApi !== undefined);
  useEffect(() => {
    const api = window.alarmApi;
    if (!audible || source === undefined) return;
    if (quietUntil !== null && api !== undefined && occurrenceId !== null) {
      player.stop();
      const timer = setTimeout(
        () => {
          api
            .getAlarm(occurrenceId)
            .then((next) => {
              if (next !== null) setState({ kind: 'ready', view: { ...next, quietUntil: null } });
            })
            .catch(() => player.play(source ?? soundUrl(null), level));
        },
        Math.max(0, Date.parse(quietUntil) - Date.now()) + 100
      );
      return () => clearTimeout(timer);
    }
    player.play(source ?? soundUrl(null), level, soundFrom === undefined ? Date.now() : Date.parse(soundFrom));
    return () => player.stop();
  }, [audible, source, quietUntil, soundFrom, level, occurrenceId, player]);

  function openChoice(next: 'reasons' | 'later'): void {
    setChoice(next);
    void setDeciding(true);
  }

  function backToAlarm(): void {
    setChoice(null);
    void setDeciding(false);
  }

  /** Tells the engine a choice opened (silence for up to a minute) or was left (sound again, from the quiet start). */
  async function setDeciding(open: boolean): Promise<void> {
    if (occurrenceId === null) return;
    try {
      const next = await window.alarmApi?.deciding(occurrenceId, open);
      if (next != null) setState({ kind: 'ready', view: next });
    } catch {
      // The alarm keeps sounding; the choice itself still works.
    }
  }

  // A prayer's choices change with the clock (a Later option stops fitting, Can't now becomes the last call): redraw
  // from main at the next such instant instead of leaving a stale button on screen.
  const choices = state.kind === 'ready' ? state.view.prayerChoices : undefined;
  useEffect(() => {
    const api = window.alarmApi;
    if (choices === undefined || api === undefined || occurrenceId === null) return;
    const next = nextChoiceChangeMs(choices, Date.now());
    if (next === null) return;
    const timer = setTimeout(
      () => {
        api
          .getAlarm(occurrenceId)
          .then((view) => {
            if (view !== null) setState({ kind: 'ready', view });
          })
          .catch(() => undefined);
      },
      next - Date.now() + 500
    );
    return () => clearTimeout(timer);
  }, [choices, occurrenceId]);

  async function choose(
    action: 'done' | 'snooze' | 'doneMinimum' | { later: number } | { cantNow: CantNowChoice }
  ): Promise<void> {
    const api = window.alarmApi;
    if (api === undefined || occurrenceId === null) return;
    setBusy(true);
    setProblem(null);
    try {
      const result =
        typeof action === 'string'
          ? await api[action](occurrenceId)
          : 'later' in action
            ? await api.later(occurrenceId, action.later)
            : await api.cantNow(occurrenceId, action.cantNow);
      if (result.ok) {
        // Main closes this window right after; stop the sound first so it never lingers.
        player.stop();
        return;
      }
      setChoice(null);
      // The state moved under us (for example the last snooze was just used): redraw from main.
      const view = await api.getAlarm(occurrenceId);
      if (view !== null) setState({ kind: 'ready', view });
      if (typeof action === 'object' && 'cantNow' in action) {
        // The button changed while it was on screen (it became the last call): nothing was given up.
        setProblem('That button just changed. Check it and press again.');
      }
    } catch {
      // This window is the only way out of the alarm: never leave its buttons dead.
      setProblem("That didn't work. Try again.");
    }
    setBusy(false);
  }

  async function skip(reason: string, note: string | null): Promise<void> {
    const api = window.alarmApi;
    if (api === undefined || occurrenceId === null) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = await api.skip(occurrenceId, reason, note);
      if (result.ok) {
        player.stop();
        return;
      }
      setChoice(null);
    } catch {
      setProblem("That didn't work. Try again.");
    }
    setBusy(false);
  }

  if (choice !== null && view !== null) {
    return (
      <main className="dark flex h-dvh flex-col justify-center-safe gap-3 overflow-y-auto border border-white/20 bg-black px-8 py-6 text-white">
        <h1 className="text-center text-2xl font-semibold text-balance">
          {choice === 'later' ? 'Remind me in' : `Why not: ${view.title}?`}
        </h1>
        <div className="mx-auto flex w-full max-w-md flex-col gap-3">
          {choice === 'later' ? (
            view.prayerChoices?.laterMinutes.map((minutes) => (
              <Button
                key={minutes}
                size="lg"
                variant="outline"
                disabled={busy}
                className="h-12 w-full text-base font-semibold"
                onClick={() => void choose({ later: minutes })}
              >
                {minutes} min
              </Button>
            ))
          ) : (
            <>
              {view.minVersion !== undefined ? (
                <Button size="lg" disabled={busy} className="h-auto min-h-12 whitespace-normal" onClick={() => void choose('doneMinimum')}>
                  I'll do the minimum: {view.minVersion}
                </Button>
              ) : null}
              <ReasonPicker
                prayer={view.kind === 'prayer'}
                disabled={busy}
                onPick={(reason, note) => void skip(reason, note)}
                onOpenOther={() => void setDeciding(true)}
              />
            </>
          )}
        </div>
        <Button variant="ghost" className="self-center" onClick={backToAlarm}>
          Back to the alarm
        </Button>
        {problem !== null ? (
          <p className="text-center text-base text-neutral-300" role="alert">
            {problem}
          </p>
        ) : null}
      </main>
    );
  }

  return (
    <main className="dark flex h-dvh flex-col items-center justify-center gap-4 border border-white/20 bg-black px-8 py-6 text-center text-white">
      {state.kind === 'loading' ? (
        <p className="text-xl text-neutral-400" role="status">
          Loading alarm
        </p>
      ) : null}

      {state.kind === 'unavailable' ? (
        <p className="max-w-md text-2xl font-semibold" role="status">
          {state.message}
        </p>
      ) : null}

      {state.kind === 'ready' ? (
        <>
          <p className="text-7xl font-bold tabular-nums tracking-tight">
            {formatTime(state.view.occurrenceAt)}
          </p>
          <h1 className="line-clamp-2 max-w-full text-3xl font-semibold text-balance">
            {state.view.title}
          </h1>
          {state.view.notes ? (
            <p className="line-clamp-2 max-w-full text-base text-neutral-400">{state.view.notes}</p>
          ) : null}

          {/* Stacked, equal width: Done is the one primary action, Snooze the quieter way out. */}
          <div className="mt-2 flex w-full max-w-sm flex-col gap-3">
            <Button
              autoFocus
              size="lg"
              disabled={busy}
              onClick={() => void choose('done')}
              className="h-14 w-full gap-3 rounded-2xl text-xl font-semibold"
            >
              <CheckIcon className="size-6" />
              {state.view.kind === 'prayer' ? 'Prayed' : 'Done'}
            </Button>
            {state.view.prayerChoices !== undefined ? (
              <PrayerChoices
                prayer={state.view.title}
                choices={state.view.prayerChoices}
                busy={busy}
                onOpenLater={() => openChoice('later')}
                // Giving a prayer up always says why; quieting it until the last call does not.
                onCantNow={(shown) => (shown === 'give_up' ? openChoice('reasons') : void choose({ cantNow: shown }))}
              />
            ) : null}
            {state.view.snoozeLabel !== null ? (
              <Button
                size="lg"
                variant="outline"
                disabled={busy}
                onClick={() => void choose('snooze')}
                className="h-14 w-full gap-3 rounded-2xl text-lg font-semibold"
              >
                <AlarmClockIcon className="size-5" />
                {state.view.snoozeLabel}
              </Button>
            ) : null}
            {state.view.skippable === true ? (
              <Button
                size="lg"
                variant="outline"
                disabled={busy}
                onClick={() => void skip(SKIPPED_REASON, null)}
                className="h-12 w-full gap-3 rounded-2xl text-base font-semibold"
              >
                <SkipForwardIcon className="size-5" />
                Skip, it's fine
              </Button>
            ) : null}
            {state.view.kind !== 'pre_prayer' && state.view.prayerChoices?.cantNow !== 'give_up' ? (
              <Button variant="ghost" disabled={busy} onClick={() => openChoice('reasons')} className="h-10 w-full text-base">
                I can't do it
              </Button>
            ) : null}
          </div>

          {state.view.snoozeNotice !== null ? (
            <p className="text-lg font-semibold">{state.view.snoozeNotice}</p>
          ) : null}
        </>
      ) : null}

      {problem !== null ? (
        <p className="text-base text-neutral-300" role="alert">
          {problem}
        </p>
      ) : null}
    </main>
  );
}
