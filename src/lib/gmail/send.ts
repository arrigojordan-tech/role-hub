import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { connect, getMessage, sendRaw } from "./api";
import { buildRaw, header, parseAddresses } from "./mime";

/**
 * Sends one draft that the user approved. The draft is claimed atomically (approved → sending), so it is
 * sent at most once and only with approval; any edit after approval has already reset it to 'draft' (DB trigger).
 * Service role only.
 */
export async function sendApprovedDraft(admin: SupabaseClient, draftId: string) {
  const { data: draft, error } = await admin
    .from("email_drafts")
    .update({ status: "sending" })
    .eq("id", draftId)
    .eq("status", "approved")
    .not("approved_at", "is", null)
    .select("id, kind, application_id, thread_id, contact_id, to_email, cc_emails, subject, body, in_reply_to, references_header")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!draft) throw new Error("This draft is not approved, or was already sent.");

  let sentId: string | null = null;
  try {
    const conn = await connect(admin);
    const { data: profile } = await admin.from("profile").select("full_name").eq("id", 1).single();
    let gmailThreadId: string | null = null;
    if (draft.thread_id) {
      const { data: t } = await admin.from("email_threads").select("gmail_thread_id").eq("id", draft.thread_id).single();
      gmailThreadId = t?.gmail_thread_id ?? null;
    }
    const raw = buildRaw({
      from: { name: profile?.full_name ?? null, email: conn.email },
      to: parseAddresses(draft.to_email),
      cc: (draft.cc_emails ?? []).flatMap((e: string) => parseAddresses(e)),
      subject: draft.subject,
      body: draft.body,
      inReplyTo: draft.in_reply_to,
      references: draft.references_header,
    });
    const sent = await sendRaw(conn, raw, gmailThreadId);
    sentId = sent.id;
    const now = new Date().toISOString();

    // Record it like a synced message, so the thread shows it at once and the next sync skips it.
    let rfcId: string | null = null;
    try {
      rfcId = header(await getMessage(conn, sent.id), "Message-ID");
    } catch {}
    const { data: thread } = await admin
      .from("email_threads")
      .upsert(
        {
          gmail_thread_id: sent.threadId,
          application_id: draft.application_id,
          contact_id: draft.contact_id,
          subject: draft.subject,
          snippet: draft.body.slice(0, 200),
          participants: [draft.to_email.toLowerCase(), ...(draft.cc_emails ?? [])],
          last_message_at: now,
          last_from_me: true,
          match_reason: "Sent from Role Hub",
        },
        { onConflict: "gmail_thread_id" },
      )
      .select("id")
      .single();
    if (thread) {
      await admin.from("email_messages").upsert(
        {
          gmail_message_id: sent.id,
          thread_id: thread.id,
          from_email: conn.email,
          from_name: profile?.full_name ?? null,
          to_emails: [draft.to_email.toLowerCase()],
          cc_emails: draft.cc_emails ?? [],
          subject: draft.subject,
          snippet: draft.body.slice(0, 200),
          body_text: draft.body,
          sent_at: now,
          from_me: true,
          unread: false,
          rfc_message_id: rfcId,
          labels: sent.labelIds ?? ["SENT"],
        },
        { onConflict: "gmail_message_id", ignoreDuplicates: true },
      );
    }
    // Edits are locked once sending, so thread_id is set in the same update that marks it sent.
    await admin
      .from("email_drafts")
      .update({ status: "sent", sent_at: now, gmail_message_id: sent.id, error: null, ...(thread && !draft.thread_id ? { thread_id: thread.id } : {}) })
      .eq("id", draft.id);
    if (draft.application_id) {
      await admin.from("applications").update({ last_contact_at: now }).eq("id", draft.application_id);
      await admin.from("application_events").insert({
        application_id: draft.application_id,
        kind: "email_sent",
        body: `To ${draft.to_email}: ${draft.subject}`,
        meta: { draft_id: draft.id, kind: draft.kind, gmail_message_id: sent.id },
      });
    }
    return { gmailMessageId: sent.id };
  } catch (e) {
    const msg = (e as Error).message.slice(0, 500);
    // Once Gmail accepted it, it is sent: never mark it failed (a retry would send it twice).
    if (sentId) {
      await admin.from("email_drafts").update({ status: "sent", sent_at: new Date().toISOString(), gmail_message_id: sentId, error: `Sent; recording it failed: ${msg}` }).eq("id", draft.id);
      return { gmailMessageId: sentId };
    }
    await admin.from("email_drafts").update({ status: "failed", error: msg }).eq("id", draft.id);
    throw e;
  }
}
