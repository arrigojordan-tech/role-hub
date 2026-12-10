import { requireOwner } from "@/lib/auth";
import { ButtonLink, Container, Empty, PageHeader } from "@/components/ui";
import { Tabs } from "@/components/tabs";
import { getContactsLite, getToApply, type ToApplyTab } from "@/lib/data/applications";
import { ToApplyRow } from "./row";

export const metadata = { title: "To apply" };
// Re-run research is a Server Action on this route and can take a minute or two.
export const maxDuration = 300;

const EMPTY: Record<ToApplyTab, [string, string]> = {
  to_apply: ["Nothing waiting", "Add roles from Discover or Check a role. Autopilot adds Strong fits here too."],
  intro: ["No intros yet", "Roles at companies where you know someone show up here, as do roles where you pick an intro contact."],
  applied: ["No applications waiting on a reply", "Roles you mark as applied stay here until they move on in the Pipeline."],
};

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireOwner();
  const { tab: rawTab } = await searchParams;
  const tab: ToApplyTab = rawTab === "applied" || rawTab === "intro" ? rawTab : "to_apply";
  const [d, contacts] = await Promise.all([getToApply(tab), getContactsLite()]);

  return (
    <Container wide>
      <PageHeader
        title="To apply"
        description="Saved roles waiting for an application or an intro."
        actions={<ButtonLink href="/check" variant="secondary">Check a role</ButtonLink>}
      />
      <Tabs
        active={tab}
        items={[
          { key: "to_apply", label: "To apply", href: "/to-apply", count: d.counts.to_apply },
          { key: "intro", label: "I can intro", href: "/to-apply?tab=intro", count: d.counts.intro },
          { key: "applied", label: "Applied", href: "/to-apply?tab=applied", count: d.counts.applied },
        ]}
      />
      <div className="mt-5 space-y-3">
        {d.rows.length === 0 ? (
          <Empty title={EMPTY[tab][0]}>{EMPTY[tab][1]}</Empty>
        ) : (
          d.rows.map((a) => <ToApplyRow key={a.id} app={a} matches={d.matches[a.id] ?? []} contacts={contacts} />)
        )}
      </div>
    </Container>
  );
}
