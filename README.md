# Role Hub

Private, single-user job-search workspace: finds roles that fit the resume, scores them, and tracks them through to offer.

Next.js 16 (App Router) · Supabase (Postgres + Google auth) · Vercel cron · Claude API · Gmail API.

## Status

| Step | Scope | State |
| --- | --- | --- |
| 1 | Auth, schema, layout, sidebar, Settings | done |
| 2 | Sources + Discover | next |
| 3 | Scoring | |
| 4 | To apply + Pipeline | |
| 5 | Gmail: Inbox, Send, Follow-ups | |
| 6 | Contacts | |
| 7 | Tailor | |
| 8 | Autopilot | |

## Setup

1. **Supabase project.** In the SQL editor run, in order:
   - `supabase/migrations/20261210000001_init.sql`
   - `supabase/seed.sql`
   - `insert into public.allowed_users (email) values ('<your google email, lowercase>');`
2. **Google sign-in.** Authentication → Providers → Google: add a Google OAuth client ID/secret.
   Authentication → URL configuration: set Site URL to the Vercel URL and add
   `https://<your-domain>/auth/callback` (and `http://localhost:3000/auth/callback`) to Redirect URLs.
3. **Invite-only at the auth layer.** Authentication → Hooks → *Before User Created* →
   Postgres function `public.hook_restrict_signup`. Anyone not in `allowed_users` is refused before an account is created.
4. **Env vars.** Copy `.env.example` to `.env.local` for development and set the same in Vercel
   (Project → Settings → Environment Variables). `ALLOWED_EMAILS` must match `allowed_users`.
5. `npm install && npm run dev`

## Access control, three layers

- **Proxy** (`src/proxy.ts`): every route except `/login`, `/auth/*` and `/api/cron/*` needs a session whose email is in `ALLOWED_EMAILS`.
- **App** (`requireOwner()` in `src/lib/auth.ts`): re-checked in every page, Server Action and Route Handler.
- **Database**: RLS on every table through `public.is_owner()` (email in `allowed_users`). OAuth tokens (`gmail_accounts`) have no client policies at all; only the service-role key reads them.

Cron routes authenticate with `Authorization: Bearer $CRON_SECRET` (Vercel sends this).

No indexing: `X-Robots-Tag: noindex` on every response, `robots.txt` disallows all, and `<meta name="robots" content="noindex">`.

## Email safety

`email_drafts` has a check constraint: a draft can't be `approved`, `sending` or `sent` without `approved_at`. A restrictive RLS policy stops the browser from setting `sending`/`sent`; only the server send path (after explicit approval) can.
