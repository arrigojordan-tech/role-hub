import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth";
import { authUrl } from "@/lib/gmail/api";

/** Starts the Gmail grant (read + send). Owner only; a state cookie ties the callback to this browser. */
export async function GET() {
  const user = await requireOwner();
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(authUrl(state, user.email));
  res.cookies.set("gmail_oauth_state", state, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/gmail", maxAge: 600 });
  return res;
}
