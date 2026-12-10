-- Step 6: Contacts

-- Company match between a contact and a company: equal names, or one is the other plus more words
-- ("Kraken" and "Kraken Digital Asset" from a LinkedIn export). Short names (under 4 letters) must match exactly.
create or replace function public.company_match(a text, b text) returns boolean
language sql immutable parallel safe as $$
  select a is not null and b is not null and (
    a = b
    or (length(a) >= 4 and b like a || ' %')
    or (length(b) >= 4 and a like b || ' %')
  )
$$;

create or replace view public.contact_matches with (security_invoker = true) as
select a.id as application_id, a.company_name, a.role_title, a.stage,
       c.id as contact_id, c.full_name, c.position, c.email, c.linkedin_url
from public.applications a
join public.contacts c on public.company_match(c.company_norm, a.company_norm)
where a.company_norm is not null;

create index if not exists jobs_company_norm_expr_idx on public.jobs (public.norm_company(company_name));

-- Open Strong/Possible roles in Discover at companies where you know someone (not yet in the hub).
create or replace view public.contact_job_matches with (security_invoker = true) as
select j.id as job_id, j.title, j.company_name, j.url, j.location_type, s.score, s.tier,
       count(c.id)::int as contacts,
       (array_agg(c.full_name order by c.connected_on desc nulls last))[1:3] as names
from public.jobs j
join public.job_scores s on s.job_id = j.id and s.tier in ('strong', 'possible')
join public.contacts c on public.company_match(c.company_norm, public.norm_company(j.company_name))
left join public.applications a on a.job_id = j.id
where j.closed_at is null and j.removed_at is null and a.id is null
group by j.id, j.title, j.company_name, j.url, j.location_type, s.score, s.tier;

notify pgrst, 'reload schema';
