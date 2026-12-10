"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui";
import { rankJobs, syncNow } from "./actions";

export function SyncButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="relative">
      <Button
        variant="secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setMsg(null);
            try {
              const s = await syncNow();
              setMsg(`${s.new} new · ${s.fetched.toLocaleString()} checked${s.errors.length ? ` · ${s.errors.length} failed` : ""}`);
              router.refresh();
            } catch (e) {
              setMsg((e as Error).message);
            }
          })
        }
      >
        <RefreshCw size={14} className={pending ? "animate-spin" : ""} /> {pending ? "Syncing…" : "Sync now"}
      </Button>
      {msg && <span className="absolute top-full right-0 mt-1.5 whitespace-nowrap text-xs text-muted">{msg}</span>}
    </span>
  );
}

export function RankButton({ ids, unscored }: { ids: string[]; unscored: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="relative">
      <Button
        disabled={pending || ids.length === 0}
        title={unscored ? `${unscored} roles on this page have no score yet` : "Every role on this page is scored; re-ranks only roles whose details changed"}
        onClick={() =>
          start(async () => {
            setMsg(null);
            try {
              const s = await rankJobs(ids);
              const parts = [`${s.scored} scored`];
              if (s.cached) parts.push(`${s.cached} already up to date`);
              if (s.rules) parts.push(`${s.rules} ruled out`);
              if (s.failed) parts.push(`${s.failed} failed`);
              setMsg(parts.join(" · "));
              router.refresh();
            } catch (e) {
              setMsg((e as Error).message);
            }
          })
        }
      >
        <Sparkles size={14} className={pending ? "animate-pulse" : ""} />
        {pending ? `Ranking ${ids.length} roles…` : "Rank this page for my resume"}
      </Button>
      {msg && <span className="absolute top-full right-0 mt-1.5 whitespace-nowrap text-xs text-muted">{msg}</span>}
    </span>
  );
}
