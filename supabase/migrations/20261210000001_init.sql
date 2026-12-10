-- Role Hub: initial schema
-- Single-user workspace. Every table is gated by RLS through public.is_owner(),
-- which checks the signed-in user's email against public.allowed_users.
-- Server-side jobs (cron, Gmail sync) use the service-role key, which bypasses RLS.

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Normalise a company name for matching ("Kraken, Inc." -> "kraken").
create or replace function public.norm_company(input text) returns text
language sql immutable parallel safe as $$
  select nullif(btrim(regexp_replace(
    regexp_replace(lower(coalesce(input, '')), '[^a-z0-9 ]+', ' ', 'g'),
    '\m(inc|ltd|llc|limited|gmbh|ag|sa|plc|corp|corporation|co|company|labs?|technologies|technology|holdings|group|foundation|io|xyz|exchange|the)\M',
    '', 'g')), '')
$$;

-- Normalise free text for dedupe keys.
create or replace function public.norm_text(input text) returns text
language sql immutable parallel safe as $$
  select btrim(regexp_replace(lower(coalesce(input, '')), '[^a-z0-9]+', ' ', 'g'))
$$;

-- Normalise a URL for dedupe: lowercase host, drop scheme, query string, fragment and trailing slash.
create or replace function public.norm_url(input text) returns text
language sql immutable parallel safe as $$
  select nullif(regexp_replace(regexp_replace(lower(coalesce(input, '')),
    '^https?://(www\.)?', ''), '[?#].*$|/+$', '', 'g'), '')
$$;

-- ---------------------------------------------------------------------------
-- Access control (invite-only)
-- ---------------------------------------------------------------------------

create table public.allowed_users (
  email      text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.allowed_users
    where email = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
$$;

-- Supabase "Before User Created" auth hook: rejects sign-ups from emails not on the list.
-- Enable in Dashboard -> Authentication -> Hooks -> Before User Created -> public.hook_restrict_signup
create or replace function public.hook_restrict_signup(event jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.allowed_users where email = lower(event -> 'user' ->> 'email')) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403, 'message', 'Role Hub is invite-only.'));
end $$;

-- ---------------------------------------------------------------------------
-- Profile and settings (singletons, id = 1)
-- ---------------------------------------------------------------------------

create table public.profile (
  id          smallint primary key default 1 check (id = 1),
  full_name   text not null,
  headline    text,
  base_location text,              -- e.g. "Malta (EU)"
  base_region text not null default 'EU',
  summary     text,
  -- [{company, company_blurb, title, start, end, bullets: text[]}], newest first
  experience  jsonb not null default '[]'::jsonb,
  -- [{school, degree, start, end}]
  education   jsonb not null default '[]'::jsonb,
  skills      text[] not null default '{}',
  industries  text[] not null default '{}',
  links       jsonb not null default '{}'::jsonb,   -- {linkedin, x, website}
  updated_at  timestamptz not null default now()
);

create table public.settings (
  id                    smallint primary key default 1 check (id = 1),
  -- Hard filters
  accepted_locations    text[] not null default '{remote_worldwide,remote_eu}',
  show_restricted       boolean not null default false,
  min_seniority         text not null default 'manager'
                          check (min_seniority in ('ic','senior','manager','lead','head','director','vp','c_level','founder')),
  target_functions      text[] not null default '{}',
  target_sectors        text[] not null default '{}',
  comp_floor            integer,           -- optional, annual
  comp_currency         text not null default 'EUR',
  -- Autopilot and sync
  autopilot_enabled     boolean not null default false,
  autopilot_last_run_at timestamptz,
  last_synced_at        timestamptz,       -- last successful sources sync
  gmail_last_synced_at  timestamptz,
  -- "New since last visit" on Home. A visit is a session; a gap of 30+ minutes starts a new one,
  -- moving the previous visit's time into home_baseline_at, which the count compares against.
  last_home_visit_at    timestamptz,
  home_baseline_at      timestamptz,
  -- Hunter (optional)
  hunter_credits_remaining integer,
  hunter_credits_checked_at timestamptz,
  updated_at            timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Sources
-- ---------------------------------------------------------------------------

create table public.target_companies (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  name_norm        text generated always as (public.norm_company(name)) stored,
  website          text,
  careers_url      text,
  sector           text check (sector in ('exchange','perp_dex','wallet','crypto_gaming','igaming','fintech','trading_platform','infra','other')),
  ats_type         text not null default 'unknown'
                     check (ats_type in ('greenhouse','lever','ashby','workable','other','none','unknown')),
  board_token      text,                    -- greenhouse token / lever company / ashby board name
  resolve_status   text not null default 'pending'
                     check (resolve_status in ('pending','resolved','not_found','manual','error')),
  resolved_at      timestamptz,
  active           boolean not null default true,
  last_fetched_at  timestamptz,
  last_fetch_count integer,
  last_error       text,
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (name_norm)
);

create table public.feeds (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  url             text not null unique,
  kind            text not null default 'rss' check (kind in ('rss','atom','json')),
  active          boolean not null default true,
  last_fetched_at timestamptz,
  last_error      text,
  created_at      timestamptz not null default now()
);

create table public.jobs (
  id               uuid primary key default gen_random_uuid(),
  source           text not null check (source in ('greenhouse','lever','ashby','rss','manual','check')),
  source_job_id    text,                    -- id on the source system
  feed_id          uuid references public.feeds(id) on delete set null,
  company_id       uuid references public.target_companies(id) on delete set null,
  company_name     text not null,
  title            text not null,
  url              text,
  location_raw     text,
  ats_remote_flag  boolean,
  -- Classification
  location_type    text not null default 'unknown'
                     check (location_type in ('remote_worldwide','remote_eu','remote_restricted','onsite_hybrid','unknown')),
  location_reason  text,                    -- e.g. 'Description: "must be based in the US"'
  function         text check (function in ('growth','bd_partnerships','retention_vip','community','gtm','marketing','product','engineering','operations','other')),
  seniority        text check (seniority in ('ic','senior','manager','lead','head','director','vp','c_level','founder')),
  company_type     text,                    -- mirrors target_companies.sector when known
  department       text,
  employment_type  text,
  comp_text        text,
  description_text text,
  tags             text[] not null default '{}',
  posted_at        timestamptz,
  first_seen_at    timestamptz not null default now(),
  last_seen_at     timestamptz not null default now(),
  closed_at        timestamptz,             -- no longer listed on the source
  -- Removed from Discover (restorable). Reasons feed back into scoring.
  removed_at       timestamptz,
  removed_reason   text,
  raw              jsonb,
  -- Dedupe: a role is the same if the URL matches, or company + title + location match.
  url_norm         text generated always as (public.norm_url(url)) stored,
  dedupe_key       text generated always as (
                     coalesce(public.norm_company(company_name), public.norm_text(company_name)) || '|' || public.norm_text(title) || '|' || public.norm_text(location_raw)
                   ) stored,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index jobs_url_norm_key on public.jobs (url_norm) where url_norm is not null;
create unique index jobs_dedupe_key on public.jobs (dedupe_key);
create unique index jobs_source_id_key on public.jobs (source, source_job_id) where source_job_id is not null;
create index jobs_posted_idx on public.jobs (posted_at desc nulls last);
create index jobs_location_type_idx on public.jobs (location_type);
create index jobs_title_trgm on public.jobs using gin (title gin_trgm_ops);

-- Claude scoring, cached per job. input_hash = hash(profile + filters + removed reasons + description);
-- a changed hash marks the score stale, but it is only recomputed on request or by the daily run.
create table public.job_scores (
  job_id      uuid primary key references public.jobs(id) on delete cascade,
  score       smallint not null check (score between 0 and 100),
  tier        text not null check (tier in ('strong','possible','weak')),
  reason      text not null,
  gaps        jsonb not null default '[]'::jsonb,
  red_flags   jsonb not null default '[]'::jsonb,
  capped      boolean not null default false,     -- forced to Weak by a hard rule
  cap_reason  text,
  model       text,
  input_hash  text,
  scored_at   timestamptz not null default now()
);
create index job_scores_tier_idx on public.job_scores (tier, score desc);

-- "Check a role" results
create table public.role_checks (
  id           uuid primary key default gen_random_uuid(),
  input        text not null,
  input_kind   text check (input_kind in ('job_url','careers_page','company_site','x','linkedin','company_name')),
  job_id       uuid references public.jobs(id) on delete set null,
  company_name text,
  role_title   text,
  -- {company_summary, requirements[], score, tier, gaps[], red_flags[], hiring_contacts[], resume_angle, sources[]}
  result       jsonb not null,
  model        text,
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Network
-- ---------------------------------------------------------------------------

create table public.contacts (
  id            uuid primary key default gen_random_uuid(),
  first_name    text,
  last_name     text,
  full_name     text generated always as (btrim(coalesce(first_name, '') || ' ' || coalesce(last_name, ''))) stored,
  email         text,
  linkedin_url  text,
  company       text,
  company_norm  text generated always as (public.norm_company(company)) stored,
  position      text,
  connected_on  date,
  source        text not null default 'manual' check (source in ('linkedin_csv','manual','hunter','gmail','check')),
  hunter_confidence smallint,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index contacts_linkedin_key on public.contacts (lower(linkedin_url)) where linkedin_url is not null;
create unique index contacts_email_key on public.contacts (lower(email)) where email is not null;
create index contacts_company_norm_idx on public.contacts (company_norm);

-- ---------------------------------------------------------------------------
-- Pipeline (To apply is the 'saved' stage)
-- ---------------------------------------------------------------------------

create table public.applications (
  id               uuid primary key default gen_random_uuid(),
  job_id           uuid references public.jobs(id) on delete set null,
  company_name     text not null,
  company_norm     text generated always as (public.norm_company(company_name)) stored,
  role_title       text not null,
  url              text,
  stage            text not null default 'saved'
                     check (stage in ('saved','applied','replied','recruiter_screen','interview','final','offer','rejected','withdrawn')),
  channel          text check (channel in ('direct','referral','intro','cold_email','recruiter_inbound','linkedin','other')),
  contact_id       uuid references public.contacts(id) on delete set null,   -- main contact
  intro_contact_id uuid references public.contacts(id) on delete set null,   -- "I can intro"
  origin           text not null default 'manual' check (origin in ('manual','discover','check','autopilot')),
  score            smallint,                -- snapshot from job_scores / role_checks
  tier             text check (tier in ('strong','possible','weak')),
  comp_text        text,
  applied_at       timestamptz,
  last_contact_at  timestamptz,             -- last outbound or inbound touch
  last_reply_at    timestamptz,             -- last inbound reply
  next_step        text,
  next_step_at     date,
  follow_up_snoozed_until date,
  interview_at     timestamptz,             -- next scheduled interview, for Home
  rejection_reason text,
  notes            text,
  research         jsonb,                   -- latest "Re-run research" output
  research_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index applications_job_key on public.applications (job_id) where job_id is not null;
create index applications_stage_idx on public.applications (stage);
create index applications_company_norm_idx on public.applications (company_norm);

create table public.application_events (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  kind           text not null check (kind in ('created','stage_change','note','email_sent','email_received','research','follow_up','interview')),
  from_stage     text,
  to_stage       text,
  body           text,
  meta           jsonb,
  occurred_at    timestamptz not null default now()
);
create index application_events_app_idx on public.application_events (application_id, occurred_at desc);

-- Log every stage change into the timeline.
create or replace function public.log_application_stage() returns trigger
language plpgsql as $$
begin
  if new.stage is distinct from old.stage then
    insert into public.application_events (application_id, kind, from_stage, to_stage)
    values (new.id, 'stage_change', old.stage, new.stage);
    if new.stage = 'applied' and new.applied_at is null then
      new.applied_at := now();
    end if;
  end if;
  return new;
end $$;
-- BEFORE so applied_at can be set on the row; the events insert sees the row id already.
create trigger applications_stage_log_upd before update on public.applications
  for each row execute function public.log_application_stage();
create or replace function public.log_application_created() returns trigger
language plpgsql as $$
begin
  insert into public.application_events (application_id, kind, to_stage) values (new.id, 'created', new.stage);
  return new;
end $$;
create trigger applications_stage_log_ins after insert on public.applications
  for each row execute function public.log_application_created();

-- ---------------------------------------------------------------------------
-- Gmail (job-related threads only)
-- ---------------------------------------------------------------------------

-- OAuth tokens. Encrypted in the app (AES-GCM, TOKEN_ENCRYPTION_KEY). No RLS policies:
-- readable only with the service-role key, never from the browser.
create table public.gmail_accounts (
  email             text primary key,
  refresh_token_enc text not null,
  scopes            text[] not null default '{}',
  history_id        text,                 -- Gmail incremental sync cursor
  connected_at      timestamptz not null default now(),
  last_error        text
);

create table public.email_threads (
  id               uuid primary key default gen_random_uuid(),
  gmail_thread_id  text not null unique,
  application_id   uuid references public.applications(id) on delete set null,
  contact_id       uuid references public.contacts(id) on delete set null,
  subject          text,
  snippet          text,
  participants     text[] not null default '{}',
  last_message_at  timestamptz,
  last_from_me     boolean not null default false,
  unread           boolean not null default false,
  notified_at      timestamptz,           -- toast already shown for the latest unread reply
  match_reason     text,                  -- why it counts as job-related
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index email_threads_last_idx on public.email_threads (last_message_at desc);

create table public.email_messages (
  id               uuid primary key default gen_random_uuid(),
  gmail_message_id text not null unique,
  thread_id        uuid not null references public.email_threads(id) on delete cascade,
  from_email       text,
  from_name        text,
  to_emails        text[] not null default '{}',
  cc_emails        text[] not null default '{}',
  subject          text,
  snippet          text,
  body_text        text,
  sent_at          timestamptz not null,
  from_me          boolean not null default false,
  unread           boolean not null default false
);
create index email_messages_thread_idx on public.email_messages (thread_id, sent_at);

-- Drafts. Nothing is sent unless the user approved it: a 'sent' row must have approved_at.
create table public.email_drafts (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in ('outreach','follow_up','reply','intro_request','thank_you','other')),
  application_id   uuid references public.applications(id) on delete set null,
  thread_id        uuid references public.email_threads(id) on delete set null,
  contact_id       uuid references public.contacts(id) on delete set null,
  to_email         text not null,
  cc_emails        text[] not null default '{}',
  subject          text not null,
  body             text not null,
  ai_generated     boolean not null default true,
  status           text not null default 'draft' check (status in ('draft','approved','sending','sent','discarded','failed')),
  approved_at      timestamptz,
  sent_at          timestamptz,
  gmail_message_id text,
  error            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint email_drafts_send_requires_approval
    check (status not in ('approved','sending','sent') or approved_at is not null)
);

-- ---------------------------------------------------------------------------
-- Tailor
-- ---------------------------------------------------------------------------

create table public.tailored_resumes (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid references public.applications(id) on delete cascade,
  job_id         uuid references public.jobs(id) on delete set null,
  summary        text not null,
  -- [{experience_index, bullet_index | null, action: 'edit'|'add'|'remove', original, suggested, why}]
  bullet_edits   jsonb not null default '[]'::jsonb,
  cover_note     text,
  model          text,
  created_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Ops
-- ---------------------------------------------------------------------------

create table public.job_runs (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('sources','resolve_ats','scoring','autopilot','gmail_sync','follow_ups')),
  trigger     text not null default 'cron' check (trigger in ('cron','manual')),
  status      text not null default 'running' check (status in ('running','ok','partial','error')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  stats       jsonb not null default '{}'::jsonb,
  error       text
);
create index job_runs_kind_idx on public.job_runs (kind, started_at desc);

create table public.hunter_searches (
  id          uuid primary key default gen_random_uuid(),
  domain      text not null,
  company_name text,
  result      jsonb not null,
  credits_used smallint not null default 1,
  created_at  timestamptz not null default now()
);

-- updated_at triggers
create trigger t_profile_updated before update on public.profile for each row execute function public.set_updated_at();
create trigger t_settings_updated before update on public.settings for each row execute function public.set_updated_at();
create trigger t_companies_updated before update on public.target_companies for each row execute function public.set_updated_at();
create trigger t_jobs_updated before update on public.jobs for each row execute function public.set_updated_at();
create trigger t_contacts_updated before update on public.contacts for each row execute function public.set_updated_at();
create trigger t_applications_updated before update on public.applications for each row execute function public.set_updated_at();
create trigger t_threads_updated before update on public.email_threads for each row execute function public.set_updated_at();
create trigger t_drafts_updated before update on public.email_drafts for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------------

-- Discover feed: jobs with their score and whether they're already in the hub.
create view public.discover_jobs with (security_invoker = true) as
select j.*,
       s.score, s.tier, s.reason as score_reason, s.gaps, s.red_flags, s.capped, s.cap_reason, s.scored_at,
       (a.id is not null) as in_hub,
       a.id as application_id
from public.jobs j
left join public.job_scores s on s.job_id = j.id
left join public.applications a on a.job_id = j.id;

-- Follow-ups: 7 days after the last contact with no reply since.
create view public.follow_ups_due with (security_invoker = true) as
select a.*,
       (a.last_contact_at + interval '7 days')::date as due_on
from public.applications a
where a.stage in ('applied','replied','recruiter_screen','interview','final')
  and a.last_contact_at is not null
  and (a.last_reply_at is null or a.last_reply_at < a.last_contact_at)
  and a.last_contact_at <= now() - interval '7 days'
  and (a.follow_up_snoozed_until is null or a.follow_up_snoozed_until <= current_date);

-- "You know someone at X": contacts whose company matches a pipeline company.
create view public.contact_matches with (security_invoker = true) as
select a.id as application_id, a.company_name, a.role_title, a.stage,
       c.id as contact_id, c.full_name, c.position, c.email, c.linkedin_url
from public.applications a
join public.contacts c on c.company_norm = a.company_norm
where a.company_norm is not null;

create view public.stage_counts with (security_invoker = true) as
select stage, count(*)::int as n from public.applications group by stage;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array[
    'profile','settings','target_companies','feeds','jobs','job_scores','role_checks',
    'contacts','applications','application_events','email_threads','email_messages',
    'email_drafts','tailored_resumes','job_runs','hunter_searches'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy owner_all on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t);
  end loop;
end $$;

-- No policies: service role only.
alter table public.allowed_users enable row level security;
alter table public.gmail_accounts enable row level security;

-- Drafts can't be marked sent from the browser; only the server (service role) sends.
create policy no_client_send on public.email_drafts as restrictive for update to authenticated
  using (true) with check (status not in ('sending','sent'));

revoke all on public.allowed_users, public.gmail_accounts from anon, authenticated;
revoke all on all tables in schema public from anon;
revoke execute on function public.hook_restrict_signup(jsonb) from anon, authenticated, public;
grant execute on function public.hook_restrict_signup(jsonb) to supabase_auth_admin;
grant usage on schema public to supabase_auth_admin;
grant select on public.allowed_users to supabase_auth_admin;
