import "server-only";
import { createClient } from "@/lib/supabase/server";

export type ShellData = {
  autopilot: boolean;
  autopilotLastRunAt: string | null;
  autopilotLastAdded: number | null;
  autopilotLastError: boolean;
  lastSyncedAt: string | null;
  inboxUnread: number;
  followUpsDue: number;
};

export async function getShellData(): Promise<ShellData> {
  const supabase = await createClient();
  const [settings, unread, followUps, lastRun] = await Promise.all([
    supabase.from("settings").select("autopilot_enabled, last_synced_at").eq("id", 1).maybeSingle(),
    supabase.from("email_threads").select("id", { count: "exact", head: true }).eq("unread", true).eq("last_from_me", false),
    supabase.from("follow_ups_due").select("id", { count: "exact", head: true }),
    supabase.from("job_runs").select("status, finished_at, started_at, stats").eq("kind", "autopilot").order("started_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const run = lastRun.data;
  return {
    autopilot: settings.data?.autopilot_enabled ?? false,
    autopilotLastRunAt: run ? (run.finished_at ?? run.started_at) : null,
    autopilotLastAdded: run && ["ok", "partial"].includes(run.status) ? Number((run.stats as { added?: number })?.added ?? 0) : null,
    autopilotLastError: run?.status === "error",
    lastSyncedAt: settings.data?.last_synced_at ?? null,
    inboxUnread: unread.count ?? 0,
    followUpsDue: followUps.count ?? 0,
  };
}
