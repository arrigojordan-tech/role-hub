import type { AtsType } from "./types";

const UA = "RoleHub/1.0 (private job search)";

export type Resolution = { ats_type: AtsType; board_token: string; job_count: number } | null;

const PROBES: Record<AtsType, (t: string) => string> = {
  ashby: (t) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(t)}`,
  greenhouse: (t) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(t)}/jobs`,
  lever: (t) => `https://api.lever.co/v0/postings/${encodeURIComponent(t)}?mode=json`,
  smartrecruiters: (t) => `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(t)}/postings?limit=1`,
};

/** Returns the number of jobs on the board, or null when the board doesn't exist. */
async function probe(type: AtsType, token: string): Promise<number | null> {
  try {
    const res = await fetch(PROBES[type](token), {
      headers: { "user-agent": UA, accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const body = (await res.json()) as unknown;
    if (Array.isArray(body)) return body.length; // lever
    // SmartRecruiters answers 200 for any name; an empty one isn't a board.
    const found = (body as { totalFound?: number }).totalFound;
    if (typeof found === "number") return found > 0 ? found : null;
    const jobs = (body as { jobs?: unknown[] }).jobs;
    return Array.isArray(jobs) ? jobs.length : null;
  } catch {
    return null;
  }
}

/** An ATS board named directly in a URL, e.g. jobs.lever.co/acme or boards.greenhouse.io/embed/job_board?for=acme. */
export function boardFromUrl(url: string | null | undefined): { ats_type: AtsType; board_token: string } | null {
  if (!url) return null;
  const patterns: [AtsType, RegExp][] = [
    ["greenhouse", /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/embed\/job_board(?:\/js)?\?for=([\w.-]+)/i],
    ["greenhouse", /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/([\w.-]+)/i],
    ["greenhouse", /boards-api\.greenhouse\.io\/v1\/boards\/([\w.-]+)/i],
    ["lever", /jobs\.lever\.co\/([\w.-]+)/i],
    ["ashby", /jobs\.ashbyhq\.com\/([\w.%-]+)/i],
    ["ashby", /api\.ashbyhq\.com\/posting-api\/job-board\/([\w.%-]+)/i],
    ["smartrecruiters", /(?:jobs|careers)\.smartrecruiters\.com\/([\w.-]+)/i],
    ["smartrecruiters", /api\.smartrecruiters\.com\/v1\/companies\/([\w.-]+)/i],
  ];
  for (const [type, re] of patterns) {
    const m = url.match(re);
    if (m && !["embed", "v1"].includes(m[1].toLowerCase())) return { ats_type: type, board_token: decodeURIComponent(m[1]) };
  }
  return null;
}

/** Candidate board names for a company: "Crypto.com" -> crypto.com, cryptocom, crypto-com, crypto … */
export function candidateTokens(name: string, website?: string | null): string[] {
  const out: string[] = [];
  const add = (s: string | null | undefined) => {
    const t = s?.trim().toLowerCase();
    if (t && !out.includes(t)) out.push(t);
  };
  const n = name.toLowerCase().replace(/&/g, "and");
  add(n.replace(/[^a-z0-9.]+/g, ""));
  add(n.replace(/[^a-z0-9]+/g, ""));
  add(n.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
  add(n.replace(/\b(labs?|inc|ltd|foundation|network|exchange|protocol|app|wallet|global|group)\b/g, "").replace(/[^a-z0-9]+/g, ""));
  if (website) {
    try {
      const host = new URL(website.includes("://") ? website : `https://${website}`).hostname.replace(/^www\./, "");
      add(host);
      add(host.split(".")[0]);
      add(host.replace(/\./g, ""));
    } catch {
      /* ignore bad URL */
    }
  }
  return out.filter((t) => t.length >= 2);
}

/** Find the company's ATS board: first from its careers URL, then by probing likely board names. */
export async function resolveBoard(input: {
  name: string;
  website?: string | null;
  careers_url?: string | null;
}): Promise<Resolution> {
  const direct = boardFromUrl(input.careers_url);
  if (direct) {
    const n = await probe(direct.ats_type, direct.board_token);
    if (n !== null) return { ...direct, job_count: n };
  }

  // A careers page on the company's own site often embeds or links the ATS board.
  if (input.careers_url && !direct) {
    try {
      const res = await fetch(input.careers_url, {
        headers: { "user-agent": UA, accept: "text/html" },
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
        redirect: "follow",
      });
      const found = boardFromUrl(res.url) ?? (res.ok ? boardFromUrl(await res.text()) : null);
      if (found) {
        const n = await probe(found.ats_type, found.board_token);
        if (n !== null) return { ...found, job_count: n };
      }
    } catch {
      /* fall through to probing */
    }
  }

  // Probe every candidate on every ATS; prefer the board with the most jobs (empty boards are often stale).
  const tokens = candidateTokens(input.name, input.website);
  const attempts = tokens.flatMap((t) => (["ashby", "greenhouse", "lever", "smartrecruiters"] as AtsType[]).map((a) => [a, t] as const));
  const results = await Promise.all(attempts.map(async ([a, t]) => ({ a, t, n: await probe(a, t) })));
  const hits = results.filter((r) => r.n !== null).sort((x, y) => (y.n ?? 0) - (x.n ?? 0));
  return hits[0] ? { ats_type: hits[0].a, board_token: hits[0].t, job_count: hits[0].n ?? 0 } : null;
}
