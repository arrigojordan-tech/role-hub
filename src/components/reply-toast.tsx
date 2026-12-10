"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Mail, X } from "lucide-react";

type Thread = { id: string; subject: string | null; participants: string[] };

const POLL_MS = 60_000;

export function ReplyToast() {
  const router = useRouter();
  const [threads, setThreads] = useState<Thread[]>([]);

  const poll = useCallback(async () => {
    try {
      const res = await fetch("/api/inbox/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const { threads } = (await res.json()) as { threads: Thread[] };
      if (threads.length) {
        setThreads(threads);
        router.refresh(); // update sidebar badge
      }
    } catch {
      /* offline: try again next tick */
    }
  }, [router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial poll
    poll();
    const t = setInterval(poll, POLL_MS);
    return () => clearInterval(t);
  }, [poll]);

  const dismiss = useCallback(async () => {
    const ids = threads.map((t) => t.id);
    setThreads([]);
    await fetch("/api/inbox/notifications", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids }),
    }).catch(() => {});
  }, [threads]);

  if (!threads.length) return null;
  const first = threads[0];
  const who = first.participants?.[0] ?? "Someone";
  return (
    <div
      role="status"
      className="fixed right-6 bottom-6 z-50 w-[340px] rounded-xl border border-border bg-surface p-4 shadow-[0_8px_30px_rgba(0,0,0,0.08)]"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-subtle">
          <Mail size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">
            {threads.length === 1 ? "New reply" : `${threads.length} new replies`}
          </p>
          <p className="mt-0.5 truncate text-[13px] text-muted">
            {who} · {first.subject ?? "(no subject)"}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={async () => {
                await dismiss();
                router.push("/inbox");
              }}
              className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-[13px] font-medium text-primary-fg"
            >
              Open inbox
            </button>
            <button
              type="button"
              onClick={dismiss}
              className="inline-flex h-8 items-center rounded-lg border border-border bg-surface px-3 text-[13px]"
            >
              Later
            </button>
          </div>
        </div>
        <button type="button" onClick={dismiss} className="text-faint hover:text-fg" aria-label="Dismiss">
          <X size={15} />
        </button>
      </div>
    </div>
  );
}
