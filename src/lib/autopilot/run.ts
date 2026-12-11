import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { runSourcesSync } from "@/lib/sources/sync";
import { runScoring } from "@/lib/scoring/score";

/** A scan or scoring run that finished this recently counts as today's: Autopilot doesn't repeat it. */
const FRESH_MS = 20 * 3600_000;
/** Roles first seen this long before Autopilot was turned on still count, so turning it on catches the last day's roles. */
const LOOKBACK_MS = 24 * 3600_000;
/** Never more than this many roles per run, whatever happens upstream. */
export const MAX_ADDS = 25;

export type AutopilotStats = {
  scanned: "ran" | "fresh" | "failed";
  /** Sources that failed in this run's scan (the rest were still read). */
  scan_errors?: number;
  scored: "ran" | "fresh";
  new_roles?: number;
  scored_count?: number;
  candidates: number;
  added: number;
  added_roles: { company: string; title: string; score: number }[];
};

async function lastOk(db: SupabaseClient, kind: "sources" | "scoring") {
  const { data } = await db
    .from("job_runs")
    .select("finished_at")
    .eq("kind", kind)
    .in("status", ["ok", "partial"])
    .not("finished_at", "is", null)
    .order("finished_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.finished_at ? new Date(data.finished_at).getTime() : 0;
}

/**
 * Autopilot: scans sources and scores new roles (unless today's scheduled runs already did), then adds
 * new Strong-tier roles to To apply (stage "saved", origin "autopilot").
 *
 * It only reads job boards and writes to this app's database. It never sends email and never applies:
 * there is no Gmail or apply code on this path.
 */
export async function runAutopilot(db: SupabaseClient, trigger: "cron" | "manual", opts: { budgetMs?: number } = {}) {
  const t0 = Date.now();
  const budget = opts.budgetMs ?? 270_000;
  const { data: settings, error: sErr } = await db.from("settings").select("autopilot_enabled, autopilot_enabled_at").eq("id", 1).single();
  if (sErr) throw new Error(sErr.message);
  if (!settings.autopilot_enabled) return { skipped: "Autopilot is off" as const };

  const { data: run } = await db.from("job_runs").insert({ kind: "autopilot", trigger }).select("id").single();
  try {
    const stats: AutopilotStats = { scanned: "fresh", scored: "fresh", candidates: 0, added: 0, added_roles: [] };

    if (Date.now() - (await lastOk(db, "sources")) > FRESH_MS) {
      const s = await runSourcesSync(db, trigger, { staleHours: 12, deadlineMs: Math.max(60_000, budget - 120_000) });
      // A failed scan doesn't stop the run: roles already in the database are still scored and added.
      stats.scanned = s.companies + s.feeds === 0 && s.errors.length > 0 ? "failed" : "ran";
      stats.new_roles = s.new_ids.length;
      if (s.errors.length) stats.scan_errors = s.errors.length;
    }
    // Scoring only touches roles without a score, so it's cheap when the 05:40 run already did them;
    // run it whenever there's time left so roles from this scan are scored today.
    const left = budget - (Date.now() - t0) - 20_000;
    if (left > 15_000 && (stats.scanned !== "fresh" || Date.now() - (await lastOk(db, "scoring")) > FRESH_MS)) {
      const s = await runScoring(db, trigger, { deadlineMs: left });
      stats.scored = "ran";
      stats.scored_count = s.scored;
    }

    const since = new Date(Math.max(new Date(settings.autopilot_enabled_at ?? Date.now()).getTime() - LOOKBACK_MS, Date.now() - 14 * 864e5)).toISOString();
    const { data: rows, error } = await db
      .from("jobs")
      .select("id, company_name, title, url, comp_text, job_scores!inner(score, tier), applications(id)")
      .eq("job_scores.tier", "strong")
      .is("closed_at", null)
      .is("removed_at", null)
      .is("autopilot_added_at", null)
      .gte("first_seen_at", since)
      .order("first_seen_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    type Row = { id: string; company_name: string; title: string; url: string | null; comp_text: string | null; job_scores: { score: number; tier: string } | { score: number; tier: string }[]; applications: { id: string }[] | null };
    const one = <T,>(x: T | T[]) => (Array.isArray(x) ? x[0] : x);
    const candidates = ((rows ?? []) as Row[])
      .filter((r) => !r.applications?.length)
      .map((r) => ({ ...r, s: one(r.job_scores) }))
      .sort((a, b) => b.s.score - a.s.score);
    stats.candidates = candidates.length;

    for (const c of candidates.slice(0, MAX_ADDS)) {
      const { error: insErr } = await db.from("applications").insert({
        job_id: c.id,
        company_name: c.company_name,
        role_title: c.title,
        url: c.url,
        stage: "saved",
        origin: "autopilot",
        score: c.s.score,
        tier: "strong",
        comp_text: c.comp_text,
      });
      // 23505: you added it yourself in the meantime. Either way, mark it so it's never re-added.
      if (insErr && insErr.code !== "23505") throw new Error(insErr.message);
      await db.from("jobs").update({ autopilot_added_at: new Date().toISOString() }).eq("id", c.id);
      if (!insErr) {
        stats.added++;
        stats.added_roles.push({ company: c.company_name, title: c.title, score: c.s.score });
      }
    }

    const now = new Date().toISOString();
    await db.from("job_runs").update({ status: stats.scan_errors ? "partial" : "ok", finished_at: now, stats }).eq("id", run?.id);
    await db.from("settings").update({ autopilot_last_run_at: now }).eq("id", 1);
    return stats;
  } catch (e) {
    await db.from("job_runs").update({ status: "error", finished_at: new Date().toISOString(), error: (e as Error).message }).eq("id", run?.id);
    throw e;
  }
}
