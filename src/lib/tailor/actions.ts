"use server";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { RefusalError } from "@/lib/ai/claude";
import { tailorApplication } from "./run";
import type { BulletEdit } from "./prompt";

export async function generateTailored(applicationId: string): Promise<{ id?: string; error?: string }> {
  await requireOwner();
  const supabase = await createClient();
  try {
    const id = await tailorApplication(supabase, applicationId);
    revalidatePath("/tailor");
    return { id };
  } catch (e) {
    return { error: e instanceof RefusalError ? "Claude declined to tailor this one." : (e as Error).message };
  }
}

/** Saves which edits you kept and your edits to the summary and cover note (the suggestions themselves stay as generated). */
export async function saveTailored(id: string, v: { summary: string; cover_note: string; accepted: boolean[] }): Promise<{ error?: string }> {
  await requireOwner();
  const supabase = await createClient();
  const { data: t } = await supabase.from("tailored_resumes").select("bullet_edits").eq("id", id).single();
  if (!t) return { error: "Not found" };
  const edits = (t.bullet_edits as BulletEdit[]).map((e, i) => ({ ...e, accepted: !!v.accepted[i] }));
  const { error } = await supabase
    .from("tailored_resumes")
    .update({ summary: v.summary.trim().slice(0, 900), cover_note: v.cover_note.trim().slice(0, 3000), bullet_edits: edits })
    .eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/tailor");
  return {};
}
