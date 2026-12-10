import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isAllowed } from "@/lib/allowlist";

const PUBLIC_PREFIXES = ["/login", "/auth/", "/api/cron/", "/robots.txt"];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          toSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // Refreshes the session cookie if needed. Must run before any early return.
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PREFIXES.some((p) => path === p || path.startsWith(p));

  if (!isPublic) {
    if (!user) return redirectTo(request, "/login", response);
    if (!isAllowed(user.email)) return redirectTo(request, "/login?error=not_invited", response);
  } else if (path === "/login" && user && isAllowed(user.email)) {
    return redirectTo(request, "/", response);
  }

  return response;
}

function redirectTo(request: NextRequest, to: string, carry: NextResponse) {
  const url = new URL(to, request.url);
  const res = NextResponse.redirect(url);
  carry.cookies.getAll().forEach((c) => res.cookies.set(c));
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)"],
};
