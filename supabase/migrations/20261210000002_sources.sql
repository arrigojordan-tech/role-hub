-- Step 2: job ingestion.

-- Upsert a batch of classified jobs from one source run.
-- A job matches an existing row by (source, source_job_id), then URL, then company + title + location,
-- so the same role found on two sources stays one row. Removed jobs stay removed.
-- Closing jobs that disappeared is done by the caller after all batches (see src/lib/sources/sync.ts).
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
          comp_text, description_text, tags, posted_at
        ) values (
          p_source, j->>'source_job_id', p_company_id, p_feed_id, j->>'company_name', j->>'title', j->>'url',
          j->>'location_raw', (j->>'ats_remote_flag')::boolean,
          j->>'location_type', j->>'location_reason', j->>'function', j->>'seniority', j->>'company_type',
          j->>'department', j->>'employment_type', j->>'comp_text', j->>'description_text',
          coalesce(array(select jsonb_array_elements_text(j->'tags')), '{}'),
          (j->>'posted_at')::timestamptz
        ) returning id into v_id;
        v_new := v_new || v_id;
      exception when unique_violation then
        -- Lost a race with a concurrent insert of the same role; the next run will update it.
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
          last_seen_at = now(),
          closed_at = null
        where id = v_id;
      exception when unique_violation then
        -- The new URL/title collides with another row: keep this row as is, just mark it seen.
        update public.jobs set last_seen_at = now(), closed_at = null where id = v_id;
      end;
      v_updated := v_updated + 1;
    end if;

  end loop;

  return jsonb_build_object('inserted', coalesce(array_length(v_new, 1), 0), 'updated', v_updated,
                            'new_ids', to_jsonb(v_new));
end $$;

revoke execute on function public.upsert_jobs(jsonb, text, uuid, uuid) from anon, public;

create index if not exists jobs_company_idx on public.jobs (company_id) where closed_at is null;
create index if not exists jobs_feed_idx on public.jobs (feed_id) where closed_at is null;
create index if not exists jobs_first_seen_idx on public.jobs (first_seen_at desc);

-- Crypto job-board feeds. Add more from Discover → Sources.
insert into public.feeds (name, url, kind) values
  ('CryptoJobs', 'https://www.cryptojobs.com/jobs/feed', 'rss')
on conflict (url) do nothing;
