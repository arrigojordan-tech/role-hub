"use client";
import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { Check, Loader2, Plus, Search } from "lucide-react";
import { Button, Card, inputCls } from "@/components/ui";
import { addCheckToApply, runCheck, type CheckState } from "./actions";

export function CheckForm() {
  const [state, action, pending] = useActionState<CheckState, FormData>(runCheck, {});
  return (
    <Card className="p-4">
      <form action={action} className="flex gap-2">
        <div className="relative flex-1">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
          <input
            name="input"
            defaultValue={state.input}
            placeholder="https://jobs.ashbyhq.com/… or “Hyperliquid, Head of Growth”"
            className={`${inputCls} h-10 pl-9`}
            required
            autoFocus
          />
        </div>
        <Button className="h-10" disabled={pending}>
          {pending ? <><Loader2 size={14} className="animate-spin" /> Researching…</> : "Check"}
        </Button>
      </form>
      {pending && <p className="mt-2.5 px-1 text-xs text-muted">Reading the posting and the company&apos;s site. This takes 30–90 seconds.</p>}
      {state.error && !pending && <p className="mt-2.5 px-1 text-[13px] text-rose-700 dark:text-rose-400">{state.error}</p>}
    </Card>
  );
}

export function AddCheckButton({ checkId, applicationId }: { checkId: string; applicationId: string | null }) {
  const [pending, start] = useTransition();
  const [added, setAdded] = useState<string | null>(applicationId);
  const [error, setError] = useState<string | null>(null);
  if (added) {
    return (
      <Link href="/to-apply" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-emerald-700 dark:text-emerald-400">
        <Check size={14} /> In To apply
      </Link>
    );
  }
  return (
    <span className="flex items-center gap-3">
      {error && <span className="text-xs text-rose-700">{error}</span>}
      <Button
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await addCheckToApply(checkId);
            if (r.error) setError(r.error);
            else setAdded(r.applicationId ?? "yes");
          })
        }
      >
        <Plus size={14} /> To apply
      </Button>
    </span>
  );
}
