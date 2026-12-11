-- More sources (SmartRecruiters boards, JSON job boards, web2 sectors) and salary on every role.

-- ---------------------------------------------------------------- Allowed values
alter table public.jobs drop constraint if exists jobs_source_check;
alter table public.jobs add constraint jobs_source_check
  check (source in ('greenhouse','lever','ashby','smartrecruiters','rss','board','manual','check'));

alter table public.target_companies drop constraint if exists target_companies_ats_type_check;
alter table public.target_companies add constraint target_companies_ats_type_check
  check (ats_type in ('greenhouse','lever','ashby','smartrecruiters','workable','other','none','unknown'));

alter table public.target_companies drop constraint if exists target_companies_sector_check;
alter table public.target_companies add constraint target_companies_sector_check
  check (sector in ('exchange','perp_dex','wallet','crypto_gaming','igaming','fintech','trading_platform','infra',
                    'crypto_data','tech','ai','other'));

alter table public.feeds drop constraint if exists feeds_kind_check;
alter table public.feeds add constraint feeds_kind_check
  check (kind in ('rss','atom','json','remotive','remoteok','himalayas','jobicy','workingnomads'));

-- ---------------------------------------------------------------- Salary
-- min/max in the posting's own currency and period; *_eur are yearly EUR (approximate rates, src/lib/sources/salary.ts).
alter table public.jobs
  add column if not exists salary_min numeric,
  add column if not exists salary_max numeric,
  add column if not exists salary_currency text,
  add column if not exists salary_period text check (salary_period in ('year','month','week','day','hour')),
  add column if not exists salary_min_eur integer,
  add column if not exists salary_max_eur integer;
create index if not exists jobs_salary_max_eur_idx on public.jobs (salary_max_eur) where closed_at is null;

-- ---------------------------------------------------------------- upsert_jobs with salary
create or replace function public.upsert_jobs(
  p_jobs jsonb,
  p_source text,
  p_company_id uuid default null,
  p_feed_id uuid default null
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  j jsonb;
  v_id uuid;
  v_url_norm text;
  v_key text;
  v_new uuid[] := '{}';
  v_updated int := 0;
begin
  for j in select * from jsonb_array_elements(p_jobs) loop
    v_url_norm := public.norm_url(j->>'url');
    v_key := coalesce(public.norm_company(j->>'company_name'), public.norm_text(j->>'company_name'))
             || '|' || public.norm_text(j->>'title') || '|' || public.norm_text(j->>'location_raw');

    select id into v_id from public.jobs
     where (source = p_source and source_job_id = j->>'source_job_id')
        or (v_url_norm is not null and url_norm = v_url_norm)
        or dedupe_key = v_key
     order by (source = p_source and source_job_id = j->>'source_job_id') desc
     limit 1;

    if v_id is null then
      begin
        insert into public.jobs (
          source, source_job_id, company_id, feed_id, company_name, title, url, location_raw, ats_remote_flag,
          location_type, location_reason, function, seniority, company_type, department, employment_type,
          comp_text, description_text, tags, posted_at,
          salary_min, salary_max, salary_currency, salary_period, salary_min_eur, salary_max_eur
        ) values (
          p_source, j->>'source_job_id', p_company_id, p_feed_id, j->>'company_name', j->>'title', j->>'url',
          j->>'location_raw', (j->>'ats_remote_flag')::boolean,
          j->>'location_type', j->>'location_reason', j->>'function', j->>'seniority', j->>'company_type',
          j->>'department', j->>'employment_type', j->>'comp_text', j->>'description_text',
          coalesce(array(select jsonb_array_elements_text(j->'tags')), '{}'),
          (j->>'posted_at')::timestamptz,
          (j->>'salary_min')::numeric, (j->>'salary_max')::numeric, j->>'salary_currency', j->>'salary_period',
          (j->>'salary_min_eur')::integer, (j->>'salary_max_eur')::integer
        ) returning id into v_id;
        v_new := v_new || v_id;
      exception when unique_violation then
        v_id := null;
      end;
    else
      begin
        update public.jobs set
          title = j->>'title',
          url = coalesce(j->>'url', url),
          location_raw = j->>'location_raw',
          ats_remote_flag = (j->>'ats_remote_flag')::boolean,
          location_type = j->>'location_type',
          location_reason = j->>'location_reason',
          function = j->>'function',
          seniority = j->>'seniority',
          company_type = coalesce(j->>'company_type', company_type),
          company_id = coalesce(company_id, p_company_id),
          department = j->>'department',
          employment_type = j->>'employment_type',
          comp_text = j->>'comp_text',
          description_text = j->>'description_text',
          tags = coalesce(array(select jsonb_array_elements_text(j->'tags')), '{}'),
          posted_at = coalesce(posted_at, (j->>'posted_at')::timestamptz),
          -- A source without pay info doesn't wipe pay found by another source for the same role.
          salary_min = coalesce((j->>'salary_min')::numeric, salary_min),
          salary_max = coalesce((j->>'salary_max')::numeric, salary_max),
          salary_currency = coalesce(j->>'salary_currency', salary_currency),
          salary_period = coalesce(j->>'salary_period', salary_period),
          salary_min_eur = coalesce((j->>'salary_min_eur')::integer, salary_min_eur),
          salary_max_eur = coalesce((j->>'salary_max_eur')::integer, salary_max_eur),
          last_seen_at = now(),
          closed_at = null
        where id = v_id;
      exception when unique_violation then
        update public.jobs set last_seen_at = now(), closed_at = null where id = v_id;
      end;
      v_updated := v_updated + 1;
    end if;
  end loop;

  return jsonb_build_object('inserted', coalesce(array_length(v_new, 1), 0), 'updated', v_updated,
                            'new_ids', to_jsonb(v_new));
end $$;
revoke execute on function public.upsert_jobs(jsonb, text, uuid, uuid) from anon, public;

-- ---------------------------------------------------------------- discover_jobs: salary + which board it came from
drop view if exists public.discover_jobs;
create view public.discover_jobs with (security_invoker = true) as
select j.*,
       s.score, s.tier, s.reason as score_reason, s.gaps, s.red_flags, s.capped, s.cap_reason, s.scored_at,
       (a.id is not null) as in_hub,
       a.id as application_id,
       f.name as feed_name
from public.jobs j
left join public.job_scores s on s.job_id = j.id
left join public.applications a on a.job_id = j.id
left join public.feeds f on f.id = j.feed_id;
revoke all on public.discover_jobs from anon;

-- ---------------------------------------------------------------- Job boards
-- The CryptoJobs feed has returned 500 since setup.
update public.feeds set active = false where url = 'https://www.cryptojobs.com/jobs/feed';

insert into public.feeds (name, url, kind) values
  -- Crypto
  ('Cryptocurrency Jobs', 'https://cryptocurrencyjobs.co/index.xml', 'rss'),
  ('Himalayas: crypto', 'https://himalayas.app/jobs/api/search?q=crypto&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: web3', 'https://himalayas.app/jobs/api/search?q=web3&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: iGaming', 'https://himalayas.app/jobs/api/search?q=igaming&country=MT&sort=recent', 'himalayas'),
  ('Jobicy: crypto', 'https://jobicy.com/api/v2/remote-jobs?count=100&tag=crypto', 'jobicy'),
  ('Jobicy: web3', 'https://jobicy.com/api/v2/remote-jobs?count=100&tag=web3', 'jobicy'),
  -- Remote boards, by function
  ('Himalayas: growth', 'https://himalayas.app/jobs/api/search?q=growth&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: business development', 'https://himalayas.app/jobs/api/search?q=business%20development&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: partnerships', 'https://himalayas.app/jobs/api/search?q=partnerships&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: community', 'https://himalayas.app/jobs/api/search?q=community%20manager&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: account / VIP management', 'https://himalayas.app/jobs/api/search?q=account%20manager&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: customer success', 'https://himalayas.app/jobs/api/search?q=customer%20success&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: country manager / GTM', 'https://himalayas.app/jobs/api/search?q=go%20to%20market&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: head of', 'https://himalayas.app/jobs/api/search?q=head%20of&country=MT&sort=recent', 'himalayas'),
  ('Jobicy: business development', 'https://jobicy.com/api/v2/remote-jobs?count=100&industry=business', 'jobicy'),
  ('Jobicy: marketing & sales', 'https://jobicy.com/api/v2/remote-jobs?count=100&industry=marketing', 'jobicy'),
  ('Jobicy: product & operations', 'https://jobicy.com/api/v2/remote-jobs?count=100&industry=management', 'jobicy'),
  ('Jobicy: customer success', 'https://jobicy.com/api/v2/remote-jobs?count=100&industry=supporting', 'jobicy'),
  ('We Work Remotely: sales & marketing', 'https://weworkremotely.com/categories/remote-sales-and-marketing-jobs.rss', 'rss'),
  ('We Work Remotely: customer support', 'https://weworkremotely.com/categories/remote-customer-support-jobs.rss', 'rss'),
  ('We Work Remotely: management & finance', 'https://weworkremotely.com/categories/remote-management-and-finance-jobs.rss', 'rss'),
  ('We Work Remotely: product', 'https://weworkremotely.com/categories/remote-product-jobs.rss', 'rss'),
  ('We Work Remotely: other', 'https://weworkremotely.com/categories/all-other-remote-jobs.rss', 'rss'),
  ('Remotive', 'https://remotive.com/api/remote-jobs', 'remotive'),
  ('RemoteOK', 'https://remoteok.com/api', 'remoteok'),
  ('Working Nomads', 'https://www.workingnomads.com/api/exposed_jobs/', 'workingnomads')
on conflict (url) do nothing;

notify pgrst, 'reload schema';
