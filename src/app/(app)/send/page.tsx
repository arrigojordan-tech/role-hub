import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { Container, PageHeader, Pill, cx } from "@/components/ui";
import { RelativeTime } from "@/components/relative-time";
import { GmailBanner } from "@/components/gmail-banner";
import { DRAFT_KINDS } from "@/lib/labels";
import { label } from "@/lib/labels";
import { getComposeOptions, getDraft, getDrafts, getGmailStatus } from "@/lib/data/email";
import { createClient } from "@/lib/supabase/server";
import { ComposeForm, DraftEditor } from "./ui";

export const metadata = { title: "Send email" };
export const maxDuration = 120;

type Params = { draft?: string; application?: string; kind?: string; thread?: string; to?: string };

const STATUS_TONE: Record<string, "neutral" | "amber" | "green" | "red" | "blue"> = { draft: "neutral", approved: "blue", sending: "amber", sent: "green", failed: "red" };

export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  await requireOwner();
  const params = await searchParams;
  const [status, drafts, draft, options] = await Promise.all([
    getGmailStatus(),
    getDrafts(),
    params.draft ? getDraft(params.draft) : Promise.resolve(null),
    getComposeOptions(),
  ]);
  let threadSubject: string | null = null;
  if (params.thread && !draft) {
    const supabase = await createClient();
    threadSubject = (await supabase.from("email_threads").select("subject").eq("id", params.thread).maybeSingle()).data?.subject ?? null;
  }

  return (
    <Container wide>
      <PageHeader title="Send email" description="Claude drafts; you edit and approve every email before it's sent." />
      <GmailBanner status={status} />
      <div className="grid gap-8 lg:grid-cols-[1fr_280px]">
        <div>
          {draft ? (
            <DraftEditor key={`${draft.id}:${draft.updated_at}`} draft={draft} canSend={status.connected && !status.lastError} />
          ) : (
            <ComposeForm
              apps={options.apps}
              contacts={options.contacts}
              initial={{ application: params.application ?? "", kind: params.kind ?? "", thread: params.thread ?? "", to: params.to ?? "", threadSubject }}
            />
          )}
        </div>
        <aside className="space-y-8">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-medium tracking-wide text-muted uppercase">Drafts</p>
              {draft && <Link href="/send" className="text-xs text-muted hover:text-fg">New email</Link>}
            </div>
            {drafts.open.length === 0 ? (
              <p className="text-[13px] text-faint">No drafts.</p>
            ) : (
              <ul className="space-y-1">
                {drafts.open.map((d) => (
                  <li key={d.id}>
                    <Link href={`/send?draft=${d.id}`} className={cx("block rounded-lg px-3 py-2 hover:bg-subtle", d.id === draft?.id && "bg-subtle")}>
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-medium">{d.subject}</span>
                        <Pill tone={STATUS_TONE[d.status]} className="shrink-0 capitalize">{d.status}</Pill>
                      </span>
                      <span className="block truncate text-xs text-muted">{label(DRAFT_KINDS, d.kind)} · {d.to_email}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <p className="mb-2 text-xs font-medium tracking-wide text-muted uppercase">Sent from Role Hub</p>
            {drafts.sent.length === 0 ? (
              <p className="text-[13px] text-faint">Nothing sent yet.</p>
            ) : (
              <ul className="space-y-1">
                {drafts.sent.map((d) => (
                  <li key={d.id}>
                    <Link href={`/send?draft=${d.id}`} className={cx("block rounded-lg px-3 py-2 hover:bg-subtle", d.id === draft?.id && "bg-subtle")}>
                      <span className="block truncate text-[13px]">{d.subject}</span>
                      <span className="block truncate text-xs text-muted">{d.to_email} · {d.sent_at && <RelativeTime iso={d.sent_at} />}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </Container>
  );
}
