# Implementation notes

Decisions made while building that go beyond or refine `spec.md`. The Kotlin
mirror (step 10) and the app code must follow these.

- **Realtime DELETE on `cheat_days` carries only the primary key.** Under RLS,
  Supabase realtime DELETE payloads contain just the id, whatever the replica
  identity (`replica identity full` stays but does not help). On a DELETE event
  refetch `cheat_days` instead of reading `day` from the payload.

- **The wallet snapshots its own timezone and week start.** `pass_wallet` has
  `timezone`, `week_starts_on` and `anchored_at`, none client-writable. All
  wallet math (week start, grants, "today" in `use_pass` / `refund_pass`) uses
  that snapshot, never `settings` directly. Settings reach the snapshot in two
  places, both inside
  `sync_wallet` (SQL `private.sync_wallet`, TS `syncWallet`):
  1. Once, on the first sync (`anchored_at` is null): copy settings and set
     `last_granted_week_start` to the current week start without granting. A
     wallet is created at signup with default UTC settings, so without this a
     new account whose client then sets its real zone could collect a second
     pass. Clients should write their timezone to `settings` before the first
     sync; a sync before that anchors in UTC, and the real zone is adopted at
     the next grant boundary.
  2. At a grant boundary: grants are applied under the old snapshot, then the
     current settings are adopted. If the adopted week start would fall before
     the boundary just granted for, it moves forward by whole weeks, so the next
     grant is never earlier than 7 days after this one. Cycling
     `week_starts_on` or the zone cannot farm passes. Cost: a legitimate change
     can delay the next grant by up to a week.
  - Grants = whole weeks (`days_behind / 7`, floored) between
    `last_granted_week_start` and the current week start, both from the same
    snapshot. `last_granted_week_start` only changes when grants > 0 (or on the
    first anchor), so it can end up in the future by less than a week.
  - "Today" for `use_pass` / `refund_pass` is the latest of three local dates:
    the wallet's zone before the sync, the wallet's zone after the sync (a
    grant boundary may have adopted new settings), and the settings zone
    (`private.pass_today`, TS `passToday(before, after, now, settingsTz)`).
    Changing the timezone can therefore only make a pass decision stricter,
    never move today backwards, including a switch timed at a grant boundary.
    The public RPCs return `timezone` and `week_starts_on` next to the balance
    so a client can compute the same date.
  - Travellers going east to west (settings zone behind the wallet's) see the
    stricter, later "today" until the next weekly boundary adopts the new zone.
  - Wallets that existed before the snapshot migration lose any catch-up grant
    they were owed when they re-anchor on their first sync (accepted, the app
    is pre-release).
  - Clients update `settings` with UPDATE, not upsert (column privileges: no
    `pass_cap`, no `user_id` update; no delete). The RPCs recreate a missing row.

- **DST gaps and overlaps follow `java.time` semantics.** A wall time inside a
  spring-forward gap moves forward by the gap; a wall time that occurs twice in
  autumn resolves to the earlier instant. TS (`fromWallClock`) and Kotlin
  (`ZonedDateTime.ofLocal`) must agree, and the shared test vectors cover it.

- **Weekly recurrence counts weeks from Monday, regardless of
  `week_starts_on`.** The "every Nth week" count starts at the Monday of the
  week containing `start_at`; `settings.week_starts_on` only affects the pass
  wallet. If `start_at`'s weekday is not in `repeat_weekdays`, `start_at` itself
  does not fire (only the listed weekdays do, and never before `start_at`). The
  Kotlin mirror must match.

- **RPC error codes and check order.** Every failure is `raise exception` with
  errcode `P0001` and the code as the message (`error.message` in supabase-js).
  - `sync_wallet`: `not_authenticated`.
  - `use_pass(day)`: `not_authenticated`, `invalid_day`, `no_passes_left`,
    `day_in_past`, `already_cheat_day`, checked in that order.
  - `refund_pass(day)`: `not_authenticated`, `invalid_day`, `not_a_cheat_day`,
    `day_not_in_future`, checked in that order.
  - The pure TS `usePass` / `refundPass` use the same codes and order.

- Accepted residual (pass "today"): a user who keeps the wallet snapshot in a far-western zone and sets settings to that zone right before the first sync after a weekly boundary still gets about one day of slack, at most once a week. This is the same slack any user gets by picking a western zone, since the client chooses the zone. The airtight option was rejected because it hurts honest western users: treat a day as started once it has begun anywhere (`Pacific/Kiritimati`).

- **Dependency advisory (shadcn CLI, `braces` <= 3.0.3, high).** It comes in through the `shadcn` CLI, which the app only uses at build time for its CSS import (`shadcn/tailwind.css`), so it is a devDependency and not in the bundle. The patched `braces` 3.0.4 is not on npm yet; add a pnpm override once it is.
- **Dependency advisory (electron-builder, `http-cache-semantics` <= 4.2.0, high).** It comes in through electron-builder → @electron/get → got, which only runs while packaging and is never part of the app. The patched 4.2.1 is not on npm yet; add a pnpm override once it is.
- **app-dist is outside the asar.** The asar-integrity fuse covers only `app.asar`, not `resources/app-dist`. A per-user install is writable by that user anyway, so this protects against nothing extra; moving the React build into the asar is a possible later hardening step.

- **Desktop adapter (build-order step 6).** The Electron main process is the single flush
  owner for completions (`electron/src/completion-flusher.ts`); the app never upserts them on
  desktop, and `ElectronAlarmAdapter.peekCompletions()` (then called `drainCompletions`) returns nothing. Android keeps the
  spec's drain-then-upsert flow in JS. Main receives the access token only, not the refresh
  token: two clients refreshing one rotating refresh token get the session revoked, so only the
  renderer refreshes and pushes each new access token. The token lives in main's memory (the
  renderer restores its session on every launch and pushes it again), and main refuses a
  Supabase URL other than the one built in.
- `AlarmAdapter.setSchedule` takes an optional fourth argument, recent completions
  (`CompletionRow[]`), and the settings argument may carry the per-device `sound`
  (`AlarmSettings`). The Kotlin plugin must accept both. An occurrence with a known completion
  does not ring on wake-up inside the grace window; a completion on another device does not
  silence an alarm that is already ringing (spec 6.9).
- The Electron main window is created at launch (hidden for an autostart) so the React app can
  sync and hand over the session; the alarm window is the same bundle at `#/alarm?occurrence=...`
  and loads no Supabase client.
- **The first completion wins.** The desktop flush upserts with `ignoreDuplicates: true` (ON CONFLICT
  DO NOTHING on `(event_id, occurrence_at)`), so when two devices complete the same occurrence the row
  that arrived first is kept (including its `snoozes_used`) and the second write counts as success. This
  refines spec 6.9 ("both write the same upsert"): nothing is overwritten.
- **One bad row must not freeze the schedule.** Main validates `setSchedule` rows one at a time: an
  invalid event, cheat day or completion is dropped and counted (logged as
  `desktop.schedule_rows_dropped`, returned to the app, which shows one toast per session). Only an
  invalid envelope or invalid settings rejects the whole push. The bounds follow the database checks
  (non-blank title, `duration_min >= 1`, a non-empty weekday list, `max_snoozes` 0 to 10).
- **Signing out keeps the cached schedule.** On sign-out main drops the token and the sink client but
  leaves `cache.json` as is, so alarms keep ringing until another account signs in and replaces it (an
  unskippable alarm should not be switchable off by signing out). Two side effects: event titles and
  notes stay on disk in `schedule.json` (and, while ringing, `cache.json`) until the next push replaces them, and deleting `cache.json`
  (a cache reset) re-applies the packaged autostart default, because `autostartInitialized` lives there.
- **A hidden main window recovers on its own.** It is created at launch and never throttled
  (`backgroundThrottling: false`). A renderer crash or a failed page load is retried with backoff
  (1 s, 5 s, 30 s, 5 min) and, if that keeps failing, the window is rebuilt.
- **Loaders ignore out-of-order responses.** Each store loader (events, cheat days, settings, wallet,
  completions) applies a response only if no newer request of the same loader started since. The
  user's own writes (save or delete an event, save settings, spend or refund a pass) also make older
  in-flight loads stale. Realtime changes deliberately do not, so the catch-up fetch after a
  reconnect always lands.

- **Windows packaging (build-order step 7): electron-builder over Electron Forge.** The target is one
  unsigned per-user NSIS installer. electron-builder produces it from a single declarative file
  (`electron/electron-builder.yml`), has NSIS built in, copies extra resources (`app/dist` ->
  `resources/app-dist`) and applies Electron fuses and the embedded asar integrity from config
  (`electronFuses`). Forge would need a separate NSIS maker package plus a hook or plugin for the fuses.
  Pinned to 26.15.3 (the current stable `latest`; v27 is still alpha).
  - The main process and both preloads are already bundled by `build.mjs`, so nothing from `node_modules`
    ships. `@alarm-calendar/core`, `@supabase/supabase-js` and `zod` therefore moved to `devDependencies`
    of the electron package (they are build inputs, and it keeps electron-builder from walking the pnpm
    workspace for production dependencies).
  - Fuses set at package time: `RunAsNode`, `EnableNodeCliInspectArguments` and
    `EnableNodeOptionsEnvironmentVariable` off; `OnlyLoadAppFromAsar` and
    `EnableEmbeddedAsarIntegrityValidation` on. The integrity hash covers `app.asar` only. `app-dist`
    is a plain folder next to it, served as data over `app://`, so it is not integrity-checked (an
    attacker who can write to the per-user install folder can already write to the user's startup entry).
  - Left at their defaults: `EnableCookieEncryption` and `GrantFileProtocolExtraPrivileges` (the app
    loads nothing over `file://`, so turning the second off is a later hardening step).
  - **No code signing** (no certificate). Windows SmartScreen warns on first run of the installer
    ("More info", then "Run anyway"). The installer is per-user (`perMachine: false`), so it needs no
    administrator rights; app data (`%APPDATA%\Alarm Calendar`) is kept on uninstall.
  - `pnpm-workspace.yaml` sets `electron-winstaller: false` under `allowBuilds` (it is only used by
    electron-builder's Squirrel target, which is not built).
- **Alarm sounds are generated, not downloaded.** `scripts/generate-sounds.mjs` synthesises
  `bell.wav`, `chime.wav` and `pulse.wav` (44.1 kHz mono 16-bit, one loop cycle each that ends in
  silence), scaled to the same RMS so none is much louder than the others. WAV rather than mp3 (spec
  section 9) because there is no dependency-free mp3 encoder and no third-party audio is allowed in the
  repo; the three files total about 690 KB. The icons are drawn by `scripts/generate-icons.mjs` into
  `electron/assets/icon.ico` and `tray.png`.
- **Spec step 7 "permission flow copy" is Android-only** (section 10) and waits for the Android project.
- **The desktop alarm is a centered, 70%-opaque panel, not a full-screen layer (roadmap v2, phase 0).**
  Owner feedback: full screen covered a call or a demo. The window is 560x440 (capped at 90% of the
  work area), centered on the display holding the cursor, and uses `BrowserWindow` `opacity: 0.7` rather
  than `transparent: true` (opacity works on any frameless Windows window and keeps rounded corners and
  shadow). The step-4 guarantees are unchanged: frameless, always on top at `screen-saver` level, not
  minimizable, maximizable or resizable, re-fronted on minimize, hide, blur and every evaluation, re-opened
  after `refire_seconds`, taskbar flash, no close button. The panel has no drag
  region, so it stays centered. Extra simultaneous alarms cascade by 36 px (five slots, then wrap). The
  alarm screen stacks Done above Snooze, both full width, and shows the label "Snooze 5 min · 2 left"
  (core's `snoozeUi` first said "(2 left)" and the app shortened it; since the Android engine, core says the short form itself and `snooze-label.ts` is gone). The old
  button was off-center because the button component's `has-data-[icon=inline-start]:pl-2` overrode the
  large left padding while the right padding stayed, so the alarm buttons no longer use `data-icon`.

- **Seeded and scratch Electron runs never share the daily dev folder.** The unpackaged daily run uses
  `%APPDATA%\alarm-calendar-dev`, which is the owner's real data; a seeded test run once wiped it. Now
  `ALARM_DEV_SEED=1` or `ALARM_DEV_SEED_RESET=1` selects `%APPDATA%\alarm-calendar-dev-seed`, and
  `ALARM_USER_DATA_DIR` (unpackaged only) picks any scratch folder; `resolveUserDataDir` in
  `electron/src/config.ts` decides, and refuses a seed flag combined with an override that points at the
  daily dev or installed folder. Packaged builds ignore all of it. The single-instance lock is keyed by
  userData, so a seeded run (no real alarms) can run beside the daily instance without double-ringing.

- **Habit scoring (roadmap-v2 phase 1) lives in `packages/core/src/habits.ts`** with shared vectors in
  `test-vectors/habits.json`. Each habit has its own window, `max(28 days, 5 × nominal repeat period)` capped at 180,
  and the recency half-life is half of it. The app loads 28 days of completions for everything and older history only
  for slow habits; it never scores a habit whose window the loaded history does not cover.
- **`events.created_at` is pinned by a trigger, not a column grant.** `authenticated` holds table-wide INSERT and UPDATE
  on `events`, so `private.pin_event_created_at` sets it to `now()` on insert (whatever the client sends) and keeps the
  old value on update. Scoring ignores occurrences before it. The migration backfills existing rows with
  `least(start_at, now())` and pauses the `updated_at` trigger meanwhile, so no row's `updated_at` moves. Setting the
  column by hand (an import, say) needs the trigger dropped first. `supabase/tests/security_checks.sql` checks the trigger
  and the NOT NULL.

- **Yearly repeat and the birthday template (roadmap-v2 phase 2).** `repeat_unit` gains `year` (migration
  `repeat_unit_year`, `add value if not exists`; the value cannot be used in the same transaction that adds it, and Postgres
  cannot drop it again). Recurrence walks years from `start_at` and clamps the day to the month's length each time, so a
  Feb 29 series is Feb 28, Feb 28, Feb 28, Feb 29. The Kotlin mirror must pass the new vectors in `recurrence.json` and
  `habits.json`. Electron's schedule validation (`desktop-payloads.ts`) accepts `year`; an older Electron build drops a
  yearly alarm as an invalid row (counted and toasted) rather than breaking the schedule.
- **`events.group_id` is a plain nullable uuid with a partial index, no table and no foreign key** (migration
  `events_group_id`). RLS is untouched: the column sits on rows the user already owns. The app reads it, and until the
  migration is pushed the first read that fails on the column is retried without it (`events-api.ts`), so everything else
  keeps working; the flag also disables the Birthday tab (with a hint) until then. Only a 42703 or PGRST204 error that
  names `group_id` counts as the missing column; any other error is surfaced.
- **The birthday template is a tab of the New alarm sheet, not a separate action.** It is one decision ("what is this
  alarm for?") made before any field is filled, it needs no extra header button (the phone FAB stays a single
  "New alarm"), and the two forms share nothing after that, so each is its own component and switching tabs while
  creating starts that form fresh. Editing a grouped alarm opens the template form, because editing the prep alarm alone
  would let the pair drift apart.
- **How the pair is recognised on edit.** Same `group_id`, exactly two active members, both `year`, titles in the template's
  shape ("Prep for X's birthday", "Wish X a happy birthday"); the titles, not the dates, tell prep from wish, because a
  save that failed half-way can leave the prep dated after the wish. Anything else opens the
  normal form, so a hand-renamed or half-deleted pair is never misread.
- **A series without a typed year starts at the next occurrence; with one it starts in that year** (a past birth year starts
  in the past, which only affects what the calendar shows and not scoring, because scoring starts at `created_at`). A Feb 29
  series always starts on a real Feb 29, the latest leap year not after the next ring, so the clamp rule returns it to the
  29th. Editing a pair with no typed year plans from the pair's `created_at`, the basis the form uses to decide whether a
  year was typed, so a later edit never turns a derived year into a shown one.


- **Precomputed schedule (roadmap-v2 phase 3a): the engines consume a list, core computes it.** `expandSchedule` in
  `packages/core/src/schedule.ts` produces concrete occurrences (id `${eventId}@${utcIso}`, as before) with cheat day
  silencing and completions already applied; `SchedulePayload` version 2 replaces the events-based push. Reason: the
  Kotlin AlarmEngine would otherwise need the recurrence mirror, the cheat day rule and, from the next phases, prayer
  times, modes and exam sessions. The pipeline is sources (event series now; prayer and exam sessions later) then
  annotations (cheat days, completions; modes later) then sort, dedupe and bound, all on one `ScheduleOccurrence`
  record, so a new source never touches an engine. An occurrence is thin (`id`, `eventId`, `at`, `silenced`,
  `completed`); title, notes, snooze rules and sound are stored once per event in `eventInfo`, whose keys are also the
  active event ids. A later source that needs a per-occurrence text (the pre-prayer "You haven't logged Dhuhr") adds an
  optional override on the occurrence rather than a second copy of everything.
- **`expandSchedule` returns an object, not a bare array.** A caller also needs the horizon the list is actually complete
  to (a cap can shorten it) and which events were active. `buildSchedulePayload` wraps it for the adapters.
- **Horizon 60 days, grace look-back at most 7 days, caps 1500 per event and 5000 in all.** The horizon is uniform: a
  shorter horizon for sub-daily alarms was considered and dropped, because it would make `horizonEnd` the minimum over
  all events and shrink everyone's safety margin for one hourly alarm (one hourly alarm is 1440 occurrences and fits).
  Instead a cap that cuts anything moves `horizonEnd` back to just before the first occurrence cut and sets `truncated`,
  so the list is always truthful ("complete through horizonEnd") and an engine never mistakes a cut for silence. The 7 day
  look-back equals how long the scheduler remembers completions; it only matters for a `grace_minutes` setting above
  that. Before `now` only the latest occurrence of each event is listed (the only one that can ring), and a cap never
  cuts at or before `now`, so `horizonEnd` is never earlier than `generatedAt`; if the backfilled occurrences alone
  exceed the cap (more than 5000 active events) they all stay and the horizon ends at `now`. `grace_minutes` is validated
  up to the look-back (10080) and the scheduler clamps to it; `buildSchedulePayload` states a larger database setting as
  the look-back, so a legitimate push is never refused. Measured (Europe/Paris, `JSON.stringify`, titles about 35
  characters): 20 daily alarms are 1220 occurrences, 240 KB as pushed and as `schedule.json`; four hourly alarms hit the
  5000 cap, 0.94 MB; the worst case found, four hourly alarms with 20 kB notes each, is 1.10 MB (the notes are stored
  twice, once in `eventInfo` and once in `refillSource.events`); 100 daily alarms hit the cap at 0.99 MB. The previous
  shape (title, notes, snooze rules and sound repeated in every occurrence) was about 330 bytes per occurrence, 1.6 MB
  at the cap, plus the notes once per occurrence.
- **The list is renewed by the app and by main.** The app re-pushes on every change, launch, window focus and once a day.
  Electron main additionally keeps the events, cheat days and settings it was last given (`refillSource`, stored in
  `schedule.json`) and re-expands the list itself when it is a day old or under 7 days of horizon remain (at most hourly,
  so a cap-shortened horizon does not re-expand every 30 s), when none exists, or when it is dated in the future after a
  clock change. Reason: a renderer that is closed, crashed or signed out for weeks must not leave the alarms without a
  future, and the daily rule bounds the damage of a wrong `horizonEnd`.
- **Android implication.** A native engine that only stores the list has no way to extend it: after 60 days without the
  app opening it goes silent. 3a does not change that, it makes the fix small: either a periodic WorkManager job that
  wakes the app to re-push (and, when the horizon is under 7 days, notifies the user to open it), or the Kotlin side
  mirrors `expandSchedule`'s recurrence. Prefer the first; decide when the Android project exists. The engine also needs
  `eventInfo` (to dismiss an alarm whose event was deleted) and must keep its own copy of the title and snooze rules
  of a ringing or snoozed alarm, as Electron now does, because an occurrence leaves the list once it is older than the grace window.
- **`completed` and `silenced` are flags in the list, not rules in the engine.** Completions no longer travel in the
  payload; an occurrence done on any device arrives as `completed: true`. The Electron scheduler still keeps the ids it
  has seen for 7 days (`knownCompletions`), so a later push with fewer flags cannot make a done occurrence ring again.
  The cost: a cheat day or completion added while the app is closed is not seen by an engine until the next push (before:
  cheat days had the same limit, they came from the last push).
- **Ringing and snoozed state carries its own copy of the alarm's text and snooze rules.** The list drops an occurrence
  once it is older than the grace window, but a long snooze or an unclosed alarm outlives that. A new push refreshes the
  copy from the event's `eventInfo` (an edited title applies to a ringing alarm, as before).
- **The cache is two files, so a ring does not rewrite the list.** `schedule.json` (events, cheat days, settings and the
  schedule, written atomically by `createCachePersister`) is rewritten only when a push or a refill replaced those
  objects (compared by identity); `cache.json` (ringing and snoozed state, watermarks, pending and known completions,
  autostart flag) is small and written on every state change, also atomically (temp file, fsync, rename). Measured: a
  typical ring writes 7 KB (20 alarms ringing at once) instead of the 240 KB list, and about 1.6 KB with nothing
  ringing; the schedule file is written at most once per push, once per focus after an hour, daily, and per refill. The
  schedule file is written first, so a crash between the two leaves state one step behind a newer schedule, which the
  watermarks make harmless. The files fail independently: a corrupt `schedule.json` is moved aside and costs the
  schedule (the next push rebuilds it), not the ringing state or the pending completions.
- **Electron cache `version: 2` (state in `cache.json`, schedule in `schedule.json`), migrated on load; an old build cannot read it.** A version 1 file keeps its events,
  cheat days, settings, watermarks and completions; ringing and snoozed states are filled from their events (and dropped if
  the event is gone); the list is rebuilt on the first start. Going back is not supported: a build that predates 3a moves a
  version 2 file aside as unreadable and starts empty until the next push. Do not point an old build at a data folder the
  new one has used (the daily dev folder `%APPDATA%\alarm-calendar-dev` is shared by worktrees).
- **A push in the old events-based format is still accepted by Electron main** and expanded there with the same function,
  so a renderer that predates 3a (an app bundle cached or not yet rebuilt) keeps ringing. Delete `upgradeLegacyPayload`
  and the version 1 parse path once that cannot happen. The payload check keeps the three parts consistent: an
  occurrence or `eventInfo` entry of an event that is not among the kept `refillSource` events (invalid or absent) is
  dropped and counted in `dropped.occurrences`. Main's `makeOccurrenceId` is a copy of core's (the preload bundles
  `alarm-ipc.ts` and must not pull in the recurrence code); a test keeps them equal.
- **Parity is proven against the real phase 2 scheduler, vendored.** `electron/test-fixtures/legacy/` holds frozen copies
  of `scheduler.ts`, `cache.ts` and `alarm-ipc.ts` from commit 3ab5731 (outside `src/`, so not in the build);
  `schedule-parity.test.ts` runs the old and the list-driven scheduler on one fake clock with the same pushes and the
  same user actions and compares (occurrence id, ring instant, snooze label) and the pending completions. Variants: every
  alarm answered at once for 30 days (Paris across both DST changes and the Feb 28 clamp, Tunis as the no-DST control),
  never answered (window closed, refire), snoozed to the limit then done, and a mid-run re-push with an edited time. The
  30 day runs use an hourly alarm every hour only in the spring window (every 6 hours elsewhere) to keep the suite near
  15 s. Delete the fixtures and the test once phase 3b has shipped.
- **The renderer skips redundant pushes.** Expansion is memoized on the identity of its inputs (events, cheat days,
  settings, completions, sound) for an hour; a focus with unchanged inputs and a list under an hour old pushes nothing.
  A refused push clears the memo.

- **Prayer times (roadmap-v2 phase 3b): the `adhan` library, run on the device.** `adhan` 4.4.6 (batoulapps/adhan-js, MIT, last
  published 2026-08-30, ships types, no dependencies); the Kotlin twin of the same library is the Android plan. The method is
  `CalculationMethod.Other()` with the user's Fajr and Isha angles, the Asr shadow factor (`Madhab.Shafi` for 1, `Hanafi` for 2)
  and a per-prayer minute offset (`adjustments`); defaults are Ariana (36.8625 N, 10.1956 E), 18 and 18, factor 1 (the owner
  follows no specific method). Times are rounded to the minute by the library. `prayerTimesOnDay` takes a calendar date and
  builds adhan's `Date` from the date's own year, month and day, so the machine's zone never matters (tested under five
  `TZ` values); the zone setting only decides which local dates a range covers, so a zone with DST works (checked in Madrid
  across both changes). The library already puts every time on the right local day for any longitude (checked once over a longitude
  and latitude grid, and by the Auckland and Los Angeles vectors). Not handled: high latitudes where Fajr or Isha do not exist use adhan's night-portion rule, and a polar
  date with no sunrise throws and shows no times.
- **Verification of the times.** `packages/core/test-vectors/prayer-times.json` holds 23 cases (Ariana through both solstices,
  an equinox, today, a Hanafi Asr, Madrid across both DST changes, Jakarta, Auckland, Los Angeles) with expectations from the
  Aladhan API (`/v1/timings`, custom method 99, fetched 2026-10-06 04:19 UTC), a separate implementation. Fajr, Dhuhr, Maghrib
  and Isha match to the minute in all 23. Asr differs by up to 2 minutes: adhan reads the solar declination at solar noon,
  while an independent calculation that evaluates it at the Asr instant itself (NOAA equations, stored as `asrNoaa`) agrees with
  Aladhan within a minute. The tests allow 1 minute for the four and 2 for Asr against Aladhan, and 1 minute for Asr against the
  independent value.
- **Prayer rows are real events, one per prayer and kind.** Migration `20261006042009_prayer_times`: enum `event_kind`
  (`events.kind`, default `normal`), `events.prayer` with a check that it is set exactly when the kind is not normal, a partial
  unique index on `(user_id, kind, prayer)`, the prayer columns on `settings` (with the column grants), and the RPC
  `set_prayers_enabled(boolean)` (security invoker, one transaction, `ON CONFLICT ... WHERE kind <> 'normal' DO UPDATE SET active
  = true`). The check first passed a prayer row with no prayer (a null inside `IN (...)` makes it unknown, and unknown passes);
  `prayer is not null` is now explicit. The migration, the RPC and `security_checks.sql` were run against a Postgres (PGlite) with
  stubbed Supabase roles: shape checks, the unique index, grants (the prayer columns writable, `pass_cap` not), switching on twice,
  off and on again, and no access for `anon`.
- **`prayers_enabled_since`** (not in the first design). Switching prayers off deactivates the rows, and switching them on
  again would make habit scoring count the whole stretch with prayers off as missed. Scoring of a prayer starts at
  `max(window start, created_at, prayers_enabled_since)`, and the pre-prayer text ignores prayers from before it.
- **Snooze rules and `passable` of prayers are not read from the row.** `prayer_max_snoozes` and `prayer_snooze_minutes` on
  `settings` fill `eventInfo` for all ten alarms, and `isEventPassable` is false for every non-normal kind, so a row edited by hand
  cannot be silenced by a cheat day or get its own snooze count. One setting is easier to reason about than ten rows.
- **Every consumer goes through `eventOccurrencesBetween`** (`packages/core/src/occurrences.ts`): `expandSchedule`, the
  calendar (`expandOccurrences`, `dayImpact`) and habit scoring. A normal alarm is exactly `occurrencesBetween` as before (the
  recurrence and habit vectors are untouched and pass). `Settings`' prayer fields are optional in the type (a cache or push from
  before the feature, and test fixtures), and absent means prayers off.
- **The "not logged" text is decided at ring time, not when the list is built (a flaw in the first design).** A list built at 08:00
  cannot know whether Dhuhr will be logged before the Asr reminder at 15:09, and re-pushing on completion changes does not help
  when nothing is completed (nothing triggers a push as Dhuhr passes). So a pre-prayer occurrence carries `label` ("Asr in 15
  min") and, whenever the previous prayer is not known to be completed at build time (behind us or still to come),
  `labelIfUnlogged` with that prayer's occurrence id. The engine shows the alternative
  text when that occurrence is not completed as the alarm rings (`AlarmScheduler.textFor`: the list's `completed` flags, the
  completions it knows, its own pending ones). That is the one rule an engine learns for prayers; a Kotlin engine needs it too.
  Limits: a completion made on another device while the app is closed is not seen; a reminder that rings late (device asleep)
  still says "in 15 min"; the engine keeps the text it rang with (it is refreshed from the next list only while the occurrence is
  still in it).
- **"Previous prayer".** Fajr follows the previous day's Isha. The text uses the previous prayer only when its time is at or
  after `prayers_enabled_since`, is not later than the reminder itself (a 2 hour lead can put the Isha reminder before Maghrib),
  and its event is active. "You have until <this prayer>" is the owner's wording; for Fajr it would be wrong (its time ends at
  sunrise, long before the Dhuhr reminder), so that one reads "You haven't logged Fajr — its time ended at sunrise".
- **Calendar.** The five prayers show outlined with a moon icon (`.occurrence-prayer`, no new colour); the reminders are left
  out (five more items a day would bury it). A prayer opens a short summary with "Open prayer settings", not the event form: it has
  no time to edit and its snooze and sound are settings. "Cheat day" counts the prayers as alarms that ring anyway.
- **Habits.** Each prayer is a habit (done means prayed, window 28 days like any daily alarm); the reminders are not
  (`isHabit`). Prayer completions go through the same `completions` table and realtime.
- **Custom prayer sound (desktop).** The file is chosen in a dialog opened by main, checked by size (5 MB), extension and content
  (mp3, wav, ogg, m4a), and copied to `<userData>/custom-sound/prayer-sound.<ext>`; renderers never name a path, the alarm window
  can only read it while it is ringing an occurrence, and main re-checks the stored file on every read. The alarm window plays it
  from a blob (`media-src` already allows `blob:`), which works in the packaged app and under the dev server alike (a custom URL on
  the app scheme would not be same-origin under Vite). A missing or undecodable file falls back to the bundled bell. The sound
  choice is per device like the alarm sound (`settings.prayerSound` in the push: a bundled id, `custom`, or absent for "same as the
  alarm sound"). The reminders keep the normal alarm sound.
- **Location.** Latitude and longitude are typed; "Use my location" uses `navigator.geolocation` where it exists and is hidden in
  the desktop app, whose shell denies every web permission and where Chromium's location service needs a Google key. A live
  line of today's five times follows the form so a wrong value is visible before saving. Ariana's coordinates (36.8625 N,
  10.1956 E) are the city centre (36 51 45 N, 10 11 44 E).
- **Electron zod schemas list every new field.** The schemas strip unknown keys, and a prayer row that lost its `kind` would be
  scheduled from its `start_at` as a one-off alarm; a prayer event without a prayer is dropped. Invalid prayer settings reject
  the push as a whole (the previous schedule stays), like an invalid zone.
- **Switching prayers off** drops them from the schedule completely (no `eventInfo`), so a ringing prayer alarm is dismissed
  by the next push, and main's own refill does the same.
- **Parity fixtures.** The note above says to delete `electron/test-fixtures/legacy` and `schedule-parity.test.ts` once phase 3b
  has shipped. It is done on the branch but not released, so they stay until the owner has the 3a and 3b builds in use.
- **A prayer completion matches by event and prayer-day, not by exact instant (review fix).** A completion is stored with
  the instant its alarm had. Changing an offset, the angles or the location moves later alarms by minutes, so matching by
  instant would orphan "prayed at 05:59" once the 06:01 alarm appears: it would ring again and be scored missed. Core's
  `prayerDayKey(event, instant, settings)` (`occurrences.ts`; `prayerDayOf` in `prayer-times.ts`) names `<event id>|<day>`, where
  the day is the one of the three nearest local dates (in `settings.timezone`) whose own time for that prayer is closest to the
  instant. That is the day the time was computed for, so a late Isha pushed past midnight by an offset keeps its day instead of
  drifting to the next date (tested in a +5:30 zone). A pre-prayer alarm uses its lead. One helper serves all three places:
  `expandSchedule` (the `completed` flag and the "previous prayer" check), habit scoring (`computeHabitStats`) and the Electron
  scheduler (`isKnownCompleted`, which also looks at pending completions and the known ones). Normal alarms still match by exact
  instant. `prayers_enabled_since` is not touched by settings edits. Limit: a settings change that moves a prayer by half a day
  or more (a location on the other side of the world) can map a completion to the wrong day.
- **The engine always decides the "not logged" text (review fix).** `labelIfUnlogged` is emitted whenever the previous prayer is
  not known to be completed when the list is built, including when it is already past, because a Done made afterwards (here,
  pending, or on another device) must still win. `label` is then always the plain text. Main's refill now passes its pending
  completions as well as the known ones, and `textFor` already asked `isKnownCompleted`, which covers pending ones.
- **Prayer latitude is limited to 65 degrees north or south (review fix).** Beyond it the sun can stay up or down all day and there
  is no prayer time to calculate. The limit is in the migration check (`latitude between -65 and 65`), the form, core's
  `PRAYER_LIMITS` and the Electron schema. If a corrupt row still produces no times, nothing crashes: the calendar and the cheat
  day dialog skip that event (`expandOccurrences` takes an `onEventFailed` callback, and the page shows one line), the Stats report
  lists it in `failed` (one line there too), and the schedule reports it through `onEventFailed` as before.

- **Exams and revision (roadmap-v2 phase 4): the alarms are plain one-off `normal` events linked by `exam_id`.** The alternative, a new
  `events.kind` like the prayers, would have made every consumer of `eventOccurrencesBetween` (schedule, calendar, habits, Electron's
  schema and scheduler) learn a second source whose times are not computed but fixed. A session has a fixed instant, so it is exactly a
  one-off normal alarm: recurrence, the schedule list, cheat-day silencing, completions, realtime and the engines work unchanged
  (Electron needs no change; its zod schema strips the new columns, which it never reads). `exam_id` is the only link the app needs.
  Sessions are not habits (`repeat_unit = 'none'`), so they are never scored.
- **Migration `exams_and_revision`.** Table `exams` (RLS own rows, grants like `events`, realtime, `updated_at` trigger, soft delete with
  `active`), and on `events`: `exam_id` (fk, on delete set null), `catch_up_of` (fk to `events`, on delete cascade) and one column that was
  not in the brief, `exam_role` (`exam` or `session`). It exists because the exam's own alarm and a session are otherwise
  indistinguishable (a title convention would be fragile, and `passable` would be an implicit marker), and because it lets the database
  keep "at most one active exam alarm per exam" with a partial unique index. `events_insert` and `events_update` now also check
  `exam_id is null or exists (own exam)`: foreign key checks ignore RLS, so without it a client could link an alarm to someone else's exam
  (the same pattern as `completions`). The first draft of the catch-up shape check, `catch_up_of is null or (exam_role = 'session' ...)`,
  let a null role through (an unknown check passes, as with the prayer shape in 3b); `is not distinct from` fixes it. Found by running the
  migration in PGlite.
- **`catch_up_of` has a plain unique index, not a partial one.** The app writes a catch-up with `INSERT ... ON CONFLICT (catch_up_of) DO
  NOTHING` (supabase-js `upsert(..., { onConflict: 'catch_up_of', ignoreDuplicates: true })`), and PostgREST cannot pass the predicate of a
  partial index, so the conflict target could not name it. Postgres treats NULLs as distinct, so the many events without a catch-up do
  not collide. A deactivated catch-up keeps its row, so the missed session never gets a second one: that is deliberate, the miss has been
  dealt with once.
- **What is a missed session, and when to act.** `classifySession` (core): completed (done, or `skipped_cheat`) is done or skipped; a cheat
  day silencing a passable session is skipped (the person chose the day off, so no catch-up); otherwise upcoming, due (inside
  `grace_minutes`) or missed. For catch-ups the app waits a further 10 minutes (`CATCH_UP_SETTLE_MINUTES`), because a Done pressed on an
  offline device reaches the database only when it reconnects. Before writing, `runCatchUps` asks the database for the completions of the
  sessions it is about to act on, so a stale local list can never cause a catch-up nobody needed; if that read fails, nothing is written
  and the next run retries. The check runs from `use-live-sync` (after the first load), on a 1 second debounce after any change to
  events, exams, exam completions, cheat days or settings (so realtime completions and edits trigger it), on window focus and every 5
  minutes (time passing is what turns a session missed; nothing in a store changes when it does), never inside rendering. A module-level
  set remembers missed sessions already handled in this run of the app so the 5 minute tick does not re-ask the database about them; the
  unique index, not that set, is what protects against another device.
- **Catch-up timing (`planCatchUp`).** The ideal is halfway between now and the exam. The chosen time is the quarter hour nearest to it
  that is inside 08:00 to 21:00 local (the settings zone, DST included), at least 30 minutes after now, at least an hour before the exam
  and at least an hour from every other alarm of the exam (so two missed sessions get catch-ups that do not stack, and a catch-up never
  sits on a session). That is a search outward from the ideal rather than clamping it, so a halfway point at 03:00 goes to whichever of
  21:00 the evening before and 08:00 that morning is nearer and still fits. No slot, or under 3 hours left, means no catch-up; a catch-up
  is never itself caught up. Reference values live in `exams.test.ts`.
- **Passable.** Revision sessions are passable (a plain alarm's default), so a pass silences them; the exam alarm is not, so a cheat day
  never silences it. Reason: a cheat day is a day the person chose to switch off, and forcing revision through it would contradict the
  pass; the exam itself is the one thing that must not be slept through. A session silenced that way counts as skipped, not missed.
- **The exam alarm.** It rings `leadMinutes` before the exam (default 60, 0 to 1440, a field in the form), is not passable, and its calendar
  block runs from the alarm to the start of the exam (at least 15 minutes). Because `exams` has no columns for the form's session time,
  session length or lead, they are read back from the alarms when an exam is edited: the lead from the exam alarm, the time and length
  from the latest planned (not catch-up) session, so sessions kept from before an edit do not outvote the new ones. Defaults when absent.
- **Editing regenerates by diff, not by delete and recreate (`diffExamAlarms`).** Sessions whose time has passed (done or missed) are
  kept untouched. Sessions to come are matched to the new plan by their start instant: matches are updated in place (a new title), the
  rest are deactivated and the unmatched planned ones inserted; a future catch-up is kept (retitled) while it still has an hour before
  the, possibly moved, exam. So a title edit keeps every id, a date edit replaces only what moved, and saving again after a failed write
  repairs a half-applied edit, because the diff is against what exists. The edit is several requests (exam row, inserts, updates,
  deactivation), not a transaction. Creating writes the exam, then every alarm in one insert; if the alarms fail it deactivates the exam.
  Deleting switches off the exam's alarms first, then the exam, so nothing keeps ringing if the last step fails.
- **UI.** The creation flow is the third tab "Exam" of the New alarm sheet, like Birthday / anniversary: the choice "what is this for" comes
  first and the form that follows shares nothing with the others. A separate Exams screen (`/exams`, graduation cap in the header) lists
  upcoming then past exams with done / to go / missed counts and opens the same sheet for edit; clicking any alarm of an exam on the
  calendar opens the exam form, since editing one session alone would let the plan drift. The form previews the sessions and the exam
  alarm. A new exam defaults to the clicked day, or the next day once 09:00 has passed. The calendar tags the exam alarm with a graduation
  cap and sessions with an open book.
- **Exam data loads after the first render, like the habit history.** `loadExams` and `loadExamCompletions` run from `refreshAll`, which
  the realtime subscription calls on subscribe, so startup and the schedule push never wait for them. The completions of the exam
  alarms are fetched by event id (an exam can be weeks old, beyond the 3 day recent list). The app requires the migration (it selects
  `exam_id`, `exam_role`, `catch_up_of` with the events), like 3b.
- **Phase 5 hook.** Exam mode's auto-activation can read `useExamsStore` (`exam_at`, `active`); nothing else about exams needs to change.
- **Review fixes (phase 4).**
  - `catch_up_of` must belong to the caller: `rls.owns_event(uuid)` (security definer, in a schema PostgREST does not expose, execute for
    `authenticated` only) is part of the WITH CHECK of `events_insert` and `events_update`. A plain `exists` on `events` inside an `events`
    policy would recurse, and the foreign key check ignores RLS.
  - A Done pressed offline on this device: before inserting, `runCatchUps` also asks the adapter for the occurrence ids main has not flushed
    yet (`AlarmAdapter.getPendingDoneOccurrences`; Electron: channel `desktop:pending-done-occurrences`, main window only, no arguments,
    zod-checked ids only, read from `cache.pendingCompletions`; the no-op adapter returns `[]`). If the adapter cannot answer the run writes
    nothing (a late catch-up beats a spare one). A future catch-up whose session later gets a completion is switched off
    (`catchUpsToCancel`); a past one is left as history.
  - The exam data loads once from `use-live-sync` (`loadExamData`: exams, then completions), independent of the realtime subscribe, so the
    Exams screen shows an error with a retry instead of a skeleton that never ends. Completions are loaded only for exams that are still to
    come or ended under 7 days ago (`EXAM_COMPLETION_HORIZON_DAYS`); the progress of an older exam is not shown (it would be computed from a
    list that leaves its completions out). A realtime completion that arrives during that load is merged and replayed over its result;
    it no longer invalidates the load, which used to leave the status on "loading".
  - Catch-up runs do not overlap; a trigger that arrives during a run sets a pending flag and one more run follows.
- **Known limits (phase 4).** A catch-up is created only by an app that is running (the desktop app runs in the tray; a laptop that is
  off all day creates it on the next start, possibly late). A Done made on another device that is offline and not yet saved is invisible
  to this one until it reaches the database. Changing the exam time keeps catch-ups still to come; one that is now before an
  earlier-moved session is not re-planned.

- **Modes (roadmap-v2 phase 5): applied while occurrences are computed, never to the alarm rows.** The schedule list, the calendar and habit scoring
  all go through one core module (`modes.ts`): `buildModeTimeline` resolves the modes once, `modeEffectOf` says what the mode in effect does to
  one alarm, `applyModesToInstants` applies it to the instants a recurrence produced. The engines needed no mode logic.
  - **Skip is omission from the engine list, "paused" everywhere else.** A paused occurrence is not in `SchedulePayload.occurrences`; the calendar
    keeps it in its list flagged `paused` (greyed, dashed, struck through, with the mode name), and habit scoring gives it the outcome `paused`
    (new `HabitStats.paused`, left out of the score and the counts like `excused`, a streak is kept alive but not extended). The alternative, a
    `paused` flag in the list for engines to honour, would have been the first mode logic in an engine. Limit: an alarm that is already ringing or
    snoozed when a mode switches on keeps ringing (the engine only dismisses an alarm whose event is gone); Done or Snooze ends it.
  - **Shift keeps the engine contract: the id follows the new instant.** `ScheduleOccurrence.id` must equal `${eventId}@${at}` (Electron's schema
    checks it), so a shifted occurrence has a new id and a completion written for it is keyed by the shifted instant. To keep switching modes from
    orphaning a Done, completion matching accepts either instant (`expandSchedule`'s `completed`, habit scoring): a Done pressed before a shift took
    effect still counts after it, and the reverse. The mode is chosen by the occurrence's original time, the cheat day by the day it rings on. A
    shift moves an occurrence at most 12 hours, so the recurrence is asked for 12 hours more on each side and the result is filtered on where it
    rings (the same in `expandSchedule`, `expandOccurrences` and `computeHabitStats`). Two occurrences landing on one instant keep one, live over
    paused. Shorten is a calendar-only change.
  - **A shift never makes an alarm vanish (review fix).** Two guards, for every alarm and not only non-passable ones. `modeEffectOf` ignores a shift
    that would put the occurrence before the start of the window of the mode in effect (a manual switch made at 09:40 does not move the 10:00
    medication to 09:00 or 08:00: it would have rung before the switch, or been dropped as already past). And `expandSchedule` keeps an occurrence at
    its own time when its shifted time falls before the grace window while the original is still ahead or inside it (an alarm 09:20, shift -120,
    now 09:00).
  - **Completion matching across a shift is symmetric (review fix).** `ModeTimeline.matchInstants(event, at)` returns the occurrence's own instant and
    that instant moved by each shift minute any active mode has for the alarm, either way. A Done pressed at the shifted 08:30 therefore covers the
    09:00 occurrence once the mode that shifted it ended at 08:35 (no second ring, habits count it done), and the reverse. A shift as long as the
    alarm's own repeat period is ignored (an hourly alarm shifted by an hour would otherwise count the neighbouring occurrence). It is used in
    `expandSchedule` (the `completed` flag), `computeHabitStats` and, live, in Electron's `isKnownCompleted` (the scheduler builds the timeline from
    its cached modes, memoized). Exam sessions needed nothing: a session is one-off and its completion is matched by event, not by instant.
    Limit: it matches only shifts that still exist as rules; deleting the rule afterwards leaves a Done at the old shifted time unmatched.
  - **`originalAt`.** A shifted occurrence in the list carries `originalAt` (when it would have rung without the shift). Electron validates it (a
    timestamp, different from `at`, at most 12 hours away) and `isKnownCompleted` also checks it, which matters where the reverse match is off (fast
    alarms) and for a Done seen from another device before the list was rebuilt.
  - **Non-passable alarms are never paused; an explicit shift or shorten rule may still move them.** The brief asked whether an explicit rule may
    skip one: no. Skipping needs `isEventPassable`, so medication, the alarm before an exam and every prayer are immune to a default and to a rule
    (the editor disables Pause for them and shows "Always rings"). Shifting a non-passable alarm is allowed because that is the person choosing its
    time (Ramadan moving a medication), not a mode silencing it. Prayers and their reminders are fully immune, shift included; they are not even
    listed in the editor.
  - **Precedence and Normal.** Manual beats range beats exam; among windows of one source the one that started last wins, so a new switch overrides an
    older open-ended one even if the database kept both. Normal is the absence of a row, so "back to normal" only ends the manual activation: under a
    range or an exam window the planned mode applies again, and the dialog says so (Normal is disabled with an explanation when only a planned
    mode is on). Opting out of an exam window is the lead setting (0) or switching the Exam mode off.
  - **Exam auto-activation is derived, one global setting.** `settings.exam_mode_days_before` (default 10, 0 = off) instead of a per-exam
    value: one number is enough for one user, and a column on `settings` is writable with the other settings. The window is the local midnight that
    many days before the exam day to the end of the day after it, in the settings zone, for the built-in Exam mode when it is on. `examModeWindows`
    computes it on every call from the active exams, so moving or deleting an exam moves or removes it, with no stored rows to go stale. Deviation
    from the brief: `mode_activations.source` is only `manual` or `range` and there is no `exam_id` column, because a stored exam activation would
    contradict "computed, not stored", and without the column there is one less cross-table check. In core the computed windows have source `exam`.
  - **`effectiveModeAt` takes a config object.** `effectiveModeAt(instant, config, settings)` with `config = { modes, rules, activations, exams }`
    rather than the four-argument form in the brief, because the Exam mode's id (to attach the computed windows to) lives in `modes`.
    `effectiveModeSegments(from, to, config, settings)` is the range variant (the calendar's day marking, "next mode").
  - **Built-ins by RPC, not a client upsert.** `ensure_builtin_modes()` (security invoker, `search_path ''`): the conflict target is the partial index
    `modes_builtin_unique`, which PostgREST cannot name (the same reason `events.catch_up_of` has a plain unique index). The app calls it from
    `loadModes` when a built-in is missing. It never updates an existing row, so a user's edits and an off switch survive. Kind and key are fixed at
    insert by column-limited grants (`kind` and `builtin_key` are insertable but not updatable; `user_id` is neither), so a client cannot turn a custom
    mode into the Exam mode.
  - **Vacation also defaults to skip.** The brief gave a default only for Sick. An empty Vacation would do nothing until configured, so it is created
    with Sick's default (editable in the Modes screen). Exam and Ramadan keep everything until rules are added.
  - **The switch is one RPC.** `set_manual_mode(mode, starts_at, ends_at)` ends the running manual activation and starts the new one atomically.
    "Since this morning" passes a start earlier than now (up to 7 days, enforced) so alarms that already rang today are paused rather than missed.
  - **Loading and the first push.** Modes and exams are read in `bootstrap` (best effort, with the events), so the first schedule push already knows
    them; a failed read means every alarm rings, the safe direction, and the push is repeated when they arrive. The schedule sync watches the modes
    store and the exams store (moving an exam re-pushes). A payload for a person with no mode has no `modes` key. Modes and rules are loaded whole (a
    full page of 1000 is a failed read, like the habit history). Activations are loaded in pages of 1000 (up to 10, then a failed read) and only
    those that are open-ended or ended within the last 181 days (the longest habit window plus a day), since an older one cannot change a score or
    what rings: a missing activation would un-pause alarms, so a partial list is never accepted.
  - **Electron.** `refillSource.modes` is validated with bounds as the database (shift +-720, shorten 1 to 1440, the value only for its behavior, an
    activation that ends after it starts, up to 200 modes, 5000 rules and activations, 1000 exams; the mode name is `max(400)`, looser than the
    database's 60 on purpose). A mode is used whole or not at all (review fix): if any rule or activation of a mode is invalid, that mode, its rules and
    its activations are all dropped, because a missing rule or activation would change what the mode does and the safe direction is ringing; one too
    broken to name its mode drops every mode. An invalid mode row or exam is dropped alone (nothing then applies for it). Everything dropped is counted
    in `dropped.modeRows`. The cache stores `modes` beside the events and cheat days in `schedule.json` (optional there, so an older file loads), and
    `AlarmScheduler.refillIfStale` passes them to `expandSchedule`.
  - **Exam sessions.** `sessionStateOf`, `examProgress` and `planCatchUps` take the modes: a session a mode pauses is `skipped` (never `missed`), so
    sleeping through Sick does not earn a catch-up the day after.
  - **Known limits.** History is recomputed from the current data: editing a mode's rules or default, deleting a custom mode, switching a built-in
    off, deleting an exam (Exam mode's past window disappears) or changing the exam lead changes what was paused in the past, and so past scores.
    Manual and range activations are stored and keep their history. The mode applies to one-off alarms too (through the default), but rules are
    editable only for repeating ones. A mode cannot be switched to "Normal" over a planned one. The Kotlin engine needs nothing; a Kotlin mirror of
    `modes.ts` is needed only if Android ever expands the schedule itself.
  - **Test timing.** `schedule-parity.test.ts` (30 days of every alarm on a fake clock) took 4 to 5 seconds per case against the default 5 second
    limit and failed whenever the machine was busy, also before phase 5. Its top-level `describe` now has a 30 second timeout.
  - **Verification.** The migration and `supabase/tests/security_checks.sql` (306 rows, all PASS) were run against PGlite with stubbed Supabase roles,
    together with a probe (79 checks) for: built-ins created once per user, identity and `user_id` not client-writable, cross-user `mode_id`,
    `event_id` and random ids denied on rules and activations, rule shape bounds (shift +-720, shorten 1 to 1440, value only for its behavior), the
    unique `(mode_id, event_id)` upsert, the manual switch (open-ended, bounded, since this morning, supersession, back to normal, future and
    8-days-back starts denied, inactive and foreign modes denied), anon denied on every table and RPC, the settings column bounds, and cascades.

- **Feedback round 1: habits (2026-10-06).**
  - **Yearly and template alarms are not habits (`isHabit`).** Chosen: exclude every `repeat_unit = 'year'` alarm and anything with a `group_id`, not just
    template-shaped pairs. The owner's example is the birthday template, but a rank needs 5 scored occurrences, so any yearly alarm would be
    "Unranked" for 5 years; a permanent "0 of 5" row on Stats says nothing. `group_id` is also excluded explicitly so a pair whose titles or repeat were
    edited by hand still stays out. Side effect: the 180-day history read no longer includes yearly alarms. The Modes rule editor still lists them
    (a mode may reasonably pause a birthday prep alarm).
  - **One pooled Prayer habit (`pooledPrayerHabit` in `habits.ts`).** Each prayer event is still scored by `computeHabitStats` (weights, grace, prayer-day
    matching and `prayers_enabled_since` are untouched); `computeHabitsReport` then sums the five into one `HabitStats` with `eventId = PRAYER_HABIT_ID`,
    `pooled: 'prayer'`. Score = 100 x sum earned / sum possible, the overall score's own formula. The overall score takes that one entry with its summed
    numerator and denominator, which is numerically what five separate habits gave, so the overall number did not move; Prayer is one entry in "ranked
    habits" now. If the owner wants Prayer to weigh like one daily alarm instead of five, divide its earned and possible by the number of prayer events
    before pooling (one line).
  - **The prayer streak counts prayer-days.** An occurrence belongs to the day it was computed for, `prayerDayOf(config, prayer, instant, tz)`, the same day
    completions are matched by (review fix: bucketing by the local date of the instant put an Isha pushed past midnight by an offset on the next day, and
    would split the five of one day over two). Day outcome (`prayerDayOutcome`): any miss makes it missed; else any pending makes it pending; else any done
    makes it done; only excused or paused keeps a streak alive. Streak rules are then the habit rules: done adds, missed resets, pending skipped.
    Two incomplete days are left out of the days, `scoredDays` and the streak altogether (review fix): the first day when the window starts part-way
    through it (the scoring floor is the window start, `created_at` or `prayers_enabled_since`, whichever is latest), even if a prayer on it was missed,
    and the last day while its later prayers have not come yet, because occurrences only exist up to `now` and a streak would grow at Fajr. A day is
    "incomplete" when it holds fewer occurrences than there are prayer events. The prayers on those days are still in the counts and the score.
  - **Ranked from 5 scored prayer-days, not 5 prayers.** Five scored prayers is one day. `scoredDays` is the evidence count and Stats says "3 of 5 days
    scored"; `scored` stays done + missed (prayers).
  - **The badge in the prayer sheet** is the pooled one ("All five prayers together"); the pre-prayer reminders show none, as before.
- **Feedback round 1: calendar visibility.** `events.show_in_calendar boolean not null default true` and `settings.show_prayers_in_calendar boolean not null
  default false` (migration `20261006173000_show_in_calendar`; `events` is covered by the table-wide grants, the settings column is granted for insert and
  update like `exam_mode_days_before`; `security_checks.sql` checks grants, NOT NULL and defaults). A prayer follows only the settings flag and ignores its own
  row's flag (ten rows would be ten things to keep in step). The flag is read in one place, `isHiddenFromCalendar` (`calendar-events.ts`);
  `expandOccurrences` still returns every occurrence with `hidden`, and `visibleOccurrences` is the only filter, so `dayImpact` keeps counting hidden alarms.
  Nothing in core's occurrence rules, the schedule list, the engines or habit scoring reads it; Electron's zod schemas list both fields (optional booleans with
  `.catch(undefined)`, so a malformed value reads as absent and can never drop an event or reject a push) and never use them, tested by comparing the schedule of
  hidden and visible rows. The toolbar "Show hidden" toggle appears only when something is hidden
  (an active alarm with the switch off, or prayers on and hidden), is kept in `localStorage` through `device-preference` (`show-hidden-preference.ts`; a
  refused write still holds for the session) and shows hidden alarms faded with an eye-off icon (and a "Hidden" badge in the Agenda). The Agenda says "N
  hidden alarms ring in this period" when it is quiet only because of hiding; the number counts distinct alarms (not
  rings) and leaves the prayers out (`hiddenAlarmCount`). The birthday switch sets both alarms; the exam switch sets the exam alarm and
  every session, is read back from the exam alarm on edit (like the lead), updates sessions still to come in place (`diffExamAlarms`), and a catch-up copies
  the flag of the session it replaces.
- **Feedback round 1: category colors.** `alarmCategoryOf` (`events/category-colors.ts`): `exam_role` exam / session (catch-up when `catch_up_of` is set) and
  `group_id` (birthday). The colors are `--cat-*` tokens in `index.css`, in oklch, with separate light and dark values. Rose (hue 8) for birthdays; indigo
  (hue 275) for the exam family: the exam alarm is a solid fill, a session a soft tint with a bold left edge, a catch-up the same tint outlined. The tinted
  chip is also what sets them apart from the picker's solid blocks: rose sits between the picker's red and pink, so hue alone would not. Each category has an icon (gift,
  graduation cap, open book, rotate-back arrow), so color is never the only cue. Contrast (WCAG, computed from the oklch values): text on fill 9.98 (birthday) /
  8.32 (exam) / 9.98 (revision) in light, 10.77 / 7.76 / 11.24 in dark; accent edge against the page 4.36 / 8.71 / 5.14 in light (white) and 7.43 / 8.42 / 6.67 in dark.
  The category color wins over `events.color`; the form shows "... alarms have a fixed color" instead of the picker (the template and exam forms never had one).
  Week and Month share the `.cat-*` classes; the month dot takes the accent through FullCalendar's per-event color (a CSS variable string). Prayer styling, cheat-day,
  paused and hidden treatments stack on top.
- **Holidays (owner request, 2026-10-12).** Display only: Tunisia's public holidays (or any country's, picked in Settings) and Islamic holidays on Week, Month
  and Agenda. They never ring, are not in the schedule list or the engines, are not habits and are not in the pass logic; nothing in `packages/core`'s
  occurrence rules reads them. Migration `20261012090000_holidays` adds `settings.holiday_country` (ISO alpha-2 or null), `islamic_holidays` (bool, default
  false) and `hijri_offset_days` (smallint, -2 to 2, default 0), granted for insert and update by column; existing `Africa/Tunis` rows start as TN with Islamic
  holidays on. `security_checks.sql` checks the grants, NOT NULL, the defaults and both value checks. There is no per-holiday editing and no toolbar toggle: the
  three settings are the switch (country None and Islamic off draws nothing).
  - **Country holidays: `date-holidays` 3.37.0** (ISC code, data CC-BY-3.0, so attribution applies; actively maintained, last release 2026-09-20; 207 countries; works
    offline, the data is in the package). Tunisia is covered with its four Hijri-dated holidays (1 Muharram, 12 Rabi' al-awwal, 1 Shawwal, 10 Dhu al-Hijjah)
    plus the fixed ones. Nager.Date was rejected (a web API, no offline mode). The library and its world dataset are about 1.4 MB minified (238 KB gzipped, of which
    725 KB minified is moment-timezone data it pulls in), so `country-holidays.ts` loads it with a dynamic `import()`: it is its own chunk, fetched only when a country is
    set or the Settings country list is opened, and the main bundle grew by about 15 KB for all the holiday code. Only `type: 'public'` is kept (the library also
    lists observances, bank and school days) and only nationwide days (no states or regions). Names come out in English, then French (the owner reads both;
    Tunisia's own national holidays have French and Arabic names only), then the country's own language. CC BY 3.0 attribution ("Public holiday data: date-holidays by commenthol, CC BY 3.0, https://github.com/commenthol/date-holidays") is in the README,
    under the Settings country picker, and in `THIRD_PARTY_NOTICES.md` at the repo root (the library, its parser and their bundled dependencies with licenses), which
    `electron-builder.yml` copies to `resources/THIRD_PARTY_NOTICES.md` in the installer.
  - **Islamic holidays: `Intl`, no dependency** (`packages/core/src/holidays.ts`). `Intl.DateTimeFormat('en-u-ca-islamic-umalqura')` in UTC on the civil day, falling back
    to `islamic-civil`, and to "no Islamic holidays" when neither resolves (a runtime without the calendar silently formats Gregorian, so `resolvedOptions().calendar`
    is checked). Node 24 (ICU 78) and Chromium (so Electron 44 and the web build, checked in Chromium) have it. Holidays: Islamic New Year (1 Muharram), Ashura (10 Muharram),
    Mawlid (12 Rabi' al-awwal), Isra and Mi'raj (27 Rajab), Ramadan (1 Ramadan, the whole month as a run), Laylat al-Qadr (27 Ramadan, labelled "likely"), Eid al-Fitr (1 Shawwal,
    one day), Day of Arafah (9 Dhu al-Hijjah), Eid al-Adha (10 Dhu al-Hijjah). Hijri days start at sunset, the calendar day here is the civil one, so Laylat al-Qadr
    (the night of the 27th, which begins on the evening of the 26th) is shown on the 27th as most printed calendars do.
  - **Verification.** The computed dates match R.H. van Gent's published Umm al-Qura table (Utrecht University, webspace.science.uu.nl/~gent0113/islam/ummalqura_principal.htm)
    for 1 Muharram, 12 Rabi' al-awwal, 1 Ramadan, 1 Shawwal and 10 Dhu al-Hijjah in 1446 to 1449 AH, and the other days against ummalquracalendar.org and hijria.com
    (`packages/core/test-vectors/islamic-holidays.json`, 24 dates and both Ramadan lengths: 30 days in 1447 AH, 29 in 1448 AH). These are the astronomical Saudi dates.
  - **The adjustment.** Tunisia, like most countries, starts months by local moon sighting, so Eid can be a day off Umm al-Qura. `hijri_offset_days` shifts every Hijri-derived date:
    the date shown for day D is the computed Hijri date of D minus the offset (so +1 moves 1 Muharram one civil day later). `date-holidays` has no such option and its own Hijri
    table is fixed, so the app shifts the library's answer for every holiday whose rule is Hijri-dated (`parseHijriRule` reads '10 Dhu al-Hijjah', '1 Shawwal P3D', ...); a
    "if Sunday then next Monday" substitute rule is not re-applied after the shift (it only matters to countries whose weekend is not Friday and Saturday). The Settings
    stepper shows the next Ramadan start live ("Mon, Feb 8, 2027 (1448 AH)") so it can be checked against the announced date before saving.
  - **Merging.** A country holiday that is the same Hijri day as an Islamic one (the Eids, Islamic New Year, Mawlid, ... all count) becomes one entry: religious style, tagged "Public
    holiday" (flag beside the mosque), on the computed day, as long as the country's own span (Eid al-Fitr is 3 days in the UAE). They merge when within two days of each other: the
    library's own Hijri table matches the runtime's from 2024 to 2029 (a test walks Tunisia's six years) and differs by a day on a few dates from 2030, which would otherwise show twice.
    With Islamic holidays off, a country's Hijri-dated holidays still show, as plain public holidays, with the adjustment applied.
  - **Calendar.** `useHolidays(range)` merges the computed Islamic holidays with the lazily loaded country list (the last list stays on screen while paging to another year; a failed load shows
    one line and the Islamic ones still show). Holidays are all-day FullCalendar events, so Week gets an all-day row only when the visible days have one (it was off before), Month gets chips
    in the cell, and a multi-day holiday is one bar. A click on one opens nothing. Ramadan is a chip on its first day ("Ramadan begins") and each of its days gets a faint green wash
    (`.stretch-day`, a colour like `.mode-day`, which can share the day) and "Ramadan 12" beside the date, so it does not take a row in every week. The Agenda lists a holiday's day even
    when nothing rings (like cheat and mode days), as a tinted note under the day heading with the icon, and says "Ramadan, day 12 of 30" on the days inside the run.
  - **Colors and icons.** New tokens `--hol-public-*` (amber, hue 75 to 85) and `--hol-religious-*` (green, hue 165) in `index.css`, light and dark, outside the picker palette and the `--cat-*` family:
    a flat tinted chip with a thin outline (the categories have a heavy left edge, the prayers are outlined in the foreground colour). A flag icon for a public holiday, a mosque for an Islamic
    one, both for a merged one (the prayers keep the moon and star). Contrast (WCAG, computed from the oklch values): ink on the chip fill 9.2 (public) / 9.0 (religious) in light, 11.2 / 11.4 in dark;
    accent edge and icon against the page 3.7 / 4.0 in light, 9.8 / 9.1 in dark, against the chip fill 3.4 / 3.6 in light, 6.8 / 6.3 in dark.
  - **Settings.** A "Holidays" section: a searchable shadcn combobox of "None" plus the 207 countries (the list loads the first time it opens; until then it holds None and the chosen country,
    named through `Intl.DisplayNames`), an "Islamic holidays" switch (disabled with a note when the runtime has no Hijri calendar), and the stepper, which only appears when something Hijri-dated shows.
    All three save with the page's Save button through the existing `updateSettings` UPDATE (never an upsert), and `realtime-handlers.ts` reads them from a settings change.
  - **Electron.** `desktop-payloads.ts` declares the three fields optional with `.catch(undefined)` (a malformed value reads as absent and never rejects a push); main never uses them.
  - **Modes.** The Ramadan mode's Planned dates has a "Use Ramadan 1448 dates" button that fills the two date pickers from the Hijri calendar (with the adjustment); the person still reviews and adds.
    It names the Hijri year instead of "this year" because the next Ramadan is often in the following calendar year.
  - **Known limits.** Eid al-Fitr and Eid al-Adha are one day (Tunisia gives more days off; the library lists one for Tunisia and the owner asked for one). Regional holidays are not shown. The
    library's data is community-maintained and licensed CC-BY-3.0. Public holiday dates that depend on a decree (Tunisia sometimes moves a bridge day) are not in it.

- **Android alarm engine (build-order step 3, stage 1; 2026-10-13).** The native side of the v2 contract, in `android/`: a local Kotlin Capacitor
  plugin (`AlarmEngine`), a pure engine ported from `electron/src/scheduler.ts`, and the Android parts around it (receivers, service, alarm
  screen). The app is not wired to it yet (stage 2, step 6); a debug build is driven by adb broadcasts and, for the plugin, over the WebView's
  DevTools port.
  - **Versions.** Capacitor 8.5.3 (`@capacitor/core`, `@capacitor/android`, `@capacitor/cli`, pinned exactly in `app/package.json`; the latest
    stable on npm today and the generator of the `android/` project), Gradle 8.14.3 (wrapper), AGP 8.13.0, Kotlin 2.3.21 (Kotlin 2.4 exists; 2.3.x is
    the line AGP 8.13 was released against and 2.4 was not tried), `compileSdk` and `targetSdk` 36 (Capacitor 8's own values; the SDK has 36.1 and
    37 installed but nothing needs them), `minSdk` 24 (Capacitor 8's default). Gradle must run on JDK 17 to 21; the machine default `java` is 26, so
    the Taskfile tasks pin the installed JDK 21 through `JAVA_HOME`. The only new test dependency is `org.json:json` (the real implementation, because
    Android's is a stub on the JVM). Capacitor adds three packages and about 400 lines to `pnpm-lock.yaml`; none is imported by the app yet, so the desktop
    bundle is unchanged.
  - **Two web builds.** `app/dist` is the Electron input and is never written for the phone: `task android:web` builds into `app/dist-android`
    (gitignored) and `cap sync` copies it into `android/app/src/main/assets/public` (gitignored by the generated `.gitignore`). The service plays the web
    app's own `sounds/{bell,chime,pulse}.wav` from there, so nothing is stored twice; if the files are missing it falls back to the system alarm tone, and
    `custom` (the desktop's own prayer file) plays the bell on Android for now.
  - **Foreground service type: `systemExempted`, `mediaPlayback` as the fallback.** Android 14 requires a type. `systemExempted` is the one the
    platform documents for apps holding `SCHEDULE_EXACT_ALARM` or `USE_EXACT_ALARM`, it has no timeout, and Android 15 does not restrict it from a
    `BOOT_COMPLETED` receiver, while it does restrict `mediaPlayback` there. If a platform refuses `systemExempted` (it throws when the app lacks the
    permission) the service retries with `mediaPlayback`, because a silent alarm is the worse failure; both types and both permissions are declared.
    Verified on the Android 17 emulator: `types=0x400` (systemExempted), `getFgsAllowStart=ALARM_MANAGER_ALARM_CLOCK`.
  - **Exact alarms: `USE_EXACT_ALARM`, plus `SCHEDULE_EXACT_ALARM` only up to Android 12.** `setAlarmClock` needs one of them from Android 12 (it throws
    `SecurityException` otherwise), and from Android 14 `SCHEDULE_EXACT_ALARM` is denied by default for new installs. This is an alarm clock app, so
    `USE_EXACT_ALARM` (Android 13+) applies: granted at install, not revocable, no settings screen. The Play policy declaration it implies does not apply to
    a sideloaded app. `canScheduleExactAlarms()` is still checked, `openPermissionSettings('exactAlarm')` opens the request screen, and if scheduling ever
    throws the engine falls back to an inexact alarm that survives Doze instead of none.
  - **Full-screen intent.** `USE_FULL_SCREEN_INTENT` is declared. From Android 14 it can be revoked: `NotificationManager.canUseFullScreenIntent()` is the
    status and `ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT` the screen. It is granted on the emulator (API 37); on HyperOS it is unverified (see below).
  - **One alarm outstanding, and every ring comes from it.** The engine schedules only the soonest of: an occurrence in the list not yet handled and not older
    than the grace window, a snooze wake-up, a re-fire. `AlarmReceiver` evaluates and reschedules. A boot, an update, a clock or zone change only reschedules;
    something due inside the grace window then has a trigger time in the past, so the alarm fires at once and the receiver rings it. This keeps one path to
    the foreground service (an alarm-clock alarm exempts it from the background-start rule; `dumpsys` shows `ALARM_MANAGER_ALARM_CLOCK`) and avoids starting
    a `mediaPlayback` service from a boot receiver. Creating the engine in a new process also sets the alarm again (idempotent), which is what rings an
    alarm again after the process was killed while it rang: the system restarts the sticky service, the engine has made the alarm due, and the alarm wakes it.
  - **Storage.** `schedule.json` (the list without `refillSource`, rewritten by a push) and `state.json` (ringing and snoozed alarms with their own copy of
    text and snooze rules, `handledThrough`, pending and known completions, the last horizon notice), temp file, fsync, rename. A file that cannot be read is
    renamed to `*.corrupt-<time>` and the engine starts without it, like electron's two files. Room was rejected: nothing is queried and the list is replaced
    whole. The files are in device-protected storage (`createDeviceProtectedStorageContext`), the receivers, the service and the alarm screen are
    `directBootAware` and `LOCKED_BOOT_COMPLETED` is handled, so after a reboot the alarms ring before the first unlock (review change). The decision that
    follows from it: the whole schedule, including alarm titles and notes, is readable by the app while the phone is locked and sits in the device-protected area;
    that is accepted because it is the owner's own phone and an alarm clock that stays silent after an overnight restart is the worse failure. Files of the first
    build (credential-protected `filesDir`) are moved over once, as soon as the user is unlocked (`StorageMigration`). Verified on the Android 17 emulator
    with a PIN: reboot, user state `RUNNING_LOCKED`, `LOCKED_BOOT_COMPLETED` rebuilt the alarm, it rang over the secure lock screen without any unlock.
  - **Payload validation repairs towards ringing; electron drops.** The bounds are electron's zod schemas. An unusable envelope (version, timestamps, settings
    without a user id, more than 5000 occurrences or event infos) rejects the push and keeps the previous schedule. Otherwise rows are handled one at a time:
    an occurrence whose id, event or instant is unusable, a duplicate, an info that is not an object or not keyed by an event id, and occurrences of events
    without info are dropped and counted (`dropped` in the result). An event info that is merely out of range is repaired instead of dropped (blank title
    becomes "Alarm", `maxSnoozes` clamped to 0 to 10 and 0 when unreadable, `snoozeMinutes` at least 1), and `silenced` or `completed` that is not a boolean reads
    as false, so nothing a bad row says can silence or complete an alarm. Electron drops such an event with all its occurrences; here there is no refill source
    to recover from.
  - **Completion matching is by exact instant.** An occurrence is done if its list flag, the known completions (anything flagged in any push, plus every Done
    made here, kept 7 days) or the pending ones say so, at its instant or, for a shifted one, at `originalAt`. Not ported: the prayer-day match
    (`prayerDayKey` needs the prayer times) and the shift-rule match instants of `ModeTimeline.matchInstants` (needs the modes). Both are applied by core
    when it builds the list, so a push that follows a change carries them; between pushes a Done made on this phone is matched exactly, which is the normal case.
  - **`peekCompletions` + `ackCompletions(ids)` instead of a draining read (review change).** The first design returned and forgot the rows, so an upsert
    that failed or was interrupted lost them. Now the plugin returns the pending rows without removing anything and the app acknowledges by row id after the
    server accepted them; the unacknowledged rows survive a restart. The adapter interface in core says the same (`peekCompletions(): Promise<CompletionRow[]>`,
    `ackCompletions(ids): Promise<void>`); the desktop adapter returns nothing and ignores the ack because main's flusher owns that queue, and `DesktopApi` is
    unchanged. A completion is known (never rings again) from the moment of Done, acknowledged or not.
  - **The alarm screen and the sound belong to different components.** The service owns the sound (so it outlives the screen), the activity is the UI. The
    activity is in its own task, out of recents, shown over the lock screen, back swallowed (a registered back callback on Android 13+ and `onBackPressed`
    before; lint flags the legacy method for apps targeting 36). Home or the power button leave the sound on and the ongoing notification up. A destroyed
    activity without a choice (swiped away, killed) silences the sound and re-fires after `refire_seconds`, the spec's rule. With several alarms ringing the
    oldest is shown and the others queue ("+N more ringing").
  - **An unlocked phone in use gets the heads-up notification, not the screen.** The full-screen intent starts the activity only when the device is locked or
    the screen is off; otherwise Android shows the notification as a heads-up banner and the sound plays until Done or Snooze. The service also tries to start the
    activity itself, which a phone that grants "Display pop-up windows while running in the background" (HyperOS) allows. Seen on the emulator.
  - **Doze.** The alarm carries `FLAG_WAKE_FROM_IDLE` and the engine's other wake-up (the horizon check) is `setAndAllowWhileIdle`. Deep Doze cannot even be entered
    while an alarm-clock alarm is within the hour (`cmd deviceidle force-idle deep` answers "Unable to go deep idle" until the alarm is further away).
  - **Horizon.** The engine cannot expand recurrences, so when under 7 days of list remain (or it has run out) it posts one notification a day, "Open Alarm
    Calendar to keep your alarms scheduled", checked by a coarse alarm. A periodic job that could re-push without the app was rejected: nothing outside the
    WebView can build the list. Stage 2 should re-push on every launch and focus, as the desktop app does.
  - **Time and zone changes.** `TIME_SET` and `TIMEZONE_CHANGED` reschedule, and inside the grace window an occurrence that became due rings. A clock set back
    leaves the per-event watermarks in the future, so occurrences between the new and the old time are skipped until it catches up (electron behaves the same).
  - **Permission panel.** The four platform checks are exact. HyperOS adds three switches the platform cannot show: autostart, "display on lock screen" and "display
    pop-up windows while running in the background". They are read through MIUI's own app-ops (10008, 10020, 10021) by reflection and reported `unknown` when the
    OS does not answer; `unknown` must not be shown as denied. Their screens: `com.miui.securitycenter` `AutoStartManagementActivity` and
    `PermissionsEditorActivity` (action `miui.intent.action.APP_PERM_EDITOR`), both present on HyperOS 3.0 (checked with `cmd package resolve-activity`);
    battery "No restrictions" has no known screen on that build (`com.miui.powerkeeper` `HiddenAppsConfigActivity` is gone), so it opens the system's
    `IGNORE_BATTERY_OPTIMIZATION_SETTINGS`, then the app page. The first request for notifications uses the system dialog, later ones the settings page.
  - **Known limits.** The alarm stream volume is not forced up (a muted alarm stream is silent); the sound is not the user's custom prayer file; a
    dismissal by swiping needs the activity to be in recents, which it deliberately is not, so that path is exercised by the destroy callback (debug
    `CLOSE_SCREEN`) and not by a swipe.
  - **A late delivery still rings (review fix, both engines).** With `grace_minutes = 0` an alarm delivered even a moment late was skipped, because the
    window was `late <= 0`. The ring window is now never under 60 seconds in the Kotlin engine (`DELIVERY_TOLERANCE_MS`) and in electron's scheduler
    (`DELIVERY_TOLERANCE_MINUTES = 1`, applied in `graceMinutesOf`, so it also covers the look-back of the due scan): an occurrence 1 s late rings at grace 0,
    one 61 s late is skipped. Two shared vectors pin it for both engines. Core's `shouldRingMissedOccurrence` is unchanged.
  - **The snooze label is one text everywhere (review change).** `snoozeUi` in core now returns "Snooze 5 min · 2 left"; the desktop's own shortening
    function was removed and the shared vectors assert the exact string for both engines.
  - **A ringing alarm must always be reachable (review fix).** Opening the app (`MainActivity.onResume`) goes to the alarm screen when anything rings; the ringing
    notification has a delete intent that puts it back; the service re-posts it, renews its wake lock and tries to bring the screen up every 30 s while anything
    rings. A `MediaPlayer` wake mode (`PARTIAL_WAKE_LOCK`) is set as well. With `POST_NOTIFICATIONS` denied the alarm still rings (the foreground service and
    the sound do not need it), but without the notification there is no full-screen intent, so on a phone that does not allow a background activity start the
    screen does not come up on its own (seen on the emulator: sound and service, screen stays off, tick every 30 s). Stage 2's permission dialog must therefore
    block until notifications and the full-screen intent are granted.
  - **Foreground start failures and damaged state.** If neither foreground type is accepted the service stops itself and a retry alarm is set in about 10 s (never
    later than something the engine wants sooner). A snoozed alarm with no wake-up time (a damaged file) is treated as ringing and due now. If one push carries an
    event info that is unusable but keyed by an event id, that event's ringing and snoozed alarms are kept, not dismissed.
  - **Test status.** JVM: 69 tests (`task android:test`), 15 of them the shared vectors, which also run against the real electron scheduler
    (`electron/src/engine-vectors.test.ts`). Android 17 emulator (not the owner's phone): ring before the first unlock after a reboot with a PIN set, app opened while ringing shows the alarm screen, a swiped-away notification comes back, ring with notifications denied (no screen, see above), ring with the screen off, snooze limit, no-snooze alarm, re-fire after
    the screen was destroyed, app process killed, process killed while ringing, reboot, time change, bridge round trip. Not done: the HyperOS phone, whose
    installer refused the debug APK (`INSTALL_FAILED_USER_RESTRICTED`; Developer options, "Install via USB" and "USB debugging (Security settings)" are off, which also
    blocks `adb shell input`).

- **Android app wiring (build-order step 6, Android half; 2026-10-13).** The app now talks to the engine; how to build and test it is in `docs/android.md`.
  - **One new dependency: `@capacitor/app` 8.1.2** (pinned exactly like the other Capacitor packages; peer `@capacitor/core >=8`). It is the only way to get the activity's
    `resume` and the hardware `backButton` event: the WebView's own `focus` and `visibilitychange` are not reliable there. `registerPlugin` and `SystemBars` come from `@capacitor/core`
    (no new package). The desktop bundle carries a few kB more of Capacitor core; every Android call is behind a platform check.
  - **`CapacitorAlarmAdapter` sends the payload without `refillSource`** (every event row, desktop only). `openPermissionSettings()` takes an optional `kind` that the core interface does not have; the
    permissions UI uses it, a call without one opens the app's own settings page. The adapter is chosen when the platform is `android` and `Capacitor.isNativePlatform()`; a page that only
    looks like Android gets the no-op adapter and a console warning.
  - **Completion upload copies the desktop rules** (`completion-flush.ts`): peek, upsert one row at a time with `onConflict: 'event_id,occurrence_at', ignoreDuplicates: true` (first completion wins),
    acknowledge exactly the rows the server answered for. Only Postgres 42501 (RLS), 23503 (the event is gone), 23505 and a 409 are permanent: the row is logged, acknowledged (forgotten) so it cannot block the rows behind it, and the person gets one
    toast per session. Every other failure, any 4xx included (a 400, PGRST204 after schema drift, an expired token), is transient: the run stops and the row stays, because losing a completion is
    worse than retrying one. `electron/src/supabase-sink.ts` uses the same rule (review change; it first treated every 4xx as permanent), and only logs. Rows of another user stay in the engine
    (logged once per session), and a run stops before its next upload if the signed-in user changed since it started.
    It runs from the session alone, not behind `useLiveSync`'s `ready` gate, so a Done made offline is uploaded when the network returns even if the calendar itself could not load.
  - **No local cache of the app's data on the phone.** The spec's step 6 mentions one; the engine's stored schedule is the offline copy that matters (it rings with no app and no network), and
    the app cannot build a new schedule from data it does not have. A launch without network pushes nothing and the engine keeps ringing from the 60 days it holds; the "open the app to
    extend" notice covers the rest. The schedule is pushed as soon as the first load finishes, which is also when the calendar appears. A cache would be a separate decision (what to persist,
    how to keep it private on the device).
  - **Re-push triggers.** First load, every store change (already the case), `resume`, window focus, and once a day while open. A resume or focus with unchanged inputs and a list under an hour old
    pushes nothing (the existing rule). `AlarmController.updateHorizon` now cancels the "extend your alarms" notification once a pushed list reaches 7 days or more, so the notice does not outlive
    the fix.
  - **Permission dialog.** Required: notifications and full-screen alarms (see the engine entry: without them an alarm can ring with no screen on a phone that blocks background starts). While one is
    missing the dialog cannot be closed (no X, no outside click; Escape and the back button are ignored). Optional: exact alarms, battery, and on Xiaomi autostart, lock screen and background
    pop-up. "Remind me later" holds until the next launch or for an hour, not until the next resume: the alarm screen's Done returns to the app, and asking about the battery after every alarm would be
    nagging (a deviation from "every launch/resume" for the optional ones only; a missing required permission blocks on every resume). A red chip under the calendar header stays while an optional one is
    denied. A HyperOS switch the OS answers `unknown` for is "Check manually": listed in the dialog and in Settings, never counted as denied, never a reason to open the dialog or show the chip. Exact
    alarms are optional because `USE_EXACT_ALARM` is granted at install on Android 13+ and the engine falls back to an inexact alarm if scheduling ever throws.
  - **Back button.** One handler, mounted at the top of the app (`App`), so it covers loading, the sign-in screen and the load error too: an open overlay first; the sign-in screen minimizes the app; session restore, first
    data load and its error do nothing, so a stray press never closes the activity under a half-started session; then, on the app's screens: it asks the topmost open overlay (`[data-open]` dialog, alert dialog or listbox, which base-ui marks) to close with an Escape key event, so a
    dialog that refuses to be dismissed (the blocking permission dialog) also refuses back; otherwise `navigate(-1)` when react-router has an earlier entry, else the calendar, and on the calendar
    `App.minimizeApp()` (the platform's own behaviour since Android 12; `exitApp` would also finish the activity and drop the WebView). It talks to the hash router through the address (`history.back()`, `location.replace('#/')`), which the router follows.
  - **Insets and keyboard are Capacitor's.** `SystemBars` (core, `insetsHandling: css` by default) gives `env(safe-area-inset-*)` on WebView 140 and later and pads the decor view otherwise; it also
    resizes the page for the keyboard, which the emulator confirmed for the sign-in form and the event sheet. The existing CSS already used `env()`. The system bar icon style follows the app's theme
    through `SystemBars.setStyle`. Untested: a WebView older than 140 (the fallback pads the decor view, whose colour is the window background, not the app's).
  - **Hidden on Android:** the desktop autostart switch (already platform-gated), the prayer sound from a file (already desktop-only; the picker shows the three bundled sounds) and "Use my location" (the
    manifest declares no location permission, so the WebView could never answer it).
  - **Tooling.** `task android:web` builds with `--mode android`, so `app/.env.android` may override `app/.env`; nothing else changes. `android:run` installs and starts. The Gradle tasks call
    `cmd /c '.\gradlew.bat'` because `./gradlew.bat` does not run from go-task here (cmd takes `./` as a switch, and the current folder is not on its search path).
  - **Verification seam.** `VITE_ALARM_DEBUG=1` at build time adds a fake Supabase (REST answers from memory for `example.supabase.co`, a planted session) and `window.__alarmDebug`; the gate is two
    compile-time constants (the flag and the dummy project URL), so the real bundle has neither (checked on the built APK: it has the project ref and none of `example.supabase.co`, `__alarmDebug`). It exists because the dummy project cannot sign in.
  - **Test status.** App 592 tests (50 files), core 479, electron 259, Kotlin JVM green. Emulator (Android 17, API 37): the bundle loads edge to edge; the sign-in code request fails with a readable message; the
    permission dialog (blocking, then optional-only, deep links to the notification dialog, the battery screen and the full-screen-intent screen, re-check on resume); the schedule the app builds from its stores
    reaches the engine and rings; Done then peek returns the row; an upload that fails (503) acknowledges nothing and keeps the row; the retry uploads once and acknowledges it; the back button (blocking dialog
    stays, a sheet closes, Settings returns to the calendar, the calendar leaves the app); keyboard resize. Not done: the owner's phone (its installer still refuses, see above), the HyperOS switches (the
    emulator is not Xiaomi: unit-tested only), a WebView older than 140.

- **Agent CLI `alarm-cal` (2026-11-08).** Full guide in `docs/cli.md`; code in `cli/`, skill in `.claude/skills/alarm-calendar/`.
  - **Migration `20261108030215_agent_keys`.** `events.agent_key` and `exams.agent_key`: nullable text, check `^[a-z0-9][a-z0-9/_.-]{0,99}$`, unique per user among non-null values (`(user_id, agent_key) where agent_key is not null`, inactive rows included, so a soft-deleted alarm keeps its key and a plan that names it again re-activates it instead of creating a second one). `events` and `exams` already carry table-wide INSERT and UPDATE for `authenticated`, so no grant or policy changed. `security_checks.sql` gained 18 rows (361 in all, run against PGlite with stubbed roles; a probe also showed duplicate and malformed keys rejected, the same key allowed for two users, and `anon` locked out).
  - **The app does not read, set or show `agent_key`.** Its updates only name the columns they change, so an alarm edited in the app keeps its key, and nothing in the app needs the migration (it would otherwise have had to grow a second "column missing" fallback like `group_id`'s for a column nobody renders). The optional "set up by agent" hint was left out for that reason.
  - **Shared pure logic moved into `packages/core`, the app re-exports it.** `wall-time.ts` (zoned date/time helpers), `repeat-presets.ts`, `event-colors.ts`, `event-form-values.ts` (the alarm form's values and their conversion to columns, `EventWriteInput`), `exam-plan.ts` (`planExam`, `diffExamAlarms`, `examToFormValues`, `ExamWriteInput`) and `settings-columns.ts` (the select list and the writable columns). The app's old files are thin re-exports, the zod form schemas stay in the app, and all existing tests pass unchanged.
  - **Writes go through the signed-in user's session and the publishable key only**, under RLS, exactly like the app. Settings use `.update()` (never upsert); built-in modes come from `ensure_builtin_modes`; the mode switch is the `set_manual_mode` RPC; `prayers_enabled` is the `set_prayers_enabled` RPC. No service-role key exists anywhere; a secret-looking key is refused at configuration time.
  - **Sign-in is the app's emailed code** (`signInWithOtp` with `shouldCreateUser: false`, so a typo cannot create an account; `verifyOtp`). Two steps for agents. The session sits in `%APPDATA%\alarm-calendar-cli\session.json` (directory ACL limited to the user on Windows through `icacls`, mode 0700 elsewhere), written atomically, never printed. The refresh token rotates, so a cross-process lock file makes two commands that refresh at once refresh only once.
  - **The plan is the whole desired state per item, matched by agent key.** An existing alarm keeps its start date unless the plan names one, which is what makes `apply` idempotent (a default of "today" would otherwise move the series every day). Only changed columns are written, so an alarm keeps its id, completions and habit history. `modes` lists only the modes it names; others keep their rules; `"inherit"` removes a rule. `prune` switches off, never deletes, and only inside the plan's namespace. JSON is the one plan format; `cli/plan.schema.json` is generated from the zod schema by every build and a test compares them.
  - **Undo is a local journal** (`journal.json`, last 200 entries, before/after rows per write). Creating something is undone by switching it off (alarms, exams) or deleting it (rules, ranges); a removed rule or range is re-inserted with its id; a mode switch is journalled as the difference of the activation list before and after the RPC, because the RPC may end, delete and add rows. Entries made by another account are not undone. Failure half-way journals a partial entry.
  - **Exams are commands, not plan items**: they reuse the app's planner and diff, and their alarms are not keyed. Birthday pairs made by the CLI are two plain yearly alarms (no `group_id`), titled and offset like the template.
  - **Not done on purpose:** no YAML plans, no confirmation flag, no hard deletes, no wallet writes (passes), no custom-mode creation, no live test against the real project (the owner has to sign in; the suite uses an in-memory store and a fake GoTrue with the real supabase-js).
  - **Review hardening (2026-11-08).** Undo checks `updated_at` (settings: the written columns) against the recorded `after` before reverting anything and refuses with exit 6 unless `--force`; for a multi-step undo, rows a newer entry of the same undo covers are skipped, because reverting it moves them. Finished undo steps are recorded on the entry (`revertedSteps`) so a retry resumes, and a duplicate on a restore-insert counts as restored only if it is the same row. The journal and the refresh both run under file locks (`journal.lock`, `auth.lock`) with owner tokens; a stale lock (8 s, below the 10 s acquire deadline) is renamed to a private name before its age is checked again and it is deleted. Credentials: environment, then `config set`, then the CLI's own repository `app/.env` found from the bundle's location (no working-directory walk). zod is `^4.6.6` in app, electron and cli (GHSA-mrhx-c7xc-m3w5, memory exhaustion on oversized constrained collections); plan files are capped at 1 MB and 200 items inside the schema; an empty `--key-prefix` is refused; the restrictive ACL on `session.json` is re-applied on every write.

- **Windowed prayer alarms and honest scoring (2026-11-20, feedback round 3).** Plan approved by the owner; the choices that are not obvious from the code:
  - **Later / Can't now live on the device only**, in the occurrence state (`windowEnd`, `lastCall`, plus the existing `snoozed` phase and `wakeAt`). They are ring control, not outcomes: nothing to queue or sync, no cross-device conflict (each device rings on its own, spec 6.9). The cost is that Later on the phone does not quiet the desktop, as with snoozes today.
  - **Qada is derived, not stored.** A made-up prayer is a normal `done` row; whether it was on time, late or a qada is `done_at` against the computed window (15 minutes; window end plus 2 minutes of slack). No enum value, no table, so old clients and the existing first-wins upsert keep working. A row without `done_at` (fixtures) counts as on time. Retroactive effect: past rows done more than 15 minutes after the adhan now score 0.8 instead of 1.0, and a prayer stays pending until its window ends instead of after 30 minutes.
  - **Weights:** on time 1.0, late 0.8, qada 0.5 (the old minimum credit), an unmade miss 0 with the doubled denominator weight. One qada a day is 90 (Diamond edge), one late a day about 96, one unmade miss a day about 67 (Gold). A day with a qada and no miss is neutral for the streak (kept alive, not extended), so making a prayer up repairs a streak after the fact. Snoozes are ignored for prayers.
  - **Windows are computed in core only** (`prayerWindowEnd`) and shipped in the list as `windowEnd`; Kotlin never computes one. Offsets are included, so the window matches what the owner sees. A window of a minute or less (offsets that cross) is left out and the prayer keeps the plain alarm rules; so does an older app that does not send it. Electron's zod schema reads a malformed or out-of-range `windowEnd` (not after the prayer, more than a day later) as absent rather than dropping the occurrence, because dropping it would silence the prayer; Kotlin's parser does the same.
  - **Last call = window end minus 20 minutes, half the window when that is shorter** (a 30 minute window rings at 15). Can't now before a minute ahead of the last call quiets until then and flags the state, and from then on (or at the last call ring itself) ends the alarm with no completion. Later keeps only presets that end at least 10 minutes before the window does. The numbers are constants mirrored in TS and Kotlin and pinned by the shared engine vectors.
  - **The "you haven't logged X" reminder text is dropped for a prayer that has a window** (decision: option b), in `prePrayerText` only: the previous prayer's last call (end minus 20) is at or before the next reminder (start minus 15), so the reminder just says "Asr in 15 min". The engines are unchanged for this. With any lead at all, a previous prayer without a window cannot reach the text either (its reminder would come before it), so the old branch is kept only as a defence. Trade-off: a device that was off through a whole prayer no longer mentions it in the next reminder; the Qada list covers it.
  - **`pre_prayer_skip_fajr` defaults to true**, and the migration's column default sets it on the existing row too, so the owner has one night wake-up for Fajr from the next push. An absent field in a cache or push reads as false (reminders as before). `prayer_max_snoozes` and `prayer_snooze_minutes` apply to the reminders only; for a prayer without a window they still apply.
  - **Skipped on purpose:** no "Mark prayed" button in the app (a prayed-but-unlogged prayer is a qada or nothing), no per-device sync of Later, no stored qada flag, no new dependency.
  - **A mobile redesign follows**, so the new UI is small and component-based: `app/src/features/alarm/prayer-choices.tsx` (desktop alarm screen), `app/src/features/habits/qada-list.tsx`, and the Android buttons use the existing `button(...)` helper in `AlarmActivity`.

- **In-app updates from GitHub Releases (2026-11-21).** Owner-approved plan; how to release and how the phone updates is in `docs/releasing.md`. The choices that are not obvious from the code:
  - **One version, 0.2.0, from the root `package.json`.** `app` and `electron` carry copies (`scripts/bump-version.mjs` writes all three and refuses a dirty tree), Gradle reads the root file (`versionName` = version, `versionCode` = major*10000 + minor*100 + patch, so 0.2.0 is 200 and every later version is larger), the web build defines `__APP_VERSION__` from it. The running app asks its shell for the truth: `App.getInfo()` on Android, `app.getVersion()` on desktop.
  - **Release signing from `ALARMCAL_*` properties** (Gradle property, else environment, so a CI could pass them). When they are missing the release build fails with the property names instead of producing an unsigned APK nobody could update from. Debug builds are unaffected. `minifyEnabled` stays false: R8 could strip the plugin classes Capacitor finds by reflection. The keystore never enters the repository and its loss means no installed phone can update (docs/releasing.md says so in bold).
  - **No `applicationIdSuffix`.** Debug and release share the app id so two copies can never both ring; the cost is a one-time uninstall when the owner's phone moves from the debug signature to the release one (documented, with the flush-first step), and a debug install over a release one fails on the signature from then on.
  - **A custom Kotlin plugin (`AppUpdatePlugin`), no new dependency.** `@capgo/capacitor-updater` swaps web bundles only and cannot update the Kotlin alarm engine; `@capawesome/capacitor-app-update` is Play Store only. The plugin uses `HttpURLConnection`, `MessageDigest` and the FileProvider already present. Redirects are followed by hand so every hop is checked against one allowlist (`UpdateRules.kt`, JVM-tested) before a byte is requested; the SHA-256 comes from the asset's API `digest`, else `SHA256SUMS.txt` from the same release, and no checksum means no download; the archive must be the same package, the same signer and a higher versionCode (Android would refuse anyway, this gives a reason); the JavaScript side never names a file, `install` finds the download by its version. The install goes through `ACTION_VIEW` and the system installer (simpler than the `PackageInstaller` session API and reliable on HyperOS); nothing is ever installed silently. It is refused while any alarm is ringing, snoozed or waiting to ring again (`EngineRuntime.hasLiveAlarm`), because the app restarts.
  - **Desktop: "a newer version exists, open the release page", no `electron-updater`.** The installer is unsigned, so a self-updating flow would only add a SmartScreen-hostile moving part. The renderer CSP allows Supabase only, so the check runs in the main process (`electron/src/update-check.ts`, Electron `net.fetch`, ETag kept in memory, packaged builds only) and the CSP is unchanged. The IPC channels are zod-guarded and main-window-only; `openReleasePage` takes no argument and opens one constant URL, so the renderer cannot make main open anything else.
  - **Shared version logic lives in `packages/core/src/releases.ts`** (the repository constant, the API and page URLs, `isNewerVersion`, which ignores a leading `v` and any prerelease suffix), because the app and Electron main both need it and a second copy is how they would drift. Each side keeps its own small zod schema of GitHub's JSON.
  - **Check cadence:** automatic at most once per 24 hours (launch, resume, desktop window focus), "Check now" always. The last check, ETag and newest release seen are kept per device (localStorage, try/catch), so a restart inside the 24 hours still shows the banner; the ETag is only sent when that release is at hand to reuse on a 304. A failed automatic check stays silent and does not use up the 24 hours. A banner dismissed for a version stays hidden until a newer one. UI placement is deliberately small (banner above the calendar, dot on the Settings icon, "About and updates" in Settings) because the mobile redesign will move it into a More tab. Release notes are plain text (`whitespace-pre-wrap`), never markdown or HTML, so there is no sanitizer.
  - **Local release only, as a draft.** `task release` (preflight, tests, NSIS, signed APK, `SHA256SUMS.txt`, `gh release create --draft`) must be run by hand and asks for confirmation; it never pushes or tags, and a draft is invisible to `releases/latest` until the owner publishes it (which creates the tag). The steps that are not builds live in `scripts/release.mjs`, the pure parts in `scripts/release-lib.mjs` with `node:test` tests (the scripts are plain `.mjs` outside any workspace, so `pnpm test` at the root runs them after `pnpm -r test`). `release.mjs verify` scans the built web output for a Supabase secret key, `service_role` and the debug backend. No GitHub Actions workflow, no secret uploaded.
  - **Not done on purpose:** no automatic install, no background download, no delta updates, no update channel for prereleases (`releases/latest` skips them), no signed Windows installer.
  - **Review hardening (2026-11-21).**
    - **The checksum is the asset's API `digest` only.** The first version fell back to downloading `SHA256SUMS.txt` from the WebView; that is a cross-origin fetch across GitHub's asset redirect that cannot be relied on, so it is gone. A release without a digest is not downloaded by the app (fail closed, with a message pointing at the release page). `SHA256SUMS.txt` is still attached for humans.
    - **Failed checks back off.** The record now also keeps the time of the last failure; an automatic check waits 24 hours after a good one and at least an hour after a failed one (a flaky network or a rate limit is not retried at every resume). "Check now" ignores both. The desktop uses the same renderer-side record, so it backs off the same way; main keeps no schedule of its own (it has no way to tell a manual check from an automatic one).
    - **Process death is survivable.** The plugin's `downloaded({ versionName, sha256 })` re-hashes the cached APK against the release digest and re-runs the package, signer and version checks (a copy that fails is deleted); on load the app calls it for the newest release and goes straight back to Install. No separate hash file: the digest in the remembered release is the stored hash.
    - **Signer check uses `hasSigningCertificate` on Android 9 and later** for each signer of the archive, so a future key rotation (an update signed with the next key of the same lineage) is not refused by our own pre-check; below 9 the two signer sets are compared.
    - **Redirect hops on `github.com` follow the asset-path rule of the first URL**, not just the host.
    - **Preflight scans every Vite env file** (`app/.env*`, minus the example) for the `VITE_ALARM_DEBUG` name, not only `.env`; values are never printed.
    - **Known limit, documented:** the "no alarm active" install guard is a snapshot when Install is pressed; an alarm that starts while the system installer is open is cut by the restart and rings again afterwards (`MY_PACKAGE_REPLACED` rebuilds the schedule).

- **Mobile redesign on Android (2026-11-21).** Owner-approved plan; screens and behavior are in `docs/android.md` and spec section 8. The choices that are not obvious from the code:
  - **Layout follows width, touch sizing follows the pointer, native behavior follows the platform.** The phone layout is `(max-width: 767px)` (`useIsPhoneLayout`), so an Android tablet 768px or wider keeps the desktop layout and the desktop is untouched. Touch sizes (44px minimum, 48px for a sheet's main button, 56px for the New alarm button) are one `@media (pointer: coarse)` block in `index.css`, so the shadcn primitives are not forked and a mouse keeps the compact density. `detectPlatform() === 'android'` is only for what exists only there: the back button, haptics, the native pickers, the ring-screen sentence and the updater.
  - **Bottom tabs: Today, Calendar, Habits, More.** Exams, Modes, Settings, Alarm permissions and About and updates are rows of More, so a rarely used screen costs no permanent chrome. The bar shows on the four tab roots only (a pushed screen has its own back arrow), hides while a text field has focus, and is measured rather than assumed, so a larger font does not hide the calendar's bottom under it. Habits keeps the `/stats` route and gets the Qada count as its badge; More gets the update dot. Settings no longer shows its "About and updates" button on the phone (More has it); the desktop still does.
  - **Tab switches replace the history entry.** Tabs are siblings, not a stack, so Android back from Calendar, Habits or More goes to Today and from Today leaves; a screen pushed from More goes back to More. `decideBackAction` takes the layout as input (the desktop layout keeps "calendar leaves, everything else goes back") and has tests for the whole matrix. `/` redirects to `/today` on the phone and renders the calendar on the desktop; `/calendar` and `/more` redirect to `/` on the desktop.
  - **Today is the agenda, so the phone's Calendar has no Agenda and no Week.** Calendar offers Day (default), 3 days and Month; a Week of seven 46px columns showed chips cut to "16:49". The grid opens an hour before now on today. Swiping sideways moves the period through a small pointer-event hook (touch and pen only, `touch-action: pan-y` so the vertical scroll stays native, and the click a swipe would send is swallowed); in Month a tap anywhere in a day opens that day, because a chip is too small to hit.
  - **Details before the form, on the phone.** A tap on an alarm shows what it is and what it will do today (paused, silenced, moved, hidden), with Edit and Delete a thumb away; Edit swaps to the form inside the same drawer, so there are no nested drawers (the back handler picks the last open dialog, so a nested one would have made back ambiguous). Delete is offered there only for a plain alarm: one that belongs to an exam or a birthday pair is deleted from its own form, with its partners. Prayer alarms keep their existing summary, which is already a details view. The desktop still goes straight to the form.
  - **Sheets, not dialogs, for small forms on the phone.** Cheat passes and the mode dialogs use `ResponsiveDialog` (a Dialog on the desktop, a bottom Drawer on the phone). The permission dialog stays a centered dialog on purpose: it blocks, and a bottom sheet that cannot be swiped away reads as broken. The drawer header is left-aligned (the shadcn default centered it against every form below it) and has a close button; the four form footers share one `FormFooter` (main button full width on top, Cancel under it, Delete last on the phone; the same single row as before on the desktop).
  - **Native time and date pickers on Android only, through a local Kotlin plugin, no new dependency.** `NativePickers` opens the platform `TimePickerDialog` / `DatePickerDialog` and exchanges wall-clock strings (`HH:mm`, `yyyy-MM-dd`) only, so no time zone math crosses the bridge. The platform dialogs ship with Android; `MaterialTimePicker` was rejected because it needs `com.google.android.material` (the app depends on AppCompat only), about 1 MB and one more library to keep current. A separate plugin keeps UI out of the alarm engine's surface. The dialog theme is chosen by the app's own dark or light setting, which is independent of the phone's, so the dialog matches the screen behind it. The 12 or 24 hour display follows the phone. The spec rule "no native form controls" is amended: the rule is about HTML controls; a native dialog opened by a shadcn Button is allowed, on Android only. Desktop and web keep the text time field and the Calendar popover.
  - **One new dependency: `@capacitor/haptics` 8.0.2, pinned exactly like the other Capacitor packages.** It is official, small and maps to the Android haptic constants; `navigator.vibrate` is a crude buzz and not available in every WebView. Used for a tab change (light), a save (success) and a delete (warning), wrapped in `lib/haptics.ts`, which does nothing off Android and logs (never throws) when the call fails. The native alarm screen's Done is Kotlin and is not part of this.
  - **No pull to refresh.** Realtime plus the resume and focus reloads keep the data current, and the gesture would fight the time grid's vertical scroll.
  - **Toasts** are bottom-center above the tab bar on the phone (sonner's `mobileOffset`) and top-center on the desktop, as before.
  - **Not done on purpose:** no text-size override or custom font scaling (the layout uses minimum heights and a measured tab bar instead), no gesture beyond the calendar swipe, no change to the native alarm screen, the permission dialog or the desktop alarm panel.

## 2026-12-15: reasons, checklists, weather, month

- **"Didn't do it" is its own table (`misses`), not a completion status.** An installed older version reads every
  completions row as done. A miss cancels a Done made before it (`withoutMissed`); a later qada counts again.
- **Misses are saved on the device first** (app outbox; engine queue on Android and Electron) and uploaded when the
  server takes them, so they work offline and before `supabase db push` has created the table.
- **Every alarm offers "I can't do it" with a reason**, the alarm screen included (owner's request). "Other" needs
  text. Pre-prayer reminders do not offer it. Giving up a prayer ("Can't pray in time") now asks why.
- **Prayer Later never passes the next prayer:** unchanged rule, now pinned by a test. Maghrib to Isha at Ariana
  is 85 to 113 minutes over a year, so +60 is offered only early in the window.
- **Checklists are the "- " lines of an alarm's notes.** No column, editable as text, readable by older versions.
  Ticks are per device and per day.
- **Month is our own grid**, not FullCalendar: everyday routine gets no mark, the tapped day is listed below.
- **Weather is Open-Meteo** (no key), for the location in Settings; advice is computed in the app, and the Android
  widget only prints what the app stored for each day.

## 2026-12-31: v0.4, phase 1, calmer alarms

- **An alarm's level is a nullable column with a default in core.** `events.alarm_level` null means "the default for what
  it is" (`alarmLevelOf`): prayers, exam alarms and titles with "wake" are hard, naps soft, the rest normal. The migration
  writes the default into existing rows with the same patterns. Nullable, so a row an older app writes gets a sensible
  level instead of a wrong one.
- **An unknown level rings like hard.** An engine that gets a schedule without levels (an older push) or with one it cannot
  read must err on the loud side. Focus mode therefore holds only what is known to be normal or soft.
- **Prayers are never "fine to skip"**, whatever the row says, and one with a prayer window rings through focus.
- **A free skip is a `misses` row with the reason `skipped`.** No new table, and older apps already read misses. It excuses
  only an alarm that is skippable or soft; on any other alarm the same row counts as missed.
- **A soft alarm is never missed.** Unanswered it is excused, so it cannot lower a score or break a streak.
- **Focus mode belongs to one device's engine** and is not synced, so it works offline and with the app closed. A focus
  nobody stops ends by itself after 12 hours. What it held stays answerable for 24 hours, and a newer ring of the same
  alarm replaces the older one in the list.
- **Silence while deciding is an engine state, not a player pause.** Opening the reasons, "Other" or the Later options tells
  the engine; it goes quiet for at most 60 seconds, each further choice starts that minute again, and then the sound comes
  back from its quiet start. The prayer Later buttons moved behind one "Later" button for this.
- **Volume ramps are linear:** hard alarms go from 30% to full in 30 seconds, normal ones from 12% in 60 seconds.
- **Four new melodies (Dawn, Harbor, Lantern, Meadow), synthesised by `scripts/generate-sounds.mjs`.** The old bell, chime and
  pulse stay as loud choices. A sound chosen before v0.4 now applies to hard alarms.
- **Optional columns are found missing at run time** (`OptionalColumns` in core): the app, the desktop's uploader and the CLI
  retry without a column the database does not have, and the app hides its controls. So the app can be installed before
  `supabase db push`.
- **`level` and `skippable` left out of a CLI plan keep what the alarm has**, unlike the other fields, so a plan written
  before v0.4 does not undo a level chosen in the app.
- **CI runs the migrations against a plain Postgres** with a small stand-in for the Supabase roles and `auth`
  (`supabase/tests/local-setup.sql`), so row level security is tested without any project or secret.

## 2026-12-31: v0.4, phase 2, tasks and planning

- **To-dos and things to buy are one table with a `list` column.** Same fields, same behaviour, one screen component.
- **A task with a time rings through an ordinary linked alarm** (`events.task_id`) that a database trigger keeps in step. The
  schedule, both engines and older installed versions need nothing new, and a task made in the app, the CLI or a chat app
  rings the same way. The triggers run as the caller, so row level security holds inside them.
- **Done on the alarm finishes the task; "I can't do it" leaves it open**, so it shows as late instead of disappearing.
- **Late means the time, the day or the deadline has passed.** A task for today without a time is late tomorrow, not tonight.
- **Quick add understands only clear words** ("tomorrow", "friday", "14:30", "at 9", "for 20m"), shows what it understood before
  adding, and leaves everything else in the title. Short weekday names count only after "on" or as the last word, so
  "sun cream" stays something to buy.
- **Quick add keys on the desktop are T, B and E** (to do, to buy, one-off alarm). Plain keys, ignored while typing or with a
  dialog open.
- **Plan my day is a pure function** (`planDay` in core): nearest deadline first, then the person's order, first free stretch that
  fits, five minute marks. Soft alarms and those hidden from the calendar take no time; a prayer keeps at least 20 minutes.
  Nothing is written until the button is pressed, and undo leaves alone what was moved or done since.
- **The desktop layout got a permanent sidebar**, so its page headers have no back arrow any more, and Today works there too.
- **New tables get their own realtime channel**, subscribed only after a first load worked: one channel naming a table that does
  not exist yet fails as a whole, and live alarms must not depend on a migration being pushed.

## 2026-12-31: v0.4, phase 3, the MCP server

- **A Supabase Edge Function with Supabase Auth as the OAuth 2.1 server.** Supabase's own guide describes this setup for Claude,
  and Claude's documentation lists what it needs (a 401 with a pointer, dynamic registration, S256): both sides fit, on the free
  tier, next to the data. No other host was needed.
- **The server runs the command line's commands** with a different store and journal, instead of its own copy of the rules. A tool
  is a schema and a few lines.
- **Preview first is enforced by the server, not asked of the chat app.** The first call runs the real command on a copy of the
  rows in memory. Its answer carries a code made from the request and its effect; only a call with that code writes. So nothing
  is applied that was not shown, and no preview has to be stored.
- **One thing is changed at once, several are previewed.** Asking twice before adding milk would make it useless.
- **Undo is a table (`agent_changes`)**, because a function has no disk. It is separate from the command line's journal file. The
  server checks the table before it writes, so no change is ever made that cannot be undone. What an entry says cannot be edited.
- **The sign-in page is on GitHub Pages**, published by hand: Supabase serves HTML from functions as plain text. The sign-in stays
  in the tab's memory, and the page shows the address behind an app's name, because any app can call itself Claude.
- **Dynamic client registration is on.** It is how Claude connects without a client made by hand. Registering gives an app nothing
  until the person allows it.
- **The bundle is not committed.** Deploying builds it, so what is deployed is always what the lockfile and the source say.
- **An exam calendar may lower `exam_mode_days_before`.** Exams also switch Exam mode on by themselves, by default 10 days before,
  which would beat a lead-in of 7. The preview says so and undo puts it back.
- **Revision sessions of different exams never ring together**: later ones move behind the first, up to 23:00.
- **Two undos in a row work.** The first one touches `updated_at`, which made the second refuse. A row that holds what the change
  left now counts as untouched. The command line had the same fault.
- **An alarm made by a to-do cannot be edited on its own** from the command line or a chat app, because the next change to the to-do
  would overwrite it.

## 2026-12-31: v0.4, phase 4, honest tracking and goals

- **How much was done is never asked on the alarm screen.** Done there means all of it, the smallest version is one button, and
  the rest is said in the evening review, on Today under "Earlier today", or by opening the alarm.
- **A checklist only suggests.** Ticked items are rounded to a quarter, never to "all" while one is open. The suggested step is
  outlined and nothing is recorded until it is tapped.
- **The smallest version counts as 50 percent.** One number for all habits, so nobody has to weigh their own shortcuts.
- **A partial completion scores by its share and keeps the streak.** Only a miss breaks a streak.
- **An alarm that was moved keeps its history.** Scores matched a Done by its exact time, so changing 08:00 to 09:00 turned every
  past Done into a miss. A Done now also counts for the ring of the same day, for alarms that ring at most once a day. One shared
  scoring vector changed with it (a Done an hour off after the clocks changed).
- **A correction replaces the record.** Not done to done writes the completion first and then removes the miss, so a lost
  connection in between leaves the miss. A prayer is corrected with "on time", "late" or "made up", because that is what scores it.
- **The review reaches back seven days**, as long as checklist ticks are kept on the device.
- **The evening reminder is an ordinary soft alarm** with the key `app/evening-review`, off the calendar and out of the habits. It
  needs no new notification path and rings on every device.
- **The stats start hides nothing.** Scores, streaks, ranks and suggestions count from it; the reviews show older days as before.
- **A goal is a number, a target and a day.** "Done or not" is a target of 1. Falling behind means more than a tenth less progress
  than time passed. The app says so when there are more than four, and does not forbid it.
- **Time per goal is the length of the blocks**, a partial one by its share, and the length of to-dos ticked off (30 minutes when
  none was given). Nothing measures real time, and the screens do not claim it.
- **Suggestions are three rules.** At least half missed in each of the last three weeks, then: never done, let it go; missed mostly
  for a reason of time (work, asleep, out), another hour; anything else, half the length. Alarms that must always ring are only
  ever suggested another time. An answered suggestion stays away for three weeks.
- **Weeks older than four are read from the database when opened**, so the everyday load stays small.

## 2026-12-31: v0.4, phase 5, lock, brand and life

- **The logo is a week drawn as a clock, with today jumped out of line.** Three concepts were built with the logo-design
  skill's method and compared in `docs/brand/`. Its color, one orange (`--brand`), is the app's only accent: today, what
  rings, and progress. It is 3.1:1 on white, so it is used for shapes and never for small text.
- **Every icon comes from one script** (`scripts/generate-icons.mjs`), which replaces the electron one. The Android launcher
  uses vectors; the template's splash pictures are gone, since the splash screen of the system draws the same vector. The
  launcher background changed from white to near black.
- **The lock is a curtain, not a door.** The app stays mounted behind it: the schedule keeps being pushed, answers keep being
  saved, and a half-written form survives. A CSS rule makes everything but the lock screen unseen and unfocusable, dialogs and
  toasts included. Unmounting the app would have stopped the schedule sync, and an alarm that does not ring is the worst bug.
- **A forgotten PIN is recovered without signing out.** Signing out clears the schedule, so anybody holding the phone could
  have silenced the alarms with it. A sign-in code to the account's address is checked instead, and the address is shown
  masked.
- **Any biometric the phone accepts for its own lock screen opens it** (class 2, which is what face unlock is on many
  phones), with `androidx.biometric` 1.1.0. 1.4.0 is newer; 1.1.0 is the one long in use and asks nothing new of the build.
- **Hiding details also hides the smallest version** ("Call the clinic" says as much as a title). Pinned in the shared vectors.
- **Habits are three screens in one tab**: Overview, Habits, Why missed. A habit is one row with its last 14 days; the detail
  opens on a tap, and beside the list on a wide window. A day counts as partly when only some of its rings, or part of one,
  were done.
- **Today starts with the sky**, from the forecast and the sun at the place in Settings, then what wants an answer, then the
  buttons, then what is still to come. It lists three days; two weeks are one tap away, since the calendar shows them better.
  What already rang today moved under Earlier today. The wide window has two columns.
- **Rank ups are told once per device**, compared with the ranks last seen there, and never on the first day or for a first
  bronze.
- **Drawings are inline SVG in the app's own tokens**, all from the logo's vocabulary, animated with CSS transforms and opacity
  only. Every endless movement rests where it starts, so reduced motion simply stops it. No library was added.
- **The version was not bumped with the features.** Bumping it is the first step of a release (`docs/releasing.md`), so it is a commit of
  its own.
- **Screenshots of this version are on one page, `docs/screenshots/v0.4/`**, made with invented data, because a pull request made from
  the command line cannot carry pictures of its own.

## 2026-12-31: v0.4, what the review of the whole change found

- **A clock set back while a choice is open could have kept the alarm silent for hours.** More silence left than a silence can
  last now means "sound at once", in both engines and in the shared vectors.
- **The app read `events.agent_key` as if it were always there**, so a project without that migration would have shown no alarms.
  It is an optional column now, like the newer ones.
- **The evening reminder is only offered where soft alarms exist.** Before the migrations it would have rung full screen.
- **The quiet notices of waiting alarms cannot take the Android process down** while something rings.
- **The list of reasons fits the desktop alarm window**: three columns there, and its top can always be reached by scrolling.
- **The login entry of 0.3.0 is taken over at launch.** Windows notifications need the app to have an id, and Windows keeps the
  login entry under that id. So after the update the switch in Settings would have read "off" while the old entry still started
  the app, hidden, and nothing in the app could have removed it.
