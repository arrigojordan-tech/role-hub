import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { ResearchResult } from "@/lib/research/prompt";
import { funnelStats } from "@/lib/pipeline/funnel";
export { FUNNEL, type FunnelStats } from "@/lib/pipeline/funnel";


export type ContactLite = { id: string; full_name: string; email: string | null; position: string | null; company: string | null; linkedin_url: string | null };

export type AppRow = {
  id: string;
  job_id: string | null;
  company_name: string;
  role_title: string;
  url: string | null;
  stage: string;
  channel: string | null;
  origin: string;
  score: number | null;
  tier: "strong" | "possible" | "weak" | null;
  comp_text: string | null;
  applied_at: string | null;
  last_contact_at: string | null;
  last_reply_at: string | null;
  next_step: string | null;
  next_step_at: string | null;
  interview_at: string | null;
  rejection_reason: string | null;
  notes: string | null;
  research: ResearchResult | null;
  research_at: string | null;
  created_at: string;
  updated_at: string;
  contact: ContactLite | null;
  intro_contact: ContactLite | null;
};

const CONTACT = "id, full_name, email, position, company, linkedin_url";
export const APP_COLS = `id, job_id, company_name, role_title, url, stage, channel, origin, score, tier, comp_text, applied_at,
  last_contact_at, last_reply_at, next_step, next_step_at, interview_at, rejection_reason, notes, research, research_at, created_at, updated_at,
  contact:contacts!applications_contact_id_fkey(${CONTACT}), intro_contact:contacts!applications_intro_contact_id_fkey(${CONTACT})`;

export type ToApplyTab = "to_apply" | "applied" | "intro";

/** To apply: saved roles split into "To apply" and "I can intro" (an intro contact is chosen or you know someone there). */
export async function getToApply(tab: ToApplyTab) {
  const supabase = await createClient();
  const [savedRes, appliedRes, matchesRes] = await Promise.all([
    supabase.from("applications").select(APP_COLS).eq("stage", "saved").order("score", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }),
    supabase.from("applications").select(APP_COLS).eq("stage", "applied").order("applied_at", { ascending: false, nullsFirst: false }),
    supabase.from("contact_matches").select("application_id, contact_id, full_name, position, email, linkedin_url").eq("stage", "saved"),
  ]);
  for (const r of [savedRes, appliedRes, matchesRes]) if (r.error) throw new Error(r.error.message);

  const matches = new Map<string, { contact_id: string; full_name: string; position: string | null }[]>();
  for (const m of matchesRes.data ?? []) {
    const list = matches.get(m.application_id) ?? [];
    list.push({ contact_id: m.contact_id, full_name: m.full_name, position: m.position });
    matches.set(m.application_id, list);
  }
  const saved = (savedRes.data ?? []) as unknown as AppRow[];
  const intro = saved.filter((a) => a.intro_contact || matches.has(a.id));
  const plain = saved.filter((a) => !a.intro_contact && !matches.has(a.id));
  const applied = (appliedRes.data ?? []) as unknown as AppRow[];
  const rows = tab === "applied" ? applied : tab === "intro" ? intro : plain;
  return {
    rows,
    counts: { to_apply: plain.length, intro: intro.length, applied: applied.length },
    matches: Object.fromEntries(matches),
  };
}

export async function getContactsLite(): Promise<ContactLite[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("contacts").select(CONTACT).order("full_name").limit(5000);
  if (error) throw new Error(error.message);
  return (data ?? []) as ContactLite[];
}

export async function getPipeline(opts: { stage?: string; q?: string }) {
  const supabase = await createClient();
  let query = supabase.from("applications").select(APP_COLS);
  if (opts.stage && opts.stage !== "all") query = query.eq("stage", opts.stage);
  if (opts.q) {
    const q = opts.q.replace(/[%,()]/g, " ").trim();
    if (q) query = query.or(`company_name.ilike.%${q}%,role_title.ilike.%${q}%,notes.ilike.%${q}%`);
  }
  const [rowsRes, allRes, eventsRes] = await Promise.all([
    query.order("updated_at", { ascending: false }).limit(500),
    supabase.from("applications").select("id, stage, last_reply_at"),
    supabase.from("application_events").select("application_id, from_stage, to_stage").eq("kind", "stage_change"),
  ]);
  for (const r of [rowsRes, allRes, eventsRes]) if (r.error) throw new Error(r.error.message);
  const all = allRes.data ?? [];
  const counts: Record<string, number> = { all: all.length };
  for (const a of all) counts[a.stage] = (counts[a.stage] ?? 0) + 1;
  return { rows: (rowsRes.data ?? []) as unknown as AppRow[], counts, stats: funnelStats(all, eventsRes.data ?? []) };
}

export type AppEvent = { id: string; kind: string; from_stage: string | null; to_stage: string | null; body: string | null; occurred_at: string };

export async function getApplication(id: string) {
  const supabase = await createClient();
  const [appRes, evRes, matchRes] = await Promise.all([
    supabase.from("applications").select(APP_COLS).eq("id", id).maybeSingle(),
    supabase.from("application_events").select("id, kind, from_stage, to_stage, body, occurred_at").eq("application_id", id).order("occurred_at", { ascending: false }).limit(200),
    supabase.from("contact_matches").select("contact_id, full_name, position, email, linkedin_url").eq("application_id", id),
  ]);
  if (appRes.error) throw new Error(appRes.error.message);
  if (!appRes.data) return null;
  return {
    app: appRes.data as unknown as AppRow,
    events: (evRes.data ?? []) as AppEvent[],
    matches: (matchRes.data ?? []) as { contact_id: string; full_name: string; position: string | null; email: string | null; linkedin_url: string | null }[],
  };
}

export async function getRoleChecks(limit = 12) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("role_checks")
    .select("id, input, input_kind, company_name, role_title, result, created_at, job_id")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []) as { id: string; input: string; input_kind: string; company_name: string | null; role_title: string | null; result: ResearchResult; created_at: string; job_id: string | null }[];
}
