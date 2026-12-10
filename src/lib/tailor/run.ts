import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { structured } from "@/lib/ai/claude";
import type { Profile } from "@/lib/scoring/prompt";
import type { ResearchResult } from "@/lib/research/prompt";
import { profileHash } from "./hash";
import { buildTailorMessage, normalizeEdits, TAILOR_JSON_SCHEMA, TAILOR_SYSTEM, TailorOutput } from "./prompt";

export const PROFILE_COLS = "full_name, headline, base_location, summary, experience, education, skills, industries, links";

/** Generates a tailored summary, bullet edits and cover note for one application, and stores it. */
export async function tailorApplication(db: SupabaseClient, applicationId: string) {
  const [{ data: app }, { data: profile }] = await Promise.all([
    db.from("applications").select("id, job_id, company_name, role_title, research").eq("id", applicationId).single(),
    db.from("profile").select(PROFILE_COLS).eq("id", 1).single(),
  ]);
  if (!app) throw new Error("Role not found");
  if (!profile) throw new Error("Profile missing");
  const job = app.job_id ? (await db.from("jobs").select("description_text").eq("id", app.job_id).maybeSingle()).data : null;
  const research = app.research as ResearchResult | null;
  if (!job?.description_text && !research) throw new Error("No posting text or research for this role yet. Run research on it first (To apply → Research).");

  const p = profile as Profile;
  const res = await structured({
    system: TAILOR_SYSTEM,
    user: buildTailorMessage(p, { company: app.company_name, title: app.role_title, description: job?.description_text ?? null, research }),
    jsonSchema: TAILOR_JSON_SCHEMA,
    schema: TailorOutput,
    effort: "medium",
    maxTokens: 8000,
  });
  const edits = normalizeEdits(res.data.bullet_edits, p);
  const { data, error } = await db
    .from("tailored_resumes")
    .insert({
      application_id: app.id,
      job_id: app.job_id,
      summary: res.data.summary,
      bullet_edits: edits,
      cover_note: res.data.cover_note,
      model: res.model,
      base_hash: profileHash(p),
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}
