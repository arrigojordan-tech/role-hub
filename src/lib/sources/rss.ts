import { XMLParser } from "fast-xml-parser";
import type { RawJob } from "./types";
import { decodeEntities, htmlToText } from "./text";

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", textNodeName: "#text", removeNSPrefix: true });

type Node = Record<string, unknown>;
const text = (v: unknown): string | null => {
  if (v == null) return null;
  if (typeof v === "string" || typeof v === "number") return String(v).trim() || null;
  if (Array.isArray(v)) return text(v[0]);
  if (typeof v === "object") return text((v as Node)["#text"] ?? (v as Node)["@href"]);
  return null;
};
const arr = <T,>(v: T | T[] | undefined): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);

/** Pull the company out of common job-feed title shapes. */
export function splitTitle(title: string): { role: string; company: string | null } {
  const patterns: RegExp[] = [
    /^(.+?)\s+(?:at|@)\s+(.+)$/i, // "Head of Growth at Kraken"
    /^(.+?)\s+is hiring(?: an?)?:?\s+(.+)$/i, // "Kraken is hiring a Head of Growth" (company first)
    /^(.+?)\s+[|–—]\s+(.+)$/, // "Kraken | Head of Growth" or "Head of Growth — Kraken"
  ];
  // We Work Remotely: "Company: Role".
  const colon = title.match(/^([^:]{2,60}):\s+(.+)$/);
  if (colon && !/\b(manager|lead|head|director|engineer|developer)\b/i.test(colon[1])) return { role: colon[2].trim(), company: colon[1].trim() };
  let m = title.match(patterns[0]);
  if (m) return { role: m[1].trim(), company: m[2].trim() };
  m = title.match(patterns[1]);
  if (m) return { role: m[2].trim(), company: m[1].trim() };
  m = title.match(patterns[2]);
  if (m) {
    // The side that looks like a job title is the role.
    const roleLike = /\b(manager|lead|head|director|engineer|developer|vp|officer|specialist|associate|analyst|intern|designer|marketing|growth|business)\b/i;
    return roleLike.test(m[1]) ? { role: m[1].trim(), company: m[2].trim() } : { role: m[2].trim(), company: m[1].trim() };
  }
  return { role: title.trim(), company: null };
}

/** Parse RSS 2.0 or Atom into jobs. feedName is the fallback company. */
export function parseFeed(xml: string, feedName: string): RawJob[] {
  const doc = parser.parse(xml) as Node;
  const rss = (doc.rss as Node | undefined)?.channel as Node | undefined;
  const atom = doc.feed as Node | undefined;
  const items = arr((rss?.item ?? atom?.entry) as Node | Node[] | undefined);

  return items.flatMap((it): RawJob[] => {
    // Some feeds escape titles twice ("&amp;amp;").
    const t0 = text(it.title);
    const rawTitle = t0 ? decodeEntities(decodeEntities(t0)) : null;
    if (!rawTitle) return [];
    const link = text(it.link) ?? arr(it.link as Node[]).map((l) => text(l)).find(Boolean) ?? null;
    const id = text(it.guid) ?? text(it.id) ?? link ?? rawTitle;
    const desc = htmlToText(text(it.description) ?? text(it.content) ?? text(it.encoded) ?? text(it.summary));
    const company = text(it.company) ?? text(it.companyName) ?? text(it.author) ?? text((it.author as Node)?.name);
    const split = splitTitle(rawTitle);
    const categories = arr(it.category as unknown[]).map(text).filter(Boolean) as string[];
    const location =
      text(it.location) ??
      text(it.region) ??
      categories.find((c) => /remote|worldwide|anywhere|europe|\bus\b|usa|asia|onsite|hybrid/i.test(c)) ??
      null;
    const remote = /remote|worldwide|anywhere/i.test(`${location ?? ""} ${rawTitle}`) ? true : null;
    const date = text(it.pubDate) ?? text(it.published) ?? text(it.updated);
    const posted = date && !Number.isNaN(Date.parse(date)) ? new Date(date).toISOString() : null;
    return [
      {
        source: "rss",
        source_job_id: id.slice(0, 300),
        company_name: (company && company.length < 80 ? company : split.company) ?? feedName,
        title: company ? rawTitle.replace(new RegExp(`\\s+(at|@)\\s+${company.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"), "") : split.role,
        url: link,
        location_raw: location,
        ats_remote_flag: remote,
        workplace_type: remote ? "remote" : null,
        department: null,
        employment_type: categories.find((c) => /full[- ]?time|part[- ]?time|contract|freelance/i.test(c)) ?? null,
        comp_text: text(it.salary) ?? null,
        description_text: desc,
        posted_at: posted,
      },
    ];
  });
}

export async function fetchFeed(url: string, feedName: string): Promise<RawJob[]> {
  const res = await fetch(url, {
    headers: { "user-agent": "RoleHub/1.0 (private job search)", accept: "application/rss+xml, application/atom+xml, application/xml, text/xml" },
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return parseFeed(await res.text(), feedName);
}
