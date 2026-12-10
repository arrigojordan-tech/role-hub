-- Step 8: Autopilot.
-- autopilot_enabled_at: only roles first seen from about then on are candidates (no flood of old roles on day one).
-- jobs.autopilot_added_at: set when Autopilot adds a role, so a role you remove from To apply is never added again.
alter table public.settings add column if not exists autopilot_enabled_at timestamptz;
alter table public.jobs add column if not exists autopilot_added_at timestamptz;

create index if not exists jobs_first_seen_idx on public.jobs (first_seen_at desc);

update public.settings set autopilot_enabled_at = now() where autopilot_enabled and autopilot_enabled_at is null;

notify pgrst, 'reload schema';
