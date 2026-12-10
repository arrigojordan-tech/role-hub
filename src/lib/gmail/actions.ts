"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { RefusalError } from "@/lib/ai/claude";
import { revoke } from "./api";
import { runGmailSync, type GmailSyncStats } from "./sync";
import { sendApprovedDraft } from "./send";
import { generateDraft, type DraftContext, type DraftKind } from "./draft";
import { DRAFT_KINDS } from "@/lib/labels";
import { parseAddresses, replySubject } from "./mime";
import { contentHash } from "./hash";

const refresh = () => revalidatePath("/", "layout");

// ---------------------------------------------------------------- Connection

export async function syncGmailNow(): Promise<GmailSyncStats> {
  await requireOwner();
  const stats = await runGmailSync(createAdminClient(), "manual");
  refresh();
  return stats;
}

export async function disconnectGmail() {
  await requireOwner();
  await revoke(createAdminClient());
  refresh();
}

// ---------------------------------------------------------------- Inbox

export async function markThreadRead(threadId: string) {
  await requireOwner();
  const supabase = await createClient();
  await supabase.from("email_messages").update({ unread: false }).eq("thread_id", threadId).eq("unread", true);
  await supabase.from("email_threads").update({ unread: false, notified_at: new Date().toISOString() }).eq("id", threadId);
  refresh();
}

export async function linkThread(threadId: string, applicationId: string | null) {
  await requireOwner();
  const supabase = await createClient();
  const { error } = await supabase.from("email_threads").update({ application_id: applicationId, match_reason: applicationId ? "Linked by you" : "Unlinked by you" }).eq("id", threadId);
  if (error) throw new Error(error.message);
  refresh();
}

// ---------------------------------------------------------------- Drafts

type AppForDraft = DraftContext["application"] & { id: string };

async function loadApp(supabase: Awaited<ReturnType<typeof createClient>>, id: string | null): Promise<AppForDraft | null> {
  if (!id) return null;
  const { data } = await supabase.from("applications").select("id, company_name, role_title, stage, url, research, applied_at").eq("id", id).maybeSingle();
  return (data as AppForDraft) ?? null;
}

async function loadThread(supabase: Awaited<ReturnType<typeof createClient>>, threadId: string | null) {
  if (!threadId) return null;
  const { data: t } = await supabase.from("email_threads").select("id, subject, application_id, contact_id, participants").eq("id", threadId).maybeSingle();
  if (!t) return null;
  const { data: msgs } = await supabase
    .from("email_messages")
    .select("from_email, from_name, from_me, sent_at, body_text, snippet, rfc_message_id, to_emails")
    .eq("thread_id", threadId)
    .order("sent_at");
  return { ...t, messages: msgs ?? [] };
}

const NewDraft = z.object({
  kind: z.enum(DRAFT_KINDS.map(([k]) => k) as [DraftKind, ...DraftKind[]]),
  application_id: z.uuid().nullable(),
  thread_id: z.uuid().nullable(),
  contact_id: z.uuid().nullable(),
  to_email: z.string().trim().max(320),
  instructions: z.string().trim().max(1000).nullable(),
  mode: z.enum(["ai", "blank"]),
});

const opt = (v: FormDataEntryValue | null) => (typeof v === "string" && v.trim() ? v.trim() : null);

export type DraftState = { error?: string };

/** Creates a draft (AI-written or blank) and opens it. Nothing is sent. */
export async function createDraft(_: DraftState, fd: FormData): Promise<DraftState> {
  await requireOwner();
  const parsed = NewDraft.safeParse({
    kind: fd.get("kind") ?? "outreach",
    application_id: opt(fd.get("application_id")),
    thread_id: opt(fd.get("thread_id")),
    contact_id: opt(fd.get("contact_id")),
    to_email: String(fd.get("to_email") ?? ""),
    instructions: opt(fd.get("instructions")),
    mode: fd.get("mode") === "blank" ? "blank" : "ai",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form" };
  const v = parsed.data;
  const supabase = await createClient();

  let contact: { id: string; full_name: string; email: string | null; position: string | null } | null = null;
  if (v.contact_id) contact = (await supabase.from("contacts").select("id, full_name, email, position").eq("id", v.contact_id).maybeSingle()).data;
  const to = parseAddresses(v.to_email || contact?.email || "")[0];
  if (!to) return { error: "Add a recipient email address." };

  const app = await loadApp(supabase, v.application_id);
  const thread = await loadThread(supabase, v.thread_id);
  const lastInbound = thread?.messages.filter((m) => !m.from_me).at(-1) ?? null;
  const allRfc = thread?.messages.map((m) => m.rfc_message_id).filter(Boolean) as string[] | undefined;

  let subject = thread ? replySubject(thread.subject) : app ? `${app.role_title} at ${app.company_name}` : "";
  let body = "";
  let id: string;
  try {
    if (v.mode === "ai") {
      const d = await generateDraft(supabase, {
        kind: v.kind,
        instructions: v.instructions,
        to: { name: contact?.full_name ?? to.name, email: to.email, position: contact?.position },
        application: app,
        thread: thread
          ? { subject: thread.subject, messages: thread.messages.map((m) => ({ from: m.from_name ?? m.from_email ?? "", from_me: m.from_me, sent_at: m.sent_at, body: m.body_text ?? m.snippet ?? "" })) }
          : null,
      });
      subject = d.subject;
      body = d.body;
    }
    const { data, error } = await supabase
      .from("email_drafts")
      .insert({
        kind: v.kind,
        application_id: v.application_id ?? thread?.application_id ?? null,
        thread_id: thread?.id ?? null,
        contact_id: contact?.id ?? thread?.contact_id ?? null,
        to_email: to.email,
        subject: subject || "(no subject)",
        body,
        ai_generated: v.mode === "ai",
        instructions: v.instructions,
        in_reply_to: lastInbound?.rfc_message_id ?? thread?.messages.at(-1)?.rfc_message_id ?? null,
        references_header: allRfc?.length ? allRfc.slice(-10).join(" ") : null,
      })
      .select("id")
      .single();
    if (error) return { error: error.message };
    id = data.id;
  } catch (e) {
    return { error: e instanceof RefusalError ? "Claude declined to write this one." : (e as Error).message };
  }
  refresh();
  redirect(`/send?draft=${id}`);
}

const Edit = z.object({
  to_email: z.string().trim().min(3).max(320),
  cc: z.string().trim().max(1000),
  subject: z.string().trim().min(1, "Subject is required").max(300),
  body: z.string().trim().min(1, "Body is empty").max(20000),
});

export type SaveResult = { error?: string; review?: { to_email: string; cc_emails: string[]; subject: string; body: string; hash: string } };

/** Saves edits (which cancels any earlier approval) and returns the exact saved content for review. */
export async function saveDraft(id: string, fd: FormData): Promise<SaveResult> {
  await requireOwner();
  const parsed = Edit.safeParse({ to_email: fd.get("to_email") ?? "", cc: fd.get("cc") ?? "", subject: fd.get("subject") ?? "", body: fd.get("body") ?? "" });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the draft" };
  const to = parseAddresses(parsed.data.to_email);
  if (to.length !== 1) return { error: "Send to one recipient (add others in Cc)." };
  const cc = parseAddresses(parsed.data.cc).map((a) => a.email);
  if (parsed.data.cc && !cc.length) return { error: "Cc has no valid email address." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("email_drafts")
    .update({ to_email: to[0].email, cc_emails: cc, subject: parsed.data.subject, body: parsed.data.body })
    .eq("id", id)
    .in("status", ["draft", "approved", "failed"])
    .select("to_email, cc_emails, subject, body")
    .maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: "This draft can no longer be edited." };
  // No revalidation here: the editor keeps the review panel open; "Save draft" refreshes the page itself.
  return { review: { ...data, hash: contentHash(data) } };
}

/**
 * The only path to sending: the user approves the exact content they reviewed (matched by hash),
 * then the server sends it. Autopilot and every other code path never call this.
 */
export async function approveAndSend(id: string, reviewedHash: string): Promise<{ error?: string }> {
  await requireOwner();
  const supabase = await createClient();
  const { data: d } = await supabase.from("email_drafts").select("status, to_email, cc_emails, subject, body").eq("id", id).maybeSingle();
  if (!d) return { error: "Draft not found" };
  if (!["draft", "failed", "approved"].includes(d.status)) return { error: `This draft is ${d.status}.` };
  if ((contentHash(d)) !== reviewedHash) return { error: "The draft changed after you reviewed it. Review it again." };
  const { error } = await supabase.from("email_drafts").update({ status: "approved", approved_at: new Date().toISOString(), error: null }).eq("id", id);
  if (error) return { error: error.message };
  try {
    await sendApprovedDraft(createAdminClient(), id);
  } catch (e) {
    refresh();
    return { error: (e as Error).message };
  }
  refresh();
  return {};
}

export async function discardDraft(id: string) {
  await requireOwner();
  const supabase = await createClient();
  await supabase.from("email_drafts").update({ status: "discarded" }).eq("id", id).in("status", ["draft", "approved", "failed"]);
  refresh();
  redirect("/send");
}

/** Re-writes the draft with Claude, optionally with new instructions. Clears approval (content changes). */
export async function regenerateDraft(id: string, instructions: string): Promise<{ error?: string }> {
  await requireOwner();
  const supabase = await createClient();
  const { data: d } = await supabase.from("email_drafts").select("kind, application_id, thread_id, contact_id, to_email, status").eq("id", id).maybeSingle();
  if (!d || !["draft", "approved", "failed"].includes(d.status)) return { error: "This draft can no longer be edited." };
  const app = await loadApp(supabase, d.application_id);
  const thread = await loadThread(supabase, d.thread_id);
  const contact = d.contact_id ? (await supabase.from("contacts").select("full_name, position").eq("id", d.contact_id).maybeSingle()).data : null;
  try {
    const g = await generateDraft(supabase, {
      kind: d.kind as DraftKind,
      instructions: instructions.trim() || null,
      to: { name: contact?.full_name ?? null, email: d.to_email, position: contact?.position },
      application: app,
      thread: thread ? { subject: thread.subject, messages: thread.messages.map((m) => ({ from: m.from_name ?? m.from_email ?? "", from_me: m.from_me, sent_at: m.sent_at, body: m.body_text ?? m.snippet ?? "" })) } : null,
    });
    const { error } = await supabase.from("email_drafts").update({ subject: g.subject, body: g.body, ai_generated: true, instructions: instructions.trim() || null }).eq("id", id);
    if (error) return { error: error.message };
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/send");
  return {};
}

// ---------------------------------------------------------------- Follow-ups

export async function snoozeFollowUp(applicationId: string, days: number) {
  await requireOwner();
  const until = new Date(Date.now() + Math.max(1, Math.min(60, days)) * 864e5).toISOString().slice(0, 10);
  const supabase = await createClient();
  const { error } = await supabase.from("applications").update({ follow_up_snoozed_until: until }).eq("id", applicationId);
  if (error) throw new Error(error.message);
  refresh();
}

/** Marks that they did reply (e.g. by phone): stops the follow-up. */
export async function markReplied(applicationId: string) {
  await requireOwner();
  const supabase = await createClient();
  const { data: app } = await supabase.from("applications").select("stage").eq("id", applicationId).single();
  const { error } = await supabase
    .from("applications")
    .update({ last_reply_at: new Date().toISOString(), ...(app?.stage === "applied" ? { stage: "replied" } : {}) })
    .eq("id", applicationId);
  if (error) throw new Error(error.message);
  refresh();
}
