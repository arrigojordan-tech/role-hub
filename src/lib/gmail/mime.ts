import { htmlToText } from "@/lib/sources/text";

// ---------------------------------------------------------------- Reading

export type GmailHeader = { name: string; value: string };
export type GmailPart = {
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: GmailPart[];
};
export type GmailMessage = {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailPart;
};

export const header = (m: GmailMessage, name: string) =>
  m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? null;

const b64 = (data: string) => Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");

function findPart(p: GmailPart | undefined, type: string): GmailPart | null {
  if (!p) return null;
  if (p.mimeType === type && p.body?.data && !p.filename) return p;
  for (const c of p.parts ?? []) {
    const f = findPart(c, type);
    if (f) return f;
  }
  return null;
}

/** Raw text/plain and text/html parts, for parsers that need the links (job-alert emails). */
export function bodyParts(m: GmailMessage): { plain: string | null; html: string | null } {
  const plain = findPart(m.payload, "text/plain")?.body?.data;
  const html = findPart(m.payload, "text/html")?.body?.data;
  return { plain: plain ? b64(plain) : null, html: html ? b64(html) : null };
}

/** Plain text body: text/plain if present, else text/html converted to text. Quoted history is kept. */
export function bodyText(m: GmailMessage): string {
  const plain = findPart(m.payload, "text/plain");
  if (plain?.body?.data) return b64(plain.body.data).replace(/\r\n/g, "\n").trim();
  const html = findPart(m.payload, "text/html");
  if (html?.body?.data) return htmlToText(b64(html.body.data), 50_000) ?? "";
  return (m.snippet ?? "").trim();
}

/** Strips quoted replies ("On … wrote:" and "> " lines) for prompts and previews. */
export function stripQuoted(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  for (const l of lines) {
    if (/^On .{5,200} wrote:\s*$/.test(l.trim()) || /^-{2,}\s*Original Message\s*-{2,}/i.test(l.trim()) || (/^From: .+/.test(l) && out.length > 3)) break;
    if (l.startsWith(">")) continue;
    out.push(l);
  }
  return out.join("\n").trim();
}

export type Address = { name: string | null; email: string };

/** Parses `"Name" <a@b.c>, d@e.f` into addresses. */
export function parseAddresses(value: string | null): Address[] {
  if (!value) return [];
  const out: Address[] = [];
  // Split on commas outside quotes and angle brackets.
  let depth = 0, quoted = false, cur = "";
  const parts: string[] = [];
  for (const ch of value) {
    if (ch === '"') quoted = !quoted;
    if (!quoted && ch === "<") depth++;
    if (!quoted && ch === ">") depth--;
    if (ch === "," && !quoted && depth === 0) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  for (const raw of parts) {
    const s = raw.trim();
    if (!s) continue;
    const m = s.match(/^(.*?)<([^>]+)>\s*$/);
    const email = (m ? m[2] : s).trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+$/.test(email)) continue;
    const name = m ? m[1].trim().replace(/^"|"$/g, "").trim() || null : null;
    out.push({ name, email });
  }
  return out;
}

// ---------------------------------------------------------------- Writing

/** RFC 2047 encoded-word for non-ASCII header text. */
function encodeHeader(v: string): string {
  return /^[\x00-\x7F]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, "utf8").toString("base64")}?=`;
}

function encodeAddress(a: Address): string {
  if (!a.name) return a.email;
  const n = /^[\w .'-]*$/.test(a.name) ? `"${a.name}"` : encodeHeader(a.name);
  return `${n} <${a.email}>`;
}

const noCrlf = (v: string) => v.replace(/[\r\n]+/g, " ").trim();

/** Builds a plain-text RFC 822 message and returns it base64url-encoded for the Gmail send API. */
export function buildRaw(msg: {
  from: Address;
  to: Address[];
  cc?: Address[];
  subject: string;
  body: string;
  inReplyTo?: string | null;
  references?: string | null;
}): string {
  const headers = [
    `From: ${encodeAddress(msg.from)}`,
    `To: ${msg.to.map(encodeAddress).join(", ")}`,
    ...(msg.cc?.length ? [`Cc: ${msg.cc.map(encodeAddress).join(", ")}`] : []),
    `Subject: ${encodeHeader(noCrlf(msg.subject))}`,
    ...(msg.inReplyTo ? [`In-Reply-To: ${noCrlf(msg.inReplyTo)}`] : []),
    ...(msg.inReplyTo || msg.references
      ? [`References: ${[...new Set(noCrlf([msg.references, msg.inReplyTo].filter(Boolean).join(" ")).split(/\s+/))].join(" ")}`]
      : []),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ];
  const body = Buffer.from(msg.body.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
  return Buffer.from(`${headers.join("\r\n")}\r\n\r\n${body}`, "utf8").toString("base64url");
}

export const replySubject = (s: string | null) => {
  const subj = (s ?? "").trim();
  return /^re:/i.test(subj) ? subj : `Re: ${subj}`.trim();
};
