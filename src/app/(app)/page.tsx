import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getHomeData } from "@/lib/data/home";
import { Card, Container, PageHeader, Pill } from "@/components/ui";
import { STAGES } from "@/lib/labels";

export const metadata = { title: "Home" };

export default async function HomePage() {
  await requireOwner();
  const { stageRes, interviewsRes, followRes, strongRes, strongCountRes, lastVisit } = await getHomeData();

  const counts = new Map((stageRes.data ?? []).map((r) => [r.stage as string, r.n as number]));
  const active = ["applied", "replied", "recruiter_screen", "interview", "final", "offer"].reduce(
    (s, k) => s + (counts.get(k) ?? 0),
    0,
  );
  const interviews = interviewsRes.data ?? [];
  const strong = strongRes.data ?? [];

  return (
    <Container wide>
      <PageHeader title="Home" description="Where the search stands today." />

      <div className="grid grid-cols-4 gap-4">
        <Stat label="Active in pipeline" value={active} href="/pipeline" />
        <Stat label="Interviews this week" value={interviews.length} href="/pipeline?stage=interview" />
        <Stat label="Follow-ups due" value={followRes.count ?? 0} href="/follow-ups" />
        <Stat
          label={lastVisit ? "New Strong fits since last visit" : "New Strong fits this week"}
          value={strongCountRes.count ?? 0}
          href="/discover?tier=strong"
        />
      </div>

      <div className="mt-8 grid grid-cols-5 gap-6">
        <Card className="col-span-3 p-6">
          <h2 className="font-serif text-2xl">Pipeline by stage</h2>
          <ul className="mt-4 divide-y divide-border">
            {STAGES.map(([key, name]) => (
              <li key={key}>
                <Link href={`/pipeline?stage=${key}`} className="flex items-center justify-between py-2.5 text-sm hover:text-fg">
                  <span className="text-muted">{name}</span>
                  <span className="tabular-nums font-medium">{counts.get(key) ?? 0}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <div className="col-span-2 space-y-6">
          <Card className="p-6">
            <h2 className="font-serif text-2xl">This week</h2>
            {interviews.length === 0 ? (
              <p className="mt-3 text-sm text-muted">No interviews scheduled.</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {interviews.map((i) => (
                  <li key={i.id} className="text-sm">
                    <p className="font-medium">{i.company_name}</p>
                    <p className="text-muted">
                      {i.role_title} ·{" "}
                      {new Date(i.interview_at!).toLocaleString("en-GB", {
                        weekday: "short", hour: "2-digit", minute: "2-digit",
                      })}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-2xl">New Strong fits</h2>
              <Link href="/discover?tier=strong" className="text-xs text-muted hover:text-fg">View all</Link>
            </div>
            {strong.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Nothing new since your last visit.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {strong.map((j) => (
                  <li key={j.id} className="text-sm">
                    <div className="flex items-center gap-2">
                      <p className="font-medium">{j.title}</p>
                      <Pill tone="green">{j.score}</Pill>
                    </div>
                    <p className="text-muted">{j.company_name}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </Container>
  );
}

function Stat({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link href={href}>
      <Card className="p-5 transition hover:border-border-strong">
        <p className="text-[13px] text-muted">{label}</p>
        <p className="mt-2 font-serif text-[40px] leading-none tabular-nums">{value}</p>
      </Card>
    </Link>
  );
}
