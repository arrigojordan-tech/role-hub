import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isAllowed } from "@/lib/allowlist";

export type Owner = { id: string; email: string };

/**
 * The signed-in owner, or a redirect to /login. Validates the session with the
 * Supabase Auth server and checks the invite list. Call it in every page,
 * Server Action and Route Handler that touches data.
 */
export const requireOwner = cache(async (): Promise<Owner> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  const user = data.user;
  if (error || !user?.email) redirect("/login");
  if (!isAllowed(user.email)) redirect("/login?error=not_invited");
  return { id: user.id, email: user.email };
});
