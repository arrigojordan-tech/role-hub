import "server-only";
import { createClient } from "@/lib/supabase/server";
import { SENIORITY } from "@/lib/labels";

export const PAGE_SIZE = 25;

export type DiscoverParams = {
  source?: string;
  fn?: string; // "target" (default) | "all" | function key
  sen?: string; // "min" (default) | "all" | seniority key
  loc?: string; // "accepted" (default) | "all" | location type
  restricted?: string; // "1" | "0"; default from settings
  type?: string; // company sector
  hub?: string; // "show" to include roles already in the hub
  removed?: string; // "1" lists removed roles
  tier?: string;
  pay?: string; // minimum yearly EUR, e.g. "80000"
  nopay?: string; // "hide" hides roles with no salary listed (only with pay)
  q?: string;
  sort?: string; // "new" | "score" | "pay"
  page?: string;
};

export type DiscoverJob = {
  id: string;
  title: string;
  company_name: string;
  url: string | null;
  source: string;
  location_type: string;
  location_raw: string | null;
  location_reason: string | null;
  function: string | null;
  seniority: string | null;
  company_type: string | null;
  posted_at: string | null;
  first_seen_at: string;
  tags: string[];
  score: number | null;
  tier: string | null;
  score_reason: string | null;
  cap_reason: string | null;
  gaps: string[] | null;
  red_flags: string[] | null;
  in_hub: boolean;
  removed_at: string | null;
  removed_reason: string | null;
  feed_name: string | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  salary_period: string | null;
  salary_min_eur: number | null;
  salary_max_eur: number | null;
};

const COLS =
  "id, title, company_name, url, source, location_type, location_raw, location_reason, function, seniority, company_type, posted_at, first_seen_at, tags, score, tier, score_reason, cap_reason, gaps, red_flags, in_hub, removed_at, removed_reason, feed_name, salary_min, salary_max, salary_currency, salary_period, salary_min_eur, salary_max_eur";

export async function getDiscover(p: DiscoverParams) {
  const supabase = await createClient();
  const { data: settings } = await supabase
    .from("settings")
    .select("accepted_locations, show_restricted, min_seniority, target_functions")
    .eq("id", 1)
    .single();
  const s = settings ?? { accepted_locations: ["remote_worldwide", "remote_eu"], show_restricted: false, min_seniority: "manager", target_functions: [] };

  const showRestricted = p.restricted ? p.restricted === "1" : s.show_restricted;
  const minIdx = SENIORITY.findIndex(([k]) => k === s.min_seniority);
  const seniorities = SENIORITY.slice(Math.max(minIdx, 0)).map(([k]) => k);
  const page = Math.max(1, Number(p.page) || 1);
  const q = (p.q ?? "").replace(/[%,()*\\]/g, " ").trim().slice(0, 80);

  // Filters shared by the list and the side counts. `skipLocation` lets the restricted count ignore the location filter.
  type Q = ReturnType<ReturnType<typeof supabase.from>["select"]>;
  const apply = (query: Q, opts: { skipLocation?: boolean; removed?: boolean } = {}) => {
    // The removed list shows everything removed (search still applies); other views hide closed and removed roles.
    if (opts.removed) {
      const r = query.not("removed_at", "is", null);
      return q ? r.or(`title.ilike.*${q}*,company_name.ilike.*${q}*`) : r;
    }
    let x = query.is("closed_at", null).is("removed_at", null);
    if (p.source === "boards") x = x.in("source", ["rss", "board", "email_alert"]);
    else if (p.source) x = x.eq("source", p.source);
    // Salary: the role's range reaches the minimum. Roles with no salary listed stay unless hidden.
    const pay = Number(p.pay) || 0;
    if (pay > 0) x = p.nopay === "hide" ? x.gte("salary_max_eur", pay) : x.or(`salary_max_eur.gte.${pay},salary_max_eur.is.null`);
    else if (p.nopay === "hide") x = x.not("salary_max_eur", "is", null);
    if (!p.fn || p.fn === "target") {
      if (s.target_functions.length) x = x.in("function", s.target_functions);
    } else if (p.fn !== "all") x = x.eq("function", p.fn);
    if (!p.sen || p.sen === "min") x = x.in("seniority", seniorities);
    else if (p.sen !== "all") x = x.eq("seniority", p.sen);
    if (p.type) x = x.eq("company_type", p.type);
    if (p.tier) x = x.eq("tier", p.tier);
    if (p.hub !== "show") x = x.eq("in_hub", false);
    if (q) x = x.or(`title.ilike.*${q}*,company_name.ilike.*${q}*`);
    if (!opts.skipLocation) {
      if (!p.loc || p.loc === "accepted") {
        const types = [...s.accepted_locations, "unknown", ...(showRestricted ? ["remote_restricted"] : [])];
        x = x.in("location_type", types);
      } else if (p.loc !== "all") x = x.eq("location_type", p.loc);
    }
    return x;
  };

  const listing = p.removed === "1";
  let list = apply(supabase.from("discover_jobs").select(COLS, { count: "exact" }) as Q, { removed: listing });
  list =
    p.sort === "pay"
      ? list.order("salary_max_eur", { ascending: false, nullsFirst: false }).order("posted_at", { ascending: false, nullsFirst: false })
      : p.sort === "score"
      ? list.order("score", { ascending: false, nullsFirst: false }).order("posted_at", { ascending: false, nullsFirst: false })
      : listing
        ? list.order("removed_at", { ascending: false })
        : list.order("posted_at", { ascending: false, nullsFirst: false });
  list = list.range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  const [res, removedCount, restrictedCount] = await Promise.all([
    list,
    supabase.from("jobs").select("id", { count: "exact", head: true }).not("removed_at", "is", null),
    apply(supabase.from("discover_jobs").select("id", { count: "exact", head: true }) as Q, { skipLocation: true }).eq(
      "location_type",
      "remote_restricted",
    ),
  ]);

  return {
    jobs: (res.data ?? []) as unknown as DiscoverJob[],
    total: res.count ?? 0,
    error: res.error?.message ?? null,
    page,
    removedCount: removedCount.count ?? 0,
    restrictedCount: restrictedCount.count ?? 0,
    showRestricted,
    listingRemoved: listing,
  };
}
