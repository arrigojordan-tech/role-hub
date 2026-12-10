import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { structured, MODEL } from "@/lib/ai/claude";
import {
  applyHardCaps, buildJobMessage, buildSystemPrompt, inputHash, ruleBasedScore,
  SCORE_JSON_SCHEMA, ScoreOutput, type FinalScore, type Filters, type Profile, type ScoreJob,
} from "./prompt";

const CONCURRENCY = 5;
const JOB_COLS =
  "id, title, company_name, company_type, location_type, location_raw, location_reason, function, seniority, comp_text, description_text";

export type ScoreStats = {
  requested: number;
  cached: number;
  rules: number;
  scored: number;
  failed: number;
  errors: string[];
  input_tokens: number;
  output_tokens: number;
};

export async function loadContext(db: SupabaseClient) {
  const [p, s, r] = await Promise.all([
    db.from("profile").select("full_name, headline, base_location, summary, experience, education, skills, industries").eq("id", 1).single(),
    db.from("settings").select("accepted_locations, min_seniority, target_functions, target_sectors, comp_floor, comp_currency").eq("id", 1).single(),
    db.from("jobs").select("title, company_name, removed_reason").not("removed_at", "is", null).order("removed_at", { ascending: false }).limit(40),
  ]);
  if (p.error || !p.data) throw new Error(`Profile missing: ${p.error?.message}`);
  if (s.error || !s.data) throw new Error(`Settings missing: ${s.error?.message}`);
  const removed = (r.data ?? []).map((x) => `${x.title} at ${x.company_name}: "${x.removed_reason}"`);
  return { profile: p.data as Profile, filters: s.data as Filters, removed };
}

/**
 * Scores the given jobs. Results are cached by job id: a job whose inputs haven't changed
 * (same hash) keeps its score unless `force` is set. Stops starting new calls after `deadlineMs`.
 */
const ID_BATCH = 150;

export async function scoreJobs(
  db: SupabaseClient,
  jobIds: string[],
  opts: { force?: boolean; deadlineMs?: number } = {},
): Promise<{ stats: ScoreStats; results: Record<string, FinalScore> }> {
  const stats: ScoreStats = { requested: jobIds.length, cached: 0, rules: 0, scored: 0, failed: 0, errors: [], input_tokens: 0, output_tokens: 0 };
  const results: Record<string, FinalScore> = {};
  if (!jobIds.length) return { stats, results };

  const { profile, filters, removed } = await loadContext(db);
  const system = buildSystemPrompt(profile, filters, removed);

  // Load in batches: a long id list in one request overflows the URL.
  const jobRows: ScoreJob[] = [];
  const cachedRows: Record<string, unknown>[] = [];
  for (let i = 0; i < jobIds.length; i += ID_BATCH) {
    const ids = jobIds.slice(i, i + ID_BATCH);
    const [jobsRes, cachedRes] = await Promise.all([
      db.from("jobs").select(JOB_COLS).in("id", ids),
      db.from("job_scores").select("job_id, input_hash, score, tier, reason, gaps, red_flags, capped, cap_reason").in("job_id", ids),
    ]);
    if (jobsRes.error) throw new Error(`Loading jobs: ${jobsRes.error.message}`);
    if (cachedRes.error) throw new Error(`Loading scores: ${cachedRes.error.message}`);
    jobRows.push(...((jobsRes.data ?? []) as ScoreJob[]));
    cachedRows.push(...(cachedRes.data ?? []));
  }
  const cached = new Map(cachedRows.map((c) => [c.job_id as string, c]));

  const todo: { job: ScoreJob; hash: string }[] = [];
  for (const job of jobRows) {
    const hash = inputHash(profile, filters, job);
    const c = cached.get(job.id);
    if (c && c.input_hash === hash && !opts.force) {
      stats.cached++;
      results[job.id] = c as unknown as FinalScore;
      continue;
    }
    const rule = ruleBasedScore(job);
    if (rule) {
      await save(db, job.id, rule, hash, "rules");
      results[job.id] = rule;
      stats.rules++;
      continue;
    }
    todo.push({ job, hash });
  }

  const started = Date.now();
  const queue = [...todo];
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
      for (let t = queue.shift(); t; t = queue.shift()) {
        if (opts.deadlineMs && Date.now() - started > opts.deadlineMs) return;
        try {
          const res = await structured({
            system,
            user: buildJobMessage(t.job),
            jsonSchema: SCORE_JSON_SCHEMA,
            schema: ScoreOutput,
            effort: "low",
          });
          const final = applyHardCaps(res.data, t.job);
          await save(db, t.job.id, final, t.hash, res.model);
          results[t.job.id] = final;
          stats.scored++;
          stats.input_tokens += (res.usage.input_tokens ?? 0) + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0);
          stats.output_tokens += res.usage.output_tokens ?? 0;
        } catch (e) {
          stats.failed++;
          if (stats.errors.length < 5) stats.errors.push(`${t.job.title} at ${t.job.company_name}: ${(e as Error).message}`);
        }
      }
    }),
  );
  return { stats, results };
}

async function save(db: SupabaseClient, jobId: string, s: FinalScore, hash: string, model: string) {
  const { error } = await db.from("job_scores").upsert({
    job_id: jobId,
    score: s.score,
    tier: s.tier,
    reason: s.reason,
    gaps: s.gaps,
    red_flags: s.red_flags,
    capped: s.capped,
    cap_reason: s.cap_reason,
    model: model === "rules" ? "rules" : model,
    input_hash: hash,
    scored_at: new Date().toISOString(),
  });
  if (error) throw new Error(`Saving score: ${error.message}`);
}

/**
 * Daily run: score open, not-removed jobs that have no score yet (newest first), within a time budget.
 * Later runs pick up whatever this one didn't reach.
 */
export async function runScoring(db: SupabaseClient, trigger: "cron" | "manual", opts: { limit?: number; deadlineMs?: number } = {}) {
  const { data: run } = await db.from("job_runs").insert({ kind: "scoring", trigger }).select("id").single();
  try {
    const { data, error } = await db
      .from("discover_jobs")
      .select("id")
      .is("score", null)
      .is("closed_at", null)
      .is("removed_at", null)
      .order("first_seen_at", { ascending: false })
      .limit(opts.limit ?? 2000);
    if (error) throw new Error(error.message);
    const { stats } = await scoreJobs(db, (data ?? []).map((r) => r.id as string), { deadlineMs: opts.deadlineMs ?? 240_000 });
    await db
      .from("job_runs")
      .update({ status: stats.failed ? (stats.scored ? "partial" : "error") : "ok", finished_at: new Date().toISOString(), stats: { ...stats, model: MODEL } })
      .eq("id", run?.id);
    return stats;
  } catch (e) {
    await db.from("job_runs").update({ status: "error", finished_at: new Date().toISOString(), error: (e as Error).message }).eq("id", run?.id);
    throw e;
  }
}
