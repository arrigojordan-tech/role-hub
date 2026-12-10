import Link from "next/link";
import { cx } from "@/components/ui";

/** Underlined tabs as links, each with an optional count. */
export function Tabs({ items, active }: { items: { key: string; label: string; href: string; count?: number }[]; active: string }) {
  return (
    <nav className="flex gap-5 overflow-x-auto border-b border-border">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          className={cx(
            "-mb-px flex shrink-0 items-center gap-1.5 border-b-2 pb-2.5 text-[13.5px] transition",
            t.key === active ? "border-fg font-medium text-fg" : "border-transparent text-muted hover:text-fg",
          )}
        >
          {t.label}
          {t.count !== undefined && <span className={cx("tabular-nums text-xs", t.key === active ? "text-muted" : "text-faint")}>{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}
