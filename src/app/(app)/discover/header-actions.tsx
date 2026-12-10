"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui";
import { syncNow } from "./actions";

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

// Scoring arrives in step 3; the button is wired then.
export function RankButton({ ids }: { ids: string[] }) {
  return (
    <Button disabled title="Scoring is added in step 3" aria-disabled data-ids={ids.length}>
      <Sparkles size={14} /> Rank this page for my resume
    </Button>
  );
}
