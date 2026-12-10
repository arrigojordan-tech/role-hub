import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decrypt, encrypt } from "@/lib/crypto";
import type { GmailMessage } from "./mime";

/** Read job threads and send the emails you approve. Nothing else (no delete, no labels, no settings). */
export const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "openid",
  "email",
];

// Overridable only so the local test stack can stand in for Google.
const OAUTH_BASE = process.env.GOOGLE_OAUTH_BASE ?? "https://oauth2.googleapis.com";
const AUTH_BASE = process.env.GOOGLE_AUTH_BASE ?? "https://accounts.google.com";
const GMAIL_BASE = process.env.GMAIL_API_BASE ?? "https://gmail.googleapis.com";

function clientCreds() {
  const id = process.env.GOOGLE_CLIENT_ID, secret = process.env.GOOGLE_CLIENT_SECRET;
  if (!id || !secret) throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not set");
  return { id, secret };
}

export const redirectUri = () => `${(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "")}/api/gmail/callback`;

export function authUrl(state: string, loginHint?: string) {
  const p = new URLSearchParams({
    client_id: clientCreds().id,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: GMAIL_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
    ...(loginHint ? { login_hint: loginHint } : {}),
  });
  return `${AUTH_BASE}/o/oauth2/v2/auth?${p}`;
}

type TokenResponse = { access_token: string; expires_in: number; refresh_token?: string; scope?: string; id_token?: string; error?: string; error_description?: string };

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const { id, secret } = clientCreds();
  const res = await fetch(`${OAUTH_BASE}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: id, client_secret: secret, ...body }),
  });
  const json = (await res.json()) as TokenResponse;
  if (!res.ok || json.error) throw new GmailAuthError(json.error_description ?? json.error ?? `Token request failed (${res.status})`);
  return json;
}

export class GmailAuthError extends Error {}
export class GmailNotConnected extends Error {}

export const exchangeCode = (code: string) => tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirectUri() });

/** Email in an OpenID id_token (from Google over TLS, so the payload is read without verifying the signature). */
export function emailFromIdToken(idToken?: string): string | null {
  if (!idToken) return null;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString("utf8"));
    return typeof payload.email === "string" ? payload.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

export async function saveAccount(admin: SupabaseClient, email: string, refreshToken: string, scopes: string[]) {
  // One mailbox: connecting replaces any previous one.
  await admin.from("gmail_accounts").delete().neq("email", email);
  const { error } = await admin.from("gmail_accounts").upsert({
    email,
    refresh_token_enc: encrypt(refreshToken),
    scopes,
    connected_at: new Date().toISOString(),
    last_error: null,
  });
  if (error) throw new Error(error.message);
}

export type GmailConn = { email: string; token: string };

/** Fresh access token for the connected mailbox (service role only: the refresh token never reaches the browser). */
export async function connect(admin: SupabaseClient): Promise<GmailConn> {
  const { data, error } = await admin.from("gmail_accounts").select("email, refresh_token_enc").limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new GmailNotConnected("Gmail is not connected");
  try {
    const t = await tokenRequest({ refresh_token: decrypt(data.refresh_token_enc), grant_type: "refresh_token" });
    return { email: data.email, token: t.access_token };
  } catch (e) {
    await admin.from("gmail_accounts").update({ last_error: (e as Error).message }).eq("email", data.email);
    if (e instanceof GmailAuthError) throw new GmailAuthError(`Gmail access was revoked or expired. Reconnect Gmail in Settings. (${e.message})`);
    throw e;
  }
}

export async function revoke(admin: SupabaseClient) {
  const { data } = await admin.from("gmail_accounts").select("email, refresh_token_enc").limit(1).maybeSingle();
  if (data) {
    try {
      await fetch(`${OAUTH_BASE}/revoke?token=${encodeURIComponent(decrypt(data.refresh_token_enc))}`, { method: "POST" });
    } catch {
      // Removing it here is what matters; Google drops unused grants anyway.
    }
    await admin.from("gmail_accounts").delete().eq("email", data.email);
  }
}

async function gmail<T>(c: GmailConn, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${GMAIL_BASE}/gmail/v1/users/me/${path}`, {
    ...init,
    headers: { authorization: `Bearer ${c.token}`, "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = text.slice(0, 300);
    try {
      msg = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? msg;
    } catch {}
    throw new Error(`Gmail ${res.status}: ${msg}`);
  }
  return (await res.json()) as T;
}

export async function listMessageIds(c: GmailConn, q: string, max = 300): Promise<{ id: string; threadId: string }[]> {
  const out: { id: string; threadId: string }[] = [];
  let pageToken: string | undefined;
  do {
    const p = new URLSearchParams({ q, maxResults: String(Math.min(100, max - out.length)), ...(pageToken ? { pageToken } : {}) });
    const r = await gmail<{ messages?: { id: string; threadId: string }[]; nextPageToken?: string }>(c, `messages?${p}`);
    out.push(...(r.messages ?? []));
    pageToken = r.nextPageToken;
  } while (pageToken && out.length < max);
  return out;
}

export const getThread = (c: GmailConn, id: string) => gmail<{ id: string; messages: GmailMessage[] }>(c, `threads/${id}?format=full`);

export const sendRaw = (c: GmailConn, raw: string, threadId?: string | null) =>
  gmail<{ id: string; threadId: string; labelIds?: string[] }>(c, "messages/send", {
    method: "POST",
    body: JSON.stringify({ raw, ...(threadId ? { threadId } : {}) }),
  });

export const getMessage = (c: GmailConn, id: string) => gmail<GmailMessage>(c, `messages/${id}?format=full`);
