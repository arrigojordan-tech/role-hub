"use client";
import Link from "next/link";
import { useOptimistic, useTransition, type ReactNode } from "react";
import { setAutopilot } from "@/app/(app)/actions";
import { cx } from "@/components/ui";

export function AutopilotToggle({ initial, status }: { initial: boolean; status?: ReactNode }) {
  const [pending, start] = useTransition();
  const [on, setOn] = useOptimistic(initial);
  return (
    <div
      className="flex items-center justify-between rounded-lg border border-border px-2.5 py-2"
      title="Runs daily: scans sources, scores new roles, adds Strong roles to To apply. Never sends email or applies."
    >
      <Link href="/to-apply#autopilot" className="min-w-0 hover:opacity-80">
        <span className="block text-[13px] font-medium">Autopilot</span>
        <span className="block truncate text-[11px] text-faint">{on ? (status ?? "Runs daily") : "Off"}</span>
      </Link>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Autopilot"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setOn(!on);
            await setAutopilot(!on);
          })
        }
        className={cx(
          "relative h-5 w-9 rounded-full transition",
          on ? "bg-primary" : "bg-border-strong",
        )}
      >
        <span
          className={cx(
            "absolute top-0.5 size-4 rounded-full bg-surface shadow-sm transition-all",
            on ? "left-[18px]" : "left-0.5",
          )}
        />
      </button>
    </div>
  );
}
