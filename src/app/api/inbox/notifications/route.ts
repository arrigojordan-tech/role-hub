import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

// Unread replies that haven't been announced in a toast yet.
export async function GET() {
  await requireOwner();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("email_threads")
    .select("id, subject, participants, last_message_at")
    .eq("unread", true)
    .eq("last_from_me", false)
    .is("notified_at", null)
    .order("last_message_at", { ascending: false })
    .limit(5);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ threads: data });
}

// Mark the given threads as announced.
export async function POST(request: Request) {
  await requireOwner();
  const { ids } = (await request.json()) as { ids?: string[] };
  if (!Array.isArray(ids) || ids.length === 0) return NextResponse.json({ ok: true });
  const supabase = await createClient();
  const { error } = await supabase
    .from("email_threads")
    .update({ notified_at: new Date().toISOString() })
    .in("id", ids.slice(0, 50));
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
