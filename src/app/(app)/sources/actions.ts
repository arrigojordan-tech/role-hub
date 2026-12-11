"use server";
import { boardKindFromUrl } from "@/lib/sources/boards";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveCompany, syncCompany } from "@/lib/sources/sync";
import { boardFromUrl } from "@/lib/sources/resolve";
import { SECTORS } from "@/lib/labels";

export type FormState = { ok?: boolean; error?: string; message?: string } | undefined;

const url = z.string().trim().max(300).transform((v) => (v && !/^https?:\/\//i.test(v) ? `https://${v}` : v)).pipe(z.union([z.literal(""), z.url()]));
const Company = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  website: url,
  careers_url: url,
  sector: z.enum(SECTORS.map(([k]) => k) as [string, ...string[]]),
  ats_type: z.enum(["greenhouse", "lever", "ashby", "smartrecruiters", "workable", "other", "none", "unknown"]),
  board_token: z.string().trim().max(100),
});

function fromForm(form: FormData) {
  return Company.safeParse({
    name: form.get("name"),
    website: form.get("website") ?? "",
    careers_url: form.get("careers_url") ?? "",
    sector: form.get("sector") ?? "other",
    ats_type: form.get("ats_type") ?? "unknown",
    board_token: form.get("board_token") ?? "",
  });
}

export async function addCompany(_: FormState, form: FormData): Promise<FormState> {
  await requireOwner();
  const p = fromForm(form);
  if (!p.success) return { error: p.error.issues[0]?.message };
  const direct = boardFromUrl(p.data.careers_url);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("target_companies")
    .insert({
      name: p.data.name,
      website: p.data.website || null,
      careers_url: p.data.careers_url || null,
      sector: p.data.sector,
      ats_type: p.data.board_token ? p.data.ats_type : (direct?.ats_type ?? "unknown"),
      board_token: p.data.board_token || direct?.board_token || null,
      resolve_status: p.data.board_token || direct ? "manual" : "pending",
    })
    .select("id, name, website, careers_url, board_token")
    .single();
  if (error) return { error: error.code === "23505" ? "That company is already on the list." : error.message };
  // Resolve right away so the user sees the result.
  let message = "Added.";
  if (!data.board_token) {
    const r = await resolveCompany(supabase, data);
    message = r ? `Added. Found ${r.ats_type} board “${r.board_token}” with ${r.job_count} roles.` : "Added. No Greenhouse, Lever, Ashby or SmartRecruiters board found; set the careers URL or board token.";
  }
  revalidatePath("/sources");
  return { ok: true, message };
}

export async function updateCompany(id: string, _: FormState, form: FormData): Promise<FormState> {
  await requireOwner();
  const p = fromForm(form);
  if (!p.success) return { error: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase
    .from("target_companies")
    .update({
      name: p.data.name,
      website: p.data.website || null,
      careers_url: p.data.careers_url || null,
      sector: p.data.sector,
      ats_type: p.data.ats_type,
      board_token: p.data.board_token || null,
      resolve_status: p.data.board_token ? "manual" : "pending",
    })
    .eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/sources");
  return { ok: true, message: "Saved." };
}

export async function setCompanyActive(id: string, active: boolean) {
  await requireOwner();
  const supabase = await createClient();
  await supabase.from("target_companies").update({ active }).eq("id", id);
  revalidatePath("/sources");
}

export async function deleteCompany(id: string) {
  await requireOwner();
  const supabase = await createClient();
  const { error } = await supabase.from("target_companies").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/sources");
}

export async function resolveCompanyNow(id: string): Promise<string> {
  await requireOwner();
  const supabase = await createClient();
  const { data: c } = await supabase.from("target_companies").select("id, name, website, careers_url").eq("id", id).single();
  if (!c) return "Company not found.";
  const r = await resolveCompany(supabase, c);
  revalidatePath("/sources");
  return r ? `Found ${r.ats_type} board “${r.board_token}” (${r.job_count} roles).` : "No Greenhouse, Lever, Ashby or SmartRecruiters board found.";
}

export async function fetchCompanyNow(id: string): Promise<string> {
  await requireOwner();
  const db = createAdminClient();
  const { data: c } = await db
    .from("target_companies")
    .select("id, name, website, careers_url, sector, ats_type, board_token, resolve_status")
    .eq("id", id)
    .single();
  if (!c?.board_token || !["greenhouse", "lever", "ashby", "smartrecruiters"].includes(c.ats_type)) return "No board to fetch.";
  try {
    const r = await syncCompany(db, c);
    revalidatePath("/sources");
    revalidatePath("/discover");
    return `${r.fetched} roles: ${r.inserted} new, ${r.closed} closed.`;
  } catch (e) {
    return (e as Error).message;
  }
}

export async function addFeed(_: FormState, form: FormData): Promise<FormState> {
  await requireOwner();
  const p = z.object({ name: z.string().trim().min(1).max(80), url: z.url() }).safeParse({ name: form.get("name"), url: form.get("url") });
  if (!p.success) return { error: "Give the feed a name and a full URL." };
  const supabase = await createClient();
  // A job-board API URL (Remotive, RemoteOK, Himalayas, Jobicy, Working Nomads) is read as JSON; anything else as RSS/Atom.
  const { error } = await supabase.from("feeds").insert({ name: p.data.name, url: p.data.url, kind: boardKindFromUrl(p.data.url) ?? "rss" });
  if (error) return { error: error.code === "23505" ? "That feed is already on the list." : error.message };
  revalidatePath("/sources");
  return { ok: true, message: "Feed added. It's fetched on the next sync." };
}

export async function deleteFeed(id: string) {
  await requireOwner();
  const supabase = await createClient();
  await supabase.from("feeds").delete().eq("id", id);
  revalidatePath("/sources");
}
