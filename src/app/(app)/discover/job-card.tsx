"use client";
import { useState, useTransition } from "react";
import { ArrowUpRight, Check, Plus, RotateCcw, X } from "lucide-react";
import { Button, Card, Pill, cx } from "@/components/ui";
import { RelativeTime } from "@/components/relative-time";
import { formatSalary } from "@/lib/sources/salary";
import { LOCATION_TYPES, label } from "@/lib/labels";
import type { DiscoverJob } from "@/lib/data/discover";
import { addToApply, removeJob, restoreJob } from "./actions";

const LOC_TONE: Record<string, "green" | "blue" | "amber" | "neutral"> = {
  remote_worldwide: "green",
  remote_eu: "blue",
  remote_restricted: "amber",
  onsite_hybrid: "neutral",
  unknown: "neutral",
};
const TIER_TONE: Record<string, "green" | "amber" | "neutral"> = { strong: "green", possible: "amber", weak: "neutral" };
const QUICK_REASONS = ["Not remote for EU", "Too junior", "Wrong function", "Wrong sector", "Company not a fit", "Comp too low"];

export function JobCard({ job }: { job: DiscoverJob }) {
  const [pending, start] = useTransition();
  const [removing, setRemoving] = useState(false);
  const [reason, setReason] = useState("");
  const [saved, setSaved] = useState(job.in_hub);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  if (gone) return null;

  const run = (fn: () => Promise<unknown>, after?: () => void) =>
    start(async () => {
      setError(null);
      try {
        await fn();
        after?.();
      } catch (e) {
        setError((e as Error).message);
      }
    });

  const pay = formatSalary({ min_eur: job.salary_min_eur, max_eur: job.salary_max_eur, currency: job.salary_currency });
  const reasonLine = job.score !== null ? (job.cap_reason ?? job.score_reason) : job.location_reason;
  const flags = job.red_flags ?? [];
  const gaps = job.gaps ?? [];

  return (
    <Card className={cx("p-5 transition", pending && "opacity-60")}>
      <div className="flex items-start gap-5">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <h3 className="truncate text-[15px] font-semibold">{job.title}</h3>
          </div>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
            <span className="font-medium text-fg/80">{job.company_name}</span>
            <span className="text-faint">·</span>
            <span>{job.posted_at ? <>Posted <RelativeTime iso={job.posted_at} /></> : <>Seen <RelativeTime iso={job.first_seen_at} /></>}</span>
            <span className="text-faint">·</span>
            <span className={job.feed_name ? undefined : "capitalize"}>{job.feed_name ? `via ${job.feed_name.replace(/:.*$/, "")}` : job.source === "smartrecruiters" ? "SmartRecruiters" : job.source}</span>
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <Pill tone={LOC_TONE[job.location_type] ?? "neutral"} title={job.location_raw ?? undefined}>
              {label(LOCATION_TYPES, job.location_type)}
            </Pill>
            {pay && (
              <Pill tone="green" title={job.salary_min ? `${job.salary_currency} ${job.salary_min.toLocaleString()}${job.salary_max && job.salary_max !== job.salary_min ? `–${job.salary_max.toLocaleString()}` : ""} per ${job.salary_period}` : undefined}>
                {pay}
              </Pill>
            )}
            {job.tags.filter((t) => !pay || !/[$€£]|\d{2,}k|\d{3},\d{3}/i.test(t)).map((t) => <Pill key={t}>{t}</Pill>)}
          </div>
          {reasonLine && (
            <p className={cx("mt-2.5 line-clamp-1 text-[13px]", job.cap_reason ? "text-amber-700 dark:text-amber-400" : "text-muted")} title={reasonLine}>
              {reasonLine}
            </p>
          )}
          {job.cap_reason && job.score_reason && <p className="mt-0.5 line-clamp-1 text-[13px] text-muted">{job.score_reason}</p>}
          {(flags.length > 0 || gaps.length > 0) && (
            <button type="button" onClick={() => setOpen(!open)} className="mt-1.5 text-xs text-faint hover:text-fg">
              {open ? "Hide details" : `${gaps.length} gap${gaps.length === 1 ? "" : "s"} · ${flags.length} red flag${flags.length === 1 ? "" : "s"}`}
            </button>
          )}
          {open && (
            <div className="mt-2 grid grid-cols-2 gap-4 rounded-lg bg-subtle/60 p-3 text-[13px]">
              <div>
                <p className="mb-1 text-xs font-medium text-muted">Gaps</p>
                {gaps.length ? <ul className="list-disc space-y-0.5 pl-4">{gaps.map((g) => <li key={g}>{g}</li>)}</ul> : <p className="text-faint">None</p>}
              </div>
              <div>
                <p className="mb-1 text-xs font-medium text-muted">Red flags</p>
                {flags.length ? <ul className="list-disc space-y-0.5 pl-4">{flags.map((g) => <li key={g}>{g}</li>)}</ul> : <p className="text-faint">None</p>}
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1">
          {job.score !== null ? (
            <>
              <span className="font-serif text-[34px] leading-none tabular-nums">{job.score}</span>
              <Pill tone={TIER_TONE[job.tier ?? ""] ?? "neutral"} className="capitalize">{job.tier}</Pill>
            </>
          ) : (
            <Pill>Not scored</Pill>
          )}
        </div>
      </div>

      {removing ? (
        <form
          className="mt-4 rounded-lg border border-border bg-subtle/50 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => removeJob(job.id, reason), () => setGone(true));
          }}
        >
          <p className="mb-2 text-[13px] font-medium">Why remove it? Scoring learns from this.</p>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {QUICK_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setReason(r)}
                className={cx(
                  "h-7 rounded-full border px-2.5 text-xs",
                  reason === r ? "border-primary bg-primary text-primary-fg" : "border-border bg-surface text-muted hover:text-fg",
                )}
              >
                {r}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Or write your own reason"
              maxLength={300}
              className="h-9 flex-1 rounded-lg border border-border bg-surface px-3 text-[13px] outline-none focus:border-border-strong"
            />
            <Button type="submit" disabled={!reason.trim() || pending}>Remove</Button>
            <Button type="button" variant="secondary" onClick={() => setRemoving(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <div className="mt-4 flex items-center gap-2">
          <Button variant="secondary" onClick={() => setRemoving(true)}>
            <X size={14} /> Remove
          </Button>
          {saved ? (
            <Button variant="secondary" disabled>
              <Check size={14} /> In To apply
            </Button>
          ) : (
            <Button onClick={() => run(() => addToApply(job.id), () => setSaved(true))}>
              <Plus size={14} /> To apply
            </Button>
          )}
          {job.url && (
            <a
              href={job.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1 rounded-lg px-3 text-[13px] font-medium text-muted hover:text-fg"
            >
              Open posting <ArrowUpRight size={14} />
            </a>
          )}
          {error && <span className="text-[13px] text-rose-600">{error}</span>}
        </div>
      )}
    </Card>
  );
}

export function RemovedRow({ job }: { job: DiscoverJob }) {
  const [pending, start] = useTransition();
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <div className={cx("flex items-center gap-4 px-5 py-3.5", pending && "opacity-60")}>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{job.title} <span className="font-normal text-muted">· {job.company_name}</span></p>
        <p className="mt-0.5 text-[13px] text-muted">
          “{job.removed_reason}” · removed {job.removed_at && <RelativeTime iso={job.removed_at} />}
        </p>
      </div>
      <Button variant="secondary" onClick={() => start(async () => { await restoreJob(job.id); setGone(true); })}>
        <RotateCcw size={14} /> Restore
      </Button>
    </div>
  );
}
