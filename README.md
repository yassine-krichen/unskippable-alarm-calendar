<div align="center">
  <img src="docs/brand/app-tile.svg" alt="" width="96" height="96" />
  <h1>Alarm Calendar</h1>
  <p>(repo: unskippable-alarm-calendar)</p>
  <p>
    <em>A personal calendar whose alarms take over the screen until you press Done or Snooze.</em>
  </p>

  ![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
  ![React](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)
  ![Electron](https://img.shields.io/badge/Electron-44-47848f?logo=electron&logoColor=white)
  ![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20RLS-3ecf8e?logo=supabase&logoColor=white)
</div>

## What it is

Notifications are easy to swipe away, so habits that depend on them die quietly. Alarm Calendar replaces the notification with a full-screen alarm: sound looping, the event title, two buttons. Closing the window re-opens it after a refire interval. Snoozes are limited per event, and an event with zero snoozes has no snooze button at all.

Skipping is possible, but it costs something. A wallet of cheat passes (one granted per week, capped at two) silences every skippable event on a chosen day. The wallet lives in Postgres behind RPCs, so the client cannot grant itself a pass.

It is a single-user app. The Windows build is done; the Android alarm engine is built, wired to the app and verified on an emulator, with a physical-phone check still pending (see [Android status](#android-status)).

## Screenshots

Made-up data.

| Today | Today, light |
| --- | --- |
| ![Today on desktop](docs/screenshots/v0.4/today-desktop.png) | ![Today in the light theme](docs/screenshots/v0.4/light-today-desktop.png) |
| **Habits** | **Tasks and shopping** |
| ![Habits overview](docs/screenshots/v0.4/habits-overview-desktop.png) | ![To-dos and shopping](docs/screenshots/v0.4/tasks-desktop.png) |
| **Weekly review** | **Goals** |
| ![Weekly review](docs/screenshots/v0.4/weekly-review-desktop.png) | ![Goals](docs/screenshots/v0.4/goals-desktop.png) |

<p align="center">
  <img src="docs/screenshots/v0.4/today-phone.png" width="190" alt="Today on the phone" />
  <img src="docs/screenshots/v0.4/calendar-phone.png" width="190" alt="Month on the phone" />
  <img src="docs/screenshots/v0.4/focus-running-phone.png" width="190" alt="Focus mode" />
  <img src="docs/screenshots/v0.4/plan-phone.png" width="190" alt="Plan my day" />
</p>

## Features

**Recurrence** — Events repeat every N hours, days, weeks (with chosen weekdays), months or years. Hours use absolute intervals, the rest use wall-clock time in the user's zone, so 08:00 stays 08:00 across DST. A monthly event on the 31st lands on the last day of shorter months.

**Calendar** — Week, Month and Agenda views on FullCalendar, fed by the same recurrence function the alarm engine uses.

**Alarm engine (Electron)** — The scheduler runs in the main process with one timeout aimed at the soonest alarm, a 30 second re-check, and re-evaluation on resume and unlock. Alarms fire with the window closed, the screen asleep and no network.

**Habits and ranks** — Every repeating alarm is a habit scored over its own window (28 days or five of its repeat periods, up to 180) with recent days weighing more, a snooze costing a little and a miss counting double. Bronze to Diamond, streaks and a pooled overall score on the Habits screen, with the recent days of each habit at a glance, and the rank in the alarm's sheet. The five prayers are one "Prayer" habit (a day counts when all five were prayed). Yearly alarms such as birthdays are not ranked.

**Birthdays and anniversaries** — A template in the New alarm sheet makes two yearly alarms: a prep alarm 7 days before (the gift ideas as its notes) and a wish alarm on the day. They are edited and deleted as a pair, and have a fixed rose color on the calendar. Exam alarms and revision sessions have a fixed indigo one.

**Hiding alarms from the calendar** — "Show in calendar" on an alarm and "Show prayers in calendar" in Settings (off by default) keep alarms off Week, Month and Agenda without changing anything else: they still ring and still count in your ranks. The "Show hidden" toggle in the calendar toolbar shows them faded.

**Prayer times** — Switch on in Settings and you get Fajr, Dhuhr, Asr, Maghrib and Isha as alarms, plus a reminder 15 minutes before each ("Isha in 15 min", or "You haven't logged Dhuhr — you have until Asr" when the previous prayer has no Done). Times are computed offline from your location with [adhan](https://github.com/batoulapps/adhan-js) (Fajr and Isha angles, Asr shadow factor and a per-prayer minute offset are editable; the defaults are Ariana, Tunis with 18 degrees and the Maliki Asr). Cheat days never silence them, Done means prayed, snooze is off unless you raise it, and each prayer is scored like any habit. The prayer sound can be a file of your own (mp3, wav, ogg or m4a, up to 5 MB) in the desktop app, for example a takbir recording; no recording is bundled.

**Modes** — Normal, Exam, Ramadan, Vacation, Sick and your own. Switch one on from the chip in the calendar header (starting now or since this morning, until you switch it off or until the end of a day), plan it for a range of days, or let Exam mode start by itself 10 days before each exam (editable, 0 turns it off). Per alarm a mode can keep it, pause it, shift it up to 12 hours or shorten its calendar block; Sick and Vacation pause everything that can be paused. Alarms that always ring (medication, the alarm before an exam) are never paused and prayers are never touched. Paused alarms are greyed and struck through on the calendar and are left out of your scores like cheat days; the alarm engines just see a shorter list.

**Holidays** — Display only, never an alarm. Pick a country in Settings (Tunisia included, 200+ supported, offline) and its public holidays show on Week, Month and Agenda; switch on Islamic holidays for Islamic New Year, Ashura, Mawlid, Isra and Mi'raj, Ramadan, Laylat al-Qadr, both Eids and the Day of Arafah. They are computed on the device from the Umm al-Qura calendar, and a Hijri date adjustment of -2 to +2 days follows local moon sighting. The Ramadan mode can fill its dates from the computed month. Public holiday data: date-holidays by commenthol, CC BY 3.0, https://github.com/commenthol/date-holidays.

**Exams and revision** — Add an exam (title, date and time, difficulty 1 to 3) from the Exam tab of the New alarm sheet or the Exams screen. It creates an alarm before the exam (60 minutes by default, never silenced by a cheat day) and revision session alarms 7, 3 and 1 days before, plus 14 for a hard exam, at a time of day you pick. Miss a session (the alarm window was never answered, say because the PC was off) and the app adds one catch-up session halfway between then and the exam, in the daytime, if at least 3 hours remain; two devices noticing the same miss still create just one. Editing an exam regenerates the sessions that have not happened yet and keeps the finished ones. The Exams screen shows done, to go and missed sessions per exam.

**Snooze limits** — `max_snoozes` from 0 to 10 per event. The button reads "Snooze 5 min · 2 left" and disappears at the limit.

**Cheat passes** — Weekly grant, cap of 2, multi-week catch-up, spend on today or a future day, refund for future days only. Events marked non-passable (medication, say) ring anyway.

**Offline-first sync** — The main process caches the schedule in `userData`, queues completions, and flushes them to Supabase with an idempotent upsert. Realtime updates keep other devices current.

**Sign-in by emailed code** — Six-digit OTP through Supabase Auth. No magic links, so there is no redirect to catch inside Electron.

**Calm levels** — Each alarm is soft (a notification), normal (a window that starts quietly) or hard (until you answer). The sound rises slowly and goes quiet while you choose a reason. A focus session holds everything but the hard ones and hands them back as one list.

**To-dos, shopping and day planning** — Two lists with quick add ("Post parcel fri 10:00"), and a planner that fits open to-dos into the free time of a day, with one tap to take it back.

**Reviews and goals** — An evening review that asks about what has no answer yet, partial completion, a weekly review with reasons and time spent, and a few goals that habits and to-dos count towards. Habits that keep failing get one suggestion, never a silent change.

**App lock** — A PIN, or a fingerprint or face on Android, in front of the app. A privacy screen, not encryption; alarms still ring and can be answered. See [docs/lock.md](docs/lock.md).

**Chat apps** — An MCP server on Supabase Edge Functions lets Claude read and change your calendar as you, behind your own sign-in and row-level security. See [docs/mcp.md](docs/mcp.md).

**Tray app** — Closing the window hides to the tray. Quit is disabled while an alarm is ringing or snoozed. Autostart is a Settings switch.

## How it works

```mermaid
graph TD
  subgraph Electron
    R[Renderer: React app] --"desktopApi.setSchedule (zod-validated IPC)"--> M[Main process]
    R --"access token, expiry"--> M
    M --"scheduler timeout"--> A[Alarm window: #/alarm?occurrence=...]
    A --"Done / Snooze (alarmApi)"--> M
    M --> C[(cache.json in userData)]
  end
  R --"supabase-js, user session"--> S[(Supabase: Postgres + Auth + Realtime)]
  M --"upsert completions, user JWT"--> S
  S --"realtime changes"--> R
```

The React app talks to the platform through one interface, `AlarmAdapter`. `ElectronAlarmAdapter` and `CapacitorAlarmAdapter` are both implemented; the Android engine behind the latter lives in `android/`.

```ts
interface AlarmAdapter {
  setSchedule(payload: SchedulePayload): Promise<void>; // precomputed occurrences, built by core
  peekCompletions(): Promise<CompletionRow[]>; // completions not saved yet; removes nothing
  ackCompletions(ids: string[]): Promise<void>;  // forget the ones the server accepted
  getPermissionStatus(): Promise<PermissionStatus>;
  openPermissionSettings(): Promise<void>;
}
```

Monorepo layout:

```
packages/core/        pure TS: recurrence, snooze, wallet logic, shared JSON test vectors
app/                  Vite + React + shadcn/ui shared UI (calendar, event form, settings, alarm screen)
electron/             main process: scheduler, alarm window, tray, cache, completion flusher, packaging
supabase/migrations/  schema, RLS, wallet RPCs
supabase/tests/       SQL checks run against the linked project
android/              Capacitor project + Kotlin AlarmEngine plugin: scheduler, foreground service, alarm screen, boot receiver
docs/                 spec.md, decisions.md, acceptance.md
```

### Key decisions

- **Scheduler in the main process**: alarms are driven by Electron's main process over a renderer timer because the main window can be closed or crashed and the alarm still has to ring. The renderer pushes the schedule over a zod-validated IPC call; main drops invalid rows one at a time so a single bad event cannot freeze the rest.
- **Wallet in Postgres RPCs**: `sync_wallet`, `use_pass` and `refund_pass` run as `security definer` functions over client-side counters because the point of a pass is that you cannot hand yourself one. The wallet snapshots its own timezone and week start, so changing the zone cannot farm passes. Details in [docs/decisions.md](docs/decisions.md).
- **RLS on every table, no write path to the wallet**: `pass_wallet` and `cheat_days` have no insert, update or delete grants for `authenticated`; `settings` allows column-level updates only. `supabase/tests/security_checks.sql` asserts this against the live catalog.
- **Main is the single owner of completion writes**: main flushes completions with `ON CONFLICT DO NOTHING` over letting the renderer and main both upsert, which would write twice. The first completion wins, a duplicate counts as success.
- **Main never holds the refresh token**: the renderer refreshes the session and hands main only the access token. Two clients refreshing one rotating refresh token get the session revoked.
- **One recurrence function, shared vectors**: a pure TS function backed by a JSON file of test vectors that the Kotlin mirror must also pass, rather than hand-checked cases per platform.

## Tech stack

| Technology | Role | Why |
| --- | --- | --- |
| React + Vite + TypeScript | Shared UI | One UI for Electron and Capacitor |
| shadcn/ui (`b0` preset), lucide-react | Components, icons | No native form controls, except the Android time and date dialogs |
| FullCalendar | Week / Month views | Occurrences come from our own recurrence function, not its rrule plugin |
| Electron 44 | Windows shell | Main-process scheduler outlives the window |
| electron-builder 26 | Installer | See [decisions.md](docs/decisions.md): config-only NSIS output and built-in fuses |
| Supabase | Postgres, Auth, Realtime | No custom backend; RLS does the enforcement |
| esbuild | Bundles main + preloads | Runs the TS-source workspace package inside Electron with no compile step |
| date-fns, zod, zustand, vitest | Time math, validation, state, tests | — |

## Getting started

### Prerequisites

- Node.js 22 or newer
- pnpm 11 (`corepack enable` picks it up from `packageManager`)
- [Supabase CLI](https://supabase.com/docs/guides/cli)
- A Supabase project

### Install

```bash
pnpm install
```

### Supabase

```bash
supabase login
supabase link --project-ref SUPABASE_PROJECT_REF   # may prompt for the database password; typed, never stored
supabase db push
```

Then in the dashboard:

1. Authentication > Providers: enable Email.
2. Authentication > Emails > SMTP Settings: enable **custom SMTP**. Supabase only lets you edit templates with your own SMTP; a Gmail app password works (`smtp.gmail.com`, port 465). The built-in sender is also limited to a few emails per hour.
3. Authentication > Email Templates: edit the **Magic Link** template (and **Confirm signup**) so the body contains `{{ .Token }}`. Sign-in is by code entry.
4. The app expects an **8-digit** code, the project default (Authentication > Sign In / Providers > Email > Email OTP Length). If you change that length, change `CODE_LENGTH` in `app/src/features/auth/auth-screen.tsx` to match.
5. Sign in once with your email so the owner account exists, then turn **sign-ups off** (Authentication > Sign In / Providers > Allow new users to sign up). Nobody else can create an account after that.

Supabase's built-in email sender is heavily rate limited. That is fine for one user.

Optional checks against the linked project (each rolls back or only reads):

```bash
supabase db query --linked -f supabase/tests/wallet_rpcs.test.sql
supabase db query --linked -f supabase/tests/security_checks.sql
```

### Configuration

```bash
cp app/.env.example app/.env
```

| Variable | Required | Description |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Yes | `https://SUPABASE_PROJECT_REF.supabase.co`. The Electron build bakes this origin in as the only host the CSP and the session hand-off allow. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Yes | The `sb_publishable_...` key. It is designed to ship in clients and is protected by RLS. |

There is no custom backend. No secret key, service role key or JWKS URL is used anywhere, and none belongs in `app/`, `electron/` or `android/`: everything in those folders ships inside the app. `.env` files are gitignored; only `.env.example` is committed.

### Develop

Commands run through [go-task](https://taskfile.dev): `task <name>` from the repository root.

| Task | What it does |
| --- | --- |
| `dev` | React app in the browser on port 3021 |
| `electron` | Electron against the Vite dev server (starts Vite if it is not up) |
| `electron:seed` | Same, plus two test alarms about 1 and 1.5 minutes after launch |
| `electron:reset` | Wipes the dev cache, then seeds |
| `build` | Builds the React app and the Electron main bundle |
| `electron:built` | Runs Electron from the built `app/dist` over the `app://` protocol |
| `package` | Builds everything and produces the Windows installer |
| `test` | Runs every workspace test suite |

Dev data lives in `%APPDATA%\alarm-calendar-dev` and never touches an installed app's data. Electron flags and the full desktop notes are in [electron/README.md](electron/README.md).

### Test

```bash
pnpm -r test            # core, app and electron suites
pnpm -r typecheck
```

How each acceptance item from the spec is verified, automated or manual, is in [docs/acceptance.md](docs/acceptance.md).

## Packaging (Windows)

```bash
task package
```

This builds `app/dist`, bundles the Electron main process, and runs electron-builder (NSIS, x64, per-user). The output is `electron/release/Alarm-Calendar-Setup-<version>.exe` (about 112 MB, gitignored).

- **Install**: per-user, no administrator prompt. It starts the app after installing. On first run the app registers itself to open at sign-in; the Settings switch turns that off. Closing the window leaves it in the tray.
- **Contents**: the main bundle and preloads sit in `app.asar`; the built React app, sounds included, sits in `resources/app-dist`.
- **Fuses**: `RunAsNode`, `EnableNodeCliInspectArguments` and `EnableNodeOptionsEnvironmentVariable` are off; `OnlyLoadAppFromAsar` and `EnableEmbeddedAsarIntegrityValidation` are on.
- **Not signed.** There is no code-signing certificate, so Windows SmartScreen shows "Windows protected your PC" on first run. Choose **More info**, then **Run anyway**.
- The Supabase URL comes from `VITE_SUPABASE_URL` in the environment or `app/.env` at build time. The build prints neither the key nor the file.

## Known limits

- **Exclusive-fullscreen games.** Always-on-top does not draw over them. Run matches in borderless windowed mode. The sound and the taskbar flash still happen.
- **Lock screen.** On Windows the alarm window does not appear over the lock screen. While locked you get the sound and a taskbar flash; the window is there when you unlock.
- **Killing the process silences alarms.** Task Manager or `taskkill` stops every alarm until the app runs again. Autostart relaunches it after a reboot or logoff, and an alarm that was ringing or snoozed when the process died rings again at launch.
- **First completion wins.** If two devices complete the same occurrence, the row that arrived first is kept, including its snooze count.
- **Sign-out keeps the schedule.** Signing out stops syncing but leaves the cached schedule, so alarms keep ringing until another account signs in. Event titles stay in `cache.json` until then.
- **Passes need the internet.** Spending or refunding a pass is an RPC call; offline, the existing cheat days still apply.

## Android status

The native engine is built and verified on an Android 17 emulator, and the React app is wired to it through `CapacitorAlarmAdapter` (schedule push on launch, resume, data change and daily; completions are peeked, upserted with first-wins semantics and acknowledged only after the server answers). It has not been checked on a physical phone yet; `docs/acceptance.md` lists what that check covers.
What exists in `android/`: a Capacitor 8 shell and a Kotlin `AlarmEngine` plugin. The engine rings from the precomputed 60-day schedule (it has no recurrence logic), schedules only the
soonest instant with `AlarmManager.setAlarmClock`, and rings through a foreground service (type `systemExempted`) with a looping alarm-stream sound and a full-screen intent to a native
black-and-white alarm screen that shows over the lock screen. Snooze limits, re-fire after a dismissal without a choice, the grace window, the boot, time and time zone receivers, the
permission status (including the Xiaomi / HyperOS switches) and a notice when under 7 days of schedule remain are in. Details and the reasons: spec section 10 ("As built"),
[docs/decisions.md](docs/decisions.md) and [docs/acceptance.md](docs/acceptance.md) (which also lists what the owner must check on the phone).

```bash
task android:test      # Kotlin engine tests on the JVM, including the shared scenarios also run against the Electron scheduler
task android:build     # web bundle into app/dist-android, then the debug APK: android/app/build/outputs/apk/debug/
task android:install   # install it on the connected phone (DEVICE=<serial> if several are attached)
task android:logcat    # follow the engine's log
```

Requirements: the Android SDK (platform 36 and build tools), JDK 21 (the tasks pin it; Gradle does not support the newest JDKs), and on a Xiaomi phone Developer options, "Install via USB" and
"USB debugging (Security settings)" switched on. A release build needs a signing keystore (gitignored: `*.keystore`, `*.jks`).

Known limits: the engine cannot extend the schedule by itself, so it asks you to open the app when under 7 days remain;
an alarm that rings while the phone is unlocked and in use shows as a heads-up notification with the sound (tap it for the alarm screen).

## Roadmap

| Status | Item |
| --- | --- |
| Done | Core recurrence, snooze and wallet logic with shared test vectors |
| Done | Supabase schema, RLS and wallet RPCs |
| Done | Electron alarm engine, tray, autostart, offline cache |
| Done | React app: auth, event form, Week / Month / Agenda, passes, settings |
| Done | Windows NSIS installer |
| Done (needs `supabase db push`) | Prayer times: five prayers and a reminder before each, offline `adhan` calculation, custom prayer sound |
| Done (needs `supabase db push`) | Exams: an alarm before the exam, revision sessions at 7, 3 and 1 days before (14 for hard), catch-up for a missed session |
| Done (needs `supabase db push`) | Habits and ranks, birthday template, calendar visibility (hide alarms and the prayers), fixed category colors |
| Done (needs `supabase db push`) | Modes: manual switch, planned ranges, Exam mode before an exam, per-alarm keep / pause / shift / shorten rules |
| Done on an emulator, phone check pending | Android alarm engine (Kotlin plugin, service, alarm screen, boot receiver), app wiring with permission dialog and completion sync, debug APK |
| Planned | Code signing for the Windows installer, to remove the SmartScreen warning |

## License

**Source-available, not open source.** Alarm Calendar is published under the
[PolyForm Strict License 1.0.0](LICENSE): you may read, run, and learn from the code
for personal, research, or evaluation use.

You may **not** use it commercially, redistribute it, rebrand it, or publish modified
versions without written permission. Copyright (c) 2026 Yassine Krichen. All rights
not granted by the license are reserved.

For commercial licensing or collaboration: krichenyassine22@gmail.com
