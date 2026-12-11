"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Loader2, Play } from "lucide-react";
import { Button, Card, Pill } from "@/components/ui";
import { RelativeTime } from "@/components/relative-time";
import { runAutopilotNow } from "@/app/(app)/actions";

export type AutopilotRun = {
  id: string;
  trigger: string;
  status: string;
  started_at: string;
  error: string | null;
  stats: { added?: number; candidates?: number; scanned?: string; scan_errors?: number; scored?: string; new_roles?: number; added_roles?: { company: string; title: string; score: number }[] };
};

export function AutopilotPanel({ enabled, runs }: { enabled: boolean; runs: AutopilotRun[] }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <Card id="autopilot" className="mt-8 scroll-mt-6 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-[15px] font-medium">
            Autopilot <Pill tone={enabled ? "green" : "neutral"}>{enabled ? "On" : "Off"}</Pill>
          </p>
          <p className="mt-1 max-w-xl text-[13px] text-muted">
            Every day at 05:55 UTC it scans your sources, scores new roles and adds new Strong roles here. It never sends
            email and never applies. Roles you remove are not added again. Turn it on or off in the sidebar.
          </p>
        </div>
        <span className="flex flex-col items-end gap-1">
          <Button
            variant="secondary"
            disabled={!enabled || pending}
            title={enabled ? undefined : "Turn Autopilot on first"}
            onClick={() =>
              start(async () => {
                setMsg(null);
                const r = await runAutopilotNow();
                setMsg(r.error ?? `Added ${r.added} of ${r.candidates} new Strong ${r.candidates === 1 ? "role" : "roles"}`);
              })
            }
          >
            {pending ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} {pending ? "Running…" : "Run now"}
          </Button>
          {msg && <span className="text-xs text-muted">{msg}</span>}
        </span>
      </div>
      {runs.length > 0 && (
        <ul className="mt-4 divide-y divide-border border-t border-border text-[13px]">
          {runs.map((r) => (
            <li key={r.id} className="py-2.5">
              <p className="flex flex-wrap items-center gap-x-2 text-muted">
                <span className="text-fg"><RelativeTime iso={r.started_at} /></span>
                <span>· {r.trigger === "cron" ? "scheduled" : "run now"}</span>
                {(r.status === "ok" || r.status === "partial") && (
                  <span>
                    · added {r.stats.added ?? 0}
                    {r.stats.scanned === "ran" && ` · scanned (${r.stats.new_roles ?? 0} new roles)`}
                    {r.stats.scored === "ran" && " · scored"}
                  </span>
                )}
                {!!r.stats.scan_errors && (
                  <span className="text-amber-700 dark:text-amber-400">
                    · {r.stats.scanned === "failed" ? "scan failed" : `${r.stats.scan_errors} ${r.stats.scan_errors === 1 ? "source" : "sources"} failed`},{" "}
                    <Link href="/sources" className="underline underline-offset-2">see Sources</Link>
                  </span>
                )}
                {r.status === "running" && <span>· running</span>}
                {r.status === "error" && <span className="text-rose-700">· failed: {r.error}</span>}
              </p>
              {!!r.stats.added_roles?.length && (
                <p className="mt-0.5 text-xs text-faint">
                  {r.stats.added_roles.slice(0, 5).map((x) => `${x.title}, ${x.company} (${x.score})`).join(" · ")}
                  {r.stats.added_roles.length > 5 && ` · and ${r.stats.added_roles.length - 5} more`}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {runs.length === 0 && enabled && <p className="mt-3 text-xs text-faint">No runs yet. The first one is at 05:55 UTC, or use Run now.</p>}
    </Card>
  );
}
