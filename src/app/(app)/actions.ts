"use server";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export async function setAutopilot(enabled: boolean) {
  await requireOwner();
  const supabase = await createClient();
  const { error } = await supabase.from("settings").update({ autopilot_enabled: enabled }).eq("id", 1);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
}
