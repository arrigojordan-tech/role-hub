import "server-only";
import { createClient } from "@/lib/supabase/server";

function weekBounds(now: Date) {
  const start = new Date(now);
  const day = (start.getUTCDay() + 6) % 7; // Monday = 0
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - day);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 7);
  return { start: start.toISOString(), end: end.toISOString() };
}

export async function getHomeData() {
  const supabase = await createClient();
  const now = new Date();
  const { start, end } = weekBounds(now);

  const settingsRes = await supabase
    .from("settings")
    .select("last_home_visit_at, home_baseline_at")
    .eq("id", 1)
    .maybeSingle();
  let lastVisit: string | null = settingsRes.data?.last_home_visit_at ?? null;
  let baseline: string | null = settingsRes.data?.home_baseline_at ?? null;

  // A gap of 30+ minutes starts a new visit: the previous visit becomes the baseline.
  // Within a visit, refreshes keep the same baseline so the count doesn't reset.
  if (!lastVisit || now.getTime() - new Date(lastVisit).getTime() > 30 * 60_000) {
    baseline = lastVisit;
    await supabase.from("settings").update({ home_baseline_at: baseline, last_home_visit_at: now.toISOString() }).eq("id", 1);
  } else {
    await supabase.from("settings").update({ last_home_visit_at: now.toISOString() }).eq("id", 1);
  }
  lastVisit = baseline;
  const since = baseline ?? new Date(now.getTime() - 7 * 864e5).toISOString();

  const strong = () =>
    supabase
      .from("discover_jobs")
      .select("id, title, company_name, score, score_reason, url", { count: "exact" })
      .eq("tier", "strong")
      .eq("in_hub", false)
      .is("removed_at", null)
      .gt("first_seen_at", since);

  const [stageRes, interviewsRes, followRes, strongRes] = await Promise.all([
    supabase.from("stage_counts").select("stage, n"),
    supabase
      .from("applications")
      .select("id, company_name, role_title, interview_at")
      .gte("interview_at", start)
      .lt("interview_at", end)
      .order("interview_at"),
    supabase.from("follow_ups_due").select("id", { count: "exact", head: true }),
    strong().order("score", { ascending: false }).limit(5),
  ]);

  return { stageRes, interviewsRes, followRes, strongRes, strongCountRes: { count: strongRes.count }, lastVisit };
}
