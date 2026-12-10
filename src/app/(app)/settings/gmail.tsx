"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { RelativeTime } from "@/components/relative-time";
import { disconnectGmail } from "@/lib/gmail/actions";
import type { GmailStatus } from "@/lib/data/email";

const REASONS: Record<string, string> = {
  state: "The sign-in took too long or came from another tab. Try again.",
  scopes: "Role Hub needs both “read” and “send” access. Tick both boxes on Google's screen.",
  no_refresh_token: "Google didn't return a long-lived token. Remove Role Hub at myaccount.google.com/permissions and connect again.",
  access_denied: "You cancelled on Google's screen.",
};

export function GmailCard({ status, result, reason }: { status: GmailStatus; result?: string; reason?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  return (
    <Card className="p-5">
      {result === "connected" && <p className="mb-3 text-[13px] text-emerald-700 dark:text-emerald-400">Gmail connected.</p>}
      {result === "error" && <p className="mb-3 text-[13px] text-rose-700">Couldn&apos;t connect Gmail. {REASONS[reason ?? ""] ?? reason}</p>}
      {status.connected ? (
        <div className="flex items-center justify-between gap-4">
          <div className="text-[13.5px]">
            <p className="font-medium">{status.email}</p>
            <p className="text-muted">
              Read and send · {status.lastSyncedAt ? <>synced <RelativeTime iso={status.lastSyncedAt} /></> : "not synced yet"}
            </p>
            {status.lastError && <p className="mt-1 text-amber-700 dark:text-amber-400">{status.lastError}</p>}
          </div>
          {confirm ? (
            <span className="flex items-center gap-2">
              <Button variant="secondary" onClick={() => setConfirm(false)}>Keep</Button>
              <Button disabled={pending} onClick={() => start(async () => { await disconnectGmail(); setConfirm(false); router.refresh(); })}>Disconnect</Button>
            </span>
          ) : (
            <span className="flex gap-2">
              {status.lastError && <a href="/api/gmail/connect" className="inline-flex h-9 items-center rounded-lg border border-primary bg-primary px-3.5 text-[13px] font-medium text-primary-fg">Reconnect</a>}
              <Button variant="secondary" onClick={() => setConfirm(true)}>Disconnect</Button>
            </span>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-4">
          <p className="text-[13.5px] text-muted">
            {status.configured
              ? "Connect Gmail to sync job-related threads and send emails you approve. Role Hub asks for read and send access only."
              : "Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and TOKEN_ENCRYPTION_KEY to enable Gmail (see README)."}
          </p>
          {status.configured && <a href="/api/gmail/connect" className="inline-flex h-9 shrink-0 items-center rounded-lg border border-primary bg-primary px-3.5 text-[13px] font-medium text-primary-fg hover:opacity-90">Connect Gmail</a>}
        </div>
      )}
    </Card>
  );
}
