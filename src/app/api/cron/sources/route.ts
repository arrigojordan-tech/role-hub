import { NextResponse } from "next/server";
import { isCronRequest } from "@/lib/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { runSourcesSync } from "@/lib/sources/sync";

export const maxDuration = 300;

// Daily at 05:00 and again at 05:20 UTC (vercel.json). Each run fetches sources not fetched in the last 12 hours,
// stalest first, until its time budget runs out, so the second run finishes what the first didn't reach.
// Vercel sends "Authorization: Bearer $CRON_SECRET".
export async function GET(request: Request) {
  if (!isCronRequest(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const stats = await runSourcesSync(createAdminClient(), "cron", { staleHours: 12 });
  const { new_ids, ...summary } = stats;
  return NextResponse.json({ ...summary, new: new_ids.length });
}
