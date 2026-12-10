import "server-only";
import { createClient } from "@/lib/supabase/server";

export const CONTACTS_PAGE = 100;

export type ContactRow = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  full_name: string;
  email: string | null;
  linkedin_url: string | null;
  company: string | null;
  company_norm: string | null;
  position: string | null;
  connected_on: string | null;
  source: string;
  hunter_confidence: number | null;
  notes: string | null;
};

export type ContactsFilter = "all" | "pipeline" | "email";

export async function getContacts(opts: { q?: string; filter: ContactsFilter; page: number }) {
  const supabase = await createClient();
  const cols = "id, first_name, last_name, full_name, email, linkedin_url, company, company_norm, position, connected_on, source, hunter_confidence, notes";

  // Companies in the pipeline, for the "at pipeline companies" filter.
  const { data: matches } = await supabase.from("contact_matches").select("contact_id, application_id, company_name, role_title, stage, full_name, position, email");
  const matchIds = [...new Set((matches ?? []).map((m) => m.contact_id))];

  let q = supabase.from("contacts").select(cols, { count: "exact" });
  if (opts.q) {
    const t = opts.q.replace(/[%,()]/g, " ").trim();
    if (t) q = q.or(`full_name.ilike.%${t}%,company.ilike.%${t}%,position.ilike.%${t}%,email.ilike.%${t}%`);
  }
  if (opts.filter === "email") q = q.not("email", "is", null);
  if (opts.filter === "pipeline") q = q.in("id", matchIds.length ? matchIds.slice(0, 300) : ["00000000-0000-0000-0000-000000000000"]);
  const from = (opts.page - 1) * CONTACTS_PAGE;
  const [rows, all, withEmail] = await Promise.all([
    q.order("connected_on", { ascending: false, nullsFirst: false }).order("full_name").range(from, from + CONTACTS_PAGE - 1),
    supabase.from("contacts").select("id", { count: "exact", head: true }),
    supabase.from("contacts").select("id", { count: "exact", head: true }).not("email", "is", null),
  ]);
  if (rows.error) throw new Error(rows.error.message);

  // "You know someone at X": grouped by application.
  type Person = { contact_id: string; full_name: string; position: string | null; email: string | null };
  type Group = { application_id: string; company_name: string; role_title: string; stage: string; people: Person[] };
  const byApp = new Map<string, Group>();
  for (const m of matches ?? []) {
    const g: Group = byApp.get(m.application_id) ?? { application_id: m.application_id, company_name: m.company_name, role_title: m.role_title, stage: m.stage, people: [] };
    g.people.push({ contact_id: m.contact_id, full_name: m.full_name, position: m.position, email: m.email });
    byApp.set(m.application_id, g);
  }

  return {
    rows: (rows.data ?? []) as ContactRow[],
    total: rows.count ?? 0,
    counts: { all: all.count ?? 0, email: withEmail.count ?? 0, pipeline: matchIds.length },
    knowAt: [...byApp.values()].filter((g) => !["rejected", "withdrawn"].includes(g.stage)),
  };
}

export async function getJobMatches(limit = 8) {
  const supabase = await createClient();
  const { data } = await supabase.from("contact_job_matches").select("job_id, title, company_name, url, score, tier, contacts, names").order("score", { ascending: false }).limit(limit);
  return (data ?? []) as { job_id: string; title: string; company_name: string; url: string; score: number; tier: string; contacts: number; names: string[] }[];
}

export async function getContact(id: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, full_name, email, linkedin_url, company, company_norm, position, connected_on, source, hunter_confidence, notes")
    .eq("id", id)
    .maybeSingle();
  return (data as ContactRow) ?? null;
}

export async function getHunterInfo() {
  const supabase = await createClient();
  const [s, recent] = await Promise.all([
    supabase.from("settings").select("hunter_credits_remaining, hunter_credits_checked_at").eq("id", 1).single(),
    supabase.from("hunter_searches").select("domain, company_name, created_at").order("created_at", { ascending: false }).limit(5),
  ]);
  return { credits: s.data?.hunter_credits_remaining ?? null, checkedAt: s.data?.hunter_credits_checked_at ?? null, recent: recent.data ?? [] };
}
