import type { AtsType, RawJob } from "./types";
import { htmlToText } from "./text";
import { periodFrom } from "./salary";

const UA = "RoleHub/1.0 (private job search)";
const TIMEOUT_MS = 20_000;

export class NotFoundError extends Error {}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { "user-agent": UA, accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (res.status === 404) throw new NotFoundError(`404 ${url}`);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return (await res.json()) as T;
}

const workplace = (v: unknown): RawJob["workplace_type"] => {
  const s = String(v ?? "").toLowerCase();
  if (s.includes("remote")) return "remote";
  if (s.includes("hybrid")) return "hybrid";
  if (s.includes("onsite") || s.includes("on-site") || s.includes("in_office") || s.includes("office")) return "onsite";
  return null;
};
const uniqJoin = (xs: (string | null | undefined)[]) =>
  [...new Set(xs.map((x) => x?.trim()).filter(Boolean) as string[])].join(" | ") || null;

// ---------------------------------------------------------------- Greenhouse

type GhJob = {
  id: number;
  title: string;
  absolute_url: string;
  location?: { name?: string };
  offices?: { name?: string; location?: string | null }[];
  departments?: { name?: string }[];
  content?: string;
  updated_at?: string;
  first_published?: string;
  company_name?: string;
  metadata?: { name?: string; value?: unknown }[] | null;
};

export async function fetchGreenhouse(token: string, companyName: string): Promise<RawJob[]> {
  const data = await getJson<{ jobs: GhJob[] }>(
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=true`,
  );
  return data.jobs.map((j) => {
    const loc = uniqJoin([j.location?.name]);
    const offices = uniqJoin((j.offices ?? []).map((o) => o.name));
    const meta = (j.metadata ?? []).map((m) => `${m.name}: ${String(m.value ?? "")}`).join(" ");
    return {
      source: "greenhouse",
      source_job_id: String(j.id),
      company_name: companyName,
      title: j.title.trim(),
      url: j.absolute_url,
      location_raw: offices && offices !== loc ? `${loc ?? ""} (${offices})`.trim() : loc,
      ats_remote_flag: /remote/i.test(`${loc} ${offices}`) ? true : null,
      workplace_type: workplace(/workplace|location type/i.test(meta) ? meta : loc),
      department: j.departments?.[0]?.name ?? null,
      employment_type: null,
      comp_text: null,
      description_text: htmlToText(j.content),
      posted_at: j.first_published ?? j.updated_at ?? null,
    };
  });
}

// ---------------------------------------------------------------- Lever

type LeverJob = {
  id: string;
  text: string;
  hostedUrl: string;
  createdAt?: number;
  workplaceType?: string;
  categories?: { location?: string; allLocations?: string[]; team?: string; department?: string; commitment?: string };
  descriptionPlain?: string;
  lists?: { text?: string; content?: string }[];
  additionalPlain?: string;
  salaryRange?: { min?: number; max?: number; currency?: string; interval?: string };
};

export async function fetchLever(company: string, companyName: string): Promise<RawJob[]> {
  const data = await getJson<LeverJob[]>(`https://api.lever.co/v0/postings/${encodeURIComponent(company)}?mode=json`);
  return data.map((j) => {
    const lists = (j.lists ?? []).map((l) => `${l.text ?? ""}\n${htmlToText(l.content) ?? ""}`).join("\n\n");
    const s = j.salaryRange;
    return {
      source: "lever",
      source_job_id: j.id,
      company_name: companyName,
      title: j.text.trim(),
      url: j.hostedUrl,
      location_raw: uniqJoin([j.categories?.location, ...(j.categories?.allLocations ?? [])]),
      ats_remote_flag: j.workplaceType ? j.workplaceType === "remote" : null,
      workplace_type: workplace(j.workplaceType),
      department: j.categories?.department ?? j.categories?.team ?? null,
      employment_type: j.categories?.commitment ?? null,
      comp_text: s?.min ? `${s.currency ?? ""} ${s.min.toLocaleString()}–${(s.max ?? s.min).toLocaleString()} ${s.interval ?? ""}`.trim() : null,
      salary: s?.min && s.currency ? { min: s.min, max: s.max ?? s.min, currency: s.currency.toUpperCase(), period: periodFrom(s.interval) ?? "year" } : null,
      description_text: [j.descriptionPlain, lists, j.additionalPlain].filter(Boolean).join("\n\n").slice(0, 20_000) || null,
      posted_at: j.createdAt ? new Date(j.createdAt).toISOString() : null,
    };
  });
}

// ---------------------------------------------------------------- Ashby

type AshbyJob = {
  id: string;
  title: string;
  jobUrl: string;
  location?: string;
  secondaryLocations?: { location?: string }[];
  isRemote?: boolean;
  workplaceType?: string;
  department?: string;
  team?: string;
  employmentType?: string;
  isListed?: boolean;
  publishedAt?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
  compensation?: { compensationTierSummary?: string | null };
};

export async function fetchAshby(board: string, companyName: string): Promise<RawJob[]> {
  const data = await getJson<{ jobs: AshbyJob[] }>(
    `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`,
  );
  return data.jobs
    .filter((j) => j.isListed !== false)
    .map((j) => ({
      source: "ashby",
      source_job_id: j.id,
      company_name: companyName,
      title: j.title.trim(),
      url: j.jobUrl,
      location_raw: uniqJoin([j.location, ...(j.secondaryLocations ?? []).map((l) => l.location)]),
      ats_remote_flag: typeof j.isRemote === "boolean" ? j.isRemote : null,
      workplace_type: workplace(j.workplaceType) ?? (j.isRemote ? "remote" : null),
      department: j.department ?? j.team ?? null,
      employment_type: j.employmentType ?? null,
      comp_text: j.compensation?.compensationTierSummary ?? null,
      description_text: (j.descriptionPlain ?? htmlToText(j.descriptionHtml) ?? "").slice(0, 20_000) || null,
      posted_at: j.publishedAt ?? null,
    }));
}

// ---------------------------------------------------------------- SmartRecruiters

type SrPosting = {
  id: string;
  name: string;
  releasedDate?: string;
  location?: { city?: string; country?: string; remote?: boolean; hybrid?: boolean; fullLocation?: string };
  department?: { label?: string } | null;
  typeOfEmployment?: { label?: string } | null;
};
type SrDetail = SrPosting & {
  postingUrl?: string;
  jobAd?: { sections?: Record<string, { title?: string; text?: string }> };
  compensation?: { min?: number; max?: number; currency?: string; period?: string } | null;
};

/** Descriptions need one request per posting, so only remote postings (the ones that can match) get one. */
const SR_DETAIL_LIMIT = 60;

export async function fetchSmartRecruiters(company: string, companyName: string): Promise<RawJob[]> {
  const base = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(company)}/postings`;
  const postings: SrPosting[] = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const page = await getJson<{ totalFound: number; content: SrPosting[] }>(`${base}?limit=100&offset=${offset}`);
    postings.push(...page.content);
    if (postings.length >= page.totalFound || page.content.length === 0) break;
  }
  if (postings.length === 0) throw new NotFoundError(`No postings for ${company}`);
  const details = new Map<string, SrDetail>();
  const remote = postings.filter((p) => p.location?.remote).slice(0, SR_DETAIL_LIMIT);
  for (let i = 0; i < remote.length; i += 6) {
    await Promise.all(
      remote.slice(i, i + 6).map(async (p) => {
        try {
          details.set(p.id, await getJson<SrDetail>(`${base}/${p.id}`));
        } catch {
          /* keep the list entry without a description */
        }
      }),
    );
  }
  return postings.map((p) => {
    const d = details.get(p.id);
    const loc = p.location;
    const sections = Object.values(d?.jobAd?.sections ?? {}).map((x) => `${x.title ?? ""}\n${htmlToText(x.text) ?? ""}`);
    const c = d?.compensation;
    return {
      source: "smartrecruiters",
      source_job_id: p.id,
      company_name: companyName,
      title: p.name.trim(),
      url: d?.postingUrl ?? `https://jobs.smartrecruiters.com/${encodeURIComponent(company)}/${p.id}`,
      location_raw: [loc?.remote ? "Remote" : null, loc?.fullLocation?.replace(/,\s*,/g, ",")].filter(Boolean).join(" - ") || null,
      ats_remote_flag: typeof loc?.remote === "boolean" ? loc.remote : null,
      workplace_type: loc?.hybrid ? "hybrid" : loc?.remote ? "remote" : loc ? "onsite" : null,
      department: p.department?.label ?? null,
      employment_type: p.typeOfEmployment?.label ?? null,
      comp_text: null,
      description_text: sections.join("\n\n").slice(0, 20_000) || null,
      posted_at: p.releasedDate ?? null,
      salary: c?.min && c.currency ? { min: c.min, max: c.max ?? c.min, currency: c.currency.toUpperCase(), period: periodFrom(c.period) ?? "year" } : null,
    };
  });
}

export function fetchAts(type: AtsType, token: string, companyName: string): Promise<RawJob[]> {
  switch (type) {
    case "greenhouse":
      return fetchGreenhouse(token, companyName);
    case "lever":
      return fetchLever(token, companyName);
    case "ashby":
      return fetchAshby(token, companyName);
    case "smartrecruiters":
      return fetchSmartRecruiters(token, companyName);
  }
}
