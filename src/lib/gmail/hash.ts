import { createHash } from "node:crypto";

/** The exact content a user reviews. Approval is only accepted for this hash. */
export function contentHash(d: { to_email: string; cc_emails: string[]; subject: string; body: string }) {
  return createHash("sha256").update(JSON.stringify([d.to_email, d.cc_emails, d.subject, d.body])).digest("hex");
}
