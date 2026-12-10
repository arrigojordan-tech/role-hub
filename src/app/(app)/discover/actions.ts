"use server";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { runSourcesSync, type SyncStats } from "@/lib/sources/sync";
import { scoreJobs, type ScoreStats } from "@/lib/scoring/score";

export async function removeJob(jobId: string, reason: string) {
  await requireOwner();
  const r = reason.trim().slice(0, 300);
  if (!r) throw new Error("A reason is required.");
  const supabase = await createClient();
  const { error } = await supabase
    .from("jobs")
    .update({ removed_at: new Date().toISOString(), removed_reason: r })
    .eq("id", jobId);
  if (error) throw new Error(error.message);
  revalidatePath("/discover");
}

export async function restoreJob(jobId: string) {
  await requireOwner();
  const supabase = await createClient();
  const { error } = await supabase.from("jobs").update({ removed_at: null, removed_reason: null }).eq("id", jobId);
  if (error) throw new Error(error.message);
  revalidatePath("/discover");
}

/** Saves the role to To apply (pipeline stage "saved"). Idempotent per job. */
export async function addToApply(jobId: string) {
  await requireOwner();
  const supabase = await createClient();
  const { data: job, error } = await supabase
    .from("discover_jobs")
    .select("id, company_name, title, url, score, tier, comp_text, application_id")
    .eq("id", jobId)
    .single();
  if (error || !job) throw new Error(error?.message ?? "Role not found");
  if (job.application_id) return { applicationId: job.application_id as string };
  const { data, error: insErr } = await supabase
    .from("applications")
    .insert({
      job_id: job.id,
      company_name: job.company_name,
      role_title: job.title,
      url: job.url,
      stage: "saved",
      origin: "discover",
      score: job.score,
      tier: job.tier,
      comp_text: job.comp_text,
    })
    .select("id")
    .single();
  if (insErr) throw new Error(insErr.message);
  // No revalidation: the card confirms in place, and the next visit hides it (pages render per request).
  return { applicationId: data.id as string };
}

export async function syncNow(): Promise<Omit<SyncStats, "new_ids"> & { new: number }> {
  await requireOwner();
  const { new_ids, ...stats } = await runSourcesSync(createAdminClient(), "manual");
  revalidatePath("/", "layout");
  return { ...stats, new: new_ids.length };
}

/** "Rank this page for my resume": scores the visible roles (cached scores are reused). */
export async function rankJobs(jobIds: string[]): Promise<ScoreStats> {
  await requireOwner();
  const ids = [...new Set(jobIds)].slice(0, 50);
  const supabase = await createClient();
  const { stats } = await scoreJobs(supabase, ids, { deadlineMs: 250_000 });
  revalidatePath("/discover");
  return stats;
}
