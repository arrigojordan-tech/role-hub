import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export type GmailStatus = { connected: boolean; email: string | null; lastError: string | null; lastSyncedAt: string | null; configured: boolean };

/** Connection state. gmail_accounts is service-role only; only non-secret fields leave this function. */
export async function getGmailStatus(): Promise<GmailStatus> {
  const admin = createAdminClient();
  const [acc, s] = await Promise.all([
    admin.from("gmail_accounts").select("email, last_error").limit(1).maybeSingle(),
    admin.from("settings").select("gmail_last_synced_at").eq("id", 1).maybeSingle(),
  ]);
  return {
    connected: !!acc.data,
    email: acc.data?.email ?? null,
    lastError: acc.data?.last_error ?? null,
    lastSyncedAt: s.data?.gmail_last_synced_at ?? null,
    configured: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.TOKEN_ENCRYPTION_KEY),
  };
}

export type ThreadRow = {
  id: string;
  subject: string | null;
  snippet: string | null;
  participants: string[];
  last_message_at: string | null;
  last_from_me: boolean;
  unread: boolean;
  match_reason: string | null;
  application_id: string | null;
  application: { id: string; company_name: string; role_title: string; stage: string } | null;
};

const THREAD_COLS = "id, subject, snippet, participants, last_message_at, last_from_me, unread, match_reason, application_id, application:applications(id, company_name, role_title, stage)";

export async function getInbox(filter: "all" | "unread" | "unlinked") {
  const supabase = await createClient();
  let q = supabase.from("email_threads").select(THREAD_COLS).order("last_message_at", { ascending: false, nullsFirst: false }).limit(150);
  if (filter === "unread") q = q.eq("unread", true).eq("last_from_me", false);
  if (filter === "unlinked") q = q.is("application_id", null);
  const [rows, unread, unlinked, all] = await Promise.all([
    q,
    supabase.from("email_threads").select("id", { count: "exact", head: true }).eq("unread", true).eq("last_from_me", false),
    supabase.from("email_threads").select("id", { count: "exact", head: true }).is("application_id", null),
    supabase.from("email_threads").select("id", { count: "exact", head: true }),
  ]);
  if (rows.error) throw new Error(rows.error.message);
  return { threads: (rows.data ?? []) as unknown as ThreadRow[], counts: { all: all.count ?? 0, unread: unread.count ?? 0, unlinked: unlinked.count ?? 0 } };
}

export type MessageRow = { id: string; from_email: string | null; from_name: string | null; to_emails: string[]; cc_emails: string[]; subject: string | null; body_text: string | null; snippet: string | null; sent_at: string; from_me: boolean; unread: boolean };

export async function getThreadDetail(id: string) {
  const supabase = await createClient();
  const [t, m] = await Promise.all([
    supabase.from("email_threads").select(THREAD_COLS).eq("id", id).maybeSingle(),
    supabase.from("email_messages").select("id, from_email, from_name, to_emails, cc_emails, subject, body_text, snippet, sent_at, from_me, unread").eq("thread_id", id).order("sent_at"),
  ]);
  if (!t.data) return null;
  return { thread: t.data as unknown as ThreadRow, messages: (m.data ?? []) as MessageRow[] };
}

export type DraftRow = {
  id: string;
  kind: string;
  application_id: string | null;
  thread_id: string | null;
  contact_id: string | null;
  to_email: string;
  cc_emails: string[];
  subject: string;
  body: string;
  ai_generated: boolean;
  status: string;
  approved_at: string | null;
  sent_at: string | null;
  error: string | null;
  instructions: string | null;
  updated_at: string;
  application: { id: string; company_name: string; role_title: string } | null;
};
const DRAFT_COLS = "id, kind, application_id, thread_id, contact_id, to_email, cc_emails, subject, body, ai_generated, status, approved_at, sent_at, error, instructions, updated_at, application:applications(id, company_name, role_title)";

export async function getDrafts() {
  const supabase = await createClient();
  const [open, sent] = await Promise.all([
    supabase.from("email_drafts").select(DRAFT_COLS).in("status", ["draft", "approved", "failed", "sending"]).order("updated_at", { ascending: false }).limit(50),
    supabase.from("email_drafts").select(DRAFT_COLS).eq("status", "sent").order("sent_at", { ascending: false }).limit(20),
  ]);
  return { open: (open.data ?? []) as unknown as DraftRow[], sent: (sent.data ?? []) as unknown as DraftRow[] };
}

export async function getDraft(id: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("email_drafts").select(DRAFT_COLS).eq("id", id).maybeSingle();
  return (data as unknown as DraftRow) ?? null;
}

/** For the compose form: applications with their contact, and contacts with an email. */
export async function getComposeOptions() {
  const supabase = await createClient();
  const [apps, contacts] = await Promise.all([
    supabase
      .from("applications")
      .select("id, company_name, role_title, stage, contact:contacts!applications_contact_id_fkey(id, full_name, email), intro:contacts!applications_intro_contact_id_fkey(id, full_name, email)")
      .not("stage", "in", "(rejected,withdrawn)")
      .order("updated_at", { ascending: false })
      .limit(300),
    supabase.from("contacts").select("id, full_name, email, company, position").not("email", "is", null).order("full_name").limit(3000),
  ]);
  type C = { id: string; full_name: string; email: string | null };
  return {
    apps: (apps.data ?? []) as unknown as { id: string; company_name: string; role_title: string; stage: string; contact: C | null; intro: C | null }[],
    contacts: (contacts.data ?? []) as { id: string; full_name: string; email: string; company: string | null; position: string | null }[],
  };
}

export type FollowUp = {
  id: string;
  company_name: string;
  role_title: string;
  stage: string;
  last_contact_at: string;
  due_on: string;
  contact: { id: string; full_name: string; email: string | null } | null;
  thread: { id: string; subject: string | null; participants: string[] } | null;
};

export async function getFollowUps() {
  const supabase = await createClient();
  const cols = "id, company_name, role_title, stage, last_contact_at, due_on, contact_id";
  const [due, upcoming] = await Promise.all([
    supabase.from("follow_ups_due").select(cols).order("due_on"),
    supabase.from("follow_ups_upcoming").select(cols).order("due_on"),
  ]);
  if (due.error) throw new Error(due.error.message);
  const rows = [...(due.data ?? []), ...(upcoming.data ?? [])];
  const appIds = rows.map((r) => r.id);
  const contactIds = rows.map((r) => r.contact_id).filter(Boolean) as string[];
  const [threads, contacts] = await Promise.all([
    appIds.length
      ? supabase.from("email_threads").select("id, subject, participants, application_id, last_message_at").in("application_id", appIds).order("last_message_at", { ascending: false })
      : Promise.resolve({ data: [] as { id: string; subject: string | null; participants: string[]; application_id: string; last_message_at: string | null }[] }),
    contactIds.length ? supabase.from("contacts").select("id, full_name, email").in("id", contactIds) : Promise.resolve({ data: [] as { id: string; full_name: string; email: string | null }[] }),
  ]);
  const latestThread = new Map<string, { id: string; subject: string | null; participants: string[] }>();
  for (const t of threads.data ?? []) if (!latestThread.has(t.application_id)) latestThread.set(t.application_id, t);
  const contactById = new Map((contacts.data ?? []).map((c) => [c.id, c]));
  const shape = (r: (typeof rows)[number]): FollowUp => ({
    id: r.id,
    company_name: r.company_name,
    role_title: r.role_title,
    stage: r.stage,
    last_contact_at: r.last_contact_at,
    due_on: r.due_on,
    contact: r.contact_id ? contactById.get(r.contact_id) ?? null : null,
    thread: latestThread.get(r.id) ?? null,
  });
  return { due: (due.data ?? []).map(shape), upcoming: (upcoming.data ?? []).map(shape) };
}
