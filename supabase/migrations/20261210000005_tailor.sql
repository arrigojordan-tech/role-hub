-- Step 7: Tailor

-- Which suggested edits you kept, and your own edits to the summary and cover note.
alter table public.tailored_resumes add column if not exists updated_at timestamptz not null default now();
alter table public.tailored_resumes add column if not exists base_hash text;   -- profile version it was made from
create index if not exists tailored_resumes_app_idx on public.tailored_resumes (application_id, created_at desc);
drop trigger if exists t_tailored_updated on public.tailored_resumes;
create trigger t_tailored_updated before update on public.tailored_resumes for each row execute function public.set_updated_at();

notify pgrst, 'reload schema';
