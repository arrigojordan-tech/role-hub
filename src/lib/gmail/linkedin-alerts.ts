// Parses LinkedIn job-alert emails (the alerts you set up on LinkedIn, delivered to your own Gmail) into roles.
// Role Hub never fetches linkedin.com: everything here comes from the email itself.
import { decodeEntities } from "@/lib/sources/text";
import type { RawJob } from "@/lib/sources/types";

/** Senders LinkedIn uses for job alerts and "jobs you may be interested in" emails. */
export const LINKEDIN_ALERT_SENDERS = ["jobalerts-noreply@linkedin.com", "jobs-noreply@linkedin.com", "jobs-listings@linkedin.com"];

const JOB_URL = /https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/(?:comm\/)?jobs\/view\/(?:[^\s"'<>/?]*?-)?(\d{6,})/i;

/** Lines that are LinkedIn chrome around a job card, not its title, company or location. */
const NOISE =
  /^(view job|view all jobs|see all jobs|apply( now| with resume)?|easy apply|promoted|actively recruiting|new|be an early applicant|\d+\s+(applicants?|connections?|company alumni|school alumni)|.*\bschool alum(ni)?\b.*|.*\bconnections? work here\b.*|.*\bapplicants?\b.*|your job alert for .*|jobs? similar to .*|\d+\+? new jobs?.*|unsubscribe.*|manage (job )?alerts?.*|help|-{3,}|={3,}|·)$/i;

const clean = (s: string) => decodeEntities(decodeEntities(s)).replace(/ /g, " ").replace(/\s+/g, " ").trim();

const canonical = (id: string) => `https://www.linkedin.com/jobs/view/${id}/`;

function workplace(location: string | null): RawJob["workplace_type"] {
  if (!location) return null;
  if (/\bremote\b/i.test(location)) return "remote";
  if (/\bhybrid\b/i.test(location)) return "hybrid";
  if (/\bon-?site\b/i.test(location)) return "onsite";
  return null;
}

function toJob(id: string, title: string, company: string | null, location: string | null, sentAt: string): RawJob | null {
  title = clean(title);
  if (!title || title.length > 160 || JOB_URL.test(title)) return null;
  const loc = location ? clean(location) : null;
  const wp = workplace(loc);
  return {
    source: "email_alert",
    source_job_id: `linkedin:${id}`,
    company_name: company ? clean(company) : "Unknown company",
    title,
    url: canonical(id),
    location_raw: loc,
    ats_remote_flag: wp === "remote" ? true : wp ? false : null,
    workplace_type: wp,
    department: null,
    employment_type: null,
    comp_text: null,
    description_text: null,
    posted_at: sentAt,
  };
}

/** "Company · Location" (one line) or "Company" then "Location" (two lines). */
function companyAndLocation(lines: string[]): { company: string | null; location: string | null } {
  const l = lines.filter((x) => x && !NOISE.test(x));
  if (!l.length) return { company: null, location: null };
  const dot = l[0].split(/\s+[·•|]\s+/);
  if (dot.length >= 2) return { company: dot[0], location: dot.slice(1).join(", ") };
  return { company: l[0], location: l[1] ?? null };
}

/** Plain-text part: each card is a few lines (title, company, location) followed by "View job: <url>". */
export function parsePlain(text: string, sentAt: string): RawJob[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n").map(clean);
  const out = new Map<string, RawJob>();
  let blockStart = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(JOB_URL);
    if (!m) {
      if (/^-{3,}|^={3,}/.test(lines[i])) blockStart = i + 1;
      continue;
    }
    const before = lines.slice(Math.max(blockStart, i - 6), i).filter((x) => x && !NOISE.test(x));
    // The URL line may itself carry the title ("Growth Lead: https://…"); otherwise the card is the lines above it.
    const inline = clean(lines[i].replace(/https?:\/\/\S+/g, "").replace(/^(view job|apply)\s*:?\s*/i, "").replace(/[:\-–]\s*$/, ""));
    const card = inline && !NOISE.test(inline) ? [...before, inline] : before;
    blockStart = i + 1;
    if (!card.length || out.has(m[1])) continue;
    const take = card.slice(-3);
    const { company, location } = companyAndLocation(take.slice(1));
    const j = toJob(m[1], take[0], company, location, sentAt);
    if (j) out.set(m[1], j);
  }
  return [...out.values()];
}

/** HTML part: the title is the text of a link to /jobs/view/<id>; company and location follow it. */
export function parseHtml(html: string, sentAt: string): RawJob[] {
  const out = new Map<string, RawJob>();
  const anchors = [...html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  for (let k = 0; k < anchors.length; k++) {
    const a = anchors[k];
    const m = decodeEntities(a[1]).match(JOB_URL);
    if (!m || out.has(m[1])) continue;
    const text = clean(a[2].replace(/<[^>]+>/g, " "));
    if (!text || NOISE.test(text) || text.length < 3) continue;
    // Text between this link and the next job link: company and location lines.
    const end = anchors.slice(k + 1).find((n) => JOB_URL.test(decodeEntities(n[1])))?.index ?? html.length;
    const after = html
      .slice(a.index! + a[0].length, Math.min(end, a.index! + a[0].length + 4000))
      .replace(/<(br|\/p|\/div|\/td|\/tr|\/h\d|\/li|\/span)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .split("\n")
      .map(clean)
      .filter(Boolean);
    const { company, location } = companyAndLocation(after.slice(0, 3));
    const j = toJob(m[1], text, company, location, sentAt);
    if (j) out.set(m[1], j);
  }
  return [...out.values()];
}

/** All roles in one alert email; uses whichever part yields more complete cards. */
export function parseLinkedInAlert(parts: { plain: string | null; html: string | null }, sentAt: string): RawJob[] {
  const a = parts.html ? parseHtml(parts.html, sentAt) : [];
  const b = parts.plain ? parsePlain(parts.plain, sentAt) : [];
  const complete = (js: RawJob[]) => js.filter((j) => j.company_name !== "Unknown company").length;
  return complete(a) >= complete(b) && a.length ? a : b;
}
