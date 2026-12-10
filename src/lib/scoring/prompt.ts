import { createHash } from "node:crypto";
import { z } from "zod";

/** Bump when the prompt or rules change, so cached scores are marked stale. */
export const PROMPT_VERSION = "score-v1";

/** Descriptions longer than this are cut for scoring (cost). Requirements are almost always near the top. */
export const MAX_DESCRIPTION_CHARS = 12_000;

export type Profile = {
  full_name: string;
  headline: string | null;
  base_location: string | null;
  summary: string | null;
  experience: { company: string; company_blurb?: string; title: string; start: string; end: string | null; bullets: string[] }[];
  education: { school: string; degree: string; start: string; end: string }[];
  skills: string[];
  industries: string[];
};

export type Filters = {
  accepted_locations: string[];
  min_seniority: string;
  target_functions: string[];
  target_sectors: string[];
  comp_floor: number | null;
  comp_currency: string;
};

export type ScoreJob = {
  id: string;
  title: string;
  company_name: string;
  company_type: string | null;
  location_type: string;
  location_raw: string | null;
  location_reason: string | null;
  function: string | null;
  seniority: string | null;
  comp_text: string | null;
  description_text: string | null;
};

// ---------------------------------------------------------------- Output schema

export const TIERS = ["strong", "possible", "weak"] as const;

/** JSON schema sent as output_config.format. Ranges are checked in code (zod) since schema keywords like minimum aren't enforced. */
export const SCORE_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["score", "tier", "reason", "gaps", "red_flags", "location_conflict", "below_min_seniority"],
  properties: {
    score: { type: "integer", description: "Fit from 0 to 100." },
    tier: { type: "string", enum: [...TIERS] },
    reason: { type: "string", description: "One line, under 140 characters, shown on the role card." },
    gaps: { type: "array", items: { type: "string" }, description: "What the candidate lacks for this role. Short phrases." },
    red_flags: { type: "array", items: { type: "string" }, description: "Conflicts with the hard filters or other serious concerns. Short phrases." },
    location_conflict: { type: "boolean", description: "True if the role cannot be done fully remotely from Malta (EU)." },
    below_min_seniority: { type: "boolean", description: "True if the role is below the minimum seniority." },
  },
} as const;

export const ScoreOutput = z.object({
  score: z.number().int().transform((n) => Math.max(0, Math.min(100, n))),
  tier: z.enum(TIERS),
  reason: z.string().trim().min(1).transform((s) => (s.length > 160 ? s.slice(0, 157) + "…" : s)),
  gaps: z.array(z.string().trim()).transform((a) => a.filter(Boolean).slice(0, 6)),
  red_flags: z.array(z.string().trim()).transform((a) => a.filter(Boolean).slice(0, 6)),
  location_conflict: z.boolean(),
  below_min_seniority: z.boolean(),
});
export type ScoreOutput = z.infer<typeof ScoreOutput>;

export type FinalScore = {
  score: number;
  tier: (typeof TIERS)[number];
  reason: string;
  gaps: string[];
  red_flags: string[];
  capped: boolean;
  cap_reason: string | null;
};

// ---------------------------------------------------------------- Prompt

const LOC_LABEL: Record<string, string> = {
  remote_worldwide: "Remote worldwide",
  remote_eu: "Remote EU/Europe",
  remote_restricted: "Remote, restricted to another region or timezone",
  onsite_hybrid: "Hybrid or onsite",
  unknown: "Not stated",
};
const SENIORITY_ORDER = ["ic", "senior", "manager", "lead", "head", "director", "vp", "c_level", "founder"];
const FN_LABEL: Record<string, string> = {
  growth: "Growth", bd_partnerships: "Business Development / Partnerships", retention_vip: "User / VIP Retention",
  community: "Community", gtm: "Go-to-Market",
};
const SECTOR_LABEL: Record<string, string> = {
  exchange: "crypto exchanges", perp_dex: "perp DEXs", wallet: "wallets", crypto_gaming: "crypto gaming",
  igaming: "iGaming", fintech: "fintech", trading_platform: "trading platforms",
};

function profileText(p: Profile): string {
  const exp = p.experience
    .map((e) => `- ${e.title}, ${e.company}${e.company_blurb ? ` (${e.company_blurb})` : ""}, ${e.start} to ${e.end ?? "present"}\n${e.bullets.map((b) => `  • ${b}`).join("\n")}`)
    .join("\n");
  const edu = p.education.map((e) => `- ${e.degree}, ${e.school} (${e.start}–${e.end})`).join("\n");
  return [
    `Name: ${p.full_name}`,
    p.headline && `Headline: ${p.headline}`,
    p.base_location && `Based in: ${p.base_location}`,
    p.summary && `Summary: ${p.summary}`,
    `Experience:\n${exp}`,
    edu && `Education:\n${edu}`,
    `Skills: ${p.skills.join(", ")}`,
    `Industries: ${p.industries.join(", ")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * The stable part of every scoring request (profile, filters, removal feedback). Identical across
 * a run so it can be cached.
 */
export function buildSystemPrompt(profile: Profile, f: Filters, removed: string[]): string {
  const minIdx = SENIORITY_ORDER.indexOf(f.min_seniority);
  const below = SENIORITY_ORDER.slice(0, Math.max(minIdx, 0)).join(", ") || "none";
  return `You score job postings for one candidate's private job search. Judge how well each role fits this candidate and their hard filters, and return the result in the required JSON format.

<candidate>
${profileText(profile)}
</candidate>

<hard_filters>
Location: the candidate lives in Malta (EU) and will only work fully remotely, with no hybrid work and no relocation. Acceptable: remote worldwide, or remote within the EU/Europe/EMEA. A role locked to another region (US-only, Canada-only, specific US states, UK-only, APAC), one that requires work authorisation the candidate lacks, or one that requires working hours overlapping a non-European timezone (for example US Eastern or Pacific business hours) conflicts with this. A list of specific European countries that does not include Malta is a soft concern, not a conflict: mention it in red_flags but do not set location_conflict.
Minimum seniority: ${f.min_seniority} and above (Lead, Head, Manager, Director, VP and founder-level roles qualify). Below the minimum: ${below}. Judge seniority from the actual scope and title, not keywords alone: an "Assistant Manager" or "Associate" role is below Manager; an "Account Manager" handling a book of clients without managing people is borderline, so weigh scope.
Target functions: ${f.target_functions.map((k) => FN_LABEL[k] ?? k).join(", ")}.
Target sectors: ${f.target_sectors.map((k) => SECTOR_LABEL[k] ?? k).join(", ")}.
${f.comp_floor ? `Compensation floor: ${f.comp_floor.toLocaleString()} ${f.comp_currency} per year base. Flag stated pay clearly below it.` : "Compensation floor: none set."}
</hard_filters>

${removed.length ? `<removed_roles>
The candidate removed these roles from their feed, with their reasons. Treat the reasons as preferences and lower the score of roles that share the same problem.
${removed.map((r) => `- ${r}`).join("\n")}
</removed_roles>

` : ""}<scoring>
score: 0–100 for overall fit. tier must match the score: strong 75–100, possible 50–74, weak 0–49.
- strong: a target function at the right level, in or near a target sector, where the candidate's track record (growth ownership, VIP/retention, BD and affiliates, community, crypto trading and gaming) is directly relevant, with no hard-filter conflict.
- possible: a credible fit with real gaps, such as an adjacent function, an adjacent sector, or a stretch in level.
- weak: an off-target function, a poor match to experience, or any hard-filter conflict.
reason: one plain sentence, under 140 characters, naming the deciding factor. Write it for the candidate, without hype.
gaps: concrete requirements in the posting the candidate does not show (for example "5+ years managing a team of 20", "native Korean", "institutional sales"). Empty if none.
red_flags: hard-filter conflicts and other serious concerns (location or timezone limits, seniority below the minimum, function or sector outside the targets, pay below the floor). Empty if none.
location_conflict: true only when the role cannot be done fully remotely from Malta under the location rule above. Use the posting text as well as the location line.
below_min_seniority: true when the role sits below the minimum seniority.
Base every judgement on the posting. When the posting is silent on something, do not assume a problem.
</scoring>`;
}

export function buildJobMessage(job: ScoreJob): string {
  const desc = (job.description_text ?? "").trim();
  const cut = desc.length > MAX_DESCRIPTION_CHARS ? desc.slice(0, MAX_DESCRIPTION_CHARS) + "\n[Description shortened]" : desc;
  return `<job>
Title: ${job.title}
Company: ${job.company_name}${job.company_type ? ` (${SECTOR_LABEL[job.company_type] ?? job.company_type})` : ""}
Location as listed: ${job.location_raw ?? "not stated"}
Location reading: ${LOC_LABEL[job.location_type] ?? job.location_type}${job.location_reason ? ` (${job.location_reason})` : ""}
${job.comp_text ? `Compensation: ${job.comp_text}\n` : ""}
Description:
${cut || "(no description provided)"}
</job>

Score this role.`;
}

// ---------------------------------------------------------------- Rules applied in code

export const tierFor = (score: number): FinalScore["tier"] => (score >= 75 ? "strong" : score >= 50 ? "possible" : "weak");

/**
 * Enforces the hard caps regardless of what the model returned: a location restriction that conflicts
 * with an EU base, or seniority below the minimum, caps the role at Weak with the reason shown on the card.
 * The tier always follows the final score.
 */
export function applyHardCaps(out: ScoreOutput, job: Pick<ScoreJob, "location_type" | "location_reason">): FinalScore {
  const caps: string[] = [];
  if (job.location_type === "remote_restricted" || job.location_type === "onsite_hybrid") {
    caps.push(job.location_type === "onsite_hybrid" ? "Not fully remote" : `Remote, restricted${job.location_reason ? `: ${job.location_reason.replace(/^(Location|Description|Timezone): /, "")}` : ""}`);
  } else if (out.location_conflict) {
    caps.push("Location conflicts with an EU base");
  }
  if (out.below_min_seniority) caps.push("Below minimum seniority");

  const capped = caps.length > 0;
  const score = capped ? Math.min(out.score, 49) : out.score;
  const red_flags = [...out.red_flags];
  for (const c of caps) if (!red_flags.some((r) => r.toLowerCase().includes(c.toLowerCase().slice(0, 12)))) red_flags.unshift(c);
  const cap_reason = capped ? `Capped at Weak: ${caps.join("; ")}` : null;
  return {
    score,
    tier: tierFor(score),
    reason: out.reason,
    gaps: out.gaps,
    red_flags,
    capped,
    cap_reason: cap_reason && cap_reason.length > 160 ? cap_reason.slice(0, 157) + "…" : cap_reason,
  };
}

/**
 * Roles that get a rule-based Weak score without a model call: they can't pass the hard filters
 * or the target functions whatever the description says.
 */
export function ruleBasedScore(job: Pick<ScoreJob, "location_type" | "function" | "location_reason">): FinalScore | null {
  if (job.location_type === "onsite_hybrid") {
    return {
      score: 5, tier: "weak", reason: "Hybrid or onsite role; you only take fully remote work.", gaps: [],
      red_flags: ["Not fully remote"], capped: true, cap_reason: `Capped at Weak: not fully remote${job.location_reason ? ` (${job.location_reason})` : ""}`.slice(0, 160),
    };
  }
  if (job.function === "engineering") {
    return {
      score: 5, tier: "weak", reason: "Engineering role, outside your target functions.", gaps: [],
      red_flags: ["Function outside targets"], capped: false, cap_reason: null,
    };
  }
  return null;
}

/** Cache key: same inputs, same score. Removal reasons are excluded so one removal doesn't invalidate every score. */
export function inputHash(profile: Profile, f: Filters, job: ScoreJob): string {
  const h = createHash("sha256");
  h.update(PROMPT_VERSION);
  h.update(JSON.stringify([profile.headline, profile.summary, profile.experience, profile.skills, profile.industries]));
  h.update(JSON.stringify([f.accepted_locations, f.min_seniority, f.target_functions, f.target_sectors, f.comp_floor, f.comp_currency]));
  h.update(JSON.stringify([job.title, job.company_name, job.company_type, job.location_type, job.location_raw, job.comp_text, job.description_text]));
  return h.digest("hex").slice(0, 32);
}
