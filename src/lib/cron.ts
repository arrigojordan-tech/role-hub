import "server-only";
import { env } from "@/lib/env";

/** Vercel cron sends "Authorization: Bearer $CRON_SECRET". */
export function isCronRequest(req: Request): boolean {
  const secret = env.cronSecret();
  return req.headers.get("authorization") === `Bearer ${secret}`;
}
