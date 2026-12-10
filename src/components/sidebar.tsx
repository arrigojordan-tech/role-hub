"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  House, Compass, ScanSearch, ListTodo, Rows3, Inbox, Send, AlarmClock, Users, Settings, LogOut,
} from "lucide-react";
import type { ShellData } from "@/lib/data/shell";
import { cx } from "@/components/ui";
import { ThemeToggle } from "@/components/theme-toggle";
import { AutopilotToggle } from "@/components/autopilot-toggle";
import { RelativeTime } from "@/components/relative-time";

type Item = { href: string; label: string; icon: React.ElementType; badge?: number };

export function Sidebar({ email, shell }: { email: string; shell: ShellData }) {
  const groups: { title?: string; items: Item[] }[] = [
    { items: [{ href: "/", label: "Home", icon: House }] },
    {
      title: "Find",
      items: [
        { href: "/discover", label: "Discover", icon: Compass },
        { href: "/check", label: "Check a role", icon: ScanSearch },
        { href: "/to-apply", label: "To apply", icon: ListTodo },
      ],
    },
    {
      title: "Track",
      items: [
        { href: "/pipeline", label: "Pipeline", icon: Rows3 },
        { href: "/inbox", label: "Inbox", icon: Inbox, badge: shell.inboxUnread },
        { href: "/send", label: "Send email", icon: Send },
        { href: "/follow-ups", label: "Follow-ups", icon: AlarmClock, badge: shell.followUpsDue },
      ],
    },
    { title: "Network", items: [{ href: "/contacts", label: "Contacts", icon: Users }] },
  ];

  return (
    <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-border bg-surface/60 px-3 py-5">
      <Link href="/" className="mb-7 flex items-center gap-2 px-2.5">
        <span className="flex size-7 items-center justify-center rounded-md bg-primary font-serif text-lg leading-none text-primary-fg">
          R
        </span>
        <span className="font-serif text-[22px] leading-none tracking-tight">Role Hub</span>
      </Link>

      <nav className="flex-1 space-y-5 overflow-y-auto">
        {groups.map((g, i) => (
          <div key={i}>
            {g.title && (
              <p className="mb-1.5 px-2.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint">{g.title}</p>
            )}
            <ul className="space-y-0.5">
              {g.items.map((it) => (
                <NavLink key={it.href} item={it} />
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="space-y-3 border-t border-border pt-4">
        <AutopilotToggle
          initial={shell.autopilot}
          status={
            shell.autopilotLastRunAt ? (
              <>
                {shell.autopilotLastError ? "Last run failed" : `Added ${shell.autopilotLastAdded ?? 0}`} · <RelativeTime iso={shell.autopilotLastRunAt} />
              </>
            ) : null
          }
        />
        <p className="px-2.5 text-xs text-faint">
          Synced · {shell.lastSyncedAt ? <RelativeTime iso={shell.lastSyncedAt} /> : "never"}
        </p>
        <div className="px-2.5">
          <p className="truncate text-[13px] text-muted" title={email}>{email}</p>
        </div>
        <div className="flex items-center gap-1.5 px-2.5">
          <form action="/auth/signout" method="post" className="contents">
            <button
              type="submit"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs text-muted hover:text-fg"
            >
              <LogOut size={13} /> Sign out
            </button>
          </form>
          <Link
            href="/settings"
            className="inline-flex size-8 items-center justify-center rounded-md border border-border text-muted hover:text-fg"
            title="Settings"
            aria-label="Settings"
          >
            <Settings size={15} />
          </Link>
          <ThemeToggle />
        </div>
      </div>
    </aside>
  );
}

function NavLink({ item }: { item: Item }) {
  const pathname = usePathname();
  const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
  const Icon = item.icon;
  return (
    <li>
      <Link
        href={item.href}
        className={cx(
          "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13.5px] transition",
          active ? "bg-subtle font-medium text-fg" : "text-muted hover:bg-subtle/60 hover:text-fg",
        )}
      >
        <Icon size={15} strokeWidth={active ? 2.2 : 1.8} />
        <span className="flex-1">{item.label}</span>
        {!!item.badge && (
          <span className="min-w-5 rounded-full bg-primary px-1.5 py-px text-center text-[11px] font-semibold text-primary-fg">
            {item.badge}
          </span>
        )}
      </Link>
    </li>
  );
}
