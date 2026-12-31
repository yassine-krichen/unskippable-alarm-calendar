# The MCP server: your calendar in a chat app

A chat app that speaks MCP (claude.ai in the browser and on the phone, Claude Desktop, Claude Code, others) can read and change the calendar through one hosted server. "I have three exams in March, plan them", "put milk on the list", "I am sick today", "what did I miss this week and why?".

It is a Supabase Edge Function in the project the app already uses, on the free tier. It runs the same commands as `alarm-cal` ([cli.md](cli.md)) on the same rules in `packages/core`, so it writes exactly what the app would.

## How it is kept safe

- **It acts as you, never as an admin.** You sign in with the emailed code. Every query carries your own token, so row level security decides what it can reach. The server reads only the project's publishable key and never touches the secret keys that Supabase puts in every function's environment.
- **Several changes are shown before they are made.** A tool that changes more than one thing first runs on a copy in memory and answers with what would happen and a code. Only the same request with that code writes, and only if the result is still the same.
- **Everything can be undone.** Each change is a row in `agent_changes` with the rows before and after. "Undo that" puts them back, and refuses when something was changed since. Entries are kept for 90 days. If the entry cannot be written, nothing is changed.
- **Nothing is deleted.** Removing switches off, as in the app.
- **An allowed app can do whatever you can do in your own account.** Its sign-in is a token for your rows, so allow only apps you know. The page that asks shows the address the sign-in goes to; go by that, not by the name.

## Setting it up (owner, once)

You need the [Supabase CLI](https://supabase.com/docs/guides/cli) signed in and linked to the project (`supabase link`), and the repository checked out with `pnpm install` done.

1. **Push the migrations.** `supabase db push`
2. **Check the signing keys.** Dashboard, Project Settings, JWT Keys. The current key should be an asymmetric one (ECC or RSA). If it says "Legacy JWT secret", use the button there to move to signing keys: apps that are signed in stay signed in, and the old key keeps working for tokens it already signed. (The server also works with the legacy secret, by asking Supabase Auth about every token, which is slower.)
3. **Publish the sign-in page.** Supabase answers HTML from functions and storage as plain text, so the page lives on GitHub Pages:
   1. Repository Settings, Pages: set Source to "GitHub Actions".
   2. Settings, Secrets and variables, Actions, tab Variables: add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` with the values from `app/.env`. Both are public values, so variables, not secrets.
   3. Actions, "Connect page", Run workflow. (The button appears once the workflow is on the default branch.)
   4. Open `https://<you>.github.io/unskippable-alarm-calendar/connect/`. It should say "Start in your chat app".
4. **Point Supabase at it.** Dashboard, Authentication:
   1. URL Configuration: set Site URL to `https://<you>.github.io/unskippable-alarm-calendar`. The apps sign in with a typed code and do not use the Site URL.
   2. OAuth Server: switch it on, set the authorization path to `/connect/`, and allow dynamic client registration, which is how Claude introduces itself.
5. **Deploy the function.** `pnpm --filter @alarm-calendar/mcp deploy:function`. It builds the server into one file and runs `supabase functions deploy mcp --no-verify-jwt --use-api`. The flag is needed: a chat app's first request has no token, and the server has to answer it with where to sign in. The server checks every token itself. There are no secrets to set.
6. **Check it.** This must print `401` and a `www-authenticate` line that names the function's address:

   ```
   curl -i -X POST https://<project>.supabase.co/functions/v1/mcp
   ```

After a change in `mcp/`, `cli/` or `packages/core/`, repeat step 5. To take it down: `supabase functions delete mcp`.

## Connecting

**claude.ai and the phone app.** In the browser: Customize, Connectors, Add custom connector, and paste

```
https://<project>.supabase.co/functions/v1/mcp
```

Leave the OAuth fields empty. Press Connect, sign in with your email and the code, check that the address is `claude.ai`, and allow it. It then works in the Claude app on the phone too, on the same account. The free plan allows one custom connector.

**Claude Code.** `claude mcp add --transport http alarm-calendar https://<project>.supabase.co/functions/v1/mcp`, then `/mcp` to sign in. On your own computer `alarm-cal` with its skill is quicker.

**To disconnect,** remove the connector in the chat app. The sign-in it holds runs out within the hour and cannot be renewed once it is gone. To cut off an app you no longer trust at once, delete it under Authentication, OAuth Server, in the dashboard.

## The tools

| Reading | |
|---|---|
| `get_overview` | The day: time there, mode, today's alarms and prayers, late and open tasks, exams ahead |
| `list_alarms`, `get_alarm` | Alarms and one-off events with their next ring |
| `list_occurrences` | What rings in a range, with what modes and cheat days do to it |
| `get_habit_stats` | Scores, ranks and streaks |
| `get_weekly_review` | One week: done, partly, missed and why, time per goal, habits that keep failing |
| `list_goals` | Goals, how far each is and what is linked to it |
| `list_tasks` | To-dos and the shopping list |
| `list_exams`, `list_modes` | Exams; modes, their rules and when they are on |
| `list_changes` | What was changed through this connection |

| Changing | |
|---|---|
| `create_alarm`, `update_alarm` | One alarm or one-off event |
| `switch_alarms` | Off (this is how one is removed) or on; several are previewed |
| `apply_alarm_plan` | A set of alarms as one plan, as in `alarm-cal plan`; always previewed |
| `add_tasks`, `update_tasks`, `finish_tasks` | To-dos and things to buy; several are previewed |
| `plan_day` | To-dos into the free time of a day; always previewed |
| `add_goal`, `update_goal`, `remove_goal` | One goal; `update_goal` also says how far it is |
| `link_to_goal` | Alarms and to-dos to a goal; several are previewed |
| `add_exams` | A whole exam calendar with revision and Exam mode; always previewed |
| `update_exam`, `remove_exam` | One exam with its alarms |
| `switch_mode`, `plan_mode`, `cancel_planned_mode`, `set_mode_rule` | "I am sick today", a holiday, what one alarm does under a mode |
| `undo_change` | Puts back the last change, or the last few |

Prayers, passes and most settings stay in the app.

## Working on it

`mcp/src`: `server.ts` (one request in, one answer out), `auth.ts` (who is asking), `tools.ts`, `preview.ts`, `change-log.ts` (undo). `mcp/connect` is the sign-in page.

```
pnpm --filter @alarm-calendar/mcp test
pnpm --filter @alarm-calendar/mcp build            # supabase/functions/mcp/server.js
```

The tests drive the server with the official MCP client over HTTP against a stand-in for Supabase: forged and expired tokens, one person's rows kept from another, preview then apply, undo. Row level security itself is tested in `supabase/tests`. What only a real project can show, and has not been tried yet: the OAuth round trip through Supabase Auth and claude.ai.
