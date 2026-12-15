// JSON job-board APIs (feeds.kind). Each returns recent remote roles from many companies.
// Remotive and RemoteOK ask for a link back and a mention as the source: Discover shows "via <board>" and links to the
// board's own posting URL.
import type { BoardKind, RawJob } from "./types";
import { htmlToText } from "./text";
import { periodFrom } from "./salary";

const UA = "RoleHub/1.0 (private job search)";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET JSON; on 429 (rate limited) waits and retries twice before giving up. */
async function getJson<T>(url: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(25_000), cache: "no-store" });
    if (res.status === 429 && attempt < 2) {
      const retryAfter = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 20) * 1000 : 5_000 * (attempt + 1));
      continue;
    }
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    return (await res.json()) as T;
  }
}

const iso = (v: string | number | null | undefined) => {
  if (v == null || v === "") return null;
  const d = typeof v === "number" ? new Date(v < 1e12 ? v * 1000 : v) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const base = (j: Partial<RawJob> & Pick<RawJob, "source_job_id" | "company_name" | "title">): RawJob => ({
  source: "board",
  url: null,
  location_raw: "Remote",
  ats_remote_flag: true,
  workplace_type: "remote",
  department: null,
  employment_type: null,
  comp_text: null,
  description_text: null,
  posted_at: null,
  salary: null,
  ...j,
});

// ---------------------------------------------------------------- Remotive
type Remotive = { jobs: { id: number; url: string; title: string; company_name: string; category?: string; job_type?: string; publication_date?: string; candidate_required_location?: string; salary?: string; description?: string }[] };
async function remotive(url: string): Promise<RawJob[]> {
  const d = await getJson<Remotive>(url);
  return d.jobs.map((j) =>
    base({
      source_job_id: String(j.id),
      company_name: j.company_name,
      title: j.title,
      url: j.url,
      location_raw: `Remote: ${j.candidate_required_location || "Worldwide"}`,
      department: j.category ?? null,
      employment_type: j.job_type?.replace(/_/g, " ") ?? null,
      comp_text: j.salary?.trim() || null,
      description_text: htmlToText(j.description)?.slice(0, 20_000) ?? null,
      posted_at: iso(j.publication_date),
    }),
  );
}

// ---------------------------------------------------------------- RemoteOK
type RemoteOk = { id?: string; legal?: string; position?: string; company?: string; url?: string; location?: string; tags?: string[]; date?: string; description?: string; salary_min?: number; salary_max?: number }[];
async function remoteok(url: string): Promise<RawJob[]> {
  const d = await getJson<RemoteOk>(url);
  return d
    .filter((j) => j.id && j.position && j.company)
    .map((j) =>
      base({
        source_job_id: j.id!,
        company_name: j.company!.trim(),
        title: j.position!.trim(),
        url: j.url ?? null,
        location_raw: j.location?.trim() ? `Remote: ${j.location.trim()}` : "Remote",
        department: j.tags?.[0] ?? null,
        description_text: htmlToText(j.description)?.slice(0, 20_000) ?? null,
        posted_at: iso(j.date),
        salary: j.salary_min ? { min: j.salary_min, max: j.salary_max || j.salary_min, currency: "USD", period: "year" } : null,
      }),
    );
}

// ---------------------------------------------------------------- Himalayas (search API, 20 per page)
type Himalayas = { jobs: { guid: string; title: string; companyName: string; applicationLink?: string; employmentType?: string; minSalary?: number | null; maxSalary?: number | null; currency?: string | null; salaryPeriod?: string | null; locationRestrictions?: string[]; parentCategories?: string[]; description?: string; pubDate?: number }[] };

/** Himalayas lists every allowed country; summarise so the location classifier sees "Europe" or "Worldwide". */
export function himalayasLocation(countries: string[] | undefined): string {
  const c = countries ?? [];
  if (c.length === 0) return "Remote: Worldwide";
  if (c.length >= 25 && c.includes("Malta")) return `Remote: Europe and more (${c.length} countries, incl. Malta)`;
  return `Remote: ${c.slice(0, 12).join(", ")}${c.length > 12 ? ` +${c.length - 12} more` : ""}`;
}
const HIMALAYAS_PAGES = 3;
async function himalayas(url: string): Promise<RawJob[]> {
  const out: RawJob[] = [];
  for (let page = 1; page <= HIMALAYAS_PAGES; page++) {
    if (page > 1) await sleep(1_000); // Himalayas rate-limits bursts.
    const d = await getJson<Himalayas>(`${url}${url.includes("?") ? "&" : "?"}page=${page}`);
    for (const j of d.jobs) {
      out.push(
        base({
          source_job_id: j.guid,
          company_name: j.companyName,
          title: j.title,
          url: j.applicationLink?.replace(/\?utm_source=api$/, "") ?? j.guid,
          location_raw: himalayasLocation(j.locationRestrictions),
          department: j.parentCategories?.[0] ?? null,
          employment_type: j.employmentType ?? null,
          description_text: htmlToText(j.description)?.slice(0, 20_000) ?? null,
          posted_at: iso(j.pubDate),
          salary: j.minSalary && j.currency ? { min: j.minSalary, max: j.maxSalary ?? j.minSalary, currency: j.currency.toUpperCase(), period: periodFrom(j.salaryPeriod) ?? "year" } : null,
        }),
      );
    }
    if (d.jobs.length < 20) break;
  }
  return out;
}

// ---------------------------------------------------------------- Jobicy
type Jobicy = { jobs: { id: number; url: string; jobTitle: string; companyName: string; jobIndustry?: string[]; jobType?: string[]; jobGeo?: string; jobDescription?: string; pubDate?: string; salaryMin?: number; salaryMax?: number; salaryCurrency?: string; salaryPeriod?: string }[] };
async function jobicy(url: string): Promise<RawJob[]> {
  const d = await getJson<Jobicy>(url);
  return (d.jobs ?? []).map((j) =>
    base({
      source_job_id: String(j.id),
      company_name: j.companyName,
      title: j.jobTitle,
      url: j.url,
      location_raw: `Remote: ${j.jobGeo || "Anywhere"}`,
      department: j.jobIndustry?.[0] ?? null,
      employment_type: j.jobType?.[0] ?? null,
      description_text: htmlToText(j.jobDescription)?.slice(0, 20_000) ?? null,
      posted_at: iso(j.pubDate),
      salary: j.salaryMin && j.salaryCurrency ? { min: j.salaryMin, max: j.salaryMax ?? j.salaryMin, currency: j.salaryCurrency.toUpperCase(), period: periodFrom(j.salaryPeriod) ?? "year" } : null,
    }),
  );
}

// ---------------------------------------------------------------- Working Nomads
type WorkingNomads = { url: string; title: string; company_name: string; category_name?: string; location?: string; description?: string; pub_date?: string }[];
async function workingnomads(url: string): Promise<RawJob[]> {
  const d = await getJson<WorkingNomads>(url);
  return d.map((j) =>
    base({
      source_job_id: j.url,
      company_name: j.company_name,
      title: j.title,
      url: j.url,
      location_raw: `Remote: ${j.location?.trim() || "Anywhere"}`,
      department: j.category_name ?? null,
      description_text: htmlToText(j.description)?.slice(0, 20_000) ?? null,
      posted_at: iso(j.pub_date),
    }),
  );
}

const FETCHERS: Record<BoardKind, (url: string) => Promise<RawJob[]>> = { remotive, remoteok, himalayas, jobicy, workingnomads };
export const BOARD_KINDS = Object.keys(FETCHERS) as BoardKind[];

export function fetchBoard(kind: BoardKind, url: string): Promise<RawJob[]> {
  return FETCHERS[kind](url);
}

/** The board an API URL belongs to, so Sources can take a pasted URL without asking for its kind. */
export function boardKindFromUrl(url: string): BoardKind | null {
  const host = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  })();
  if (host === "remotive.com" && url.includes("/api/")) return "remotive";
  if (host === "remoteok.com" && url.includes("/api")) return "remoteok";
  if (host === "himalayas.app" && url.includes("/jobs/api")) return "himalayas";
  if (host === "jobicy.com" && url.includes("/api/")) return "jobicy";
  if (host === "workingnomads.com" && url.includes("/api/")) return "workingnomads";
  return null;
}
