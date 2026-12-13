import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { connect, getMessage, getThread, GmailNotConnected, listMessageIds, type GmailConn } from "./api";
import { LINKEDIN_ALERT_SENDERS, parseLinkedInAlert } from "./linkedin-alerts";
import { ingestFeedJobs } from "@/lib/sources/sync";
import { bodyParts, bodyText, header, parseAddresses, stripQuoted, type GmailMessage } from "./mime";
import { buildQuery, isHumanSender, matchThread, type MatchIndex, type ThreadMsg } from "./match";

const FIRST_SYNC_DAYS = 45;
const MAX_MESSAGES = 300;
const MAX_THREADS = 60;
const CONCURRENCY = 4;
const MAX_ALERT_EMAILS = 40;

export type GmailSyncStats = { scanned: number; threads: number; matched: number; new_messages: number; replies: number; skipped: number; errors: string[]; alert_emails?: number; alert_roles?: number; alert_new?: number };

type Parsed = ThreadMsg & {
  id: string;
  rfcId: string | null;
  sentAt: string;
  fromMe: boolean;
  unread: boolean;
  labels: string[];
  snippet: string;
  fullBody: string;
};

function parse(m: GmailMessage, me: Set<string>): Parsed {
  const from = parseAddresses(header(m, "From"))[0] ?? null;
  const full = bodyText(m);
  const labels = m.labelIds ?? [];
  const fromMe = !!from && (me.has(from.email) || labels.includes("SENT"));
  return {
    id: m.id,
    rfcId: header(m, "Message-ID") ?? header(m, "Message-Id"),
    from,
    to: parseAddresses(header(m, "To")),
    cc: parseAddresses(header(m, "Cc")),
    subject: header(m, "Subject") ?? "(no subject)",
    bulk: !!header(m, "List-Unsubscribe") || /bulk|list/i.test(header(m, "Precedence") ?? ""),
    body: stripQuoted(full),
    fullBody: full.slice(0, 50_000),
    sentAt: new Date(Number(m.internalDate ?? Date.now())).toISOString(),
    fromMe,
    unread: labels.includes("UNREAD") && !fromMe,
    labels,
    snippet: (m.snippet ?? "").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").slice(0, 300),
  };
}

async function loadIndex(db: SupabaseClient, me: string): Promise<MatchIndex> {
  const [appsRes, contactsRes] = await Promise.all([
    db
      .from("applications")
      .select("id, company_name, company_norm, stage, contact:contacts!applications_contact_id_fkey(email), intro:contacts!applications_intro_contact_id_fkey(email)")
      .not("stage", "in", "(rejected,withdrawn)")
      .order("updated_at", { ascending: false })
      .limit(300),
    db.from("contacts").select("id, full_name, email, company_norm").not("email", "is", null).limit(5000),
  ]);
  if (appsRes.error) throw new Error(appsRes.error.message);
  type Row = { id: string; company_name: string; company_norm: string | null; contact: { email: string | null } | null; intro: { email: string | null } | null };
  const apps = ((appsRes.data ?? []) as unknown as Row[]).map((a) => ({
    id: a.id,
    company_name: a.company_name,
    company_norm: a.company_norm,
    contact_emails: [a.contact?.email, a.intro?.email].filter((e): e is string => !!e).map((e) => e.toLowerCase()),
  }));
  const contacts = new Map<string, { id: string; name: string; company_norm: string | null }>();
  for (const c of contactsRes.data ?? []) if (c.email) contacts.set(c.email.toLowerCase(), { id: c.id, name: c.full_name, company_norm: c.company_norm });
  return { apps, contacts, me: [me] };
}

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

/**
 * Pulls job-related threads from Gmail. Only threads that match a pipeline company, a contact or an
 * applicant-tracking system about a pipeline company are stored; the rest of the mailbox is never saved.
 */
export async function runGmailSync(db: SupabaseClient, trigger: "cron" | "manual"): Promise<GmailSyncStats> {
  const stats: GmailSyncStats = { scanned: 0, threads: 0, matched: 0, new_messages: 0, replies: 0, skipped: 0, errors: [] };
  const { data: run } = await db.from("job_runs").insert({ kind: "gmail_sync", trigger }).select("id").single();
  try {
    let conn: GmailConn;
    try {
      conn = await connect(db);
    } catch (e) {
      if (e instanceof GmailNotConnected) {
        await db.from("job_runs").update({ status: "ok", finished_at: new Date().toISOString(), stats: { ...stats, skipped_reason: "not connected" } }).eq("id", run?.id);
        return stats;
      }
      throw e;
    }
    const me = new Set([conn.email.toLowerCase()]);
    const idx = await loadIndex(db, conn.email);

    const { data: settings } = await db.from("settings").select("gmail_last_synced_at").eq("id", 1).single();
    const last = settings?.gmail_last_synced_at ? new Date(settings.gmail_last_synced_at).getTime() - 2 * 864e5 : Date.now() - FIRST_SYNC_DAYS * 864e5;
    const startedAt = new Date().toISOString();

    const ids = await listMessageIds(conn, buildQuery(idx, Math.floor(last / 1000)), MAX_MESSAGES);
    stats.scanned = ids.length;

    // Threads with at least one message not stored yet.
    const known = new Set<string>();
    for (let i = 0; i < ids.length; i += 150) {
      const { data } = await db.from("email_messages").select("gmail_message_id").in("gmail_message_id", ids.slice(i, i + 150).map((m) => m.id));
      for (const r of data ?? []) known.add(r.gmail_message_id);
    }
    const threadIds = [...new Set(ids.filter((m) => !known.has(m.id)).map((m) => m.threadId))].slice(0, MAX_THREADS);
    stats.threads = threadIds.length;

    await pool(threadIds, CONCURRENCY, async (tid) => {
      try {
        const t = await getThread(conn, tid);
        const msgs = t.messages.map((m) => parse(m, me)).sort((a, b) => a.sentAt.localeCompare(b.sentAt));
        if (!msgs.length) return;

        const { data: existing } = await db.from("email_threads").select("id, application_id, contact_id, match_reason").eq("gmail_thread_id", tid).maybeSingle();
        const match = existing
          ? { applicationId: existing.application_id, contactId: existing.contact_id, reason: existing.match_reason ?? "Known thread" }
          : matchThread(msgs, idx);
        if (!match) {
          stats.skipped++;
          return;
        }
        stats.matched++;

        const lastMsg = msgs[msgs.length - 1];
        const participants = [...new Set(msgs.flatMap((m) => [m.from, ...m.to, ...m.cc]).filter((a) => a && !me.has(a.email)).map((a) => a!.email))];
        const { data: threadRow, error: tErr } = await db
          .from("email_threads")
          .upsert(
            {
              gmail_thread_id: tid,
              application_id: match.applicationId,
              contact_id: match.contactId,
              subject: msgs[0].subject,
              snippet: lastMsg.snippet,
              participants,
              last_message_at: lastMsg.sentAt,
              last_from_me: lastMsg.fromMe,
              match_reason: match.reason,
            },
            { onConflict: "gmail_thread_id" },
          )
          .select("id")
          .single();
        if (tErr || !threadRow) throw new Error(tErr?.message ?? "thread upsert failed");

        const { data: stored } = await db.from("email_messages").select("gmail_message_id").eq("thread_id", threadRow.id);
        const have = new Set((stored ?? []).map((r) => r.gmail_message_id));
        const fresh = msgs.filter((m) => !have.has(m.id));
        if (fresh.length) {
          const { error } = await db.from("email_messages").upsert(
            fresh.map((m) => ({
              gmail_message_id: m.id,
              thread_id: threadRow.id,
              from_email: m.from?.email ?? null,
              from_name: m.from?.name ?? null,
              to_emails: m.to.map((a) => a.email),
              cc_emails: m.cc.map((a) => a.email),
              subject: m.subject,
              snippet: m.snippet,
              body_text: m.fullBody,
              sent_at: m.sentAt,
              from_me: m.fromMe,
              unread: m.unread,
              rfc_message_id: m.rfcId,
              labels: m.labels,
            })),
            { onConflict: "gmail_message_id", ignoreDuplicates: true },
          );
          if (error) throw new Error(error.message);
          stats.new_messages += fresh.length;
        }

        // Thread unread = any stored inbound message still unread (opening it in Role Hub marks it read here).
        const { count: unreadCount } = await db.from("email_messages").select("id", { count: "exact", head: true }).eq("thread_id", threadRow.id).eq("unread", true);
        // The reply toast is for people writing back; automated mail (ATS confirmations) is unread but not announced.
        const newHuman = fresh.some((m) => m.unread && isHumanSender(m.from));
        const newAutomatedOnly = !newHuman && fresh.some((m) => m.unread);
        await db
          .from("email_threads")
          .update({
            unread: (unreadCount ?? 0) > 0,
            ...(newHuman ? { notified_at: null } : newAutomatedOnly && !existing ? { notified_at: new Date().toISOString() } : {}),
          })
          .eq("id", threadRow.id);

        if (match.applicationId && fresh.length) await applyToApplication(db, match.applicationId, fresh, stats);
      } catch (e) {
        stats.errors.push(`${tid}: ${(e as Error).message}`.slice(0, 300));
      }
    });

    try {
      await syncLinkedInAlerts(db, conn, last, stats);
    } catch (e) {
      stats.errors.push(`LinkedIn job alerts: ${(e as Error).message}`.slice(0, 300));
    }

    await db.from("settings").update({ gmail_last_synced_at: startedAt }).eq("id", 1);
    await db.from("job_runs").update({ status: stats.errors.length ? "partial" : "ok", finished_at: new Date().toISOString(), stats }).eq("id", run?.id);
    return stats;
  } catch (e) {
    await db.from("job_runs").update({ status: "error", finished_at: new Date().toISOString(), error: (e as Error).message, stats }).eq("id", run?.id);
    throw e;
  }
}

/** LinkedIn job-alert emails in your inbox become roles under the "LinkedIn job alerts" feed (scored like any other). */
async function syncLinkedInAlerts(db: SupabaseClient, conn: GmailConn, sinceMs: number, stats: GmailSyncStats) {
  const { data: feed } = await db.from("feeds").select("id, active").eq("kind", "email_alert").eq("url", "gmail:linkedin-job-alerts").maybeSingle();
  if (!feed?.active) return;
  const q = `from:(${LINKEDIN_ALERT_SENDERS.join(" OR ")}) after:${Math.floor(sinceMs / 1000)}`;
  const ids = await listMessageIds(conn, q, MAX_ALERT_EMAILS);
  stats.alert_emails = ids.length;
  stats.alert_roles = 0;
  stats.alert_new = 0;
  const raw = [];
  for (const { id } of ids) {
    const m = await getMessage(conn, id);
    raw.push(...parseLinkedInAlert(bodyParts(m), new Date(Number(m.internalDate ?? Date.now())).toISOString()));
  }
  // The same role often appears in several alerts: keep the earliest sighting.
  const unique = [...new Map(raw.sort((a, b) => (a.posted_at ?? "").localeCompare(b.posted_at ?? "")).reverse().map((j) => [j.source_job_id, j])).values()];
  const r = await ingestFeedJobs(db, feed.id, unique);
  stats.alert_roles = unique.length;
  stats.alert_new = r.inserted;
}

/** New messages move the application's contact clock; a human reply to an applied role moves it to Replied. */
async function applyToApplication(db: SupabaseClient, applicationId: string, fresh: Parsed[], stats: GmailSyncStats) {
  const { data: app } = await db.from("applications").select("stage, last_contact_at, last_reply_at").eq("id", applicationId).single();
  if (!app) return;
  const out = fresh.filter((m) => m.fromMe);
  const replies = fresh.filter((m) => !m.fromMe && isHumanSender(m.from));
  const maxAt = (ms: Parsed[], cur: string | null) => ms.reduce((acc, m) => (!acc || m.sentAt > acc ? m.sentAt : acc), cur);
  const patch: Record<string, unknown> = {};
  const lastContact = maxAt(out, app.last_contact_at);
  const lastReply = maxAt(replies, app.last_reply_at);
  if (lastContact !== app.last_contact_at) patch.last_contact_at = lastContact;
  if (lastReply !== app.last_reply_at) patch.last_reply_at = lastReply;
  if (replies.length && app.stage === "applied") patch.stage = "replied";
  if (Object.keys(patch).length) await db.from("applications").update(patch).eq("id", applicationId);
  stats.replies += replies.length;

  const events = [
    ...replies.map((m) => ({ application_id: applicationId, kind: "email_received", body: `${m.from?.name ?? m.from?.email}: ${m.subject}`, occurred_at: m.sentAt, meta: { gmail_message_id: m.id } })),
    ...out.map((m) => ({ application_id: applicationId, kind: "email_sent", body: `To ${m.to.map((a) => a.email).join(", ")}: ${m.subject}`, occurred_at: m.sentAt, meta: { gmail_message_id: m.id, outside_role_hub: true } })),
  ];
  if (events.length) await db.from("application_events").insert(events);
}

/** Sync if the last one is older than `minutes` (Inbox visits and the reply toast call this). */
export async function syncIfStale(db: SupabaseClient, minutes = 5) {
  const { data } = await db.from("settings").select("gmail_last_synced_at").eq("id", 1).single();
  const last = data?.gmail_last_synced_at ? new Date(data.gmail_last_synced_at).getTime() : 0;
  if (Date.now() - last < minutes * 60_000) return null;
  const { count } = await db.from("gmail_accounts").select("email", { count: "exact", head: true });
  if (!count) return null;
  // Skip if another sync started in the last few minutes and is still running.
  const { count: running } = await db
    .from("job_runs")
    .select("id", { count: "exact", head: true })
    .eq("kind", "gmail_sync")
    .eq("status", "running")
    .gt("started_at", new Date(Date.now() - 3 * 60_000).toISOString());
  if (running) return null;
  return runGmailSync(db, "manual");
}
