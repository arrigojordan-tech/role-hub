"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { cleanDomain, domainSearch, hunterEnabled, refreshCredits, type HunterEmail, type HunterResult } from "@/lib/hunter";
import { parseLinkedInConnections } from "./csv";

const refresh = () => revalidatePath("/", "layout");
const MAX_FILE = 8 * 1024 * 1024;

export type ImportState = { error?: string; result?: { added: number; updated: number; unchanged: number; skipped: number; withEmail: number } };

/** Imports LinkedIn's Connections.csv. Matches existing contacts by LinkedIn URL (then email); never deletes. */
export async function importLinkedIn(_: ImportState, fd: FormData): Promise<ImportState> {
  await requireOwner();
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose your Connections.csv file." };
  if (file.size > MAX_FILE) return { error: "That file is over 8 MB. LinkedIn's Connections.csv is usually well under 1 MB." };
  const parsed = parseLinkedInConnections(await file.text());
  if (parsed.error) return { error: parsed.error };

  const supabase = await createClient();
  const existing = new Map<string, { id: string; email: string | null; company: string | null; position: string | null; source: string }>();
  const byEmail = new Map<string, string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("contacts").select("id, linkedin_url, email, company, position, source").range(from, from + 999);
    if (error) return { error: error.message };
    for (const c of data ?? []) {
      if (c.linkedin_url) existing.set(c.linkedin_url.toLowerCase().replace(/\/+$/, ""), c);
      if (c.email) byEmail.set(c.email.toLowerCase(), c.id);
    }
    if (!data || data.length < 1000) break;
  }

  const inserts: typeof parsed.contacts = [];
  const updates: { id: string; patch: Record<string, unknown> }[] = [];
  let unchanged = 0;
  const seen = new Set<string>();
  for (const c of parsed.contacts) {
    const key = c.linkedin_url?.toLowerCase();
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    const prev = key ? existing.get(key) : undefined;
    const emailOwner = c.email ? byEmail.get(c.email) : undefined;
    if (prev) {
      // LinkedIn is the source of truth for company and title; keep an email you added if LinkedIn has none.
      const patch: Record<string, unknown> = {};
      if (c.company !== prev.company) patch.company = c.company;
      if (c.position !== prev.position) patch.position = c.position;
      if (c.email && c.email !== prev.email && (!emailOwner || emailOwner === prev.id)) patch.email = c.email;
      if (Object.keys(patch).length) updates.push({ id: prev.id, patch: { ...patch, connected_on: c.connected_on } });
      else unchanged++;
    } else if (emailOwner) {
      updates.push({ id: emailOwner, patch: { linkedin_url: c.linkedin_url, company: c.company, position: c.position, connected_on: c.connected_on } });
    } else {
      inserts.push(c);
    }
  }

  for (let i = 0; i < inserts.length; i += 500) {
    const { error } = await supabase.from("contacts").insert(inserts.slice(i, i + 500).map((c) => ({ ...c, source: "linkedin_csv" })));
    if (error) return { error: `Import stopped after ${i} new contacts: ${error.message}` };
  }
  for (let i = 0; i < updates.length; i += 20) {
    const results = await Promise.all(updates.slice(i, i + 20).map((u) => supabase.from("contacts").update(u.patch).eq("id", u.id)));
    const failed = results.find((r) => r.error);
    if (failed?.error) return { error: `Import stopped while updating: ${failed.error.message}` };
  }
  refresh();
  return {
    result: { added: inserts.length, updated: updates.length, unchanged, skipped: parsed.skipped, withEmail: parsed.contacts.filter((c) => c.email).length },
  };
}

const Edit = z.object({
  first_name: z.string().trim().min(1, "First name is required").max(100),
  last_name: z.string().trim().max(100).nullable(),
  email: z.union([z.email(), z.null()]),
  position: z.string().trim().max(200).nullable(),
  company: z.string().trim().max(200).nullable(),
  linkedin_url: z.union([z.url({ protocol: /^https?$/ }), z.null()]),
  notes: z.string().max(5000).nullable(),
});
const opt = (v: FormDataEntryValue | null) => (typeof v === "string" && v.trim() ? v.trim() : null);

export type EditState = { ok?: boolean; error?: string };

export async function updateContact(id: string, _: EditState, fd: FormData): Promise<EditState> {
  await requireOwner();
  const parsed = Edit.safeParse({
    first_name: fd.get("first_name") ?? "",
    last_name: opt(fd.get("last_name")),
    email: opt(fd.get("email"))?.toLowerCase() ?? null,
    position: opt(fd.get("position")),
    company: opt(fd.get("company")),
    linkedin_url: opt(fd.get("linkedin_url")),
    notes: opt(fd.get("notes")),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form" };
  const supabase = await createClient();
  const { error } = await supabase.from("contacts").update(parsed.data).eq("id", id);
  if (error) return { error: error.code === "23505" ? "Another contact already has that email or LinkedIn URL" : error.message };
  refresh();
  return { ok: true };
}

export async function deleteContact(id: string) {
  await requireOwner();
  const supabase = await createClient();
  const { error } = await supabase.from("contacts").delete().eq("id", id);
  if (error) throw new Error(error.message);
  refresh();
}

// ---------------------------------------------------------------- Hunter (optional, on demand)

export type HunterState = { error?: string; result?: HunterResult; cached?: boolean; credits?: number | null; company?: string | null };

export async function hunterSearch(_: HunterState, fd: FormData): Promise<HunterState> {
  await requireOwner();
  if (!hunterEnabled()) return { error: "Set HUNTER_API_KEY to use Hunter." };
  const domain = cleanDomain(String(fd.get("domain") ?? ""));
  const company = opt(fd.get("company"));
  if (!domain) return { error: "Enter a company domain, like kraken.com." };
  const supabase = await createClient();
  try {
    const r = await domainSearch(supabase, domain, company);
    refresh();
    return { result: r.result, cached: r.cached, credits: r.credits, company };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function checkHunterCredits(): Promise<number | null> {
  await requireOwner();
  const supabase = await createClient();
  const n = await refreshCredits(supabase);
  refresh();
  return n;
}

export async function saveHunterContact(e: HunterEmail, company: string | null): Promise<{ id?: string; error?: string }> {
  await requireOwner();
  const supabase = await createClient();
  const email = e.value.toLowerCase();
  const { data: existing } = await supabase.from("contacts").select("id").eq("email", email).maybeSingle();
  if (existing) return { id: existing.id };
  const { data, error } = await supabase
    .from("contacts")
    .insert({
      first_name: e.first_name || email.split("@")[0],
      last_name: e.last_name,
      email,
      position: e.position,
      company,
      linkedin_url: e.linkedin && /^https?:\/\//.test(e.linkedin) ? e.linkedin : null,
      source: "hunter",
      hunter_confidence: e.confidence,
    })
    .select("id")
    .single();
  if (error) return { error: error.code === "23505" ? "Already a contact (same LinkedIn URL)" : error.message };
  refresh();
  return { id: data.id };
}
