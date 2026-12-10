import { Card } from "@/components/ui";
import type { GmailStatus } from "@/lib/data/email";

/** Shown on the email pages when Gmail isn't connected or needs reconnecting. */
export function GmailBanner({ status }: { status: GmailStatus }) {
  if (status.connected && !status.lastError) return null;
  return (
    <Card className="mb-6 flex items-center justify-between gap-6 border-amber-200 bg-amber-50/60 px-5 py-4 dark:border-amber-900 dark:bg-amber-950/30">
      <div className="text-[13.5px]">
        <p className="font-medium">{status.connected ? "Gmail needs reconnecting" : "Gmail isn't connected"}</p>
        <p className="text-muted">
          {status.connected
            ? status.lastError
            : status.configured
              ? "Connect it to sync job-related threads and send approved emails. Role Hub can read mail and send; it can't delete or change anything."
              : "Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and TOKEN_ENCRYPTION_KEY first (see README)."}
        </p>
      </div>
      {status.configured && (
        // A plain link: the OAuth redirect must be a full page navigation.
        <a href="/api/gmail/connect" className="inline-flex h-9 shrink-0 items-center rounded-lg border border-primary bg-primary px-3.5 text-[13px] font-medium text-primary-fg hover:opacity-90">
          {status.connected ? "Reconnect Gmail" : "Connect Gmail"}
        </a>
      )}
    </Card>
  );
}
