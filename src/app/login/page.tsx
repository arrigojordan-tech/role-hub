import type { Metadata } from "next";
import { GoogleButton } from "./google-button";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  not_invited: "This Google account isn't on the invite list.",
  auth: "Sign-in failed. Try again.",
  missing_code: "Sign-in was interrupted. Try again.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="relative flex min-h-screen items-center justify-center px-6">
      <div className="absolute top-5 right-5">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-md bg-primary font-serif text-xl leading-none text-primary-fg">
            R
          </span>
          <span className="font-serif text-2xl">Role Hub</span>
        </div>
        <h1 className="font-serif text-[44px] leading-[1.05]">Welcome back</h1>
        <p className="mt-2 text-[15px] text-muted">A private workspace for finding and landing the next role.</p>
        <div className="mt-8">
          <GoogleButton />
        </div>
        {error && (
          <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
            {ERRORS[error] ?? "Something went wrong."}
          </p>
        )}
        <p className="mt-8 text-xs text-faint">Invite only.</p>
      </div>
    </div>
  );
}
