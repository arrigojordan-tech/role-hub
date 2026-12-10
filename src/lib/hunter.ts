import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Hunter.io domain search, on demand only. Each search that returns results uses one search credit. */
const BASE = process.env.HUNTER_API_BASE ?? "https://api.hunter.io";
const CACHE_DAYS = 30;

export const hunterEnabled = () => !!process.env.HUNTER_API_KEY;

export type HunterEmail = {
  value: string;
  first_name: string | null;
  last_name: string | null;
  position: string | null;
  department: string | null;
  seniority: string | null;
  confidence: number | null;
  linkedin: string | null;
};
export type HunterResult = { domain: string; organization: string | null; emails: HunterEmail[]; pattern: string | null };

async function call<T>(path: string, params: Record<string, string>): Promise<T> {
  const key = process.env.HUNTER_API_KEY;
  if (!key) throw new Error("HUNTER_API_KEY is not set");
  const res = await fetch(`${BASE}/v2/${path}?${new URLSearchParams({ ...params, api_key: key })}`);
  const json = (await res.json().catch(() => ({}))) as { data?: T; errors?: { details?: string }[] };
  if (!res.ok || !json.data) throw new Error(`Hunter: ${json.errors?.[0]?.details ?? `HTTP ${res.status}`}`);
  return json.data;
}

/** Remaining search credits; stored in settings for the counter. */
export async function refreshCredits(db: SupabaseClient): Promise<number | null> {
  const a = await call<{ requests?: { searches?: { used: number; available: number } } }>("account", {});
  const s = a.requests?.searches;
  const remaining = s ? Math.max(0, s.available - s.used) : null;
  await db.from("settings").update({ hunter_credits_remaining: remaining, hunter_credits_checked_at: new Date().toISOString() }).eq("id", 1);
  return remaining;
}

export function cleanDomain(input: string): string | null {
  const s = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : null;
}

/**
 * Searches a domain (people in HR, management and the target functions first). A search for the same
 * domain in the last 30 days is reused and costs nothing.
 */
export async function domainSearch(db: SupabaseClient, domain: string, companyName: string | null): Promise<{ result: HunterResult; cached: boolean; credits: number | null }> {
  const since = new Date(Date.now() - CACHE_DAYS * 864e5).toISOString();
  const { data: prior } = await db.from("hunter_searches").select("result").eq("domain", domain).gt("created_at", since).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (prior) {
    const { data: s } = await db.from("settings").select("hunter_credits_remaining").eq("id", 1).single();
    return { result: prior.result as HunterResult, cached: true, credits: s?.hunter_credits_remaining ?? null };
  }
  const d = await call<{ domain: string; organization: string | null; pattern: string | null; emails: HunterEmail[] }>("domain-search", {
    domain,
    limit: "20",
    type: "personal",
  });
  const rank = (e: HunterEmail) =>
    (/(talent|recruit|people|hr|human)/i.test(`${e.position} ${e.department}`) ? 0 : /(growth|business|partnership|marketing|community|vip|commercial)/i.test(`${e.position} ${e.department}`) ? 1 : e.seniority === "executive" ? 2 : 3);
  const result: HunterResult = {
    domain: d.domain,
    organization: d.organization,
    pattern: d.pattern,
    emails: (d.emails ?? []).sort((a, b) => rank(a) - rank(b) || (b.confidence ?? 0) - (a.confidence ?? 0)),
  };
  await db.from("hunter_searches").insert({ domain, company_name: companyName, result, credits_used: result.emails.length ? 1 : 0 });
  let credits: number | null = null;
  try {
    credits = await refreshCredits(db);
  } catch {}
  return { result, cached: false, credits };
}
