import { NextResponse } from "next/server";
import { isCronRequest } from "@/lib/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { runScoring } from "@/lib/scoring/score";

export const maxDuration = 300;

// Daily, 30 minutes after the sources sync (vercel.json). Scores new roles within a 4-minute budget;
// anything it doesn't reach is picked up by the next run or by "Rank this page".
export async function GET(request: Request) {
  if (!isCronRequest(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const stats = await runScoring(createAdminClient(), "cron");
  return NextResponse.json(stats);
}
