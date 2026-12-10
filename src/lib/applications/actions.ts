"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { researchRole } from "@/lib/research/run";
import { STAGES } from "@/lib/labels";

const STAGE_KEYS = STAGES.map(([k]) => k) as [string, ...string[]];
export type ActionState = { ok?: boolean; error?: string; id?: string };

function refresh() {
  revalidatePath("/", "layout");
}

const nullable = (v: FormDataEntryValue | null) => {
  const s = typeof v === "string" ? v.trim() : "";
  return s === "" ? null : s;
};

// ---------------------------------------------------------------- Stage

export async function setStage(id: string, stage: string, extra: { channel?: string | null; rejection_reason?: string | null } = {}) {
  await requireOwner();
  if (!STAGE_KEYS.includes(stage)) throw new Error("Unknown stage");
  const supabase = await createClient();
  const patch: Record<string, unknown> = { stage };
  if (stage === "applied") {
    // Applying counts as contact: the follow-up clock starts now.
    patch.last_contact_at = new Date().toISOString();
    if (extra.channel) patch.channel = extra.channel;
  }
  if (stage === "rejected" && extra.rejection_reason !== undefined) patch.rejection_reason = extra.rejection_reason;
  const { error } = await supabase.from("applications").update(patch).eq("id", id);
  if (error) throw new Error(error.message);
  refresh();
}

/** Mark as applied: channel is "intro" when an intro contact is set, else what the user picked. */
export async function markApplied(id: string, channel: string) {
  await setStage(id, "applied", { channel });
}

export async function removeApplication(id: string) {
  await requireOwner();
  const supabase = await createClient();
  const { error } = await supabase.from("applications").delete().eq("id", id);
  if (error) throw new Error(error.message);
  refresh();
}

// ---------------------------------------------------------------- Create / edit

const AppForm = z.object({
  company_name: z.string().trim().min(1, "Company is required").max(200),
  role_title: z.string().trim().min(1, "Role is required").max(300),
  url: z.union([z.url({ protocol: /^https?$/ }), z.null()]),
  stage: z.enum(STAGE_KEYS),
  channel: z.enum(["direct", "referral", "intro", "cold_email", "recruiter_inbound", "linkedin", "other"]).nullable(),
  contact_id: z.uuid().nullable(),
  comp_text: z.string().max(200).nullable(),
  next_step: z.string().max(300).nullable(),
  next_step_at: z.iso.date().nullable(),
  interview_at: z.iso.datetime({ local: true }).nullable(),
  rejection_reason: z.string().max(500).nullable(),
  notes: z.string().max(20000).nullable(),
});

function readForm(fd: FormData) {
  return AppForm.safeParse({
    company_name: fd.get("company_name") ?? "",
    role_title: fd.get("role_title") ?? "",
    url: nullable(fd.get("url")),
    stage: fd.get("stage") ?? "saved",
    channel: nullable(fd.get("channel")),
    contact_id: nullable(fd.get("contact_id")),
    comp_text: nullable(fd.get("comp_text")),
    next_step: nullable(fd.get("next_step")),
    next_step_at: nullable(fd.get("next_step_at")),
    interview_at: nullable(fd.get("interview_at")),
    rejection_reason: nullable(fd.get("rejection_reason")),
    notes: nullable(fd.get("notes")),
  });
}

/** datetime-local has no zone: the browser sends its offset in a hidden field (minutes, as getTimezoneOffset). */
function toUtc(local: string | null, tzOffset: FormDataEntryValue | null) {
  if (!local) return null;
  const off = Number(tzOffset ?? 0) || 0;
  return new Date(new Date(`${local}Z`).getTime() + off * 60_000).toISOString();
}

export async function createApplication(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireOwner();
  const parsed = readForm(fd);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form" };
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("applications")
    .insert({
      ...v,
      interview_at: toUtc(v.interview_at, fd.get("tz")),
      origin: "manual",
      applied_at: v.stage !== "saved" ? new Date().toISOString() : null,
      last_contact_at: v.stage !== "saved" ? new Date().toISOString() : null,
    })
    .select("id")
    .single();
  if (error) return { error: error.message };
  refresh();
  return { ok: true, id: data.id };
}

export async function updateApplication(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  await requireOwner();
  const parsed = readForm(fd);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form" };
  const v = parsed.data;
  const supabase = await createClient();
  const { data: before } = await supabase.from("applications").select("stage, last_contact_at").eq("id", id).single();
  const patch: Record<string, unknown> = { ...v, interview_at: toUtc(v.interview_at, fd.get("tz")) };
  if (before && before.stage === "saved" && v.stage !== "saved" && !before.last_contact_at) patch.last_contact_at = new Date().toISOString();
  const { error } = await supabase.from("applications").update(patch).eq("id", id);
  if (error) return { error: error.message };
  refresh();
  return { ok: true, id };
}

export async function addNote(id: string, body: string) {
  await requireOwner();
  const text = body.trim();
  if (!text) return;
  const supabase = await createClient();
  const { error } = await supabase.from("application_events").insert({ application_id: id, kind: "note", body: text.slice(0, 5000) });
  if (error) throw new Error(error.message);
  refresh();
}

/** Logs an outbound touch made outside the app (call, DM): restarts the follow-up clock. */
export async function logContact(id: string, body: string) {
  await requireOwner();
  const supabase = await createClient();
  const now = new Date().toISOString();
  const [a, b] = await Promise.all([
    supabase.from("applications").update({ last_contact_at: now }).eq("id", id),
    supabase.from("application_events").insert({ application_id: id, kind: "follow_up", body: body.trim().slice(0, 2000) || "Contacted outside Role Hub" }),
  ]);
  if (a.error || b.error) throw new Error((a.error ?? b.error)!.message);
  refresh();
}

// ---------------------------------------------------------------- Contacts

export async function setIntroContact(id: string, contactId: string | null) {
  await requireOwner();
  const supabase = await createClient();
  const { error } = await supabase.from("applications").update({ intro_contact_id: contactId }).eq("id", id);
  if (error) throw new Error(error.message);
  refresh();
}

const ContactForm = z.object({
  first_name: z.string().trim().min(1, "First name is required").max(100),
  last_name: z.string().trim().max(100).nullable(),
  email: z.union([z.email(), z.null()]),
  position: z.string().trim().max(200).nullable(),
  company: z.string().trim().max(200).nullable(),
  linkedin_url: z.union([z.url({ protocol: /^https?$/ }), z.null()]),
});

/** Quick-add a contact (full CSV import comes with Contacts). Returns the new id. */
export async function createContact(fd: FormData): Promise<{ id?: string; error?: string }> {
  await requireOwner();
  const parsed = ContactForm.safeParse({
    first_name: fd.get("first_name") ?? "",
    last_name: nullable(fd.get("last_name")),
    email: nullable(fd.get("email"))?.toLowerCase() ?? null,
    position: nullable(fd.get("position")),
    company: nullable(fd.get("company")),
    linkedin_url: nullable(fd.get("linkedin_url")),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form" };
  const supabase = await createClient();
  const { data, error } = await supabase.from("contacts").insert({ ...parsed.data, source: "manual" }).select("id").single();
  if (error) return { error: error.code === "23505" ? "A contact with that email or LinkedIn URL already exists" : error.message };
  refresh();
  return { id: data.id };
}

// ---------------------------------------------------------------- Research

/** Re-run research for a saved role: refreshes the summary, score, contacts and resume angle. */
export async function rerunResearch(id: string): Promise<{ error?: string }> {
  await requireOwner();
  const supabase = await createClient();
  const { data: app, error } = await supabase.from("applications").select("id, job_id, url, company_name, role_title").eq("id", id).single();
  if (error || !app) return { error: error?.message ?? "Not found" };
  try {
    const input = app.url ?? `${app.company_name} — ${app.role_title}`;
    const r = await researchRole(supabase, input, { jobId: app.job_id });
    const now = new Date().toISOString();
    const [u, e] = await Promise.all([
      supabase.from("applications").update({ research: r.result, research_at: now, score: r.result.score, tier: r.result.tier }).eq("id", id),
      supabase.from("application_events").insert({
        application_id: id,
        kind: "research",
        body: `Research updated: ${r.result.score} (${r.result.tier}). ${r.result.reason}`,
        meta: { model: r.model, usage: r.usage },
      }),
    ]);
    if (u.error || e.error) return { error: (u.error ?? e.error)!.message };
  } catch (err) {
    return { error: (err as Error).message };
  }
  refresh();
  return {};
}
