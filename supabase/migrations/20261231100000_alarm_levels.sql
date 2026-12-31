-- Alarm levels and free skips (v0.4, phase 1).
--
-- events.alarm_level   'hard' (full screen, rings through focus mode), 'normal' (full screen, gentler) or 'soft' (a quiet
--                      notification, never scored as a miss). Null means "the default for what it is": prayers, exam
--                      alarms and waking up are hard, naps are soft, the rest is normal (alarmLevelOf in packages/core).
--                      Nullable on purpose: a row written by an app from before this column gets the right default.
-- events.skippable     "fine to skip": one tap, no reason, no effect on the score.
--
-- Existing rows are given their default here, so the app shows what they already are. The title patterns are the ones in
-- packages/core/src/alarm-levels.ts.
--
-- A free skip is stored in public.misses with the reason 'skipped'; that table needs no change.
--
-- RLS and grants: events carries table-wide INSERT and UPDATE for authenticated, which cover the new columns; the
-- per-user policies are unchanged. Apps from before this migration keep working: they never name the columns.
--
-- Down (manual): alter table public.events drop column skippable;
--                alter table public.events drop column alarm_level;

alter table public.events add column alarm_level text
  constraint events_alarm_level_values check (alarm_level in ('hard', 'normal', 'soft'));

alter table public.events add column skippable boolean not null default false;

update public.events set alarm_level = case
  when kind = 'prayer' or exam_role = 'exam' then 'hard'
  when kind = 'pre_prayer' then 'normal'
  when title ~* '\mwak(e|ing)([[:space:]-]?up)?\M' then 'hard'
  when title ~* '\mnaps?\M' then 'soft'
  else 'normal'
end;

-- The misses migration left these three on the client role; no client ever needs them.
revoke truncate, references, trigger on public.misses from authenticated;
