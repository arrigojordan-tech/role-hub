"use client";
import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { cx } from "@/components/ui";

export function ClickableRow({ href, active, children }: { href: string; active?: boolean; children: ReactNode }) {
  const router = useRouter();
  return (
    <tr
      tabIndex={0}
      onClick={() => router.push(href, { scroll: false })}
      onKeyDown={(e) => e.key === "Enter" && router.push(href, { scroll: false })}
      className={cx("cursor-pointer transition hover:bg-subtle/70 focus:bg-subtle/70 focus:outline-none", active && "bg-subtle")}
    >
      {children}
    </tr>
  );
}

export function Drawer({ closeHref, title, children }: { closeHref: string; title: string; children: ReactNode }) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && router.push(closeHref, { scroll: false });
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeHref, router]);
  return (
    <div className="fixed inset-0 z-40">
      <Link href={closeHref} scroll={false} aria-label="Close" className="absolute inset-0 bg-black/20 dark:bg-black/50" />
      <aside role="dialog" aria-label={title} className="absolute inset-y-0 right-0 flex w-full max-w-[560px] flex-col border-l border-border bg-bg shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="truncate font-serif text-2xl">{title}</h2>
          <Link href={closeHref} scroll={false} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-fg" aria-label="Close">
            <X size={18} />
          </Link>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </aside>
    </div>
  );
}

/** Dates in the viewer's own time zone (the server renders in UTC). */
export function LocalDate({ iso, dateOnly, withTime }: { iso: string; dateOnly?: boolean; withTime?: boolean }) {
  const d = dateOnly ? new Date(`${iso.slice(0, 10)}T12:00:00`) : new Date(iso);
  const text = d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
  return <time dateTime={iso} suppressHydrationWarning>{text}</time>;
}
