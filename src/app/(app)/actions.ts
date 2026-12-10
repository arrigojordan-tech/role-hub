"use server";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { runAutopilot } from "@/lib/autopilot/run";

export async function setAutopilot(enabled: boolean) {
  await requireOwner();
  const supabase = await createClient();
  const { data: cur } = await supabase.from("settings").select("autopilot_enabled").eq("id", 1).single();
  const patch: Record<string, unknown> = { autopilot_enabled: enabled };
  // Turning it on starts the window for "new" roles; flipping an already-on switch keeps it.
  if (enabled && !cur?.autopilot_enabled) patch.autopilot_enabled_at = new Date().toISOString();
  const { error } = await supabase.from("settings").update(patch).eq("id", 1);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
}

/** Runs Autopilot now instead of waiting for 05:50 UTC. Same rules: adds Strong roles to To apply, nothing else. */
export async function runAutopilotNow(): Promise<{ added?: number; candidates?: number; error?: string }> {
  await requireOwner();
  try {
    const r = await runAutopilot(createAdminClient(), "manual", { budgetMs: 250_000 });
    revalidatePath("/", "layout");
    if ("skipped" in r) return { error: r.skipped };
    return { added: r.added, candidates: r.candidates };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
