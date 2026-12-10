import "server-only";
import { createClient } from "@/lib/supabase/server";

export type ShellData = {
  autopilot: boolean;
  lastSyncedAt: string | null;
  inboxUnread: number;
  followUpsDue: number;
};

export async function getShellData(): Promise<ShellData> {
  const supabase = await createClient();
  const [settings, unread, followUps] = await Promise.all([
    supabase.from("settings").select("autopilot_enabled, last_synced_at").eq("id", 1).maybeSingle(),
    supabase.from("email_threads").select("id", { count: "exact", head: true }).eq("unread", true).eq("last_from_me", false),
    supabase.from("follow_ups_due").select("id", { count: "exact", head: true }),
  ]);
  return {
    autopilot: settings.data?.autopilot_enabled ?? false,
    lastSyncedAt: settings.data?.last_synced_at ?? null,
    inboxUnread: unread.count ?? 0,
    followUpsDue: followUps.count ?? 0,
  };
}
