"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw, Reply } from "lucide-react";
import { Button, inputCls } from "@/components/ui";
import { RelativeTime } from "@/components/relative-time";
import { createDraft, linkThread, markThreadRead, syncGmailNow, type DraftState } from "@/lib/gmail/actions";

export function InboxSync({ lastSyncedAt }: { lastSyncedAt: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-3">
      <span className="text-xs text-faint">{msg ?? (lastSyncedAt ? <>Synced <RelativeTime iso={lastSyncedAt} /></> : "Not synced yet")}</span>
      <Button
        variant="secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            try {
              const s = await syncGmailNow();
              setMsg(`${s.new_messages} new message${s.new_messages === 1 ? "" : "s"}${s.errors.length ? ` · ${s.errors.length} failed` : ""}`);
              router.refresh();
            } catch (e) {
              setMsg((e as Error).message);
            }
          })
        }
      >
        <RefreshCw size={14} className={pending ? "animate-spin" : ""} /> {pending ? "Syncing…" : "Sync Gmail"}
      </Button>
    </span>
  );
}

/** Opening a thread marks it read in Role Hub (Gmail itself is not changed: read-only access). */
export function MarkRead({ threadId }: { threadId: string }) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    void markThreadRead(threadId);
  }, [threadId]);
  return null;
}

export function ThreadActions({
  threadId,
  applicationId,
  apps,
  replyTo,
  canDraft,
}: {
  threadId: string;
  applicationId: string | null;
  apps: { id: string; label: string }[];
  replyTo: string;
  canDraft: boolean;
}) {
  const [state, action, pending] = useActionState<DraftState, FormData>(createDraft, {});
  const [linking, startLink] = useTransition();
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {canDraft && (
          <Button variant="secondary" onClick={() => setOpen(!open)}>
            <Reply size={14} /> Draft a reply
          </Button>
        )}
        <select
          aria-label="Linked role"
          className={`${inputCls} h-9 w-auto max-w-[320px] py-0`}
          value={applicationId ?? ""}
          disabled={linking}
          onChange={(e) => startLink(() => linkThread(threadId, e.target.value || null))}
        >
          <option value="">Not linked to a role</option>
          {apps.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
      </div>
      {open && (
        <form action={action} className="rounded-lg bg-subtle/60 p-3">
          <input type="hidden" name="kind" value="reply" />
          <input type="hidden" name="thread_id" value={threadId} />
          <input type="hidden" name="application_id" value={applicationId ?? ""} />
          <input type="hidden" name="to_email" value={replyTo} />
          <input type="hidden" name="mode" value="ai" />
          <p className="mb-2 text-xs text-muted">Claude drafts a reply to {replyTo}. You review and edit it before anything is sent.</p>
          <div className="flex gap-2">
            <input name="instructions" placeholder="Optional: what to say (e.g. propose Tuesday or Wednesday afternoon)" className={inputCls} />
            <Button disabled={pending}>{pending ? <><Loader2 size={14} className="animate-spin" /> Drafting…</> : "Draft"}</Button>
          </div>
          {state.error && <p className="mt-2 text-[13px] text-rose-700">{state.error}</p>}
        </form>
      )}
    </div>
  );
}
