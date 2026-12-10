"use client";
import { useState, useTransition } from "react";
import { Mail } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui";
import { markReplied, snoozeFollowUp } from "@/lib/gmail/actions";
import { logContact } from "@/lib/applications/actions";

export function FollowUpActions({ applicationId, draftHref, due }: { applicationId: string; draftHref: string; due: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<unknown>) =>
    start(async () => {
      setError(null);
      try {
        await fn();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
      {error && <span className="text-xs text-rose-700">{error}</span>}
      {due && <ButtonLink href={draftHref}><Mail size={14} /> Draft follow-up</ButtonLink>}
      {due && (
        <>
          <Button variant="secondary" disabled={pending} onClick={() => run(() => snoozeFollowUp(applicationId, 3))}>Snooze 3d</Button>
          <Button variant="secondary" disabled={pending} onClick={() => run(() => snoozeFollowUp(applicationId, 7))}>7d</Button>
        </>
      )}
      <Button variant="ghost" disabled={pending} title="They replied outside email (call, DM): stops the follow-up" onClick={() => run(() => markReplied(applicationId))}>They replied</Button>
      <Button variant="ghost" disabled={pending} title="You followed up outside Role Hub: restarts the 7-day clock" onClick={() => run(() => logContact(applicationId, "Followed up outside Role Hub"))}>I followed up</Button>
    </div>
  );
}
