import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getDiscover, PAGE_SIZE, type DiscoverParams } from "@/lib/data/discover";
import { ButtonLink, Container, Empty, PageHeader } from "@/components/ui";
import { DiscoverFilters } from "./filters";
import { JobCard, RemovedRow } from "./job-card";
import { SyncButton, RankButton } from "./header-actions";

export const metadata = { title: "Discover" };
// "Rank this page" runs as a Server Action on this route and can take a few minutes.
export const maxDuration = 300;

export default async function DiscoverPage({ searchParams }: { searchParams: Promise<DiscoverParams> }) {
  await requireOwner();
  const params = await searchParams;
  const d = await getDiscover(params);
  const pages = Math.max(1, Math.ceil(d.total / PAGE_SIZE));
  const href = (patch: Partial<DiscoverParams>) => {
    const sp = new URLSearchParams(Object.entries({ ...params, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/discover?${sp}`;
  };

  return (
    <Container wide>
      <PageHeader
        title="Discover"
        description="Roles from every source, ranked against your resume."
        actions={
          <>
            <ButtonLink href="/sources" variant="secondary">Sources</ButtonLink>
            <SyncButton />
            <RankButton ids={d.listingRemoved ? [] : d.jobs.map((j) => j.id)} unscored={d.jobs.filter((j) => j.score === null).length} />
          </>
        }
      />

      <DiscoverFilters
        params={params}
        removedCount={d.removedCount}
        restrictedCount={d.restrictedCount}
        showRestricted={d.showRestricted}
      />

      <div className="mt-5 mb-3 flex items-center justify-between text-[13px] text-muted">
        <span>
          {d.total.toLocaleString()} {d.listingRemoved ? "removed" : d.total === 1 ? "role" : "roles"}
          {pages > 1 && ` · page ${d.page} of ${pages}`}
        </span>
        {!d.listingRemoved && (
          <span className="flex gap-3">
            Sort:
            <Link href={href({ sort: undefined, page: undefined })} className={!params.sort || params.sort === "new" ? "text-fg" : "hover:text-fg"}>Newest</Link>
            <Link href={href({ sort: "score", page: undefined })} className={params.sort === "score" ? "text-fg" : "hover:text-fg"}>Score</Link>
            <Link href={href({ sort: "pay", page: undefined })} className={params.sort === "pay" ? "text-fg" : "hover:text-fg"}>Salary</Link>
          </span>
        )}
      </div>

      {d.error && <p className="mb-4 text-sm text-rose-600">{d.error}</p>}

      {d.jobs.length === 0 ? (
        <Empty title={d.listingRemoved ? "Nothing removed" : "No roles match"}>
          {d.listingRemoved ? "Roles you remove land here with your reason, and can be restored." : "Loosen a filter, or run a sync to pull fresh roles from your sources."}
        </Empty>
      ) : d.listingRemoved ? (
        <div className="divide-y divide-border rounded-xl border border-border bg-surface">
          {d.jobs.map((j) => <RemovedRow key={j.id} job={j} />)}
        </div>
      ) : (
        <div className="space-y-3">
          {d.jobs.map((j) => <JobCard key={j.id} job={j} />)}
        </div>
      )}

      {pages > 1 && (
        <div className="mt-6 flex items-center justify-center gap-2">
          {d.page > 1 && <ButtonLink variant="secondary" href={href({ page: String(d.page - 1) })}>Previous</ButtonLink>}
          {d.page < pages && <ButtonLink variant="secondary" href={href({ page: String(d.page + 1) })}>Next</ButtonLink>}
        </div>
      )}
    </Container>
  );
}
