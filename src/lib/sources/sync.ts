import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAts, NotFoundError } from "./ats";
import { fetchFeed } from "./rss";
import { resolveBoard } from "./resolve";
import { buildTags, classifyFunction, classifyLocation, classifySeniority } from "./classify";
import type { AtsType, Job, RawJob } from "./types";

const CONCURRENCY = 6;
const BATCH = 100;

type Company = {
  id: string;
  name: string;
  website: string | null;
  careers_url: string | null;
  sector: string | null;
  ats_type: string;
  board_token: string | null;
  resolve_status: string;
};
type Feed = { id: string; name: string; url: string };

export type SyncStats = {
  companies: number;
  feeds: number;
  fetched: number;
  inserted: number;
  updated: number;
  closed: number;
  resolved: number;
  errors: { source: string; error: string }[];
  new_ids: string[];
};

export function classify(raw: RawJob, ctx: { company_id: string | null; feed_id: string | null; sector: string | null }): Job {
  const loc = classifyLocation(raw);
  const fn = classifyFunction(raw.title, raw.department);
  return {
    ...raw,
    ...ctx,
    company_type: ctx.sector,
    location_type: loc.type,
    location_reason: loc.reason,
    function: fn,
    seniority: classifySeniority(raw.title),
    tags: buildTags(raw, fn),
    // Onsite/hybrid roles are never scored or shown by default: keep only the start of the description.
    description_text: loc.type === "onsite_hybrid" ? (raw.description_text?.slice(0, 1500) ?? null) : raw.description_text,
  };
}

async function upsert(db: SupabaseClient, jobs: Job[], source: string, ids: { company_id?: string; feed_id?: string }) {
  const totals = { inserted: 0, updated: 0, closed: 0, new_ids: [] as string[] };
  // Batches keep each RPC payload small.
  for (let i = 0; i < jobs.length; i += BATCH) {
    // company_id/feed_id travel as RPC arguments; workplace_type isn't a column.
    const payload = jobs.slice(i, i + BATCH).map((j) => {
      const row: Partial<Job> = { ...j };
      delete row.workplace_type;
      delete row.feed_id;
      delete row.company_id;
      return row;
    });
    const { data, error } = await db.rpc("upsert_jobs", {
      p_jobs: payload,
      p_source: source,
      p_company_id: ids.company_id ?? null,
      p_feed_id: ids.feed_id ?? null,
    });
    if (error) throw new Error(`upsert_jobs: ${error.message}`);
    const r = data as { inserted: number; updated: number; new_ids: string[] };
    totals.inserted += r.inserted;
    totals.updated += r.updated;
    totals.new_ids.push(...r.new_ids);
  }
  // Close jobs this source no longer lists. Only reached when the fetch succeeded.
  const listed = new Set(jobs.map((j) => j.source_job_id));
  let q = db.from("jobs").select("id, source_job_id").is("closed_at", null).eq("source", source);
  q = ids.company_id ? q.eq("company_id", ids.company_id) : q.eq("feed_id", ids.feed_id!);
  const { data: open } = await q;
  const gone = (open ?? []).filter((r) => r.source_job_id && !listed.has(r.source_job_id)).map((r) => r.id);
  if (gone.length) {
    await db.from("jobs").update({ closed_at: new Date().toISOString() }).in("id", gone);
    totals.closed = gone.length;
  }
  return totals;
}

async function pool<T>(items: T[], fn: (t: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    for (let t = queue.shift(); t !== undefined; t = queue.shift()) await fn(t);
  }));
}

/** Resolve one company's board and save the result. */
export async function resolveCompany(db: SupabaseClient, c: Pick<Company, "id" | "name" | "website" | "careers_url">) {
  try {
    const r = await resolveBoard(c);
    await db
      .from("target_companies")
      .update(
        r
          ? { ats_type: r.ats_type, board_token: r.board_token, resolve_status: "resolved", resolved_at: new Date().toISOString(), last_error: null }
          : { resolve_status: "not_found", resolved_at: new Date().toISOString(), last_error: null },
      )
      .eq("id", c.id);
    return r;
  } catch (e) {
    await db.from("target_companies").update({ resolve_status: "error", last_error: (e as Error).message }).eq("id", c.id);
    return null;
  }
}

/** Fetch one company's board and upsert its jobs. */
export async function syncCompany(db: SupabaseClient, c: Company) {
  const jobs = (await fetchAts(c.ats_type as AtsType, c.board_token!, c.name)).map((r) =>
    classify(r, { company_id: c.id, feed_id: null, sector: c.sector }),
  );
  const res = await upsert(db, jobs, c.ats_type, { company_id: c.id });
  await db
    .from("target_companies")
    .update({ last_fetched_at: new Date().toISOString(), last_fetch_count: jobs.length, last_error: null })
    .eq("id", c.id);
  return { fetched: jobs.length, ...res };
}

/** Daily run: resolve pending companies, fetch every board and feed, record a job_runs row. */
export async function runSourcesSync(db: SupabaseClient, trigger: "cron" | "manual"): Promise<SyncStats> {
  const { data: run } = await db.from("job_runs").insert({ kind: "sources", trigger }).select("id").single();
  const stats: SyncStats = { companies: 0, feeds: 0, fetched: 0, inserted: 0, updated: 0, closed: 0, resolved: 0, errors: [], new_ids: [] };

  try {
    const { data: companies, error } = await db
      .from("target_companies")
      .select("id, name, website, careers_url, sector, ats_type, board_token, resolve_status")
      .eq("active", true);
    if (error) throw error;

    // Newly added companies get their board resolved first.
    const pending = (companies ?? []).filter((c) => c.resolve_status === "pending" && !c.board_token);
    await pool(pending, async (c) => {
      const r = await resolveCompany(db, c);
      if (r) {
        Object.assign(c, { ats_type: r.ats_type, board_token: r.board_token, resolve_status: "resolved" });
        stats.resolved++;
      }
    });

    const boards = (companies ?? []).filter((c) => ["greenhouse", "lever", "ashby"].includes(c.ats_type) && c.board_token);
    await pool(boards as Company[], async (c) => {
      try {
        const r = await syncCompany(db, c);
        stats.companies++;
        stats.fetched += r.fetched;
        stats.inserted += r.inserted;
        stats.updated += r.updated;
        stats.closed += r.closed;
        stats.new_ids.push(...r.new_ids);
      } catch (e) {
        const msg = e instanceof NotFoundError ? "Board not found (404). Check the board token." : (e as Error).message;
        stats.errors.push({ source: c.name, error: msg });
        await db.from("target_companies").update({ last_error: msg, last_fetched_at: new Date().toISOString() }).eq("id", c.id);
      }
    });

    const { data: feeds } = await db.from("feeds").select("id, name, url").eq("active", true);
    await pool((feeds ?? []) as Feed[], async (f) => {
      try {
        const jobs = (await fetchFeed(f.url, f.name)).map((r) => classify(r, { company_id: null, feed_id: f.id, sector: null }));
        const r = await upsert(db, jobs, "rss", { feed_id: f.id });
        stats.feeds++;
        stats.fetched += jobs.length;
        stats.inserted += r.inserted;
        stats.updated += r.updated;
        stats.closed += r.closed;
        stats.new_ids.push(...r.new_ids);
        await db.from("feeds").update({ last_fetched_at: new Date().toISOString(), last_error: null }).eq("id", f.id);
      } catch (e) {
        stats.errors.push({ source: f.name, error: (e as Error).message });
        await db.from("feeds").update({ last_error: (e as Error).message }).eq("id", f.id);
      }
    });

    await db.from("settings").update({ last_synced_at: new Date().toISOString() }).eq("id", 1);
    const status = stats.errors.length === 0 ? "ok" : stats.companies + stats.feeds > 0 ? "partial" : "error";
    const { new_ids, ...summary } = stats;
    await db
      .from("job_runs")
      .update({ status, finished_at: new Date().toISOString(), stats: { ...summary, new: new_ids.length } })
      .eq("id", run?.id);
    return stats;
  } catch (e) {
    await db
      .from("job_runs")
      .update({ status: "error", finished_at: new Date().toISOString(), error: (e as Error).message })
      .eq("id", run?.id);
    throw e;
  }
}
