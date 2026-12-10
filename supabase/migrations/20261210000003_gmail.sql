-- Step 5: Gmail (Inbox, Send, Follow-ups)

-- RFC 822 Message-ID of each message, so replies thread correctly (In-Reply-To / References).
alter table public.email_messages add column if not exists rfc_message_id text;
alter table public.email_messages add column if not exists labels text[] not null default '{}';

-- A reply draft answers one message.
alter table public.email_drafts add column if not exists in_reply_to text;
alter table public.email_drafts add column if not exists references_header text;
alter table public.email_drafts add column if not exists instructions text;

create index if not exists email_drafts_status_idx on public.email_drafts (status, updated_at desc);
create index if not exists email_threads_app_idx on public.email_threads (application_id);
create index if not exists email_threads_unread_idx on public.email_threads (unread) where unread;

-- Approval is for the exact text that was reviewed. Editing an approved draft takes the approval away,
-- and a draft that is sending or sent can't be edited at all.
create or replace function public.email_drafts_guard() returns trigger
language plpgsql as $$
declare
  content_changed boolean := (new.to_email, new.cc_emails, new.subject, new.body, new.in_reply_to)
                     is distinct from (old.to_email, old.cc_emails, old.subject, old.body, old.in_reply_to);
begin
  if content_changed and old.status in ('sending', 'sent') then
    raise exception 'A draft that is sending or sent cannot be edited';
  end if;
  if (content_changed or new.thread_id is distinct from old.thread_id) and old.status = 'approved' and new.status = 'approved' then
    new.status := 'draft';
    new.approved_at := null;
  end if;
  return new;
end $$;
drop trigger if exists email_drafts_guard on public.email_drafts;
create trigger email_drafts_guard before update on public.email_drafts
  for each row execute function public.email_drafts_guard();

-- Follow-ups also cover saved roles you emailed before applying (outreach, intro requests):
-- last_contact_at is only set on a saved role by an email or a logged contact.
create or replace view public.follow_ups_due with (security_invoker = true) as
select a.*,
       (a.last_contact_at + interval '7 days')::date as due_on
from public.applications a
where a.stage in ('saved','applied','replied','recruiter_screen','interview','final')
  and a.last_contact_at is not null
  and (a.last_reply_at is null or a.last_reply_at < a.last_contact_at)
  and a.last_contact_at <= now() - interval '7 days'
  and (a.follow_up_snoozed_until is null or a.follow_up_snoozed_until <= current_date);

-- Follow-ups coming up in the next 7 days (not yet due), for the Follow-ups page.
create or replace view public.follow_ups_upcoming with (security_invoker = true) as
select a.*,
       (a.last_contact_at + interval '7 days')::date as due_on
from public.applications a
where a.stage in ('saved','applied','replied','recruiter_screen','interview','final')
  and a.last_contact_at is not null
  and (a.last_reply_at is null or a.last_reply_at < a.last_contact_at)
  and a.last_contact_at > now() - interval '7 days'
  and (a.follow_up_snoozed_until is null or a.follow_up_snoozed_until <= current_date);

-- Let PostgREST see the new columns and view right away.
notify pgrst, 'reload schema';
