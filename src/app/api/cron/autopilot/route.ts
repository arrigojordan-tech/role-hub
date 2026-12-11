import { NextResponse } from "next/server";
import { isCronRequest } from "@/lib/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { runAutopilot } from "@/lib/autopilot/run";

export const maxDuration = 300;

// Daily at 05:55 UTC, after the 05:00/05:20 scans and the 05:40 scoring (vercel.json). Does nothing while Autopilot is off.
export async function GET(request: Request) {
  if (!isCronRequest(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const stats = await runAutopilot(createAdminClient(), "cron");
  return NextResponse.json(stats);
}
