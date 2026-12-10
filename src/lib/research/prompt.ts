import { z } from "zod";
import { TIERS } from "@/lib/scoring/prompt";

/** What the user pasted into Check a role. */
export type InputKind = "job_url" | "careers_page" | "company_site" | "x" | "linkedin" | "company_name";

const ATS_HOSTS = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|recruitee\.com|bamboohr\.com|teamtailor\.com|breezy\.hr|personio\.\w+|workday(jobs)?\.com|myworkdayjobs\.com)$/i;

export function normalizeInput(raw: string): { input: string; url: URL | null } {
  const input = raw.trim().replace(/\s+/g, " ");
  if (!input) return { input, url: null };
  const looksLikeUrl = /^https?:\/\//i.test(input) || /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(input);
  if (!looksLikeUrl || input.includes(" ")) return { input, url: null };
  try {
    const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return { input, url: null };
    return { input: url.toString(), url };
  } catch {
    return { input, url: null };
  }
}

export function detectInputKind(url: URL | null): InputKind {
  if (!url) return "company_name";
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname.toLowerCase();
  if (host === "linkedin.com" || host.endsWith(".linkedin.com")) return "linkedin";
  if (host === "x.com" || host === "twitter.com") return "x";
  if (ATS_HOSTS.test(host)) {
    // A board root (jobs.lever.co/acme) is a careers page; anything deeper is one posting.
    const parts = path.split("/").filter(Boolean);
    return parts.length >= 2 || /\/jobs?\/\w/.test(path) ? "job_url" : "careers_page";
  }
  if (/\/(jobs?|careers?|positions?|openings?|vacanc)[^/]*\/[^/]+/.test(path)) return "job_url";
  if (/(^|\/)(jobs?|careers?|join(-us)?|work-with-us|hiring)(\/|$)/.test(path) || /^(jobs|careers)\./.test(host)) return "careers_page";
  return "company_site";
}

/** Hiring-contact names come from public pages; LinkedIn is never fetched (search snippets only). */
export const BLOCKED_DOMAINS = ["linkedin.com"];

const nullableString = (description?: string) => ({ anyOf: [{ type: "string" }, { type: "null" }], ...(description ? { description } : {}) });

export const RESEARCH_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "company_name", "role_title", "company_summary", "requirements", "location_type", "location_note",
    "score", "tier", "reason", "gaps", "red_flags", "location_conflict", "below_min_seniority",
    "hiring_contacts", "resume_angle", "posting_url", "sources",
  ],
  properties: {
    company_name: { type: "string" },
    role_title: nullableString("null when no specific role was found"),
    company_summary: { type: "string", description: "2–4 sentences: what the company does, stage, size, reputation" },
    requirements: { type: "array", items: { type: "string" } },
    location_type: { type: "string", enum: ["remote_worldwide", "remote_eu", "remote_restricted", "onsite_hybrid", "unknown"] },
    location_note: nullableString(),
    score: { type: "integer" },
    tier: { type: "string", enum: [...TIERS] },
    reason: { type: "string" },
    gaps: { type: "array", items: { type: "string" } },
    red_flags: { type: "array", items: { type: "string" } },
    location_conflict: { type: "boolean" },
    below_min_seniority: { type: "boolean" },
    hiring_contacts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "title", "why", "confidence", "source_url"],
        properties: {
          name: { type: "string" },
          title: nullableString(),
          why: { type: "string", description: "why this person is likely the hiring manager or recruiter" },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
          source_url: nullableString(),
        },
      },
    },
    resume_angle: { type: "string", description: "which parts of the candidate's record to lead with for this role, 2–3 sentences" },
    posting_url: nullableString("direct link to the job posting if found"),
    sources: { type: "array", items: { type: "string" }, description: "URLs actually used" },
  },
} as const;

const s = (max: number) => z.string().trim().transform((v) => (v.length > max ? v.slice(0, max - 1) + "…" : v));
const list = (max: number) => z.array(s(300)).transform((a) => a.filter(Boolean).slice(0, max));

export const ResearchOutput = z.object({
  company_name: s(120),
  role_title: s(200).nullable(),
  company_summary: s(1200),
  requirements: list(12),
  location_type: z.enum(["remote_worldwide", "remote_eu", "remote_restricted", "onsite_hybrid", "unknown"]),
  location_note: s(200).nullable(),
  score: z.number().transform((n) => Math.max(0, Math.min(100, Math.round(n)))),
  tier: z.enum(TIERS),
  reason: s(160),
  gaps: list(8),
  red_flags: list(8),
  location_conflict: z.boolean(),
  below_min_seniority: z.boolean(),
  hiring_contacts: z
    .array(
      z.object({
        name: s(120),
        title: s(160).nullable(),
        why: s(300),
        confidence: z.enum(["high", "medium", "low"]),
        source_url: z.string().nullable(),
      }),
    )
    .transform((a) => a.slice(0, 5)),
  resume_angle: s(800),
  posting_url: z.string().nullable(),
  sources: z.array(z.string()).transform((a) => [...new Set(a)].slice(0, 12)),
});
export type ResearchOutput = z.infer<typeof ResearchOutput>;

/** Stored in role_checks.result and applications.research. Score fields are after the hard caps. */
export type ResearchResult = Omit<ResearchOutput, "location_conflict" | "below_min_seniority"> & {
  capped: boolean;
  cap_reason: string | null;
};

const KIND_HINT: Record<InputKind, string> = {
  job_url: "This is a link to one job posting. Fetch it and research that role and its company.",
  careers_page: "This is a careers page. Fetch it, pick the open role that best fits the candidate's targets, and research that role and the company. If nothing fits, say so in reason and set role_title to the closest role or null.",
  company_site: "This is a company website. Find the company's careers page and open roles, pick the role that best fits the candidate's targets, and research it. If there is no fitting open role, research the company and set role_title to null.",
  x: "This is an X (Twitter) link, usually a hiring post. Pages on x.com often can't be fetched; use web search to find the role it refers to and its official posting.",
  linkedin: "This is a LinkedIn link. Do not fetch LinkedIn. Use the company and role named in the link text (if any) and web search to find the official posting on the company's own site or ATS.",
  company_name: "This is a company name (possibly with a role). Find the company, its careers page and open roles, pick the role that best fits the candidate's targets, and research it. If there is no fitting open role, research the company and set role_title to null.",
};

/** Appended to the scoring system prompt so research and Discover score the same way. */
export const RESEARCH_INSTRUCTIONS = `<research_task>
For research requests you also investigate the company and role on the web before scoring, using web_search and web_fetch (at most a handful of searches). Never fetch linkedin.com; you may use what search results show about it.
When done, call submit_research exactly once with:
- company_summary: what the company does, its product, stage and size, and anything notable (funding, regulation, recent news), in 2–4 sentences.
- requirements: the role's main requirements as short phrases.
- location_type and location_note: how the posting describes location, read with the location rule above.
- score, tier, reason, gaps, red_flags, location_conflict, below_min_seniority: exactly as in the scoring rules above.
- hiring_contacts: up to 3 people likely to be the hiring manager or recruiter for this role (for example the head of the function, a talent partner named on the posting or the team page). Only real people found in sources, with the source URL; never invent names. Empty if none found.
- resume_angle: what to lead with from the candidate's record for this role, specifically.
- posting_url and sources: the URLs you actually used.
Facts must come from the pages you read. Say when something could not be confirmed.
</research_task>`;

export function buildResearchMessage(input: string, kind: InputKind, known?: { title: string; company: string; description: string } | null): string {
  return `<request>
Input: ${input}
${KIND_HINT[kind]}
</request>${
    known
      ? `

<posting_from_database>
This posting is already in the candidate's job database; use it instead of fetching the posting itself (you may still research the company).
Title: ${known.title}
Company: ${known.company}
${known.description}
</posting_from_database>`
      : ""
  }

Research this and call submit_research.`;
}
