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
| 5 | Gmail: Inbox, Send, Follow-ups | next |
| 6 | Contacts | |
| 7 | Tailor | |
| 8 | Autopilot | |

## Setup

1. **Supabase project.** In the SQL editor run, in order:
   - `supabase/migrations/20261210000001_init.sql`
   - `supabase/migrations/20261210000002_sources.sql`
   - `supabase/seed.sql`
   - `supabase/seed_companies.sql` (62 target companies, 31 with a resolved Greenhouse/Lever/Ashby board)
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

- **Daily cron** `GET /api/cron/sources` at 05:00 UTC (`vercel.json`): resolves newly added companies, fetches every
  Greenhouse/Lever/Ashby board and RSS/Atom feed, classifies each role, and upserts it. Also runs from Discover → Sync now.
- **Dedupe** (`upsert_jobs` in Postgres): a role is the same if its source ID, its URL (ignoring query string), or its
  company + title + location match. Roles that disappear from a board are marked closed; removed roles stay removed.
- **Location classification** (`src/lib/sources/classify.ts`): Remote worldwide, Remote EU, Remote restricted, Hybrid/onsite,
  from the ATS location and remote flag plus a scan of the description ("must be based in", "US only",
  "authorized to work in", timezone overlap). The reason is stored and shown on the card.
- **Target companies** are edited on the Sources page. Adding one resolves its board automatically from the careers URL
  or by probing likely board names. No LinkedIn scraping.

## Scoring

- **Daily cron** `GET /api/cron/score` at 05:30 UTC, after the sources sync: scores every open role that has no score yet,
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

Scripts: `npm test` (classifier, feed parser, scoring rules, funnel and input detection), `npm run resolve:companies` (regenerates `seed_companies.sql`),
`npm run preview:sources` (fetch + classify every board without a database).

## Access control, three layers

- **Proxy** (`src/proxy.ts`): every route except `/login`, `/auth/*` and `/api/cron/*` needs a session whose email is in `ALLOWED_EMAILS`.
- **App** (`requireOwner()` in `src/lib/auth.ts`): re-checked in every page, Server Action and Route Handler.
- **Database**: RLS on every table through `public.is_owner()` (email in `allowed_users`). OAuth tokens (`gmail_accounts`) have no client policies at all; only the service-role key reads them.

Cron routes authenticate with `Authorization: Bearer $CRON_SECRET` (Vercel sends this).

No indexing: `X-Robots-Tag: noindex` on every response, `robots.txt` disallows all, and `<meta name="robots" content="noindex">`.

## Email safety

`email_drafts` has a check constraint: a draft can't be `approved`, `sending` or `sent` without `approved_at`. A restrictive RLS policy stops the browser from setting `sending`/`sent`; only the server send path (after explicit approval) can.
