# Alarm Calendar

Single-user calendar whose alarms take over the screen. Windows (Electron), Android (Capacitor + Kotlin), Supabase.
**This repository is public.** Never commit secrets, real user data or personal details; use made-up fixtures.

For the current work read [docs/v0.4-brief.md](docs/v0.4-brief.md) first.

## Layout

| Path | What it holds |
|---|---|
| `packages/core` | All rules: recurrence, schedule expansion, prayers, modes, habits. Pure TypeScript with shared JSON test vectors |
| `app` | React + Vite + shadcn/ui, used by Electron and Android |
| `electron` | Desktop alarm engine (main process) and alarm window |
| `android` | Kotlin `AlarmEngine` plugin, native alarm screen, widget |
| `cli` | `alarm-cal`, the agent CLI ([docs/cli.md](docs/cli.md)) |
| `mcp` | The hosted MCP server for chat apps, on the CLI's commands ([docs/mcp.md](docs/mcp.md)) |
| `supabase/migrations` | Schema and RLS |

Background: [docs/spec.md](docs/spec.md), [docs/decisions.md](docs/decisions.md), [docs/android.md](docs/android.md).

## Commands

```bash
pnpm install
pnpm test                               # every TS suite and the release script tests
pnpm -r exec tsc --noEmit -p .
pnpm --filter app build                 # needs VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (dummies are fine)
pnpm --filter @alarm-calendar/cli build
pnpm --filter @alarm-calendar/mcp build
# Android (JDK 21, SDK platform 36):
pnpm --filter app exec vite build --mode android --outDir dist-android --emptyOutDir
pnpm --filter app exec cap sync android
cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug
```

`Taskfile.yml` wraps these for the owner's Windows machine. No Docker, no WSL, no local database.

## Rules

- Priority: security, correctness, simplicity, readability. Fewer abstractions and dependencies.
- TypeScript strict, no `any`. Named exports, kebab-case files, feature folders. 2 spaces, semicolons, single quotes.
- Comment why, not what. Validate all external input. Verify ownership in RLS, deny by default.
- Use shadcn/ui components and lucide icons; do not mix in native widgets.
- An alarm that fails to ring is the worst bug. Electron and Kotlin engines must behave the same: pin new engine
  behavior in the shared test vectors.
- Migrations are additive, have a documented down step, and the app must keep working before they are applied.
  Installed older versions share the same database.
- Never put a service-role key or any secret in the app, CLI or MCP client code.
- Conventional commits. No `Co-Authored-By` or other AI trailers.
