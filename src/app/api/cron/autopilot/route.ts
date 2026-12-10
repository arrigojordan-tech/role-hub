import { NextResponse } from "next/server";
import { isCronRequest } from "@/lib/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { runAutopilot } from "@/lib/autopilot/run";

export const maxDuration = 300;

// Daily at 05:50 UTC, after the 05:00 scan and the 05:30 scoring (vercel.json). Does nothing while Autopilot is off.
export async function GET(request: Request) {
  if (!isCronRequest(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const stats = await runAutopilot(createAdminClient(), "cron");
  return NextResponse.json(stats);
}
