import { z } from "zod";
import type { Profile } from "@/lib/scoring/prompt";

export const MAX_EDITS = 8;

export type BulletEdit = {
  experience_index: number;
  bullet_index: number | null;
  action: "edit" | "add" | "remove";
  original: string | null;
  suggested: string | null;
  why: string;
  accepted: boolean;
  /** Set when the suggestion contains a figure that isn't anywhere in the base resume. */
  warning?: string | null;
};

export const TAILOR_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "bullet_edits", "cover_note"],
  properties: {
    summary: { type: "string", description: "2–3 sentence professional summary aimed at this role" },
    bullet_edits: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["experience_index", "bullet_index", "action", "suggested", "why"],
        properties: {
          experience_index: { type: "integer" },
          bullet_index: { anyOf: [{ type: "integer" }, { type: "null" }] },
          action: { type: "string", enum: ["edit", "add", "remove"] },
          suggested: { anyOf: [{ type: "string" }, { type: "null" }] },
          why: { type: "string" },
        },
      },
    },
    cover_note: { type: "string", description: "under 170 words, plain text, signed with the first name" },
  },
} as const;

export const TailorOutput = z.object({
  summary: z.string().trim().min(1).max(900),
  bullet_edits: z.array(
    z.object({
      experience_index: z.number().int(),
      bullet_index: z.number().int().nullable(),
      action: z.enum(["edit", "add", "remove"]),
      suggested: z.string().trim().max(400).nullable(),
      why: z.string().trim().max(300),
    }),
  ),
  cover_note: z.string().trim().min(1).max(2500),
});
export type TailorOutput = z.infer<typeof TailorOutput>;

export const TAILOR_SYSTEM = `You tailor one candidate's resume to a specific role. The candidate reviews every change.

Rules:
- Suggest targeted edits to the existing bullets, not a rewrite: at most ${MAX_EDITS} edits in total, only where they make the fit clearer. Leave strong, relevant bullets alone.
- An edit may reorder emphasis, use the role's vocabulary, or bring a relevant detail forward. "add" is only for a point the candidate's own record supports (it must restate something already in the resume, more specifically for this role). "remove" is for a bullet that distracts from this role.
- Never invent facts: no new numbers, employers, titles, tools, dates or results. Every figure in a suggestion must already appear in the resume.
- Bullets: one line, under 25 words, start with a verb, no first person, no buzzwords.
- summary: 2–3 sentences in the third person without a name, specific to this role.
- cover_note: a short note to the hiring team, under 170 words, plain text, no "I hope this finds you well", no flattery; why this role, two concrete proofs from the record, and a simple close. Sign with the first name.
- why: one short line on what each edit does for this role.
Indexes refer to the numbered experience entries and bullets as given.`;

export function resumeText(p: Profile): string {
  return p.experience
    .map((e, i) => `[${i}] ${e.title}, ${e.company}${e.company_blurb ? ` (${e.company_blurb})` : ""}, ${e.start} to ${e.end ?? "present"}\n${e.bullets.map((b, j) => `  [${i}.${j}] ${b}`).join("\n")}`)
    .join("\n");
}

export function buildTailorMessage(p: Profile, role: { company: string; title: string; description: string | null; research?: { company_summary: string; requirements: string[]; resume_angle: string } | null }) {
  return `<resume>
Name: ${p.full_name}${p.headline ? `, ${p.headline}` : ""}
${p.summary ? `Current summary: ${p.summary}\n` : ""}Experience:
${resumeText(p)}
Education: ${p.education.map((e) => `${e.degree}, ${e.school} (${e.start}–${e.end})`).join("; ")}
Skills: ${p.skills.join(", ")}
Industries: ${p.industries.join(", ")}
</resume>

<role>
${role.title} at ${role.company}
${role.research ? `Company: ${role.research.company_summary}\nKey requirements: ${role.research.requirements.join("; ")}\nSuggested angle: ${role.research.resume_angle}\n` : ""}${role.description ? `Posting:\n${role.description.slice(0, 10_000)}` : ""}
</role>

Tailor the resume for this role.`;
}

/** Numbers like 8B, $1.6M, 10, 30% in a text. */
const figures = (t: string) => (t.match(/\d+(?:[.,]\d+)?\s*[kmb%]?/gi) ?? []).map((x) => x.replace(/[\s,]/g, "").toLowerCase());

/**
 * Keeps only edits that point at real bullets, fills `original` from the base resume (never from the model),
 * caps the count, and flags any suggestion that adds a figure not found in the resume (unticked by default).
 */
export function normalizeEdits(raw: TailorOutput["bullet_edits"], p: Profile): BulletEdit[] {
  const known = new Set(figures(JSON.stringify(p)));
  const out: BulletEdit[] = [];
  const seen = new Set<string>();
  for (const e of raw) {
    const exp = p.experience[e.experience_index];
    if (!exp) continue;
    if (e.action === "add") {
      if (!e.suggested) continue;
    } else {
      if (e.bullet_index === null || !exp.bullets[e.bullet_index]) continue;
      if (e.action === "edit" && (!e.suggested || e.suggested === exp.bullets[e.bullet_index])) continue;
      const key = `${e.experience_index}.${e.bullet_index}`;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    const unknown = e.suggested ? figures(e.suggested).filter((f) => !known.has(f)) : [];
    out.push({
      experience_index: e.experience_index,
      bullet_index: e.action === "add" ? null : e.bullet_index,
      action: e.action,
      original: e.action === "add" ? null : exp.bullets[e.bullet_index!],
      suggested: e.action === "remove" ? null : e.suggested,
      why: e.why,
      accepted: unknown.length === 0,
      warning: unknown.length ? `Adds ${unknown.join(", ")}, which isn't in your resume. Check it before keeping.` : null,
    });
    if (out.length >= MAX_EDITS) break;
  }
  return out;
}

export type ResumeDoc = {
  name: string;
  headline: string | null;
  location: string | null;
  links: Record<string, string>;
  summary: string;
  experience: { title: string; company: string; blurb: string | null; dates: string; bullets: string[] }[];
  education: string[];
  skills: string[];
};

const fmtMonth = (ym: string | null) => {
  if (!ym) return "Present";
  const [y, m] = ym.split("-");
  return m ? `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1]} ${y}` : y;
};

/** The base resume with the accepted edits applied. */
export function applyEdits(p: Profile & { links?: Record<string, string> | null }, summary: string, edits: BulletEdit[]): ResumeDoc {
  const experience = p.experience.map((e, i) => {
    const bullets: (string | null)[] = [...e.bullets];
    for (const ed of edits.filter((x) => x.accepted && x.experience_index === i && x.action !== "add")) {
      if (ed.bullet_index === null) continue;
      bullets[ed.bullet_index] = ed.action === "remove" ? null : ed.suggested;
    }
    const added = edits.filter((x) => x.accepted && x.experience_index === i && x.action === "add").map((x) => x.suggested!);
    return {
      title: e.title,
      company: e.company,
      blurb: e.company_blurb ?? null,
      dates: `${fmtMonth(e.start)} – ${fmtMonth(e.end)}`,
      bullets: [...bullets.filter((b): b is string => !!b), ...added],
    };
  });
  return {
    name: p.full_name,
    headline: p.headline,
    location: p.base_location,
    links: Object.fromEntries(Object.entries(p.links ?? {}).filter(([, v]) => typeof v === "string" && v)),
    summary,
    experience,
    education: p.education.map((e) => `${e.degree}, ${e.school}, ${e.start}–${e.end}`),
    skills: p.skills,
  };
}
