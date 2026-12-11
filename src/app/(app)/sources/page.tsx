import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Container, PageHeader } from "@/components/ui";
import { AddCompanyForm, CompanyRow, AddFeedForm, FeedRow, type CompanyRowData, type FeedRowData } from "./ui";

export const metadata = { title: "Sources" };

export default async function SourcesPage() {
  await requireOwner();
  const supabase = await createClient();
  const [companies, feeds, runs] = await Promise.all([
    supabase.from("target_companies").select("*").order("name"),
    supabase.from("feeds").select("*").order("name"),
    supabase.from("job_runs").select("status, started_at, finished_at, stats, error").eq("kind", "sources").order("started_at", { ascending: false }).limit(1),
  ]);
  const list = (companies.data ?? []) as CompanyRowData[];
  const withBoard = list.filter((c) => c.board_token && ["greenhouse", "lever", "ashby", "smartrecruiters"].includes(c.ats_type)).length;
  const last = runs.data?.[0];

  return (
    <Container wide>
      <PageHeader
        title="Sources"
        description="Target companies and job boards that Discover pulls from every day."
      />

      <div className="mb-6 grid grid-cols-3 gap-4">
        <Card className="p-5">
          <p className="text-[13px] text-muted">Companies with a live board</p>
          <p className="mt-2 font-serif text-[36px] leading-none tabular-nums">{withBoard}<span className="text-faint"> / {list.length}</span></p>
        </Card>
        <Card className="p-5">
          <p className="text-[13px] text-muted">Job-board feeds</p>
          <p className="mt-2 font-serif text-[36px] leading-none tabular-nums">{feeds.data?.filter((f) => f.active).length ?? 0}</p>
        </Card>
        <Card className="p-5">
          <p className="text-[13px] text-muted">Last sync</p>
          <p className="mt-2 text-sm">
            {last ? (
              <>
                <span className="font-medium capitalize">{last.status}</span>
                <span className="text-muted"> · {new Date(last.started_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                {last.stats && typeof last.stats === "object" && "fetched" in last.stats && (
                  <span className="block text-muted">
                    {String((last.stats as Record<string, unknown>).fetched)} roles checked, {String((last.stats as Record<string, unknown>).new)} new
                    {Number((last.stats as Record<string, unknown>).deferred) > 0 && `, ${String((last.stats as Record<string, unknown>).deferred)} sources left for the next run`}
                  </span>
                )}
              </>
            ) : (
              <span className="text-muted">Never</span>
            )}
          </p>
        </Card>
      </div>

      <h2 className="mb-3 font-serif text-[28px]">Target companies</h2>
      <AddCompanyForm />
      <div className="mt-4 overflow-hidden rounded-xl border border-border bg-surface">
        <table className="w-full text-[13px]">
          <thead className="border-b border-border bg-subtle/50 text-left text-xs text-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Company</th>
              <th className="px-4 py-2.5 font-medium">Sector</th>
              <th className="px-4 py-2.5 font-medium">Board</th>
              <th className="px-4 py-2.5 font-medium">Last fetch</th>
              <th className="px-4 py-2.5 font-medium">Active</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {list.map((c) => <CompanyRow key={c.id} c={c} />)}
          </tbody>
        </table>
      </div>

      <h2 className="mt-12 mb-1 font-serif text-[28px]">Job-board feeds</h2>
      <p className="mb-3 text-[13px] text-muted">Crypto and remote job boards: RSS/Atom feeds, plus the Remotive, RemoteOK, Himalayas, Jobicy and Working Nomads APIs (paste an API URL and it is detected). They list recent roles only, so a role is closed after 21 days unseen. LinkedIn is never scraped.</p>
      <AddFeedForm />
      <div className="mt-4 divide-y divide-border rounded-xl border border-border bg-surface">
        {(feeds.data as FeedRowData[] | null)?.map((f) => <FeedRow key={f.id} f={f} />)}
      </div>
    </Container>
  );
}
