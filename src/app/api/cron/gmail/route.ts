import { NextResponse } from "next/server";
import { isCronRequest } from "@/lib/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { runGmailSync } from "@/lib/gmail/sync";

export const maxDuration = 300;

// Daily safety net. During the day the Inbox and the reply toast sync every few minutes while the app is open.
export async function GET(request: Request) {
  if (!isCronRequest(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const stats = await runGmailSync(createAdminClient(), "cron");
  return NextResponse.json(stats);
}
