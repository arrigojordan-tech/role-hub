-- Job-alert emails (LinkedIn) read from your own Gmail during the Gmail sync. Role Hub never fetches linkedin.com.
alter table public.jobs drop constraint if exists jobs_source_check;
alter table public.jobs add constraint jobs_source_check
  check (source in ('greenhouse','lever','ashby','smartrecruiters','rss','board','email_alert','manual','check'));

alter table public.feeds drop constraint if exists feeds_kind_check;
alter table public.feeds add constraint feeds_kind_check
  check (kind in ('rss','atom','json','remotive','remoteok','himalayas','jobicy','workingnomads','email_alert'));

insert into public.feeds (name, url, kind) values
  ('LinkedIn job alerts', 'gmail:linkedin-job-alerts', 'email_alert')
on conflict (url) do nothing;

notify pgrst, 'reload schema';
