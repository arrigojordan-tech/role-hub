"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { researchRole } from "@/lib/research/run";
import { RefusalError } from "@/lib/ai/claude";
import type { ResearchResult } from "@/lib/research/prompt";

export type CheckState = { error?: string; input?: string };

export async function runCheck(_: CheckState, fd: FormData): Promise<CheckState> {
  await requireOwner();
  const input = String(fd.get("input") ?? "").trim().slice(0, 2000);
  if (!input) return { error: "Paste a link or type a company name.", input };
  const supabase = await createClient();
  let id: string;
  try {
    const r = await researchRole(supabase, input);
    const { data, error } = await supabase
      .from("role_checks")
      .insert({
        input: r.input,
        input_kind: r.kind,
        job_id: r.jobId,
        company_name: r.result.company_name,
        role_title: r.result.role_title,
        result: { ...r.result, usage: r.usage },
        model: r.model,
      })
      .select("id")
      .single();
    if (error) return { error: error.message, input };
    id = data.id;
  } catch (e) {
    const msg = e instanceof RefusalError ? "Claude declined to research this one." : (e as Error).message;
    return { error: msg, input };
  }
  revalidatePath("/check");
  redirect(`/check?id=${id}`);
}

/** Adds a checked role to To apply, with its research attached. Returns the application id. */
export async function addCheckToApply(checkId: string): Promise<{ applicationId?: string; error?: string }> {
  await requireOwner();
  const supabase = await createClient();
  const { data: check, error } = await supabase.from("role_checks").select("id, input, input_kind, job_id, result, created_at").eq("id", checkId).single();
  if (error || !check) return { error: error?.message ?? "Check not found" };
  const r = check.result as ResearchResult;

  if (check.job_id) {
    const { data: existing } = await supabase.from("applications").select("id").eq("job_id", check.job_id).maybeSingle();
    if (existing) return { applicationId: existing.id };
  }
  const url = r.posting_url ?? (check.input_kind !== "company_name" && check.input_kind !== "linkedin" ? check.input : null);
  const { data, error: insErr } = await supabase
    .from("applications")
    .insert({
      job_id: check.job_id,
      company_name: r.company_name,
      role_title: r.role_title ?? "Open application",
      url,
      stage: "saved",
      origin: "check",
      score: r.score,
      tier: r.tier,
      research: r,
      research_at: check.created_at,
    })
    .select("id")
    .single();
  if (insErr) return { error: insErr.message };
  revalidatePath("/", "layout");
  return { applicationId: data.id };
}
