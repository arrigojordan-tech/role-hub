import { NextResponse } from "next/server";
import { isCronRequest } from "@/lib/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { runSourcesSync } from "@/lib/sources/sync";

export const maxDuration = 300;

// Daily (vercel.json). Vercel sends "Authorization: Bearer $CRON_SECRET".
export async function GET(request: Request) {
  if (!isCronRequest(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const stats = await runSourcesSync(createAdminClient(), "cron");
  const { new_ids, ...summary } = stats;
  return NextResponse.json({ ...summary, new: new_ids.length });
}
