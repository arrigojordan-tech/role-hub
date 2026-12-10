import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { Card, Container, Empty, PageHeader, Pill } from "@/components/ui";
import { STAGES, STAGE_TONE, label } from "@/lib/labels";
import { getFollowUps, type FollowUp } from "@/lib/data/email";
import { LocalDate } from "@/components/drawer";
import { FollowUpActions } from "./ui";

export const metadata = { title: "Follow-ups" };

function daysSince(iso: string) {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
}

function Row({ f, due }: { f: FollowUp; due: boolean }) {
  const to = f.contact?.email ?? f.thread?.participants[0] ?? "";
  const sp = new URLSearchParams({ application: f.id, kind: "follow_up", ...(f.thread ? { thread: f.thread.id } : {}), ...(to ? { to } : {}) });
  return (
    <Card className="flex items-center gap-5 p-4">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-medium">
          <Link href={`/pipeline?open=${f.id}`} className="hover:underline">{f.company_name}</Link>
          <span className="font-normal text-muted"> · {f.role_title}</span>
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
          <Pill tone={STAGE_TONE[f.stage]}>{label(STAGES, f.stage)}</Pill>
          <span>Last contact <LocalDate iso={f.last_contact_at} /> ({daysSince(f.last_contact_at)}d ago)</span>
          {!due && <span>· due <LocalDate iso={f.due_on} dateOnly /></span>}
          {to ? <span>· {f.contact?.full_name ?? to}</span> : <span className="text-amber-700 dark:text-amber-400">· no email address on file</span>}
        </p>
      </div>
      <FollowUpActions applicationId={f.id} draftHref={`/send?${sp}`} due={due} />
    </Card>
  );
}

export default async function Page() {
  await requireOwner();
  const { due, upcoming } = await getFollowUps();
  return (
    <Container wide>
      <PageHeader title="Follow-ups" description="Due 7 days after your last contact when there's been no reply." />
      {due.length === 0 ? (
        <Empty title="Nothing due">When an email or application has gone 7 days without a reply, it shows up here.</Empty>
      ) : (
        <div className="space-y-2.5">{due.map((f) => <Row key={f.id} f={f} due />)}</div>
      )}
      {upcoming.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3 font-serif text-2xl">Coming up</h2>
          <div className="space-y-2.5">{upcoming.map((f) => <Row key={f.id} f={f} due={false} />)}</div>
        </section>
      )}
    </Container>
  );
}
