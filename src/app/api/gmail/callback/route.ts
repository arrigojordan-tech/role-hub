import { NextResponse, type NextRequest } from "next/server";
import { requireOwner } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { emailFromIdToken, exchangeCode, GMAIL_SCOPES, saveAccount } from "@/lib/gmail/api";

export async function GET(request: NextRequest) {
  await requireOwner();
  const url = request.nextUrl;
  const back = (q: string) => {
    const res = NextResponse.redirect(new URL(`/settings?${q}#gmail`, url.origin));
    res.cookies.delete({ name: "gmail_oauth_state", path: "/api/gmail" });
    return res;
  };
  const state = url.searchParams.get("state");
  if (!state || state !== request.cookies.get("gmail_oauth_state")?.value) return back("gmail=error&reason=state");
  if (url.searchParams.get("error")) return back(`gmail=error&reason=${encodeURIComponent(url.searchParams.get("error")!)}`);
  const code = url.searchParams.get("code");
  if (!code) return back("gmail=error&reason=no_code");

  try {
    const t = await exchangeCode(code);
    const granted = (t.scope ?? "").split(" ");
    const needed = GMAIL_SCOPES.filter((s) => s.includes("gmail."));
    if (!needed.every((s) => granted.includes(s))) return back("gmail=error&reason=scopes");
    if (!t.refresh_token) return back("gmail=error&reason=no_refresh_token");
    const email = emailFromIdToken(t.id_token);
    if (!email) return back("gmail=error&reason=no_email");
    await saveAccount(createAdminClient(), email, t.refresh_token, granted);
  } catch (e) {
    return back(`gmail=error&reason=${encodeURIComponent((e as Error).message.slice(0, 120))}`);
  }
  return back("gmail=connected");
}
