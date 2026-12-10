import { ArrowUpRight } from "lucide-react";
import { Pill, cx } from "@/components/ui";
import { LOCATION_TYPES, label } from "@/lib/labels";
import type { ResearchResult } from "@/lib/research/prompt";

export const TIER_TONE: Record<string, "green" | "amber" | "neutral"> = { strong: "green", possible: "amber", weak: "neutral" };
const LOC_TONE: Record<string, "green" | "blue" | "amber" | "neutral"> = {
  remote_worldwide: "green", remote_eu: "blue", remote_restricted: "amber", onsite_hybrid: "neutral", unknown: "neutral",
};

export function ScoreBadge({ score, tier }: { score: number | null; tier: string | null }) {
  if (score === null || !tier) return <span className="text-xs text-faint">Not scored</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="font-serif text-2xl leading-none tabular-nums">{score}</span>
      <Pill tone={TIER_TONE[tier]} className="capitalize">{tier}</Pill>
    </span>
  );
}

function host(u: string) {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
}

function List({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium tracking-wide text-muted uppercase">{title}</p>
      {items.length ? (
        <ul className="list-disc space-y-1 pl-4 text-[13.5px]">{items.map((g) => <li key={g}>{g}</li>)}</ul>
      ) : (
        <p className="text-[13.5px] text-faint">{empty}</p>
      )}
    </div>
  );
}

/** The full research read: used by Check a role and by To apply / Pipeline for a saved role. */
export function ResearchView({ r, compact }: { r: ResearchResult; compact?: boolean }) {
  return (
    <div className={cx("space-y-5", compact && "text-[13.5px]")}>
      {!compact && (
        <div className="flex items-start justify-between gap-6">
          <div className="min-w-0">
            <h2 className="font-serif text-3xl leading-tight">{r.role_title ?? "No specific role"}</h2>
            <p className="mt-1 text-[15px] text-muted">{r.company_name}</p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <Pill tone={LOC_TONE[r.location_type]} title={r.location_note ?? undefined}>{label(LOCATION_TYPES, r.location_type)}</Pill>
              {r.posting_url && (
                <a href={r.posting_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-xs text-muted hover:text-fg">
                  Posting on {host(r.posting_url)} <ArrowUpRight size={12} />
                </a>
              )}
            </div>
          </div>
          <ScoreBadge score={r.score} tier={r.tier} />
        </div>
      )}
      <div>
        {r.cap_reason && <p className="text-[13.5px] text-amber-700 dark:text-amber-400">{r.cap_reason}</p>}
        <p className="text-[14px]">{r.reason}</p>
      </div>
      <div>
        <p className="mb-1.5 text-xs font-medium tracking-wide text-muted uppercase">Company</p>
        <p className="text-[14px] leading-relaxed text-fg/90">{r.company_summary}</p>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <List title="Requirements" items={r.requirements} empty="None listed" />
        <List title="Gaps" items={r.gaps} empty="None found" />
      </div>
      {r.red_flags.length > 0 && <List title="Red flags" items={r.red_flags} empty="" />}
      <div>
        <p className="mb-1.5 text-xs font-medium tracking-wide text-muted uppercase">Resume angle</p>
        <p className="text-[14px] leading-relaxed">{r.resume_angle}</p>
      </div>
      <div>
        <p className="mb-1.5 text-xs font-medium tracking-wide text-muted uppercase">Likely hiring manager or recruiter</p>
        {r.hiring_contacts.length ? (
          <ul className="space-y-2">
            {r.hiring_contacts.map((c) => (
              <li key={c.name} className="text-[13.5px]">
                <span className="font-medium">{c.name}</span>
                {c.title && <span className="text-muted">, {c.title}</span>}
                <Pill className="ml-2" tone={c.confidence === "high" ? "green" : c.confidence === "medium" ? "amber" : "neutral"}>{c.confidence}</Pill>
                <p className="text-muted">
                  {c.why}
                  {c.source_url && (
                    <a href={c.source_url} target="_blank" rel="noreferrer" className="ml-1 text-faint underline-offset-2 hover:text-fg hover:underline">
                      {host(c.source_url)}
                    </a>
                  )}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13.5px] text-faint">No one found in public sources.</p>
        )}
      </div>
      {r.sources.length > 0 && (
        <p className="text-xs text-faint">
          Sources:{" "}
          {r.sources.map((s, i) => (
            <span key={s}>
              {i > 0 && " · "}
              <a href={s} target="_blank" rel="noreferrer" className="hover:text-fg hover:underline">{host(s)}</a>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
