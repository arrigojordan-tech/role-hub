# Role Hub

Private, single-user job-search workspace: finds roles that fit the resume, scores them, and tracks them through to offer.

Next.js 16 (App Router) · Supabase (Postgres + Google auth) · Vercel cron · Claude API · Gmail API.

## Status

| Step | Scope | State |
| --- | --- | --- |
| 1 | Auth, schema, layout, sidebar, Settings | done |
| 2 | Sources + Discover | done |
| 3 | Scoring | done |
| 4 | Check a role, To apply, Pipeline | done |
| 5 | Gmail: Inbox, Send, Follow-ups | done |
| 6 | Contacts | done |
| 7 | Tailor | done |
| 8 | Autopilot | done |

## Setup

1. **Supabase project.** In the SQL editor run, in order:
   - `supabase/migrations/20261210000001_init.sql`
   - `supabase/migrations/20261210000002_sources.sql`
   - `supabase/migrations/20261210000003_gmail.sql`
   - `supabase/migrations/20261210000004_contacts.sql`
   - `supabase/migrations/20261210000005_tailor.sql`
   - `supabase/migrations/20261210000006_autopilot.sql`
   - `supabase/migrations/20261211000007_more_sources_salary.sql`
   - `supabase/migrations/20261213000008_email_alerts.sql`
   - `supabase/migrations/20261214000009_web2_feeds.sql`
   - `supabase/migrations/20261214000010_fintech_feeds.sql`
   - `supabase/seed.sql`
   - `supabase/seed_companies.sql` (735 target companies, crypto, fintech and web2; 350 with a resolved
     Greenhouse/Lever/Ashby/SmartRecruiters board)
   - `insert into public.allowed_users (email) values ('<your google email, lowercase>');`
2. **Google sign-in.** Authentication → Providers → Google: add a Google OAuth client ID/secret.
   Authentication → URL configuration: set Site URL to the Vercel URL and add
   `https://<your-domain>/auth/callback` (and `http://localhost:3000/auth/callback`) to Redirect URLs.
3. **Invite-only at the auth layer.** Authentication → Hooks → *Before User Created* →
   Postgres function `public.hook_restrict_signup`. Anyone not in `allowed_users` is refused before an account is created.
4. **Env vars.** Copy `.env.example` to `.env.local` for development and set the same in Vercel
   (Project → Settings → Environment Variables). `ALLOWED_EMAILS` must match `allowed_users`.
5. `npm install && npm run dev`

## Sources

- **Daily cron** `GET /api/cron/sources` at 05:00 UTC (`vercel.json`): fetches every job board feed, resolves newly
  added companies, then fetches company boards (Greenhouse, Lever, Ashby, SmartRecruiters), stalest first, within a
  ~4-minute budget. Anything left over is picked up by `GET /api/cron/sources-catchup` at 05:20 (sources fetched in the
  last 12 hours are skipped). Also runs from Discover → Sync now.
- **Job boards** (Sources → Feeds): Himalayas, Jobicy, Remotive, RemoteOK, Working Nomads (JSON APIs), plus RSS/Atom
  feeds such as We Work Remotely and Cryptocurrency Jobs. Paste a board's URL to add a feed; the kind is detected from
  the URL. Boards only list recent roles, so a feed role is closed after 21 days unseen; company-board roles close as
  soon as they disappear. Remotive and RemoteOK roles link back and are labelled "via <board>", as their terms require.
- **Dedupe** (`upsert_jobs` in Postgres): a role is the same if its source ID, its URL (ignoring query string), or its
  company + title + location match. Roles that disappear from a board are marked closed; removed roles stay removed.
- **Location classification** (`src/lib/sources/classify.ts`): Remote worldwide, Remote EU, Remote restricted, Hybrid/onsite,
  from the ATS location and remote flag plus a scan of the description ("must be based in", "US only",
  "authorized to work in", timezone overlap). The reason is stored and shown on the card.
- **LinkedIn job alerts** (`src/lib/gmail/linkedin-alerts.ts`): Role Hub never fetches linkedin.com. Set up job alerts
  on LinkedIn; each Gmail sync reads the alert emails in your inbox (from LinkedIn's job-alert senders), and their roles
  are saved under the "LinkedIn job alerts" feed and scored like any other. They have only title, company and location,
  so scores lean on those; open the role on LinkedIn for the full description. Pause the feed on Sources to stop it.
- **Salary** (`src/lib/sources/salary.ts`): taken from the ATS compensation fields where present, else parsed from the
  pay text or description (a currency and a pay word such as "salary" or "compensation" are required). It is converted
  to yearly EUR with fixed approximate rates, so treat it as a guide. Implausible values are dropped. Discover filters by
  minimum yearly salary, optionally hiding roles with no salary listed, and can sort by salary.
- **Target companies** are edited on the Sources page. Adding one resolves its board automatically from the careers URL
  or by probing likely board names. No LinkedIn scraping.

## Scoring

- **Daily cron** `GET /api/cron/score` at 05:40 UTC, after the sources sync: scores every open role that has no score yet,
  newest first, within a 4-minute budget (the next run picks up the rest). Discover → *Rank this page* scores the visible roles.
- **Rules first, no model call:** hybrid/onsite roles and engineering roles are Weak straight away.
- **Claude** (`claude-opus-5-5`, low effort, structured JSON output) returns score 0–100, tier, a one-line reason, gaps and
  red flags. The system prompt holds the profile, hard filters and the reasons you gave for removed roles; it is cached.
- **Hard caps** (`applyHardCaps`, in code, not left to the model): a restricted region, hybrid/onsite, or below Lead/Head/Manager
  seniority caps the role at Weak (max 49), and the card shows "Capped at Weak: …" in amber.
- **Cache by job:** each score stores a hash of profile + filters + job text + prompt version. Unchanged roles are never
  re-scored; editing the profile or filters makes them stale, and they are re-scored the next time they are ranked.
- **Cost:** descriptions are cut at 12,000 characters. Expect roughly $0.02 per role sent to Claude; most roles are
  settled by rules. Needs `ANTHROPIC_API_KEY` (Vercel env var).

## Check a role, To apply, Pipeline

- **Check a role** takes a job link, careers page, company site, X post or a company name. Claude researches it with
  web search and web fetch (at most 5 searches and 4 fetches; `linkedin.com` is blocked for both), then returns a
  company summary, requirements, fit score with gaps and red flags, likely hiring manager or recruiter (real people from
  sources only, with links), a resume angle and its sources. A posting already in Discover is read from the database.
  The same hard caps as Discover apply. Every check is kept under *Recent checks*.
- **To apply** has three tabs: *To apply*, *I can intro* (you picked an intro contact or know someone at the company) and
  *Applied*. Each row has Apply, I can intro, Email, Mark as applied (asks how you applied), Re-run research and Remove.
  Marking as applied starts the 7-day follow-up clock.
- **Pipeline** shows reply rate and stage-to-stage conversion (from each application's stage history, so a rejection after
  an interview still counts as an interview), stage tabs with counts, search, + New, and a table. A row opens a drawer to
  edit stage, channel, contact, comp, next step, interview time, notes and rejection reason, with a timeline of stage
  changes and notes. *Log contact* records a touch made outside Role Hub.
- Research costs more than scoring: roughly $0.10–0.30 per check, depending on how many pages it reads.

## Gmail: Inbox, Send email, Follow-ups

**Setup (once).** In Google Cloud Console, in the same project as the Google sign-in client:
1. APIs & Services → Library → enable the **Gmail API**.
2. OAuth consent screen → add the scopes `gmail.readonly` and `gmail.send`, and add your Google address as a test user.
   While the app is in *Testing*, Google expires the Gmail grant after 7 days (Settings then shows *Reconnect*).
   To avoid that, set the publishing status to *In production*; for one user it can stay unverified (Google shows a
   warning screen you click through).
3. Credentials → your OAuth client → add `https://<your-domain>/api/gmail/callback` (and
   `http://localhost:3000/api/gmail/callback`) as an authorised redirect URI.
4. Set `TOKEN_ENCRYPTION_KEY` (`openssl rand -base64 32`) in Vercel, then Settings → Gmail → **Connect Gmail**.

**What it can do.** Role Hub asks for read and send only: it cannot delete, label or change mail. The refresh token
is encrypted (AES-256-GCM) and stored in `gmail_accounts`, which the browser cannot read.

**Sync** (`src/lib/gmail/sync.ts`) runs daily (`/api/cron/gmail`, 06:00 UTC), from Inbox → *Sync Gmail*, and in the
background every 5 minutes while the app is open. Gmail is searched only for mail from applicant-tracking systems,
your contacts and pipeline company names, and a thread is stored only if it matches: a contact on a role, someone at a
pipeline company's domain, an ATS email naming a pipeline company, or a known contact or person writing about a role
at a pipeline company. Newsletters are skipped. Everything else in the mailbox is never saved. A human reply to an
*Applied* role moves it to *Replied*; ATS confirmations don't count as replies and don't trigger the toast.

**Sending.** Claude drafts outreach, follow-ups, replies, intro requests and thank-yous; you can also write your own.
Nothing is sent until you press *Review and send*, read the exact email, and press *Approve and send*. Approval
covers that exact text: if the draft changes afterwards (another tab, a rewrite), sending is refused and you review
again. In the database, editing an approved draft clears the approval, a sending or sent draft can't be edited, and
the browser can never mark a draft sent. Sending happens server-side only, once per approval. Autopilot never sends.

**Follow-ups** are due 7 days after your last contact (an application, an email, or a contact you logged) with no reply
since. Each has *Draft follow-up* (in the same thread when there is one), *Snooze*, *They replied* and *I followed up*.

## Contacts

- **Import** LinkedIn's `Connections.csv` (LinkedIn → Settings → Data privacy → Get a copy of your data → Connections).
  Re-importing updates company and title by LinkedIn URL and never deletes; emails you added are kept. No scraping:
  only the file you export.
- **Matching** (`company_match` in SQL): a contact matches a company when the names are equal after normalisation, or
  one is the other plus more words ("Kraken" ↔ "Kraken Digital Asset Exchange"; names under 4 letters must match
  exactly). Contacts shows *You know someone at* for pipeline roles (with *Use for intro* and *Ask for an intro*) and
  *Open roles where you know someone* for Strong/Possible roles in Discover. To apply and Pipeline use the same matches.
- **Hunter** (optional, `HUNTER_API_KEY`): on-demand domain search from Contacts, with the remaining search credits
  shown. Recruiters and people in your target functions are listed first. A domain searched in the last 30 days is
  reused without using a credit. Found people can be saved as contacts.

## Tailor

Pick a role (or use *Tailor* in To apply or the Pipeline drawer) and Claude suggests, from the posting text or the
role's research:

- a 2–3 sentence summary aimed at the role;
- up to 8 **edits** to your existing bullets (edit, add or remove), each with a one-line reason. It is never a
  rewrite: the "before" text always comes from your profile, not from the model, and edits pointing at bullets that
  don't exist are dropped;
- a short cover note.

Any suggestion with a figure that isn't anywhere in your profile is flagged in amber and starts unticked. Tick the
edits you want; the preview updates as you go. *Save* stores your choices and your edits to the summary and cover note;
*Resume PDF* and *Cover note PDF* download A4 PDFs of exactly what the preview shows. Each *Generate again* keeps the
earlier versions. If you change your profile afterwards, the page tells you the version is out of date.

A role needs posting text or research first; for roles added by name, run *Research* in To apply.

## Autopilot

Off by default; switch it on in the sidebar. While it's on, `GET /api/cron/autopilot` runs daily at 05:55 UTC:

1. **Scan** sources, unless the 05:00 scan already finished in the last 20 hours.
2. **Score** roles that have no score yet (same rules, caps and cache as Scoring).
3. **Add** Strong-tier roles to To apply (origin "Added by Autopilot"), best score first, at most 25 per run. A role
   qualifies if it is open, not removed, not already in your pipeline, and first seen no earlier than a day before you
   turned Autopilot on (and within the last 14 days).

What it never does: send email, create drafts, or apply. That code isn't on its path. A role it added that you remove is
never added again (`jobs.autopilot_added_at`). Each run is logged in `job_runs`; To apply → Autopilot shows the last
five runs, what was added, and any sources that failed, and has *Run now*. The sidebar shows the last result.

Scripts: `npm test` (classifier, feed parser, scoring rules, funnel, input detection, email parsing and matching, CSV import, tailoring edits), `npm run resolve:companies` (regenerates `seed_companies.sql`),
`npm run preview:sources` (fetch + classify every board without a database).

## Access control, three layers

- **Proxy** (`src/proxy.ts`): every route except `/login`, `/auth/*` and `/api/cron/*` needs a session whose email is in `ALLOWED_EMAILS`.
- **App** (`requireOwner()` in `src/lib/auth.ts`): re-checked in every page, Server Action and Route Handler.
- **Database**: RLS on every table through `public.is_owner()` (email in `allowed_users`). OAuth tokens (`gmail_accounts`) have no client policies at all; only the service-role key reads them.

Cron routes authenticate with `Authorization: Bearer $CRON_SECRET` (Vercel sends this).

No indexing: `X-Robots-Tag: noindex` on every response, `robots.txt` disallows all, and `<meta name="robots" content="noindex">`.

## Email safety

`email_drafts` has a check constraint: a draft can't be `approved`, `sending` or `sent` without `approved_at`. A restrictive RLS policy stops the browser from setting `sending`/`sent`; only the server send path (after explicit approval) can.
