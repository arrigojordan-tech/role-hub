import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { Card, Container, Empty, PageHeader, Pill, cx } from "@/components/ui";
import { Tabs } from "@/components/tabs";
import { RelativeTime } from "@/components/relative-time";
import { GmailBanner } from "@/components/gmail-banner";
import { STAGES, STAGE_TONE, label } from "@/lib/labels";
import { getComposeOptions, getGmailStatus, getInbox, getThreadDetail } from "@/lib/data/email";
import { InboxSync, MarkRead, ThreadActions } from "./ui";

export const metadata = { title: "Inbox" };
export const maxDuration = 300;

type Params = { t?: string; filter?: string };

export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  await requireOwner();
  const params = await searchParams;
  const filter = params.filter === "unread" || params.filter === "unlinked" ? params.filter : "all";
  const [status, inbox] = await Promise.all([getGmailStatus(), getInbox(filter)]);
  const selectedId = params.t ?? inbox.threads[0]?.id;
  const [detail, options] = await Promise.all([selectedId ? getThreadDetail(selectedId) : Promise.resolve(null), getComposeOptions()]);
  const href = (p: Params) => {
    const sp = new URLSearchParams(Object.entries({ filter: filter === "all" ? undefined : filter, ...p }).filter(([, v]) => v) as [string, string][]);
    return `/inbox${sp.size ? `?${sp}` : ""}`;
  };

  return (
    <Container wide>
      <PageHeader title="Inbox" description="Job-related Gmail threads only, linked to the roles they're about." actions={status.connected ? <InboxSync lastSyncedAt={status.lastSyncedAt} /> : null} />
      <GmailBanner status={status} />
      <Tabs
        active={filter}
        items={[
          { key: "all", label: "All", href: "/inbox", count: inbox.counts.all },
          { key: "unread", label: "Unread", href: "/inbox?filter=unread", count: inbox.counts.unread },
          { key: "unlinked", label: "Not linked to a role", href: "/inbox?filter=unlinked", count: inbox.counts.unlinked },
        ]}
      />
      {inbox.threads.length === 0 ? (
        <div className="mt-5">
          <Empty title={filter === "all" ? "No job threads yet" : "Nothing here"}>
            {status.connected
              ? "Threads with your contacts, people at companies in your pipeline, and application updates from hiring systems appear here."
              : "Connect Gmail to see replies here."}
          </Empty>
        </div>
      ) : (
        <div className="mt-5 grid gap-5 lg:grid-cols-[360px_1fr]">
          <Card className="h-fit divide-y divide-border overflow-hidden">
            {inbox.threads.map((t) => (
              <Link key={t.id} href={href({ t: t.id })} scroll={false} className={cx("block px-4 py-3 transition hover:bg-subtle/70", t.id === detail?.thread.id && "bg-subtle")}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className={cx("truncate text-[13.5px]", t.unread && !t.last_from_me ? "font-semibold" : "font-medium")}>
                    {t.unread && !t.last_from_me && <span className="mr-1.5 inline-block size-1.5 -translate-y-0.5 rounded-full bg-sky-500" />}
                    {t.participants[0] ?? "—"}
                  </span>
                  <span className="shrink-0 text-xs text-faint">{t.last_message_at && <RelativeTime iso={t.last_message_at} />}</span>
                </div>
                <p className="truncate text-[13px]">{t.subject}</p>
                <p className="truncate text-xs text-muted">{t.last_from_me ? "You: " : ""}{t.snippet}</p>
                {t.application && <p className="mt-1 truncate text-xs text-faint">{t.application.company_name} · {t.application.role_title}</p>}
              </Link>
            ))}
          </Card>
          <div>
            {detail ? (
              <Card className="p-6">
                {/* Only a thread you open counts as read; the one shown by default does not. */}
                {detail.thread.unread && params.t === detail.thread.id && <MarkRead threadId={detail.thread.id} />}
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="font-serif text-2xl leading-tight">{detail.thread.subject}</h2>
                    <p className="mt-1 text-xs text-faint">{detail.thread.match_reason}</p>
                  </div>
                  {detail.thread.application && (
                    <Link href={`/pipeline?open=${detail.thread.application.id}`} className="shrink-0 text-right text-[13px] hover:underline">
                      <span className="block font-medium">{detail.thread.application.company_name}</span>
                      <Pill tone={STAGE_TONE[detail.thread.application.stage]}>{label(STAGES, detail.thread.application.stage)}</Pill>
                    </Link>
                  )}
                </div>
                <ThreadActions
                  threadId={detail.thread.id}
                  applicationId={detail.thread.application_id}
                  apps={options.apps.map((a) => ({ id: a.id, label: `${a.company_name} · ${a.role_title}` }))}
                  replyTo={[...detail.messages].reverse().find((m) => !m.from_me)?.from_email ?? detail.thread.participants[0] ?? ""}
                  canDraft={status.connected}
                />
                <ol className="mt-6 space-y-5">
                  {detail.messages.map((m) => (
                    <li key={m.id} className={cx("rounded-lg border p-4", m.from_me ? "border-border bg-subtle/40" : "border-border")}>
                      <div className="flex items-baseline justify-between gap-3 text-[13px]">
                        <span className="truncate">
                          <span className="font-medium">{m.from_me ? "You" : (m.from_name ?? m.from_email)}</span>
                          {!m.from_me && m.from_name && <span className="text-faint"> &lt;{m.from_email}&gt;</span>}
                          <span className="text-faint"> to {m.to_emails.join(", ")}</span>
                        </span>
                        <span className="shrink-0 text-xs text-faint"><RelativeTime iso={m.sent_at} /></span>
                      </div>
                      <div className="mt-3 text-[13.5px] leading-relaxed whitespace-pre-wrap">{(m.body_text ?? m.snippet ?? "").slice(0, 20000)}</div>
                    </li>
                  ))}
                </ol>
              </Card>
            ) : (
              <Empty title="Pick a thread" />
            )}
          </div>
        </div>
      )}
    </Container>
  );
}
