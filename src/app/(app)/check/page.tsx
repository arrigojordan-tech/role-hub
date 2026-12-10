import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Container, Empty, PageHeader, Pill, cx } from "@/components/ui";
import { RelativeTime } from "@/components/relative-time";
import { ResearchView, TIER_TONE } from "@/components/research-view";
import { getRoleChecks } from "@/lib/data/applications";
import type { ResearchResult } from "@/lib/research/prompt";
import { AddCheckButton, CheckForm } from "./ui";

export const metadata = { title: "Check a role" };
export const maxDuration = 300;

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  await requireOwner();
  const { id } = await searchParams;
  const recent = await getRoleChecks(15);
  const currentId = id ?? recent[0]?.id;
  let current = recent.find((c) => c.id === currentId) ?? null;
  if (id && !current) {
    const supabase = await createClient();
    const { data } = await supabase.from("role_checks").select("id, input, input_kind, company_name, role_title, result, created_at, job_id").eq("id", id).maybeSingle();
    current = data as typeof current;
  }
  let applicationId: string | null = null;
  if (current) {
    const supabase = await createClient();
    // A check added to To apply keeps its research timestamp; a known posting is matched by job id.
    const q = supabase.from("applications").select("id").limit(1);
    const { data } = await (current.job_id ? q.eq("job_id", current.job_id) : q.eq("origin", "check").eq("research_at", current.created_at)).maybeSingle();
    applicationId = data?.id ?? null;
  }

  return (
    <Container wide>
      <PageHeader title="Check a role" description="Paste a job link, careers page, company site or X post, or type a company name, for a fit read." />
      <CheckForm />
      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_260px]">
        <div>
          {current ? (
            <Card className="p-7">
              <ResearchView r={current.result as ResearchResult} />
              <div className="mt-7 flex items-center justify-between border-t border-border pt-5">
                <p className="truncate text-xs text-faint">
                  Checked <RelativeTime iso={current.created_at} /> · {current.input}
                </p>
                <AddCheckButton key={current.id} checkId={current.id} applicationId={applicationId} />
              </div>
            </Card>
          ) : (
            <Empty title="Nothing checked yet">
              Claude reads the posting and the company&apos;s site, then returns a company summary, requirements, a fit score with gaps, likely hiring contacts and a resume angle. LinkedIn is never fetched.
            </Empty>
          )}
        </div>
        {recent.length > 0 && (
          <aside>
            <p className="mb-2 text-xs font-medium tracking-wide text-muted uppercase">Recent checks</p>
            <ul className="space-y-1">
              {recent.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/check?id=${c.id}`}
                    className={cx("block rounded-lg px-3 py-2 hover:bg-subtle", c.id === current?.id && "bg-subtle")}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-medium">{c.company_name ?? c.input}</span>
                      <Pill tone={TIER_TONE[c.result.tier]} className="shrink-0 tabular-nums">{c.result.score}</Pill>
                    </span>
                    <span className="block truncate text-xs text-muted">{c.role_title ?? "No specific role"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </Container>
  );
}
